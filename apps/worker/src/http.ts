import type { Env } from "./env.js";

// Preserve sessions issued by the existing Worker.
export const SESSION_COOKIE_NAME = "ordentaller_session";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;

export const MAX_DEFAULT_JSON_BYTES = 1 * 1024 * 1024;

export function applySecurityHeaders(headers: Headers): Headers {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return headers;
}

export function jsonResponse(
  data: unknown,
  init: ResponseInit = {},
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Type", "application/json; charset=utf-8");
  applySecurityHeaders(headers);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

export function errorResponse(
  status: number,
  message: string,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse({ message }, { status }, extraHeaders);
}

export function isSecureCookie(env: Env, url: URL): boolean {
  return env.ENVIRONMENT === "production" || url.protocol === "https:";
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
  path: string,
  secure: boolean,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Lax",
    `Path=${path}`,
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearCookie(name: string, path: string, secure: boolean): string {
  return buildCookie(name, "", 0, path, secure);
}

export function redirectResponse(
  location: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers();
  headers.set("Location", location);
  headers.set("Cache-Control", "no-store");
  applySecurityHeaders(headers);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(null, { status: 302, headers });
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE_NAME}=`, "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) {
    return cookies;
  }
  for (const pair of cookieHeader.split(";")) {
    const idx = pair.indexOf("=");
    if (idx === -1) {
      continue;
    }
    const name = pair.slice(0, idx).trim();
    const rawValue = pair.slice(idx + 1).trim();
    if (!name) {
      continue;
    }
    try {
      cookies.set(name, decodeURIComponent(rawValue));
    } catch {
      cookies.set(name, rawValue);
    }
  }
  return cookies;
}

export type ReadJsonResult = { ok: true; value: unknown } | { ok: false; response: Response };

export async function readJsonBody(
  request: Request,
  maxBytes = MAX_DEFAULT_JSON_BYTES,
  extraHeaders?: Record<string, string>,
): Promise<ReadJsonResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        response: errorResponse(
          413,
          "El archivo o cuerpo enviado supera el límite permitido.",
          extraHeaders,
        ),
      };
    }
  }

  if (!request.body) {
    return { ok: true, value: undefined };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          response: errorResponse(
            413,
            "El archivo o cuerpo enviado supera el límite permitido.",
            extraHeaders,
          ),
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "No se pudo leer el cuerpo de la solicitud.", extraHeaders),
    };
  }

  if (totalBytes === 0) {
    return { ok: true, value: undefined };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(combined);
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "El cuerpo JSON tiene una codificación inválida.", extraHeaders),
    };
  }

  if (text.trim().length === 0) {
    return { ok: true, value: undefined };
  }

  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "El cuerpo enviado no es un JSON válido.", extraHeaders),
    };
  }
}

/**
 * Inspects the raw pathname in `request.url` BEFORE URL normalization so
 * encoded path separators or dot-segments (%2f, %5c, %2e, ..) are rejected.
 */
export function extractRawPathname(rawUrl: string): string {
  const withoutScheme = rawUrl.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]*/, "");
  const queryIdx = withoutScheme.indexOf("?");
  const hashIdx = withoutScheme.indexOf("#");
  let end = withoutScheme.length;
  if (queryIdx !== -1 && queryIdx < end) end = queryIdx;
  if (hashIdx !== -1 && hashIdx < end) end = hashIdx;
  return withoutScheme.slice(0, end);
}

export function hasSuspiciousPathSequence(rawPathSegment: string): boolean {
  const lower = rawPathSegment.toLowerCase();
  return (
    lower.includes("%2f") ||
    lower.includes("%5c") ||
    lower.includes("%2e") ||
    lower.includes("..") ||
    lower.includes("/") ||
    lower.includes("\\")
  );
}

export function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function parseDelayMs(raw: string | null): number {
  if (!raw) {
    return 0;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.min(Math.floor(parsed), 2000);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
