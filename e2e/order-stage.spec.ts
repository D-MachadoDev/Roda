import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { OrderDetail, UpdateOrderStatusInput } from "@roda/shared";

async function createOrder(page: Page, name: string) {
  const auth = await page.request.post("/api/auth/register", {
    data: {
      workshopName: "Taller Etapas",
      email: `${name}@demo.test`,
      password: "clave-sintetica-segura",
    },
  });
  expect(auth.status()).toBe(201);
  const created = await page.request.post("/api/orders", {
    data: {
      customerName: "Cliente sintético",
      customerPhone: "3001234567",
      equipmentLabel: "Equipo de prueba",
      problemDescription: "El equipo no soporta carga.",
      budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
    },
  });
  expect(created.status()).toBe(201);
  return (await created.json()) as OrderDetail;
}

async function readOrder(page: Page, id: string) {
  const response = await page.request.get(`/api/orders/${id}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as OrderDetail;
}

function stageLabel(page: Page) {
  return page.locator(".ot-tracking-head .ot-status");
}

function history(page: Page) {
  return page.locator(".ot-timeline li");
}

function stageNote(page: Page) {
  return page.getByLabel("Nota para el historial");
}

async function captureStage(page: Page, name: string) {
  const output = process.env.RODA_NODE_PROOF;
  if (!output) return;
  mkdirSync(output, { recursive: true });
  await page.screenshot({
    path: join(output, `${name}.png`),
    animations: "disabled",
    fullPage: true,
  });
}

test("previews a pending history entry, withdraws it on 500 and saves once on retry", async ({
  page,
}) => {
  test.skip(
    process.env.ALLOW_SIMULATED_ERRORS !== "true",
    "El 500 preescritura requiere ALLOW_SIMULATED_ERRORS=true en el servidor local.",
  );
  const order = await createOrder(page, "stage-rollback");
  const endpoint = `**/api/orders/${order.id}/status`;
  const observed = Promise.withResolvers<UpdateOrderStatusInput>();
  const release = Promise.withResolvers<void>();
  let calls = 0;
  await page.route(endpoint, async (route) => {
    calls += 1;
    observed.resolve(route.request().postDataJSON());
    const response = await route.fetch({
      headers: { ...route.request().headers(), "x-simulate-error": "500" },
    });
    try {
      expect(response.status()).toBe(500);
      expect((await response.json()).code).toBe("ORDER_STATUS_SIMULATED_FAILURE");
      await release.promise;
      await route.fulfill({ response });
    } finally {
      await response.dispose();
    }
  });

  await page.goto(`/ordenes/${order.id}`);
  await expect(page.getByRole("heading", { name: "Actualizar estado" })).toBeVisible();
  await expect(
    page.getByLabel("Etapa de la orden").getByRole("option", { name: "En reparación" }),
  ).toBeDisabled();
  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  await stageNote(page).fill("x".repeat(501));
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(stageNote(page)).toHaveAttribute("aria-invalid", "true");
  expect(calls).toBe(0);
  await stageNote(page).fill("Revisar el adaptador.");
  await expect(stageLabel(page)).toHaveText("Recibido");
  await page.getByRole("button", { name: "Guardar cambio" }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });

  try {
    const input = await observed.promise;
    expect(input.expectedVersion).toBe(order.version);
    expect(input.clientRequestId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
    );
    await expect(stageLabel(page)).toHaveText("Recibido");
    await expect(page.getByText("Por confirmar: En diagnóstico", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardando…" })).toBeDisabled();
    await expect(history(page).filter({ hasText: "Revisar el adaptador." })).toContainText(
      "Pendiente de confirmar",
    );
    await expect(history(page)).toHaveCount(2);
    expect(calls).toBe(1);
    await captureStage(page, "historial-pendiente");
  } finally {
    release.resolve();
  }

  await expect(page.getByRole("alert")).toContainText("No se guardó el cambio");
  await expect(stageLabel(page)).toHaveText("Recibido");
  await expect(page.getByLabel("Etapa de la orden")).toHaveValue("received");
  await expect(stageNote(page)).toHaveValue("Revisar el adaptador.");
  await expect(history(page).filter({ hasText: "Revisar el adaptador." })).toHaveCount(0);
  const before = await readOrder(page, order.id);
  expect(before.status).toBe(order.status);
  expect(before.version).toBe(order.version);
  expect(before.statusHistory).toEqual(order.statusHistory);
  await captureStage(page, "historial-restaurado");

  await page.unroute(endpoint);
  const confirm = Promise.withResolvers<void>();
  await page.route(endpoint, async (route) => {
    const response = await route.fetch();
    try {
      expect(response.status()).toBe(200);
      await confirm.promise;
      await route.fulfill({ response });
    } finally {
      await response.dispose();
    }
  });
  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  const entry = history(page).filter({ hasText: "Revisar el adaptador." });
  try {
    await expect(entry).toContainText("Pendiente de confirmar");
    await expect(entry).toHaveCount(1);
    await expect(stageLabel(page)).toHaveText("Recibido");
  } finally {
    confirm.resolve();
  }
  await expect(page.getByRole("status")).toContainText("Cambios guardados");
  await expect(entry).toHaveCount(1);
  await expect(entry).not.toContainText("Pendiente de confirmar");
  await expect(stageNote(page)).toHaveValue("");
  const after = await readOrder(page, order.id);
  expect(after.status).toBe("diagnosing");
  expect(after.version).toBe(2);
  expect(after.statusHistory).toHaveLength(2);
  await captureStage(page, "historial-confirmado");
});

test("uses the server version on conflict and obeys the approval gate on a zero budget", async ({
  page,
}) => {
  const order = await createOrder(page, "stage-conflict");
  const detailEndpoint = `**/api/orders/${order.id}`;
  const patchPath = `/api/orders/${order.id}/status`;
  await page.goto(`/ordenes/${order.id}`);
  await expect(stageLabel(page)).toHaveText("Recibido");
  expect(
    (
      await page.request.patch(patchPath, {
        data: {
          status: "awaiting_approval",
          note: "Cambio de otra pestaña.",
          expectedVersion: order.version,
          clientRequestId: randomUUID(),
        },
      })
    ).status(),
  ).toBe(200);

  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  await stageNote(page).fill("Nota de esta pestaña.");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(page.getByRole("alert")).toContainText("La orden cambió en otra sesión");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(stageLabel(page)).toHaveText("Esperando aprobación");
  await expect(history(page).filter({ hasText: "Cambio de otra pestaña." })).toHaveCount(1);
  await expect(stageNote(page)).toHaveValue("Nota de esta pestaña.");

  // Present a stale approval in the browser. The unchanged D1 order still requires approval.
  await page.route(detailEndpoint, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), budgetVerificationState: "approved_verified" },
    });
  });
  await page.reload();
  await page.getByLabel("Etapa de la orden").selectOption("in_repair");
  await stageNote(page).fill("No debe guardarse hasta aprobación.");
  const denial = page.waitForResponse(`**${patchPath}`);
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  const rejected = await denial;
  expect(rejected.status()).toBe(409);
  expect((await rejected.json()).code).toBe("BUDGET_APPROVAL_REQUIRED");
  await expect(page.getByRole("alert")).toContainText("requiere aprobación");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(
    page.getByLabel("Etapa de la orden").getByRole("option", { name: "En reparación" }),
  ).toBeDisabled();
  await expect(stageLabel(page)).toHaveText("Esperando aprobación");
  await expect(stageNote(page)).toHaveValue("No debe guardarse hasta aprobación.");
  const after = await readOrder(page, order.id);
  expect(after.budgetTotalCop).toBe(0);
  expect(after.version).toBe(2);
  expect(after.statusHistory).toHaveLength(2);
});

async function storedStageAttempts(page: Page) {
  return page.evaluate(() =>
    Object.entries(sessionStorage)
      .filter(([key]) => key.startsWith("roda:pending-order-stage:"))
      .map(([, value]) => JSON.parse(value)),
  );
}

test("recovers a lost response without persisting or replacing its note", async ({ page }) => {
  const order = await createOrder(page, "stage-uncertain");
  const endpoint = `**/api/orders/${order.id}/status`;
  const attempts: UpdateOrderStatusInput[] = [];
  await page.route(endpoint, async (route) => {
    attempts.push(route.request().postDataJSON());
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    if (attempts.length === 1) {
      await response.dispose();
      await route.abort("connectionreset");
    } else {
      await route.fulfill({ response });
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: /Ver detalle/ }).click();
  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  await stageNote(page).fill("Nota única después de un corte.");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(page.getByRole("alert")).toContainText("No pudimos confirmar");
  await expect(stageLabel(page)).toHaveText("Recibido");
  await expect(stageNote(page)).toBeDisabled();
  expect((await readOrder(page, order.id)).statusHistory).toHaveLength(2);
  const [firstAttempt] = attempts;
  if (!firstAttempt) throw new Error("Missing original PATCH");
  const { note: originalNote, ...metadata } = firstAttempt;
  expect(originalNote).toBe("Nota única después de un corte.");
  expect(await storedStageAttempts(page)).toEqual([{ ...metadata, hasNote: true }]);
  await page.getByRole("button", { name: "Volver a órdenes" }).click();
  await page.getByRole("button", { name: /Ver detalle/ }).click();
  // A tab opened with the previous version is upgraded without restoring the legacy note.
  await page.evaluate((legacy) => {
    const key = Object.keys(sessionStorage).find((entry) =>
      entry.startsWith("roda:pending-order-stage:"),
    );
    if (!key) throw new Error("Missing stage marker");
    sessionStorage.setItem(key, JSON.stringify(legacy));
  }, firstAttempt);
  await page.reload();
  expect(await storedStageAttempts(page)).toEqual([{ ...metadata, hasNote: true }]);
  await expect(page.getByRole("alert")).toContainText("No pudimos confirmar");
  await expect(page.getByRole("button", { name: "Guardar nota" })).toBeDisabled();
  expect(attempts).toHaveLength(1);
  await expect(stageNote(page)).toHaveValue("");
  const resend = page.getByRole("button", { name: "Reenviar el mismo cambio" });
  await expect(resend).toBeDisabled();
  await stageNote(page).fill("Texto distinto reingresado.");
  expect(attempts).toHaveLength(1);
  await resend.click();
  await expect(page.getByRole("status")).toContainText("Intento resuelto");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual({ ...metadata, note: "Texto distinto reingresado." });
  await expect(history(page).filter({ hasText: originalNote })).toHaveCount(1);
  await expect(history(page).filter({ hasText: "Texto distinto reingresado." })).toHaveCount(0);
  expect(await storedStageAttempts(page)).toEqual([]);
  const after = await readOrder(page, order.id);
  expect(after.version).toBe(2);
  expect(after.statusHistory).toHaveLength(2);
});

test("an unchanged GET after a generic 500 keeps the same attempt after 401 and workshop switch", async ({
  page,
}) => {
  const order = await createOrder(page, "stage-late");
  const path = `/api/orders/${order.id}/status`;
  const endpoint = `**${path}`;
  const firstSent = Promise.withResolvers<UpdateOrderStatusInput>();
  await page.route(
    endpoint,
    async (route) => {
      firstSent.resolve(route.request().postDataJSON());
      await route.fulfill({ status: 500, json: { message: "Error del servidor" } });
    },
    { times: 1 },
  );

  await page.goto(`/ordenes/${order.id}`);
  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  await stageNote(page).fill("Nota privada del primer taller.");
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(page.getByRole("alert")).toContainText("No pudimos confirmar");
  const original = await firstSent.promise;
  await page.reload();
  await expect(stageLabel(page)).toHaveText("Recibido");
  await expect(page.getByRole("alert")).toContainText("No pudimos confirmar");
  expect((await readOrder(page, order.id)).statusHistory).toHaveLength(1);
  await expect(stageNote(page)).toHaveValue("");
  await stageNote(page).fill("Nota privada del primer taller.");

  // The browser stays on the old order while the session ends.
  expect((await page.request.post("/api/auth/logout")).status()).toBe(200);
  const expired = page.waitForResponse(endpoint);
  await page.getByRole("button", { name: "Reenviar el mismo cambio" }).click();
  expect((await expired).status()).toBe(401);
  await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
  await expect(stageNote(page)).toHaveCount(0);
  expect(await storedStageAttempts(page)).toEqual([
    {
      status: original.status,
      expectedVersion: original.expectedVersion,
      clientRequestId: original.clientRequestId,
      hasNote: true,
    },
  ]);

  await createOrder(page, "stage-other");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Orden no disponible" })).toBeVisible();
  await expect(stageNote(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reenviar el mismo cambio" })).toHaveCount(0);

  await page.request.post("/api/auth/logout");
  expect(
    (
      await page.request.post("/api/auth/login", {
        data: { email: "stage-late@demo.test", password: "clave-sintetica-segura" },
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await expect(stageNote(page)).toHaveValue("");
  await expect(page.getByRole("alert")).toContainText("No pudimos confirmar");
  await stageNote(page).fill("Nota privada del primer taller.");

  const resend = page.waitForRequest(endpoint);
  await page.getByRole("button", { name: "Reenviar el mismo cambio" }).click();
  expect((await resend).postDataJSON()).toEqual(original);
  await expect(page.getByRole("status")).toContainText("Intento resuelto");
  expect(await storedStageAttempts(page)).toEqual([]);

  // The original request finally reaches the server after the explicit retry.
  const late = await page.request.patch(path, { data: original });
  expect(late.status()).toBe(200);
  const after = await readOrder(page, order.id);
  expect(after.status).toBe("diagnosing");
  expect(after.version).toBe(2);
  expect(after.statusHistory).toHaveLength(2);
});

test("keeps only A's attempt when PATCH returns 404 after another tab signs in as B", async ({
  page,
  context,
}) => {
  const orderA = await createOrder(page, "stage-switch-a");
  await page.goto(`/ordenes/${orderA.id}?q=privado&page=2`);
  await page.getByLabel("Etapa de la orden").selectOption("diagnosing");
  const note = "Nota del taller A que no salió de memoria.";
  await stageNote(page).fill(note);

  const other = await context.newPage();
  expect((await other.request.post("/api/auth/logout")).status()).toBe(200);
  const orderB = await createOrder(other, "stage-switch-b");
  const patch = page.waitForResponse(`**/api/orders/${orderA.id}/status`);
  await page.getByRole("button", { name: "Guardar cambio" }).click();
  expect((await patch).status()).toBe(404);
  await expect(page.getByRole("alert").filter({ hasText: "Cambió el taller" })).toBeFocused();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar al panel" })).toHaveCount(0);
  await expect(stageNote(page)).toHaveCount(0);
  expect((await readOrder(other, orderB.id)).statusHistory).toEqual(orderB.statusHistory);
  expect(await storedStageAttempts(page)).toEqual([
    {
      clientRequestId: expect.any(String),
      expectedVersion: orderA.version,
      status: "diagnosing",
      hasNote: true,
    },
  ]);
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toContainEqual(
    expect.stringMatching(new RegExp(`^roda:pending-order-stage:.*:${orderA.id}$`)),
  );
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
  expect(JSON.stringify(await storedStageAttempts(page))).not.toContain(note);
});
