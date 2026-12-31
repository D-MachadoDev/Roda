import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { historicOrder, historicSession, historicToken } from "./fixtures.mjs";

const origin = `http://127.0.0.1:${Number(process.env.RODA_PORT ?? 18764)}`;
const browser = await chromium.launch();
try {
  const owner = await browser.newContext({ serviceWorkers: "block" });
  const customer = await browser.newContext({ serviceWorkers: "block" });
  for (const context of [owner, customer]) {
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
  }
  await owner.addCookies([{ name: "ordentaller_session", value: historicSession, url: origin }]);
  const page = await owner.newPage();
  await page.goto(`${origin}/ordenes`);
  await expect(page.getByRole("heading", { name: "Completa tu taller" })).toBeVisible();
  await page.getByRole("button", { name: "Guardar y entrar al panel" }).click();
  await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
  const historic = page.locator(`[data-order-id="${historicOrder}"]`);
  await expect(historic).toHaveAccessibleName(/Ver detalle/);
  await historic.click();
  await expect(page.getByText("Private Fixture Customer", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Synthetic equipment/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Private historical photo" })).toBeVisible();
  const link = page.getByRole("link", { name: /Abrir vista pública/ });
  await expect(link).toHaveAttribute("href", `${origin}/seguimiento/${historicToken}`);

  const publicPage = await customer.newPage();
  await publicPage.goto(await link.getAttribute("href"));
  await expect(publicPage.getByRole("heading", { name: "Synthetic equipment" })).toBeVisible();
  await expect(publicPage.getByText("Private Fixture Customer")).toHaveCount(0);
  await expect(publicPage.getByRole("img", { name: "Private historical photo" })).toHaveCount(0);
  assert.equal((await customer.request.get(`${origin}/api/orders/${historicOrder}`)).status(), 401);
  process.stdout.write(
    "PASS Chromium normal: historical order and private photo stay inside the workshop.\n",
  );
} finally {
  await browser.close();
}
