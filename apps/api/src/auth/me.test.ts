import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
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
let baseUrl: string;

beforeEach(async () => {
  tempDir = mkdtempSync(join(tmpdir(), "roda-me-test-"));
  database = openDatabase(join(tempDir, "roda.db"));
  server = createApiServer({ database, isProduction: false });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  database.close();
  rmSync(tempDir, { recursive: true, force: true });
});

async function registerAndGetCookie(email: string): Promise<{
  cookiePair: string;
  workshop: { id: string; workshopName: string; email: string; createdAt: string };
}> {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workshopName: "Taller Demo",
      email,
      password: "clave-sintetica-segura",
    }),
  });
  expect(response.status).toBe(201);
  const cookiePair = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookiePair.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  const body = (await response.json()) as {
    workshop: { id: string; workshopName: string; email: string; createdAt: string };
  };
  return { cookiePair, workshop: body.workshop };
}

describe("GET /api/auth/me", () => {
  it("returns the current workshop for a valid session cookie", async () => {
    const { cookiePair, workshop } = await registerAndGetCookie("me@demo.test");

    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ workshop });
  });

  it("returns 401 without clearing cookie when no session cookie is sent", async () => {
    const response = await fetch(`${baseUrl}/api/auth/me`);

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns 401 and clears cookie when session token is invalid", async () => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=token-inexistente` },
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("returns 401, clears cookie, and deletes expired sessions", async () => {
    const { cookiePair } = await registerAndGetCookie("expira@demo.test");
    database.sqlite.prepare("UPDATE sessions SET expires_at = ?").run("2020-01-01T00:00:00.000Z");

    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    const remaining = database.sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);
  });

  it("returns 401, clears cookie, and deletes sessions with an invalid expires_at value", async () => {
    const { cookiePair } = await registerAndGetCookie("invalida@demo.test");
    database.sqlite.prepare("UPDATE sessions SET expires_at = ?").run("fecha-invalida");

    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    const remaining = database.sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);
  });
});
