import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const port = process.env.RODA_DEMO_PORT ?? "5178";
const origin = `http://localhost:${port}`;
const condition = process.argv[2] ?? "enabled";
const request = (path, options) => fetch(origin + path, options);
const demo = (headers, body) => request("/api/auth/demo", { method: "POST", headers, body });
const providers = await request("/api/auth/providers").then((res) => res.json());

if (condition !== "enabled") {
  assert.equal(providers.demoLogin, condition === "unmarked");
  const response = await demo();
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("set-cookie"), null);
  process.stdout.write(`PASS ${condition}: demo POST 404 without a session\n`);
} else {
  const photoOrder = "OT-DE000003";
  const privatePath = `/api/orders/${photoOrder}`;
  assert.deepEqual(providers, {
    google: false,
    emailLink: true,
    passwordReset: true,
    demoLogin: true,
  });
  const alternate = await fetch(`http://127.0.0.1:${port}/api/auth/providers`).then((res) =>
    res.json(),
  );
  assert.equal(alternate.demoLogin, false);
  assert.equal(
    (await fetch(`http://127.0.0.1:${port}/api/auth/demo`, { method: "POST" })).status,
    404,
  );
  const crossOrigin = await demo({ Origin: "http://localhost:5177" });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.headers.get("set-cookie"), null);

  const other = await request("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workshopName: "Taller de control",
      email: "demo-isolation@example.test",
      password: "Contraseña sintética de control",
    }),
  });
  assert.equal(other.status, 201);
  const otherCookie = other.headers.get("set-cookie").split(";")[0];

  // Extra caller-supplied fields cannot select a different workshop.
  const session = await demo(
    { Origin: origin, "Content-Type": "application/json" },
    JSON.stringify({ email: "demo-isolation@example.test", workshopId: "foreign" }),
  );
  assert.equal(session.status, 200);
  assert.match(session.headers.get("set-cookie"), /^ordentaller_session=.+HttpOnly; SameSite=Lax/);
  assert.equal((await session.json()).workshop.id, "roda-demo-workshop");
  const headers = { Cookie: session.headers.get("set-cookie").split(";")[0] };
  const me = await request("/api/auth/me", { headers }).then((res) => res.json());
  assert.equal(me.workshop.id, "roda-demo-workshop");

  const list = await request("/api/orders", { headers }).then((res) => res.json());
  assert.deepEqual(
    list.items.map(({ id, status, budgetTotalCop }) => [id, status, budgetTotalCop]).sort(),
    [
      ["OT-DE000001", "received", 0],
      ["OT-DE000002", "diagnosing", 230000],
      ["OT-DE000003", "awaiting_approval", 105000],
    ],
  );

  const detail = await request(privatePath, { headers }).then((res) => res.json());
  const publicPath = `/api/public/orders/${detail.publicToken}`;
  const tracking = await request(publicPath).then((res) => res.json());
  assert.equal(tracking.budgetTotalCop, 105000);
  assert.equal(tracking.plateOrSerial, "SIM-12A");
  assert.equal(list.items.find((item) => item.id === "OT-DE000002").plateOrSerial, "SN-882104");
  assert.equal(tracking.status, "awaiting_approval");
  assert.equal(tracking.photos.length, 1);
  assert.ok(!JSON.stringify(tracking).includes("Camila R."));
  const photo = await request(tracking.photos[0].url);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/png");
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const source = await readFile(
    new URL("../../../scripts/demo-preview/brake-disc.png.base64", import.meta.url),
    "utf8",
  );
  assert.equal(
    digest(Buffer.from(await photo.arrayBuffer())),
    digest(Buffer.from(source, "base64")),
  );
  const foreign = { Cookie: otherCookie };
  assert.equal((await request(privatePath, { headers: foreign })).status, 404);
  assert.equal((await request(detail.photos[0].url, { headers: foreign })).status, 404);
  assert.equal((await request(privatePath)).status, 401);
  assert.equal(detail.customerEmail, "camila.demo@roda.example.test");
  assert.ok(!JSON.stringify(tracking).includes(detail.customerEmail));
  const postDecision = (route, data) =>
    request(`${publicPath}/budget-decision/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const sent = await postDecision("request-code", { decision: "approved" });
  assert.equal(sent.status, 201);
  const challenge = await sent.json();
  const inbox = `/api/demo-email/messages?token=${detail.publicToken}`;
  const disabledInbox = await fetch(`http://127.0.0.1:${port}${inbox}`);
  assert.equal(disabledInbox.status, 404);
  const message = (await request(inbox).then((res) => res.json())).messages.at(-1);
  assert.match(message.code, /^\d{6}$/);
  const approved = await postDecision("verify", {
    challengeId: challenge.challengeId,
    code: message.code,
    decision: "approved",
  });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).approval.verificationMethod, "email_otp");
  process.stdout.write(
    "PASS demo local: acceso, tres presupuestos, fotos privadas, autorización y OTP por correo\n",
  );
}
