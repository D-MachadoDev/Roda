import { configuredOrigin } from "./auth-origin.js";
import type { Env } from "./env.js";

export function emailConfig(env: Env) {
  const origin = configuredOrigin(env);
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  return origin && apiKey && from ? { origin, apiKey, from } : null;
}

export async function sendEmail(
  config: NonNullable<ReturnType<typeof emailConfig>>,
  outbound: typeof fetch,
  email: string,
  subject: string,
  text: string,
  idempotencyKey?: string,
): Promise<boolean> {
  try {
    const headers = new Headers({
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    });
    if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
    const response = await outbound("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
      headers,
      body: JSON.stringify({ from: config.from, to: [email], subject, text }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const result: unknown = await response.json();
    return (
      typeof result === "object" &&
      result !== null &&
      "id" in result &&
      typeof result.id === "string" &&
      result.id.trim().length > 0
    );
  } catch {
    return false;
  }
}

export async function sendAccessEmail(
  config: NonNullable<ReturnType<typeof emailConfig>>,
  outbound: typeof fetch,
  email: string,
  subject: string,
  text: string,
) {
  if (!(await sendEmail(config, outbound, email, subject, text))) {
    console.warn("Email provider did not acknowledge the request.");
  }
}
