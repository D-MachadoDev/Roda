import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { generateReport, navigation, snapshot, startTimespan } from "lighthouse";
import { auditOptions, devices } from "./lighthouse.config.mjs";

const { launch } = createRequire(import.meta.resolve("lighthouse"))("puppeteer-core");
const trackingToken = "DemoMotocicleta00000000000000003";
const missingToken = "z".repeat(32);
const resetPlaceholder = "A".repeat(43);
const tracking = `/seguimiento/${trackingToken}`;
const motorcycle = "Moto AKT NKD 125";
const evidenceRoot = resolve(process.env.RODA_LIGHTHOUSE_DIR || "test-results");
await mkdir(evidenceRoot, { recursive: true, mode: 0o700 });
const output = await mkdtemp(resolve(evidenceRoot, "lighthouse-"));
const rows = [];
const capturedCodes = new Set();

function safeText(text) {
  let safe = String(text);
  for (const code of capturedCodes) safe = safe.replaceAll(code, "[code]");
  return safe
    .replaceAll(trackingToken, "[tracking]")
    .replaceAll(missingToken, "[missing-tracking]")
    .replaceAll(resetPlaceholder, "[reset]")
    .replace(/([?&](?:token|code)=)[\w%-]+/gi, "$1[redacted]")
    .replace(/(\/(?:seguimiento|api\/public\/orders)\/)[\w-]{28,}/gi, "$1[tracking]");
}

function sanitise(value) {
  if (typeof value === "string") return safeText(value);
  if (Array.isArray(value)) return value.map(sanitise);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [safeText(key), sanitise(field)]),
    );
  }
  return value;
}

async function getLoopbackPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject).listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function waitForLocalWorker(server, origin) {
  for (let attempt = 0; attempt < 480; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Local Worker exited. See worker.log.");
    const ready = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (ready?.ok) return;
    await delay(250);
  }
  throw new Error("Local Worker did not start. See worker.log.");
}

async function auditDevice(origin, device) {
  const browser = await launch({
    executablePath: chromium.executablePath(),
    defaultViewport: { width: device.width, height: device.height },
    args: [
      `--window-size=${device.width},${device.height}`,
      "--disable-background-networking",
      "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost",
    ],
  });
  const dir = resolve(output, device.name);
  await mkdir(dir, { mode: 0o700 });
  try {
    const target = (await browser.pages())[0];
    const playwright = await chromium.connectOverCDP(browser.wsEndpoint());
    const context = playwright.contexts()[0];
    const page = context.pages()[0];
    const viewport = { width: device.width, height: device.height };
    const setViewport = () =>
      target.setViewport({
        ...viewport,
        deviceScaleFactor: device.deviceScaleFactor,
        isMobile: device.mobile,
        hasTouch: device.mobile,
      });
    await setViewport();
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.fallback() : route.abort(),
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = (name) => page.getByRole("heading", { name });
    const categoryScore = (category) =>
      typeof category?.score === "number" ? Math.round(category.score * 100) : null;
    async function record(id, mode, marker, result) {
      await setViewport();
      await expect(marker).toBeVisible({ timeout: 10_000 });
      const { lhr } = result;
      if (
        lhr.runtimeError ||
        mode !== lhr.gatherMode ||
        (mode === "snapshot" && lhr.categories.performance)
      ) {
        throw new Error(`${device.name}/${id}: ${lhr.runtimeError?.code || "invalid gather mode"}`);
      }
      const data = sanitise(lhr);
      await writeFile(resolve(dir, `${id}.json`), JSON.stringify(data, null, 2), { mode: 0o600 });
      await writeFile(resolve(dir, `${id}.html`), generateReport(data), { mode: 0o600 });
      const actualViewport = await page.evaluate(() => [innerWidth, innerHeight]);
      if (actualViewport[0] !== device.width || actualViewport[1] !== device.height) {
        throw new Error(`Unexpected viewport for ${id}: ${actualViewport.join(" × ")}`);
      }
      {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: resolve(dir, `${id}.png`),
          fullPage: true,
          scale: "css",
          animations: "disabled",
        });
      }
      const { audits, categories } = data;
      rows.push({
        device: device.name,
        id,
        mode,
        url: safeText(new URL(page.url()).pathname),
        marker: safeText((await marker.textContent())?.trim() ?? ""),
        viewport: actualViewport,
        documentOverflow: await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        performance: categoryScore(categories.performance),
        warnings: data.runWarnings ?? [],
        throttlingMethod: data.configSettings.throttlingMethod,
        throttling: data.configSettings.throttling,
        browser: data.userAgent,
        lighthouseVersion: data.lighthouseVersion,
        accessibility: categoryScore(categories.accessibility),
        bestPractices: categoryScore(categories["best-practices"]),
        seo: categoryScore(categories.seo),
        cls: audits["cumulative-layout-shift"]?.numericValue ?? null,
        lcpMs: audits["largest-contentful-paint"]?.numericValue ?? null,
        tbtMs: audits["total-blocking-time"]?.numericValue ?? null,
        issues: Object.entries(audits)
          .filter(
            ([, audit]) =>
              audit.score !== null &&
              audit.score < 1 &&
              ["binary", "metricSavings"].includes(audit.scoreDisplayMode),
          )
          .map(([key]) => key),
      });
      console.log(`${device.name} ${mode} ${id}`);
    }
    async function visit(id, path, marker, seo = false) {
      const result = await navigation(
        target,
        new URL(path, origin).href,
        auditOptions(device, { seo }),
      );
      await record(id, "navigation", marker, result);
    }
    async function capture(id, marker) {
      await expect(marker).toBeVisible({ timeout: 10_000 });
      await record(
        id,
        "snapshot",
        marker,
        await snapshot(target, auditOptions(device, { mode: "snapshot" })),
      );
    }
    async function interaction(id, action, marker) {
      const { endTimespan } = await startTimespan(
        target,
        auditOptions(device, { mode: "timespan" }),
      );
      await action();
      await expect(marker).toBeVisible({ timeout: 10_000 });
      await record(id, "timespan", marker, await endTimespan());
    }
    async function failure(prefix, path, apiPath, loading, recovered) {
      const error = page.getByRole("alert").filter({ hasText: /No pudimos (cargar|verificar)/ });
      await page.route(
        apiPath,
        async (route) => {
          await gate;
          await route.fulfill({ status: 500, json: { error: "Audit fixture failure" } });
        },
        { times: 1 },
      );
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      try {
        await page.goto(new URL(path, origin).href, { waitUntil: "domcontentloaded" });
        await capture(`${prefix}-loading`, page.getByText(loading, { exact: true }));
      } finally {
        release();
      }
      await capture(`${prefix}-error`, error);
      await interaction(`${prefix}-retry`, () => button("Reintentar").click(), recovered);
    }

    await visit("access", "/acceso", button("Entrar al panel"), true);
    await failure(
      "access",
      "/acceso",
      "**/api/auth/me",
      "Verificando sesión…",
      button("Entrar al panel"),
    );
    await button("Recibir enlace sin contraseña").click();
    await capture("access-email", button("Enviar enlace a mi correo"));
    await page.getByLabel("Correo electrónico").fill("auditoria-acceso@demo.test");
    await button("Enviar enlace a mi correo").click();
    await capture("access-email-requested", page.getByText(/Si el correo/).first());
    await page.goto(`${origin}/acceso`);
    await button("Crear cuenta").click();
    await capture("register", button("Crear cuenta del taller"));

    await visit("recover", "/recuperar-contrasena", heading("Recuperar contraseña"));
    await visit("reset-invalid", "/restablecer-contrasena", page.getByRole("alert"));
    await visit(
      "reset-form",
      `/restablecer-contrasena?token=${resetPlaceholder}`,
      button("Guardar contraseña"),
    );

    await visit("tracking", tracking, heading(motorcycle), true);
    await expect(heading(/Fotos de ingreso/)).toBeVisible();
    await failure(
      "tracking",
      tracking,
      "**/api/public/orders/*",
      "Cargando orden…",
      heading(motorcycle),
    );
    await visit(
      "tracking-no-photos",
      "/seguimiento/DemoBicicleta0000000000000000001",
      heading("Bicicleta GW Lynx"),
    );
    await expect(heading(/Fotos de ingreso/)).toHaveCount(0);
    await visit("tracking-missing", `/seguimiento/${missingToken}`, heading("Orden no encontrada"));

    await page.goto(`${origin}/acceso`);
    await button("Entrar con cuenta demo").click();
    await expect(heading(motorcycle)).toBeVisible();
    await visit("orders-cards", "/", heading(motorcycle));
    await failure("orders", "/", "**/api/orders?*", "Cargando órdenes…", heading(motorcycle));
    const filterPanel = page.getByRole("button", { name: /^Filtros y vista/ });
    if (device.mobile) await filterPanel.click();
    await capture("orders-filters", page.getByLabel("Etapa", { exact: true }));
    await interaction(
      "orders-filter",
      () => page.getByLabel("Etapa", { exact: true }).selectOption("in_repair"),
      heading("No hay órdenes con estos filtros"),
    );
    await capture("orders-no-matches", heading("No hay órdenes con estos filtros"));
    await button("Limpiar filtros").click();
    await expect(heading(motorcycle)).toBeVisible();
    if (device.mobile && (await filterPanel.getAttribute("aria-expanded")) === "false") {
      await filterPanel.click();
    }
    await button("Tabla").click();
    await capture("orders-table", page.getByRole("cell", { name: motorcycle, exact: true }));

    const orderPath = "/ordenes/OT-DE000003";
    const photos = heading("Fotos iniciales");
    const openOrder = page
      .getByRole("row")
      .filter({ hasText: motorcycle })
      .getByRole("button", { name: /Ver detalle/ });
    await interaction("open-order", () => openOrder.click(), photos);
    await visit("detail", orderPath, photos);
    await failure("detail", orderPath, "**/api/orders/OT-DE000003", "Cargando orden…", photos);
    await page.locator(".ot-stage-disclosure summary").click();
    await capture("detail-stage", page.getByLabel("Progreso de etapas de la orden"));
    await button("Editar presupuesto").click();
    await capture("detail-budget", button("Guardar presupuesto"));
    await visit("detail-missing", "/ordenes/OT-00000000", heading("Orden no disponible"));

    await context.clearCookies();
    const registration = await context.request.post(`${origin}/api/auth/register`, {
      data: {
        workshopName: "Taller de auditoría",
        email: `audit-${randomUUID()}@demo.test`,
        password: `synthetic-${randomUUID()}`,
      },
    });
    if (!registration.ok())
      throw new Error(`Audit account creation failed (${registration.status()})`);
    await page.goto(origin);
    // Password registration completes onboarding. Expose the pending flag on a real local session.
    const sessionPath = "**/api/auth/me";
    const pendingProfile = async (route) => {
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      const session = await response.json();
      session.workshop.onboardingCompletedAt = null;
      await route.fulfill({ response, json: session });
    };
    await page.route(sessionPath, pendingProfile);
    try {
      await visit("profile-pending", "/", heading("Completa tu taller"));
      await expect(button("Guardar y entrar al panel")).toBeVisible();
    } finally {
      await page.unroute(sessionPath, pendingProfile);
    }
    await button("Guardar y entrar al panel").click();
    await capture("orders-empty", heading("Todavía no hay órdenes en el taller."));
    await interaction(
      "open-intake",
      () => button("Crear orden").click(),
      heading("Nueva orden de reparación"),
    );
    await capture("intake", heading("Nueva orden de reparación"));
    await page.getByLabel("Nombre del cliente").fill("Sofía Ejemplo");
    await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3001112233");
    await page.getByLabel("Equipo o vehículo").fill("Bicicleta de auditoría");
    await page.getByLabel("Problema reportado").fill("Los frenos requieren ajuste.");
    await page.getByLabel("Descripción").fill("Ajuste de frenos");
    await page.getByLabel("Cantidad").fill("1");
    await page.getByLabel("Precio unitario (COP)").fill("45000");
    await button("Crear orden").click();
    await capture("intake-created", heading("Orden registrada"));
    await button("Volver al taller").click();
    await expect(heading("Órdenes del taller")).toBeVisible();
    await expect(page.getByText("Bicicleta de auditoría", { exact: true }).first()).toBeVisible();

    await page.goto(new URL(tracking, origin).href);
    await button("Aprobar con código al correo").click();
    const codeField = page.getByLabel("Código de 6 dígitos");
    await capture("tracking-code", codeField);
    await expect(codeField).toBeFocused();
    const mailbox = await context.request.get(`${origin}/api/demo-email/messages`, {
      params: { token: trackingToken },
    });
    if (!mailbox.ok()) throw new Error(`Local budget mailbox failed (${mailbox.status()})`);
    const { messages } = await mailbox.json();
    const code = messages.at(-1)?.code;
    if (!/^[0-9]{6}$/.test(code ?? "")) throw new Error("Missing synthetic budget code");
    capturedCodes.add(code);
    await codeField.fill(code);
    await button("Confirmar aprobación").click();
    await capture(
      "tracking-approved",
      page.getByText("Presupuesto aprobado por correo", { exact: true }),
    );
    await expect(codeField).toHaveCount(0);

    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    try {
      await page.reload();
      await capture("offline", heading("Sin conexión"));
      await expect(page.getByRole("link", { name: "Reintentar", exact: true })).toBeVisible();
      await expect(heading(motorcycle)).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
    await page.getByRole("link", { name: "Reintentar", exact: true }).click();
    await expect(heading(motorcycle)).toBeVisible();
  } finally {
    await browser.close();
  }
}

async function auditLocalDevice(device) {
  const port = await getLoopbackPort();
  const origin = `http://localhost:${port}`;
  const state = await mkdtemp(resolve(tmpdir(), "roda-lighthouse-worker-"));
  const workerLog = await open(resolve(output, `worker-${device.name}.log`), "w", 0o600);
  const worker = spawn("bash", ["scripts/demo-preview/start.sh"], {
    env: {
      ...process.env,
      RODA_DEMO_PORT: String(port),
      RODA_DEMO_STATE: state,
    },
    stdio: ["ignore", workerLog.fd, workerLog.fd],
    detached: true,
  });
  const stopped = new Promise((resolve) => worker.once("close", resolve));
  const stop = () => {
    if (worker.exitCode === null && worker.pid) {
      try {
        process.kill(-worker.pid, "SIGTERM");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await waitForLocalWorker(worker, origin);
    await auditDevice(origin, device);
  } finally {
    stop();
    await stopped;
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await rm(state, { recursive: true, force: true });
    await workerLog.close();
  }
}

console.log(`Lighthouse output: ${output}`);
for (const device of devices) {
  try {
    await auditLocalDevice(device);
  } catch (error) {
    console.error(safeText(`${device.name}: ${error.message}`));
    process.exitCode = 1;
  }
}
await writeFile(resolve(output, "summary.json"), JSON.stringify(rows, null, 2), { mode: 0o600 });
