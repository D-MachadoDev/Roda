import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../app.js";
import { type LocalDatabase, openDatabase } from "../db/client.js";
import { SESSION_COOKIE_NAME } from "./service.js";

let tempDir: string;
let database: LocalDatabase;
let server: Server;
let address: AddressInfo;
let baseUrl: string;

beforeEach(async () => {
  tempDir = mkdtempSync(join(tmpdir(), "roda-register-test-"));
  database = openDatabase(join(tempDir, "roda.db"));
  server = createApiServer({ database, isProduction: false });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  database.close();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("POST /api/auth/register", () => {
  it("registers a workshop atomically, hashes password and token, and sets HttpOnly cookie", async () => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workshopName: "  Taller Demo  ",
        email: "  DUENO@DEMO.TEST  ",
        password: "clave-sintetica-segura",
      }),
    });

    expect(response.status).toBe(201);
    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Max-Age=604800");
    expect(setCookie).not.toContain("Secure");

    const body = (await response.json()) as {
      workshop: { id: string; workshopName: string; email: string; createdAt: string };
      passwordHash?: string;
    };
    expect(body.workshop.workshopName).toBe("Taller Demo");
    expect(body.workshop.email).toBe("dueno@demo.test");
    expect(body.passwordHash).toBeUndefined();

    const storedWorkshop = database.sqlite
      .prepare("SELECT password_hash FROM workshops WHERE id = ?")
      .get(body.workshop.id) as { password_hash: string };
    expect(storedWorkshop.password_hash.startsWith("scrypt:")).toBe(true);
    expect(storedWorkshop.password_hash).not.toContain("clave-sintetica-segura");

    const cookiePair = setCookie?.split(";")[0] ?? "";
    const rawToken = decodeURIComponent(cookiePair.slice(`${SESSION_COOKIE_NAME}=`.length));
    const expectedHash = createHash("sha256").update(rawToken).digest("hex");

    const storedSession = database.sqlite
      .prepare("SELECT token_hash FROM sessions WHERE workshop_id = ?")
      .get(body.workshop.id) as { token_hash: string };
    expect(storedSession.token_hash).toBe(expectedHash);
  });

  it("rejects duplicate emails with 409 without creating extra workshops or sessions", async () => {
    const payload = {
      workshopName: "Taller Demo",
      email: "taller@demo.test",
      password: "clave-sintetica-segura",
    };

    const first = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);

    const second = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, email: "TALLER@DEMO.TEST" }),
    });
    expect(second.status).toBe(409);

    const counts = database.sqlite
      .prepare(
        "SELECT (SELECT COUNT(*) FROM workshops) AS workshops, (SELECT COUNT(*) FROM sessions) AS sessions",
      )
      .get() as { workshops: number; sessions: number };
    expect(counts).toEqual({ workshops: 1, sessions: 1 });
  });

  it("rolls back workshop creation if session insert fails", async () => {
    database.sqlite.exec(`
      CREATE TRIGGER fail_session_insert
      BEFORE INSERT ON sessions
      BEGIN
        SELECT RAISE(ABORT, 'session failure');
      END;
    `);

    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workshopName: "Taller Demo",
        email: "rollback@demo.test",
        password: "clave-sintetica-segura",
      }),
    });

    expect(response.status).toBe(500);
    const counts = database.sqlite
      .prepare(
        "SELECT (SELECT COUNT(*) FROM workshops) AS workshops, (SELECT COUNT(*) FROM sessions) AS sessions",
      )
      .get() as { workshops: number; sessions: number };
    expect(counts).toEqual({ workshops: 0, sessions: 0 });
  });

  it("returns 400 with fieldErrors when shared registerSchema validation fails", async () => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workshopName: "A",
        email: "no-es-correo",
        password: "123",
      }),
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { fieldErrors: Record<string, string> };
    expect(Object.keys(body.fieldErrors).sort()).toEqual(["email", "password", "workshopName"]);
  });

  it("returns 400 for invalid JSON and 413 for oversized body with Content-Length", async () => {
    const invalidJson = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{json-roto",
    });
    expect(invalidJson.status).toBe(400);

    const oversized = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workshopName: "x".repeat(1024 * 1024 + 10) }),
    });
    expect(oversized.status).toBe(413);
  });

  it("returns 413 for oversized chunked body without Content-Length", async () => {
    const statusCode = await new Promise<number>((resolve, reject) => {
      const req = httpRequest({
        hostname: "127.0.0.1",
        port: address.port,
        path: "/api/auth/register",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Transfer-Encoding": "chunked",
        },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      const chunk = Buffer.alloc(600 * 1024, "a");
      req.write('{"workshopName":"');
      req.write(chunk);
      req.write(chunk);
      req.end('"}');
    });

    expect(statusCode).toBe(413);
  });
});
