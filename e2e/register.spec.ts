import { expect, test } from "@playwright/test";

test("switches from Entrar to Crear cuenta via keyboard, registers a workshop, sets HttpOnly session cookie, and persists across reload", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("/");

  const loginButton = page.getByRole("button", { name: "Entrar", exact: true });
  const registerModeButton = page.getByRole("button", { name: "Crear cuenta", exact: true });
  await expect(loginButton).toHaveAttribute("aria-pressed", "true");
  await expect(registerModeButton).toHaveAttribute("aria-pressed", "false");

  // Switch from Entrar to Crear cuenta strictly by keyboard.
  await loginButton.focus();
  await page.keyboard.press("Tab");
  await expect(registerModeButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(registerModeButton).toHaveAttribute("aria-pressed", "true");

  const workshopInput = page.getByLabel("Nombre del taller");
  await expect(workshopInput).toBeVisible();

  await workshopInput.focus();
  await page.keyboard.type("Taller E2E");
  await page.keyboard.press("Tab");
  await page.keyboard.type("e2e@demo.test");
  await page.keyboard.press("Tab");
  await page.keyboard.type("clave-sintetica-segura");
  await page.keyboard.press("Enter");

  await expect(page.getByText("Registraste Taller E2E en Roda.")).toBeVisible();

  const origin = baseURL ?? new URL(page.url()).origin;
  const cookies = await context.cookies(origin);
  const sessionCookie = cookies.find((cookie) => cookie.name === "ordentaller_session");
  expect(sessionCookie).toBeDefined();
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");

  await page.reload();

  await expect(page.getByRole("heading", { name: "Órdenes del taller" })).toBeVisible();
  await expect(page.getByText("Taller E2E")).toBeVisible();
  await expect(page.getByLabel("Nombre del taller")).toHaveCount(0);

  const cookiesAfterReload = await context.cookies(origin);
  const sessionCookieAfterReload = cookiesAfterReload.find(
    (cookie) => cookie.name === "ordentaller_session",
  );
  expect(sessionCookieAfterReload?.value).toBe(sessionCookie?.value);
});
