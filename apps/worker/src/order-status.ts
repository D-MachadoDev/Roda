import {
  formatValidationErrors,
  isBudgetGatedStatus,
  isBudgetRevisionGatedStatus,
  updateOrderStatusSchema,
} from "@roda/shared";
import { computeBudgetHash, computeBudgetVerificationState } from "./budget-policy.js";
import { findPendingRevision } from "./budget-revision-data.js";
import { generateEntityId } from "./crypto.js";
import { type BudgetItemDbRow, buildOrderDetail, findOwnedOrder } from "./db.js";
import { canSimulateErrors, type Env } from "./env.js";
import { errorResponse, jsonResponse, readJsonBody } from "./http.js";

import { requireAuth } from "./session.js";
export async function handleUpdateOrderStatus(
  request: Request,
  env: Env,
  url: URL,
  orderId: string,
): Promise<Response> {
  const auth = await requireAuth(request, env, url);
  if (!auth.ok) return auth.response;

  const order = await findOwnedOrder(env.DB, orderId, auth.workshop.id);
  if (!order) {
    return errorResponse(404, "Orden no encontrada.");
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateOrderStatusSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonResponse(formatValidationErrors(parsed.error), { status: 400 });
  }

  if (canSimulateErrors(env)) {
    const shouldSimulateError =
      request.headers.get("x-simulate-error") === "500" ||
      url.searchParams.get("simulateError") === "500";
    if (shouldSimulateError) {
      return jsonResponse(
        {
          code: "ORDER_STATUS_SIMULATED_FAILURE",
          message: "Error simulado del servidor al actualizar el estado. No se guardó el cambio.",
        },
        { status: 500 },
      );
    }
  }

  const now = new Date().toISOString();
  const { status, note, expectedVersion, clientRequestId } = parsed.data;
  const currentVersion = order.version ?? 1;

  // 1. Reconciliación idempotente si esta solicitud ya se confirmó
  if (clientRequestId) {
    const existing = await env.DB.prepare(
      `SELECT id FROM order_status_events WHERE order_id = ? AND client_request_id = ? LIMIT 1`,
    )
      .bind(order.id, clientRequestId)
      .first<{ id: string }>();
    if (existing) {
      return jsonResponse(await buildOrderDetail(env.DB, order), { status: 200 });
    }
  }

  if (expectedVersion === undefined) {
    return jsonResponse(
      {
        code: "ORDER_VERSION_REQUIRED",
        message:
          "Falta la versión actual de la orden. Recarga la página antes de cambiar el estado.",
        currentOrder: await buildOrderDetail(env.DB, order),
      },
      { status: 428 },
    );
  }

  const gatePendingRevision = isBudgetRevisionGatedStatus(status);
  if (gatePendingRevision && (await findPendingRevision(env.DB, order.id))) {
    return jsonResponse(
      {
        code: "BUDGET_REVISION_PENDING",
        message: "Hay un incremento de presupuesto pendiente de respuesta del cliente.",
        currentOrder: await buildOrderDetail(env.DB, order),
      },
      { status: 409 },
    );
  }

  if (order.status === status && !note) {
    if (currentVersion !== expectedVersion) {
      return jsonResponse(
        {
          code: "ORDER_STATUS_CONFLICT",
          message:
            "La orden cambió en otro dispositivo o pestaña antes de guardar tu cambio. Revisa el estado actual antes de volver a cambiarlo.",
          currentOrder: await buildOrderDetail(env.DB, order),
        },
        { status: 409 },
      );
    }
    return jsonResponse(await buildOrderDetail(env.DB, order), { status: 200 });
  }

  let requiredBudgetHash: string | null = null;
  if (isBudgetGatedStatus(status)) {
    const itemsRes = await env.DB.prepare(
      "SELECT description, quantity, unit_price_cop FROM budget_items WHERE order_id = ? ORDER BY position ASC",
    )
      .bind(order.id)
      .all<Pick<BudgetItemDbRow, "description" | "quantity" | "unit_price_cop">>();
    const items = itemsRes.results.map((row) => ({
      description: row.description,
      quantity: row.quantity,
      unitPriceCop: row.unit_price_cop,
    }));
    const currentHash = await computeBudgetHash(items);
    const verificationState = computeBudgetVerificationState({
      itemCount: items.length,
      budgetHash: currentHash,
      budgetDecision: order.budget_decision,
      budgetApprovalMethod: order.budget_approval_method,
      budgetApprovalHash: order.budget_approval_hash,
    });
    if (verificationState !== "approved_verified" || !currentHash) {
      return jsonResponse(
        {
          code: "BUDGET_APPROVAL_REQUIRED",
          budgetVerificationState: verificationState,
          message:
            "No puedes pasar a reparación, lista o entregada sin la aprobación verificada del presupuesto vigente.",
          currentOrder: await buildOrderDetail(env.DB, order),
        },
        { status: 409 },
      );
    }
    requiredBudgetHash = currentHash;
  }

  const eventNote = note ?? null;

  const baseGuard = note
    ? "id = ? AND workshop_id = ? AND version = ?"
    : "id = ? AND workshop_id = ? AND status IS NOT ? AND version = ?";
  const budgetGuard = requiredBudgetHash
    ? " AND EXISTS (SELECT 1 FROM budget_items bi WHERE bi.order_id = orders.id) AND budget_decision = 'approved' AND budget_approval_method IN ('email_otp', 'sms_otp') AND budget_approval_hash = ?"
    : "";
  const revisionGuard = gatePendingRevision
    ? " AND NOT EXISTS (SELECT 1 FROM budget_revisions WHERE order_id = orders.id AND status = 'pending')"
    : "";
  const batchGuard = baseGuard + budgetGuard + revisionGuard;

  const insertArgs = note
    ? [
        generateEntityId(),
        status,
        eventNote,
        clientRequestId ?? null,
        now,
        order.id,
        auth.workshop.id,
        expectedVersion,
        ...(requiredBudgetHash ? [requiredBudgetHash] : []),
      ]
    : [
        generateEntityId(),
        status,
        eventNote,
        clientRequestId ?? null,
        now,
        order.id,
        auth.workshop.id,
        status,
        expectedVersion,
        ...(requiredBudgetHash ? [requiredBudgetHash] : []),
      ];

  const updateArgs = note
    ? [
        status,
        now,
        order.id,
        auth.workshop.id,
        expectedVersion,
        ...(requiredBudgetHash ? [requiredBudgetHash] : []),
      ]
    : [
        status,
        now,
        order.id,
        auth.workshop.id,
        status,
        expectedVersion,
        ...(requiredBudgetHash ? [requiredBudgetHash] : []),
      ];

  let batchResults: Awaited<ReturnType<Env["DB"]["batch"]>>;
  try {
    batchResults = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO order_status_events (id, order_id, status, note, client_request_id, created_at)
         SELECT ?, id, ?, ?, ?, ?
         FROM orders
         WHERE ${batchGuard}`,
      ).bind(...insertArgs),
      env.DB.prepare(
        `UPDATE orders
         SET status = ?, version = version + 1, updated_at = ?
         WHERE ${batchGuard}`,
      ).bind(...updateArgs),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (clientRequestId && message.toLowerCase().includes("unique")) {
      const latest = await findOwnedOrder(env.DB, order.id, auth.workshop.id);
      if (latest) {
        return jsonResponse(await buildOrderDetail(env.DB, latest), {
          status: 200,
        });
      }
    }
    throw error;
  }

  const latest = await findOwnedOrder(env.DB, order.id, auth.workshop.id);
  if (!latest) {
    return errorResponse(404, "Orden no encontrada.");
  }

  const updateChanges =
    (batchResults[1] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0;

  if (updateChanges === 0) {
    if (clientRequestId) {
      const existing = await env.DB.prepare(
        `SELECT id FROM order_status_events WHERE order_id = ? AND client_request_id = ? LIMIT 1`,
      )
        .bind(order.id, clientRequestId)
        .first<{ id: string }>();
      if (existing) {
        return jsonResponse(await buildOrderDetail(env.DB, latest), {
          status: 200,
        });
      }
    }
    if (gatePendingRevision && (await findPendingRevision(env.DB, order.id))) {
      return jsonResponse(
        {
          code: "BUDGET_REVISION_PENDING",
          message: "Hay un incremento de presupuesto pendiente de respuesta del cliente.",
          currentOrder: await buildOrderDetail(env.DB, latest),
        },
        { status: 409 },
      );
    }
    if ((latest.version ?? 1) !== expectedVersion || requiredBudgetHash) {
      return jsonResponse(
        {
          code: "ORDER_STATUS_CONFLICT",
          message:
            "La orden cambió en otro dispositivo o pestaña antes de guardar tu cambio. Revisa el estado actual antes de volver a cambiarlo.",
          currentOrder: await buildOrderDetail(env.DB, latest),
        },
        { status: 409 },
      );
    }
  }

  return jsonResponse(await buildOrderDetail(env.DB, latest), { status: 200 });
}
