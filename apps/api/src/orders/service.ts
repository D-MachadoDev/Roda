import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BUDGET_DECISIONS,
  type BudgetDecision,
  type BudgetItemDTO,
  type CreateOrderParsed,
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  type ListOrdersQueryParsed,
  ORDER_STATUSES,
  type OrderDetail,
  type OrderStatus,
  type OrderStatusEventDTO,
  type OrderSummary,
  type PaginatedOrdersResponse,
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

export function createOrder(
  database: LocalDatabase,
  workshopId: string,
  input: CreateOrderParsed,
): OrderDetail {
  const orderId = generateOrderId();
  const publicToken = generatePublicToken();
  const now = new Date().toISOString();
  const plateOrSerial = input.plateOrSerial ?? null;
  const eventId = randomUUID();
  const eventNote = "Orden registrada en el taller.";

  const budgetItems: BudgetItemDTO[] = input.budgetItems.map((item) => ({
    id: randomUUID(),
    description: item.description,
    quantity: item.quantity,
    unitPriceCop: item.unitPriceCop,
    lineTotalCop: item.quantity * item.unitPriceCop,
  }));

  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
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
      insertItem.run(
        item.id,
        orderId,
        item.description,
        item.quantity,
        item.unitPriceCop,
        position,
      );
    }

    database.sqlite
      .prepare(
        `INSERT INTO order_status_events (id, order_id, status, note, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(eventId, orderId, "received", eventNote, now);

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
