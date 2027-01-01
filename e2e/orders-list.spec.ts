import { expect, test } from "@playwright/test";

const SAMPLE_ORDER_BASE = {
  customerPhone: "3001234567",
  problemDescription: "No enciende después de una descarga eléctrica.",
  budgetItems: [{ description: "Diagnóstico inicial", quantity: 1, unitPriceCop: 50000 }],
};

async function createOrderViaApi(
  page: import("@playwright/test").Page,
  overrides: { customerName: string; equipmentLabel: string; plateOrSerial?: string },
): Promise<{ id: string }> {
  const response = await page.request.post("/api/orders", {
    data: {
      ...SAMPLE_ORDER_BASE,
      ...overrides,
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string };
}

test("handles empty, error/retry, multi-page URL state, reload, back, out-of-order responses, and workshop isolation", async ({
  page,
}) => {
  // 1. Register Workshop A and verify empty state
  await page.goto("/");
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller Listado A");
  await page.getByLabel("Correo electrónico").fill("listado-a@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();

  await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
  await expect(page.getByText("Todavía no hay órdenes en el taller.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear orden" })).toBeVisible();

  // 2. Verify error + retry state
  let failOnce = true;
  await page.route("**/api/orders?*", async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Fallo simulado" }),
      });
      return;
    }
    await route.continue();
  });

  await page.reload();
  await expect(page.getByText("No pudimos cargar las órdenes.")).toBeVisible();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Todavía no hay órdenes en el taller.")).toBeVisible();
  await page.unroute("**/api/orders?*");

  // 3. Seed 3 real orders in D1 (more than 1 page at pageSize=2)
  await createOrderViaApi(page, {
    customerName: "Cliente Alfa",
    equipmentLabel: "Laptop Alfa",
    plateOrSerial: "ALFA-01",
  });
  await createOrderViaApi(page, {
    customerName: "Cliente Beta",
    equipmentLabel: "Impresora Beta",
    plateOrSerial: "BETA-02",
  });
  await createOrderViaApi(page, {
    customerName: "Cliente Gamma",
    equipmentLabel: "Monitor Gamma",
    plateOrSerial: "GAMMA-03",
  });

  // 4. Deep-link with pageSize=2, verify pagination, URL sync, reload, and Back
  await page.goto("/?pageSize=2");
  await expect(page.getByText("3 órdenes encontradas")).toBeVisible();
  await expect(page.getByText("Página 1 de 2")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Órdenes por última actualización" }).getByRole("listitem"),
  ).toHaveCount(2);

  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page).toHaveURL(/pageSize=2/);
  await expect(page.getByText("3 órdenes encontradas")).toBeVisible();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Órdenes por última actualización" }).getByRole("listitem"),
  ).toHaveCount(1);

  await page.reload();
  await expect(page.getByText("3 órdenes encontradas")).toBeVisible();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Órdenes por última actualización" }).getByRole("listitem"),
  ).toHaveCount(1);

  await page.goBack();
  await expect(page.getByText("3 órdenes encontradas")).toBeVisible();
  await expect(page.getByText("Página 1 de 2")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Órdenes por última actualización" }).getByRole("listitem"),
  ).toHaveCount(2);

  // 5. Validation error for q > 120 chars (no API call fired)
  let invalidRequestCount = 0;
  await page.route("**/api/orders?*", async (route) => {
    const url = new URL(route.request().url());
    if ((url.searchParams.get("q") ?? "").length > 120) {
      invalidRequestCount += 1;
    }
    await route.continue();
  });
  await page.getByLabel("Buscar orden").fill("x".repeat(121));
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByRole("alert")).toContainText("120 caracteres");
  expect(invalidRequestCount).toBe(0);
  await page.unroute("**/api/orders?*");

  // 6. Filter by q + status, verify URL & reload, then clear filters
  await page.getByLabel("Buscar orden").fill("Alfa");
  await page.getByLabel("Etapa", { exact: true }).selectOption("received");
  await page.getByRole("button", { name: "Buscar" }).click();

  await expect(page).toHaveURL(/q=Alfa/);
  await expect(page).toHaveURL(/status=received/);
  await expect(page.getByRole("heading", { name: "Laptop Alfa" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Impresora Beta" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel("Buscar orden")).toHaveValue("Alfa");
  await expect(page.getByLabel("Etapa", { exact: true })).toHaveValue("received");
  await expect(page.getByRole("heading", { name: "Laptop Alfa" })).toBeVisible();

  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page).not.toHaveURL(/status=/);
  await expect(page.getByText("3 órdenes encontradas")).toBeVisible();
  await expect(page.getByText("Página 1 de 2")).toBeVisible();

  // 7. Hold a complete Alfa response, render Beta, then release Alfa.
  const alfaReady = Promise.withResolvers<void>();
  const releaseAlfa = Promise.withResolvers<void>();
  const alfaRouteDone = Promise.withResolvers<void>();
  const searchTerm = (url: string) => new URL(url).searchParams.get("q");

  await page.route("**/api/orders?*", async (route) => {
    if (searchTerm(route.request().url()) !== "Alfa") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    alfaReady.resolve();
    await releaseAlfa.promise;
    try {
      await route.fulfill({ response, body });
    } catch (error) {
      if (!route.request().failure()) throw error;
    } finally {
      alfaRouteDone.resolve();
    }
  });

  const alfaRequest = page.waitForRequest((request) => searchTerm(request.url()) === "Alfa");
  await page.getByLabel("Buscar orden").fill("Alfa");
  await page.getByRole("button", { name: "Buscar" }).click();
  await alfaReady.promise;

  const betaHeading = page.getByRole("heading", { name: "Impresora Beta" });
  const alfaHeading = page.getByRole("heading", { name: "Laptop Alfa" });
  try {
    await expect(page.getByRole("status").filter({ hasText: "Cargando órdenes…" })).toBeVisible();
    await page.getByLabel("Buscar orden").fill("Beta");
    await page.getByRole("button", { name: "Buscar" }).click();
    await expect(betaHeading).toBeVisible();
    await expect(alfaHeading).toHaveCount(0);
  } finally {
    releaseAlfa.resolve();
  }

  const request = await alfaRequest;
  const response = await request.response();
  await alfaRouteDone.promise;
  if (response) {
    expect(await response.finished()).toBeNull();
    // Allow the browser to process the completed fetch and commit a render.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  } else {
    expect(request.failure()?.errorText).toContain("ERR_ABORTED");
  }

  await expect(betaHeading).toBeVisible();
  await expect(alfaHeading).toHaveCount(0);
  await page.unroute("**/api/orders?*");

  // 8. Workshop isolation: logout A, register B -> URL cleared, empty list, no A leak
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Crear cuenta", exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/q=/);

  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller Listado B");
  await page.getByLabel("Correo electrónico").fill("listado-b@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();

  await expect(page.getByText("Todavía no hay órdenes en el taller.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Impresora Beta" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Laptop Alfa" })).toHaveCount(0);
  await expect(page.getByLabel("Buscar orden")).toHaveCount(0);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`keeps filter position and focus stable across stage filters at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/acceso");
    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
    await page.getByLabel("Nombre del taller").fill(`Taller Filtro ${viewport.width}`);
    await page.getByLabel("Correo electrónico").fill(`filtro-${viewport.width}@demo.test`);
    await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
    await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
    await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();

    await createOrderViaApi(page, {
      customerName: "Cliente Espera",
      equipmentLabel: "Bicicleta Estable",
      plateOrSerial: "EST-01",
    });

    await page.reload();
    await expect(page.getByRole("heading", { name: "Bicicleta Estable" })).toBeVisible();

    const toggle = page.getByRole("button", { name: /^Filtros y vista/ });
    if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
    }

    await page.route("**/api/orders?*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    });

    const sample = () =>
      page.evaluate(() => ({
        filters: document.querySelector(".ot-stage-filter")?.getBoundingClientRect().top ?? null,
        results: document.querySelector(".orders-results")?.getBoundingClientRect().top ?? null,
        scrollY: window.scrollY,
        focus:
          document.activeElement instanceof HTMLSelectElement ? document.activeElement.value : null,
      }));

    for (const [choice, expected] of [
      ["awaiting_approval", "No hay órdenes con estos filtros"],
      ["", "Bicicleta Estable"],
      ["in_repair", "No hay órdenes con estos filtros"],
      ["", "Bicicleta Estable"],
    ]) {
      if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") {
        await toggle.click();
      }
      const button = page.getByLabel("Etapa", { exact: true });
      await button.focus();
      const before = await sample();
      await button.selectOption(choice);
      const immediate = await sample();
      expect(immediate.filters).toBe(before.filters);
      expect(immediate.results).toBe(before.results);
      expect(immediate.scrollY).toBe(before.scrollY);
      expect(immediate.focus).toBe(choice);

      await expect(
        page.locator(".orders-results").getByText(expected, { exact: true }).first(),
      ).toBeVisible();
      const settled = await sample();
      expect(settled.filters).toBe(before.filters);
      expect(settled.results).toBe(before.results);
      expect(settled.scrollY).toBe(before.scrollY);
      expect(settled.focus).toBe(choice);
    }

    await page.unroute("**/api/orders?*");
  });
}
