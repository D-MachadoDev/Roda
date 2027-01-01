import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dirname } from "node:path";

const port = process.env.RODA_DEMO_PORT ?? "5178";
const origin = `http://localhost:${port}`;
const post = (path, data) =>
  fetch(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

const email = `recovery-${randomUUID()}@roda.example.test`;
const missing = `missing-${randomUUID()}@roda.example.test`;
const accounts = [email, email.replace(/\.test$/, ".invalid")];
let publicMessage;

for (const [index, address] of accounts.entries()) {
  const registered = await post("/api/auth/register", {
    workshopName: `Taller de correo ${index}`,
    email: address,
    password: "Contraseña sintética para pruebas",
  });
  assert.equal(registered.status, 201);
}
for (const address of [...accounts, missing]) {
  const response = await post("/api/auth/password/forgot", { email: address });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  const json = await response.json();
  assert.deepEqual(Object.keys(json), ["message"]);
  publicMessage ??= json.message;
  assert.equal(json.message, publicMessage);
}

const explorer = await fetch(`${origin}/cdn-cgi/local/explorer/api/d1/database`);
assert.ok(
  explorer.status !== 200 || !explorer.headers.get("content-type")?.includes("application/json"),
  "The preview must disable the HTTP database explorer",
);
assert.equal((await fetch(`${origin}/api/demo-email/messages`)).status, 404);
const budget = await fetch(
  `${origin}/api/demo-email/messages?token=DemoMotocicleta00000000000000003`,
);
assert.equal(budget.status, 200);
const inbox = await budget.json();
assert.ok(
  inbox.messages.every((item) => Object.keys(item).sort().join() === "code,createdAt,orderId"),
  "The public demo endpoint can only return budget codes",
);

const output = execFileSync(process.execPath, ["scripts/demo-preview/read-mailbox.mjs"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
}).trim();
assert.ok(output.endsWith("/bandeja.html"), "The reader prints a path");
assert.equal(statSync(dirname(output)).mode & 0o777, 0o700);
assert.equal(statSync(output).mode & 0o777, 0o600);
const html = readFileSync(output, "utf8");
assert.ok(html.includes(email), "The synthetic recipient has a private message");
assert.ok(!html.includes(accounts[1]), "A non-.test recipient is never captured");
assert.ok(!html.includes(missing), "An unknown account has no message");
assert.ok(html.includes("Restablecer contraseña"), "The reader labels recovery messages");
process.stdout.write(
  "PASS correo privado: respuestas genéricas, explorador HTTP desactivado y archivo 0600 solo para .test.\n",
);
