import { budgetOtpVerifySchema, formatValidationErrors } from "@roda/shared";
import { emailConfig } from "./auth-email.js";
import { hashOtpCode, timingSafeEqualHex } from "./budget-policy.js";
import { type BudgetOtpChallengeDbRow, buildPublicOrderView, findPublicOrder } from "./db.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";
import { commitBudgetDecision } from "./public-budget-commit.js";
import {
  budgetAlreadyDecided,
  budgetContext,
  budgetRevisionChanged,
  hasVerifiedDecision,
} from "./public-budget-context.js";

export async function handleVerifyBudgetOtp(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = budgetOtpVerifySchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const match = await findPublicOrder(env.DB, token);
  if (!match) {
    return errorResponse(404, "No encontramos una orden con este enlace.");
  }

  if (!emailConfig(env))
    return jsonResponse(
      {
        code: "EMAIL_PROVIDER_UNAVAILABLE",
        message: "La verificación por correo no está disponible.",
      },
      { status: 503 },
    );
  const { challengeId, decision, code, customerNote } = parsed.data;
  const context = await budgetContext(env, match, parsed.data.revisionId);
  if (!context) return budgetRevisionChanged();
  const {
    hash: currentBudgetHash,
    currentHash,
    eligibleOrder,
    bindings,
    revision,
    items,
  } = context;
  if (!currentBudgetHash || !currentHash) {
    return jsonResponse(
      {
        code: "BUDGET_MISSING",
        message: "Esta orden no tiene conceptos de presupuesto para responder.",
      },
      { status: 409 },
    );
  }

  const challenge = await env.DB.prepare(
    "SELECT * FROM budget_otp_challenges WHERE id = ? AND order_id = ? LIMIT 1",
  )
    .bind(challengeId, match.id)
    .first<BudgetOtpChallengeDbRow>();

  if (!challenge) {
    return jsonResponse(
      {
        code: "OTP_INVALID",
        message: "El código de verificación no es válido.",
      },
      { status: 400 },
    );
  }

  const nowIso = new Date().toISOString();
  if (challenge.consumed_at) {
    return jsonResponse(
      {
        code: "OTP_ALREADY_USED",
        message: "Este código ya fue utilizado. Pide uno nuevo si necesitas responder.",
      },
      { status: 409 },
    );
  }
  if (challenge.invalidated_at || !challenge.queue_confirmed_at) {
    return jsonResponse(
      {
        code: "OTP_INVALIDATED",
        message: "Este código ya no es válido. Solicita uno nuevo.",
      },
      { status: 409 },
    );
  }
  if (challenge.expires_at <= nowIso) {
    return jsonResponse(
      {
        code: "OTP_EXPIRED",
        message: "El código venció. Solicita uno nuevo para responder.",
      },
      { status: 409 },
    );
  }
  if (challenge.decision !== decision) {
    return jsonResponse(
      {
        code: "OTP_CONTEXT_MISMATCH",
        message: "El código no corresponde a la decisión elegida. Solicita un código nuevo.",
      },
      { status: 400 },
    );
  }
  if (challenge.revision_id !== (revision?.id ?? null)) return budgetRevisionChanged();
  if (challenge.budget_hash !== currentBudgetHash) {
    await env.DB.prepare("UPDATE budget_otp_challenges SET invalidated_at = ? WHERE id = ?")
      .bind(nowIso, challenge.id)
      .run();
    return jsonResponse(
      {
        code: "BUDGET_CHANGED",
        message:
          "El presupuesto cambió después de enviar el código. Revísalo y solicita uno nuevo.",
      },
      { status: 409 },
    );
  }
  if (!revision && hasVerifiedDecision(match, currentBudgetHash)) return budgetAlreadyDecided();
  if (challenge.attempts >= challenge.max_attempts) {
    await env.DB.prepare("UPDATE budget_otp_challenges SET invalidated_at = ? WHERE id = ?")
      .bind(nowIso, challenge.id)
      .run();
    return jsonResponse(
      {
        code: "OTP_ATTEMPTS_EXHAUSTED",
        message: "Superaste el máximo de intentos. Solicita un código nuevo.",
        attemptsRemaining: 0,
      },
      { status: 429 },
    );
  }

  const submittedHash = await hashOtpCode(challenge.id, code);
  if (!timingSafeEqualHex(submittedHash, challenge.code_hash)) {
    const checkNowIso = new Date().toISOString();
    const updatedRow = await env.DB.prepare(
      `UPDATE budget_otp_challenges
       SET attempts = attempts + 1,
           invalidated_at = CASE
             WHEN attempts + 1 >= max_attempts THEN ?
             ELSE invalidated_at
           END
       WHERE id = ?
         AND order_id = ?
         AND consumed_at IS NULL
         AND invalidated_at IS NULL
         AND expires_at > ?
         AND decision = ?
         AND budget_hash = ?
         AND attempts < max_attempts
         AND ${eligibleOrder}
       RETURNING attempts, max_attempts`,
    )
      .bind(
        checkNowIso,
        challenge.id,
        match.id,
        checkNowIso,
        decision,
        currentBudgetHash,
        ...bindings,
      )
      .first<{ attempts: number; max_attempts: number }>();

    if (!updatedRow) {
      const updatedOrder = await findPublicOrder(env.DB, token);
      if (!updatedOrder) return errorResponse(404, "No encontramos una orden con este enlace.");
      if (!revision && hasVerifiedDecision(updatedOrder, currentBudgetHash))
        return budgetAlreadyDecided();
      const current = await env.DB.prepare(
        "SELECT consumed_at, invalidated_at, expires_at, attempts, max_attempts FROM budget_otp_challenges WHERE id = ? LIMIT 1",
      )
        .bind(challenge.id)
        .first<
          Pick<
            BudgetOtpChallengeDbRow,
            "consumed_at" | "invalidated_at" | "expires_at" | "attempts" | "max_attempts"
          >
        >();
      if (!current) {
        return jsonResponse(
          {
            code: "OTP_INVALID",
            message: "El código de verificación no es válido.",
          },
          { status: 400 },
        );
      }
      if (current.consumed_at) {
        return jsonResponse(
          {
            code: "OTP_ALREADY_USED",
            message: "Este código ya fue utilizado. Pide uno nuevo si necesitas responder.",
          },
          { status: 409 },
        );
      }
      if (current.attempts >= current.max_attempts) {
        return jsonResponse(
          {
            code: "OTP_ATTEMPTS_EXHAUSTED",
            message: "Superaste el máximo de intentos. Solicita un código nuevo.",
            attemptsRemaining: 0,
          },
          { status: 429 },
        );
      }
      if (current.invalidated_at) {
        return jsonResponse(
          {
            code: "OTP_INVALIDATED",
            message: "Este código ya no es válido. Solicita uno nuevo.",
          },
          { status: 409 },
        );
      }
      if (current.expires_at <= checkNowIso) {
        return jsonResponse(
          {
            code: "OTP_EXPIRED",
            message: "El código venció. Solicita uno nuevo para responder.",
          },
          { status: 409 },
        );
      }
      return jsonResponse(
        {
          code: "OTP_INVALIDATED",
          message: "Este código ya no es válido. Solicita uno nuevo.",
        },
        { status: 409 },
      );
    }

    const exceeded = updatedRow.attempts >= updatedRow.max_attempts;
    return jsonResponse(
      {
        code: exceeded ? "OTP_ATTEMPTS_EXHAUSTED" : "OTP_INVALID",
        message: exceeded
          ? "Superaste el máximo de intentos. Solicita un código nuevo."
          : "El código ingresado no es correcto.",
        attemptsRemaining: Math.max(0, updatedRow.max_attempts - updatedRow.attempts),
      },
      { status: exceeded ? 429 : 400 },
    );
  }

  const consumedChanges = await commitBudgetDecision({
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
    nowIso: new Date().toISOString(),
  });

  if (consumedChanges === 0) {
    const current = await findPublicOrder(env.DB, token);
    if (!current) return errorResponse(404, "No encontramos una orden con este enlace.");
    if (!revision && hasVerifiedDecision(current, currentBudgetHash)) return budgetAlreadyDecided();
    return jsonResponse(
      {
        code: "OTP_ALREADY_USED",
        message: "Este código ya fue utilizado o invalidado. Solicita uno nuevo.",
      },
      { status: 409 },
    );
  }

  const updated = await findPublicOrder(env.DB, token);
  if (!updated) {
    return errorResponse(404, "No encontramos una orden con este enlace.");
  }

  return jsonResponse(
    await buildPublicOrderView(env.DB, updated, updated.workshop_name, {
      emailVerificationAvailable: Boolean(emailConfig(env)),
    }),
    { status: 200 },
  );
}
