import type { OrderPhotoDTO } from "@roda/shared";
import { generateEntityId, generatePublicToken } from "./crypto.js";
import type { OrderPhotoDbRow } from "./db.js";
import type { D1Result, Env } from "./env.js";
import { applySecurityHeaders, errorResponse, jsonResponse, readJsonBody } from "./http.js";
import { MAX_PHOTO_JSON_BYTES, parsePhotoUpload } from "./photo-validation/image.js";

const MAX_ORDER_PHOTOS = 12;
const PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function photoDto(
  row: Pick<OrderPhotoDbRow, "id" | "caption" | "created_at">,
  orderId: string,
  token?: string,
): OrderPhotoDTO {
  const route = token
    ? `/api/public/orders/${encodeURIComponent(token)}`
    : `/api/orders/${encodeURIComponent(orderId)}`;
  return {
    id: row.id,
    url: `${route}/photos/${encodeURIComponent(row.id)}`,
    caption: row.caption,
    createdAt: row.created_at,
  };
}

export async function uploadPhoto(request: Request, env: Env, orderId: string, workshopId: string) {
  const owner = await env.DB.prepare("SELECT id FROM orders WHERE id = ? AND workshop_id = ?")
    .bind(orderId, workshopId)
    .first<{ id: string }>();
  if (!owner) return errorResponse(404, "Orden no encontrada.");

  const body = await readJsonBody(request, MAX_PHOTO_JSON_BYTES);
  if (!body.ok) return body.response;
  const parsed = parsePhotoUpload(body.value);
  if (!parsed.ok) return errorResponse(parsed.status, parsed.message);

  const { photo } = parsed;
  const id = generateEntityId();
  const key = `private/${id}`;
  const createdAt = new Date().toISOString();
  await env.PHOTOS.put(key, photo.bytes, {
    httpMetadata: { contentType: photo.mime, cacheControl: "private, no-store" },
  });
  let inserted: D1Result;
  try {
    inserted = await env.DB.prepare(
      `INSERT INTO order_photos (id, order_id, filename, mime_type, caption, created_at, visible_to_customer)
       SELECT ?, id, ?, ?, ?, ?, ? FROM orders WHERE id = ? AND workshop_id = ?
       AND (SELECT count(*) FROM order_photos WHERE order_id = orders.id) < ?`,
    )
      .bind(
        id,
        key,
        photo.mime,
        photo.caption,
        createdAt,
        Number(photo.visibleToCustomer),
        orderId,
        workshopId,
        MAX_ORDER_PHOTOS,
      )
      .run();
  } catch {
    // A lost D1 response may follow a committed INSERT. Keep its R2 object.
    return errorResponse(503, "No se pudo confirmar que la foto quedó guardada. Recarga la orden.");
  }
  if (!inserted.meta.changes) {
    await env.PHOTOS.delete(key).catch(() =>
      console.warn("Could not remove an unreferenced photo."),
    );
    return jsonResponse(
      {
        code: "PHOTO_LIMIT_REACHED",
        message: `Esta orden ya tiene ${MAX_ORDER_PHOTOS} fotos.`,
      },
      { status: 409 },
    );
  }

  return jsonResponse(photoDto({ id, caption: photo.caption, created_at: createdAt }, orderId), {
    status: 201,
  });
}

export async function deletePhoto(env: Env, orderId: string, photoId: string, workshopId: string) {
  const removed = await env.DB.prepare(
    `DELETE FROM order_photos WHERE id = ? AND order_id = ?
     AND EXISTS (SELECT 1 FROM orders WHERE id = order_photos.order_id AND workshop_id = ?)
     RETURNING filename`,
  )
    .bind(photoId, orderId, workshopId)
    .first<Pick<OrderPhotoDbRow, "filename">>();
  if (!removed) return errorResponse(404, "Foto no encontrada.");

  try {
    await env.PHOTOS.delete(removed.filename);
  } catch {
    console.warn("Could not remove an unreferenced photo.");
  }
  return new Response(null, {
    status: 204,
    headers: applySecurityHeaders(new Headers({ "Cache-Control": "no-store" })),
  });
}

type PhotoAccess = { orderId: string; workshopId: string } | { token: string };

export async function readPhoto(env: Env, photoId: string, access: PhotoAccess): Promise<Response> {
  const publicRead = "token" in access;
  const authorization = publicRead
    ? "orders.public_token = ? AND photo.visible_to_customer = 1"
    : "orders.id = ? AND orders.workshop_id = ?";
  const params = publicRead ? [access.token] : [access.orderId, access.workshopId];
  const lookup = () =>
    env.DB.prepare(
      `SELECT photo.filename, photo.mime_type FROM order_photos AS photo
     JOIN orders ON orders.id = photo.order_id WHERE photo.id = ? AND ${authorization}`,
    )
      .bind(photoId, ...params)
      .first<Pick<OrderPhotoDbRow, "filename" | "mime_type">>();
  const notFound = () => errorResponse(404, "Foto no encontrada.");
  const photo = await lookup();
  if (!photo || !PHOTO_TYPES.has(photo.mime_type)) return notFound();
  const object = await env.PHOTOS.get(photo.filename);
  if (!object) return notFound();
  if (!(await lookup())) {
    await object.body.cancel();
    return notFound();
  }
  const headers = applySecurityHeaders(
    new Headers({
      "Content-Type": photo.mime_type,
      "Cache-Control": "private, no-store",
    }),
  );
  return new Response(object.body, { headers });
}

export async function rotatePublicLink(
  env: Env,
  orderId: string,
  workshopId: string,
): Promise<Response> {
  const token = generatePublicToken();
  const now = new Date().toISOString();
  const [updated] = await env.DB.batch([
    env.DB.prepare("UPDATE orders SET public_token = ? WHERE id = ? AND workshop_id = ?").bind(
      token,
      orderId,
      workshopId,
    ),
    env.DB.prepare(
      `UPDATE budget_otp_challenges SET invalidated_at = ?
       WHERE order_id = ? AND consumed_op_id IS NULL AND consumed_at IS NULL AND invalidated_at IS NULL
       AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND workshop_id = ? AND public_token = ?)`,
    ).bind(now, orderId, orderId, workshopId, token),
  ]);
  return updated?.meta.changes
    ? jsonResponse({ publicToken: token })
    : errorResponse(404, "Orden no encontrada.");
}
