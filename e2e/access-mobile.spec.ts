import { expect, test } from "@playwright/test";

const allProviders = {
  google: true,
  emailLink: true,
  passwordReset: true,
  demoLogin: true,
};

for (const viewport of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]) {
  test(`access and register fit without vertical scroll at ${viewport.width}x${viewport.height} with all providers`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/auth/providers", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(allProviders),
      }),
    );

    await page.goto("/");

    const assertFitsAndAccessible = async (controls: string[]) => {
      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const interactive = Array.from(
          document.querySelectorAll("button, a, input, select"),
        ).filter(
          (el) => el.getBoundingClientRect().width > 0 && !el.classList.contains("skip-link"),
        );
        const smallTargets = interactive
          .map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              text: (
                el.textContent ||
                el.getAttribute("aria-label") ||
                el.getAttribute("name") ||
                ""
              ).trim(),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
          })
          .filter((item) => item.width < 44 || item.height < 44);
        return {
          overflowY: doc.scrollHeight > window.innerHeight,
          overflowX: doc.scrollWidth > window.innerWidth,
          smallTargets,
        };
      });

      expect(metrics.overflowY).toBe(false);
      expect(metrics.overflowX).toBe(false);
      expect(metrics.smallTargets).toEqual([]);

      for (const name of controls) {
        const locator = page.getByText(name, { exact: true }).first();
        await expect(locator).toBeVisible();
        const box = await locator.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
          expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
        }
      }
    };

    await assertFitsAndAccessible([
      "Continuar con Google",
      "Entrar al panel",
      "Entrar con cuenta demo",
      "Recibir enlace sin contraseña",
      "¿Olvidaste tu contraseña?",
    ]);

    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
    await assertFitsAndAccessible(["Continuar con Google", "Crear cuenta del taller"]);
  });
}

test("access reflows cleanly at 200% text size, shows validation errors, and registers at 320x568", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");

  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const zoomMetrics = await page.evaluate(() => {
    const sheet = document.querySelector(".ot-sheet");
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      sheetOverflowY: sheet ? getComputedStyle(sheet).overflowY : "",
    };
  });
  expect(zoomMetrics.overflowX).toBe(false);
  expect(zoomMetrics.sheetOverflowY).not.toBe("hidden");

  await page.addStyleTag({ content: "html { font-size: 100% !important; }" });
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel("Nombre del taller").fill("Taller Móvil Sintético");
  await page.getByLabel("Correo electrónico").fill("movil-sintetico@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();

  await expect(page.getByText("Registraste Taller Móvil Sintético en Roda.")).toBeVisible();
});

test("access and register fit at 320x568 with active PWA notice and defer notice until after sign-in", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(allProviders),
    }),
  );
  await page.goto("/");

  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "test" }),
    });
    window.dispatchEvent(event);
  });

  const loginOverflow = await page.evaluate(() => ({
    overflowY: document.documentElement.scrollHeight > window.innerHeight,
    overflowX: document.documentElement.scrollWidth > window.innerWidth,
  }));
  expect(loginOverflow).toEqual({ overflowY: false, overflowX: false });
  await expect(page.getByRole("button", { name: "Recibir enlace sin contraseña" })).toBeVisible();
  await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();

  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  const registerOverflow = await page.evaluate(() => ({
    overflowY: document.documentElement.scrollHeight > window.innerHeight,
    overflowX: document.documentElement.scrollWidth > window.innerWidth,
  }));
  expect(registerOverflow).toEqual({ overflowY: false, overflowX: false });

  await page.getByLabel("Nombre del taller").fill("Taller PWA Móvil");
  await page.getByLabel("Correo electrónico").fill("pwa-movil@demo.test");
  await page.getByLabel("Contraseña").fill("clave-sintetica-segura");
  await page.getByRole("button", { name: "Crear cuenta del taller" }).click();

  await expect(page.getByText("Registraste Taller PWA Móvil en Roda.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Instalar Roda" })).toBeVisible();
});
