import { defineConfig } from "@playwright/test";

process.env.RODA_PREVIEW ??= "true";
process.env.ALLOW_SIMULATED_ERRORS ??= "true";

const providers = process.env.RODA_PROVIDER_E2E === "true";
const port = process.env.RODA_PORT ?? (providers ? "5189" : "5188");
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: providers
    ? "password-budget.spec.ts"
    : /^(?!.*password-budget\.spec\.ts$).*\.spec\.ts$/,
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: origin,
    headless: true,
    trace: "off",
  },
  webServer: {
    command: providers
      ? "node scripts/local-worker.mjs --provider-tests"
      : "node scripts/local-worker.mjs",
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      RODA_PREVIEW: "true",
      RODA_PORT: port,
      ALLOW_SIMULATED_ERRORS: "true",
    },
  },
});
