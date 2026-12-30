import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BUDGET_DECISIONS,
  type BudgetDecision,
  type BudgetItemDTO,
  type CreateOrderParsed,
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  isBudgetGatedStatus,
  type ListOrdersQueryParsed,
  ORDER_STATUSES,
  type OrderDetail,
  type OrderStatus,
  type OrderStatusEventDTO,
  type OrderSummary,
  type PaginatedOrdersResponse,
  type UpdateOrderStatusInput,
} from "@roda/shared";
import type { LocalDatabase } from "../db/client.js";

function generateOrderId(): string {
  return `OT-${randomBytes(4).toString("hex").toUpperCase()}`;
}

function generatePublicToken(): string {
  return randomBytes(24).toString("base64url");
}

function computeBudgetHash(
  items: ReadonlyArray<Pick<BudgetItemDTO, "description" | "quantity" | "unitPriceCop">>,
): string | null {
  if (items.length === 0) {
    return null;
  }
  return createHash("sha256").update(canonicalBudgetPayload(items)).digest("hex");
}

function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function toOrderStatus(value: string): OrderStatus {
  if ((ORDER_STATUSES as readonly string[]).includes(value)) {
    return value as OrderStatus;
  }
  return "received";
}

function toBudgetDecision(value: string | null): BudgetDecision | null {
  if (value !== null && (BUDGET_DECISIONS as readonly string[]).includes(value)) {
    return value as BudgetDecision;
  }
  return null;
}

interface OrderListRow {
  id: string;
  public_token: string;
  customer_name: string;
  customer_phone: string;
  equipment_label: string;
  plate_or_serial: string | null;
  status: string;
  version: number;
  budget_decision: string | null;
  created_at: string;
  updated_at: string;
}

function loadTotalsByOrderId(database: LocalDatabase, orderIds: string[]): Map<string, number> {
  const totals = new Map<string, number>();
  if (orderIds.length === 0) {
    return totals;
  }

  const placeholders = orderIds.map(() => "?").join(", ");
  const rows = database.sqlite
    .prepare(
      `SELECT order_id, quantity, unit_price_cop
       FROM budget_items
       WHERE order_id IN (${placeholders})`,
    )
    .all(...orderIds) as Array<{
    order_id: string;
    quantity: number;
    unit_price_cop: number;
  }>;

  const grouped = new Map<string, Array<{ quantity: number; unitPriceCop: number }>>();
  for (const row of rows) {
    const existing = grouped.get(row.order_id) ?? [];
    existing.push({
      quantity: row.quantity,
      unitPriceCop: row.unit_price_cop,
    });
    grouped.set(row.order_id, existing);
  }

  for (const [orderId, items] of grouped) {
    totals.set(orderId, calculateBudgetTotalCop(items));
  }
  return totals;
}

export function listOrders(
  database: LocalDatabase,
  workshopId: string,
  query: ListOrdersQueryParsed,
): PaginatedOrdersResponse {
  const conditions: string[] = ["workshop_id = ?"];
  const params: string[] = [workshopId];

  if (query.status) {
    conditions.push("status = ?");
    params.push(query.status);
  }

  if (query.q) {
    const pattern = `%${escapeLikePattern(query.q.toLowerCase())}%`;
    conditions.push(
      `(
        LOWER(id) LIKE ? ESCAPE '\\'
        OR LOWER(customer_name) LIKE ? ESCAPE '\\'
        OR LOWER(customer_phone) LIKE ? ESCAPE '\\'
        OR LOWER(equipment_label) LIKE ? ESCAPE '\\'
        OR LOWER(COALESCE(plate_or_serial, '')) LIKE ? ESCAPE '\\'
        OR LOWER(problem_description) LIKE ? ESCAPE '\\'
      )`,
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const whereSql = conditions.join(" AND ");
  const totalRow = database.sqlite
    .prepare(`SELECT COUNT(*) AS value FROM orders WHERE ${whereSql}`)
    .get(...params) as { value: number } | undefined;

  const total = totalRow?.value ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);
  const offset = (query.page - 1) * query.pageSize;

  const rows = database.sqlite
    .prepare(
      `SELECT
        id, public_token, customer_name, customer_phone, equipment_label,
        plate_or_serial, status, version, budget_decision, created_at, updated_at
       FROM orders
       WHERE ${whereSql}
       ORDER BY updated_at DESC, created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, query.pageSize, offset) as unknown as OrderListRow[];

  const totals = loadTotalsByOrderId(
    database,
    rows.map((row) => row.id),
  );

  const items: OrderSummary[] = rows.map((row) => ({
    id: row.id,
    publicToken: row.public_token,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    equipmentLabel: row.equipment_label,
    plateOrSerial: row.plate_or_serial,
    status: toOrderStatus(row.status),
    version: row.version ?? 1,
    budgetTotalCop: totals.get(row.id) ?? 0,
    budgetDecision: toBudgetDecision(row.budget_decision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages,
  };
}

interface OrderRow {
  id: string;
  workshop_id: string;
  public_token: string;
  customer_name: string;
  customer_phone: string;
  equipment_label: string;
  plate_or_serial: string | null;
  problem_description: string;
  status: string;
  version: number;
  budget_decision: string | null;
  budget_customer_note: string | null;
  budget_decision_at: string | null;
  budget_approval_method: string | null;
  budget_approval_hash: string | null;
  created_at: string;
  updated_at: string;
}

function buildOrderDetail(database: LocalDatabase, row: OrderRow): OrderDetail {
  const itemRows = database.sqlite
    .prepare(
      `SELECT id, description, quantity, unit_price_cop
       FROM budget_items
       WHERE order_id = ?
       ORDER BY position ASC`,
    )
    .all(row.id) as Array<{
    id: string;
    description: string;
    quantity: number;
    unit_price_cop: number;
  }>;

  const budgetItems: BudgetItemDTO[] = itemRows.map((item) => ({
    id: item.id,
    description: item.description,
    quantity: item.quantity,
    unitPriceCop: item.unit_price_cop,
    lineTotalCop: item.quantity * item.unit_price_cop,
  }));

  const eventRows = database.sqlite
    .prepare(
      `SELECT id, status, note, created_at
       FROM order_status_events
       WHERE order_id = ?
       ORDER BY created_at ASC`,
    )
    .all(row.id) as Array<{
    id: string;
    status: string;
    note: string | null;
    created_at: string;
  }>;

  const statusHistory: OrderStatusEventDTO[] = eventRows.map((event) => ({
    id: event.id,
    status: toOrderStatus(event.status),
    note: event.note,
    createdAt: event.created_at,
  }));

  const budgetTotalCop = calculateBudgetTotalCop(budgetItems);
  const budgetHash = computeBudgetHash(budgetItems);
  const decision = toBudgetDecision(row.budget_decision);
  const isVerified =
    decision !== null &&
    row.budget_approval_method === "sms_otp" &&
    Boolean(row.budget_approval_hash) &&
    budgetHash !== null &&
    row.budget_approval_hash === budgetHash;

  const approval =
    decision && row.budget_decision_at
      ? {
          decision,
          customerNote: row.budget_customer_note,
          decidedAt: row.budget_decision_at,
          verified: isVerified,
          verificationMethod:
            row.budget_approval_method === "sms_otp" ? ("sms_otp" as const) : null,
          budgetHash: row.budget_approval_hash ?? null,
        }
      : null;

  let budgetVerificationState: OrderDetail["budgetVerificationState"] = "pending";
  if (budgetItems.length === 0) {
    budgetVerificationState = "missing_budget";
  } else if (decision === "approved" && isVerified) {
    budgetVerificationState = "approved_verified";
  } else if (decision === "rejected" && isVerified) {
    budgetVerificationState = "rejected_verified";
  } else if (decision && row.budget_approval_method === "sms_otp") {
    budgetVerificationState = "stale";
  } else if (decision) {
    budgetVerificationState = "unverified_legacy";
  }

  return {
    id: row.id,
    publicToken: row.public_token,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    equipmentLabel: row.equipment_label,
    plateOrSerial: row.plate_or_serial,
    problemDescription: row.problem_description,
    status: toOrderStatus(row.status),
    version: row.version ?? 1,
    budgetTotalCop,
    budgetDecision: decision,
    budgetItems,
    photos: [],
    statusHistory,
    approval,
    budgetHash,
    budgetVerificationState,
    isFreeBudget: budgetItems.length > 0 && budgetTotalCop === 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function findOwnedOrderRow(
  database: LocalDatabase,
  orderId: string,
  workshopId: string,
): OrderRow | undefined {
  return database.sqlite
    .prepare(
      `SELECT
        id, workshop_id, public_token, customer_name, customer_phone,
        equipment_label, plate_or_serial, problem_description, status,
        version, budget_decision, budget_customer_note, budget_decision_at,
        budget_approval_method, budget_approval_hash, created_at, updated_at
       FROM orders
       WHERE id = ? AND workshop_id = ?
       LIMIT 1`,
    )
    .get(orderId, workshopId) as OrderRow | undefined;
}

export function getOrderDetail(
  database: LocalDatabase,
  workshopId: string,
  orderId: string,
): OrderDetail | null {
  const row = findOwnedOrderRow(database, orderId, workshopId);
  if (!row) {
    return null;
  }
  return buildOrderDetail(database, row);
}

export type UpdateOrderStatusResult =
  | { ok: true; order: OrderDetail }
  | {
      ok: false;
      status: 404 | 409 | 428;
      code?: "ORDER_VERSION_REQUIRED" | "ORDER_STATUS_CONFLICT" | "BUDGET_APPROVAL_REQUIRED";
      message: string;
      currentOrder?: OrderDetail;
    };

export function updateOrderStatus(
  database: LocalDatabase,
  workshopId: string,
  orderId: string,
  input: UpdateOrderStatusInput,
): UpdateOrderStatusResult {
  const now = new Date().toISOString();
  const eventId = randomUUID();
  let committed = false;

  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    // Relee la orden y los conceptos dentro de BEGIN IMMEDIATE para evitar datos viejos.
    const existing = findOwnedOrderRow(database, orderId, workshopId);
    if (!existing) {
      return { ok: false, status: 404, message: "Orden no encontrada." };
    }

    const currentOrder = buildOrderDetail(database, existing);

    // Reintento idempotente: se consulta antes de expectedVersion y dentro del ámbito del taller.
    if (input.clientRequestId) {
      const priorEvent = database.sqlite
        .prepare(
          `SELECT id FROM order_status_events
           WHERE order_id = ? AND client_request_id = ?
           LIMIT 1`,
        )
        .get(orderId, input.clientRequestId) as { id: string } | undefined;
      if (priorEvent) {
        return { ok: true, order: currentOrder };
      }
    }

    if (input.expectedVersion === undefined) {
      return {
        ok: false,
        status: 428,
        code: "ORDER_VERSION_REQUIRED",
        message:
          "Falta la versión actual de la orden. Recarga la página antes de cambiar el estado.",
        currentOrder,
      };
    }

    if (existing.version !== input.expectedVersion) {
      return {
        ok: false,
        status: 409,
        code: "ORDER_STATUS_CONFLICT",
        message: "La orden cambió en otro dispositivo o pestaña antes de guardar tu cambio.",
        currentOrder,
      };
    }

    if (existing.status === input.status && !input.note) {
      return { ok: true, order: currentOrder };
    }

    if (
      isBudgetGatedStatus(input.status) &&
      currentOrder.budgetVerificationState !== "approved_verified"
    ) {
      return {
        ok: false,
        status: 409,
        code: "BUDGET_APPROVAL_REQUIRED",
        message: "No puedes avanzar a esta etapa sin el presupuesto aprobado.",
        currentOrder,
      };
    }

    const updateInfo = database.sqlite
      .prepare(
        `UPDATE orders
         SET status = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND workshop_id = ? AND version = ?`,
      )
      .run(input.status, now, orderId, workshopId, input.expectedVersion);

    if (updateInfo.changes === 0) {
      const latest = findOwnedOrderRow(database, orderId, workshopId);
      return {
        ok: false,
        status: 409,
        code: "ORDER_STATUS_CONFLICT",
        message: "La orden cambió en otro dispositivo o pestaña antes de guardar tu cambio.",
        currentOrder: latest ? buildOrderDetail(database, latest) : undefined,
      };
    }

    database.sqlite
      .prepare(
        `INSERT INTO order_status_events (id, order_id, status, note, client_request_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, orderId, input.status, input.note ?? null, input.clientRequestId ?? null, now);

    database.sqlite.exec("COMMIT");
    committed = true;

    const updated = findOwnedOrderRow(database, orderId, workshopId);
    if (!updated) {
      throw new Error("No se pudo leer la orden actualizada.");
    }
    return { ok: true, order: buildOrderDetail(database, updated) };
  } finally {
    if (!committed) {
      try {
        database.sqlite.exec("ROLLBACK");
      } catch {
        // Transacción ya cerrada por el motor.
      }
    }
  }
}

function insertOrderRows(
  database: LocalDatabase,
  workshopId: string,
  input: CreateOrderParsed,
  orderId: string,
  publicToken: string,
  now: string,
  eventId: string,
  eventNote: string,
): { plateOrSerial: string | null; budgetItems: BudgetItemDTO[] } {
  const plateOrSerial = input.plateOrSerial ?? null;
  const budgetItems: BudgetItemDTO[] = input.budgetItems.map((item) => ({
    id: randomUUID(),
    description: item.description,
    quantity: item.quantity,
    unitPriceCop: item.unitPriceCop,
    lineTotalCop: item.quantity * item.unitPriceCop,
  }));

  database.sqlite
    .prepare(
      `INSERT INTO orders (
        id, workshop_id, public_token, customer_name, customer_phone,
        equipment_label, plate_or_serial, problem_description, status,
        version, budget_decision, budget_customer_note, budget_decision_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      orderId,
      workshopId,
      publicToken,
      input.customerName,
      input.customerPhone,
      input.equipmentLabel,
      plateOrSerial,
      input.problemDescription,
      "received",
      1,
      null,
      null,
      null,
      now,
      now,
    );

  const insertItem = database.sqlite.prepare(
    `INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const [position, item] of budgetItems.entries()) {
    insertItem.run(item.id, orderId, item.description, item.quantity, item.unitPriceCop, position);
  }

  database.sqlite
    .prepare(
      `INSERT INTO order_status_events (id, order_id, status, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(eventId, orderId, "received", eventNote, now);

  return { plateOrSerial, budgetItems };
}

function buildCreatedOrderDetail(
  input: CreateOrderParsed,
  orderId: string,
  publicToken: string,
  now: string,
  eventId: string,
  eventNote: string,
  plateOrSerial: string | null,
  budgetItems: BudgetItemDTO[],
): OrderDetail {
  const statusHistory: OrderStatusEventDTO[] = [
    {
      id: eventId,
      status: "received",
      note: eventNote,
      createdAt: now,
    },
  ];
  const budgetTotalCop = calculateBudgetTotalCop(budgetItems);
  const budgetHash = computeBudgetHash(budgetItems);

  return {
    id: orderId,
    publicToken,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    equipmentLabel: input.equipmentLabel,
    plateOrSerial,
    problemDescription: input.problemDescription,
    status: "received",
    version: 1,
    budgetTotalCop,
    budgetDecision: null,
    budgetItems,
    photos: [],
    statusHistory,
    approval: null,
    budgetHash,
    budgetVerificationState: budgetItems.length > 0 ? "pending" : "missing_budget",
    isFreeBudget: budgetItems.length > 0 && budgetTotalCop === 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function createOrder(
  database: LocalDatabase,
  workshopId: string,
  input: CreateOrderParsed,
): OrderDetail {
  const orderId = generateOrderId();
  const publicToken = generatePublicToken();
  const now = new Date().toISOString();
  const eventId = randomUUID();
  const eventNote = "Orden registrada en el taller.";

  let inserted: { plateOrSerial: string | null; budgetItems: BudgetItemDTO[] };
  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    inserted = insertOrderRows(
      database,
      workshopId,
      input,
      orderId,
      publicToken,
      now,
      eventId,
      eventNote,
    );
    database.sqlite.exec("COMMIT");
  } catch (error) {
    // Si SQLite ya revirtió la transacción, no ocultamos el error original.
    try {
      database.sqlite.exec("ROLLBACK");
    } catch {
      // Transacción ya cerrada por el motor.
    }
    throw error;
  }

  return buildCreatedOrderDetail(
    input,
    orderId,
    publicToken,
    now,
    eventId,
    eventNote,
    inserted.plateOrSerial,
    inserted.budgetItems,
  );
}

function hashCreateOrderPayload(input: CreateOrderParsed): string {
  const normalized = {
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    equipmentLabel: input.equipmentLabel,
    plateOrSerial: input.plateOrSerial ?? null,
    problemDescription: input.problemDescription,
    budgetItems: input.budgetItems.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPriceCop: item.unitPriceCop,
    })),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function isSqliteBusyError(error: unknown): boolean {
  return error instanceof Error && /SQLITE_BUSY|database is locked/.test(error.message);
}

export type GetOrderAttemptResult =
  | { ok: true; order: OrderDetail }
  | { ok: false; status: 404; code: "ATTEMPT_NOT_VISIBLE"; message: string }
  | { ok: false; status: 503; message: string };

export function getOrderAttempt(
  database: LocalDatabase,
  workshopId: string,
  attemptKey: string,
): GetOrderAttemptResult {
  try {
    const link = database.sqlite
      .prepare(
        `SELECT order_id
         FROM order_creation_attempts
         WHERE workshop_id = ? AND attempt_key = ?
         LIMIT 1`,
      )
      .get(workshopId, attemptKey) as { order_id: string } | undefined;
    if (!link) {
      return {
        ok: false,
        status: 404,
        code: "ATTEMPT_NOT_VISIBLE",
        message: "Este intento aún no es visible.",
      };
    }

    const row = findOwnedOrderRow(database, link.order_id, workshopId);
    if (!row) {
      return { ok: false, status: 503, message: "No se pudo leer el intento." };
    }
    return { ok: true, order: buildOrderDetail(database, row) };
  } catch {
    return { ok: false, status: 503, message: "No se pudo consultar el intento." };
  }
}

export type CreateOrderAttemptResult =
  | { ok: true; status: 200 | 201; order: OrderDetail }
  | { ok: false; status: 409 | 500 | 503; message: string };

export function createOrderForAttempt(
  database: LocalDatabase,
  workshopId: string,
  attemptKey: string,
  input: CreateOrderParsed,
): CreateOrderAttemptResult {
  const payloadHash = hashCreateOrderPayload(input);
  const now = new Date().toISOString();
  const orderId = generateOrderId();
  const publicToken = generatePublicToken();
  const eventId = randomUUID();
  const eventNote = "Orden registrada en el taller.";
  let committed = false;

  try {
    database.sqlite.exec("BEGIN IMMEDIATE");
    const previous = database.sqlite
      .prepare(
        `SELECT order_id, payload_hash
         FROM order_creation_attempts
         WHERE workshop_id = ? AND attempt_key = ?
         LIMIT 1`,
      )
      .get(workshopId, attemptKey) as { order_id: string; payload_hash: string } | undefined;

    if (previous) {
      if (previous.payload_hash !== payloadHash) {
        return {
          ok: false,
          status: 409,
          message: "Este intento pertenece a otra orden.",
        };
      }
      const existing = findOwnedOrderRow(database, previous.order_id, workshopId);
      if (!existing) {
        return { ok: false, status: 503, message: "No se pudo leer la orden." };
      }
      return { ok: true, status: 200, order: buildOrderDetail(database, existing) };
    }

    const inserted = insertOrderRows(
      database,
      workshopId,
      input,
      orderId,
      publicToken,
      now,
      eventId,
      eventNote,
    );

    database.sqlite
      .prepare(
        `INSERT INTO order_creation_attempts (workshop_id, attempt_key, order_id, payload_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(workshopId, attemptKey, orderId, payloadHash, now);

    database.sqlite.exec("COMMIT");
    committed = true;

    return {
      ok: true,
      status: 201,
      order: buildCreatedOrderDetail(
        input,
        orderId,
        publicToken,
        now,
        eventId,
        eventNote,
        inserted.plateOrSerial,
        inserted.budgetItems,
      ),
    };
  } catch (error) {
    return {
      ok: false,
      status: isSqliteBusyError(error) ? 503 : 500,
      message: "No se pudo guardar el intento.",
    };
  } finally {
    if (!committed) {
      try {
        database.sqlite.exec("ROLLBACK");
      } catch {
        // Transacción ya cerrada por el motor.
      }
    }
  }
}
