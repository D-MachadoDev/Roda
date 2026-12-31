import { type Env, isDemoLoginEnabled } from "../../apps/worker/src/env.js";
import { errorResponse } from "../../apps/worker/src/http.js";
import { createWorker } from "../../apps/worker/src/index.js";
import { readLocalBudgetEmail } from "./local-budget-email.js";

const DEMO_WORKSHOP_ID = "roda-demo-workshop";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const MAX_CAPTURED = 100;

interface CapturedCode {
  orderId: string;
  code: string;
  createdAt: string;
}

const captured: CapturedCode[] = [];
const localDoubleFetch: typeof fetch = async (input, init) => {
  const message = readLocalBudgetEmail(input, init);
  if (message) {
    if (captured.length >= MAX_CAPTURED) captured.shift();
    const { orderId, code } = message;
    captured.push({ orderId, code, createdAt: new Date().toISOString() });
  }
  return Response.json({ id: "local-email" });
};

const worker = createWorker(localDoubleFetch);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!isDemoLoginEnabled(env, url)) {
      return worker.fetch(request, { ...env, RESEND_API_KEY: undefined, EMAIL_FROM: undefined });
    }

    if (url.pathname === "/api/demo-email/messages" && request.method === "GET") {
      const token = url.searchParams.get("token") ?? "";
      if (!TOKEN_PATTERN.test(token)) return errorResponse(404, "Ruta no encontrada.");

      const order = await env.DB.prepare(
        "SELECT id FROM orders WHERE public_token = ? AND workshop_id = ? LIMIT 1",
      )
        .bind(token, DEMO_WORKSHOP_ID)
        .first<{ id: string }>();
      if (!order) return errorResponse(404, "Ruta no encontrada.");
      const messages = captured.filter((item) => item.orderId === order.id);
      return Response.json(
        { messages },
        { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    }

    return worker.fetch(request, {
      ...env,
      RESEND_API_KEY: "local-demo",
      EMAIL_FROM: "Roda <correo@roda.example.test>",
    });
  },
};
