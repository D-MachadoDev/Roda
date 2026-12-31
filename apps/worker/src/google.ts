import { emailLinkStartSchema } from "@roda/shared";
import { configuredOrigin, providerJson } from "./auth-origin.js";
import { generateEntityId, generateSessionToken, sha256Hex } from "./crypto.js";
import type { Env } from "./env.js";
import {
  buildClearCookie,
  buildCookie,
  isSecureCookie,
  parseCookies,
  redirectResponse,
} from "./http.js";
import { prepareSession } from "./session.js";

const STATE_COOKIE = "roda_oauth_state";
const STATE_PATH = "/api/auth/google";
const STATE_TTL_SECONDS = 600;
const VALID_TOKEN = /^[A-Za-z0-9_-]{43}$/;
interface GoogleProfile {
  sub: string;
  email: string;
}

function readProfile(input: unknown): GoogleProfile | null {
  if (
    typeof input !== "object" ||
    input === null ||
    !("sub" in input) ||
    typeof input.sub !== "string" ||
    !input.sub.trim() ||
    input.sub.length > 255 ||
    !("email_verified" in input) ||
    input.email_verified !== true
  )
    return null;
  const parsed = emailLinkStartSchema.safeParse(input);
  if (!parsed.success) return null;
  return {
    sub: input.sub.trim(),
    email: parsed.data.email,
  };
}

function googleConfig(env: Env) {
  const origin = configuredOrigin(env);
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return origin && clientId && clientSecret
    ? { clientId, clientSecret, callback: `${origin}/api/auth/google/callback` }
    : null;
}

export function googleAvailable(env: Env): boolean {
  return googleConfig(env) !== null;
}

export async function handleGoogleStart(env: Env, url: URL): Promise<Response> {
  const config = googleConfig(env);
  if (!config) return redirectResponse("/acceso?error=google_not_configured");

  const intent = url.searchParams.get("intent") ?? "login";
  if (intent !== "login" && intent !== "register")
    return redirectResponse("/acceso?error=google_auth_failed");

  const state = generateSessionToken();
  const browser = generateSessionToken();
  const verifier = generateSessionToken();
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  );
  const challenge = btoa(String.fromCharCode(...digest))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM google_oauth_states WHERE expires_at <= ?").bind(
      new Date(now).toISOString(),
    ),
    env.DB.prepare(
      `INSERT INTO google_oauth_states (state_hash, browser_hash, code_verifier, intent, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(
      await sha256Hex(state),
      await sha256Hex(browser),
      verifier,
      intent,
      new Date(now + STATE_TTL_SECONDS * 1000).toISOString(),
    ),
  ]);

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callback,
    response_type: "code",
    scope: "openid email",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return redirectResponse(authUrl.toString(), {
    "Set-Cookie": buildCookie(
      STATE_COOKIE,
      browser,
      STATE_TTL_SECONDS,
      STATE_PATH,
      isSecureCookie(env, url),
    ),
  });
}

export async function handleGoogleCallback(
  request: Request,
  env: Env,
  url: URL,
  outbound: typeof fetch,
): Promise<Response> {
  const clear = buildClearCookie(STATE_COOKIE, STATE_PATH, isSecureCookie(env, url));
  const failure = (error: string) =>
    redirectResponse(`/acceso?error=${error}`, { "Set-Cookie": clear });
  const config = googleConfig(env);
  if (!config) return failure("google_not_configured");

  const state = url.searchParams.get("state") ?? "";
  const browser = parseCookies(request.headers.get("cookie")).get(STATE_COOKIE) ?? "";
  if (!VALID_TOKEN.test(state) || !VALID_TOKEN.test(browser)) return failure("google_auth_failed");
  const flow = await env.DB.prepare(
    `DELETE FROM google_oauth_states
     WHERE state_hash = ? AND browser_hash = ? AND expires_at > ?
     RETURNING code_verifier, intent`,
  )
    .bind(await sha256Hex(state), await sha256Hex(browser), new Date().toISOString())
    .first<{ code_verifier: string; intent: "login" | "register" }>();
  if (!flow) return failure("google_auth_failed");

  if (url.searchParams.get("error") === "access_denied") return failure("google_cancelled");
  const code = url.searchParams.get("code");
  if (!code || code.length > 4096 || url.searchParams.has("error"))
    return failure("google_auth_failed");

  let profile: GoogleProfile | null;
  try {
    const token = await providerJson(outbound, "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.callback,
        grant_type: "authorization_code",
        code_verifier: flow.code_verifier,
      }).toString(),
    });
    if (
      typeof token !== "object" ||
      token === null ||
      !("access_token" in token) ||
      typeof token.access_token !== "string" ||
      !token.access_token ||
      token.access_token.length > 4096
    )
      return failure("google_auth_failed");
    profile = readProfile(
      await providerJson(outbound, "https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${token.access_token}` },
      }),
    );
  } catch {
    return failure("google_auth_failed");
  }

  if (!profile) return failure("google_auth_failed");
  const { sub, email } = profile;
  const bySub = "SELECT id FROM workshops WHERE google_sub = ?";
  const workshop = await env.DB.prepare(bySub).bind(sub).first<{ id: string }>();
  const session = await prepareSession(env, url);
  const insertSession = session.insert(bySub, sub);
  if (workshop) {
    const result = await insertSession.run();
    if (result?.meta.changes !== 1) return failure("google_auth_failed");
  } else {
    if (flow.intent === "login") {
      const existing = await env.DB.prepare(
        "SELECT id FROM workshops WHERE email = ? COLLATE NOCASE",
      )
        .bind(email)
        .first<{ id: string }>();
      return failure(existing ? "google_account_exists" : "google_not_registered");
    }

    const now = new Date().toISOString();
    const [, result] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workshops (
           id, workshop_name, email, password_hash, created_at,
           auth_provider, google_sub, email_verified_at, onboarding_completed_at
         )
         SELECT ?, 'Mi taller', ?, '!oauth', ?, 'google', ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM workshops WHERE email = ? COLLATE NOCASE)
         ON CONFLICT DO NOTHING`,
      ).bind(generateEntityId(), email, now, sub, now, now, email),
      insertSession,
    ]);
    if (result?.meta.changes !== 1) return failure("google_account_exists");
  }

  const response = redirectResponse("/ordenes", { "Set-Cookie": clear });
  response.headers.append("Set-Cookie", session.setCookie);
  return response;
}
