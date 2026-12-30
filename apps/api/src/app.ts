import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  createOrderSchema,
  formatValidationErrors,
  listOrdersQuerySchema,
  loginSchema,
  orderAttemptKeySchema,
  registerSchema,
  updateOrderStatusSchema,
} from "@roda/shared";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  loginWorkshop,
  lookupSession,
  registerWorkshop,
  revokeSession,
  SESSION_COOKIE_NAME,
} from "./auth/service.js";
import type { LocalDatabase } from "./db/client.js";
import { parseCookies, readJsonBody } from "./http/request.js";
import { sendJson } from "./http/response.js";
import {
  createOrder,
  createOrderForAttempt,
  getOrderAttempt,
  getOrderDetail,
  listOrders,
  updateOrderStatus,
} from "./orders/service.js";

export interface ApiServerOptions {
  database?: LocalDatabase;
  isProduction?: boolean;
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: ApiServerOptions,
): Promise<void> {
  // Separamos la consulta para reconocer la misma ruta aunque reciba parámetros.
  const pathname = request.url?.split("?", 1)[0];
  const isProduction = options.isProduction ?? process.env.NODE_ENV === "production";

  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (options.database && request.method === "POST" && pathname === "/api/auth/register") {
    const body = await readJsonBody(request);
    if (!body.ok) {
      const headers = body.status === 413 ? { Connection: "close" } : undefined;
      sendJson(response, body.status, { message: body.message }, headers);
      return;
    }

    const parsed = registerSchema.safeParse(body.value);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error));
      return;
    }

    const result = await registerWorkshop(options.database, parsed.data);
    if (!result.ok) {
      sendJson(response, result.status, { message: result.message });
      return;
    }

    sendJson(
      response,
      201,
      { workshop: result.workshop },
      { "Set-Cookie": buildSessionCookie(result.sessionToken, isProduction) },
    );
    return;
  }

  if (options.database && request.method === "POST" && pathname === "/api/auth/login") {
    const body = await readJsonBody(request);
    if (!body.ok) {
      const headers = body.status === 413 ? { Connection: "close" } : undefined;
      sendJson(response, body.status, { message: body.message }, headers);
      return;
    }

    const parsed = loginSchema.safeParse(body.value);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error));
      return;
    }

    const result = await loginWorkshop(options.database, parsed.data);
    if (!result.ok) {
      sendJson(response, result.status, { message: result.message });
      return;
    }

    sendJson(
      response,
      200,
      { workshop: result.workshop },
      { "Set-Cookie": buildSessionCookie(result.sessionToken, isProduction) },
    );
    return;
  }

  if (options.database && request.method === "GET" && pathname === "/api/auth/me") {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers =
        rawToken && rawToken.length > 0
          ? { "Set-Cookie": buildClearSessionCookie(isProduction) }
          : undefined;
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    sendJson(response, 200, { workshop: session.workshop });
    return;
  }

  if (options.database && request.method === "POST" && pathname === "/api/auth/logout") {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    revokeSession(options.database, rawToken);
    sendJson(response, 200, { ok: true }, { "Set-Cookie": buildClearSessionCookie(isProduction) });
    return;
  }

  if (options.database && request.method === "GET" && pathname === "/api/orders") {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (rawToken && rawToken.length > 0) {
        headers["Set-Cookie"] = buildClearSessionCookie(isProduction);
      }
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    const expectedWorkshop = request.headers["x-expected-workshop-id"];
    if (expectedWorkshop !== undefined && expectedWorkshop !== session.workshop.id) {
      sendJson(
        response,
        403,
        { message: "Cambió el taller de la sesión." },
        {
          "Cache-Control": "no-store",
        },
      );
      return;
    }

    const searchParams = new URL(request.url ?? "/api/orders", "http://127.0.0.1").searchParams;
    const rawQuery = Object.fromEntries(searchParams.entries());
    const parsed = listOrdersQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error), {
        "Cache-Control": "no-store",
      });
      return;
    }

    const result = listOrders(options.database, session.workshop.id, parsed.data);
    sendJson(response, 200, result, { "Cache-Control": "no-store" });
    return;
  }

  if (options.database && request.method === "POST" && pathname === "/api/orders") {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (rawToken && rawToken.length > 0) {
        headers["Set-Cookie"] = buildClearSessionCookie(isProduction);
      }
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    const body = await readJsonBody(request);
    if (!body.ok) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (body.status === 413) {
        headers.Connection = "close";
      }
      sendJson(response, body.status, { message: body.message }, headers);
      return;
    }

    const parsed = createOrderSchema.safeParse(body.value);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error), {
        "Cache-Control": "no-store",
      });
      return;
    }

    const order = createOrder(options.database, session.workshop.id, parsed.data);
    sendJson(response, 201, order, { "Cache-Control": "no-store" });
    return;
  }

  const orderAttemptMatch = pathname?.match(/^\/api\/orders\/attempts\/([^/]+)$/);
  if (
    options.database &&
    (request.method === "GET" || request.method === "PUT") &&
    orderAttemptMatch?.[1]
  ) {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (rawToken && rawToken.length > 0) {
        headers["Set-Cookie"] = buildClearSessionCookie(isProduction);
      }
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    const expectedHeader = request.headers["x-expected-workshop-id"];
    const expectedWorkshopId = typeof expectedHeader === "string" ? expectedHeader.trim() : "";
    if (!expectedWorkshopId) {
      sendJson(
        response,
        400,
        { message: "Falta el taller esperado." },
        { "Cache-Control": "no-store" },
      );
      return;
    }
    if (expectedWorkshopId !== session.workshop.id) {
      sendJson(
        response,
        403,
        { message: "Cambió el taller de la sesión." },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    let decodedKey: string;
    try {
      decodedKey = decodeURIComponent(orderAttemptMatch[1]);
    } catch {
      sendJson(
        response,
        400,
        { message: "Identificador de intento inválido." },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const keyParsed = orderAttemptKeySchema.safeParse(decodedKey);
    if (!keyParsed.success) {
      sendJson(
        response,
        400,
        { message: "Identificador de intento inválido." },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (request.method === "GET") {
      const result = getOrderAttempt(options.database, session.workshop.id, keyParsed.data);
      if (!result.ok) {
        sendJson(
          response,
          result.status,
          {
            ...("code" in result ? { code: result.code } : {}),
            message: result.message,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      sendJson(response, 200, result.order, { "Cache-Control": "no-store" });
      return;
    }

    const body = await readJsonBody(request);
    if (!body.ok) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (body.status === 413) {
        headers.Connection = "close";
      }
      sendJson(response, body.status, { message: body.message }, headers);
      return;
    }

    const parsed = createOrderSchema.safeParse(body.value);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error), {
        "Cache-Control": "no-store",
      });
      return;
    }

    const result = createOrderForAttempt(
      options.database,
      session.workshop.id,
      keyParsed.data,
      parsed.data,
    );
    if (!result.ok) {
      sendJson(
        response,
        result.status,
        { message: result.message },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    sendJson(response, result.status, result.order, { "Cache-Control": "no-store" });
    return;
  }

  const orderDetailMatch = pathname?.match(/^\/api\/orders\/([^/]+)$/);
  if (options.database && request.method === "GET" && orderDetailMatch?.[1]) {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (rawToken && rawToken.length > 0) {
        headers["Set-Cookie"] = buildClearSessionCookie(isProduction);
      }
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    const orderId = decodeURIComponent(orderDetailMatch[1]);
    const order = getOrderDetail(options.database, session.workshop.id, orderId);
    if (!order) {
      sendJson(response, 404, { message: "Orden no encontrada." }, { "Cache-Control": "no-store" });
      return;
    }

    sendJson(response, 200, order, { "Cache-Control": "no-store" });
    return;
  }

  const orderStatusMatch = pathname?.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (options.database && request.method === "PATCH" && orderStatusMatch?.[1]) {
    const cookies = parseCookies(request.headers.cookie);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    const session = lookupSession(options.database, rawToken);
    if (!session) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (rawToken && rawToken.length > 0) {
        headers["Set-Cookie"] = buildClearSessionCookie(isProduction);
      }
      sendJson(response, 401, { message: "Debes iniciar sesión para continuar." }, headers);
      return;
    }

    const body = await readJsonBody(request);
    if (!body.ok) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (body.status === 413) {
        headers.Connection = "close";
      }
      sendJson(response, body.status, { message: body.message }, headers);
      return;
    }

    const parsed = updateOrderStatusSchema.safeParse(body.value);
    if (!parsed.success) {
      sendJson(response, 400, formatValidationErrors(parsed.error), {
        "Cache-Control": "no-store",
      });
      return;
    }

    const allowSimulatedErrors = !isProduction && process.env.ALLOW_SIMULATED_ERRORS === "true";
    const searchParams = new URL(request.url ?? "/", "http://127.0.0.1").searchParams;
    const wantsSimulatedError =
      request.headers["x-simulate-error"] === "500" || searchParams.get("simulateError") === "500";
    if (allowSimulatedErrors && wantsSimulatedError) {
      sendJson(
        response,
        500,
        {
          code: "ORDER_STATUS_SIMULATED_FAILURE",
          message: "Error simulado del servidor al actualizar el estado. No se guardó el cambio.",
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const orderId = decodeURIComponent(orderStatusMatch[1]);
    const result = updateOrderStatus(options.database, session.workshop.id, orderId, parsed.data);
    if (!result.ok) {
      sendJson(
        response,
        result.status,
        {
          ...(result.code ? { code: result.code } : {}),
          message: result.message,
          ...(result.currentOrder ? { currentOrder: result.currentOrder } : {}),
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    sendJson(response, 200, result.order, { "Cache-Control": "no-store" });
    return;
  }

  sendJson(response, 404, { message: "Ruta no encontrada." });
}

// Construye el servidor HTTP sin abrir el puerto al importar el módulo.
export function createApiServer(options: ApiServerOptions = {}): Server {
  return createServer((request, response) => {
    void handleRequest(request, response, options).catch((error: unknown) => {
      console.error("Error interno en Roda API:", error);
      if (!response.headersSent) {
        sendJson(response, 500, { message: "Ocurrió un error interno en el servidor." });
      } else {
        response.end();
      }
    });
  });
}
