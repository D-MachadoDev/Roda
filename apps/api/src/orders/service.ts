import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type BudgetItemDTO,
  type CreateOrderParsed,
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  type OrderDetail,
  type OrderStatusEventDTO,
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
