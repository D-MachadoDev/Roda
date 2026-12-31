import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const providers = process.env.RODA_NODE_PROVIDER_TESTS === "true";
const port = process.env.RODA_NODE_PORT ?? "5190";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...config,
  testDir: ".",
  testMatch: providers
    ? "**/e2e/password-budget.spec.ts"
    : [
        "**/apps/node/test/browser/*.spec.ts",
        "**/e2e/brand-navigation.spec.ts",
        "**/e2e/new-order.spec.ts",
        "**/e2e/order-detail.spec.ts",
        "**/e2e/order-stage.spec.ts",
        "**/e2e/orders-list.spec.ts",
        "**/e2e/pwa.spec.ts",
        "**/e2e/stage-availability.spec.ts",
        "**/e2e/tracking.spec.ts",
      ],
  use: { ...config.use, baseURL },
  webServer: {
    command: "node scripts/local-node-test.mjs",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    env: {
      RODA_NODE_PORT: port,
      ALLOW_SIMULATED_ERRORS: "true",
      RODA_NODE_PROVIDER_TESTS: providers ? "true" : "false",
    },
  },
});
