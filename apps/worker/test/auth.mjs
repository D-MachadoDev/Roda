import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { historicEmail, historicOrder, historicSession, order, password } from "./fixtures.mjs";

const base = "http://127.0.0.1:18764";
const events = async () => (await fetch("http://127.0.0.1:18764/api/local-test/events")).json();
const cookie = (res, name) =>
  res.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${name}=`) && !value.startsWith(`${name}=;`))
    ?.split(";")[0];

async function hit(path, { method = "GET", session, body, expected, status = 200 } = {}) {
  const headers = {};
  if (session) headers.Cookie = session;
  if (expected) headers["X-Expected-Workshop-Id"] = expected;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  assert.equal(res.status, status, path.split("?")[0]);
  return res;
}
const json = async (...args) => (await hit(...args)).json();
const me = async (session) => (await json("/api/auth/me", { session })).workshop;
const sessionName = "ordentaller_session";
const oldCookie = `${sessionName}=${historicSession}`;
assert.equal((await me(oldCookie)).id, "legacy-password");
const login = await hit("/api/auth/login", {
  method: "POST",
  body: { email: "password@example.test", password },
});
assert.equal((await me(cookie(login, sessionName))).id, "legacy-password");

const providers = await json("/api/auth/providers");
assert.equal(providers.google, true);
assert.equal(providers.emailLink, true);
assert.equal(providers.demoLogin, false);
const historicalLink = `/api/auth/email/verify?token=${historicEmail}`;
const historical = await hit(historicalLink, { status: 302 });
assert.equal(historical.headers.get("Location"), "/ordenes");
const emailSession = cookie(historical, sessionName);
assert.equal((await me(emailSession)).id, "legacy-email");
assert.equal(
  (await hit(historicalLink, { status: 302 })).headers.get("Location"),
  "/acceso?error=email_link_invalid",
);
const emailStart = (email) => json("/api/auth/email/start", { method: "POST", body: { email } });
assert.deepEqual(await emailStart("email@example.test"), await emailStart("missing@example.test"));
const messages = (await events()).mail;
assert.equal(messages.length, 1);
const issued = new URL(messages[0].text.match(/https:\/\/[^\s]+/)[0]);
assert.equal(issued.origin, "https://roda.example.test");
const mailResult = await hit(issued.pathname + issued.search, { status: 302 });
assert.equal((await me(cookie(mailResult, sessionName))).id, "legacy-email");

async function start(intent) {
  const response = await hit(`/api/auth/google/start?intent=${intent}`, { status: 302 });
  assert.match(response.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; .*Secure/);
  const authorization = new URL(response.headers.get("Location"));
  assert.equal(
    authorization.searchParams.get("redirect_uri"),
    "https://roda.example.test/api/auth/google/callback",
  );
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  return {
    browser: cookie(response, "roda_oauth_state"),
    state: authorization.searchParams.get("state"),
    challenge: authorization.searchParams.get("code_challenge"),
  };
}
const finish = (flow, code, browser = flow.browser) =>
  hit(`/api/auth/google/callback?state=${flow.state}&${code}`, {
    session: browser,
    status: 302,
  });
const expired = { state: "x".repeat(43), browser: `roda_oauth_state=${"y".repeat(43)}` };
assert.match((await finish(expired, "code=known")).headers.get("Location"), /google_auth_failed$/);
const loginFlow = await start("login");
assert.match(
  (await finish(loginFlow, "code=known", "")).headers.get("Location"),
  /google_auth_failed$/,
);
assert.match(
  (await finish(loginFlow, "code=known", (await start("login")).browser)).headers.get("Location"),
  /google_auth_failed$/,
);
const known = await finish(loginFlow, "code=known");
assert.equal(known.headers.get("Location"), "/ordenes");
assert.equal((await me(cookie(known, sessionName))).id, "legacy-google");
const exchange = (await events()).exchanges[0];
assert.equal(exchange.code, "known");
assert.equal(
  createHash("sha256").update(exchange.verifier).digest("base64url"),
  loginFlow.challenge,
);
assert.match(
  (await finish(loginFlow, "code=known")).headers.get("Location"),
  /google_auth_failed$/,
);
assert.equal((await events()).exchanges.length, 1);
for (const [intent, query, error] of [
  ["register", "code=conflict", "google_account_exists"],
  ["login", "code=new", "google_not_registered"],
  ["register", "code=unverified", "google_auth_failed"],
  ["login", "error=access_denied", "google_cancelled"],
]) {
  assert.equal(
    (await finish(await start(intent), query)).headers.get("Location"),
    `/acceso?error=${error}`,
  );
}
const registered = await finish(await start("register"), "code=new");
const registeredId = (await me(cookie(registered, sessionName))).id;
const again = await finish(await start("register"), "code=new");
assert.equal((await me(cookie(again, sessionName))).id, registeredId);
const changed = await finish(await start("login"), "code=changed");
assert.equal((await me(cookie(changed, sessionName))).id, "legacy-google");
assert.equal((await me(oldCookie)).id, "legacy-password");

const key = randomUUID();
const attempt = `/api/orders/attempts/${key}`;
await hit(attempt, {
  method: "PUT",
  session: emailSession,
  expected: "legacy-password",
  body: order,
  status: 403,
});
await hit(attempt, { session: oldCookie, expected: "legacy-password", status: 404 }).then((res) =>
  res.body?.cancel(),
);
await hit(`/api/orders/${historicOrder}`, { session: emailSession, status: 404 }).then((res) =>
  res.body?.cancel(),
);
const options = { method: "PUT", session: oldCookie, expected: "legacy-password", body: order };
const attempts = await Promise.all(
  [201, 200].map(() =>
    fetch(base + attempt, {
      method: options.method,
      headers: {
        Cookie: options.session,
        "Content-Type": "application/json",
        "X-Expected-Workshop-Id": options.expected,
      },
      body: JSON.stringify(options.body),
    }),
  ),
);
assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201]);
const [second, first] = await Promise.all(attempts.map((res) => res.json()));
assert.equal(first.id, second.id);
const statusPath = `/api/orders/${first.id}/status`;
const patch = {
  status: "awaiting_approval",
  expectedVersion: first.version,
  clientRequestId: randomUUID(),
  note: "Private update",
};
const update = await json(statusPath, { method: "PATCH", session: oldCookie, body: patch });
const replay = await json(statusPath, { method: "PATCH", session: oldCookie, body: patch });
assert.equal(update.version, replay.version);
assert.equal(replay.statusHistory.length, first.statusHistory.length + 1);
