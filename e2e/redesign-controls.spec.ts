import { expect, test } from "@playwright/test";

test("mobile header options, mobile filters, single clear-filters, detail disclosure, and 200% zoom", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller Controles");
  await page.getByLabel("Correo electrónico").fill("controles@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();

  // Empty state: filters hidden, primary Crear orden visible
  await expect(page.getByText("Todavía no hay órdenes en el taller.")).toBeVisible();
  await expect(page.getByLabel("Buscar orden")).toHaveCount(0);

  // Mobile header options toggle + Escape focus return
  const optionsToggle = page.getByRole("button", { name: /Opciones/ });
  await expect(optionsToggle).toBeVisible();
  await expect(optionsToggle).toHaveAttribute("aria-expanded", "false");
  await optionsToggle.click();
  await expect(optionsToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Tema")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(optionsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(optionsToggle).toBeFocused();

  // Create an order
  await page.getByRole("button", { name: "Crear orden" }).click();
  await page.getByLabel("Nombre del cliente").fill("Laura Gómez");
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3001112233");
  await page.getByLabel("Equipo o vehículo").fill("Bicicleta Ruta Carbono");
  await page.getByLabel("Placa o serial (opcional)").fill("SN-882104-XYZ-9901");
  await page.getByLabel("Problema reportado").fill("Ajuste de cambios y frenos hidráulicos.");
  await page.getByLabel("Descripción").fill("Calibración general");
  await page.getByLabel("Cantidad").fill("1");
  await page.getByLabel("Precio unitario (COP)").fill("85000");
  await page.getByRole("button", { name: "Crear orden" }).click();
  await expect(page.getByRole("heading", { name: "Orden registrada" })).toBeVisible();
  await page.getByRole("button", { name: "Volver al taller" }).click();

  // Mobile populated list: filters toggle closed by default, search & Crear orden visible
  await expect(page.getByRole("heading", { name: "Bicicleta Ruta Carbono" })).toBeVisible();
  const filtersToggle = page.getByRole("button", { name: /Filtros y vista/ });
  await expect(filtersToggle).toBeVisible();
  await expect(filtersToggle).toHaveAttribute("aria-expanded", "false");
  await filtersToggle.click();
  await expect(filtersToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Etapa", { exact: true })).toBeVisible();

  // Zero-matches filter: only ONE "Limpiar filtros" button and keyboard focus recovery
  await page.getByLabel("Buscar orden").fill("no-existe-equipo");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByText("No hay órdenes con estos filtros")).toBeVisible();
  const clearButtons = page.getByRole("button", { name: "Limpiar filtros" });
  await expect(clearButtons).toHaveCount(1);
  await clearButtons.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Buscar orden")).toBeFocused();
  await expect(page.getByLabel("Buscar orden")).toHaveValue("");
  await expect(page.getByRole("heading", { name: "Bicicleta Ruta Carbono" })).toBeVisible();

  // Detail view: 6-stage breakdown collapsed on demand
  await page
    .getByRole("button", { name: /Ver detalle/ })
    .first()
    .click();
  const stageDetails = page.locator("details.ot-stage-disclosure");
  await expect(stageDetails).toBeVisible();
  await expect(stageDetails).not.toHaveAttribute("open", "");
  await stageDetails.locator("summary").click();
  await expect(stageDetails).toHaveAttribute("open", "");
  await expect(page.getByLabel("Progreso de etapas de la orden")).toBeVisible();

  // 200% text zoom check at 320px: no horizontal overflow
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const overflow320 = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow320).toBeLessThanOrEqual(1);

  // Desktop 1440px: common axis alignment and inline controls
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "← Volver a órdenes" }).click();
  await expect(page.getByRole("button", { name: /Opciones/ })).toBeHidden();
  await expect(page.getByRole("button", { name: /Filtros y vista/ })).toBeHidden();
  await expect(page.getByLabel("Etapa", { exact: true })).toBeVisible();
  const axisDiff = await page.evaluate(() => {
    const logo = document.querySelector("header a, header span.inline-flex");
    const h1 = document.querySelector("main h1");
    if (!logo || !h1) return 999;
    return Math.abs(logo.getBoundingClientRect().left - h1.getBoundingClientRect().left);
  });
  expect(axisDiff).toBeLessThanOrEqual(1);
});
