import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { LoginInput, RegisterInput, WorkshopPublicDTO } from "@roda/shared";
import type { LocalDatabase } from "../db/client.js";

export const SESSION_COOKIE_NAME = "roda_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_BYTES).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH)).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3) {
    return false;
  }
  const [algorithm, salt, expectedHex] = parts;
  if (algorithm !== "scrypt" || !salt || !expectedHex) {
    return false;
  }

  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== SCRYPT_KEY_LENGTH) {
    return false;
  }

  const actual = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return timingSafeEqual(actual, expected);
}

function createSession(database: LocalDatabase, workshopId: string, now: Date): string {
  const sessionId = randomUUID();
  const sessionToken = generateSessionToken();
  const tokenHash = hashSessionToken(sessionToken);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  database.sqlite
    .prepare(
      "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(sessionId, workshopId, tokenHash, expiresAt, createdAt);

  return sessionToken;
}

function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isDuplicateWorkshopEmailError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const message = "message" in error ? String(error.message) : "";
  return message.includes("UNIQUE constraint failed: workshops.email");
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE_NAME}=`, "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export interface SessionLookupResult {
  sessionId: string;
  workshop: WorkshopPublicDTO;
}

export function lookupSession(
  database: LocalDatabase,
  rawToken: string | undefined,
): SessionLookupResult | null {
  if (!rawToken || rawToken.trim().length === 0) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = database.sqlite
    .prepare(
      `SELECT
        s.id AS session_id,
        s.expires_at AS expires_at,
        w.id AS workshop_id,
        w.workshop_name AS workshop_name,
        w.email AS email,
        w.created_at AS created_at
      FROM sessions s
      INNER JOIN workshops w ON w.id = s.workshop_id
      WHERE s.token_hash = ?
      LIMIT 1`,
    )
    .get(tokenHash) as
    | {
        session_id: string;
        expires_at: string;
        workshop_id: string;
        workshop_name: string;
        email: string;
        created_at: string;
      }
    | undefined;

  if (!row) {
    return null;
  }

  const expiresAtMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    database.sqlite.prepare("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    return null;
  }

  return {
    sessionId: row.session_id,
    workshop: {
      id: row.workshop_id,
      workshopName: row.workshop_name,
      email: row.email,
      createdAt: row.created_at,
    },
  };
}

export type RegisterWorkshopResult =
  | { ok: true; workshop: WorkshopPublicDTO; sessionToken: string }
  | { ok: false; status: 409; message: string };

export async function registerWorkshop(
  database: LocalDatabase,
  input: RegisterInput,
): Promise<RegisterWorkshopResult> {
  const { workshopName, email, password } = input;
  const workshopId = randomUUID();
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const createdAt = now.toISOString();
  let sessionToken: string;

  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    database.sqlite
      .prepare(
        "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(workshopId, workshopName, email, passwordHash, createdAt);

    sessionToken = createSession(database, workshopId, now);

    database.sqlite.exec("COMMIT");
  } catch (error) {
    // Si SQLite ya revirtió la transacción, no ocultamos el error original.
    try {
      database.sqlite.exec("ROLLBACK");
    } catch {
      // Transacción ya cerrada por el motor.
    }
    if (isDuplicateWorkshopEmailError(error)) {
      return {
        ok: false,
        status: 409,
        message: "Ya existe un taller registrado con ese correo.",
      };
    }
    throw error;
  }

  return {
    ok: true,
    workshop: {
      id: workshopId,
      workshopName,
      email,
      createdAt,
    },
    sessionToken,
  };
}

export type LoginWorkshopResult =
  | { ok: true; workshop: WorkshopPublicDTO; sessionToken: string }
  | { ok: false; status: 401; message: string };

export async function loginWorkshop(
  database: LocalDatabase,
  input: LoginInput,
): Promise<LoginWorkshopResult> {
  const row = database.sqlite
    .prepare(
      `SELECT id, workshop_name, email, password_hash, created_at
      FROM workshops
      WHERE email = ?
      LIMIT 1`,
    )
    .get(input.email) as
    | {
        id: string;
        workshop_name: string;
        email: string;
        password_hash: string;
        created_at: string;
      }
    | undefined;

  if (!row || !(await verifyPassword(input.password, row.password_hash))) {
    return {
      ok: false,
      status: 401,
      message: "Correo o contraseña incorrectos.",
    };
  }

  const sessionToken = createSession(database, row.id, new Date());
  return {
    ok: true,
    workshop: {
      id: row.id,
      workshopName: row.workshop_name,
      email: row.email,
      createdAt: row.created_at,
    },
    sessionToken,
  };
}

export function revokeSession(database: LocalDatabase, rawToken: string | undefined): void {
  if (!rawToken || rawToken.trim().length === 0) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  database.sqlite.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}
