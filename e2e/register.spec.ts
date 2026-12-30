import { expect, test } from "@playwright/test";

test("registers a workshop via keyboard, sets HttpOnly session cookie, and persists across reload", async ({
  page,
  context,
}) => {
  await page.goto("/");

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

  const cookies = await context.cookies("http://127.0.0.1:5173");
  const sessionCookie = cookies.find((cookie) => cookie.name === "roda_session");
  expect(sessionCookie).toBeDefined();
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");

  await page.reload();

  await expect(page.getByText("Tu taller")).toBeVisible();
  await expect(page.getByText("Taller E2E")).toBeVisible();
  await expect(page.getByLabel("Nombre del taller")).toHaveCount(0);

  const cookiesAfterReload = await context.cookies("http://127.0.0.1:5173");
  const sessionCookieAfterReload = cookiesAfterReload.find(
    (cookie) => cookie.name === "roda_session",
  );
  expect(sessionCookieAfterReload?.value).toBe(sessionCookie?.value);
});
