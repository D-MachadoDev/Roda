import { expect, test } from "@playwright/test";

test("resumes after reload on 404 with same key, resolves late 409 honestly, isolates A->B->A sessions, and deduplicates lost 201 and double clicks", async ({
  page,
}) => {
  await page.goto("/");

  // Register Workshop A
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller A");
  await page.getByLabel("Correo electrónico").fill("a@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
  await expect(page.getByText("Registraste Taller A en Roda.")).toBeVisible();

  const wsA = (
    (await (await page.request.get("/api/auth/me")).json()) as {
      workshop: { id: string };
    }
  ).workshop;

  // --- Scenario 1: Double click sends only 1 PUT + PUT never sent + reload + GET 404 + Volver a ingresar los datos + late 409 ---
  await page.getByRole("button", { name: /^(\+ Nueva|Crear) orden$/ }).click();
  await page.getByLabel("Nombre del cliente").fill("Laura Original");
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3001234567");
  await page.getByLabel("Equipo o vehículo").fill("Bicicleta gravel");
  await page.getByLabel("Problema reportado").fill("Freno delantero roza con el disco.");
  await page.getByLabel("Descripción").fill("Alineación de pinza");
  await page.getByLabel("Precio unitario (COP)").fill("0");

  let firstPutUrl = "";
  let firstPutPayload: unknown = null;
  let firstPutCount = 0;

  await page.route("**/api/orders/attempts/*", async (route) => {
    if (route.request().method() === "PUT") {
      firstPutCount += 1;
      firstPutUrl = route.request().url();
      firstPutPayload = route.request().postDataJSON();
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "Crear orden" }).evaluate((btn) => {
    (btn as HTMLButtonElement).click();
    (btn as HTMLButtonElement).click();
  });

  await expect(
    page.getByText(
      "No se confirmó el guardado. Comprueba si la orden se creó antes de volver a enviarla.",
    ),
  ).toBeVisible();
  expect(firstPutCount).toBe(1);
  const firstKey = firstPutUrl.split("/").pop() ?? "";

  // Reload with NO server write yet -> GET 404 -> offers "Volver a ingresar los datos"
  await page.unroute("**/api/orders/attempts/*");
  await page.reload();
  await page.getByRole("button", { name: "Comprobar orden" }).click();
  await expect(
    page.getByText(
      "Aún no vemos la orden anterior, pero el envío podría llegar tarde. Puedes volver a comprobar o volver a ingresar los datos con el mismo intento.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Volver a ingresar los datos" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Nueva orden de reparación" }),
  ).toBeVisible();

  // Simulate late arrival of the FIRST PUT with original data
  const lateOriginalRes = await page.request.put(firstPutUrl, {
    headers: { "X-Expected-Workshop-Id": wsA.id },
    data: firstPutPayload,
  });
  expect(lateOriginalRes.status()).toBe(201);
  const lateOriginal = (await lateOriginalRes.json()) as { id: string };

  // Re-enter DIFFERENT data -> UI must send SAME key, receive 409, fetch GET, and show Laura Original honestly
  let reenterKey = "";
  let reenterStatus = 0;
  await page.route("**/api/orders/attempts/*", async (route) => {
    if (route.request().method() === "PUT") {
      reenterKey = route.request().url().split("/").pop() ?? "";
      const upstream = await route.fetch();
      reenterStatus = upstream.status();
      await route.fulfill({ response: upstream });
      return;
    }
    await route.continue();
  });

  await page.getByLabel("Nombre del cliente").fill("Laura Editada");
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3001234567");
  await page.getByLabel("Equipo o vehículo").fill("Bicicleta gravel");
  await page.getByLabel("Problema reportado").fill("Freno delantero roza y suena fuerte.");
  await page.getByLabel("Descripción").fill("Cambio de pastillas");
  await page.getByLabel("Precio unitario (COP)").fill("15000");
  await page.getByRole("button", { name: "Crear orden" }).click();

  await expect(page.getByText("No se aplicaron tus cambios nuevos.")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Orden registrada" })
      .getByText(lateOriginal.id, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Laura Original")).toBeVisible();
  await expect(page.getByText("$ 0 COP")).toBeVisible();
  expect(reenterKey).toBe(firstKey);
  expect(reenterStatus).toBe(409);

  // Confirm only 1 order in DB and sessionStorage cleared
  const countAfterConflict = (await (await page.request.get("/api/orders")).json()) as {
    total: number;
  };
  expect(countAfterConflict.total).toBe(1);
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);

  // --- Scenario 2: Lost 201 + logout/login A -> B -> A in the same tab ---
  await page.unroute("**/api/orders/attempts/*");
  await page.getByRole("main").getByRole("button", { name: "Nueva orden", exact: true }).click();
  await page.getByLabel("Nombre del cliente").fill("Daniel Ruiz");
  await page.getByLabel("Teléfono / WhatsApp del cliente").fill("3109876543");
  await page.getByLabel("Equipo o vehículo").fill("Portátil oficina");
  await page.getByLabel("Problema reportado").fill("No enciende después de caída.");
  await page.getByLabel("Descripción").fill("Revisión placa madre");
  await page.getByLabel("Cantidad").fill("2");
  await page.getByLabel("Precio unitario (COP)").fill("25000");

  let secondOrderId = "";
  let secondAttemptKey = "";
  await page.route("**/api/orders/attempts/*", async (route) => {
    if (route.request().method() === "PUT") {
      secondAttemptKey = route.request().url().split("/").pop() ?? "";
      const upstream = await route.fetch();
      expect(upstream.status()).toBe(201);
      secondOrderId = ((await upstream.json()) as { id: string }).id;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "Crear orden" }).click();
  await expect(
    page.getByText(
      "No se confirmó el guardado. Comprueba si la orden se creó antes de volver a enviarla.",
    ),
  ).toBeVisible();
  expect(secondAttemptKey).not.toBe(firstKey);

  // Reload to return to workshop screen, then logout A
  await page.unroute("**/api/orders/attempts/*");
  await page.reload();
  await expect(
    page.getByText(
      "Hay un envío de orden sin confirmar en esta pestaña. Compruébalo antes de crear otra orden.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();

  // Key for A MUST still be preserved in sessionStorage (and NO customer/budget PII)
  const storedAfterLogout = await page.evaluate(() => ({
    entries: Object.entries(window.sessionStorage),
    localLen: window.localStorage.length,
  }));
  expect(storedAfterLogout.localLen).toBe(0);
  expect(storedAfterLogout.entries).toEqual([
    [`roda:pending-order-attempt:${wsA.id}`, secondAttemptKey],
  ]);

  // Register Workshop B -> must NOT see A's pending key
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller B");
  await page.getByLabel("Correo electrónico").fill("b@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
  await expect(page.getByText("Registraste Taller B en Roda.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear orden", exact: true })).toBeVisible();
  await expect(page.getByText("Hay un envío de orden sin confirmar")).toHaveCount(0);

  // Logout B and log back in as A -> A still sees its pending key and recovers Daniel Ruiz
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByLabel("Correo electrónico").fill("a@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await expect(
    page.getByText(
      "Hay un envío de orden sin confirmar en esta pestaña. Compruébalo antes de crear otra orden.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Comprobar orden" }).click();
  await expect(
    page
      .getByRole("region", { name: "Orden registrada" })
      .getByText(secondOrderId, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Daniel Ruiz")).toBeVisible();
  await expect(page.getByText("$ 50.000 COP")).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);

  const countA = (await (await page.request.get("/api/orders")).json()) as { total: number };
  expect(countA.total).toBe(2);
});
