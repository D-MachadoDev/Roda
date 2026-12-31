import {
  formatValidationErrors,
  loginSchema,
  registerSchema,
  type WorkshopPublicDTO,
} from "@roda/shared";
import {
  generateEntityId,
  generateSessionToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "./crypto.js";
import {
  isUniqueConstraintError,
  lookupSession,
  mapWorkshopPublic,
  type WorkshopDbRow,
} from "./db.js";
import { type Env, isDemoLoginEnabled } from "./env.js";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  errorResponse,
  isSecureCookie,
  jsonResponse,
  parseCookies,
  readJsonBody,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from "./http.js";

export async function prepareSession(env: Env, url: URL) {
  const id = generateEntityId();
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  return {
    id,
    setCookie: buildSessionCookie(token, isSecureCookie(env, url)),
    // workshopQuery selects one authorized workshop ID. Callers bind all input values.
    insert(workshopQuery: string, ...values: string[]) {
      return env.DB.prepare(
        `INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at)
         SELECT ?, workshop.id, ?, ?, ? FROM (${workshopQuery}) AS workshop`,
      ).bind(id, tokenHash, expiresAt.toISOString(), now.toISOString(), ...values);
    },
  };
}

async function createSessionSetCookie(env: Env, workshopId: string, url: URL): Promise<string> {
  const session = await prepareSession(env, url);
  await session.insert("SELECT ? AS id", workshopId).run();
  return session.setCookie;
}

export async function requireAuth(
  request: Request,
  env: Env,
  url: URL,
  extraHeaders?: Record<string, string>,
): Promise<
  { ok: true; workshop: WorkshopPublicDTO; sessionId: string } | { ok: false; response: Response }
> {
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  const session = await lookupSession(env.DB, rawToken);
  if (!session) {
    const headers: Record<string, string> = { ...extraHeaders };
    if (rawToken && rawToken.length > 0) {
      headers["Set-Cookie"] = buildClearSessionCookie(isSecureCookie(env, url));
    }
    return {
      ok: false,
      response: errorResponse(401, "Debes iniciar sesión para continuar.", headers),
    };
  }
  const expected = request.headers.get("X-Expected-Workshop-Id");
  if (expected && expected !== session.workshop.id)
    return { ok: false, response: errorResponse(403, "Cambió el taller de la sesión.") };
  return { ok: true, workshop: session.workshop, sessionId: session.sessionId };
}

export async function handleHealth(env: Env): Promise<Response> {
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    return jsonResponse({ ok: true, db: "ok" }, { status: 200 });
  } catch {
    return jsonResponse({ ok: false, db: "error" }, { status: 503 });
  }
}

export async function handleRegister(request: Request, env: Env, url: URL): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = registerSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const { workshopName, email, password } = parsed.data;
  const findExisting = () =>
    env.DB.prepare("SELECT id FROM workshops WHERE email = ? LIMIT 1")
      .bind(email)
      .first<{ id: string }>();
  const emailConflict = () => errorResponse(409, "Ya existe un taller registrado con ese correo.");

  if (await findExisting()) return emailConflict();

  const id = generateEntityId();
  const createdAt = new Date().toISOString();
  const passwordHash = await hashPassword(password);

  const session = await prepareSession(env, url);
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workshops (
           id, workshop_name, email, password_hash, created_at,
           auth_provider, onboarding_completed_at
         ) VALUES (?, ?, ?, ?, ?, 'password', ?)`,
      ).bind(id, workshopName, email, passwordHash, createdAt, createdAt),
      session.insert("SELECT ? AS id", id),
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error) && (await findExisting())) return emailConflict();
    throw error;
  }

  return jsonResponse(
    {
      workshop: {
        id,
        workshopName,
        email,
        createdAt,
        authProvider: "password",
        emailVerifiedAt: null,
        phone: null,
        city: null,
        workshopType: null,
        onboardingCompletedAt: createdAt,
      },
    },
    { status: 201 },
    { "Set-Cookie": session.setCookie },
  );
}

export async function handleLogin(request: Request, env: Env, url: URL): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = loginSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  const { email, password } = parsed.data;
  const workshop = await env.DB.prepare("SELECT * FROM workshops WHERE email = ? LIMIT 1")
    .bind(email)
    .first<WorkshopDbRow>();

  if (
    !workshop ||
    workshop.password_hash.startsWith("!") ||
    !(await verifyPassword(password, workshop.password_hash))
  ) {
    return errorResponse(401, "Correo o contraseña incorrectos.");
  }

  const session = await prepareSession(env, url);
  const inserted = await session
    .insert(
      "SELECT id FROM workshops WHERE id = ? AND password_hash = ?",
      workshop.id,
      workshop.password_hash,
    )
    .run();
  if (inserted.meta.changes !== 1) return errorResponse(401, "Correo o contraseña incorrectos.");
  return jsonResponse(
    { workshop: mapWorkshopPublic(workshop) },
    { status: 200 },
    { "Set-Cookie": session.setCookie },
  );
}

export async function handleDemoLogin(request: Request, env: Env, url: URL): Promise<Response> {
  if (!isDemoLoginEnabled(env, url)) {
    return errorResponse(404, "El acceso demo no está disponible.");
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return errorResponse(403, "Abre la vista previa local para entrar a la demo.");
  }

  const demoEmail = env.DEMO_WORKSHOP_EMAIL?.trim().toLowerCase();
  const workshop = await env.DB.prepare(
    "SELECT * FROM workshops WHERE email = ? AND password_hash = '!demo' LIMIT 1",
  )
    .bind(demoEmail)
    .first<WorkshopDbRow>();

  if (!workshop) {
    return errorResponse(404, "La cuenta demo no está disponible.");
  }

  const setCookie = await createSessionSetCookie(env, workshop.id, url);
  return jsonResponse(
    { workshop: mapWorkshopPublic(workshop) },
    { status: 200 },
    { "Set-Cookie": setCookie },
  );
}

export async function handleLogout(request: Request, env: Env, url: URL): Promise<Response> {
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  if (rawToken && rawToken.trim().length > 0) {
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  }

  return jsonResponse(
    { ok: true },
    { status: 200 },
    { "Set-Cookie": buildClearSessionCookie(isSecureCookie(env, url)) },
  );
}

export async function handleMe(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;
  return jsonResponse({ workshop: auth.workshop }, { status: 200 });
}
