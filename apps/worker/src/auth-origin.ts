import { type Env, isProductionEnv } from "./env.js";

export function configuredOrigin(env: Env): string | null {
  try {
    const url = new URL(env.PUBLIC_APP_URL ?? "");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.protocol === "https:" ||
      (!isProductionEnv(env) && loopback && url.protocol === "http:")
    )
      return url.origin;
    return null;
  } catch {
    return null;
  }
}

export async function providerJson(
  outbound: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<unknown> {
  const response = await outbound(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return response.json();
}
