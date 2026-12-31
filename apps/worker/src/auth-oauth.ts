import {
  type AuthProvidersDTO,
  emailLinkStartSchema,
  formatValidationErrors,
  updateProfileSchema,
  type WorkshopPublicDTO,
} from "@roda/shared";
import { emailConfig, sendAccessEmail } from "./auth-email.js";
import { generateEntityId, generateSessionToken, sha256Hex } from "./crypto.js";
import { mapWorkshopPublic, type WorkshopDbRow } from "./db.js";
import { type Env, isDemoLoginEnabled } from "./env.js";
import { googleAvailable } from "./google.js";
import { errorResponse, jsonResponse, readJsonBody, redirectResponse } from "./http.js";
import { prepareSession } from "./session.js";

export function handleAuthProviders(env: Env, url: URL): Response {
  const providers: AuthProvidersDTO = {
    google: googleAvailable(env),
    emailLink: emailConfig(env) !== null,
    passwordReset: emailConfig(env) !== null,
    demoLogin: isDemoLoginEnabled(env, url),
  };
  return jsonResponse(providers);
}

const emailAvailable = () =>
  jsonResponse({
    ok: true,
    message:
      "Si el correo está habilitado, recibirás un enlace para entrar. Revisa tu bandeja de entrada o spam.",
  });

export async function handleEmailStart(
  request: Request,
  env: Env,
  outbound: typeof fetch,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = emailLinkStartSchema.safeParse(body.value);
  if (!parsed.success) return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });

  const config = emailConfig(env);
  if (!config) return errorResponse(503, "El acceso con enlace al correo aún no está activado.");
  const { email } = parsed.data;
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  const result = await env.DB.prepare(
    `INSERT INTO email_auth_tokens (id, email, token_hash, purpose, expires_at, created_at)
     SELECT ?, email, ?, 'magic_login', ?, ? FROM workshops
     WHERE email = ? AND password_hash = '!magic' AND auth_provider = 'email'
       AND NOT EXISTS (
         SELECT 1 FROM email_auth_tokens WHERE email = ? AND created_at > ?
       )`,
  )
    .bind(
      generateEntityId(),
      tokenHash,
      new Date(now + 30 * 60_000).toISOString(),
      new Date(now).toISOString(),
      email,
      email,
      new Date(now - 60_000).toISOString(),
    )
    .run();
  if (!result.meta.changes) return emailAvailable();

  const link = `${config.origin}/api/auth/email/verify?token=${encodeURIComponent(token)}`;
  await sendAccessEmail(
    config,
    outbound,
    email,
    "Tu enlace para entrar a Roda",
    "Abre este enlace para entrar a tu taller en Roda. Vence en 30 minutos y solo sirve una vez.\n\n" +
      link,
  );
  return emailAvailable();
}

export async function handleEmailVerify(env: Env, url: URL): Promise<Response> {
  const invalid = () => redirectResponse("/acceso?error=email_link_invalid");
  const token = url.searchParams.get("token");
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return invalid();

  const tokenHash = await sha256Hex(token);
  const linkWorkshop = `FROM email_auth_tokens AS link
    JOIN workshops AS workshop ON workshop.email = link.email
    WHERE link.token_hash = ? AND link.purpose = 'magic_login'
      AND workshop.password_hash = '!magic' AND workshop.auth_provider = 'email'`;
  const row = await env.DB.prepare(`SELECT link.expires_at, link.consumed_at ${linkWorkshop}`)
    .bind(tokenHash)
    .first<{ expires_at: string; consumed_at: string | null }>();
  if (!row || row.consumed_at) return invalid();
  const now = new Date().toISOString();
  if (row.expires_at <= now) return redirectResponse("/acceso?error=email_link_expired");

  const session = await prepareSession(env, url);
  // Only the session inserted by this request may consume this link inside the batch.
  const [inserted, consumed] = await env.DB.batch([
    session.insert(
      `SELECT workshop.id ${linkWorkshop} AND link.consumed_at IS NULL AND link.expires_at > ?`,
      tokenHash,
      now,
    ),
    env.DB.prepare(
      `UPDATE email_auth_tokens SET consumed_at = ?
       WHERE token_hash = ? AND EXISTS (SELECT 1 FROM sessions WHERE id = ?)`,
    ).bind(now, tokenHash, session.id),
  ]);
  if (inserted?.meta.changes !== 1 || consumed?.meta.changes !== 1) return invalid();
  return redirectResponse("/ordenes", { "Set-Cookie": session.setCookie });
}

export async function handleUpdateProfile(
  request: Request,
  env: Env,
  currentWorkshop: WorkshopPublicDTO,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateProfileSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const { workshopName, phone, city, workshopType } = parsed.data;
  const now = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE workshops
     SET workshop_name = ?,
         phone = ?,
         city = ?,
         workshop_type = ?,
         onboarding_completed_at = COALESCE(onboarding_completed_at, ?)
     WHERE id = ?`,
  )
    .bind(workshopName, phone ?? null, city ?? null, workshopType ?? null, now, currentWorkshop.id)
    .run();

  const updated = await env.DB.prepare("SELECT * FROM workshops WHERE id = ? LIMIT 1")
    .bind(currentWorkshop.id)
    .first<WorkshopDbRow>();

  if (!updated) {
    return errorResponse(404, "Taller no encontrado.");
  }

  return jsonResponse({ workshop: mapWorkshopPublic(updated) }, { status: 200 });
}
