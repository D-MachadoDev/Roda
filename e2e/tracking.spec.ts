import { expect, type Page, test } from "@playwright/test";

async function capture(page: Page, name: string) {
  await expect(page.locator("h1")).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  if (process.env.RODA_PROOF)
    await page.screenshot({ path: `${process.env.RODA_PROOF}/${name}.png`, fullPage: true });
}
for (const width of [375, 1440]) {
  test(`public tracking and photo consent ${width}`, async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const registration = await page.request.post("/api/auth/register", {
      data: {
        workshopName: "Taller de prueba",
        email: `${crypto.randomUUID()}@demo.test`,
        password: "clave-sintetica-segura",
      },
    });
    const { workshop } = await registration.json();
    const response = await page.request.post("/api/orders", {
      data: {
        customerName: "Cliente sintético",
        customerPhone: "3001234567",
        equipmentLabel: "Bicicleta urbana",
        problemDescription: "El freno delantero roza al girar.",
        budgetItems: [
          { description: "Ajuste del freno delantero", quantity: 1, unitPriceCop: 32000 },
        ],
      },
    });
    expect(response.status()).toBe(201);
    const { id, publicToken } = await response.json();
    const privatePath = `/api/orders/${id}`;
    const originalRoute = `/seguimiento/${publicToken}`;
    const originalApi = `/api/public/orders/${publicToken}`;
    const whatsapp = (path: string) =>
      `https://wa.me/?text=${encodeURIComponent(new URL(path, page.url()).href)}`;
    await page.goto("/");
    await page.getByRole("button", { name: /Ver detalle.*Bicicleta/ }).click();
    const share = page.getByRole("link", { name: /WhatsApp/ });
    await expect(share).toHaveAttribute("href", whatsapp(originalRoute));
    const direct = page.getByRole("link", { name: /Abrir vista pública/ });
    const link = new URL(originalRoute, page.url()).href;
    await expect(direct).toHaveAttribute("href", link);
    const opened = page.waitForEvent("popup");
    await direct.press("Enter");
    const tracking = await opened;
    await expect(tracking).toHaveURL(link);
    await expect(tracking.getByRole("heading", { name: "Bicicleta urbana" })).toBeVisible();
    await tracking.close();
    const copy = page.getByRole("button", { name: "Copiar enlace" });
    await direct.focus();
    await page.keyboard.press("Tab");
    await expect(copy).toBeFocused();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            document.documentElement.dataset.copied = text;
          },
        },
      });
    });
    await page.keyboard.press("Enter");
    await expect(page.getByText("Enlace copiado.")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-copied", link);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async () => {
            throw new DOMException("Denied", "NotAllowedError");
          },
        },
      });
    });
    await copy.press("Enter");
    const field = page.getByLabel("Enlace de seguimiento", { exact: true });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(link);
    expect(
      await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
    ).toEqual([0, link.length]);
    await expect(page.getByText(/No se pudo copiar/)).toBeVisible();
    await expect(page.getByText("Enlace copiado.")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width === 375) {
      const photoInput = page.getByLabel("Elegir foto", { exact: true });
      await page.getByRole("button", { name: "Guardar foto" }).press("Enter");
      await expect(page.getByText("Elige una foto antes de guardar.")).toBeVisible();
      await expect(photoInput).toBeFocused();
    }
    const consent = page.getByLabel("Mostrar al cliente");
    async function upload(caption: string, visible: boolean) {
      await expect(consent).not.toBeChecked();
      const encoded = await page.evaluate((show) => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.fillStyle = show ? "#f2ae1c" : "#1c1f24";
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = show ? "#1c1f24" : "white";
        ctx.font = "bold 20px system-ui";
        ctx.fillText(show ? "Visible al cliente" : "Solo taller", 24, 85);
        ctx.font = "16px system-ui";
        ctx.fillText("Imagen de prueba", 24, 116);
        return canvas.toDataURL().split(",")[1] ?? "";
      }, visible);
      await page.getByLabel("Elegir foto", { exact: true }).setInputFiles({
        name: "prueba.png",
        mimeType: "image/png",
        buffer: Buffer.from(encoded, "base64"),
      });
      await page.getByLabel("Descripción (opcional)").fill(caption);
      if (visible) await consent.press("Space");
      const posted = page.waitForResponse(
        (r) => r.url().endsWith(`${privatePath}/photos`) && r.request().method() === "POST",
      );
      await page.getByText("Guardar foto", { exact: true }).press("Enter");
      const response = await posted;
      expect(response.status()).toBe(201);
      expect(response.request().headers()["x-expected-workshop-id"]).toBe(workshop.id);
      expect(response.request().postDataJSON().visibleToCustomer).toBe(visible);
      const saved = await response.json();
      await expect(page.getByAltText(caption)).toHaveAttribute("src", saved.url);
      await expect(page.getByText("Foto guardada.")).toBeVisible();
      await expect(consent).not.toBeChecked();
      await page.getByAltText(caption).scrollIntoViewIfNeeded();
      await page.getByAltText(caption).evaluate((img: HTMLImageElement) => img.decode());
      return saved;
    }
    const hidden = await upload("Nota interna del taller", false);
    const photo = await upload("Freno delantero", true);
    await expect(page.locator(".ot-photo-thumb")).toHaveCount(2);
    if (width === 1440) await capture(page, "private-both");
    const viewer = await browser.newPage({ baseURL });
    await viewer.goto(originalRoute);
    await expect(viewer.locator(".ot-photo-thumb")).toHaveCount(1);
    const oldImage = `${originalApi}/photos/${photo.id}`;
    await expect(viewer.getByAltText(photo.caption)).toHaveAttribute("src", oldImage);
    await viewer.getByAltText(photo.caption).scrollIntoViewIfNeeded();
    await viewer.getByAltText(photo.caption).evaluate((img: HTMLImageElement) => img.decode());
    expect((await viewer.request.get(hidden.url)).status()).toBe(401);
    expect((await viewer.request.get(`${originalApi}/photos/${hidden.id}`)).status()).toBe(404);
    const rotated = await page.request.post(`${privatePath}/public-link`, {
      headers: { "X-Expected-Workshop-Id": workshop.id },
    });
    expect(rotated.status()).toBe(200);
    const { publicToken: next } = await rotated.json();
    expect(next).not.toBe(publicToken);
    const route = `/seguimiento/${next}`;
    const endpoint = `/api/public/orders/${next}`;
    const href = whatsapp(route);
    expect((await viewer.request.get(originalApi)).status()).toBe(404);
    expect((await viewer.request.get(oldImage)).status()).toBe(404);
    await viewer.reload();
    await expect(viewer.getByText("Orden no encontrada")).toBeVisible();
    await viewer.close();
    await page.reload();
    await expect(share).toHaveAttribute("href", href);
    await expect(direct).toHaveAttribute("href", new URL(route, page.url()).href);
    const chosen = page.locator("figure").filter({ has: page.getByAltText(photo.caption) });
    const remove = chosen.getByRole("button", { name: "Eliminar foto", exact: true });
    const confirm = chosen.getByRole("button", { name: "Confirmar eliminación" });
    await remove.press("Enter");
    await expect(confirm).toBeFocused();
    if (process.env.RODA_FINAL_PROOF) {
      await page.setViewportSize({ width: width === 375 ? 390 : width, height: 900 });
      await page.getByLabel("Tema").selectOption("light");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await page.screenshot({
        path: `${process.env.RODA_FINAL_PROOF}/detalle-fotos-${width === 375 ? 390 : width}-light.png`,
        fullPage: true,
        animations: "disabled",
      });
      await page.setViewportSize({ width, height: 840 });
    }
    await chosen.getByRole("button", { name: "Cancelar" }).press("Enter");
    await expect(remove).toBeFocused();
    await expect(confirm).toHaveCount(0);
    expect((await page.request.get(photo.url)).status()).toBe(200);

    if (width === 1440) {
      await remove.press("Enter");
      await page.route(
        `**${photo.url}`,
        (request) =>
          request.request().method() === "DELETE"
            ? request.fulfill({ status: 503, json: { message: "Servicio no disponible" } })
            : request.continue(),
        { times: 1 },
      );
      await confirm.press("Enter");
      await expect(chosen.getByRole("alert")).toContainText("Inténtalo de nuevo");
      await expect(confirm).toBeFocused();
      await chosen.getByRole("button", { name: "Cancelar" }).press("Enter");
    }
    await context.clearCookies();
    await page.goto("/seguimiento/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    await expect(page.getByText("Orden no encontrada")).toBeVisible();
    await page.goto(route);
    await expect(page.getByText(/La verificación por correo/)).toBeVisible();
    await expect(share).toHaveAttribute("href", href);
    await expect(page.locator("body")).not.toContainText("3001234567");
    await expect(page.locator(".ot-photo-thumb")).toHaveCount(1);
    await expect(page.locator("body")).not.toContainText(hidden.caption);
    const publicImage = page.getByAltText(photo.caption);
    await expect(publicImage).toHaveAttribute("src", `${endpoint}/photos/${photo.id}`);
    await publicImage.scrollIntoViewIfNeeded();
    const dimensions = await publicImage.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
    expect(dimensions).toEqual([320, 180]);
    const bytes = await page.request.get(`${endpoint}/photos/${photo.id}`);
    expect(bytes.status()).toBe(200);
    expect(bytes.headers()["cache-control"]).toContain("no-store");
    expect(bytes.headers()["content-type"]).toBe("image/png");
    if (width === 375) await capture(page, "public-visible");
    await page.getByLabel("Tema").selectOption("dark");

    for (const w of [320, 375, 768, 1024, 1440, 1920, width]) {
      await page.setViewportSize({ width: w, height: 840 });
      const bars = await page
        .locator(".ot-progress-seg")
        .evaluateAll((steps) => steps.map((step) => step.getBoundingClientRect().width));
      expect(bars).toHaveLength(6);
      expect(Math.min(...bars)).toBeGreaterThan(24);
      expect(Math.max(...bars) - Math.min(...bars)).toBeLessThan(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
    }
    await expect(page.locator(".ot-progress-label[data-state=active]")).toHaveText("Recibido");
    await expect(
      page.getByRole("region", { name: "Compartir seguimiento" }).getByRole("link"),
    ).toHaveAttribute("href", href);
    await expect(
      page.getByRole("heading", { name: "Historial de novedades" }).locator("..").getByRole("link"),
    ).toHaveCount(0);
    const total = await page.locator(".ot-total-band").boundingBox();
    const items = await page.getByRole("list", { name: "Conceptos del presupuesto" }).boundingBox();
    expect(total && items && total.y + total.height <= items.y).toBeTruthy();
    const actual = await (await page.request.get(endpoint)).json();
    expect(actual.photos.map((p: { id: string }) => p.id)).toEqual([photo.id]);
    const order = {
      ...actual,
      emailVerificationAvailable: true,
    };
    await page.route(`**${endpoint}`, (r) => r.fulfill({ json: order }));
    const decision = width === 375 ? "approved" : "rejected";
    await page.route("**/budget-decision/request-code", (r) => {
      expect(r.request().postDataJSON()).toEqual({ decision });
      return r.fulfill({
        status: 201,
        json: {
          challengeId: "test",
          decision,
          expiresAt: new Date(Date.now() + 600000).toISOString(),
        },
      });
    });
    await page.route("**/budget-decision/verify", (r) => {
      const body = r.request().postDataJSON();
      expect(body.challengeId).toBe("test");
      expect(body.decision).toBe(decision);
      return body.code === "123456"
        ? r.fulfill({ json: { ...order, budgetVerificationState: `${decision}_verified` } })
        : r.fulfill({ status: 400, json: { code: "OTP_INVALID", message: "Código incorrecto" } });
    });
    await page.reload();
    await expect(page.getByAltText(photo.caption)).toHaveAttribute("src", order.photos[0].url);
    await page
      .getByText(width === 375 ? "Aprobar con código al correo" : "Rechazar con código al correo")
      .press("Enter");
    const code = page.getByLabel("Código de 6 dígitos");
    await expect(code).toBeFocused();

    await code.fill("000000");
    await code.press("Enter");
    await expect(page.getByRole("alert")).toContainText("Código incorrecto");
    await code.fill("123456");
    await code.press("Enter");
    await expect(
      page.getByText(width === 375 ? "Presupuesto aprobado" : "Presupuesto rechazado"),
    ).toBeVisible();
    await expect(page.locator(".ot-progress-label[data-state=active]")).toHaveText("Recibido");
    await expect(page.locator("h1")).toBeFocused();
    await page.unrouteAll();
    const editor = await browser.newPage({ baseURL });
    try {
      const login = await editor.request.post("/api/auth/login", {
        data: { email: workshop.email, password: "clave-sintetica-segura" },
      });
      expect(login.ok()).toBeTruthy();
      await editor.goto("/");
      await editor.getByRole("button", { name: /Ver detalle.*Bicicleta/ }).click();
      const photoCard = editor
        .locator("figure")
        .filter({ has: editor.getByAltText(photo.caption) });
      await photoCard.getByRole("button", { name: "Eliminar foto" }).press("Enter");
      if (width === 1440) {
        const unavailable = (route: import("@playwright/test").Route) =>
          route.fulfill({ status: 404, json: { message: "No encontrado." } });
        const missingDelete = (route: import("@playwright/test").Route) =>
          route.request().method() === "DELETE" ? unavailable(route) : route.continue();
        await editor.route(`**${photo.url}`, missingDelete);
        await editor.route(`**${privatePath}`, unavailable, { times: 1 });
        await photoCard.getByRole("button", { name: "Confirmar eliminación" }).press("Enter");
        await expect(
          editor.getByText("No pudimos confirmar la eliminación. Recarga la orden."),
        ).toBeVisible();
        await expect(editor.getByText("La foto ya no aparece en la orden.")).toHaveCount(0);
        await expect(editor.getByAltText(photo.caption)).toBeVisible();
        await editor.unroute(`**${photo.url}`, missingDelete);
        await editor.getByRole("button", { name: "Recargar orden" }).click();
        await expect(editor.getByAltText(photo.caption)).toBeVisible();
        await photoCard.getByRole("button", { name: "Eliminar foto" }).press("Enter");
      }
      if (width === 375) {
        const deletedInAnotherTab = await editor.request.delete(photo.url, {
          headers: { "X-Expected-Workshop-Id": workshop.id },
        });
        expect(deletedInAnotherTab.status()).toBe(204);
      }
      const deleteResponse = editor.waitForResponse(
        (result) => result.url().endsWith(photo.url) && result.request().method() === "DELETE",
      );
      await photoCard.getByRole("button", { name: "Confirmar eliminación" }).press("Enter");
      expect((await deleteResponse).status()).toBe(width === 375 ? 404 : 204);
      const photosHeading = editor.getByRole("heading", { name: "Fotos iniciales" });
      await expect(photosHeading).toBeFocused();
      await expect(editor.getByAltText(photo.caption)).toHaveCount(0);
      await expect(editor.getByAltText(hidden.caption)).toBeVisible();
      await editor.reload();
      await expect(editor.getByAltText(hidden.caption)).toBeVisible();
      await expect(editor.getByAltText(photo.caption)).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Bicicleta urbana" })).toBeVisible();
      await expect(page.getByAltText(photo.caption)).toHaveCount(0);
      expect((await page.request.get(`${endpoint}/photos/${photo.id}`)).status()).toBe(404);
    } finally {
      await editor.close();
    }
    expect(errors).toEqual([]);
  });
}
