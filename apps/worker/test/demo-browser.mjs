import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";

const mode = process.argv[2] ?? "demo";
const origin =
  mode === "oauth"
    ? `http://127.0.0.1:${Number(process.env.RODA_PORT ?? 18764)}`
    : `http://localhost:${Number(process.env.RODA_DEMO_PORT ?? 5178)}`;
const browser = await chromium.launch({ args: ["--no-sandbox"] });

async function context(width) {
  const result = await browser.newContext({
    viewport: { width, height: 880 },
    permissions: ["clipboard-read", "clipboard-write"],
    serviceWorkers: "block",
    colorScheme: width === 375 ? "dark" : "light",
  });
  const external = [];
  result.on("page", (page) => page.on("pageerror", (error) => external.push(error.message)));
  await result.route("**/*", (route) => {
    const request = new URL(route.request().url());
    if (request.origin === origin) return route.continue();
    external.push(request.origin);
    return route.abort();
  });
  return { result, external };
}

const demoButton = (page) => page.getByRole("button", { name: "Entrar con cuenta demo" });
const googleButton = (page) => page.getByRole("button", { name: "Continuar con Google" });
const testNote = "Se verificó la presión y quedó en diagnóstico.";

async function demoJourney() {
  for (const width of [375, 1440]) {
    const { result, external } = await context(width);
    const page = await result.newPage();
    await page.goto(`${origin}/acceso`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Roda");
    await expect(googleButton(page)).toBeDisabled();
    await expect(
      page.getByText("Google no está disponible. Usa tu correo y contraseña."),
    ).toBeVisible();
    await expect(demoButton(page)).toBeEnabled();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.getByRole("button", { name: "Entrar al panel" }).focus();
    await page.keyboard.press("Tab");
    await expect(demoButton(page)).toBeFocused();
    if (process.env.RODA_DEMO_PROOF_DIR) {
      await page.screenshot({
        path: `${process.env.RODA_DEMO_PROOF_DIR}/acceso-${width}.png`,
        fullPage: true,
      });
    }
    const response = page.waitForResponse((res) => res.url().endsWith("/api/auth/demo"));
    await page.keyboard.press("Enter");
    assert.equal((await response).status(), 200);
    await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
    for (const name of ["Moto AKT NKD 125", "Portátil Lenovo IdeaPad", "Bicicleta GW Lynx"]) {
      await expect(page.getByRole("heading", { name })).toBeVisible();
    }
    await page.getByRole("searchbox", { name: "Buscar orden" }).fill("NKD");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Bicicleta GW Lynx" })).toHaveCount(0);
    await page.getByRole("button", { name: /Ver detalle.*Moto AKT NKD 125/ }).click();
    await expect(page.getByRole("heading", { name: "Moto AKT NKD 125" })).toBeVisible();
    const share = page.getByRole("region", { name: "Compartir seguimiento" });
    const liveLink = share.getByRole("link", { name: /Abrir vista pública/ });
    const destination = await liveLink.getAttribute("href");
    assert.match(destination, /\/seguimiento\/[^/]+$/);
    await share.getByRole("button", { name: "Copiar enlace" }).click();
    await expect(share.getByText("Enlace copiado.")).toBeVisible();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), destination);
    const [popup] = await Promise.all([result.waitForEvent("page"), liveLink.click()]);
    await expect(popup).toHaveURL(destination);
    await expect(popup.getByRole("heading", { name: "Moto AKT NKD 125" })).toBeVisible();
    await expect(popup.getByText(/105[. ]?000 COP/, { exact: false }).first()).toBeVisible();
    const photo = popup.getByRole("img", { name: "Disco delantero (imagen de demostración)" });
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(440);
    await expect(popup.getByText("Camila R.")).toHaveCount(0);
    await popup.close();
    if (width === 1440) {
      await page.goto(`${origin}/ordenes`);
      await page.getByRole("button", { name: /Ver detalle.*Bicicleta GW Lynx/ }).click();
      await expect(page.getByLabel("Total del presupuesto")).toContainText("$ 0 COP");
      await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
      await page.getByLabel("Nota para el historial (opcional)").fill(testNote);
      await page.getByRole("button", { name: "Guardar cambio" }).click();
      await expect(page.getByText(testNote, { exact: false })).toBeVisible();
      const detail = page.url();
      await page.reload();
      await expect(page.getByText(testNote, { exact: false })).toBeVisible();
      const other = await browser.newContext({ serviceWorkers: "block" });
      const foreign = await other.newPage();
      await other.request.post(`${origin}/api/auth/register`, {
        data: {
          workshopName: "Taller aislado",
          email: `foreign-${randomUUID()}@example.test`,
          password: "Contraseña sintética de control",
        },
      });
      await foreign.goto(detail);
      await expect(foreign.getByRole("heading", { name: "Orden no disponible" })).toBeVisible();
      await other.close();
    }
    assert.deepEqual(external, []);
    await result.close();
    process.stdout.write(
      `PASS Chromium ${width}: teclado, demo, lista, búsqueda, detalle, portapapeles, seguimiento y foto\n`,
    );
  }
}

async function openPanel(page) {
  const profile = page.getByRole("heading", { name: "Completa tu taller" });
  const orders = page.getByRole("heading", { name: "Órdenes del taller" });
  await expect(profile.or(orders)).toBeVisible();
  if (await profile.isVisible()) {
    await page.getByRole("button", { name: "Guardar y entrar al panel" }).click();
  }
  await expect(orders).toBeVisible();
}

async function oauthJourney() {
  const { result, external } = await context(1440);
  const page = await result.newPage();
  const callbacks = [];
  await result.route("**/api/auth/google/start?intent=*", async (route) => {
    // The real Worker creates state and the Google redirect. Replace only Google's browser hop.
    const start = await route.fetch({ maxRedirects: 0 });
    assert.equal(start.status(), 302);
    const authorization = new URL(start.headers().location);
    assert.equal(authorization.origin, "https://accounts.google.com");
    assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
    assert.equal(
      authorization.searchParams.get("redirect_uri"),
      "https://roda.example.test/api/auth/google/callback",
    );
    const callback = new URL("/api/auth/google/callback", origin);
    callback.searchParams.set("state", authorization.searchParams.get("state"));
    const choice = callbacks.shift();
    if (choice === "cancel") callback.searchParams.set("error", "access_denied");
    else callback.searchParams.set("code", "new");
    await route.fulfill({
      response: start,
      headers: { ...start.headers(), location: callback.href },
    });
  });

  await page.goto(`${origin}/acceso`);
  await expect(googleButton(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Recibir enlace sin contraseña" })).toBeVisible();
  const identities = [];
  for (const [intent, resultType] of [
    ["register", "cancel"],
    ["register", "continue"],
    ["login", "continue"],
  ]) {
    await page
      .getByRole("button", { name: intent === "register" ? "Crear cuenta" : "Entrar", exact: true })
      .click();
    const start = page.waitForRequest(`**/api/auth/google/start?intent=${intent}`);
    callbacks.push(resultType);
    await googleButton(page).click();
    assert.equal((await start).isNavigationRequest(), true);
    if (resultType === "cancel") {
      await expect(page.getByRole("alert")).toContainText("Cancelaste");
      await expect(page.getByRole("alert")).toBeFocused();
      await expect(page.getByRole("button", { name: "Crear cuenta", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      continue;
    }
    await openPanel(page);
    await expect(page).toHaveURL(`${origin}/ordenes`);
    const who = await result.request.get(`${origin}/api/auth/me`).then((res) => res.json());
    identities.push(who.workshop.id);
    await expect(page.getByText("Mi taller", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(googleButton(page)).toBeVisible();
  }
  assert.equal(identities[0], identities[1]);

  await page.getByRole("button", { name: "Recibir enlace sin contraseña" }).click();
  await expect(page.getByLabel("Contraseña")).toHaveCount(0);
  await page.getByLabel("Correo electrónico").fill("email@example.test");
  await page.getByRole("button", { name: "Enviar enlace a mi correo" }).click();
  await expect(page.getByText(/Si el correo es válido/)).toBeVisible();
  const { mail, exchanges } = await result.request
    .get(`${origin}/api/local-test/events`)
    .then((res) => res.json());
  assert.equal(exchanges.length, 2);
  assert.equal(mail.length, 1);
  const emailLink = new URL(mail[0].text.match(/https:\/\/[^\s]+/)[0]);
  assert.equal(emailLink.origin, "https://roda.example.test");
  await page.goto(`${origin}${emailLink.pathname}${emailLink.search}`);
  await openPanel(page);
  await expect(page.getByText("Legacy email", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByLabel("Correo electrónico").fill("password@example.test");
  await page.getByLabel("Contraseña").fill("incorrecta");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await expect(page.getByRole("alert")).toBeFocused();
  await page.getByLabel("Contraseña").fill("Synthetic password for local integration");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await openPanel(page);
  await expect(page.getByText("Legacy password", { exact: true })).toBeVisible();
  assert.deepEqual(external, []);
  await result.close();
  process.stdout.write(
    `PASS Chromium Google register/cancel/login same workshop, email link and password\n`,
  );
}

try {
  if (mode === "demo") await demoJourney();
  else if (mode === "oauth") await oauthJourney();
  else throw new Error("Expected demo or oauth");
} finally {
  await browser.close();
}
