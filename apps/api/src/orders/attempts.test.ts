import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OrderDetail } from "@roda/shared";
import { afterEach, describe, it } from "vitest";
import { createApiServer } from "../app.js";
import { type LocalDatabase, openDatabase } from "../db/client.js";

const tempDirs: string[] = [];

function createTestEnv(): { db: LocalDatabase; dbPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "roda-attempts-"));
  tempDirs.push(dir);
  const dbPath = join(dir, "test.db");
  const db = openDatabase(dbPath);
  return { db, dbPath };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

async function startServer(database: LocalDatabase): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = createApiServer({ database, isProduction: false });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function registerWorkshop(
  baseUrl: string,
  workshopName: string,
  email: string,
): Promise<{ cookie: string; workshopId: string }> {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workshopName,
      email,
      password: "clave-sintetica-segura",
    }),
  });
  assert.equal(response.status, 201);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie);
  const cookie = setCookie.split(";", 1)[0] ?? "";
  const body = (await response.json()) as { workshop: { id: string } };
  return { cookie, workshopId: body.workshop.id };
}

function validOrderPayload(overrides: Record<string, unknown> = {}) {
  return {
    customerName: "Laura Gómez",
    customerPhone: "3001234567",
    equipmentLabel: "Bicicleta gravel",
    plateOrSerial: "GRV-42",
    problemDescription: "Freno delantero roza con el disco.",
    budgetItems: [
      {
        description: "Alineación de pinza",
        quantity: 1,
        unitPriceCop: 0,
      },
    ],
    ...overrides,
  };
}

describe("GET/PUT /api/orders/attempts/:key", () => {
  it("enforces session, X-Expected-Workshop-Id, UUID v4 key, and no-store", async () => {
    const { db } = createTestEnv();
    const { baseUrl, close } = await startServer(db);
    try {
      const key = randomUUID();
      const unauth = await fetch(`${baseUrl}/api/orders/attempts/${key}`, {
        headers: { "X-Expected-Workshop-Id": "ws-1" },
      });
      assert.equal(unauth.status, 401);
      assert.equal(unauth.headers.get("cache-control"), "no-store");

      const wsA = await registerWorkshop(baseUrl, "Taller A", "a@demo.test");

      const missingHeader = await fetch(`${baseUrl}/api/orders/attempts/${key}`, {
        headers: { Cookie: wsA.cookie },
      });
      assert.equal(missingHeader.status, 400);
      assert.equal(missingHeader.headers.get("cache-control"), "no-store");

      const wrongWorkshop = await fetch(`${baseUrl}/api/orders/attempts/${key}`, {
        headers: {
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": "otro-taller",
        },
      });
      assert.equal(wrongWorkshop.status, 403);
      assert.equal(wrongWorkshop.headers.get("cache-control"), "no-store");

      const badKey = await fetch(`${baseUrl}/api/orders/attempts/no-es-uuid`, {
        headers: {
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
      });
      assert.equal(badKey.status, 400);
      assert.equal(badKey.headers.get("cache-control"), "no-store");

      const notVisible = await fetch(`${baseUrl}/api/orders/attempts/${key}`, {
        headers: {
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
      });
      assert.equal(notVisible.status, 404);
      assert.equal(notVisible.headers.get("cache-control"), "no-store");
      const notVisibleBody = (await notVisible.json()) as { code?: string };
      assert.equal(notVisibleBody.code, "ATTEMPT_NOT_VISIBLE");
    } finally {
      await close();
      db.close();
    }
  });

  it("recovers lost response, deduplicates retries, rejects mismatched payload (409), and isolates workshops", async () => {
    const { db } = createTestEnv();
    const { baseUrl, close } = await startServer(db);
    try {
      const wsA = await registerWorkshop(baseUrl, "Taller A", "a@demo.test");
      const wsB = await registerWorkshop(baseUrl, "Taller B", "b@demo.test");
      const key1 = randomUUID();
      const key2 = randomUUID();
      const payload = validOrderPayload();

      // 1. Validación compartida en PUT con payload inválido
      const invalidRes = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify({ ...payload, customerName: "A", budgetItems: [] }),
      });
      assert.equal(invalidRes.status, 400);
      assert.equal(invalidRes.headers.get("cache-control"), "no-store");
      const invalidBody = (await invalidRes.json()) as {
        fieldErrors: Record<string, string[]>;
      };
      assert.ok(invalidBody.fieldErrors.customerName?.length);
      assert.ok(invalidBody.fieldErrors.budgetItems?.length);

      // 2. Creación con 0 COP (respuesta simulada como "perdida" por el cliente)
      const createdRes = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(createdRes.status, 201);
      assert.equal(createdRes.headers.get("cache-control"), "no-store");
      const created = (await createdRes.json()) as OrderDetail;
      assert.equal(created.budgetTotalCop, 0);
      assert.equal(created.isFreeBudget, true);

      // 3. Consulta posterior recupera la misma orden
      const getRes = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        headers: {
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
      });
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get("cache-control"), "no-store");
      const recovered = (await getRes.json()) as OrderDetail;
      assert.equal(recovered.id, created.id);

      // 4. Reintento PUT idéntico devuelve 200 con la misma orden sin duplicar
      const retryRes = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(retryRes.status, 200);
      const retried = (await retryRes.json()) as OrderDetail;
      assert.equal(retried.id, created.id);

      // 5. Misma clave con payload distinto devuelve 409
      const conflictRes = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify(validOrderPayload({ customerName: "Otro cliente" })),
      });
      assert.equal(conflictRes.status, 409);

      // 6. Segundo intento legítimo crea una segunda orden
      const secondRes = await fetch(`${baseUrl}/api/orders/attempts/${key2}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(secondRes.status, 201);
      const second = (await secondRes.json()) as OrderDetail;
      assert.notEqual(second.id, created.id);

      // 7. Otro taller no accede al intento de A
      const crossGet = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        headers: {
          Cookie: wsB.cookie,
          "X-Expected-Workshop-Id": wsB.workshopId,
        },
      });
      assert.equal(crossGet.status, 404);

      const crossSpoof = await fetch(`${baseUrl}/api/orders/attempts/${key1}`, {
        headers: {
          Cookie: wsB.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
      });
      assert.equal(crossSpoof.status, 403);

      const orderCount = (
        db.sqlite
          .prepare("SELECT COUNT(*) AS n FROM orders WHERE workshop_id = ?")
          .get(wsA.workshopId) as { n: number }
      ).n;
      const attemptCount = (
        db.sqlite
          .prepare("SELECT COUNT(*) AS n FROM order_creation_attempts WHERE workshop_id = ?")
          .get(wsA.workshopId) as { n: number }
      ).n;
      assert.equal(orderCount, 2);
      assert.equal(attemptCount, 2);
    } finally {
      await close();
      db.close();
    }
  });

  it("rolls back all four writes when recording the attempt fails", async () => {
    const { db } = createTestEnv();
    const { baseUrl, close } = await startServer(db);
    try {
      const wsA = await registerWorkshop(baseUrl, "Taller A", "a@demo.test");
      db.sqlite.exec(`
        CREATE TRIGGER fail_attempt_insert
        BEFORE INSERT ON order_creation_attempts
        BEGIN
          SELECT RAISE(ABORT, 'simulated failure');
        END;
      `);

      const key = randomUUID();
      const res = await fetch(`${baseUrl}/api/orders/attempts/${key}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: wsA.cookie,
          "X-Expected-Workshop-Id": wsA.workshopId,
        },
        body: JSON.stringify(validOrderPayload()),
      });
      assert.equal(res.status, 500);

      for (const table of [
        "orders",
        "budget_items",
        "order_status_events",
        "order_creation_attempts",
      ]) {
        const count = (
          db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }
        ).n;
        assert.equal(count, 0, `${table} should be empty after rollback`);
      }
    } finally {
      await close();
      db.close();
    }
  });
});
