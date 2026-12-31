import { expect, type Page, test } from "@playwright/test";

async function registerWorkshop(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill(name);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
  await expect(page.getByText(`Registraste ${name} en Roda.`)).toBeVisible();
}

async function loginWorkshop(page: Page, email: string) {
  const loginButton = page.getByRole("button", { name: "Entrar", exact: true });
  if (await loginButton.isVisible()) {
    await loginButton.click();
  }
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
}

async function fillValidOrder(page: Page, customerName = "Cliente 403") {
  await page.getByLabel("Nombre del cliente").fill(customerName);
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3001234567");
  await page.getByLabel("Equipo o vehículo").fill("Laptop Prueba 403");
  await page.getByLabel("Problema reportado").fill("No enciende tras cambio de taller.");
  await page.getByLabel("Descripción").fill("Revisión general");
  await page.getByLabel("Precio unitario (COP)").fill("25000");
}

async function readPendingKeys(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const out: Record<string, string> = {};
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith("roda:pending-order-attempt:")) {
        out[k] = window.sessionStorage.getItem(k) ?? "";
      }
    }
    return out;
  });
}

test("403 initial PUT on workshop switch clears new marker, revalidates /me, announces with focus, and creates zero orders", async ({
  context,
}) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  // Tab 1 registers Workshop A and opens Nueva orden via keyboard
  await pageA.goto("/");
  await registerWorkshop(pageA, "Taller Switch A", "switch-a@demo.test");
  const meA = (await (await pageA.request.get("/api/auth/me")).json()) as {
    workshop: { id: string };
  };
  const workshopAId = meA.workshop.id;

  const newOrderBtn = pageA.getByRole("button", { name: /^(\+ Nueva|Crear) orden$/ });
  await newOrderBtn.focus();
  await pageA.keyboard.press("Enter");
  await expect(pageA.getByRole("heading", { name: "Nueva orden de reparación" })).toBeVisible();

  // Focus must land on Nueva orden heading or first field
  const activeTagAfterOpen = await pageA.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName}:${el.getAttribute("id") ?? el.textContent?.trim()}` : "none";
  });
  expect(
    activeTagAfterOpen === "H1:Nueva orden de reparación" ||
      activeTagAfterOpen.startsWith("INPUT:"),
  ).toBe(true);

  await fillValidOrder(pageA, "Borrador Secreto A");

  // Tab 2 switches session cookie to Workshop B
  await pageB.goto("/");
  await pageB.getByRole("button", { name: "Cerrar sesión" }).click();
  await registerWorkshop(pageB, "Taller Switch B", "switch-b@demo.test");

  // Tab 1 submits order -> server returns 403 before executing PUT
  const putPromise = pageA.waitForResponse(
    (res) => res.request().method() === "PUT" && res.url().includes("/api/orders/attempts/"),
  );
  await pageA.getByRole("button", { name: "Crear orden" }).click();
  const putRes = await putPromise;
  expect(putRes.status()).toBe(403);

  // Tab 1 must NOT get stuck in pending; must revalidate /me, announce change with focus, and show B
  await expect(pageA.getByRole("alert")).toContainText("Cambió el taller de la sesión");
  await expect(pageA.getByText("Taller Switch B")).toBeVisible();
  await expect(pageA.getByText("Borrador Secreto A")).toHaveCount(0);
  await expect(pageA.getByRole("alert")).toBeFocused();

  // No orphan marker left for A
  const keys = await readPendingKeys(pageA);
  expect(keys[`roda:pending-order-attempt:${workshopAId}`]).toBeUndefined();

  // Zero orders created in Workshop B or A
  const ordersB = (await (await pageB.request.get("/api/orders")).json()) as { total: number };
  expect(ordersB.total).toBe(0);

  await pageA.close();
  await pageB.close();
});

test("403 preserves prior uncertain marker for Workshop A, isolates from B, and recovers after returning to A", async ({
  context,
}) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  await pageA.goto("/");
  await registerWorkshop(pageA, "Taller Previo A", "previo-a@demo.test");
  const meA = (await (await pageA.request.get("/api/auth/me")).json()) as {
    workshop: { id: string };
  };
  const workshopAId = meA.workshop.id;

  await pageA.getByRole("button", { name: /^(\+ Nueva|Crear) orden$/ }).click();
  await fillValidOrder(pageA, "Cliente Previo A");

  // First PUT succeeds on server, but response is aborted in browser -> uncertain marker for A
  await pageA.route("**/api/orders/attempts/**", async (route) => {
    if (route.request().method() === "PUT") {
      await route.fetch();
      await route.abort("connectionreset");
      return;
    }
    await route.continue();
  });
  await pageA.getByRole("button", { name: "Crear orden" }).click();
  await expect(pageA.getByText(/No se confirmó el guardado/)).toBeVisible();
  await pageA.unroute("**/api/orders/attempts/**");

  // Verify A has a stored key
  const keysBeforeSwitch = await readPendingKeys(pageA);
  const storedKeyA = keysBeforeSwitch[`roda:pending-order-attempt:${workshopAId}`];
  expect(storedKeyA).toBeTruthy();

  // Tab 2 switches session cookie to Workshop B
  await pageB.goto("/");
  await pageB.getByRole("button", { name: "Cerrar sesión" }).click();
  await registerWorkshop(pageB, "Taller Previo B", "previo-b@demo.test");

  const orderB = await pageB.request.post("/api/orders", {
    data: {
      customerName: "Cliente del taller B",
      customerPhone: "3001234567",
      equipmentLabel: "Monitor del taller B",
      problemDescription: "El monitor dejó de encender.",
      budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
    },
  });
  expect(orderB.status()).toBe(201);

  // Tab 1 clicks Comprobar orden -> server returns 403
  const getPromise = pageA.waitForResponse(
    (res) => res.request().method() === "GET" && res.url().includes("/api/orders/attempts/"),
  );
  await pageA.getByRole("button", { name: "Comprobar orden" }).click();
  expect((await getPromise).status()).toBe(403);

  // Tab 1 switches to B cleanly with announcement, does NOT show A's key/button
  await expect(pageA.getByRole("alert")).toContainText("Cambió el taller de la sesión");
  await expect(pageA.getByText("Taller Previo B")).toBeVisible();
  await expect(pageA.getByRole("button", { name: "Comprobar orden" })).toHaveCount(0);

  await expect(pageA.getByRole("heading", { name: "Monitor del taller B" })).toBeVisible();
  await expect(pageA.getByText("Cliente Previo A")).toHaveCount(0);
  await expect(pageA.getByRole("alert")).toBeFocused();

  // Prior uncertain marker for A MUST still be preserved in sessionStorage
  const keysAfterSwitch = await readPendingKeys(pageA);
  expect(keysAfterSwitch[`roda:pending-order-attempt:${workshopAId}`]).toBe(storedKeyA);

  // Switch back to A -> recovers the real saved order!
  await pageA.getByRole("button", { name: "Cerrar sesión" }).click();
  await loginWorkshop(pageA, "previo-a@demo.test");
  await expect(pageA.getByRole("button", { name: "Comprobar orden" })).toBeVisible();
  await pageA.getByRole("button", { name: "Comprobar orden" }).click();
  await expect(pageA.getByText(/registrada para Cliente Previo A/)).toBeVisible();

  // Marker cleared after recovery
  const keysFinal = await readPendingKeys(pageA);
  expect(keysFinal[`roda:pending-order-attempt:${workshopAId}`]).toBeUndefined();

  await pageA.close();
  await pageB.close();
});

test("focus lands on Nueva orden heading or first field when re-entering after 404", async ({
  page,
}) => {
  await page.goto("/");
  await registerWorkshop(page, "Taller Foco", "foco@demo.test");

  await page.getByRole("button", { name: /^(\+ Nueva|Crear) orden$/ }).click();
  await fillValidOrder(page, "Cliente Foco");

  // Abort PUT without hitting server
  await page.route("**/api/orders/attempts/**", async (route) => {
    if (route.request().method() === "PUT") {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Crear orden" }).click();
  await expect(page.getByText(/No se confirmó el guardado/)).toBeVisible();
  await page.unroute("**/api/orders/attempts/**");

  await page.reload();
  await page.getByRole("button", { name: "Comprobar orden" }).click();
  const reenterBtn = page.getByRole("button", { name: "Volver a ingresar los datos" });
  await expect(reenterBtn).toBeVisible();

  await reenterBtn.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Nueva orden de reparación" })).toBeVisible();

  const activeAfterReenter = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName}:${el.getAttribute("id") ?? el.textContent?.trim()}` : "none";
  });
  expect(
    activeAfterReenter === "H1:Nueva orden de reparación" ||
      activeAfterReenter.startsWith("INPUT:"),
  ).toBe(true);

  // Typing in another field must not lose focus
  const phoneInput = page.getByLabel("Teléfono / WhatsApp del cliente");
  await phoneInput.focus();
  await page.keyboard.type("3009998877");
  await expect(phoneInput).toBeFocused();
});
