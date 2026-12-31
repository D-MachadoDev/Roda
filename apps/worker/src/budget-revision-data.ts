import type { BudgetItemInput, PendingBudgetRevision } from "@roda/shared";
import type { D1Database } from "./env.js";

export interface PendingRevisionRow {
  id: string;
  base_version: number;
  base_total_cop: number;
  proposed_total_cop: number;
  delta_cop: number;
  reason: string;
  items_json: string;
  budget_hash: string;
  created_at: string;
}

export const pendingRevisionForOrder = `SELECT id, base_version, base_total_cop, proposed_total_cop,
  delta_cop, reason, items_json, budget_hash, created_at FROM budget_revisions
  WHERE order_id = ? AND status = 'pending'`;

export function findPendingRevision(db: D1Database, orderId: string) {
  return db.prepare(pendingRevisionForOrder).bind(orderId).first<PendingRevisionRow>();
}

export function revisionItems(row: PendingRevisionRow): BudgetItemInput[] {
  return JSON.parse(row.items_json);
}

export function mapPendingRevision(row?: PendingRevisionRow): PendingBudgetRevision | undefined {
  if (!row) return undefined;
  return {
    id: row.id,
    baseTotalCop: row.base_total_cop,
    proposedTotalCop: row.proposed_total_cop,
    deltaCop: row.delta_cop,
    reason: row.reason,
    items: revisionItems(row).map((item, index) => ({
      ...item,
      id: `${row.id}:${index}`,
      lineTotalCop: item.quantity * item.unitPriceCop,
    })),
    createdAt: row.created_at,
  };
}
