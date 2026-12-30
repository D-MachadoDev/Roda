import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API_HOST = "127.0.0.1";
const API_PORT = 4000;
const WEB_HOST = "127.0.0.1";
const WEB_PORT = 5173;
const SHUTDOWN_TIMEOUT_MS = 3000;

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sharedDir = join(rootDir, "packages", "shared");
const apiDir = join(rootDir, "apps", "api");
const webDir = join(rootDir, "apps", "web");

const rootRequire = createRequire(import.meta.url);
const webRequire = createRequire(join(webDir, "package.json"));

function resolvePackageBin(req, packageName, binName, fallbackRelativePath, label) {
  let pkgPath;
  try {
    pkgPath = req.resolve(`${packageName}/package.json`);
  } catch {
    throw new Error(`No se encontró ${label}. Verifica las dependencias instaladas.`);
  }
  const pkg = req(pkgPath);
  const binField = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[binName];
  return join(dirname(pkgPath), binField ?? fallbackRelativePath);
}

function runBuildStep(tscBin, cwd, args, label) {
  const result = spawnSync(process.execPath, [tscBin, ...args], {
    cwd,
    stdio: "inherit",
  });
  if (result.error) {
    throw new Error(`No se pudo compilar ${label}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const tscBin = resolvePackageBin(
  rootRequire,
  "typescript",
  "tsc",
  "bin/tsc",
  "TypeScript (typescript)",
);
const viteBin = resolvePackageBin(webRequire, "vite", "vite", "bin/vite.js", "Vite en apps/web");

runBuildStep(tscBin, sharedDir, ["-p", "tsconfig.build.json"], "@roda/shared");
runBuildStep(tscBin, apiDir, ["-p", "tsconfig.json"], "@roda/api");

const entries = [];
let shuttingDown = false;
let targetExitCode = 0;
let forceKillTimer;

function isAlive(child) {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

function finishShutdown() {
  if (entries.some((entry) => isAlive(entry.child))) {
    return;
  }
  if (forceKillTimer) {
    clearTimeout(forceKillTimer);
    forceKillTimer = undefined;
  }
  process.exitCode = targetExitCode;
}

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  targetExitCode = exitCode;

  for (const entry of entries) {
    if (isAlive(entry.child)) {
      entry.child.kill("SIGTERM");
    }
  }

  forceKillTimer = setTimeout(() => {
    for (const entry of entries) {
      if (isAlive(entry.child)) {
        entry.child.kill("SIGKILL");
      }
    }
  }, SHUTDOWN_TIMEOUT_MS);
  forceKillTimer.unref();

  finishShutdown();
}

function watchChild(name, child) {
  const entry = { name, child };
  entries.push(entry);
  entry.child.once("error", (error) => {
    process.stderr.write(`No se pudo iniciar ${entry.name}: ${error.message}\n`);
    if (!shuttingDown) {
      shutdown(1);
      return;
    }
    if (targetExitCode === 0) {
      targetExitCode = 1;
    }
    finishShutdown();
  });

  entry.child.once("exit", (code) => {
    if (!shuttingDown) {
      shutdown(code ?? 1);
      return;
    }
    finishShutdown();
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// El proxy solo puede arrancar tras el enlace del socket por este hijo.
const apiChild = spawn(process.execPath, ["--experimental-sqlite", "dist/index.js"], {
  cwd: apiDir,
  env: { ...process.env },
  stdio: ["inherit", "inherit", "inherit", "ipc"],
});
watchChild("Roda API", apiChild);
apiChild.once("message", (message) => {
  if (shuttingDown || message !== "roda:api-listening") return;

  process.stdout.write(`Roda API: http://${API_HOST}:${API_PORT}\n`);
  process.stdout.write(`Roda Web: http://${WEB_HOST}:${WEB_PORT}\n`);
  const webChild = spawn(
    process.execPath,
    [viteBin, "--host", WEB_HOST, "--port", String(WEB_PORT), "--strictPort"],
    {
      cwd: webDir,
      env: { ...process.env },
      stdio: "inherit",
    },
  );
  watchChild("Roda Web", webChild);
});
