import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const port = process.env.RODA_PORT ?? "5188";
const persistent = process.argv.includes("--persist");
const providerTests = process.argv.includes("--provider-tests");
const chosenState = process.env.RODA_LOCAL_STATE;
const state =
  chosenState ?? (persistent ? ".wrangler/state" : mkdtempSync(join(tmpdir(), "roda-local-")));
const config = providerTests ? "apps/worker/test/wrangler.jsonc" : "wrangler.jsonc";
const env = {
  ...process.env,
  WRANGLER_SEND_METRICS: "false",
  CLOUDFLARE_CF_FETCH_ENABLED: "false",
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
  CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
};

let worker;
let exit = 0;
function run(command, ...args) {
  const result = spawnSync(command, args, { env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}.`);
}

try {
  if (process.env.RODA_SKIP_BUILD !== "true") run("sh", "-c", "pnpm build");
  const options = ["--config", config, "--local", "--persist-to", state];
  run("wrangler", "d1", "migrations", "apply", "DB", ...options);
  if (providerTests && process.env.RODA_SEED_FIXTURES !== "false") {
    const { writeFixtures } = await import("../apps/worker/test/fixtures.mjs");
    writeFixtures(state);
    run("wrangler", "d1", "execute", "DB", ...options, "--file", join(state, "legacy.sql"));
    run(
      "wrangler",
      "r2",
      "object",
      "put",
      "roda-local-photos/55555555-5555-4555-8555-555555555555.png",
      ...options,
      "--file",
      join(state, "legacy.png"),
      "--content-type",
      "image/png",
    );
  }
  worker = spawn(
    "wrangler",
    [
      "dev",
      ...options,
      "--port",
      port,
      "--ip",
      "127.0.0.1",
      "--inspector-port",
      "0",
      "--show-interactive-dev-session=false",
      "--env-file",
      "/dev/null",
      "--var",
      `ENVIRONMENT:${providerTests && process.env.RODA_TEST_PRODUCTION === "true" ? "production" : "development"}`,
      "--var",
      `ALLOW_SIMULATED_ERRORS:${process.env.ALLOW_SIMULATED_ERRORS === "true"}`,
      "--var",
      `PUBLIC_APP_URL:${providerTests ? "https://roda.example.test" : `http://127.0.0.1:${port}`}`,
    ],
    { env, stdio: "inherit" },
  );
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => worker.kill(signal));
  exit = await new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", (code) => resolve(code ?? 0));
  });
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  exit = 1;
} finally {
  if (!persistent && !chosenState) rmSync(state, { recursive: true, force: true });
}
process.exitCode = exit;
