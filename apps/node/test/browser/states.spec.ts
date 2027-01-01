import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { OrderDetail } from "@roda/shared";

async function capture(page: Page, name: string) {
  const output = process.env.RODA_NODE_PROOF;
  if (!output) return;
  mkdirSync(output, { recursive: true });
  await page.screenshot({
    path: join(output, `${name}.png`),
    animations: "disabled",
    fullPage: true,
  });
}

async function holdFailure(page: Page, routePattern: string) {
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    routePattern,
    async (route) => {
      arrived.resolve();
      await release.promise;
      await route.fulfill({
        status: 503,
        json: { message: "Solicitud temporalmente no disponible" },
      });
    },
    { times: 1 },
  );
  return { arrived: arrived.promise, release: release.resolve };
}

async function signup(page: Page) {
  const response = await page.request.post("/api/auth/register", {
    data: {
      workshopName: "Taller Horizonte",
      email: `taller.horizonte+${crypto.randomUUID().slice(0, 6)}@example.test`,
      password: "Contraseña sintética local",
    },
  });
  expect(response.status()).toBe(201);
}

async function makeOrder(page: Page) {
  const response = await page.request.post("/api/orders", {
    data: {
      customerName: "Camila de ejemplo",
      customerPhone: "3005550100",
      customerEmail: "camila@example.test",
      equipmentLabel: "Motocicleta AKT NKD 125",
      plateOrSerial: "SIM-12A",
      problemDescription: "El freno delantero hace ruido al detenerse.",
      budgetItems: [
        { description: "Revisión del freno delantero", quantity: 1, unitPriceCop: 32000 },
      ],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as OrderDetail;
}

for (const width of [1440, 390]) {
  test(`records access, list, private detail and tracking states on Node at ${width}px`, async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });

    const session = await holdFailure(page, "**/api/auth/me");
    await page.goto("/");
    try {
      await session.arrived;
      await expect(page.getByRole("status")).toContainText(/sesión/i);
      await expect(page.getByRole("button", { name: "Entrar al panel" })).toHaveCount(0);
      await capture(page, `acceso-cargando-${width}`);
    } finally {
      session.release();
    }
    await expect(page.getByText("No pudimos verificar tu sesión.")).toBeVisible();
    await capture(page, `acceso-error-${width}`);
    await page.getByRole("button", { name: "Reintentar" }).press("Enter");
    await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();

    await signup(page);
    const list = await holdFailure(page, "**/api/orders?*");
    await page.reload();
    try {
      await list.arrived;
      await expect(page.getByText("Cargando órdenes…", { exact: true })).toBeVisible();
      await expect(page.getByText("Todavía no hay órdenes en el taller.")).toHaveCount(0);
      await capture(page, `listado-cargando-${width}`);
    } finally {
      list.release();
    }
    await expect(page.getByRole("alert")).toContainText("No pudimos cargar las órdenes");
    await capture(page, `listado-error-${width}`);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText("Todavía no hay órdenes en el taller.")).toBeVisible();
    await capture(page, `listado-vacio-${width}`);

    const order = await makeOrder(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: order.equipmentLabel })).toBeVisible();
    if (width === 390) {
      await page.getByRole("button", { name: "Filtros y vista", exact: true }).click();
    }
    await page.getByRole("button", { name: "Tabla", exact: true }).click();
    const table = await holdFailure(page, "**/api/orders?*");
    await page.reload();
    try {
      await table.arrived;
      await expect(page.getByText("Cargando órdenes…")).toBeVisible();
      await expect(page.getByRole("table")).toBeVisible();
      await expect(page.getByText(order.equipmentLabel, { exact: true })).toHaveCount(0);
      await capture(page, `tabla-cargando-${width}`);
    } finally {
      table.release();
    }
    await expect(page.getByRole("alert")).toContainText("No pudimos cargar las órdenes");
    await page.getByRole("button", { name: "Reintentar" }).press("Enter");
    await expect(page.getByRole("cell", { name: order.equipmentLabel, exact: true })).toBeVisible();
    await page.getByLabel("Buscar orden").fill("Sin coincidencias");
    await page.getByRole("button", { name: "Buscar", exact: true }).press("Enter");
    await expect(page.getByText(/No hay órdenes con estos filtros/)).toBeVisible();
    await capture(page, `listado-filtro-vacio-${width}`);

    const detail = await holdFailure(page, `**/api/orders/${order.id}`);
    await page.goto(`/ordenes/${order.id}`);
    try {
      await detail.arrived;
      await expect(page.getByText("Cargando orden…")).toBeVisible();
      await expect(page.getByLabel("Total del presupuesto")).toHaveCount(0);
      await capture(page, `detalle-cargando-${width}`);
    } finally {
      detail.release();
    }
    await expect(page.getByRole("alert")).toContainText("No pudimos cargar la orden.");
    await capture(page, `detalle-error-${width}`);
    await page.getByRole("button", { name: "Reintentar" }).press("Enter");
    await expect(page.getByLabel("Total del presupuesto")).toContainText(/32[.,]000/);
    await expect(page.getByRole("heading", { name: "Fotos iniciales" })).toBeVisible();
    await capture(page, `detalle-con-datos-${width}`);
    await page.goto("/ordenes/OT-00000000");
    await expect(page.getByRole("heading", { name: "Orden no disponible" })).toBeVisible();
    await capture(page, `detalle-no-disponible-${width}`);

    const context = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      viewport: { width, height: 900 },
      colorScheme: "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    try {
      const customer = await context.newPage();
      const tracking = await holdFailure(customer, `**/api/public/orders/${order.publicToken}`);
      await customer.goto(`/seguimiento/${order.publicToken}`);
      try {
        await tracking.arrived;
        await expect(customer.getByText("Cargando orden…")).toBeVisible();
        await expect(customer.getByLabel("Total del presupuesto")).toHaveCount(0);
        await capture(customer, `seguimiento-cargando-${width}`);
      } finally {
        tracking.release();
      }
      await expect(customer.getByRole("alert")).toContainText("No pudimos cargar la orden.");
      await capture(customer, `seguimiento-error-${width}`);
      await customer.getByRole("button", { name: "Reintentar" }).press("Enter");
      await expect(customer.getByRole("heading", { name: order.equipmentLabel })).toBeVisible();
      await expect(customer.getByRole("heading", { name: /Fotos de ingreso/ })).toHaveCount(0);
      await capture(customer, `seguimiento-con-datos-${width}`);
      await customer.goto(`/seguimiento/${"z".repeat(32)}`);
      await expect(customer.getByRole("heading", { name: "Orden no encontrada" })).toBeVisible();
      await capture(customer, `seguimiento-no-disponible-${width}`);
    } finally {
      await context.close();
    }
  });
}
