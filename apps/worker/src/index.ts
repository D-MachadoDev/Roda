import {
  handleAuthProviders,
  handleEmailStart,
  handleEmailVerify,
  handleUpdateProfile,
} from "./auth-oauth.js";
import type { Env } from "./env.js";
import { handleGoogleCallback, handleGoogleStart } from "./google.js";
import {
  applySecurityHeaders,
  errorResponse,
  extractRawPathname,
  hasSuspiciousPathSequence,
} from "./http.js";
import { handleGetOrderAttempt, handlePutOrderAttempt } from "./order-attempts.js";
import { handleOrderBudget } from "./order-budget.js";
import { handleUpdateOrderStatus } from "./order-status.js";
import {
  handleCreateOrder,
  handleGetOrder,
  handleListOrders,
  handleUpdateCustomerEmail,
} from "./orders.js";
import { handlePasswordForgot, handlePasswordReset } from "./password-reset.js";
import { deletePhoto, readPhoto, rotatePublicLink, uploadPhoto } from "./photos.js";
import { handleBudgetDecision, handleGetPublicOrder } from "./public-budget.js";
import { handleRequestBudgetOtp } from "./public-budget-send.js";
import { handleVerifyBudgetOtp } from "./public-budget-verify.js";
import {
  handleDemoLogin,
  handleHealth,
  handleLogin,
  handleLogout,
  handleMe,
  handleRegister,
  requireAuth,
} from "./session.js";

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

async function routeApi(
  request: Request,
  env: Env,
  url: URL,
  rawPathname: string,
  outbound: typeof fetch,
  context?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  if (rawPathname.split("/").some(hasSuspiciousPathSequence))
    return errorResponse(400, "Ruta inválida.");
  const method = request.method.toUpperCase();
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/health") {
    return handleHealth(env);
  }

  if (method === "POST" && pathname === "/api/auth/register") {
    return handleRegister(request, env, url);
  }
  if (method === "POST" && pathname === "/api/auth/login") {
    return handleLogin(request, env, url);
  }
  if (method === "POST" && pathname === "/api/auth/demo") {
    return handleDemoLogin(request, env, url);
  }
  if (method === "POST" && pathname === "/api/auth/logout") {
    return handleLogout(request, env, url);
  }
  if (method === "GET" && pathname === "/api/auth/providers") {
    return handleAuthProviders(env, url);
  }
  if (method === "GET" && pathname === "/api/auth/google/start") {
    return handleGoogleStart(env, url);
  }
  if (method === "GET" && pathname === "/api/auth/google/callback") {
    return handleGoogleCallback(request, env, url, outbound);
  }
  if (method === "POST" && pathname === "/api/auth/password/forgot") {
    return handlePasswordForgot(request, env, outbound, context);
  }
  if (method === "POST" && pathname === "/api/auth/password/reset") {
    return handlePasswordReset(request, env);
  }
  if (method === "POST" && pathname === "/api/auth/email/start") {
    return handleEmailStart(request, env, outbound);
  }
  if (method === "GET" && pathname === "/api/auth/email/verify") {
    return handleEmailVerify(env, url);
  }
  if (method === "PATCH" && pathname === "/api/auth/profile") {
    const auth = await requireAuth(request, env, url);
    if (!auth.ok) return auth.response;
    const expectedWorkshopId = request.headers.get("X-Expected-Workshop-Id");
    if (expectedWorkshopId !== null && expectedWorkshopId !== auth.workshop.id) {
      return errorResponse(403, "La sesión cambió. Verifica el taller activo.");
    }
    return handleUpdateProfile(request, env, auth.workshop);
  }
  if (method === "GET" && pathname === "/api/auth/me") {
    return handleMe(request, env, url);
  }

  if (method === "GET" && pathname === "/api/orders") {
    return handleListOrders(request, env, url);
  }
  if (method === "POST" && pathname === "/api/orders") {
    return handleCreateOrder(request, env, url);
  }

  if (pathname.startsWith("/api/orders/attempts/")) {
    const rawKey = pathname.slice("/api/orders/attempts/".length);
    if (!rawKey.includes("/")) {
      const key = safeDecodeSegment(rawKey);
      if (method === "GET") {
        return handleGetOrderAttempt(request, env, url, key);
      }
      if (method === "PUT") {
        return handlePutOrderAttempt(request, env, url, key);
      }
    }
  }

  if (pathname.startsWith("/api/orders/")) {
    const rest = pathname.slice("/api/orders/".length);
    const parts = rest.split("/");
    if (parts.length === 1 && parts[0]) {
      if (method === "GET") {
        return handleGetOrder(request, env, url, safeDecodeSegment(parts[0]));
      }
    } else if (parts.length === 2 && parts[0] && parts[1] === "status") {
      if (method === "PATCH") {
        return handleUpdateOrderStatus(request, env, url, safeDecodeSegment(parts[0]));
      }
    } else if (
      parts[0] &&
      parts[1] === "customer-email" &&
      parts.length === 2 &&
      method === "PATCH"
    ) {
      return handleUpdateCustomerEmail(request, env, url, safeDecodeSegment(parts[0]));
    } else if (parts[0] && parts[1] === "budget" && parts.length === 2 && method === "PATCH") {
      return handleOrderBudget(request, env, url, safeDecodeSegment(parts[0]), "edit");
    } else if (parts[0] && parts[1] === "budget-revisions") {
      const orderId = safeDecodeSegment(parts[0]);
      if (parts.length === 2 && method === "POST")
        return handleOrderBudget(request, env, url, orderId, "propose");
      if (parts.length === 3 && parts[2] && method === "DELETE")
        return handleOrderBudget(request, env, url, orderId, "cancel", safeDecodeSegment(parts[2]));
    } else if (parts[0] && (parts[1] === "photos" || parts[1] === "public-link")) {
      const orderId = safeDecodeSegment(parts[0]);
      if (!/^OT-[A-F0-9]{8}$/.test(orderId)) return errorResponse(404, "Orden no encontrada.");
      const auth = await requireAuth(request, env, url);
      if (!auth.ok) return auth.response;
      const { id: workshopId } = auth.workshop;
      if (method === "GET" && parts.length === 3 && parts[1] === "photos" && parts[2]) {
        return readPhoto(env, safeDecodeSegment(parts[2]), { orderId, workshopId });
      }
      if (method === "DELETE" && parts.length === 3 && parts[1] === "photos" && parts[2]) {
        if (request.headers.get("X-Expected-Workshop-Id") !== workshopId)
          return errorResponse(403, "Cambió el taller de la sesión.");
        return deletePhoto(env, orderId, safeDecodeSegment(parts[2]), workshopId);
      }
      if (method === "POST" && parts.length === 2) {
        const expectedWorkshop = request.headers.get("X-Expected-Workshop-Id");
        if (parts[1] === "photos" && expectedWorkshop !== workshopId)
          return errorResponse(403, "Cambió el taller de la sesión.");
        if (parts[1] === "public-link") return rotatePublicLink(env, orderId, workshopId);
        return uploadPhoto(request, env, orderId, workshopId);
      }
    }
  }

  if (pathname.startsWith("/api/public/orders/")) {
    const rest = pathname.slice("/api/public/orders/".length);
    const parts = rest.split("/");
    const token = parts[0];
    if (!token || !/^[A-Za-z0-9_-]{32}$/.test(token))
      return errorResponse(404, "No encontramos una orden con este enlace.");
    if (parts.length === 3 && method === "GET" && parts[1] === "photos" && parts[2])
      return readPhoto(env, safeDecodeSegment(parts[2]), { token });
    if (parts.length === 1 && parts[0] && method === "GET") {
      return handleGetPublicOrder(env, safeDecodeSegment(parts[0]));
    }
    if (parts.length === 2 && parts[0] && parts[1] === "budget-decision" && method === "POST") {
      return handleBudgetDecision(request, env, safeDecodeSegment(parts[0]));
    }
    if (
      parts.length === 3 &&
      parts[0] &&
      parts[1] === "budget-decision" &&
      parts[2] === "request-code" &&
      method === "POST"
    ) {
      return handleRequestBudgetOtp(request, env, safeDecodeSegment(parts[0]), outbound);
    }
    if (
      parts.length === 3 &&
      parts[0] &&
      parts[1] === "budget-decision" &&
      parts[2] === "verify" &&
      method === "POST"
    ) {
      return handleVerifyBudgetOtp(request, env, safeDecodeSegment(parts[0]));
    }
  }

  return errorResponse(404, "Ruta no encontrada.");
}

async function handleStaticAsset(request: Request, env: Env): Promise<Response> {
  if (!env.ASSETS) {
    return errorResponse(404, "Recurso no encontrado.", {
      "Cache-Control": "no-store",
    });
  }

  const rawPathname = extractRawPathname(request.url);
  if (rawPathname.split("/").some(hasSuspiciousPathSequence))
    return errorResponse(400, "Ruta inválida.");
  const isServiceWorker = rawPathname === "/sw.js";
  const assetResponse = await env.ASSETS.fetch(request);

  if (assetResponse.status === 304) {
    const headers = new Headers(assetResponse.headers);
    applySecurityHeaders(headers);
    if (isServiceWorker) headers.set("Cache-Control", "no-cache");
    return new Response(null, {
      status: 304,
      statusText: assetResponse.statusText,
      headers,
    });
  }

  const contentType = (assetResponse.headers.get("content-type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();

  // Never serve the SPA HTML fallback for missing hashed assets or let it be cached.
  if (!assetResponse.ok || contentType === "text/html" || contentType === "application/xhtml+xml") {
    await assetResponse.body?.cancel();
    const headers = new Headers();
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    applySecurityHeaders(headers);
    return new Response("Not Found", { status: 404, headers });
  }

  const headers = new Headers(assetResponse.headers);
  applySecurityHeaders(headers);
  if (isServiceWorker) headers.set("Cache-Control", "no-cache");
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
}

export function createWorker(outbound: typeof fetch = fetch) {
  return {
    async fetch(
      request: Request,
      env: Env,
      context?: { waitUntil(promise: Promise<unknown>): void },
    ): Promise<Response> {
      const url = new URL(request.url);
      const rawPathname = extractRawPathname(request.url);

      if (
        url.pathname === "/api" ||
        url.pathname.startsWith("/api/") ||
        rawPathname.startsWith("/api/")
      ) {
        try {
          return await routeApi(request, env, url, rawPathname, outbound, context);
        } catch {
          console.error("Unhandled worker request failure.");
          return errorResponse(500, "Ocurrió un error interno en el servidor.");
        }
      }

      if (
        url.pathname === "/sw.js" ||
        url.pathname.startsWith("/assets/") ||
        rawPathname.startsWith("/assets/")
      ) {
        return handleStaticAsset(request, env);
      }

      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        const headers = new Headers(assetResponse.headers);
        applySecurityHeaders(headers);
        if (url.pathname === "/restablecer-contrasena") headers.set("Cache-Control", "no-store");
        return new Response(assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }

      return errorResponse(404, "Ruta no encontrada.");
    },
  };
}

export default createWorker();
