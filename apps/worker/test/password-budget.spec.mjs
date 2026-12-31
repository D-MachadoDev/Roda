import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { order, password } from "./fixtures.mjs";

const origin = "http://127.0.0.1:18764";
const disabledOrigin = "http://127.0.0.1:18765";
const auth = "/api/auth";
const events = async () => (await fetch(`${origin}/api/local-test/events`)).json();

async function hit(path, { method = "GET", data, cookie, status = 200, base = origin } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(cookie && { Cookie: cookie }),
      ...(data && { "Content-Type": "application/json" }),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const payload = await response.json();
  assert.equal(
    response.status,
    status,
    `${method} ${path.replace(/\/[A-Za-z0-9_-]{32}(?=\/|$)/g, "/[token]")}: ${payload.code ?? payload.message ?? ""}`,
  );
  return { payload, cookie: response.headers.getSetCookie()[0]?.split(";")[0] };
}

const account = async () => {
  const email = `${randomUUID()}@example.test`;
  const credentials = { email, password };
  const { cookie } = await hit(`${auth}/register`, {
    method: "POST",
    status: 201,
    data: { ...credentials, workshopName: "Taller de prueba" },
  });
  assert.ok(cookie);
  return { email, credentials, cookie };
};

test("recuperación genérica, reseteo exclusivo y revocación de sesiones", async () => {
  const { email, cookie, credentials } = await account();
  const second = await hit(`${auth}/login`, { method: "POST", data: credentials });
  const available = await hit(`${auth}/providers`);
  assert.equal(available.payload.passwordReset, true);
  const request = (email) => hit(`${auth}/password/forgot`, { method: "POST", data: { email } });
  const unknown = await request("unknown-password@example.test");
  const google = await request("google@example.test");
  const emailOnly = await request("email@example.test");
  const own = await Promise.all([request(email), request(email)]);
  for (const result of [google, emailOnly, ...own])
    assert.deepEqual(result.payload, unknown.payload);

  let messages = [];
  for (let tries = 0; tries < 30 && messages.length === 0; tries++) {
    messages = (await events()).mail.filter((mail) => mail.to[0] === email);
    if (!messages.length) await setTimeout(100);
  }
  assert.equal(messages.length, 1);
  const links = messages[0].text.match(/http[^\s]+/g);
  const url = new URL(links[0]);
  const resetPage = await fetch(origin + url.pathname + url.search);
  assert.equal(resetPage.status, 200);
  assert.equal(resetPage.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(resetPage.headers.get("Cache-Control"), "no-store");
  await resetPage.body?.cancel();
  assert.equal(url.pathname, "/restablecer-contrasena");
  const token = url.searchParams.get("token");
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const newPassword = "Replacement synthetic password";
  const reset = (data, status) => hit(`${auth}/password/reset`, { method: "POST", data, status });
  await reset({ token, newPassword, confirmPassword: "Does not match" }, 400);
  const change = { token, newPassword, confirmPassword: newPassword };
  // Un mismo enlace puede confirmar solo uno de dos envíos concurrentes.
  const response = () =>
    fetch(`${origin}${auth}/password/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    });
  const concurrent = await Promise.all([response(), response()]);
  assert.deepEqual(concurrent.map((value) => value.status).sort(), [200, 400]);
  await Promise.all(concurrent.map((value) => value.body?.cancel()));
  await reset(change, 400);
  await hit(`${auth}/me`, { cookie, status: 401 });
  await hit(`${auth}/me`, { cookie: second.cookie, status: 401 });
  await hit(`${auth}/login`, { method: "POST", data: credentials, status: 401 });
  await hit(`${auth}/login`, { method: "POST", data: { email, password: newPassword } });
  const sent = (await events()).mail.map((message) => message.to[0]);
  assert.ok(
    !sent.some((to) =>
      ["unknown-password@example.test", "google@example.test", "email@example.test"].includes(to),
    ),
  );
});

test("recuperación deshabilitada y token vencido", async () => {
  const disabled = await hit(`${auth}/providers`, { base: disabledOrigin });
  assert.equal(disabled.payload.passwordReset, false);
  await hit(`${auth}/password/forgot`, {
    base: disabledOrigin,
    method: "POST",
    data: { email: "password@example.test" },
    status: 503,
  });
  await hit(`${auth}/password/reset`, {
    method: "POST",
    status: 400,
    data: { token: "X".repeat(43), newPassword: password, confirmPassword: password },
  });
});

test("edición, revisión vinculada por correo y preservación del presupuesto previo", async () => {
  const { cookie } = await account();
  const outsider = await account();
  const created = (await hit("/api/orders", { method: "POST", status: 201, data: order, cookie }))
    .payload;
  const privatePath = `/api/orders/${created.id}`;
  const publicPath = `/api/public/orders/${created.publicToken}`;
  const decisionPath = `${publicPath}/budget-decision`;
  const items = (unitPriceCop) => [
    { description: "Revisión y repuesto", quantity: 1, unitPriceCop },
  ];
  const edit = (version, cost, session = cookie, status = 200) =>
    hit(`${privatePath}/budget`, {
      method: "PATCH",
      cookie: session,
      data: { expectedVersion: version, items: items(cost) },
      status,
    });
  const advance = (version, stage, response = 200) =>
    hit(`${privatePath}/status`, {
      method: "PATCH",
      cookie,
      status: response,
      data: { expectedVersion: version, status: stage },
    });
  const propose = (version, cost, response = 201) =>
    hit(`${privatePath}/budget-revisions`, {
      method: "POST",
      cookie,
      status: response,
      data: { expectedVersion: version, reason: "Se requiere otro repuesto", items: items(cost) },
    });
  const requestCode = (decision, revisionId, status = 201) =>
    hit(`${decisionPath}/request-code`, {
      method: "POST",
      status,
      data: { decision, revisionId },
    });
  const verify = async (challenge, revisionId, status = 200, suppliedCode) => {
    const message = (await events()).budgetMail.find((mail) => mail.key === challenge.challengeId);
    const code = suppliedCode ?? message.text.match(/\b\d{6}\b/)[0];
    return hit(`${decisionPath}/verify`, {
      method: "POST",
      status,
      data: {
        challengeId: challenge.challengeId,
        decision: challenge.decision,
        code,
        revisionId,
      },
    });
  };

  await edit(created.version, 30500, outsider.cookie, 404);
  await edit(created.version, 30500, "", 401);
  const old = (await requestCode("approved")).payload;
  const { payload: edited } = await edit(created.version, 30500);
  assert.equal(edited.budgetTotalCop, 30500);
  await edit(created.version, 50000, cookie, 409);
  await verify(old, undefined, 409);
  const { payload: approved } = await verify((await requestCode("approved")).payload);
  assert.equal(approved.budgetVerificationState, "approved_verified");
  await edit(approved.version, 50000, cookie, 409);
  const { payload: repairing } = await advance(approved.version, "in_repair");
  await propose(repairing.version, 30000, 400);
  const { payload: first } = await propose(repairing.version, 43000);
  await propose(repairing.version, 44500, 409);
  assert.equal(first.pendingRevision.deltaCop, 12500);
  assert.equal(first.budgetTotalCop, 30500);
  const { payload: publicOrder } = await hit(publicPath);
  assert.equal(publicOrder.pendingRevision.id, first.pendingRevision.id);
  assert.ok(!Object.hasOwn(publicOrder, "customerPhone"));
  await requestCode("approved", undefined, 409);
  for (const stage of ["ready", "delivered"]) {
    const { payload: conflict } = await advance(first.version, stage, 409);
    assert.equal(conflict.code, "BUDGET_REVISION_PENDING");
  }

  const previous = (await requestCode("approved", first.pendingRevision.id)).payload;
  const { payload: second } = await propose(first.version, 47000);
  await verify(previous, first.pendingRevision.id, 409);
  const rejected = (await requestCode("rejected", second.pendingRevision.id)).payload;
  const rejection = (await verify(rejected, second.pendingRevision.id)).payload;
  assert.equal(rejection.pendingRevision, undefined);
  assert.equal(rejection.budgetTotalCop, 30500);
  assert.equal(rejection.budgetVerificationState, "approved_verified");
  assert.ok(
    rejection.statusHistory.some(
      (event) => event.publicLabel === "Incremento de presupuesto rechazado por correo",
    ),
  );

  const { payload: third } = await propose(rejection.version, 50000);
  const { payload: withdrawn } = await hit(
    `${privatePath}/budget-revisions/${third.pendingRevision.id}`,
    {
      method: "DELETE",
      cookie,
    },
  );
  assert.equal(withdrawn.pendingRevision, undefined);
  await requestCode("approved", third.pendingRevision.id, 409);

  const { payload: fourth } = await propose(withdrawn.version, 57000);
  const confirmation = (await requestCode("approved", fourth.pendingRevision.id)).payload;
  const finished = (await verify(confirmation, fourth.pendingRevision.id)).payload;
  assert.equal(finished.budgetTotalCop, 57000);
  assert.equal(finished.budgetItems[0].unitPriceCop, 57000);
  assert.equal(finished.budgetVerificationState, "approved_verified");
  await verify(confirmation, fourth.pendingRevision.id, 409);
  const { payload: ready } = await advance(finished.version, "ready");
  assert.equal(ready.status, "ready");
  const { payload: delivered } = await advance(ready.version, "delivered");
  await hit(`${privatePath}/customer-email`, {
    method: "PATCH",
    cookie,
    status: 409,
    data: { expectedVersion: delivered.version, customerEmail: "late@example.test" },
  });
  assert.equal((await hit(privatePath, { cookie })).payload.customerEmail, order.customerEmail);
  assert.equal((await hit(publicPath)).payload.budgetTotalCop, 57000);
});

test("correo privado y editable con versión, código anterior inválido y proveedor cerrado", async () => {
  const { cookie } = await account();
  const { cookie: outsider } = await account();
  const { payload: created } = await hit("/api/orders", {
    method: "POST",
    status: 201,
    data: { ...order, customerEmail: undefined },
    cookie,
  });
  const orderPath = `/api/orders/${created.id}`;
  const publicPath = `/api/public/orders/${created.publicToken}`;
  const otp = (route, data, status) =>
    hit(`${publicPath}/budget-decision/${route}`, { method: "POST", data, status });
  const change = (session, expectedVersion, customerEmail, status) =>
    hit(`${orderPath}/customer-email`, {
      method: "PATCH",
      data: { expectedVersion, customerEmail },
      cookie: session,
      status,
    });

  assert.equal(created.customerEmail, null);
  const missing = await otp("request-code", { decision: "approved" }, 409);
  assert.equal(missing.payload.code, "CUSTOMER_EMAIL_MISSING");
  const firstAddress = "first@example.test";
  const nextAddress = "second@example.test";
  await change(outsider, created.version, firstAddress, 404);
  await change(undefined, created.version, firstAddress, 401);
  await change(cookie, created.version, "invalid", 400);
  const first = (await change(cookie, created.version, firstAddress, 200)).payload;
  await change(cookie, created.version, nextAddress, 409);
  assert.equal((await hit(orderPath, { cookie })).payload.customerEmail, firstAddress);
  const publicView = (await hit(publicPath)).payload;
  assert.equal(publicView.emailVerificationAvailable, true);
  assert.equal(publicView.customerEmail, undefined);
  assert.equal(JSON.stringify(publicView).includes(firstAddress), false);

  const sent = (await otp("request-code", { decision: "approved" }, 201)).payload;
  const message = (await events()).budgetMail.find(({ key }) => key === sent.challengeId);
  assert.deepEqual(message.to, [firstAddress]);
  const [code] = message.text.match(/\b\d{6}\b/);
  const changed = (await change(cookie, first.version, nextAddress, 200)).payload;
  assert.equal(changed.customerEmail, nextAddress);
  const invalidated = await otp(
    "verify",
    { decision: "approved", challengeId: sent.challengeId, code },
    409,
  );
  assert.equal(invalidated.payload.code, "OTP_INVALIDATED");
  const cleared = (await change(cookie, changed.version, null, 200)).payload;
  assert.equal(cleared.customerEmail, null);
  const after = (await hit(publicPath)).payload;
  assert.equal(after.emailVerificationAvailable, false);

  const { cookie: disabledCookie } = await hit(`${auth}/register`, {
    base: disabledOrigin,
    status: 201,
    method: "POST",
    data: { email: "disabled-otp@example.test", password, workshopName: "Taller sin correo" },
  });
  const { payload: disabled } = await hit("/api/orders", {
    base: disabledOrigin,
    method: "POST",
    status: 201,
    data: order,
    cookie: disabledCookie,
  });
  const noProvider = await hit(
    `/api/public/orders/${disabled.publicToken}/budget-decision/request-code`,
    {
      base: disabledOrigin,
      method: "POST",
      data: { decision: "approved" },
      status: 503,
    },
  );
  assert.equal(noProvider.payload.code, "EMAIL_PROVIDER_UNAVAILABLE");
});
