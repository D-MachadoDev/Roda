import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const origin = `http://localhost:${process.env.RODA_DEMO_PORT ?? "5178"}`;
const email = `recovery-browser-${randomUUID()}@roda.example.test`;
const oldPassword = "Clave sintética anterior";
const newPassword = "Clave sintética renovada";
const browser = await chromium.launch();
let step = "";

async function openMessage(address, action, page) {
  const inbox = execFileSync(process.execPath, ["scripts/demo-preview/read-mailbox.mjs"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  await page.goto(pathToFileURL(inbox).href);
  await page
    .getByRole("listitem")
    .filter({ hasText: address })
    .getByRole("link", { name: action })
    .first()
    .click();
}

async function submitAndCheck(page, endpoint, action, status) {
  const [response] = await Promise.all([
    page.waitForResponse((item) => new URL(item.url()).pathname === endpoint),
    action(),
  ]);
  assert.equal(response.status(), status);
  return response;
}

async function setPassword(page) {
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirma la nueva contraseña", { exact: true }).fill(newPassword);
}

async function recoverPassword() {
  const session = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
  const client = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
  try {
    const registered = await session.request.post("/api/auth/register", {
      data: { workshopName: "Taller recuperado", email, password: oldPassword },
    });
    assert.equal(registered.status(), 201);
    assert.equal((await session.request.get("/api/auth/me")).status(), 200);
    const page = await client.newPage();
    step = "abrir formulario";
    await page.goto("/acceso");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await page.getByLabel("Correo del taller").fill(email);
    await submitAndCheck(
      page,
      "/api/auth/password/forgot",
      () => page.getByRole("button", { name: "Enviar enlace", exact: true }).click(),
      200,
    );
    await page.getByRole("status").filter({ hasText: "Si el correo corresponde" }).waitFor();
    step = "abrir correo de recuperación";
    await openMessage(email, "Restablecer contraseña", page);
    await setPassword(page);
    assert.ok(!new URL(page.url()).search, "The reset form clears the query");
    await submitAndCheck(
      page,
      "/api/auth/password/reset",
      () => page.getByRole("button", { name: "Guardar contraseña", exact: true }).click(),
      200,
    );
    await page.getByRole("status").filter({ hasText: "Tu contraseña quedó actualizada" }).waitFor();
    assert.equal((await session.request.get("/api/auth/me")).status(), 401);

    step = "abrir correo de recuperación";
    await openMessage(email, "Restablecer contraseña", page);
    await setPassword(page);
    await submitAndCheck(
      page,
      "/api/auth/password/reset",
      () => page.getByRole("button", { name: "Guardar contraseña", exact: true }).click(),
      400,
    );
    await page.getByRole("alert").filter({ hasText: "ya se usó" }).waitFor();
    assert.equal(
      (
        await client.request.post("/api/auth/login", {
          data: { email, password: oldPassword },
        })
      ).status(),
      401,
    );

    step = "entrar con clave nueva";
    await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill(newPassword);
    await submitAndCheck(
      page,
      "/api/auth/login",
      () => page.getByRole("button", { name: "Entrar al panel" }).click(),
      200,
    );
    await page.getByRole("heading", { name: "Órdenes del taller" }).waitFor();
    const me = await client.request.get("/api/auth/me");
    assert.equal(me.status(), 200);
    assert.equal((await me.json()).workshop.workshopName, "Taller recuperado");
  } finally {
    await Promise.all([session.close(), client.close()]);
  }
}

async function signInFromEmail() {
  const client = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
  const repeat = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
  try {
    const address = "enlace@roda.example.test";
    const page = await client.newPage();
    step = "abrir formulario";
    await page.goto("/acceso");
    await page.getByRole("button", { name: "Recibir enlace sin contraseña" }).click();
    await page.getByLabel("Correo electrónico").fill(address);
    const response = await submitAndCheck(
      page,
      "/api/auth/email/start",
      () => page.getByRole("button", { name: "Enviar enlace a mi correo" }).click(),
      200,
    );
    const acknowledgement = await response.json();
    assert.ok(acknowledgement.ok && Object.keys(acknowledgement).sort().join() === "message,ok");
    assert.equal((await client.request.get("/api/auth/me")).status(), 401);
    step = "abrir correo de acceso";
    await openMessage(address, "Entrar al taller", page);
    await page.waitForURL("**/ordenes");
    const me = await client.request.get("/api/auth/me");
    assert.equal(me.status(), 200);
    assert.equal((await me.json()).workshop.id, "roda-demo-email-workshop");

    step = "reutilizar enlace de acceso";
    const other = await repeat.newPage();
    await openMessage(address, "Entrar al taller", other);
    await other.getByRole("alert").filter({ hasText: "no es válido" }).waitFor();
    assert.equal((await repeat.request.get("/api/auth/me")).status(), 401);
  } finally {
    await Promise.all([client.close(), repeat.close()]);
  }
}

try {
  for (const [label, run] of [
    [
      "recuperación: clave nueva válida, clave previa y sesión anterior revocadas, enlace de un solo uso",
      recoverPassword,
    ],
    ["acceso por enlace: taller correcto y segundo intento rechazado sin sesión", signInFromEmail],
  ]) {
    try {
      await run();
      process.stdout.write(`PASS ${label}\n`);
    } catch {
      // Playwright errors can include a private navigation URL.
      process.stderr.write(`FAIL ${label} · ${step}\n`);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
