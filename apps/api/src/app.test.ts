import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiServer } from "./app.js";

let server: Server;
let baseUrl: string;

function expectBaseHeaders(response: Response): void {
  expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
}

describe("createApiServer", () => {
  beforeAll(async () => {
    server = createApiServer();
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("responds 200 with ok and security headers for GET /api/health", async () => {
    const response = await fetch(`${baseUrl}/api/health`);

    expect(response.status).toBe(200);
    expectBaseHeaders(response);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("responds 200 with ok and security headers for GET /api/health with query params", async () => {
    const response = await fetch(`${baseUrl}/api/health?check=1`);

    expect(response.status).toBe(200);
    expectBaseHeaders(response);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("responds 404 with JSON message and security headers for unknown routes", async () => {
    const response = await fetch(`${baseUrl}/api/orders`);

    expect(response.status).toBe(404);
    expectBaseHeaders(response);
    expect(await response.json()).toEqual({ message: "Ruta no encontrada." });
  });

  it("responds 404 with JSON message and security headers for unsupported methods", async () => {
    const response = await fetch(`${baseUrl}/api/health`, { method: "POST" });

    expect(response.status).toBe(404);
    expectBaseHeaders(response);
    expect(await response.json()).toEqual({ message: "Ruta no encontrada." });
  });
});
