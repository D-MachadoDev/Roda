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
let previousAllowSimulated: string | undefined;

beforeEach(async () => {
  previousAllowSimulated = process.env.ALLOW_SIMULATED_ERRORS;
  delete process.env.ALLOW_SIMULATED_ERRORS;
  tempDir = mkdtempSync(join(tmpdir(), "roda-orders-status-test-"));
  database = openDatabase(join(tempDir, "roda.db"));
  server = createApiServer({ database, isProduction: false });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  if (previousAllowSimulated === undefined) {
    delete process.env.ALLOW_SIMULATED_ERRORS;
  } else {
    process.env.ALLOW_SIMULATED_ERRORS = previousAllowSimulated;
  }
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
      customerName: "Sofía Demo",
      customerPhone: "300 123 4567",
      equipmentLabel: "Tablet Demo",
      problemDescription: "Pantalla con líneas verticales.",
      budgetItems: [{ description: "Revisión de flex", quantity: 1, unitPriceCop: 40000 }],
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as OrderDetail;
}

describe("PATCH /api/orders/:id/status", () => {
  it("transitions received to diagnosing and appends a status history event atomically", async () => {
    const { cookiePair } = await registerWorkshop("estado@demo.test");
    const created = await createSampleOrder(cookiePair);

    const response = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookiePair },
      body: JSON.stringify({
        status: "diagnosing",
        note: "Ingresó a banco de pruebas.",
        expectedVersion: created.version,
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const updated = (await response.json()) as OrderDetail;
    expect(updated.status).toBe("diagnosing");
    expect(updated.version).toBe(2);
    expect(updated.statusHistory).toHaveLength(2);
    expect(updated.statusHistory[1]?.status).toBe("diagnosing");
    expect(updated.statusHistory[1]?.note).toBe("Ingresó a banco de pruebas.");
  });

  it("blocks budget-gated statuses without approved budget verification", async () => {
    const { cookiePair } = await registerWorkshop("bloqueado@demo.test");
    const created = await createSampleOrder(cookiePair);

    const response = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookiePair },
      body: JSON.stringify({
        status: "in_repair",
        expectedVersion: created.version,
      }),
    });

    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe("BUDGET_APPROVAL_REQUIRED");

    const row = database.sqlite
      .prepare("SELECT status, version FROM orders WHERE id = ?")
      .get(created.id) as { status: string; version: number };
    expect(row).toEqual({ status: "received", version: 1 });
  });

  it("returns 500 and keeps state/history unchanged when ALLOW_SIMULATED_ERRORS=true in non-production", async () => {
    process.env.ALLOW_SIMULATED_ERRORS = "true";
    const { cookiePair } = await registerWorkshop("sim500@demo.test");
    const created = await createSampleOrder(cookiePair);

    const simulated = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookiePair,
        "x-simulate-error": "500",
      },
      body: JSON.stringify({
        status: "diagnosing",
        expectedVersion: created.version,
      }),
    });

    expect(simulated.status).toBe(500);
    expect(await simulated.json()).toMatchObject({ code: "ORDER_STATUS_SIMULATED_FAILURE" });
    expect(simulated.headers.get("cache-control")).toBe("no-store");

    const check = await fetch(`${baseUrl}/api/orders/${created.id}`, {
      headers: { Cookie: cookiePair },
    });
    const after = (await check.json()) as OrderDetail;
    expect(after.status).toBe("received");
    expect(after.version).toBe(1);
    expect(after.statusHistory).toHaveLength(1);
  });

  it("ignores simulated error header by default when ALLOW_SIMULATED_ERRORS is unset", async () => {
    const { cookiePair } = await registerWorkshop("nosim@demo.test");
    const created = await createSampleOrder(cookiePair);

    const response = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookiePair,
        "x-simulate-error": "500",
      },
      body: JSON.stringify({
        status: "diagnosing",
        expectedVersion: created.version,
      }),
    });

    expect(response.status).toBe(200);
    const updated = (await response.json()) as OrderDetail;
    expect(updated.status).toBe("diagnosing");
  });

  it("enforces workshop isolation (404), version check (428/409), and authentication (401)", async () => {
    const unauth = await fetch(`${baseUrl}/api/orders/OT-12345678/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "diagnosing", expectedVersion: 1 }),
    });
    expect(unauth.status).toBe(401);

    const first = await registerWorkshop("owner@demo.test");
    const second = await registerWorkshop("other@demo.test");
    const created = await createSampleOrder(first.cookiePair);

    const cross = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: second.cookiePair },
      body: JSON.stringify({ status: "diagnosing", expectedVersion: 1 }),
    });
    expect(cross.status).toBe(404);

    const missingVersion = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: first.cookiePair },
      body: JSON.stringify({ status: "diagnosing" }),
    });
    expect(missingVersion.status).toBe(428);

    const staleVersion = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: first.cookiePair },
      body: JSON.stringify({ status: "diagnosing", expectedVersion: 99 }),
    });
    expect(staleVersion.status).toBe(409);
  });

  it("handles idempotent retries by clientRequestId before expectedVersion without duplicating history", async () => {
    const first = await registerWorkshop("retry@demo.test");
    const other = await registerWorkshop("retry-other@demo.test");
    const created = await createSampleOrder(first.cookiePair);
    const clientRequestId = "11111111-1111-4111-8111-111111111111";

    const initial = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: first.cookiePair },
      body: JSON.stringify({
        status: "diagnosing",
        note: "Primer intento",
        expectedVersion: 1,
        clientRequestId,
      }),
    });
    expect(initial.status).toBe(200);
    const firstBody = (await initial.json()) as OrderDetail;
    expect(firstBody.version).toBe(2);
    expect(firstBody.statusHistory).toHaveLength(2);

    // Retry with the SAME clientRequestId and the now-stale expectedVersion: 1.
    const retry = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: first.cookiePair },
      body: JSON.stringify({
        status: "diagnosing",
        note: "Primer intento",
        expectedVersion: 1,
        clientRequestId,
      }),
    });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual(firstBody);

    // Cross-workshop retry cannot probe or read the order.
    const crossRetry = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: other.cookiePair },
      body: JSON.stringify({
        status: "diagnosing",
        expectedVersion: 1,
        clientRequestId,
      }),
    });
    expect(crossRetry.status).toBe(404);

    // Partial unique index enforces uniqueness of non-null (order_id, client_request_id).
    expect(() =>
      database.sqlite
        .prepare(
          `INSERT INTO order_status_events (id, order_id, status, note, client_request_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "dup-ev",
          created.id,
          "diagnosing",
          "duplicado",
          clientRequestId,
          new Date().toISOString(),
        ),
    ).toThrow(/UNIQUE/i);
  });

  it("rejects gated transitions when budget_items changed after approval without bumping version", async () => {
    const { cookiePair } = await registerWorkshop("stale-budget@demo.test");
    const created = await createSampleOrder(cookiePair);

    database.sqlite
      .prepare(
        `UPDATE orders
         SET budget_decision = 'approved',
             budget_decision_at = ?,
             budget_approval_method = 'sms_otp',
             budget_approval_hash = ?
         WHERE id = ?`,
      )
      .run(new Date().toISOString(), created.budgetHash ?? "", created.id);

    // Edit budget item price directly without changing orders.version.
    database.sqlite
      .prepare("UPDATE budget_items SET unit_price_cop = 99000 WHERE order_id = ?")
      .run(created.id);

    const response = await fetch(`${baseUrl}/api/orders/${created.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookiePair },
      body: JSON.stringify({
        status: "in_repair",
        expectedVersion: created.version,
      }),
    });

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      code?: string;
      currentOrder?: OrderDetail;
    };
    expect(body.code).toBe("BUDGET_APPROVAL_REQUIRED");
    expect(body.currentOrder?.budgetVerificationState).toBe("stale");
  });
});
