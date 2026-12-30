import { expect, type Page, test } from "@playwright/test";

async function createOrder(page: Page, equipmentLabel: string) {
  const response = await page.request.post("/api/orders", {
    data: {
      customerName: "Cliente sintético",
      customerPhone: "3001234567",
      equipmentLabel,
      problemDescription: "No enciende después de la revisión.",
      budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string };
}

test.use({ viewport: { width: 375, height: 460 } });

test("opens private detail, retries, restores the filtered page and focus, and discards a late response", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  const registration = await page.request.post("/api/auth/register", {
    data: {
      workshopName: "Taller Detalle",
      email: "detalle@demo.test",
      password: "clave-sintetica-segura",
    },
  });
  expect(registration.status()).toBe(201);
  const first = await createOrder(page, "Equipo Uno");
  const second = await createOrder(page, "Equipo Dos");
  const filters = "?q=Equipo&status=received&page=2&pageSize=1";
  await page.goto(`/${filters}`);
  const openFirst = page.getByRole("button", { name: /Abrir orden.*Equipo Uno/ });
  await expect(openFirst).toBeVisible();

  const firstEndpoint = `**/api/orders/${first.id}`;
  await page.route(firstEndpoint, (route) => route.abort());
  await openFirst.scrollIntoViewIfNeeded();
  await openFirst.focus();
  const originScroll = await page.evaluate(() => window.scrollY);
  expect(originScroll).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/ordenes/${first.id}${filters}`);
  await expect(page.getByRole("alert")).toContainText("No pudimos cargar la orden.");
  await page.unroute(firstEndpoint);
  await page.getByRole("button", { name: "Reintentar" }).click();
  const firstHeading = page.getByRole("heading", { name: "Equipo Uno" });
  await expect(firstHeading).toBeFocused();
  await expect(page.getByText("Diagnóstico", { exact: true })).toBeVisible();
  await expect(page.getByText("$ 0 COP", { exact: true }).last()).toBeVisible();

  await page.reload();
  await expect(firstHeading).toBeFocused();
  await page.getByRole("button", { name: "Volver al listado" }).click();
  await expect(page).toHaveURL(`/${filters}`);
  await expect(openFirst).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originScroll);
  await expect(page.getByLabel("Buscar orden")).toHaveValue("Equipo");

  const gate = Promise.withResolvers<void>();
  const fetched = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  await page.route(`**/api/orders/${first.id}`, async (route) => {
    const response = await route.fetch();
    fetched.resolve();
    await gate.promise;
    try {
      await route.fulfill({ response });
    } catch {
      // Superseded requests may already have been aborted by the browser.
    } finally {
      delivered.resolve();
    }
  });

  await openFirst.click();
  try {
    await expect(page.getByText("Cargando orden…")).toBeVisible();
    await fetched.promise;
    await page.goBack();
    await expect(openFirst).toBeFocused();
    await page.getByRole("button", { name: "Anterior" }).click();
    await page.getByRole("button", { name: /Abrir orden.*Equipo Dos/ }).click();
    await expect(page.getByRole("heading", { name: "Equipo Dos" })).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/ordenes/${second.id}\\?`));
  } finally {
    gate.resolve();
  }
  await delivered.promise;
  await expect(page.getByRole("heading", { name: "Equipo Dos" })).toBeVisible();
  await expect(firstHeading).toHaveCount(0);

  const direct = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  try {
    const directPage = await direct.newPage();
    await directPage.goto(new URL(`/ordenes/${first.id}${filters}`, page.url()).href);
    await expect(directPage.getByRole("heading", { name: "Equipo Uno" })).toBeFocused();
    await directPage.keyboard.press("Shift+Tab");
    await expect(directPage.getByRole("button", { name: "Volver al listado" })).toBeFocused();
    await directPage.keyboard.press("Enter");
    await expect(directPage).toHaveURL(`/${filters}`);
    await expect(directPage.getByRole("region", { name: "Resultados" })).toBeFocused();
    await expect(directPage.getByLabel("Buscar orden")).toHaveValue("Equipo");
    await expect(directPage.getByText("2 órdenes · Página 2 de 2")).toBeVisible();
    const missing = directPage.waitForResponse("**/api/orders/OT-00000000");
    await directPage.goto(new URL(`/ordenes/OT-00000000${filters}`, page.url()).href);
    expect((await missing).status()).toBe(404);
    await expect(directPage.getByRole("heading", { name: "Orden no disponible" })).toBeFocused();
    await directPage.getByRole("button", { name: "Volver al listado" }).click();
    await expect(directPage).toHaveURL(`/${filters}`);
    await expect(directPage.getByRole("button", { name: /Abrir orden.*Equipo Uno/ })).toBeVisible();

    expect((await directPage.request.post("/api/auth/logout")).status()).toBe(200);
    expect(
      (
        await directPage.request.post("/api/auth/register", {
          data: {
            workshopName: "Otro Taller Detalle",
            email: "otro-detalle@demo.test",
            password: "clave-sintetica-segura",
          },
        })
      ).status(),
    ).toBe(201);
    const foreign = directPage.waitForResponse(`**/api/orders/${first.id}`);
    await directPage.goto(new URL(`/ordenes/${first.id}`, page.url()).href);
    expect((await foreign).status()).toBe(404);
    await expect(directPage.getByRole("heading", { name: "Orden no disponible" })).toBeFocused();
    await expect(directPage.getByText("Cliente sintético")).toHaveCount(0);
  } finally {
    await direct.close();
  }
});
