import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../..", import.meta.url));
const config = join(project, "scripts/demo-preview/wrangler.jsonc");
const state = resolve(project, process.env.RODA_DEMO_STATE ?? ".wrangler/demo-preview");
const port = process.env.RODA_DEMO_PORT ?? "5178";

const actions = {
  login: ["Entrar al taller", "/api/auth/email/verify"],
  recovery: ["Restablecer contraseña", "/restablecer-contrasena"],
};

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
  });
}

try {
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Invalid demo port.");
  }
  const origin = new URL(`http://localhost:${port}`);
  const directory = statSync(state);
  if (!directory.isDirectory() || directory.mode & 0o077 || directory.uid !== process.getuid()) {
    throw new Error("The demo state must be private to the operator.");
  }
  const output = execFileSync(
    "wrangler",
    [
      "d1",
      "execute",
      "DB",
      "--config",
      config,
      "--local",
      "--persist-to",
      state,
      "--json",
      "--command",
      `SELECT recipient, purpose, origin, token FROM demo_auth_mail
       WHERE expires_at > unixepoch() ORDER BY id DESC LIMIT 100`,
    ],
    {
      cwd: project,
      encoding: "utf8",
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_WRITE_LOGS: "false",
        CLOUDFLARE_CF_FETCH_ENABLED: "false",
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
        CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
        X_LOCAL_EXPLORER: "false",
        X_LOCAL_OBSERVABILITY: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  const rows = JSON.parse(output)[0].results;
  const messages = [];
  for (const row of rows) {
    if (
      row.origin !== origin.origin ||
      !Object.hasOwn(actions, row.purpose) ||
      !/^[A-Za-z0-9_-]{43}$/.test(row.token)
    )
      continue;
    const [label, path] = actions[row.purpose];
    const link = new URL(path, origin);
    link.searchParams.set("token", row.token);
    messages.push(
      `<li>${escapeHtml(row.recipient)} · <a href="${escapeHtml(link.href)}" rel="noreferrer">${label}</a></li>`,
    );
  }
  const html = `<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
<title>Correo de prueba de Roda</title>
<h1>Correo de prueba de Roda</h1>
<p>Mensajes de esta demo, del más reciente al más antiguo. Los enlaces vencen en 30 minutos y solo sirven una vez.</p>
${messages.length ? `<ul>${messages.join("\n")}</ul>` : "<p>No hay mensajes vigentes. Solicita un enlace y vuelve a ejecutar el lector.</p>"}
</html>`;
  const inbox = join(mkdtempSync(join(state, "correo-")), "bandeja.html");
  writeFileSync(inbox, html, { mode: 0o600, flag: "wx" });
  console.log(inbox);
} catch {
  console.error(
    "No se pudo abrir el correo de prueba. Inicia la demo y verifica su puerto y carpeta de datos.",
  );
  process.exitCode = 1;
}
