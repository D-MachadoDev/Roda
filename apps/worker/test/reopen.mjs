import assert from "node:assert/strict";
import {
  historicOrder,
  historicPhotoKey,
  historicSession,
  historicToken,
  png,
} from "./fixtures.mjs";

const base = "http://127.0.0.1:18764";
const headers = { Cookie: `ordentaller_session=${historicSession}` };
const get = (path, authorized = false) =>
  fetch(base + path, { headers: authorized ? headers : {} });
const list = await get("/api/orders", true);
assert.equal(list.status, 200);
const orders = (await list.json()).items;
const historic = await get(`/api/orders/${historicOrder}`, true);
const historicDetail = await historic.json();
assert.equal(historicDetail.id, historicOrder);
assert.deepEqual(
  Buffer.from(await (await get(historicDetail.photos[0].url, true)).arrayBuffer()),
  png,
);
assert.equal((await get(historicDetail.photos[0].url)).status, 401);
assert.equal((await get(`/api/uploads/${historicPhotoKey}`)).status, 404);
const repaired = orders.find(({ status }) => status === "in_repair");
assert.ok(repaired);
const repairedOrder = await get(`/api/orders/${repaired.id}`, true);
const photos = (await repairedOrder.json()).photos;
assert.equal(photos.length, 2);
assert.deepEqual(Buffer.from(await (await get(photos[0].url, true)).arrayBuffer()), png);
assert.equal((await get(photos[0].url)).status, 401);
const publicOrder = await get(`/api/public/orders/${historicToken}`);
assert.equal(publicOrder.status, process.argv[2] === "rollback" ? 404 : 200);
