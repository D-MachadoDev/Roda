import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });
for (const width of [375, 1440]) {
  test(`Email link availability, recovery and callbacks at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({
      colorScheme: width === 375 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    let emailLink: boolean | string = false;
    const posts: unknown[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401, json: {} }));
    await page.route("**/api/auth/providers", (route) =>
      route.fulfill({ json: { google: true, emailLink } }),
    );
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/auth/email/start", async (route) => {
      const req = route.request();
      posts.push([req.method(), req.postDataJSON()]);
      if (posts.length === 1) {
        await hold;
        return route.fulfill({ status: 503, json: { message: "private server detail" } });
      }
      return route.fulfill({ json: { ok: true, message: "private server detail" } });
    });
    const link = page.getByRole("button", { name: "Recibir enlace sin contraseña" });
    const google = page.getByRole("button", { name: "Continuar con Google" });
    const email = page.locator("#email");
    const alert = page.getByRole("alert");
    for (const flag of [false, "true"]) {
      emailLink = flag;
      await page.goto("/acceso");
      await expect(google).toBeVisible();
      await expect(link).toHaveCount(0);
    }
    emailLink = true;
    await page.goto("/acceso?error=google_account_exists");
    await expect(alert).toContainText("método de acceso habitual");
    await expect(alert).not.toContainText("contraseña");
    await expect(link).toHaveCount(0);
    await page.getByRole("button", { name: "Entrar", exact: true }).press("Enter");
    await expect(link).toBeVisible();
    await email.fill("Taller@Example.test");
    await page.locator("#password").fill("synthetic-test-only");
    await page.getByRole("button", { name: "Entrar al panel" }).focus();
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(email).toBeFocused();
    await expect(email).toHaveValue("Taller@Example.test");
    await expect(page.locator("#password")).toHaveCount(0);
    const submit = page.getByRole("button", { name: "Enviar enlace a mi correo" });
    await email.fill("incorrecto");
    await submit.click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toBeFocused();
    expect(posts).toEqual([]);
    await email.fill("Taller@Example.test");
    await email.press("Enter");
    try {
      await expect(page.getByRole("button", { name: "Solicitando enlace…" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Crear cuenta", exact: true })).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Volver a entrar con contraseña" }),
      ).toBeDisabled();
    } finally {
      release();
    }
    await expect(alert).toContainText("No pudimos confirmar");
    await expect(alert).toBeFocused();
    await expect(email).toHaveValue("Taller@Example.test");
    await submit.press("Enter");
    const notice = page.getByRole("status").filter({ hasText: "Si el correo es válido" });
    await expect(notice).toBeFocused();
    await expect(page.getByText("private server detail")).toHaveCount(0);
    expect(posts).toEqual(Array(2).fill(["POST", { email: "taller@example.test" }]));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (process.env.RODA_EMAIL_PROOF)
      await page.screenshot({
        path: `${process.env.RODA_EMAIL_PROOF}/email-${width}.png`,
        fullPage: true,
      });
    await expect(email).toBeHidden();
    await page.getByRole("button", { name: "Solicitar otro enlace" }).press("Enter");
    await expect(email).toBeFocused();
    await email.fill("other@example.test");
    await expect(notice).toHaveCount(0);
    await page.getByRole("button", { name: "Volver a entrar con contraseña" }).click();
    await expect(page.locator("#password")).toBeVisible();
    await expect(google).toBeEnabled();
    await expect(page.getByRole("button", { name: "Entrar al panel" })).toBeEnabled();
    for (const [code, message] of [
      ["invalid", "no es válido"],
      ["expired", "venció"],
    ]) {
      await page.evaluate(() => sessionStorage.setItem("roda-google-intent", "register"));
      await page.goto(`/acceso?error=email_link_${code}&keep=1#form`);
      await expect(alert).toContainText(message);
      await expect(alert).toBeFocused();
      await expect(page).toHaveURL(/\/acceso\?keep=1#form$/);
      await link.press("Enter");
      await expect(email).toBeFocused();
      await expect(alert).toHaveCount(0);
      await page.reload();
      await expect(link).toBeVisible();
      await expect(alert).toHaveCount(0);
    }
    expect(posts).toHaveLength(2);
    expect(errors).toEqual([]);
  });
}
