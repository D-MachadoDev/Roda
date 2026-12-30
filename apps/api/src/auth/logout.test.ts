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
  tempDir = mkdtempSync(join(tmpdir(), "roda-logout-test-"));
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

async function registerAndGetCookie(email: string): Promise<{ cookiePair: string }> {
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
  return { cookiePair };
}

describe("POST /api/auth/logout", () => {
  it("revokes the session, clears the cookie, and causes subsequent GET /api/auth/me to return 401", async () => {
    const { cookiePair } = await registerAndGetCookie("logout@demo.test");

    const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookiePair },
    });

    expect(logoutResponse.status).toBe(200);
    expect(await logoutResponse.json()).toEqual({ ok: true });
    const setCookie = logoutResponse.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("Max-Age=0");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");

    const remaining = database.sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);

    const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    expect(meResponse.status).toBe(401);
  });

  it("is idempotent with an already-revoked token or without a cookie", async () => {
    const { cookiePair } = await registerAndGetCookie("idempotente@demo.test");

    const first = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookiePair },
    });
    const second = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookiePair },
    });
    const anonymous = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
    });

    for (const response of [first, second, anonymous]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    }
  });

  it("does not revoke another workshop session", async () => {
    const first = await registerAndGetCookie("uno@demo.test");
    const second = await registerAndGetCookie("dos@demo.test");

    const logoutFirst = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: first.cookiePair },
    });
    expect(logoutFirst.status).toBe(200);

    const meFirst = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: first.cookiePair },
    });
    const meSecond = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: second.cookiePair },
    });
    expect(meFirst.status).toBe(401);
    expect(meSecond.status).toBe(200);
  });
});
