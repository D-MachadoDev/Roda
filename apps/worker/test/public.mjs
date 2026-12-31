import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  historicOrder,
  historicPhotoId,
  historicPhotoKey,
  historicSession,
  historicToken,
  order,
  png,
} from "./fixtures.mjs";

const origin = "http://127.0.0.1:18764";
const cookie = `ordentaller_session=${historicSession}`;
const ownerId = "legacy-password";
const legacy = `/api/orders/${historicOrder}`;
const uploadBody = { dataUrl: `data:image/png;base64,${png.toString("base64")}` };

async function call(
  path,
  { method = "GET", body, authorized = false, workshop = ownerId, headers = {}, status = 200 } = {},
) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      ...(authorized ? { Cookie: cookie, "X-Expected-Workshop-Id": workshop } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (status !== null && response.status !== status)
    assert.fail(
      `${method} ${path.split("/").slice(0, 4).join("/")}: expected ${status}, got ${response.status}; ${await response.text()}`,
    );
  return response;
}
const json = async (...args) => (await call(...args)).json();
const post = (path, body, status, authorized = false) =>
  json(path, { method: "POST", body, status, authorized });
const tracking = (token) => `/api/public/orders/${token}`;
const budget = (token) => `${tracking(token)}/budget-decision`;
const requestCode = (token, status) =>
  post(`${budget(token)}/request-code`, { decision: "approved" }, status);
const getLegacy = async () => {
  const detail = await json(legacy, { authorized: true });
  const historical = detail.photos.find(({ id }) => id === historicPhotoId);
  assert.ok(historical);
  const asset = await call(historical.url, { authorized: true });
  assert.equal(asset.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(Buffer.from(await asset.arrayBuffer()), png);
  await json(historical.url, { status: 401 });
  await json(`/api/uploads/${historicPhotoKey}`, { status: 404 });
  const publicView = await json(tracking(historicToken));
  assert.deepEqual(publicView.photos, []);
  assert.equal(publicView.statusHistory[0].note, null);
  assert.equal(publicView.customerName, undefined);
  assert.equal(publicView.customerPhone, undefined);
  assert.equal(publicView.email, undefined);
  return detail;
};

if (process.argv[2] === "disabled") {
  await getLegacy();
  await post(budget(historicToken), { decision: "approved" }, 403);
  assert.equal((await requestCode(historicToken, 503)).code, "EMAIL_PROVIDER_UNAVAILABLE");
  process.exit(0);
}

const initial = await getLegacy();
assert.equal(initial.status, "awaiting_approval");
const start = await post("/api/orders", order, 201, true);
const privatePath = `/api/orders/${start.id}`;
const upload = (body, status) => post(`${privatePath}/photos`, body, status, true);
const priorStage = {
  status: "in_repair",
  expectedVersion: start.version,
  clientRequestId: randomUUID(),
};
const stage = (body, status) =>
  json(`${privatePath}/status`, { method: "PATCH", authorized: true, body, status });
assert.equal((await stage(priorStage, 409)).code, "BUDGET_APPROVAL_REQUIRED");
await json(`${privatePath}/photos`, {
  method: "POST",
  body: uploadBody,
  authorized: true,
  workshop: "legacy-email",
  status: 403,
});
await upload({ dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }, 400);
await upload({ dataUrl: "data:image/png;base64,AAAA" }, 400);
const hidden = await upload(uploadBody, 201);
const shared = await upload(
  { ...uploadBody, visibleToCustomer: true, caption: "Shared photo" },
  201,
);
await json(hidden.url, { status: 401 });
const view = await json(tracking(start.publicToken));
assert.deepEqual(
  view.photos.map(({ id }) => id),
  [shared.id],
);
assert.equal(view.publicToken, start.publicToken);
assert.equal(view.emailVerificationAvailable, true);
assert.equal(view.customerEmail, undefined);
assert.equal(JSON.stringify(view).includes(order.customerEmail), false);
await json(`${tracking(start.publicToken)}/photos/${hidden.id}`, { status: 404 });
await json(`${tracking(start.publicToken)}/photos/${historicPhotoId}`, { status: 404 });
await json(`${tracking(historicToken)}/photos/${shared.id}`, { status: 404 });
const sharedImage = await call(view.photos[0].url);
assert.equal(sharedImage.headers.get("Cache-Control"), "private, no-store");
assert.equal(sharedImage.headers.get("Content-Type"), "image/png");
assert.deepEqual(Buffer.from(await sharedImage.arrayBuffer()), png);

const removable = await upload({ ...uploadBody, visibleToCustomer: true }, 201);
function readLocalPhoto(photoId) {
  const state = process.env.RODA_LOCAL_STATE;
  assert.ok(state, "This test requires an isolated local Worker state.");
  const result = spawnSync(
    "wrangler",
    [
      "r2",
      "object",
      "get",
      `roda-local-photos/private/${photoId}`,
      "--config",
      "apps/worker/test/wrangler.jsonc",
      "--local",
      "--persist-to",
      state,
      "--pipe",
      "--env-file",
      "/dev/null",
    ],
    {
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false" },
    },
  );
  assert.ifError(result.error);
  return result;
}
const storedPhoto = readLocalPhoto(removable.id);
assert.equal(storedPhoto.status, 0, storedPhoto.stderr.toString());
assert.deepEqual(storedPhoto.stdout, png);
const removablePublic = `${tracking(start.publicToken)}/photos/${removable.id}`;
await (await call(removablePublic)).body?.cancel();
await call(removable.url, { method: "DELETE", status: 401 });
await call(removable.url, {
  method: "DELETE",
  authorized: true,
  workshop: "legacy-email",
  status: 403,
});
const another = await call("/api/auth/register", {
  method: "POST",
  body: {
    workshopName: "Foreign workshop",
    email: "foreign-photo@example.test",
    password: "Synthetic password for local integration",
  },
  status: 201,
});
const { workshop: foreignWorkshop } = await another.json();
const foreignCookie = another.headers.get("Set-Cookie")?.split(";")[0];
assert.ok(foreignCookie);
await call(removable.url, {
  method: "DELETE",
  headers: { Cookie: foreignCookie, "X-Expected-Workshop-Id": foreignWorkshop.id },
  status: 404,
});
await call(removable.url, { method: "DELETE", authorized: true, status: 204 });
const removedPhoto = readLocalPhoto(removable.id);
assert.equal(removedPhoto.status, 1);
assert.match(removedPhoto.stderr.toString(), /The specified key does not exist/);
await call(removable.url, { method: "DELETE", authorized: true, status: 404 });
await call(removable.url, { authorized: true, status: 404 });
await call(removablePublic, { status: 404 });
assert.deepEqual(
  (await json(privatePath, { authorized: true })).photos.map(({ id }) => id).sort(),
  [hidden.id, shared.id].sort(),
);
assert.deepEqual(
  (await json(tracking(start.publicToken))).photos.map(({ id }) => id),
  [shared.id],
);

const uncertainOrder = await post(
  "/api/orders",
  { ...order, equipmentLabel: "Uncertain email fixture" },
  201,
  true,
);
// Force an ambiguous result at the mail provider boundary.
const stubResponse = await call("/api/local-test/next-email-uncertain", { method: "POST" });
await stubResponse.body?.cancel();
assert.match((await requestCode(uncertainOrder.publicToken, 502)).message, /No pudimos confirmar/);
assert.equal((await requestCode(uncertainOrder.publicToken, 429)).code, "OTP_RESEND_COOLDOWN");
const challenge = await requestCode(start.publicToken, 201);
assert.equal((await requestCode(start.publicToken, 429)).code, "OTP_RESEND_COOLDOWN");
const events = await json("/api/local-test/events");
assert.equal(events.budgetMail.length, 1);
assert.equal(events.budgetMail[0].key, challenge.challengeId);
assert.deepEqual(events.budgetMail[0].to, [order.customerEmail]);
const code = events.budgetMail[0].text.match(/\b\d{6}\b/)[0];
const verification = {
  challengeId: challenge.challengeId,
  decision: "approved",
  code,
  customerNote: "Private OTP note",
};
const verify = `${budget(start.publicToken)}/verify`;
const incorrect = code === "000000" ? "000001" : "000000";
assert.equal((await post(verify, { ...verification, code: incorrect }, 400)).attemptsRemaining, 4);
const results = await Promise.all(
  [1, 2].map(() => call(verify, { method: "POST", body: verification, status: null })),
);
assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
const approved = await results.find(({ status }) => status === 200).json();
await results.find(({ status }) => status === 409).body?.cancel();
assert.equal(approved.budgetVerificationState, "approved_verified");
assert.equal(approved.approval.customerNote, null);
assert.equal(approved.statusHistory.length, view.statusHistory.length + 1);
assert.ok(approved.statusHistory.every(({ note }) => note === null));
const repaired = await stage({ ...priorStage, expectedVersion: approved.version }, 200);
assert.equal(repaired.status, "in_repair");
assert.equal(repaired.approval.customerNote, "Private OTP note");

const rotateOrder = await post("/api/orders", order, 201, true);
const rotatePath = `/api/orders/${rotateOrder.id}`;
const photo = await post(
  `${rotatePath}/photos`,
  { ...uploadBody, visibleToCustomer: true },
  201,
  true,
);
const oldUrl = `${tracking(rotateOrder.publicToken)}/photos/${photo.id}`;
await (await call(oldUrl)).body?.cancel();
const pending = await requestCode(rotateOrder.publicToken, 201);
const pendingCode = (await json("/api/local-test/events")).budgetMail
  .at(-1)
  .text.match(/\b\d{6}\b/)[0];
const rotated = await post(`${rotatePath}/public-link`, {}, 200, true);
assert.notEqual(rotated.publicToken, rotateOrder.publicToken);
await json(tracking(rotateOrder.publicToken), { status: 404 });
await json(oldUrl, { status: 404 });
await (await call(`${tracking(rotated.publicToken)}/photos/${photo.id}`)).body?.cancel();
await post(
  `${budget(rotateOrder.publicToken)}/verify`,
  { ...verification, challengeId: pending.challengeId, code: pendingCode },
  404,
);
assert.equal(
  (
    await post(
      `${budget(rotated.publicToken)}/verify`,
      { ...verification, challengeId: pending.challengeId, code: pendingCode },
      409,
    )
  ).code,
  "OTP_INVALIDATED",
);

const homepage = await call("/ordenes");
const html = await homepage.text();
assert.match(html, /<div id="root"/);
const hashedAsset = html.match(/src="(\/assets\/[^"]+)"/)[1];
const asset = await call(hashedAsset);
const tag = asset.headers.get("ETag");
assert.ok(tag);
await asset.body?.cancel();
const conditional = await call(hashedAsset, { headers: { "If-None-Match": tag }, status: 304 });
assert.equal(conditional.headers.get("X-Content-Type-Options"), "nosniff");
assert.equal(
  (await call("/assets/no-such.js", { status: 404 })).headers.get("Cache-Control"),
  "no-store",
);
const trackingPage = await call(`/seguimiento/${rotated.publicToken}`);
assert.match(await trackingPage.text(), /<div id="root"/);
const sw = await call("/sw.js");
assert.equal(sw.headers.get("Cache-Control"), "no-cache");
assert.match(sw.headers.get("Content-Type"), /javascript/);
await sw.body?.cancel();
