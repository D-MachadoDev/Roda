import { chromium, expect, test } from "@playwright/test";

test.skip(process.env.RODA_PREVIEW !== "true", "Requires a local production preview");
test("installability, update, logout and offline navigation", async ({ baseURL }) => {
  const context = await chromium.launchPersistentContext("", {
    baseURL,
    channel: "chromium",
    viewport: { width: 375, height: 812 },
  });
  try {
    const page = await context.newPage();
    const base = process.env.RODA_PROOF;
    const session = await context.newCDPSession(page);
    await page.addInitScript(() => {
      window.addEventListener("beforeinstallprompt", (event) => {
        if (event.isTrusted) document.documentElement.dataset.install = "native";
      });
    });
    await page.goto("/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const manifest = await session.send("Page.getAppManifest");
    expect(manifest.errors).toEqual([]);
    const identity = JSON.parse(manifest.data ?? "{}");
    expect(identity).toMatchObject({ id: "/ordenes", start_url: "/ordenes" });
    await page.goto(identity.start_url);
    await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
    const errors = await session.send("Page.getInstallabilityErrors");
    expect(errors.installabilityErrors).toEqual([]);
    await page.getByLabel("Tema").selectOption("dark");
    const prompt = page.getByText("Instalar Roda", { exact: true });
    await prompt.waitFor({ timeout: 4000 }).catch(() => {});
    if (await prompt.isVisible()) {
      await expect(page.locator("html")).toHaveAttribute("data-install", "native");
      if (base) await page.screenshot({ path: `${base}/install.png`, fullPage: true });
      await prompt.press("Enter");
    }
    await page.evaluate(async () => {
      await caches.open("other-app");
      await caches.open("roda-static-legacy");
      await navigator.serviceWorker.register("/sw.js?release=next", { scope: "/" });
    });
    const refresh = page.getByRole("button", { name: "Actualizar y recargar" });
    await expect(refresh).toBeVisible();
    if (base) await page.screenshot({ path: `${base}/update.png`, fullPage: true });
    await Promise.all([page.waitForEvent("load"), refresh.press("Enter")]);
    await page.waitForFunction(() =>
      navigator.serviceWorker.controller?.scriptURL.includes("?release=next"),
    );
    const registered = await page.request.post("/api/auth/register", {
      data: {
        workshopName: "Taller privado de prueba",
        email: `${crypto.randomUUID()}@demo.test`,
        password: "clave-sintetica-segura",
      },
    });
    expect(registered.status()).toBe(201);
    const order = await page.request.post("/api/orders", {
      data: {
        customerName: "Cliente sintético",
        customerPhone: "3001234567",
        equipmentLabel: "Equipo privado",
        problemDescription: "Falla de encendido",
        budgetItems: [{ description: "Revisión", quantity: 1, unitPriceCop: 15000 }],
      },
    });
    const { id, publicToken } = await order.json();
    await page.goto("/");
    await expect(page.getByText("Equipo privado", { exact: true })).toBeVisible();
    await page.goto(`/seguimiento/${publicToken}`);
    await expect(page.getByRole("heading", { name: "Equipo privado" })).toBeVisible();
    await page.goto("/");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
    const keys = await page.evaluate(async () => {
      const names = await caches.keys();
      const entries = (await (await caches.open("roda-static-icons")).keys()).map(
        (r) => new URL(r.url).pathname,
      );
      return { names: names.sort(), entries: entries.sort() };
    });
    expect(keys.names).toEqual(["other-app", "roda-static-icons"]);
    expect(keys.entries).toEqual([
      "/apple-touch-icon.png",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
    ]);
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(identity.start_url);
    await expect(reopened.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
    await context.setOffline(true);
    for (const url of [`/ordenes/${id}`, `/seguimiento/${publicToken}`, "/"]) {
      await reopened.goto(url);
      await expect(reopened.getByRole("heading", { name: "Sin conexión" })).toBeVisible();
      await expect(reopened.locator("body")).not.toContainText("privado");
    }
    if (base) await reopened.screenshot({ path: `${base}/offline.png`, fullPage: true });
    await context.setOffline(false);
    await reopened.getByRole("link", { name: "Reintentar" }).press("Enter");
    await expect(reopened.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
  } finally {
    await context.close();
  }
});
