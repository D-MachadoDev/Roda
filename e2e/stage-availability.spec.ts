import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { OrderDetail, PaginatedOrdersResponse } from "@roda/shared";

const equipment = "Moto UX";
const filteredList = "/?q=Moto+UX";

async function seed(page: Page) {
  const auth = await page.request.post("/api/auth/register", {
    data: {
      workshopName: "Taller UX",
      email: `${crypto.randomUUID()}@example.test`,
      password: "clave-sintetica-segura",
    },
  });
  expect(auth.status()).toBe(201);
  const created = await page.request.post("/api/orders", {
    data: {
      customerName: "Cliente sintético",
      customerPhone: "3001234567",
      equipmentLabel: equipment,
      problemDescription: "Revisión inicial",
      budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
    },
  });
  expect(created.status()).toBe(201);
  return (await created.json()) as OrderDetail;
}

async function capture(page: Page, name: string) {
  const output = process.env.RODA_UX_PROOF;
  if (!output) return;
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: join(output, `${name}.png`), animations: "disabled" });
}

for (const width of [1440, 390]) {
  test(`keeps the zero-budget approval path open at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const order = await seed(page);
    const statuses: string[] = [];
    const navigations: string[] = [];
    const endpoint = `**/api/orders/${order.id}/status`;
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().endsWith(`/${order.id}/status`)) {
        statuses.push(request.postDataJSON().status);
      }
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        navigations.push(new URL(request.url()).pathname);
      }
    });

    await page.goto(filteredList);
    const diagnosis = page.getByRole("button", { name: "Iniciar diagnóstico" });
    await expect(diagnosis).toBeEnabled();
    const started = page.waitForResponse(endpoint);
    if (width === 390) await diagnosis.press("Enter");
    else await diagnosis.click();
    expect((await started).status()).toBe(200);

    const cardStage = page.getByRole("combobox", { name: /Estado de OT-/ });
    await expect(cardStage).toHaveValue("diagnosing");
    for (const target of ["in_repair", "ready", "delivered"]) {
      await expect(cardStage.locator(`option[value="${target}"]`)).toBeDisabled();
    }
    await expect(cardStage.locator('option[value="awaiting_approval"]')).toBeEnabled();
    await expect(page.getByRole("button", { name: "Pedir aprobación" })).toBeEnabled();
    const requirement = page.getByText("¿Qué se necesita para entregar?", { exact: true });
    const reason = page.getByText(/presupuesto vigente requiere aprobación/);
    await expect(reason).toBeHidden();
    await requirement.press("Enter");
    await expect(reason).toBeVisible();
    await expect(cardStage.locator('option[value="delivered"]')).toBeDisabled();
    await requirement.press("Space");
    await expect(requirement).toBeFocused();
    await expect(reason).toBeHidden();
    await capture(page, `tarjetas-diagnostico-${width}`);

    if (width === 390) {
      await page.getByRole("button", { name: /Filtros y vista/ }).click();
    }
    await page.getByRole("button", { name: "Tabla", exact: true }).press("Enter");
    expect((await page.getByRole("row").first().boundingBox())?.height).toBeLessThan(90);
    const requestApproval = page.getByRole("button", { name: "Pedir aprobación" });
    await expect(requestApproval).toBeEnabled();
    const requested = page.waitForResponse(endpoint);
    if (width === 390) await requestApproval.click();
    else await requestApproval.press("Enter");
    expect((await requested).status()).toBe(200);

    const repair = page.getByRole("button", { name: "Pasar a En reparación" });
    await expect(repair).toBeDisabled();
    await repair.evaluate((element) => (element as HTMLButtonElement).click());
    const share = page.getByRole("link", { name: "Compartir presupuesto por WhatsApp" });
    await expect(share).toHaveAttribute("href", new RegExp(order.publicToken));
    await expect(repair).toHaveAccessibleDescription(/requiere aprobación/);
    await share.scrollIntoViewIfNeeded();
    await capture(page, `tabla-aprobacion-${width}`);
    expect(statuses).toEqual(["diagnosing", "awaiting_approval"]);
    expect(navigations).toEqual(["/"]);
    await expect(page).toHaveURL(filteredList);

    const open = page.getByRole("button", { name: /Ver detalle/ });
    await open.press("Enter");
    await expect(page).toHaveURL(`/ordenes/${order.id}?q=Moto+UX`);
    const detailStage = page.getByLabel("Etapa de la orden");
    await expect(detailStage).toHaveValue("awaiting_approval");
    await expect(detailStage.locator('option[value="in_repair"]')).toBeDisabled();
    await expect(detailStage.locator('option[value="diagnosing"]')).toBeEnabled();
    await expect(page.getByRole("button", { name: "Guardar nota" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Ir a compartir presupuesto" })).toHaveAttribute(
      "href",
      "#compartir-presupuesto",
    );
    expect(statuses).toEqual(["diagnosing", "awaiting_approval"]);
    expect(navigations).toEqual(["/"]);
    await detailStage.scrollIntoViewIfNeeded();
    await capture(page, `detalle-aprobacion-${width}`);
  });
}

test("a stale list reconciles the real rejection without leaving the filtered list", async ({
  page,
}) => {
  const order = await seed(page);
  const endpoint = `**/api/orders/${order.id}/status`;
  expect(
    (
      await page.request.patch(`/api/orders/${order.id}/status`, {
        data: {
          status: "awaiting_approval",
          expectedVersion: order.version,
          clientRequestId: crypto.randomUUID(),
        },
      })
    ).status(),
  ).toBe(200);
  await page.route("**/api/orders?*", async (route) => {
    const response = await route.fetch();
    const payload = (await response.json()) as PaginatedOrdersResponse;
    const items = payload.items.map((item) => ({
      ...item,
      budgetVerificationState: "approved_verified",
    }));
    await route.fulfill({ response, json: { ...payload, items } });
  });
  await page.goto(filteredList);
  const repair = page.getByRole("button", { name: "Pasar a En reparación" });
  await expect(repair).toBeEnabled();
  const denied = page.waitForResponse(endpoint);
  await repair.press("Enter");
  const response = await denied;
  expect(response.status()).toBe(409);
  const body = await response.json();
  expect(body.code).toBe("BUDGET_APPROVAL_REQUIRED");
  expect(body.currentOrder.status).toBe("awaiting_approval");
  const alert = page.getByRole("alert").filter({ hasText: "aprobación verificada" });
  await expect(alert).toBeFocused();
  await expect(repair).toBeDisabled();
  await expect(page).toHaveURL(filteredList);
  await expect(page.locator(".ot-progress-label[data-state=active]")).toHaveText("Aprobar");
});
