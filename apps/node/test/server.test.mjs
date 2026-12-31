import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { order as fixture, png } from "../../worker/test/fixtures.mjs";

const password = "Contraseña sintética de Node";

async function start(state) {
  const child = spawn(process.execPath, ["apps/node/dist/server.js"], {
    env: {
      ...process.env,
      RODA_NODE_DATA: state,
      RODA_NODE_PORT: "0",
      ALLOW_SIMULATED_ERRORS: "false",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  const server = {
    async close() {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      const [code] = await exited;
      assert.equal(code, 0);
    },
  };
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(10000) }),
      exited.then(() => {
        throw new Error("Node exited before listening.");
      }),
    ]);
    const base = /http:\/\/127\.0\.0\.1:\d+$/.exec(line)?.[0];
    assert.ok(base);
    return { ...server, base };
  } catch (error) {
    await server.close();
    throw error;
  } finally {
    lines.close();
  }
}

function request(
  server,
  path,
  { data, method = data === undefined ? "GET" : "POST", headers = {} } = {},
) {
  return fetch(server.base + path, {
    method,
    headers: { ...(data === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
}

async function signup(server, slug) {
  const response = await request(server, "/api/auth/register", {
    data: { workshopName: `Taller ${slug}`, email: `${slug}@example.test`, password },
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.getSetCookie()[0];
  assert.match(
    cookie,
    /^ordentaller_session=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=604800$/,
  );
  const { workshop } = await response.json();
  return { Cookie: cookie.split(";")[0], "X-Expected-Workshop-Id": workshop.id };
}

test("Node serves the existing app and persists isolated orders, sessions and photos after restart", {
  timeout: 30000,
}, async () => {
  const data = mkdtempSync(join(tmpdir(), "roda-node-contract-"));
  let server;
  try {
    server = await start(data);
    assert.deepEqual(await (await request(server, "/api/health")).json(), { ok: true, db: "ok" });
    const page = await request(server, "/ordenes/OT-00000000");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Roda · Taller<\/title>/);
    assert.equal((await request(server, "/assets/does-not-exist.js")).status, 404);
    assert.equal((await request(server, "/api/orders")).status, 401);
    const wrongHost = await new Promise((resolve, reject) => {
      get(
        `${server.base}/api/orders`,
        { headers: { Host: "outside.example.test" } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      ).once("error", reject);
    });
    assert.equal(wrongHost, 400);
    assert.equal(
      (
        await request(server, "/api/auth/login", {
          headers: { Origin: "http://outside.example.test" },
          data: { email: "taller-a@example.test", password },
        })
      ).status,
      403,
    );

    const owner = await signup(server, "taller-a");
    const outsider = await signup(server, "taller-b");
    const created = await request(server, "/api/orders", {
      data: { ...fixture, customerEmail: "cliente@example.test" },
      headers: owner,
    });
    assert.equal(created.status, 201);
    const { id, publicToken, version, customerName } = await created.json();
    const detail = `/api/orders/${id}`;
    const tracking = `/api/public/orders/${publicToken}`;
    assert.equal((await request(server, detail, { headers: outsider })).status, 404);
    const publicOrder = await (await request(server, tracking)).json();
    assert.equal("customerEmail" in publicOrder, false);
    assert.equal("customerPhone" in publicOrder, false);
    assert.equal("customerName" in publicOrder, false);

    const upload = async (visibleToCustomer) => {
      const response = await request(server, `${detail}/photos`, {
        data: {
          dataUrl: `data:image/png;base64,${png.toString("base64")}`,
          caption: "Recepción",
          visibleToCustomer,
        },
        headers: owner,
      });
      assert.equal(response.status, 201);
      return response.json();
    };
    const privatePhoto = await upload(false);
    const sharedPhoto = await upload(true);
    assert.equal((await request(server, privatePhoto.url, { headers: outsider })).status, 404);
    assert.equal((await request(server, privatePhoto.url)).status, 401);
    assert.equal((await request(server, `${tracking}/photos/${privatePhoto.id}`)).status, 404);
    const photo = await request(server, `${tracking}/photos/${sharedPhoto.id}`);
    assert.equal(photo.headers.get("content-type"), "image/png");
    assert.equal(photo.headers.get("cache-control"), "private, no-store");
    const photoBytes = Buffer.from(await photo.arrayBuffer());
    assert.deepEqual(photoBytes, png);

    const db = new DatabaseSync(join(data, "roda.db"));
    const migrations = db.prepare("SELECT name FROM local_schema_migrations ORDER BY name").all();
    assert.equal(migrations.length, 8);
    assert.match(migrations[0].name, /^0001_/);
    assert.match(migrations.at(-1).name, /^0008_/);
    const change = {
      status: "diagnosing",
      note: "Revisar módulo",
      expectedVersion: version,
      clientRequestId: randomUUID(),
    };
    const update = () =>
      request(server, `${detail}/status`, { method: "PATCH", data: change, headers: owner });
    try {
      db.exec(`CREATE TRIGGER test_reject_status BEFORE UPDATE OF status ON orders BEGIN
        SELECT RAISE(ABORT, 'synthetic status failure');
      END;`);
      assert.equal((await update()).status, 500);
      const afterFailure = await (await request(server, detail, { headers: owner })).json();
      assert.equal(afterFailure.status, "received");
      assert.equal(afterFailure.version, version);
      assert.equal(afterFailure.statusHistory.length, 1);
      db.exec("DROP TRIGGER test_reject_status");
    } finally {
      db.close();
    }
    const concurrent = await Promise.all([update(), update()]);
    assert.deepEqual(
      concurrent.map((response) => response.status),
      [200, 200],
    );

    await server.close();
    server = undefined;
    server = await start(data);
    assert.equal((await request(server, "/api/auth/me", { headers: owner })).status, 200);
    const restored = await (await request(server, detail, { headers: owner })).json();
    assert.equal(restored.customerName, customerName);
    assert.equal(restored.status, "diagnosing");
    assert.equal(restored.version, version + 1);
    assert.equal(restored.statusHistory.filter((event) => event.note === change.note).length, 1);
    assert.equal(restored.photos.length, 2);
    const list = await (
      await request(server, "/api/orders?q=Synthetic+equipment", { headers: owner })
    ).json();
    assert.deepEqual(
      list.items.map((item) => item.id),
      [id],
    );
    const empty = await (await request(server, "/api/orders", { headers: outsider })).json();
    assert.deepEqual(empty.items, []);
    assert.equal((await update()).status, 200);
    const staleWrite = await request(server, `${detail}/status`, {
      method: "PATCH",
      data: { ...change, status: "awaiting_approval", clientRequestId: randomUUID() },
      headers: owner,
    });
    assert.equal(staleWrite.status, 409);
    assert.equal((await staleWrite.json()).code, "ORDER_STATUS_CONFLICT");
    assert.deepEqual(
      Buffer.from(
        await (await request(server, privatePhoto.url, { headers: owner })).arrayBuffer(),
      ),
      png,
    );
    const publicReloaded = await (await request(server, tracking)).json();
    assert.deepEqual(
      publicReloaded.photos.map((item) => item.id),
      [sharedPhoto.id],
    );
    assert.equal(
      publicReloaded.statusHistory.some((event) => event.note === change.note),
      false,
    );

    assert.equal(
      (await request(server, sharedPhoto.url, { method: "DELETE", headers: owner })).status,
      204,
    );
    assert.equal((await request(server, `${tracking}/photos/${sharedPhoto.id}`)).status, 404);
    assert.deepEqual(readdirSync(join(data, "photos", "private")), [privatePhoto.id]);
    const logout = await request(server, "/api/auth/logout", { method: "POST", headers: owner });
    assert.match(logout.headers.getSetCookie()[0], /Max-Age=0$/);
    assert.equal((await request(server, detail, { headers: owner })).status, 401);
  } finally {
    try {
      if (server) await server.close();
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  }
});
