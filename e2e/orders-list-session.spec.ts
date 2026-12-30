import { expect, test } from "@playwright/test";

test("revalidates the workshop before showing orders after another tab changes the session", async ({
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
        email: `${equipmentLabel.replaceAll(" ", "-")}@demo.test`,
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
  await page.goto("/?q=Alfa&pageSize=2");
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

  // Hold session revalidation open to inspect the boundary before the new workshop mounts.
  const meStarted = Promise.withResolvers<void>();
  const releaseMe = Promise.withResolvers<void>();
  await page.route("**/api/auth/me", async (route) => {
    meStarted.resolve();
    await releaseMe.promise;
    await route.continue();
  });

  const search = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/orders" && url.searchParams.get("q") === "Beta";
  });
  await page.getByLabel("Buscar orden").fill("Beta");
  await page.getByRole("button", { name: "Buscar" }).click();

  try {
    const rejected = await search;
    const body = await rejected.json();
    expect(
      rejected.status(),
      JSON.stringify(body.items?.map((item: { equipmentLabel: string }) => item.equipmentLabel)),
    ).toBe(403);
    expect(rejected.request().headers()["x-expected-workshop-id"]).toBe(workshopA);
    expect(body).toEqual({ message: "Cambió el taller de la sesión." });
    await meStarted.promise;
    await expect(alfa).toHaveCount(0);
    await expect(beta).toHaveCount(0);
  } finally {
    releaseMe.resolve();
  }

  const notice = page.getByRole("alert").filter({ hasText: "Cambió el taller de la sesión" });
  await expect(notice).toBeFocused();
  await expect(page.getByText("Taller Cruce B")).toBeVisible();
  await expect(beta).toBeVisible();
  await expect(alfa).toHaveCount(0);
  await expect(page.getByLabel("Buscar orden")).toHaveValue("");
  await expect(page).toHaveURL((url) => url.search === "");
  const session = await page.request.get("/api/auth/me");
  expect((await session.json()).workshop.id).toBe(workshopB);

  await page.goBack();
  await expect(page).toHaveURL((url) => url.search === "");
  await expect(page.getByLabel("Buscar orden")).toHaveValue("");
  await expect(beta).toBeVisible();
  await expect(alfa).toHaveCount(0);
});
