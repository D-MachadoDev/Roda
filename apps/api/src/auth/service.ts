import { createHash, randomBytes, randomUUID, scrypt } from "node:crypto";
import { promisify } from "node:util";
import type { RegisterInput, WorkshopPublicDTO } from "@roda/shared";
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

export type RegisterWorkshopResult =
  | { ok: true; workshop: WorkshopPublicDTO; sessionToken: string }
  | { ok: false; status: 409; message: string };

export async function registerWorkshop(
  database: LocalDatabase,
  input: RegisterInput,
): Promise<RegisterWorkshopResult> {
  const { workshopName, email, password } = input;
  const workshopId = randomUUID();
  const sessionId = randomUUID();
  const sessionToken = generateSessionToken();
  const tokenHash = hashSessionToken(sessionToken);
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    database.sqlite
      .prepare(
        "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(workshopId, workshopName, email, passwordHash, createdAt);

    database.sqlite
      .prepare(
        "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(sessionId, workshopId, tokenHash, expiresAt, createdAt);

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
