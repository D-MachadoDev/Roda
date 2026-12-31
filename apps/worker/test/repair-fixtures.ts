import type { Env } from "../src/env.js";

export async function repairFixture(env: Env, action: string): Promise<Response> {
  const sql = {
    "fail-session": `CREATE TRIGGER fail_session_insert BEFORE INSERT ON sessions
      BEGIN SELECT RAISE(ABORT, 'synthetic session insert failure'); END`,
    "restore-session": "DROP TRIGGER IF EXISTS fail_session_insert",
    "elapse-cooldown": `UPDATE budget_otp_challenges
      SET resend_available_at = '2000-01-01T00:00:00.000Z' WHERE order_id = 'OT-1234ABCD'`,
    "zero-budget": `UPDATE budget_items SET unit_price_cop = 0 WHERE order_id = 'OT-1234ABCD'`,
    "legacy-decision": `UPDATE orders SET budget_decision = 'approved', budget_decision_at = created_at
      WHERE id = 'OT-1234ABCD'`,
    "decide-pending": `UPDATE orders
      SET budget_decision = 'approved', budget_decision_at = created_at,
        budget_approval_method = 'sms_otp', budget_approval_hash = (
          SELECT budget_hash FROM budget_otp_challenges WHERE order_id = orders.id
          ORDER BY created_at DESC LIMIT 1
        )
      WHERE id = 'OT-1234ABCD'`,
  };
  if (action === "db-state") {
    return Response.json({
      workshops: (await env.DB.prepare("SELECT email, workshop_name FROM workshops").all()).results,
      sessions: (
        await env.DB.prepare("SELECT COUNT(*) AS total FROM sessions").first<{ total: number }>()
      )?.total,
      email: await env.DB.prepare(
        "SELECT consumed_at FROM email_auth_tokens WHERE id = 'historic-email-link'",
      ).first(),
      rejectedChallenges: (
        await env.DB.prepare(
          `SELECT consumed_op_id, attempts FROM budget_otp_challenges WHERE order_id = 'OT-1234ABCD'
         AND decision = 'rejected' ORDER BY created_at`,
        ).all()
      ).results,
    });
  }
  if (!Object.hasOwn(sql, action)) return new Response(null, { status: 404 });
  await env.DB.prepare(sql[action as keyof typeof sql]).run();
  return new Response(null, { status: 204 });
}
