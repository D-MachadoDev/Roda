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
  tempDir = mkdtempSync(join(tmpdir(), "roda-orders-create-test-"));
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

async function registerWorkshop(
  email: string,
): Promise<{ cookiePair: string; workshopId: string }> {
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
  const body = (await response.json()) as { workshop: { id: string } };
  return { cookiePair, workshopId: body.workshop.id };
}

const sampleOrderPayload = {
  customerName: "Camila Torres",
  customerPhone: "300 123 4567",
  equipmentLabel: "Moto Yamaha FZ",
  plateOrSerial: "ABC12D",
  problemDescription: "No mantiene ralentí en frío.",
  budgetItems: [
    { description: "Limpieza de inyector", quantity: 1, unitPriceCop: 80000 },
    { description: "Empaque", quantity: 2, unitPriceCop: 15000 },
  ],
};

describe("POST /api/orders", () => {
  it("creates an order with budget items and initial received event under the session workshop", async () => {
    const first = await registerWorkshop("taller-a@demo.test");
    const second = await registerWorkshop("taller-b@demo.test");

    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: first.cookiePair,
      },
      body: JSON.stringify(sampleOrderPayload),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const order = (await response.json()) as OrderDetail;
    expect(order.id).toMatch(/^OT-[0-9A-F]{8}$/);
    expect(order.publicToken.length).toBeGreaterThan(10);
    expect(order.status).toBe("received");
    expect(order.version).toBe(1);
    expect(order.budgetTotalCop).toBe(110000);
    expect(order.budgetDecision).toBeNull();
    expect(order.budgetVerificationState).toBe("pending");
    expect(order.isFreeBudget).toBe(false);
    expect(typeof order.budgetHash).toBe("string");
    expect(order.photos).toEqual([]);
    expect(order.approval).toBeNull();
    expect(order.budgetItems).toHaveLength(2);
    expect(order.budgetItems[1]?.lineTotalCop).toBe(30000);
    expect(order.statusHistory).toHaveLength(1);
    expect(order.statusHistory[0]?.status).toBe("received");
    expect(order.statusHistory[0]?.note).toBe("Orden registrada en el taller.");

    const stored = database.sqlite
      .prepare("SELECT workshop_id FROM orders WHERE id = ?")
      .get(order.id) as { workshop_id: string } | undefined;
    expect(stored?.workshop_id).toBe(first.workshopId);
    expect(stored?.workshop_id).not.toBe(second.workshopId);
  });

  it("allows a 0 COP free budget and marks isFreeBudget as true", async () => {
    const { cookiePair } = await registerWorkshop("gratis@demo.test");

    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        ...sampleOrderPayload,
        plateOrSerial: "   ",
        budgetItems: [{ description: "Revisión de garantía", quantity: 1, unitPriceCop: 0 }],
      }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const order = (await response.json()) as OrderDetail;
    expect(order.budgetTotalCop).toBe(0);
    expect(order.isFreeBudget).toBe(true);
    expect(order.plateOrSerial).toBeNull();
  });

  it("rejects unauthenticated requests with 401 and no-store without creating rows", async () => {
    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sampleOrderPayload),
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const count = database.sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
      count: number;
    };
    expect(count.count).toBe(0);
  });

  it("rejects invalid order payloads with 400 and no-store without creating rows", async () => {
    const { cookiePair } = await registerWorkshop("invalida@demo.test");

    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        ...sampleOrderPayload,
        customerPhone: "6011234567",
        budgetItems: [],
      }),
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { fieldErrors?: Record<string, string> };
    expect(body.fieldErrors?.customerPhone).toBeTruthy();
    expect(body.fieldErrors?.budgetItems).toBeTruthy();

    const count = database.sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
      count: number;
    };
    expect(count.count).toBe(0);
  });

  it("rolls back order and budget items atomically if status event insert fails", async () => {
    const { cookiePair } = await registerWorkshop("rollback@demo.test");
    database.sqlite.exec(`
      CREATE TRIGGER fail_event_insert
      BEFORE INSERT ON order_status_events
      BEGIN
        SELECT RAISE(ABORT, 'event failure');
      END;
    `);

    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookiePair,
      },
      body: JSON.stringify(sampleOrderPayload),
    });

    expect(response.status).toBe(500);
    for (const table of ["orders", "budget_items", "order_status_events"]) {
      const row = database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
        count: number;
      };
      expect(row.count).toBe(0);
    }
  });
});
