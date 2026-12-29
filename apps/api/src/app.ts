import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { sendJson } from "./http/response.js";

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  // Separamos la consulta para reconocer la misma ruta aunque reciba parámetros.
  const pathname = request.url?.split("?", 1)[0];

  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  sendJson(response, 404, { message: "Ruta no encontrada." });
}

// Construye el servidor HTTP sin abrir el puerto al importar el módulo.
export function createApiServer(): Server {
  return createServer(handleRequest);
}
