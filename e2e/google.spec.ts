import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const width of [375, 1440]) {
  test(`Google keyboard navigation, callback and recovery at ${width}`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    const starts: string[] = [];
    const unexpected: string[] = [];
    page.on("pageerror", (error) => unexpected.push(error.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === new URL(baseURL as string).origin)
        return route.continue();
      unexpected.push("external request");
      return route.abort();
    });
    await page.route("**/api/auth/providers", (route) =>
      route.fulfill({ json: { google: true, other: false } }),
    );
    let error = "";
    await page.route("**/api/auth/google/start**", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      starts.push(
        `${request.method()} ${url.pathname}${url.search} ${request.isNavigationRequest() && request.frame() === page.mainFrame()}`,
      );
      return route.fulfill({
        status: 302,
        headers: { location: `/acceso?error=google_${error}&keep=1#form` },
      });
    });
    await page.goto("/acceso");
    await page.getByLabel("Tema").selectOption(width === 375 ? "dark" : "light");
    for (const [intent, code, message] of [
      ["login", "not_registered", "no está registrada"],
      ["register", "cancelled", "Cancelaste"],
      ["register", "account_exists", "Ya existe una cuenta"],
      ["login", "not_configured", "no está disponible"],
      ["register", "auth_failed", "No pudimos verificar"],
    ] as const) {
      error = code;
      const register = intent === "register";
      const mode = page.getByRole("button", {
        name: register ? "Crear cuenta" : "Entrar",
        exact: true,
      });
      await mode.press("Enter");
      const action = page.getByRole("button", {
        name: "Continuar con Google",
      });
      await expect(action).toBeVisible();
      await page.getByRole("button", { name: "Crear cuenta", exact: true }).focus();
      await page.keyboard.press("Tab");
      await expect(action).toBeFocused();
      await page.keyboard.press("Enter");
      const alert = page.getByRole("alert");
      await expect(alert).toContainText(message);
      await expect(alert).toBeFocused();
      expect(starts.splice(0)).toEqual([`GET /api/auth/google/start?intent=${intent} true`]);
      await expect(mode).toHaveAttribute("aria-pressed", "true");
      await expect(page).toHaveURL(/\/acceso\?keep=1#form$/);
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        width === 375 ? "dark" : "light",
      );
      await expect(action).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (code === "account_exists" && process.env.RODA_GOOGLE_PROOF)
        await page.screenshot({
          path: `${process.env.RODA_GOOGLE_PROOF}/google-${width}.png`,
          fullPage: true,
        });
      await page.reload();
      await expect(page.locator("#email")).toBeVisible();
      await expect(alert).toHaveCount(0);
    }
    expect(unexpected).toEqual([]);
  });
}

test("Google explains when disabled, invalid or unavailable", async ({ page }) => {
  for (const google of [false, "true", null]) {
    await page.route("**/api/auth/providers", (route) =>
      route.fulfill({ status: google === null ? 503 : 200, json: { google } }),
    );
    const response = page.waitForResponse("**/api/auth/providers");
    await page.goto("/acceso");
    await (await response).finished();
    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
    await expect(page.getByLabel("Nombre del taller")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeDisabled();
    await expect(
      page.getByText("Google no está disponible. Usa tu correo y contraseña."),
    ).toBeVisible();
  }
});

test("Password submit locks Google until recovery", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) => route.fulfill({ json: { google: true } }));
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/login", async (route) => {
    await hold;
    await route.fulfill({ status: 401, json: { message: "Revisa tus datos." } });
  });
  await page.goto("/acceso");
  const google = page.getByRole("button", { name: "Continuar con Google" });
  await expect(google).toBeEnabled();
  await page.locator("#email").fill("google-test@example.test");
  await page.locator("#password").fill("solo-prueba-local");
  await page.keyboard.press("Enter");
  try {
    await expect(google).toBeDisabled();
  } finally {
    release();
  }
  await expect(google).toBeEnabled();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.locator("#email")).toHaveValue("google-test@example.test");
});
