import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { order, png } from "./fixtures.mjs";

const base = "http://127.0.0.1:18764";
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function testPng(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  const image = deflateSync(Buffer.alloc((width + 1) * height));
  return Buffer.concat([
    png.subarray(0, 8),
    chunk("IHDR", header),
    chunk("IDAT", image),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function cpuTicks(pid) {
  const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
  return Number(fields[11]) + Number(fields[12]);
}
async function post(path, body, extraHeaders = {}) {
  return fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
}
const registered = await post("/api/auth/register", {
  workshopName: "Fresh workshop",
  email: "fresh@example.test",
  password: "Fresh synthetic password",
});
assert.equal(registered.status, 201);
const { workshop } = await registered.json();
const headers = {
  Cookie: registered.headers.getSetCookie()[0].split(";")[0],
  "X-Expected-Workshop-Id": workshop.id,
};
const created = await post("/api/orders", order, headers);
assert.equal(created.status, 201);
const data = await created.json();
const upload = (image) =>
  post(
    `/api/orders/${data.id}/photos`,
    {
      dataUrl: `data:image/png;base64,${image.toString("base64")}`,
    },
    headers,
  );

const large = testPng(6000, 4000);
const pid = Number(process.argv[2]);
const measureCpu = Number.isSafeInteger(pid) && pid > 0;
const before = measureCpu ? cpuTicks(pid) : 0;
const started = performance.now();
for (let i = 0; i < 3; i += 1) {
  const accepted = await upload(large);
  assert.equal(accepted.status, 201);
  await accepted.body?.cancel();
}
const elapsed = performance.now() - started;
if (measureCpu) {
  const ticks = cpuTicks(pid) - before;
  const frequency = process.argv[3];
  process.stdout.write(
    `Three 24 megapixel PNG uploads: workerd used ${ticks} CPU ticks${frequency ? ` at ${frequency} Hz` : ""}, ${elapsed.toFixed(1)} ms elapsed.\n`,
  );
}
const overPixels = await upload(testPng(6001, 4000));
assert.equal(overPixels.status, 400);
await overPixels.body?.cancel();
const overBytes = await upload(Buffer.alloc(5 * 1024 * 1024 + 1));
assert.equal(overBytes.status, 413);
await overBytes.body?.cancel();
const remaining = await Promise.all(Array.from({ length: 11 }, () => upload(png)));
assert.equal(remaining.filter(({ status }) => status === 201).length, 9);
assert.equal(remaining.filter(({ status }) => status === 409).length, 2);
await Promise.all(remaining.map((response) => response.body?.cancel()));
const detail = await fetch(`${base}/api/orders/${data.id}`, { headers });
assert.equal((await detail.json()).photos.length, 12);
process.stdout.write(
  "PASS fresh migrations, password registration, photo byte/pixel limits and concurrent photo quota.\n",
);
