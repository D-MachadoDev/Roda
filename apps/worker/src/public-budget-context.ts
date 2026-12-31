import { computeBudgetHash, isVerifiedApprovalMethod } from "./budget-policy.js";
import { findPendingRevision, revisionItems } from "./budget-revision-data.js";
import type { BudgetItemDbRow, OrderDbRow } from "./db.js";
import type { Env } from "./env.js";
import { jsonResponse } from "./http.js";

export function hasVerifiedDecision(order: OrderDbRow, budgetHash: string) {
  return (
    (order.budget_decision === "approved" || order.budget_decision === "rejected") &&
    isVerifiedApprovalMethod(order.budget_approval_method) &&
    order.budget_approval_hash === budgetHash
  );
}

export function budgetAlreadyDecided() {
  return jsonResponse(
    {
      code: "BUDGET_ALREADY_DECIDED",
      message: "Ya registraste una respuesta para este presupuesto.",
    },
    { status: 409 },
  );
}

export async function budgetContext(env: Env, order: OrderDbRow, revisionId?: string) {
  const revision = await findPendingRevision(env.DB, order.id);
  if ((revision?.id ?? null) !== (revisionId ?? null)) return null;
  const items = revision ? revisionItems(revision) : await loadBudgetItemsForHash(env.DB, order.id);
  const currentHash = await computeBudgetHash(items);
  const hash = revision?.budget_hash ?? currentHash;
  const eligibleOrder = `EXISTS (
    SELECT 1 FROM orders WHERE id = ? AND public_token = ? AND version = ?
    ${
      revision
        ? `AND budget_decision = 'approved'
      AND status IN ('in_repair', 'awaiting_approval')
      AND EXISTS (SELECT 1 FROM budget_revisions r WHERE r.id = ? AND r.order_id = orders.id
        AND r.budget_hash = ? AND r.status = 'pending' AND r.base_version = orders.budget_version)`
        : `AND NOT EXISTS (SELECT 1 FROM budget_revisions WHERE order_id = orders.id AND status = 'pending')
      AND NOT COALESCE(budget_decision IN ('approved', 'rejected')
        AND budget_approval_method IN ('email_otp', 'sms_otp') AND budget_approval_hash = ?, 0)`
    }
  )`;
  const bindings = [
    order.id,
    order.public_token,
    order.version ?? 1,
    ...(revision ? [revision.id] : []),
    hash,
  ];
  return { revision, items, currentHash, hash, eligibleOrder, bindings };
}

export function budgetRevisionChanged() {
  return jsonResponse(
    {
      code: "BUDGET_CHANGED",
      message: "El presupuesto cambió. Revísalo y solicita un código nuevo.",
    },
    { status: 409 },
  );
}

async function loadBudgetItemsForHash(db: Env["DB"], orderId: string) {
  const res = await db
    .prepare(
      "SELECT description, quantity, unit_price_cop FROM budget_items WHERE order_id = ? ORDER BY position ASC",
    )
    .bind(orderId)
    .all<Pick<BudgetItemDbRow, "description" | "quantity" | "unit_price_cop">>();
  return res.results.map((row) => ({
    description: row.description,
    quantity: row.quantity,
    unitPriceCop: row.unit_price_cop,
  }));
}
