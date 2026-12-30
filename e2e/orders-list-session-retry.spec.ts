import { expect, test } from "@playwright/test";

test("discards old filters after failed session verification, Back and Retry", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await page.goto("/");
  const order = {
    customerName: "Cliente sesión",
    customerPhone: "3001234567",
    problemDescription: "No enciende después de una descarga eléctrica.",
    budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
  };

  async function seed(tab: typeof page, workshopName: string, equipmentLabel: string) {
    const registration = await tab.request.post("/api/auth/register", {
      data: {
        workshopName,
        email: `retry-${equipmentLabel.replaceAll(" ", "-")}@demo.test`,
        password: "clave-sintetica-segura",
      },
    });
    expect(registration.status()).toBe(201);
    const { workshop } = await registration.json();
    const created = await tab.request.post("/api/orders", { data: { ...order, equipmentLabel } });
    expect(created.status()).toBe(201);
    return workshop.id as string;
  }

  const workshopA = await seed(page, "Taller Cruce A", "Equipo exclusivo Alfa");
  await page.goto("/");
  await page.getByLabel("Buscar orden").fill("Alfa");
  await page.getByRole("button", { name: "Buscar" }).click();
  const alfa = page.getByRole("heading", { name: "Equipo exclusivo Alfa" });
  const beta = page.getByRole("heading", { name: "Equipo exclusivo Beta" });
  await expect(alfa).toBeVisible();

  await other.goto("/");
  expect((await other.request.post("/api/auth/logout")).status()).toBe(200);
  const workshopB = await seed(other, "Taller Cruce B", "Equipo exclusivo Beta");
  await other.reload();
  await expect(other.getByRole("heading", { name: "Equipo exclusivo Beta" })).toBeVisible();
  const legacy = await other.request.get("/api/orders");
  expect(legacy.status()).toBe(200);
  expect((await legacy.json()).items).toMatchObject([{ equipmentLabel: "Equipo exclusivo Beta" }]);

  await page.route(
    "**/api/auth/me",
    (route) => route.fulfill({ status: 500, json: { message: "Error temporal" } }),
    { times: 1 },
  );
  const rejected = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/orders" && response.status() === 403,
  );
  await page.getByLabel("Buscar orden").fill("Beta");
  await page.getByRole("button", { name: "Buscar" }).click();
  expect((await rejected).request().headers()["x-expected-workshop-id"]).toBe(workshopA);
  await expect(page.getByText("No pudimos verificar tu sesión.")).toBeVisible();
  await expect(alfa).toHaveCount(0);
  await expect(beta).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/q=Alfa/);
  const filtersSentForB: (string | null)[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname === "/api/orders" &&
      request.headers()["x-expected-workshop-id"] === workshopB
    ) {
      filtersSentForB.push(url.searchParams.get("q"));
    }
  });
  const listed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/orders" &&
      response.request().headers()["x-expected-workshop-id"] === workshopB,
  );
  await page.getByRole("button", { name: "Reintentar" }).click();
  expect((await listed).status()).toBe(200);
  expect(filtersSentForB).toEqual([null]);
  await expect(page.getByRole("alert").filter({ hasText: "Cambió el taller" })).toBeFocused();
  await expect(page).toHaveURL((url) => url.search === "");
  await expect(page.getByLabel("Buscar orden")).toHaveValue("");
  await expect(beta).toBeVisible();
  await expect(alfa).toHaveCount(0);
  expect(filtersSentForB).toEqual([null]);
});
