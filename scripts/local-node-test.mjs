import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const data = mkdtempSync(join(tmpdir(), "roda-node-e2e-"));
const entry =
  process.env.RODA_NODE_PROVIDER_TESTS === "true"
    ? "apps/node/dist/provider/provider.js"
    : "apps/node/dist/server.js";
const child = spawn(process.execPath, [entry], {
  env: { ...process.env, RODA_NODE_DATA: data },
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => child.kill(signal));
}
try {
  process.exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
} finally {
  rmSync(data, { recursive: true, force: true });
}
