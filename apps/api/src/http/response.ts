import type { ServerResponse } from "node:http";

// Aplica las cabeceras base de seguridad definidas en el prototipo.
function applySecurityHeaders(response: ServerResponse): void {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
}

// Responde en JSON UTF-8 con las cabeceras de seguridad comunes.
export function sendJson(
  response: ServerResponse,
  statusCode: number,
  data: unknown,
  extraHeaders?: Record<string, string>,
): void {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  applySecurityHeaders(response);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      response.setHeader(key, value);
    }
  }
  response.end(JSON.stringify(data));
}
