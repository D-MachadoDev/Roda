import { expect, test } from "@playwright/test";

for (const staleStatus of [200, 401]) {
  test(`ignores a delayed attempt lookup with status ${staleStatus} across logout`, async ({
    page,
  }) => {
    const email = `attempt-session-${staleStatus}@demo.test`;
    const password = "clave-sintetica-segura";
    const customerName = "Cliente de consulta retenida";
    const attemptKey = crypto.randomUUID();
    const attemptUrl = `/api/orders/attempts/${attemptKey}`;
    await page.goto("/");
    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
    await page.getByLabel("Nombre del taller").fill(`Taller Consulta ${staleStatus}`);
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.getByRole("button", { name: "Crear cuenta del taller" }).click();
    await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();

    const me = await page.request.get("/api/auth/me");
    expect(me.ok()).toBe(true);
    const { workshop } = (await me.json()) as { workshop: { id: string } };
    const marker = `roda:pending-order-attempt:${workshop.id}`;
    const order = await page.request.put(attemptUrl, {
      headers: { "X-Expected-Workshop-Id": workshop.id },
      data: {
        customerName,
        customerPhone: "3001234567",
        equipmentLabel: "Equipo de prueba",
        problemDescription: "No enciende tras una descarga eléctrica.",
        budgetItems: [{ description: "Diagnóstico inicial", quantity: 1, unitPriceCop: 0 }],
      },
    });
    expect(order.status()).toBe(201);
    const { id } = (await order.json()) as { id: string };
    await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [marker, attemptKey]);
    await page.reload();

    const oldReady = Promise.withResolvers<void>();
    const releaseOld = Promise.withResolvers<void>();
    const newReady = Promise.withResolvers<void>();
    const releaseNew = Promise.withResolvers<void>();
    let lookups = 0;
    await page.route(`**${attemptUrl}`, async (route) => {
      const first = ++lookups === 1;
      const upstream = await route.fetch();
      expect(upstream.status()).toBe(200);
      (first ? oldReady : newReady).resolve();
      await (first ? releaseOld : releaseNew).promise;
      if (first && staleStatus === 401) {
        await route.fulfill({ status: 401, json: { message: "Sesión expirada" } });
      } else {
        await route.fulfill({ response: upstream });
      }
    });

    const check = page.getByRole("button", { name: "Comprobar orden" });
    const login = page.getByRole("button", { name: "Entrar al panel" });
    const confirmation = page
      .getByRole("region", { name: "Orden registrada" })
      .getByText(id, { exact: true });
    const signInAgain = async () => {
      await page.getByLabel("Correo electrónico").fill(email);
      await page.getByLabel("Contraseña").fill(password);
      await login.click();
      await expect(check).toBeEnabled();
      await expect(
        page.getByRole("list", { name: "Órdenes por última actualización" }).getByRole("listitem"),
      ).toHaveCount(1);
    };

    await check.click();
    await oldReady.promise;
    await expect(
      page.getByRole("status").filter({ hasText: "Comprobando el intento" }),
    ).toBeVisible();
    try {
      const logout = page.getByRole("button", { name: "Cerrar sesión" });
      await expect(logout).toBeEnabled();
      await logout.click();
      await expect(login).toBeVisible();
      if (staleStatus === 401) {
        await signInAgain();
        await check.click();
        await expect(check).toBeDisabled();
        await newReady.promise;
      }

      const lateResponse = page.waitForResponse(
        (response) => response.url().endsWith(attemptUrl) && response.status() === staleStatus,
      );
      releaseOld.resolve();
      expect(await (await lateResponse).finished()).toBeNull();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(confirmation).toHaveCount(0);
      expect(await page.evaluate((key) => sessionStorage.getItem(key), marker)).toBe(attemptKey);
      if (staleStatus === 200) {
        await expect(login).toBeVisible();
        await expect(page.getByText(customerName)).toHaveCount(0);
        await signInAgain();
        await check.click();
        await expect(check).toBeDisabled();
        await newReady.promise;
      } else {
        await expect(login).toHaveCount(0);
        await expect(check).toBeDisabled();
        // The stale finally must not unlock another action while the new lookup is pending.
        await page
          .getByRole("list", { name: "Órdenes por última actualización" })
          .getByRole("listitem")
          .getByRole("button", { name: /Ver detalle/ })
          .click();
        await expect(page).toHaveURL(/\/$/);
      }
      releaseNew.resolve();
      await expect(confirmation).toBeVisible();
      expect(await page.evaluate((key) => sessionStorage.getItem(key), marker)).toBeNull();
      expect(lookups).toBe(2);
    } finally {
      releaseOld.resolve();
      releaseNew.resolve();
    }
  });
}
