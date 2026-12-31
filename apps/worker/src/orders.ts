import {
  type CreateOrderParsed,
  createOrderSchema,
  formatValidationErrors,
  listOrdersQuerySchema,
  type PaginatedOrdersResponse,
  updateCustomerEmailSchema,
} from "@roda/shared";
import { generateEntityId, generateOrderId, generatePublicToken } from "./crypto.js";
import { buildOrderDetail, buildOrderSummaries, findOwnedOrder, type OrderDbRow } from "./db.js";
import { type Env, isProductionEnv } from "./env.js";
import {
  errorResponse,
  escapeLikePattern,
  jsonResponse,
  parseDelayMs,
  readJsonBody,
  sleep,
} from "./http.js";

import { requireAuth } from "./session.js";
export function buildOrderInsertStatements(
  env: Env,
  orderId: string,
  workshopId: string,
  publicToken: string,
  data: CreateOrderParsed,
  now: string,
) {
  const stmts = [
    env.DB.prepare(
      `INSERT INTO orders (
        id, workshop_id, public_token, customer_name, customer_phone, customer_email,
        equipment_label, plate_or_serial, problem_description, status,
        budget_decision, budget_customer_note, budget_decision_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', NULL, NULL, NULL, ?, ?)`,
    ).bind(
      orderId,
      workshopId,
      publicToken,
      data.customerName,
      data.customerPhone,
      data.customerEmail ?? null,
      data.equipmentLabel,
      data.plateOrSerial ?? null,
      data.problemDescription,
      now,
      now,
    ),
  ];

  for (const [position, item] of data.budgetItems.entries()) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(
        generateEntityId(),
        orderId,
        item.description,
        item.quantity,
        item.unitPriceCop,
        position,
      ),
    );
  }

  stmts.push(
    env.DB.prepare(
      `INSERT INTO order_status_events (id, order_id, status, note, created_at)
       VALUES (?, ?, 'received', 'Orden registrada en el taller.', ?)`,
    ).bind(generateEntityId(), orderId, now),
  );

  return stmts;
}

export async function handleListOrders(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;

  const queryObj: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    queryObj[key] = value;
  }

  const parsed = listOrdersQuerySchema.safeParse(queryObj);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  if (!isProductionEnv(env)) {
    const delayMs = parseDelayMs(url.searchParams.get("delayMs"));
    if (delayMs > 0) {
      await sleep(delayMs);
    }
  }

  const { status, q, page, pageSize } = parsed.data;
  const conditions: string[] = ["workshop_id = ?"];
  const params: unknown[] = [auth.workshop.id];

  if (status) {
    conditions.push("status = ?");
    params.push(status);
  }

  if (q) {
    const pattern = `%${escapeLikePattern(q.toLowerCase())}%`;
    conditions.push(
      `(LOWER(id) LIKE ? ESCAPE '\\'
        OR LOWER(customer_name) LIKE ? ESCAPE '\\'
        OR LOWER(customer_phone) LIKE ? ESCAPE '\\'
        OR LOWER(equipment_label) LIKE ? ESCAPE '\\'
        OR LOWER(COALESCE(plate_or_serial, '')) LIKE ? ESCAPE '\\'
        OR LOWER(problem_description) LIKE ? ESCAPE '\\')`,
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const whereSql = conditions.join(" AND ");
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS value FROM orders WHERE ${whereSql}`)
    .bind(...params)
    .first<{ value: number }>();

  const total = Number(totalRow?.value ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const offset = (page - 1) * pageSize;

  const rowsRes = await env.DB.prepare(
    `SELECT orders.*, EXISTS (
       SELECT 1 FROM budget_revisions r WHERE r.order_id = orders.id AND r.status = 'pending'
     ) AS has_pending_budget_revision
     FROM orders
     WHERE ${whereSql}
     ORDER BY updated_at DESC, created_at DESC
     LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<OrderDbRow & { has_pending_budget_revision: number }>();

  const payload: PaginatedOrdersResponse = {
    items: await buildOrderSummaries(env.DB, rowsRes.results),
    page,
    pageSize,
    total,
    totalPages,
  };

  return jsonResponse(payload, { status: 200 });
}

export async function handleCreateOrder(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createOrderSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const now = new Date().toISOString();
  const orderId = generateOrderId();
  const publicToken = generatePublicToken();
  const stmts = buildOrderInsertStatements(
    env,
    orderId,
    auth.workshop.id,
    publicToken,
    parsed.data,
    now,
  );

  await env.DB.batch(stmts);

  const created = await findOwnedOrder(env.DB, orderId, auth.workshop.id);
  if (!created) {
    return errorResponse(500, "No se pudo cargar la orden creada.");
  }

  return jsonResponse(await buildOrderDetail(env.DB, created), { status: 201 });
}

export async function handleGetOrder(
  request: Request,
  env: Env,
  url: URL,
  orderId: string,
): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;

  const order = await findOwnedOrder(env.DB, orderId, auth.workshop.id);
  if (!order) {
    return errorResponse(404, "Orden no encontrada.");
  }

  return jsonResponse(await buildOrderDetail(env.DB, order), { status: 200 });
}

export async function handleUpdateCustomerEmail(
  request: Request,
  env: Env,
  url: URL,
  orderId: string,
): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;
  const workshopId = auth.workshop.id;
  const order = await findOwnedOrder(env.DB, orderId, workshopId);
  if (!order) return errorResponse(404, "Orden no encontrada.");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = updateCustomerEmailSchema.safeParse(body.value);
  if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  const { customerEmail, expectedVersion } = parsed.data;
  const eligibleOrder = "id = ? AND workshop_id = ? AND version = ? AND status != 'delivered'";
  const now = new Date().toISOString();
  const [_, update] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE budget_otp_challenges SET invalidated_at = ?
       WHERE order_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL
         AND EXISTS (SELECT 1 FROM orders WHERE ${eligibleOrder} AND customer_email IS NOT ?)`,
    ).bind(now, orderId, orderId, workshopId, expectedVersion, customerEmail),
    env.DB.prepare(
      `UPDATE orders SET customer_email = ?, version = version + 1, updated_at = ?
       WHERE ${eligibleOrder}`,
    ).bind(customerEmail, now, orderId, workshopId, expectedVersion),
  ]);
  if (update?.meta.changes !== 1) {
    return errorResponse(409, "La orden cambió o ya fue entregada. Vuelve a cargarla.");
  }

  const current = await findOwnedOrder(env.DB, orderId, workshopId);
  if (!current) return errorResponse(404, "Orden no encontrada.");
  return jsonResponse(await buildOrderDetail(env.DB, current));
}
