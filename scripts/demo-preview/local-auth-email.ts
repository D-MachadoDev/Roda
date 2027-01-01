import type { Env } from "../../apps/worker/src/env.js";
import type { readLocalEmail } from "./local-budget-email.js";

const subjects = {
  "Tu enlace para entrar a Roda": { purpose: "login", path: "/api/auth/email/verify" },
  "Restablece tu contraseña de Roda": { purpose: "recovery", path: "/restablecer-contrasena" },
} as const;

export async function captureAuthEmail(env: Env, email: ReturnType<typeof readLocalEmail>) {
  const { to, subject, text } = email;
  if (!subject || !Object.hasOwn(subjects, subject) || !text || to?.length !== 1) return false;
  const recipient = to[0];
  if (!recipient || !/^[^\s@]+@[^\s@]+\.test$/i.test(recipient)) return false;

  const { purpose, path } = subjects[subject as keyof typeof subjects];
  const link = URL.parse(text.trim().split("\n").at(-1) ?? "");
  const token = link?.searchParams.get("token");
  if (
    !link ||
    link.origin !== env.PUBLIC_APP_URL ||
    link.pathname !== path ||
    !token ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  ) {
    return false;
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO demo_auth_mail (recipient, purpose, origin, token, expires_at)
       VALUES (?, ?, ?, ?, unixepoch() + 1800)`,
    ).bind(recipient, purpose, link.origin, token),
    env.DB.prepare(
      `DELETE FROM demo_auth_mail WHERE expires_at <= unixepoch()
       OR id NOT IN (SELECT id FROM demo_auth_mail ORDER BY id DESC LIMIT 100)`,
    ),
  ]);
  return true;
}
