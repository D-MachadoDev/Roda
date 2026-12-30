import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OrderDetail, PaginatedOrdersResponse } from "@roda/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/service.js";
import { type LocalDatabase, openDatabase } from "../db/client.js";

let tempDir: string;
let database: LocalDatabase;
let server: Server;
let baseUrl: string;

beforeEach(async () => {
  tempDir = mkdtempSync(join(tmpdir(), "roda-orders-list-test-"));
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

async function createSampleOrder(
  cookiePair: string,
  overrides: Partial<{
    customerName: string;
    equipmentLabel: string;
    plateOrSerial: string;
    problemDescription: string;
    unitPriceCop: number;
  }> = {},
): Promise<OrderDetail> {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({
      customerName: overrides.customerName ?? "Cliente Demo",
      customerPhone: "300 123 4567",
      equipmentLabel: overrides.equipmentLabel ?? "Portátil Demo",
      plateOrSerial: overrides.plateOrSerial ?? "SER-001",
      problemDescription: overrides.problemDescription ?? "No enciende correctamente.",
      budgetItems: [
        { description: "Diagnóstico", quantity: 1, unitPriceCop: overrides.unitPriceCop ?? 50000 },
      ],
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as OrderDetail;
}

describe("GET /api/orders", () => {
  it("lists only orders owned by the authenticated workshop with computed budget totals", async () => {
    const first = await registerWorkshop("lista-a@demo.test");
    const second = await registerWorkshop("lista-b@demo.test");

    const orderA = await createSampleOrder(first.cookiePair, {
      customerName: "Ana Taller A",
      unitPriceCop: 75000,
    });
    await createSampleOrder(second.cookiePair, {
      customerName: "Beto Taller B",
      unitPriceCop: 90000,
    });

    const response = await fetch(`${baseUrl}/api/orders`, {
      headers: { Cookie: first.cookiePair },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as PaginatedOrdersResponse;
    expect(body.total).toBe(1);
    expect(body.page).toBe(1);
    expect(body.totalPages).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe(orderA.id);
    expect(body.items[0]?.budgetTotalCop).toBe(75000);
  });

  it("supports status filter, case-insensitive search with LIKE escaping, and pagination", async () => {
    const { cookiePair } = await registerWorkshop("filtros@demo.test");
    await createSampleOrder(cookiePair, {
      customerName: "Carlos 100% Real",
      plateOrSerial: "ABC_01",
    });
    const diagnosing = await createSampleOrder(cookiePair, {
      customerName: "Diana Especial",
      plateOrSerial: "XYZ99",
    });
    database.sqlite
      .prepare("UPDATE orders SET status = 'diagnosing' WHERE id = ?")
      .run(diagnosing.id);

    const byStatus = await fetch(`${baseUrl}/api/orders?status=diagnosing`, {
      headers: { Cookie: cookiePair },
    });
    const byStatusBody = (await byStatus.json()) as PaginatedOrdersResponse;
    expect(byStatusBody.total).toBe(1);
    expect(byStatusBody.items[0]?.id).toBe(diagnosing.id);

    const byWildcard = await fetch(`${baseUrl}/api/orders?q=${encodeURIComponent("100%")}`, {
      headers: { Cookie: cookiePair },
    });
    const byWildcardBody = (await byWildcard.json()) as PaginatedOrdersResponse;
    expect(byWildcardBody.total).toBe(1);
    expect(byWildcardBody.items[0]?.customerName).toBe("Carlos 100% Real");

    const paged = await fetch(`${baseUrl}/api/orders?page=2&pageSize=1`, {
      headers: { Cookie: cookiePair },
    });
    const pagedBody = (await paged.json()) as PaginatedOrdersResponse;
    expect(pagedBody.total).toBe(2);
    expect(pagedBody.totalPages).toBe(2);
    expect(pagedBody.page).toBe(2);
    expect(pagedBody.items).toHaveLength(1);
  });

  it("rejects unauthenticated requests with 401 and invalid queries with 400", async () => {
    const unauth = await fetch(`${baseUrl}/api/orders`);
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("no-store");

    const { cookiePair } = await registerWorkshop("querybad@demo.test");
    const badQuery = await fetch(`${baseUrl}/api/orders?status=inventado&pageSize=99`, {
      headers: { Cookie: cookiePair },
    });
    expect(badQuery.status).toBe(400);
    expect(badQuery.headers.get("cache-control")).toBe("no-store");
  });
});
