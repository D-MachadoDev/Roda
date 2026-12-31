import {
  type BudgetItemInput,
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  createBudgetRevisionSchema,
  editBudgetSchema,
  formatValidationErrors,
} from "@roda/shared";
import { generateEntityId, sha256Hex } from "./crypto.js";
import { buildOrderDetail, findOwnedOrder } from "./db.js";
import type { D1Database, D1PreparedStatement, Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";
import { requireAuth } from "./session.js";

const editable = `status IN ('received', 'diagnosing', 'awaiting_approval')
  AND (budget_decision IS NULL OR budget_decision = 'rejected')`;
const revisable = `status IN ('in_repair', 'awaiting_approval') AND budget_decision = 'approved'`;

type Action = "edit" | "propose" | "cancel";

export function replaceItems(
  db: D1Database,
  orderId: string,
  items: BudgetItemInput[],
  condition: string,
  ...bindings: string[]
) {
  return [
    db
      .prepare(`DELETE FROM budget_items WHERE order_id = ? AND ${condition}`)
      .bind(orderId, ...bindings),
    ...items.map((item, position) =>
      db
        .prepare(
          `INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position)
       SELECT ?, ?, ?, ?, ?, ? WHERE ${condition}`,
        )
        .bind(
          generateEntityId(),
          orderId,
          item.description,
          item.quantity,
          item.unitPriceCop,
          position,
          ...bindings,
        ),
    ),
  ];
}

export async function handleOrderBudget(
  request: Request,
  env: Env,
  url: URL,
  orderId: string,
  action: Action,
  revisionId?: string,
): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;
  const workshopId = auth.workshop.id;
  const order = await findOwnedOrder(env.DB, orderId, workshopId);
  if (!order) return errorResponse(404, "Orden no encontrada.");
  if (action === "cancel") {
    return changeBudget({
      env,
      order,
      workshopId,
      action,
      expectedVersion: order.version ?? 1,
      revisionId,
    });
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (action === "propose") {
    const parsed = createBudgetRevisionSchema.safeParse(body.value);
    if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
    return changeBudget({ env, order, workshopId, action, ...parsed.data });
  }

  const parsed = editBudgetSchema.safeParse(body.value);
  if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  return changeBudget({ env, order, workshopId, action, ...parsed.data });
}

async function changeBudget({
  env,
  order,
  workshopId,
  action,
  expectedVersion,
  revisionId: cancelId,
  items = [],
  reason = "",
}: {
  env: Env;
  order: NonNullable<Awaited<ReturnType<typeof findOwnedOrder>>>;
  workshopId: string;
  action: Action;
  expectedVersion: number;
  revisionId?: string;
  items?: BudgetItemInput[];
  reason?: string;
}) {
  const db = env.DB;
  const orderId = order.id;
  const now = new Date().toISOString();
  const eventId = generateEntityId();
  const revisionId = generateEntityId();
  const mark = "EXISTS (SELECT 1 FROM order_status_events WHERE id = ?)";
  const requiresPending =
    action === "cancel"
      ? "AND EXISTS (SELECT 1 FROM budget_revisions WHERE id = ? AND order_id = orders.id AND status = 'pending')"
      : "";
  const note =
    action === "edit"
      ? "Presupuesto actualizado"
      : action === "cancel"
        ? "Incremento de presupuesto cancelado"
        : `Incremento reportado: ${reason}`;
  if ((order.version ?? 1) !== expectedVersion) {
    return jsonResponse(
      {
        code: "ORDER_BUDGET_CONFLICT",
        message: "La orden cambió. Revisa los datos antes de intentarlo otra vez.",
        currentOrder: await buildOrderDetail(db, order),
      },
      { status: 409 },
    );
  }
  let proposal: D1PreparedStatement[] = [];
  if (action === "propose") {
    const { budgetTotalCop } = await buildOrderDetail(db, order);
    const proposedTotalCop = calculateBudgetTotalCop(items);
    if (proposedTotalCop <= budgetTotalCop) {
      return errorResponse(400, "El nuevo total debe superar el presupuesto aprobado.");
    }
    const budgetHash = await sha256Hex(
      JSON.stringify([revisionId, proposedTotalCop, canonicalBudgetPayload(items)]),
    );
    proposal = [
      db
        .prepare(
          `INSERT INTO budget_revisions
        (id, order_id, base_version, base_total_cop, proposed_total_cop, delta_cop, reason,
         items_json, status, budget_hash, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ? WHERE ${mark}`,
        )
        .bind(
          revisionId,
          orderId,
          order.budget_version,
          budgetTotalCop,
          proposedTotalCop,
          proposedTotalCop - budgetTotalCop,
          reason,
          JSON.stringify(items),
          budgetHash,
          now,
          eventId,
        ),
    ];
  }
  const statements = [
    db
      .prepare(
        `INSERT INTO order_status_events (id, order_id, status, note, created_at)
       SELECT ?, id, status, ?, ? FROM orders
       WHERE id = ? AND workshop_id = ? AND version = ?
         AND ${action === "edit" ? editable : revisable} ${requiresPending}`,
      )
      .bind(
        eventId,
        note,
        now,
        orderId,
        workshopId,
        expectedVersion,
        ...(action === "cancel" ? [cancelId] : []),
      ),
    db
      .prepare(
        `UPDATE budget_otp_challenges SET invalidated_at = ?
       WHERE order_id = ? AND invalidated_at IS NULL AND consumed_at IS NULL AND ${mark}`,
      )
      .bind(now, orderId, eventId),
    ...(action === "edit"
      ? replaceItems(db, orderId, items, mark, eventId)
      : [
          db
            .prepare(
              `UPDATE budget_revisions SET status = 'superseded', decided_at = ?
         WHERE order_id = ? AND status = 'pending' AND ${mark}`,
            )
            .bind(now, orderId, eventId),
        ]),
    ...proposal,
    db
      .prepare(
        `UPDATE orders SET version = version + 1, updated_at = ?
       ${
         action === "edit"
           ? `, budget_version = budget_version + 1, budget_decision = NULL,
         budget_customer_note = NULL, budget_decision_at = NULL, budget_approval_hash = NULL,
         budget_approval_method = NULL, budget_verified_at = NULL`
           : ""
       }
       WHERE id = ? AND ${mark}`,
      )
      .bind(now, orderId, eventId),
  ];
  const [written] = await db.batch(statements);
  const fresh = await findOwnedOrder(db, orderId, workshopId);
  if (!fresh) return errorResponse(404, "Orden no encontrada.");
  const currentOrder = await buildOrderDetail(db, fresh);
  if (written?.meta.changes !== 1) {
    return jsonResponse(
      {
        code: "ORDER_BUDGET_CONFLICT",
        message: "El presupuesto o la orden cambió. Revisa los datos antes de intentarlo otra vez.",
        currentOrder,
      },
      { status: 409 },
    );
  }
  return jsonResponse(currentOrder, { status: action === "propose" ? 201 : 200 });
}
