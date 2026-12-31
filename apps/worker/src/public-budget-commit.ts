import type { BudgetDecision, BudgetItemInput } from "@roda/shared";
import type { PendingRevisionRow } from "./budget-revision-data.js";
import { generateEntityId } from "./crypto.js";
import type { BudgetOtpChallengeDbRow, OrderDbRow } from "./db.js";
import type { Env } from "./env.js";
import { replaceItems } from "./order-budget.js";

export async function commitBudgetDecision({
  env,
  revision,
  match,
  challenge,
  items,
  eligibleOrder,
  bindings,
  currentBudgetHash,
  currentHash,
  decision,
  customerNote,
  nowIso,
}: {
  env: Env;
  revision: PendingRevisionRow | null;
  match: OrderDbRow;
  challenge: BudgetOtpChallengeDbRow;
  items: BudgetItemInput[];
  eligibleOrder: string;
  bindings: (string | number | null)[];
  currentBudgetHash: string;
  currentHash: string;
  decision: BudgetDecision;
  customerNote?: string;
  nowIso: string;
}) {
  const baseNote =
    decision === "approved"
      ? "Respuesta de aprobación verificada por correo desde el enlace público."
      : "Respuesta de rechazo verificada por correo desde el enlace público.";
  const revisionNote =
    decision === "approved"
      ? "Incremento de presupuesto aprobado por correo"
      : "Incremento de presupuesto rechazado por correo";
  const resultNote = revision ? revisionNote : baseNote;
  const eventNote = customerNote ? `${resultNote} Nota: ${customerNote}` : resultNote;

  const consumeOpId = generateEntityId();
  const consumedByOperation =
    "EXISTS (SELECT 1 FROM budget_otp_challenges WHERE id = ? AND consumed_op_id = ?)";
  const revisionWrites = revision
    ? [
        ...(decision === "approved"
          ? replaceItems(env.DB, match.id, items, consumedByOperation, challenge.id, consumeOpId)
          : []),
        env.DB.prepare(
          `UPDATE budget_revisions SET status = ?, decided_at = ?, decision_note = ?,
       approval_method = 'email_otp', verified_at = ?
       WHERE id = ? AND order_id = ? AND status = 'pending' AND ${consumedByOperation}`,
        ).bind(
          decision,
          nowIso,
          customerNote ?? null,
          nowIso,
          revision.id,
          match.id,
          challenge.id,
          consumeOpId,
        ),
        env.DB.prepare(
          `UPDATE orders SET version = version + 1, updated_at = ?
       ${decision === "approved" ? ", budget_version = budget_version + 1, budget_approval_hash = ?, budget_verified_at = ?" : ""}
       WHERE id = ? AND ${consumedByOperation}`,
        ).bind(
          nowIso,
          ...(decision === "approved" ? [currentHash, nowIso] : []),
          match.id,
          challenge.id,
          consumeOpId,
        ),
      ]
    : [];
  const batchResults = await env.DB.batch([
    env.DB.prepare(
      `UPDATE budget_otp_challenges
       SET consumed_at = ?,
           consumed_op_id = ?
       WHERE id = ? AND order_id = ?
         AND consumed_at IS NULL
         AND consumed_op_id IS NULL
         AND queue_confirmed_at IS NOT NULL
         AND invalidated_at IS NULL
         AND expires_at > ?
         AND decision = ?
         AND budget_hash = ?
         AND attempts < max_attempts
         AND ${eligibleOrder}`,
    ).bind(
      nowIso,
      consumeOpId,
      challenge.id,
      match.id,
      nowIso,
      decision,
      currentBudgetHash,
      ...bindings,
    ),
    env.DB.prepare(
      `UPDATE budget_otp_challenges
       SET invalidated_at = ?
       WHERE order_id = ?
         AND consumed_at IS NULL
         AND invalidated_at IS NULL
         AND EXISTS (
           SELECT 1 FROM budget_otp_challenges c
           WHERE c.id = ? AND c.order_id = ? AND c.consumed_op_id = ?
         )`,
    ).bind(nowIso, match.id, challenge.id, match.id, consumeOpId),
    env.DB.prepare(
      `INSERT INTO order_status_events (id, order_id, status, note, created_at)
       SELECT ?, o.id, o.status, ?, ?
       FROM orders o
       WHERE o.id = ?
         AND EXISTS (
           SELECT 1 FROM budget_otp_challenges c
           WHERE c.id = ? AND c.order_id = o.id AND c.consumed_op_id = ?
         )`,
    ).bind(generateEntityId(), eventNote, nowIso, match.id, challenge.id, consumeOpId),
    ...(revision
      ? revisionWrites
      : [
          env.DB.prepare(
            `UPDATE orders
       SET budget_decision = ?,
           budget_customer_note = ?,
           budget_decision_at = ?,
           budget_approval_method = 'email_otp',
           budget_approval_hash = ?,
           budget_verified_at = ?,
           version = version + 1,
           updated_at = ?
       WHERE id = ?
         AND EXISTS (
           SELECT 1 FROM budget_otp_challenges c
           WHERE c.id = ? AND c.order_id = orders.id AND c.consumed_op_id = ?
         )`,
          ).bind(
            decision,
            customerNote ?? null,
            nowIso,
            currentBudgetHash,
            nowIso,
            nowIso,
            match.id,
            challenge.id,
            consumeOpId,
          ),
        ]),
  ]);

  return batchResults[0]?.meta.changes ?? 0;
}
