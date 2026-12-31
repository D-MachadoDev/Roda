import { formatValidationErrors, passwordForgotSchema, passwordResetSchema } from "@roda/shared";
import { emailConfig, sendAccessEmail } from "./auth-email.js";
import { generateEntityId, generateSessionToken, hashPassword, sha256Hex } from "./crypto.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";

const message =
  "Si el correo corresponde a una cuenta con contraseña, recibirás un enlace para restablecerla.";
const passwordAccount = "auth_provider = 'password' AND substr(password_hash, 1, 1) <> '!'";
const invalid = () =>
  errorResponse(400, "El enlace no es válido, venció o ya se usó. Solicita otro.");

export async function handlePasswordForgot(
  request: Request,
  env: Env,
  outbound: typeof fetch,
  context?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = passwordForgotSchema.safeParse(body.value);
  if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  const config = emailConfig(env);
  if (!config) return errorResponse(503, "La recuperación por correo aún no está disponible.");

  const { email } = parsed.data;
  const work = async () => {
    const token = generateSessionToken();
    const now = Date.now();
    const inserted = await env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, workshop_id, token_hash, expires_at, created_at)
       SELECT ?, workshop.id, ?, ?, ? FROM workshops workshop
       WHERE workshop.email = ? AND ${passwordAccount}
         AND NOT EXISTS (
           SELECT 1 FROM password_reset_tokens
           WHERE workshop_id = workshop.id AND created_at > ?
         )`,
    )
      .bind(
        generateEntityId(),
        await sha256Hex(token),
        new Date(now + 30 * 60_000).toISOString(),
        new Date(now).toISOString(),
        email,
        new Date(now - 60_000).toISOString(),
      )
      .run();
    if (inserted.meta.changes !== 1) return;
    const link = `${config.origin}/restablecer-contrasena?token=${token}`;
    await sendAccessEmail(
      config,
      outbound,
      email,
      "Restablece tu contraseña de Roda",
      `El enlace vence en 30 minutos y solo sirve una vez.\n\n${link}`,
    );
  };

  const pending = work().catch(() => console.warn("Password reset request did not complete."));
  if (context) context.waitUntil(pending);
  else await pending;
  return jsonResponse({ message });
}

export async function handlePasswordReset(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = passwordResetSchema.safeParse(body.value);
  if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  const { token, newPassword } = parsed.data;
  const tokenHash = await sha256Hex(token);
  const eligible = "token_hash = ? AND consumed_at IS NULL AND expires_at > ?";
  const target = await env.DB.prepare(
    `SELECT workshop_id FROM password_reset_tokens WHERE ${eligible}`,
  )
    .bind(tokenHash, new Date().toISOString())
    .first<{ workshop_id: string }>();
  if (!target) return invalid();

  const newHash = await hashPassword(newPassword);
  const now = new Date().toISOString();
  const ownsNewHash = "EXISTS (SELECT 1 FROM workshops WHERE id = ? AND password_hash = ?)";
  const [updated] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE workshops SET password_hash = ? WHERE id = ? AND ${passwordAccount}
       AND EXISTS (SELECT 1 FROM password_reset_tokens WHERE workshop_id = workshops.id AND ${eligible})`,
    ).bind(newHash, target.workshop_id, tokenHash, now),
    env.DB.prepare(`DELETE FROM sessions WHERE workshop_id = ? AND ${ownsNewHash}`).bind(
      target.workshop_id,
      target.workshop_id,
      newHash,
    ),
    env.DB.prepare(
      `UPDATE password_reset_tokens SET consumed_at = ?
       WHERE workshop_id = ? AND consumed_at IS NULL AND ${ownsNewHash}`,
    ).bind(now, target.workshop_id, target.workshop_id, newHash),
  ]);
  return updated?.meta.changes === 1
    ? jsonResponse({ message: "Tu contraseña quedó actualizada. Ya puedes iniciar sesión." })
    : invalid();
}
