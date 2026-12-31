import assert from "node:assert/strict";
import test from "node:test";
import {
  historicEmail,
  historicOrder,
  historicSession,
  historicToken,
  order,
  password,
} from "./fixtures.mjs";

const origin = "http://127.0.0.1:18764";
const pub = `/api/public/orders/${historicToken}`;
const sessionName = "ordentaller_session";
const emailPath = `/api/auth/email/verify?token=${historicEmail}`;
const cookie = (response, name = sessionName) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${name}=`))
    ?.split(";")[0];
const location = (response) => response.headers.get("Location");

async function hit(path, { method = "GET", body, session, status } = {}) {
  const response = await fetch(origin + path, {
    method,
    redirect: "manual",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(session ? { Cookie: session } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (status !== undefined) assert.equal(response.status, status, path.split("?")[0]);
  return response;
}

const post = (path, body, status, session) => hit(path, { method: "POST", body, status, session });
const fixture = (action, status = 204) =>
  post(`/api/local-test/repair/${action}`, undefined, status);
const dbState = async () => (await fixture("db-state", 200)).json();
const events = async () => (await hit("/api/local-test/events", { status: 200 })).json();
const me = async (session) =>
  (await (await hit("/api/auth/me", { session, status: 200 })).json()).workshop;
const readPublic = async () => (await hit(pub, { status: 200 })).json();

async function googleFlow(intent) {
  const start = await hit(`/api/auth/google/start?intent=${intent}`, { status: 302 });
  const { searchParams } = new URL(location(start));
  return {
    callback: `/api/auth/google/callback?state=${searchParams.get("state")}`,
    session: cookie(start, "roda_oauth_state"),
  };
}

function googleFinish(flow, code, status = 302) {
  return hit(`${flow.callback}&code=${code}`, { session: flow.session, status });
}

test("Google sign-up and repeat login publish only the neutral workshop name", async () => {
  const [one, two] = await Promise.all([googleFlow("register"), googleFlow("register")]);
  const [registered, repeated] = await Promise.all([
    googleFinish(one, "new"),
    googleFinish(two, "new"),
  ]);
  const login = await googleFinish(await googleFlow("login"), "new");
  assert.equal(location(registered), "/ordenes");
  assert.equal(location(repeated), "/ordenes");
  assert.equal(location(login), "/ordenes");
  const workshop = await me(cookie(registered));
  assert.equal((await me(cookie(repeated))).id, workshop.id);
  assert.equal((await me(cookie(login))).id, workshop.id);
  const created = await (await post("/api/orders", order, 201, cookie(login))).json();
  const publicResponse = await hit(`/api/public/orders/${created.publicToken}`, { status: 200 });
  const payload = await publicResponse.text();
  assert.doesNotMatch(payload, /Synthetic Person Full Name|new@example\.test/);
  assert.equal(JSON.parse(payload).workshopName, "Mi taller");
  assert.equal(workshop.workshopName, "Mi taller");
  assert.equal(
    (await dbState()).workshops.filter((row) => row.email === "new@example.test").length,
    1,
  );
});

test("password sign-up rolls back on a real D1 session INSERT failure", async (t) => {
  const payload = {
    workshopName: "Synthetic Password Workshop",
    email: "rollback-password@example.test",
    password,
  };
  t.after(() => fixture("restore-session"));
  await fixture("fail-session");
  const before = await dbState();
  const failure = await post("/api/auth/register", payload, 500);
  assert.equal(cookie(failure), undefined);
  const after = await dbState();
  assert.equal(after.sessions, before.sessions);
  assert.ok(
    !after.workshops.some((row) => row.email === payload.email),
    "password workshop left behind",
  );

  await fixture("restore-session");
  const responses = await Promise.all([
    post("/api/auth/register", payload),
    post("/api/auth/register", payload),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const successful = responses.find((response) => response.status === 201);
  assert.equal((await me(cookie(successful))).email, payload.email);
});

test("Google sign-up rolls back on a session INSERT failure while its OAuth state stays consumed", async (t) => {
  const flow = await googleFlow("register");
  t.after(() => fixture("restore-session"));
  await fixture("fail-session");
  const before = await dbState();
  const failure = await googleFinish(flow, "rollback", 500);
  assert.equal(cookie(failure), undefined);
  const replay = await googleFinish(flow, "rollback");
  assert.equal(location(replay), "/acceso?error=google_auth_failed");
  const after = await dbState();
  assert.equal(after.sessions, before.sessions);
  assert.ok(
    !after.workshops.some((row) => row.email === "rollback-google@example.test"),
    "Google workshop left behind",
  );

  await fixture("restore-session");
  const registered = await googleFinish(await googleFlow("register"), "rollback");
  assert.equal(location(registered), "/ordenes");
  assert.equal((await me(cookie(registered))).email, "rollback-google@example.test");
});

test("an existing email link survives a failed session INSERT and issues one session on concurrent retry", async (t) => {
  t.after(() => fixture("restore-session"));
  await fixture("fail-session");
  const before = await dbState();
  assert.equal(before.email.consumed_at, null);
  const failure = await hit(emailPath, { status: 500 });
  assert.equal(cookie(failure), undefined);
  const after = await dbState();
  assert.equal(after.sessions, before.sessions);
  assert.equal(after.email.consumed_at, null, "email link consumed despite missing session");

  await fixture("restore-session");
  const responses = await Promise.all([
    hit(emailPath, { status: 302 }),
    hit(emailPath, { status: 302 }),
  ]);
  assert.deepEqual(responses.map(location).sort(), [
    "/acceso?error=email_link_invalid",
    "/ordenes",
  ]);
  assert.equal(
    (await me(cookie(responses.find((response) => location(response) === "/ordenes")))).id,
    "legacy-email",
  );
  assert.equal((await dbState()).sessions, before.sessions + 1);
});

async function getChallenge(decision) {
  const issued = await post(`${pub}/budget-decision/request-code`, { decision }, 201);
  const { challengeId } = await issued.json();
  const message = (await events()).budgetMail.at(-1);
  assert.equal(message.key, challengeId);
  const [code] = message.text.match(/\b\d{6}\b/);
  return { challengeId, decision, code };
}

test("a queued code and a new request cannot replace a verified decision for the same budget", async () => {
  await fixture("legacy-decision");
  const beforeContact = await readPublic();
  const contact = await hit(`/api/orders/${historicOrder}/customer-email`, {
    method: "PATCH",
    session: `${sessionName}=${historicSession}`,
    body: { expectedVersion: beforeContact.version, customerEmail: order.customerEmail },
    status: 200,
  });
  await contact.body?.cancel();
  const initial = await readPublic();
  assert.equal(initial.budgetVerificationState, "unverified_legacy");
  const pending = await getChallenge("rejected");
  await fixture("decide-pending");
  await fixture("elapse-cooldown");
  const replies = await Promise.all([
    post(`${pub}/budget-decision/verify`, pending),
    post(`${pub}/budget-decision/request-code`, { decision: "rejected" }),
  ]);
  assert.deepEqual(
    replies.map((response) => response.status),
    [409, 409],
  );
  for (const reply of replies) assert.equal((await reply.json()).code, "BUDGET_ALREADY_DECIDED");
  assert.equal((await events()).budgetMail.length, 1);
  assert.deepEqual((await dbState()).rejectedChallenges, [{ consumed_op_id: null, attempts: 0 }]);
  const decided = await readPublic();
  assert.equal(decided.approval.decision, "approved");
  assert.equal(decided.version, initial.version);
  assert.deepEqual(decided.statusHistory, initial.statusHistory);

  await fixture("zero-budget");
  const fresh = await getChallenge("rejected");
  const outcomes = await Promise.all([
    post(`${pub}/budget-decision/verify`, fresh),
    post(`${pub}/budget-decision/verify`, fresh),
  ]);
  assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 409]);
  await fixture("elapse-cooldown");
  const another = await post(`${pub}/budget-decision/request-code`, { decision: "approved" }, 409);
  assert.equal((await another.json()).code, "BUDGET_ALREADY_DECIDED");
  const final = await readPublic();
  assert.equal(final.budgetTotalCop, 0);
  assert.equal(final.budgetVerificationState, "rejected_verified");
  assert.equal(final.version, initial.version + 1);
  assert.equal(final.statusHistory.length, initial.statusHistory.length + 1);
  assert.equal((await events()).budgetMail.length, 2);
});
