import { expect, test } from "@playwright/test";

for (const leave of [true, false]) {
  test(
    leave
      ? "late photo 403 leaves workshop B visible"
      : "current photo 403 requires signing in again",
    async ({ page }) => {
      const password = "clave-sintetica-segura";
      const email = `${crypto.randomUUID()}@demo.test`;
      const register = await page.request.post("/api/auth/register", {
        data: { workshopName: "Taller inicial", email, password },
      });
      expect(register.status()).toBe(201);
      const order = await page.request.post("/api/orders", {
        data: {
          customerName: "Cliente de A",
          customerPhone: "3001234567",
          equipmentLabel: "Equipo exclusivo A",
          problemDescription: "No enciende al arrancar",
          budgetItems: [{ description: "Revisión", quantity: 1, unitPriceCop: 25000 }],
        },
      });
      const { id } = await order.json();
      await page.goto("/");
      await page.getByRole("button", { name: /Ver detalle.*Equipo exclusivo A/ }).click();
      const endpoint = `/api/orders/${id}/photos`;
      const held = Promise.withResolvers<void>();
      const started = Promise.withResolvers<void>();
      await page.route(`**${endpoint}`, async (route) => {
        const denied = await route.fetch({
          headers: { ...route.request().headers(), "x-expected-workshop-id": crypto.randomUUID() },
        });
        expect(denied.status()).toBe(403);
        expect(denied.headers()["set-cookie"]).toBeUndefined();
        started.resolve();
        await held.promise;
        await route.fulfill({ response: denied });
      });
      await page.getByLabel("Elegir foto", { exact: true }).setInputFiles({
        name: "prueba.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      });
      await page.getByText("Guardar foto", { exact: true }).click();
      await started.promise;
      const current = page.getByText("Registraste Taller siguiente en Roda.");
      if (leave) {
        await page.getByText("Volver a órdenes").click();
        await page.getByRole("button", { name: "Cerrar sesión" }).click();
        await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
        await page.getByLabel("Nombre del taller").fill("Taller siguiente");
        await page.getByLabel("Correo electrónico").fill(`${crypto.randomUUID()}@demo.test`);
        await page.getByLabel("Contraseña").fill(password);
        await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
        await expect(current).toBeVisible();
      }
      const received = page.waitForResponse(
        (r) => r.url().endsWith(endpoint) && r.status() === 403,
      );
      held.resolve();
      const response = await received;
      await response.finished();
      expect(await response.headerValue("set-cookie")).toBeNull();
      const login = page.getByRole("button", { name: "Entrar al panel" });
      if (leave) {
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        await expect(current).toBeVisible();
        await expect(login).toHaveCount(0);
        await expect(page.locator("body")).not.toContainText(
          /Taller inicial|Cliente de A|Equipo exclusivo A/,
        );
        const createOrder = page.getByRole("button", { name: "Crear orden", exact: true });
        await expect(createOrder).toHaveCount(1);
        await createOrder.click();
        await expect(
          page.getByRole("heading", { name: "Nueva orden de reparación" }),
        ).toBeVisible();
      } else {
        await expect(login).toBeVisible();
        await expect(page.getByText("Equipo exclusivo A")).toHaveCount(0);
        await page.getByLabel("Correo electrónico").fill(email);
        await page.getByLabel("Contraseña").fill(password);
        await login.click();
        await expect(page.getByRole("heading", { name: /Equipo exclusivo A/ })).toBeVisible();
      }
    },
  );
}
