import { expect, test } from "@playwright/test";
import type { OrderDetail } from "@roda/shared";

for (const width of [1440, 390]) {
  test(`brand links stay within their area and the credit is accessible at ${width}px`, async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/recuperar-contrasena");
    const access = page.getByRole("link", { name: "Roda, inicio del acceso" });
    await access.focus();
    await expect(access).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeVisible();
    await expect(
      page.getByRole("contentinfo").getByRole("img", { name: "yellow heart" }),
    ).toBeAttached();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Recuperar contraseña" })).toBeVisible();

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
        equipmentLabel: "Moto UX",
        problemDescription: "Revisión inicial",
        budgetItems: [{ description: "Diagnóstico", quantity: 1, unitPriceCop: 0 }],
      },
    });
    expect(created.status()).toBe(201);
    const order = (await created.json()) as OrderDetail;
    const detail = `/ordenes/${order.id}?q=Moto+UX`;
    await page.goto(detail);
    const workshop = page.getByRole("link", { name: "Roda, inicio del taller" });
    if (width === 390) await workshop.click();
    else await workshop.press("Enter");
    await expect(page).toHaveURL("/?q=Moto+UX");
    await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
    await expect(page.getByRole("contentinfo").getByText("Developed with")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(detail);

    const publicContext = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      viewport: { width, height: 900 },
    });
    try {
      const customer = await publicContext.newPage();
      const privateRequests: string[] = [];
      customer.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path === "/" || path.startsWith("/api/auth") || path.startsWith("/api/orders"))
          privateRequests.push(path);
      });
      const tracking = `/seguimiento/${order.publicToken}`;
      await customer.goto(tracking);
      await expect(customer.getByTestId("public-order-code")).toHaveText(order.id);
      const publicHome = customer.getByRole("link", { name: "Roda, inicio del seguimiento" });
      await publicHome.focus();
      await expect(publicHome).toBeFocused();
      await customer.keyboard.press("Enter");
      await expect(customer).toHaveURL(`${tracking}#seguimiento-principal`);
      await expect(customer.getByRole("main")).toBeFocused();
      await expect(customer.getByRole("contentinfo").getByText("Developed with")).toBeVisible();
      await customer.goBack();
      await expect(customer).toHaveURL(tracking);
      await expect(customer.getByTestId("public-order-code")).toHaveText(order.id);
      expect(privateRequests).toEqual([]);
    } finally {
      await publicContext.close();
    }
  });
}

test("password recovery title and skip link fit on mobile with larger text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto("/recuperar-contrasena");
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const heading = page.getByRole("heading", { name: "Recuperar contraseña" });
  const theme = page.getByLabel("Tema");
  await expect(heading).toBeVisible();
  const headingBox = await heading.boundingBox();
  const themeBox = await theme.boundingBox();
  if (!headingBox || !themeBox) throw new Error("Missing access heading or theme selector");
  expect(headingBox.width).toBeGreaterThan(headingBox.height);
  expect(themeBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);

  const skip = page.getByRole("link", { name: "Saltar al contenido principal" });
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
