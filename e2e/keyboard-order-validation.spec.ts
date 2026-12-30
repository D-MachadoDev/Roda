import { randomUUID } from "node:crypto";
import { expect, type Locator, test } from "@playwright/test";
import type { CreateOrderInput, OrderDetail, PaginatedOrdersResponse } from "@roda/shared";

test("registers, validates and saves a zero-COP order using the keyboard", async ({
  page,
  browser,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const workshopName = `Taller Teclado ${suffix}`;
  const equipmentLabel = `Bicicleta teclado ${suffix}`;
  const customerName = `Cliente Teclado ${suffix}`;
  const invalidOrder = {
    customerName: "X",
    customerPhone: "3000000128",
    equipmentLabel,
    problemDescription: "El freno delantero roza con el disco.",
    budgetItems: [{ description: "Diagnóstico sin costo", quantity: 1, unitPriceCop: 0 }],
  } satisfies CreateOrderInput;
  const note = `Revisar alineación de la pinza ${suffix}.`;
  const nameError = "El nombre del cliente debe tener al menos 2 caracteres.";
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const key = (input: string) => page.keyboard.press(input);

  async function reach(target: Locator, direction: "Tab" | "Shift+Tab" = "Tab") {
    await expect(target).toBeVisible();
    for (let step = 0; step < 24; step += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) break;
      await key(direction);
    }
    await expect(target).toBeFocused();
  }

  async function activate(target: Locator, direction?: "Shift+Tab") {
    await reach(target, direction);
    await key("Enter");
  }

  async function type(label: string, value: string) {
    await reach(field(label));
    await key("Control+a");
    await page.keyboard.insertText(value);
  }

  async function listOrders() {
    const response = await page.request.get("/api/orders");
    expect(response.status()).toBe(200);
    return (await response.json()) as PaginatedOrdersResponse;
  }

  await page.goto("/");
  await expect(button("Entrar")).toHaveAttribute("aria-pressed", "true");
  await reach(button("Crear cuenta"));
  await key("Shift+Tab");
  await expect(button("Entrar")).toBeFocused();
  await key("Tab");
  await expect(button("Crear cuenta")).toBeFocused();
  await key("Enter");
  await expect(button("Crear cuenta")).toHaveAttribute("aria-pressed", "true");
  await type("Nombre del taller", workshopName);
  await type("Correo electrónico", `teclado-${suffix}@demo.test`);
  await type("Contraseña", "clave-sintetica-teclado");
  await activate(button("Registrar taller"));
  await expect(page.getByText(`Registraste ${workshopName} en Roda.`)).toBeFocused();

  const initialOrders = await listOrders();
  expect(initialOrders.total).toBe(0);
  expect(initialOrders.items).toEqual([]);

  const browserWrites: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/orders") && request.method() !== "GET") {
      browserWrites.push(request.method());
    }
  });

  await activate(button("Crear orden"));
  await expect(page.getByRole("heading", { name: "Nueva orden" })).toBeFocused();
  await type("Nombre del cliente", invalidOrder.customerName);
  await type("Celular del cliente", invalidOrder.customerPhone);
  await type("Equipo o vehículo", invalidOrder.equipmentLabel);
  await type("Problema reportado", invalidOrder.problemDescription);
  await type("Descripción", invalidOrder.budgetItems[0].description);
  await expect(field("Cantidad")).toHaveValue("1");
  await type("Precio unitario (COP)", String(invalidOrder.budgetItems[0].unitPriceCop));
  await expect(field("Precio unitario (COP)")).toHaveValue("0");
  await expect(page.getByText("$ 0 COP", { exact: true })).toBeVisible();
  await activate(button("Crear orden"));

  const nameInput = field("Nombre del cliente");
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveAttribute("aria-invalid", "true");
  await expect(nameInput).toHaveAccessibleDescription(nameError);
  const errorId = await nameInput.getAttribute("aria-describedby");
  const error = page.locator(`[id="${errorId}"]`);
  await expect(error).toBeVisible();
  const visibleError = await error.textContent();
  expect(visibleError).toBe(nameError);
  expect(browserWrites).toEqual([]);
  expect(await listOrders()).toEqual(initialOrders);

  const session = await page.request.get("/api/auth/me");
  expect(session.status()).toBe(200);
  const { workshop } = await session.json();
  const rejected = await page.request.put(`/api/orders/attempts/${randomUUID()}`, {
    headers: { "X-Expected-Workshop-Id": workshop.id },
    data: invalidOrder,
  });
  expect(rejected.status()).toBe(400);
  expect((await rejected.json()).fieldErrors).toEqual({ customerName: visibleError });
  expect(await listOrders()).toEqual(initialOrders);
  expect(browserWrites).toEqual([]);
  process.stdout.write(
    `validation: HTTP 400, UI/API message "${visibleError}", 0 UI writes, 0 orders\n`,
  );

  await type("Nombre del cliente", customerName);
  const createdResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname.startsWith("/api/orders/attempts/"),
  );
  await activate(button("Crear orden"));
  const created = await createdResponse;
  expect(created.status()).toBe(201);
  const order = (await created.json()) as OrderDetail;
  await expect(page.getByText(/Orden .* registrada para/)).toBeFocused();

  await activate(button("Volver al taller"));
  await type("Buscar orden", equipmentLabel);
  await activate(button("Buscar"));
  await expect(page).toHaveURL(/q=Bicicleta/);
  const openOrder = button(/Abrir orden.*Bicicleta teclado/);
  await activate(openOrder);
  await expect(page.getByRole("heading", { name: equipmentLabel })).toBeFocused();

  const detailPath = `/api/orders/${order.id}`;
  async function readOrder() {
    const response = await page.request.get(detailPath);
    expect(response.status()).toBe(200);
    return (await response.json()) as OrderDetail;
  }

  const previous = await readOrder();
  expect(previous).toMatchObject({
    customerName,
    equipmentLabel,
    status: "received",
    budgetTotalCop: 0,
    budgetItems: [{ ...invalidOrder.budgetItems[0], lineTotalCop: 0 }],
  });

  const received = page.getByRole("radio", { name: "Recibido", exact: true });
  const diagnosing = page.getByRole("radio", { name: "En diagnóstico", exact: true });
  await reach(received);
  await expect(received).toBeChecked();
  await key("ArrowRight");
  await expect(diagnosing).toBeFocused();
  await expect(diagnosing).toBeChecked();
  await type("Nota para el historial (opcional)", note);
  const savedResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname === `${detailPath}/status`,
  );
  await activate(button("Guardar cambio"));
  expect((await savedResponse).status()).toBe(200);
  await expect(page.getByRole("status")).toBeFocused();
  await expect(page.locator(".roda-history li").filter({ hasText: note })).toHaveCount(1);

  const saved = await readOrder();
  expect(saved).toMatchObject({ status: "diagnosing", budgetTotalCop: 0, customerName });
  expect(saved.version).toBe((previous.version ?? 0) + 1);
  expect(saved.statusHistory).toHaveLength(previous.statusHistory.length + 1);
  expect(saved.statusHistory.filter((event) => event.note === note)).toEqual([
    expect.objectContaining({ status: "diagnosing", note }),
  ]);
  expect(await listOrders()).toMatchObject({ total: 1, items: [{ id: order.id }] });
  expect(browserWrites).toEqual(["PUT", "PATCH"]);

  await activate(button("Volver al listado"), "Shift+Tab");
  await expect(openOrder).toBeFocused();
  await expect(page).toHaveURL(/q=Bicicleta/);
  process.stdout.write(
    `Chromium ${browser.version()}: 1 order, 0 COP, 1 new history entry, list focus restored\n`,
  );
});
