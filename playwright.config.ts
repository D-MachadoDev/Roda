import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    headless: true,
    trace: "off",
  },
  webServer: {
    command: "node scripts/dev.mjs",
    url: "http://127.0.0.1:5173/api/health",
    reuseExistingServer: false,
    timeout: 20_000,
    env: {
      ...process.env,
      DATABASE_PATH: ":memory:",
    },
  },
});
