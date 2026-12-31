import { emailConfig } from "./auth-email.js";
import { buildPublicOrderView, findPublicOrder } from "./db.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse } from "./http.js";

export async function handleGetPublicOrder(env: Env, token: string): Promise<Response> {
  const match = await findPublicOrder(env.DB, token);
  if (!match) {
    return errorResponse(404, "No encontramos una orden con este enlace.");
  }

  const view = await buildPublicOrderView(env.DB, match, match.workshop_name, {
    emailVerificationAvailable: Boolean(emailConfig(env)),
  });
  if (!(await findPublicOrder(env.DB, token)))
    return errorResponse(404, "No encontramos una orden con este enlace.");
  return jsonResponse(view);
}

// Enlace solo consulta: sin verificación por correo no se permite aprobar ni rechazar.
export async function handleBudgetDecision(
  _request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const match = await findPublicOrder(env.DB, token);
  if (!match) {
    return errorResponse(404, "No encontramos una orden con este enlace.");
  }
  return jsonResponse(
    {
      code: "EMAIL_VERIFICATION_REQUIRED",
      message:
        "Para aprobar o rechazar el presupuesto debes confirmar el código enviado al correo registrado.",
    },
    { status: 403 },
  );
}
