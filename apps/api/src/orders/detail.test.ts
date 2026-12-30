import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OrderDetail } from "@roda/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/service.js";
import { type LocalDatabase, openDatabase } from "../db/client.js";

let tempDir: string;
let database: LocalDatabase;
let server: Server;
let baseUrl: string;

beforeEach(async () => {
  tempDir = mkdtempSync(join(tmpdir(), "roda-orders-detail-test-"));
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

async function registerWorkshop(email: string): Promise<{ cookiePair: string }> {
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

async function createSampleOrder(cookiePair: string): Promise<OrderDetail> {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({
      customerName: "Laura Demo",
      customerPhone: "300 123 4567",
      equipmentLabel: "Bicicleta Demo",
      plateOrSerial: "BIC-42",
      problemDescription: "Freno trasero desajustado.",
      budgetItems: [{ description: "Ajuste de freno", quantity: 1, unitPriceCop: 45000 }],
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as OrderDetail;
}

describe("GET /api/orders/:id", () => {
  it("returns the OrderDetail DTO matching POST /api/orders for the owning workshop", async () => {
    const { cookiePair } = await registerWorkshop("detalle@demo.test");
    const created = await createSampleOrder(cookiePair);

    const response = await fetch(`${baseUrl}/api/orders/${created.id}`, {
      headers: { Cookie: cookiePair },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(created);
  });

  it("returns 404 when accessing another workshop order or a nonexistent order", async () => {
    const first = await registerWorkshop("propio@demo.test");
    const second = await registerWorkshop("ajeno@demo.test");
    const created = await createSampleOrder(first.cookiePair);

    const crossWorkshop = await fetch(`${baseUrl}/api/orders/${created.id}`, {
      headers: { Cookie: second.cookiePair },
    });
    const missing = await fetch(`${baseUrl}/api/orders/OT-NOEXISTE`, {
      headers: { Cookie: first.cookiePair },
    });

    expect(crossWorkshop.status).toBe(404);
    expect(crossWorkshop.headers.get("cache-control")).toBe("no-store");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 401 when unauthenticated", async () => {
    const response = await fetch(`${baseUrl}/api/orders/OT-12345678`);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
