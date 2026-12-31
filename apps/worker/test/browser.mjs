import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { historicSession, historicToken } from "./fixtures.mjs";

const origin = "http://127.0.0.1:18764";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  const context = await browser.newContext();
  await context.addCookies([{ name: "ordentaller_session", value: historicSession, url: origin }]);
  const page = await context.newPage();
  await page.goto(`${origin}/ordenes`);
  await page.getByText("Private Fixture Customer").first().waitFor();
  assert.match(page.url(), /\/ordenes$/);
  const publicPage = await browser.newPage();
  await publicPage.goto(`${origin}/seguimiento/${historicToken}`);
  await publicPage.getByText("Synthetic equipment", { exact: true }).first().waitFor();
  assert.equal(await publicPage.getByText("Private Fixture Customer").count(), 0);
  assert.equal(await publicPage.getByText("Private historical photo").count(), 0);
} finally {
  await browser.close();
}
