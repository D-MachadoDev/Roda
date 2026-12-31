import {
  createOrderSchema,
  formatValidationErrors,
  orderAttemptKeySchema,
  type WorkshopPublicDTO,
} from "@roda/shared";
import { generateOrderId, generatePublicToken, sha256Hex } from "./crypto.js";
import {
  buildOrderDetail,
  findOwnedOrder,
  isUniqueConstraintError,
  type OrderAttemptDbRow,
} from "./db.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";
import { buildOrderInsertStatements } from "./orders.js";
import { requireAuth } from "./session.js";

async function authorizeAttempt(
  request: Request,
  env: Env,
  url: URL,
  rawKey: string,
): Promise<
  { ok: true; workshop: WorkshopPublicDTO; key: string } | { ok: false; response: Response }
> {
  const noStore = { "Cache-Control": "no-store" };
  const auth = await requireAuth(request, env, url, noStore);
  if (!auth.ok) return auth;

  const expected = request.headers.get("X-Expected-Workshop-Id");
  if (!expected) {
    return {
      ok: false,
      response: errorResponse(400, "Falta el taller esperado.", noStore),
    };
  }
  if (expected !== auth.workshop.id) {
    return {
      ok: false,
      response: errorResponse(403, "Cambió el taller de la sesión.", noStore),
    };
  }

  const parsedKey = orderAttemptKeySchema.safeParse(rawKey);
  if (!parsedKey.success) {
    return {
      ok: false,
      response: errorResponse(400, "Identificador de intento inválido.", noStore),
    };
  }

  return { ok: true, workshop: auth.workshop, key: parsedKey.data };
}

export async function handleGetOrderAttempt(
  request: Request,
  env: Env,
  url: URL,
  rawKey: string,
): Promise<Response> {
  const noStore = { "Cache-Control": "no-store" };
  const access = await authorizeAttempt(request, env, url, rawKey);
  if (!access.ok) return access.response;

  try {
    const link = await env.DB.prepare(
      "SELECT order_id FROM order_creation_attempts WHERE workshop_id = ? AND attempt_key = ? LIMIT 1",
    )
      .bind(access.workshop.id, access.key)
      .first<{ order_id: string }>();

    if (!link) {
      return jsonResponse(
        {
          code: "ATTEMPT_NOT_VISIBLE",
          message: "Este intento aún no es visible.",
        },
        { status: 404 },
        noStore,
      );
    }

    const order = await findOwnedOrder(env.DB, link.order_id, access.workshop.id);
    if (!order) {
      return errorResponse(503, "No se pudo leer el intento.", noStore);
    }

    return jsonResponse(await buildOrderDetail(env.DB, order), { status: 200 }, noStore);
  } catch {
    return errorResponse(503, "No se pudo consultar el intento.", noStore);
  }
}

export async function handlePutOrderAttempt(
  request: Request,
  env: Env,
  url: URL,
  rawKey: string,
): Promise<Response> {
  const noStore = { "Cache-Control": "no-store" };
  const access = await authorizeAttempt(request, env, url, rawKey);
  if (!access.ok) return access.response;

  const body = await readJsonBody(request, undefined, noStore);
  if (!body.ok) return body.response;

  const parsed = createOrderSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 }, noStore);
  }

  const data = parsed.data;
  const normalized = {
    customerName: data.customerName,
    customerPhone: data.customerPhone,
    customerEmail: data.customerEmail,
    equipmentLabel: data.equipmentLabel,
    plateOrSerial: data.plateOrSerial ?? null,
    problemDescription: data.problemDescription,
    budgetItems: data.budgetItems.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPriceCop: item.unitPriceCop,
    })),
  };
  const payloadHash = await sha256Hex(JSON.stringify(normalized));

  const readAttempt = () =>
    env.DB.prepare(
      "SELECT order_id, payload_hash FROM order_creation_attempts WHERE workshop_id = ? AND attempt_key = ? LIMIT 1",
    )
      .bind(access.workshop.id, access.key)
      .first<OrderAttemptDbRow>();

  const resolveExisting = async (previous: OrderAttemptDbRow): Promise<Response> => {
    if (previous.payload_hash !== payloadHash) {
      return errorResponse(409, "Este intento pertenece a otra orden.", noStore);
    }
    const order = await findOwnedOrder(env.DB, previous.order_id, access.workshop.id);
    if (!order) {
      return errorResponse(503, "No se pudo leer la orden.", noStore);
    }
    return jsonResponse(await buildOrderDetail(env.DB, order), { status: 200 }, noStore);
  };

  try {
    const existing = await readAttempt();
    if (existing) {
      return resolveExisting(existing);
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const orderId = generateOrderId();
      const publicToken = generatePublicToken();
      const now = new Date().toISOString();
      const stmts = [
        ...buildOrderInsertStatements(env, orderId, access.workshop.id, publicToken, data, now),
        env.DB.prepare(
          `INSERT INTO order_creation_attempts (workshop_id, attempt_key, order_id, payload_hash, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(access.workshop.id, access.key, orderId, payloadHash, now),
      ];

      try {
        await env.DB.batch(stmts);
        const created = await findOwnedOrder(env.DB, orderId, access.workshop.id);
        if (!created) {
          return errorResponse(503, "No se pudo leer la orden.", noStore);
        }
        return jsonResponse(await buildOrderDetail(env.DB, created), { status: 201 }, noStore);
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        // Distinguish attempt_key race from random orders.id/public_token collision.
        const raced = await readAttempt();
        if (raced) {
          return resolveExisting(raced);
        }
        // Otherwise retry once with a fresh orderId and publicToken.
      }
    }

    return errorResponse(500, "No se pudo guardar el intento.", noStore);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const busy = /SQLITE_BUSY|database is locked/i.test(message);
    return errorResponse(busy ? 503 : 500, "No se pudo guardar el intento.", noStore);
  }
}
