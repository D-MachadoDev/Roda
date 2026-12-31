import {
  type BudgetOtpChallengeResponse,
  budgetOtpRequestSchema,
  formatValidationErrors,
} from "@roda/shared";
import { emailConfig, sendEmail } from "./auth-email.js";
import {
  buildBudgetOtpMessage,
  generateOtpCode,
  hashOtpCode,
  OTP_HOUR_WINDOW_MS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
} from "./budget-policy.js";
import { generateEntityId } from "./crypto.js";
import { type BudgetOtpChallengeDbRow, findPublicOrder } from "./db.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";
import {
  budgetAlreadyDecided,
  budgetContext,
  budgetRevisionChanged,
  hasVerifiedDecision,
} from "./public-budget-context.js";

export async function handleRequestBudgetOtp(
  request: Request,
  env: Env,
  token: string,
  outbound: typeof fetch,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = budgetOtpRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const match = await findPublicOrder(env.DB, token);
  if (!match) {
    return errorResponse(404, "No encontramos una orden con este enlace.");
  }

  const context = await budgetContext(env, match, parsed.data.revisionId);
  if (!context) return budgetRevisionChanged();
  const { hash: budgetHash, eligibleOrder, bindings, revision } = context;
  if (!budgetHash) {
    return jsonResponse(
      {
        code: "BUDGET_MISSING",
        message: "Esta orden no tiene conceptos de presupuesto para responder.",
      },
      { status: 409 },
    );
  }

  const config = emailConfig(env);
  if (!config) {
    return jsonResponse(
      {
        code: "EMAIL_PROVIDER_UNAVAILABLE",
        message: "La verificación por correo no está disponible en este momento.",
      },
      { status: 503 },
    );
  }

  const customerEmail = match.customer_email;
  if (!customerEmail) {
    return jsonResponse(
      {
        code: "CUSTOMER_EMAIL_MISSING",
        message: "El taller debe registrar el correo del cliente antes de enviar un código.",
      },
      { status: 409 },
    );
  }

  if (!revision && hasVerifiedDecision(match, budgetHash)) return budgetAlreadyDecided();

  const challengeId = generateEntityId();
  const code = generateOtpCode();
  const codeHash = await hashOtpCode(challengeId, code);

  // Reserva atómica antes de enviar: aplica cooldown (60 s) y límite (5/h)
  // en una única operación SQL antes de invocar el proveedor de correo.
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const hourAgoIso = new Date(nowMs - OTP_HOUR_WINDOW_MS).toISOString();
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + OTP_RESEND_COOLDOWN_MS).toISOString();

  const reserveBatch = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO budget_otp_challenges
         (id, order_id, decision, budget_hash, code_hash, expires_at, resend_available_at, attempts, max_attempts, created_at, revision_id)
       SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?
       WHERE ${eligibleOrder}
       AND NOT EXISTS (
         SELECT 1 FROM budget_otp_challenges
         WHERE order_id = ? AND budget_hash = ? AND revision_id IS ? AND resend_available_at > ?
       )
       AND (
         SELECT COUNT(*) FROM budget_otp_challenges
         WHERE order_id = ? AND created_at >= ?
       ) < ?`,
    ).bind(
      challengeId,
      match.id,
      parsed.data.decision,
      budgetHash,
      codeHash,
      expiresAt,
      resendAvailableAt,
      OTP_MAX_ATTEMPTS,
      nowIso,
      revision?.id ?? null,
      ...bindings,
      match.id,
      budgetHash,
      revision?.id ?? null,
      nowIso,
      match.id,
      hourAgoIso,
      OTP_MAX_PER_HOUR,
    ),
    env.DB.prepare(
      `UPDATE budget_otp_challenges
       SET invalidated_at = ?
       WHERE order_id = ? AND id != ? AND consumed_at IS NULL AND invalidated_at IS NULL
         AND EXISTS (
           SELECT 1 FROM budget_otp_challenges
           WHERE id = ? AND order_id = ?
         )`,
    ).bind(nowIso, match.id, challengeId, challengeId, match.id),
  ]);

  const insertedChanges =
    (reserveBatch[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0;
  if (insertedChanges === 0) {
    const current = await findPublicOrder(env.DB, token);
    if (!current) return errorResponse(404, "No encontramos una orden con este enlace.");
    if (!revision && hasVerifiedDecision(current, budgetHash)) return budgetAlreadyDecided();
    if (current.version !== match.version)
      return jsonResponse(
        { code: "ORDER_CHANGED", message: "La orden cambió. Revísala y solicita un código nuevo." },
        { status: 409 },
      );

    const latest = await env.DB.prepare(
      `SELECT resend_available_at FROM budget_otp_challenges
       WHERE order_id = ? AND budget_hash = ? AND revision_id IS ? AND created_at >= ?
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(match.id, budgetHash, revision?.id ?? null, hourAgoIso)
      .first<Pick<BudgetOtpChallengeDbRow, "resend_available_at">>();

    if (latest && latest.resend_available_at > nowIso) {
      return jsonResponse(
        {
          code: "OTP_RESEND_COOLDOWN",
          message: "Espera un momento antes de pedir otro código.",
          resendAvailableAt: latest.resend_available_at,
        },
        { status: 429 },
      );
    }
    return jsonResponse(
      {
        code: "OTP_RATE_LIMITED",
        message: "Alcanzaste el límite de solicitudes de código por hora para esta orden.",
      },
      { status: 429 },
    );
  }

  const sent = await sendEmail(
    config,
    outbound,
    customerEmail,
    "Código para responder al presupuesto de Roda",
    buildBudgetOtpMessage({
      workshopName: match.workshop_name,
      orderId: match.id,
      decision: parsed.data.decision,
      code,
    }),
    challengeId,
  );
  if (!sent) {
    await env.DB.prepare("UPDATE budget_otp_challenges SET invalidated_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), challengeId)
      .run();
    return jsonResponse(
      {
        code: "EMAIL_DELIVERY_FAILED",
        message: "No pudimos confirmar el envío del correo. Intenta más tarde.",
      },
      { status: 502 },
    );
  }

  const queuedAt = new Date().toISOString();
  const queued = await env.DB.prepare(
    `UPDATE budget_otp_challenges SET queue_confirmed_at = ?
     WHERE id = ? AND invalidated_at IS NULL AND expires_at > ? AND ${eligibleOrder}`,
  )
    .bind(queuedAt, challengeId, queuedAt, ...bindings)
    .run();
  if (queued.meta.changes !== 1)
    return jsonResponse(
      {
        code: "OTP_INVALIDATED",
        message: "El enlace o la orden cambió. Solicita un código nuevo.",
      },
      { status: 409 },
    );

  const payload: BudgetOtpChallengeResponse = {
    challengeId,
    decision: parsed.data.decision,
    expiresAt,
    resendAvailableAt,
    attemptsRemaining: OTP_MAX_ATTEMPTS,
  };
  return jsonResponse(payload, { status: 201 });
}
