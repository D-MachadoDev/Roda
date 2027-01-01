import type { OrderStatus, OrderSummary } from "@roda/shared";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ApiError, updateOrderStatus } from "../lib/api";
import { stageBlockReason } from "../stage-availability";

export function buildPublicTrackingUrl(token: string): string {
  const encoded = encodeURIComponent(token);
  if (typeof window !== "undefined" && window.location.origin) {
    return `${window.location.origin}/seguimiento/${encoded}`;
  }
  return `/seguimiento/${encoded}`;
}

function buildWhatsAppShareUrl(params: {
  publicUrl: string;
  orderId: string;
  equipmentLabel: string;
  customerPhone?: string;
}): string {
  const digits = (params.customerPhone ?? "").replace(/\D/g, "");
  let waPhone = "";
  if (digits.length === 10 && digits.startsWith("3")) {
    waPhone = `57${digits}`;
  } else if (digits.length >= 7 && digits.length <= 15) {
    waPhone = digits;
  }

  const text = `Hola, aquí puedes revisar el avance y presupuesto de tu orden ${params.orderId} (${params.equipmentLabel}): ${params.publicUrl}`;
  const encodedText = encodeURIComponent(text);
  return waPhone
    ? `https://wa.me/${waPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export function formatCop(amount: number) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(amount);
}

function resolvePrimaryAction(
  order: OrderSummary,
):
  | { kind: "transition"; label: string; nextStatus: OrderStatus; prominent: boolean }
  | { kind: "detail"; label: string } {
  switch (order.status) {
    case "received":
      return {
        kind: "transition",
        label: "Iniciar diagnóstico",
        nextStatus: "diagnosing",
        prominent: false,
      };
    case "diagnosing":
      if (order.budgetVerificationState === "approved_verified") {
        return {
          kind: "transition",
          label: "Pasar a En reparación",
          nextStatus: "in_repair",
          prominent: true,
        };
      }
      if (!canShareBudget(order)) return { kind: "detail", label: "Ver presupuesto" };
      return {
        kind: "transition",
        label: "Pedir aprobación",
        nextStatus: "awaiting_approval",
        prominent: false,
      };
    case "awaiting_approval":
      return {
        kind: "transition",
        label: "Pasar a En reparación",
        nextStatus: "in_repair",
        prominent: true,
      };
    case "in_repair":
      return {
        kind: "transition",
        label: "Pasar a Listo para entregar",
        nextStatus: "ready",
        prominent: false,
      };
    case "ready":
      return {
        kind: "transition",
        label: "Marcar como entregada",
        nextStatus: "delivered",
        prominent: false,
      };
    case "delivered":
      return {
        kind: "detail",
        label: "Ver detalle",
      };
  }
}

function canShareBudget(order: OrderSummary) {
  return (
    order.budgetVerificationState !== "missing_budget" &&
    order.budgetVerificationState !== "rejected_verified"
  );
}

export interface OrderActionProps {
  order: OrderSummary;
  onOpen: (id: string) => void;
  onRefresh: () => void;
  onSessionCheck: () => void;
}

export function useOrderAction({ order: summary, onRefresh, onSessionCheck }: OrderActionProps) {
  const [serverOrder, setServerOrder] = useState<OrderSummary>();
  const order =
    serverOrder && (serverOrder.version ?? 0) >= (summary.version ?? 0) ? serverOrder : summary;
  const reasonId = useId();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [isUncertain, setUncertain] = useState(false);
  const focusOrigin = useRef<Element | null>(null);
  const current = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const isPending = pending || isUncertain || order.version === undefined;
  const primaryAction = resolvePrimaryAction(order);

  async function changeOrderStatus(status: OrderStatus) {
    if (
      busy.current ||
      isPending ||
      order.version === undefined ||
      order.status === status ||
      stageBlockReason(order, status)
    )
      return;
    focusOrigin.current = document.activeElement;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await updateOrderStatus(order.id, {
        status,
        expectedVersion: order.version,
        clientRequestId: crypto.randomUUID(),
      });
      if (current.current) onRefresh();
    } catch (failure) {
      if (!current.current) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        onSessionCheck();
        return;
      }
      if (failure instanceof ApiError && failure.status === 409) {
        const latest = failure.currentOrder;
        if (
          latest?.id === order.id &&
          typeof latest.version === "number" &&
          latest.version >= order.version
        ) {
          setServerOrder(latest);
          setError(failure.message);
          return;
        }
      }
      if (
        !(failure instanceof ApiError) ||
        failure.status === 0 ||
        failure.status >= 500 ||
        failure.code === "ORDER_STATUS_CONFLICT"
      ) {
        setUncertain(true);
        setError(
          "El estado puede haber cambiado. Abre el detalle para comprobarlo antes de intentar otro cambio.",
        );
      } else {
        setError(failure.message);
      }
    } finally {
      busy.current = false;
      if (current.current) setPending(false);
    }
  }

  return {
    order,
    error,
    isPending,
    isUncertain,
    primaryAction,
    changeOrderStatus,
    reasonId,
    focusOrigin,
  };
}

export function OrderPrimaryAction({
  action,
  open,
  showDetail = true,
  showBlockedDetail = true,
}: {
  action: ReturnType<typeof useOrderAction>;
  open: () => void;
  showDetail?: boolean;
  showBlockedDetail?: boolean;
}) {
  const { order, error, isPending, primaryAction, changeOrderStatus, reasonId, focusOrigin } =
    action;
  const blocked =
    primaryAction.kind === "transition" ? stageBlockReason(order, primaryAction.nextStatus) : null;
  const reason = blocked;
  const share =
    (order.status === "awaiting_approval" && blocked && canShareBudget(order)) ||
    (Boolean(blocked) && order.hasPendingBudgetRevision);
  const alert = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (error && (active === document.body || active === focusOrigin.current)) {
      alert.current?.focus({ preventScroll: true });
    }
  }, [error, focusOrigin]);
  return (
    <>
      {error && (
        <p ref={alert} tabIndex={-1} className="text-sm font-semibold text-ot-error" role="alert">
          {error}
        </p>
      )}
      {primaryAction.kind === "transition" && (
        <button
          type="button"
          disabled={Boolean(blocked)}
          aria-disabled={isPending || undefined}
          aria-busy={isPending}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => void changeOrderStatus(primaryAction.nextStatus)}
          className={`ot-btn min-h-11 w-full rounded-md px-4 py-2 text-[14.5px] font-bold disabled:opacity-60 aria-disabled:opacity-60 ${
            primaryAction.prominent
              ? "bg-ot-action font-extrabold text-ot-on-action hover:bg-ot-action-hover"
              : "border border-ot-control bg-ot-paper text-ot-ink hover:bg-ot-surface-alt"
          }`}
        >
          {blocked && (
            <span aria-hidden="true" className="ot-blocked-label">
              Bloqueado ·{" "}
            </span>
          )}
          {primaryAction.label}
        </button>
      )}

      {reason && (
        <p id={reasonId} className="mt-1 text-[13px] text-ot-secondary">
          {!showDetail && <strong>Bloqueado · </strong>}
          {reason}
        </p>
      )}
      {share && (
        <a
          href={buildWhatsAppShareUrl({
            publicUrl: buildPublicTrackingUrl(order.publicToken),
            orderId: order.id,
            equipmentLabel: order.equipmentLabel,
            customerPhone: order.customerPhone,
          })}
          target="_blank"
          rel="noopener noreferrer"
          className="ot-share-next inline-flex min-h-11 items-center font-semibold text-ot-link underline"
        >
          <span className={showDetail ? undefined : "sr-only"}>Compartir presupuesto por </span>
          WhatsApp
        </a>
      )}
      {blocked && !share && showBlockedDetail && (
        <button
          type="button"
          onClick={open}
          className="inline-flex min-h-11 items-center font-semibold text-ot-link underline"
        >
          Ver presupuesto
        </button>
      )}
      {primaryAction.kind === "detail" && (showDetail || primaryAction.label !== "Ver detalle") && (
        <button
          type="button"
          onClick={open}
          className="ot-btn flex min-h-11 w-full items-center justify-center rounded-md border border-ot-control bg-ot-paper px-4 py-2 text-[14.5px] font-bold text-ot-ink hover:bg-ot-surface-alt"
        >
          {primaryAction.label}
        </button>
      )}
    </>
  );
}
