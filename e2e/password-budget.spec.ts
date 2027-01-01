import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import type { OrderDetail, PaginatedOrdersResponse, PublicOrderView } from "@roda/shared";

type ProviderEvents = {
  mail: { to: string[]; text: string }[];
  budgetMail: { to: string[]; text: string }[];
};
const password = "Contraseña sintética anterior";
const newPassword = "Contraseña sintética nueva";
const proof = process.env.RODA_FINAL_PROOF;

async function capture(page: Page, name: string) {
  if (!proof) return;
  mkdirSync(proof, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Viewport is missing");
  for (const [width, theme] of [
    [1440, "light"],
    [1440, "dark"],
    [390, "light"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByLabel("Tema").selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.evaluate(async () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
    await page.screenshot({ path: join(proof, `${name}-${width}-${theme}.png`), fullPage: true });
  }
  await page.setViewportSize(viewport);
  await page.getByLabel("Tema").selectOption("light");
  await page.emulateMedia({ reducedMotion: null });
}

async function contrast(text: Locator, background: Locator) {
  const foreground = await text.evaluate((element) => getComputedStyle(element).color);
  const fill = await background.evaluate((element) => getComputedStyle(element).backgroundColor);
  function luminance(value: string) {
    const rgb = (value.match(/\d+/g) ?? []).slice(0, 3).map(Number);
    const components = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return (
      (components[0] ?? 0) * 0.2126 + (components[1] ?? 0) * 0.7152 + (components[2] ?? 0) * 0.0722
    );
  }
  const a = luminance(foreground);
  const b = luminance(fill);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const events = async (page: Page): Promise<ProviderEvents> =>
  (await page.request.get("/api/local-test/events")).json();

async function register(page: Page) {
  const email = `${crypto.randomUUID()}@example.test`;
  const response = await page.request.post("/api/auth/register", {
    data: { workshopName: "Taller Roda", email, password },
  });
  expect(response.status()).toBe(201);
  return email;
}

async function createOrder(
  page: Page,
  equipmentLabel: string,
  plateOrSerial: string,
  unitPriceCop = 32000,
) {
  const response = await page.request.post("/api/orders", {
    data: {
      customerName: "Cliente de prueba",
      customerPhone: "3005550100",
      equipmentLabel,
      plateOrSerial,
      problemDescription: "Ruido al revisar el sistema de frenos",
      budgetItems: [{ description: "Revisión de frenos", quantity: 1, unitPriceCop }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as OrderDetail;
}

async function confirm(page: Page, button: string, submit: string, captureName?: string) {
  const before = (await events(page)).budgetMail.length;
  await page.getByRole("button", { name: button, exact: true }).click();
  const input = page.getByLabel("Código de 6 dígitos");
  await expect(input).toBeVisible();
  if (captureName) await capture(page, captureName);
  const sent = (await events(page)).budgetMail;
  expect(sent).toHaveLength(before + 1);
  expect(sent.at(-1)?.to).toEqual(["cliente@example.test"]);
  const code = sent.at(-1)?.text.match(/\b\d{6}\b/)?.[0];
  expect(code).toBeTruthy();
  await input.fill(code ?? "");
  const verified = page.waitForResponse((response) =>
    response.url().endsWith("/budget-decision/verify"),
  );
  await page.getByRole("button", { name: submit, exact: true }).click();
  const response = await verified;
  expect(response.status()).toBe(200);
  return (await response.json()) as PublicOrderView;
}

test("recovers a password with the email transport double and clears the token URL", async ({
  page,
}) => {
  const email = await register(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  const forgot = page.getByRole("link", { name: "¿Olvidaste tu contraseña?" });
  await expect(forgot).toBeVisible();
  await capture(page, "acceso");
  await forgot.press("Enter");
  const recoveryTheme = page.getByRole("main").getByLabel("Tema");
  await expect(recoveryTheme).toBeVisible();
  const viewport = page.viewportSize();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        recoveryTheme.evaluate((select) => {
          const heading = select.closest("header")?.querySelector("h1")?.getBoundingClientRect();
          const control = select.getBoundingClientRect();
          return Boolean(
            heading &&
              control.left >= heading.right &&
              Math.abs(control.top + control.height / 2 - (heading.top + heading.height / 2)) < 2,
          );
        }),
      )
      .toBe(true);
  }
  const accessBrand = page.locator(".ot-access-brand");
  await expect(accessBrand).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(accessBrand).toBeVisible();
  const brandCopy = accessBrand.getByText(/Registra el ingreso/);
  for (const theme of ["light", "dark"]) {
    await recoveryTheme.selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(await contrast(brandCopy, accessBrand)).toBeGreaterThanOrEqual(4.5);
  }
  await recoveryTheme.selectOption("light");
  if (viewport) await page.setViewportSize(viewport);
  const field = page.getByLabel("Correo del taller");
  await field.fill(email);
  await capture(page, "recuperar");
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByRole("status")).toContainText("Si el correo corresponde");
  const delivered = async () => (await events(page)).mail.find((entry) => entry.to.includes(email));
  await expect.poll(delivered).toBeTruthy();
  const emailLink = (await delivered())?.text.match(/https:\/\/[^\s]+/)?.[0];
  expect(emailLink).toBeTruthy();
  const link = new URL(emailLink ?? "");
  await page.goto(link.pathname + link.search);
  await expect(page).toHaveURL(/\/restablecer-contrasena$/);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirma la nueva contraseña").fill(newPassword);
  await capture(page, "restablecer");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByRole("status")).toContainText("Tu contraseña quedó actualizada");
  await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
});

test("switches views, previews a plate, edits a budget and confirms increases from the public link", async ({
  page,
  browser,
}) => {
  await register(page);
  const original = await createOrder(page, "Moto AKT NKD 125", "SIM-12A");
  await createOrder(page, "Automóvil Chevrolet", "ABC-123");
  await createOrder(page, "Portátil Lenovo", "SN-882104");
  await page.goto("/");
  await expect(page.getByText("SIM-12A", { exact: true })).toBeVisible();
  await capture(page, "tarjetas");
  const table = page.getByRole("button", { name: "Tabla", exact: true });
  await table.press("Enter");
  await expect(table).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("columnheader", { name: "Placa / Serial" })).toBeVisible();
  const viewport = page.viewportSize();
  const region = page.getByRole("region", { name: "Órdenes en tabla" });
  const firstDataRow = region.getByRole("row").nth(1);
  await expect
    .poll(() => firstDataRow.evaluate((row) => row.getBoundingClientRect().height))
    .toBeLessThan(160);
  await page.setViewportSize({ width: 390, height: 820 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect.poll(() => region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect(firstDataRow.getByRole("rowheader")).toBeVisible();
  const cells = firstDataRow.getByRole("cell");
  await expect(cells).toHaveCount(6);
  for (const cell of await cells.all()) await expect(cell).toBeInViewport();
  await region.focus();
  await page.keyboard.press("Tab");
  await expect(firstDataRow.locator("button:enabled").first()).toBeFocused();
  if (viewport) await page.setViewportSize(viewport);
  await capture(page, "tabla");
  await page.reload();
  await expect(table).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table").getByText("SIM-12A")).toBeVisible();
  await page.getByRole("button", { name: "Tarjetas", exact: true }).click();
  await page.getByRole("button", { name: "+ Nueva orden" }).click();
  await page.getByLabel("Equipo o vehículo").fill("Moto de ejemplo");
  await page.getByPlaceholder("Ej: ABC-123 o SIM-12A").fill("SIM-12A");
  await expect(page.getByText("SIM-12A", { exact: true })).toBeVisible();
  await page.getByLabel("Correo del cliente (opcional)").fill("cliente@example.test");
  await page.getByLabel("Nombre del cliente").fill("Cliente de ejemplo");
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3005550100");
  await page.getByLabel("Problema reportado").fill("Ruido al revisar los frenos");
  await page.getByLabel("Descripción", { exact: true }).fill("Revisión");
  await page.getByLabel("Precio unitario (COP)").fill("32000");
  await expect(
    page.getByText(/Puedes editar el presupuesto hasta que el cliente lo apruebe/),
  ).toBeVisible({ timeout: 2500 });
  await capture(page, "nueva-orden");
  const intake = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.status() === 201,
  );
  await page.getByRole("button", { name: "Crear orden", exact: true }).click();
  expect((await (await intake).json()).customerEmail).toBe("cliente@example.test");

  await page.goto(`/ordenes/${original.id}`);
  const customerEmail = page.getByLabel("Correo del cliente", { exact: true });
  await customerEmail.fill("cliente@example.test");
  await page.getByRole("button", { name: "Guardar correo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correo actualizado" })).toBeVisible();
  await page.reload();
  await expect(customerEmail).toHaveValue("cliente@example.test");
  await page.getByRole("button", { name: "Editar presupuesto" }).click();
  await page.getByLabel("Precio unitario (COP)").fill("41000");
  await expect(page.getByText(/Nuevo total.*41[.,]000/)).toBeVisible();
  await capture(page, "editar-presupuesto");
  await page.getByRole("button", { name: "Guardar presupuesto" }).click();
  await expect(
    page.getByRole("status", { name: "" }).filter({ hasText: "Presupuesto guardado" }),
  ).toBeVisible();
  await page.getByLabel("Etapa de la orden").selectOption("awaiting_approval");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();

  const publicContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const customer = await publicContext.newPage();
    const tracking = `/seguimiento/${original.publicToken}`;
    await customer.goto(tracking);
    const view = await customer.request.get(`/api/public/orders/${original.publicToken}`);
    expect(await view.text()).not.toContain("cliente@example.test");
    expect(
      (
        await confirm(
          customer,
          "Aprobar con código al correo",
          "Confirmar aprobación",
          "seguimiento-codigo-correo",
        )
      ).budgetTotalCop,
    ).toBe(41000);
    await page.reload();
    await page.getByLabel("Etapa de la orden").selectOption("in_repair");
    await page.getByRole("button", { name: "Guardar cambio" }).click();
    const propose = async (price: string, reason: string) => {
      await page.getByRole("button", { name: "Reportar incremento" }).click();
      await page.getByLabel("Motivo del incremento").fill(reason);
      await page.getByLabel("Precio unitario (COP)").fill(price);
      await page.getByRole("button", { name: "Enviar propuesta" }).click();
      await expect(
        page.getByRole("heading", { name: "Incremento pendiente de aprobación" }),
      ).toBeVisible();
    };
    await propose("55000", "El cable de freno está dañado");
    const card = page.getByRole("region", { name: "Incremento pendiente de aprobación" });
    await expect(card.getByRole("button", { name: "Reemplazar incremento" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Cancelar incremento" })).toBeVisible();
    await expect(page.getByText("Incremento enviado para aprobación.")).toHaveCount(0);
    const stage = page.getByLabel("Etapa de la orden");
    await expect(stage.locator('option[value="in_repair"]')).toBeEnabled();
    await expect(stage.locator('option[value="ready"]')).toBeDisabled();
    await expect(stage.locator('option[value="delivered"]')).toBeDisabled();
    await expect(page.getByText(/El cliente debe responder al incremento/)).toBeVisible();
    const latest = (await (
      await page.request.get(`/api/orders/${original.id}`)
    ).json()) as OrderDetail;
    const gated = await page.request.patch(`/api/orders/${original.id}/status`, {
      data: {
        status: "ready",
        expectedVersion: latest.version,
        clientRequestId: crypto.randomUUID(),
      },
    });
    expect(gated.status()).toBe(409);
    expect((await gated.json()).code).toBe("BUDGET_REVISION_PENDING");
    await page.goto("/?q=SIM-12A");
    const blockedOrder = page.getByRole("listitem").filter({ hasText: original.id });
    await expect(
      blockedOrder.getByRole("button", { name: "Pasar a Listo para entregar" }),
    ).toBeDisabled();
    await expect(
      blockedOrder.getByRole("link", { name: "Compartir presupuesto por WhatsApp" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Tabla", exact: true }).click();
    const blockedRow = page.getByRole("row").filter({ hasText: original.id });
    await expect(
      blockedRow.getByRole("button", { name: "Pasar a Listo para entregar" }),
    ).toBeDisabled();
    await blockedRow.getByRole("button", { name: /Ver detalle/ }).click();
    await capture(page, "detalle-incremento");
    await card.getByRole("button", { name: "Reemplazar incremento" }).press("Enter");
    await expect(card.getByLabel("Motivo del incremento")).toHaveValue(
      "El cable de freno está dañado",
    );
    await expect(card.getByLabel("Precio unitario (COP)")).toHaveValue("55000");
    await card.getByRole("button", { name: "Cancelar edición" }).click();
    await expect(card.getByRole("button", { name: "Reemplazar incremento" })).toBeVisible();
    await customer.goto(tracking);
    await expect(
      customer.getByRole("heading", { name: "Incremento pendiente de aprobación" }),
    ).toBeVisible();
    await customer.emulateMedia({ reducedMotion: "reduce" });
    for (const theme of ["light", "dark"]) {
      await customer.getByLabel("Tema").selectOption(theme);
      const plate = customer.getByRole("img", { name: "Placa Colombia SIM-12A" });
      const reject = customer.getByRole("button", { name: "Rechazar incremento", exact: true });
      await expect
        .poll(() => contrast(plate.getByText("SIM-12A"), plate))
        .toBeGreaterThanOrEqual(4.5);
      await expect.poll(() => contrast(reject, reject)).toBeGreaterThanOrEqual(4.5);
    }
    await capture(customer, "seguimiento-incremento");
    expect(
      (await confirm(customer, "Rechazar incremento", "Confirmar rechazo")).budgetTotalCop,
    ).toBe(41000);

    await page.reload();
    await propose("53000", "Repuesto disponible en otra referencia");
    await customer.reload();
    const final = await confirm(customer, "Aprobar incremento", "Confirmar aprobación");
    expect(final.budgetTotalCop).toBe(53000);
    expect(final.pendingRevision).toBeUndefined();
    await expect(
      customer.getByText("Incremento de presupuesto aprobado por correo", { exact: true }),
    ).toBeVisible();
    await capture(customer, "seguimiento-aprobado");
    await page.reload();
    await expect(page.getByLabel("Total del presupuesto")).toContainText(/53[.,]000/);
    await expect(stage.locator('option[value="ready"]')).toBeEnabled();
    await expect(stage.locator('option[value="delivered"]')).toBeEnabled();
  } finally {
    await publicContext.close();
  }
});

test("a verified zero budget unlocks repair in the list after refresh", async ({
  page,
  browser,
}) => {
  await register(page);
  const order = await createOrder(page, "Moto sin costo", "CERO-00", 0);
  await page.goto(`/ordenes/${order.id}`);
  await page.getByLabel("Correo del cliente", { exact: true }).fill("cliente@example.test");
  await page.getByRole("button", { name: "Guardar correo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correo actualizado" })).toBeVisible();
  await page.getByLabel("Etapa de la orden").selectOption("awaiting_approval");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();
  await page.goto("/?q=CERO-00");
  const repair = page.getByRole("button", { name: "Pasar a En reparación" });
  await expect(repair).toBeDisabled();

  const publicContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const customer = await publicContext.newPage();
    await customer.goto(`/seguimiento/${order.publicToken}`);
    await confirm(customer, "Aprobar con código al correo", "Confirmar aprobación");
  } finally {
    await publicContext.close();
  }

  await page.reload();
  const list = (await (
    await page.request.get("/api/orders?q=CERO-00")
  ).json()) as PaginatedOrdersResponse;
  expect(list.items[0]).toMatchObject({
    id: order.id,
    budgetVerificationState: "approved_verified",
    budgetTotalCop: 0,
    hasPendingBudgetRevision: false,
  });
  await expect(repair).toBeEnabled();
  await repair.press("Enter");
  await expect(page.locator(".ot-progress-label[data-state=active]")).toHaveText("Reparación");
  await page.getByRole("button", { name: "Tabla", exact: true }).click();
  await page.getByRole("button", { name: "Pasar a Listo para entregar" }).click();
  await page.getByRole("button", { name: "Marcar como entregada" }).click();
  await expect(page.locator(".ot-status")).toHaveText("Entregado");
  const confirmed = (await (
    await page.request.get(`/api/orders/${order.id}`)
  ).json()) as OrderDetail;
  expect(confirmed.statusHistory.slice(-3).map((event) => event.status)).toEqual([
    "in_repair",
    "ready",
    "delivered",
  ]);
});
