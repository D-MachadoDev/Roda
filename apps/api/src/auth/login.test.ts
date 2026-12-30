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
  tempDir = mkdtempSync(join(tmpdir(), "roda-login-test-"));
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

async function registerWorkshop(email: string, password: string) {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workshopName: "Taller Demo",
      email,
      password,
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    workshop: { id: string; workshopName: string; email: string; createdAt: string };
  };
}

describe("POST /api/auth/login", () => {
  it("authenticates valid credentials, sets session cookie, and authorizes GET /api/auth/me", async () => {
    const { workshop } = await registerWorkshop("login@demo.test", "clave-sintetica-segura");

    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "  LOGIN@demo.test ",
        password: "clave-sintetica-segura",
      }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { workshop: Record<string, unknown> };
    expect(body).toEqual({ workshop });
    expect("passwordHash" in body.workshop).toBe(false);
    expect("password_hash" in body.workshop).toBe(false);

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");

    const cookiePair = setCookie.split(";")[0] ?? "";
    const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    expect(meResponse.status).toBe(200);
    expect(await meResponse.json()).toEqual({ workshop });
  });

  it("returns the same generic 401 for wrong password and unknown email without setting a cookie", async () => {
    await registerWorkshop("existe@demo.test", "clave-sintetica-segura");

    const wrongPassword = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "existe@demo.test",
        password: "otra-clave-incorrecta",
      }),
    });

    const unknownEmail = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "noexiste@demo.test",
        password: "clave-sintetica-segura",
      }),
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.headers.get("set-cookie")).toBeNull();
    expect(unknownEmail.headers.get("set-cookie")).toBeNull();

    const wrongBody = await wrongPassword.json();
    const unknownBody = await unknownEmail.json();
    expect(wrongBody).toEqual({ message: "Correo o contraseña incorrectos." });
    expect(unknownBody).toEqual(wrongBody);
  });

  it("returns 400 with field errors for invalid login payload", async () => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "correo-invalido",
        password: "",
      }),
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { fieldErrors?: Record<string, string[]> };
    expect(body.fieldErrors?.email?.length).toBeGreaterThan(0);
    expect(body.fieldErrors?.password?.length).toBeGreaterThan(0);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns 400 for malformed JSON", async () => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{no-es-json",
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
