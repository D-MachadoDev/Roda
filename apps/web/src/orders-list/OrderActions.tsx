import type { OrderStatus, OrderSummary } from "@roda/shared";
import { useEffect, useRef, useState } from "react";
import { ApiError, updateOrderStatus } from "../lib/api";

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
  | { kind: "whatsapp"; label: string; href: string }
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
      return order.budgetTotalCop > 0
        ? {
            kind: "transition",
            label: "Pedir aprobación",
            nextStatus: "awaiting_approval",
            prominent: false,
          }
        : {
            kind: "transition",
            label: "Pasar a En reparación",
            nextStatus: "in_repair",
            prominent: false,
          };
    case "awaiting_approval":
      if (order.budgetDecision === "approved") {
        return {
          kind: "transition",
          label: "Pasar a En reparación",
          nextStatus: "in_repair",
          prominent: true,
        };
      }
      return {
        kind: "whatsapp",
        label: "Enviar por WhatsApp",
        href: buildWhatsAppShareUrl({
          publicUrl: buildPublicTrackingUrl(order.publicToken),
          orderId: order.id,
          equipmentLabel: order.equipmentLabel,
          customerPhone: order.customerPhone,
        }),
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

export interface OrderActionProps {
  order: OrderSummary;
  onOpen: (id: string) => void;
  onRefresh: () => void;
  onSessionCheck: () => void;
}

export function useOrderAction({ order, onRefresh, onSessionCheck }: OrderActionProps) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [isUncertain, setUncertain] = useState(false);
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
    if (busy.current || isPending || order.version === undefined || order.status === status) return;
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

  return { error, isPending, isUncertain, primaryAction, changeOrderStatus };
}

export function OrderPrimaryAction({
  action,
  open,
  showDetail = true,
}: {
  action: ReturnType<typeof useOrderAction>;
  open: () => void;
  showDetail?: boolean;
}) {
  const { error, isPending, primaryAction, changeOrderStatus } = action;
  return (
    <>
      {error && (
        <p className="text-sm font-semibold text-ot-error" role="alert">
          {error}
        </p>
      )}
      {primaryAction.kind === "whatsapp" && (
        <a
          href={primaryAction.href}
          target="_blank"
          rel="noopener noreferrer"
          className="ot-btn flex min-h-11 w-full items-center justify-center rounded-md bg-ot-action px-4 py-2 text-[14.5px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
        >
          {primaryAction.label}
        </a>
      )}

      {primaryAction.kind === "transition" && (
        <button
          type="button"
          disabled={isPending}
          aria-busy={isPending}
          onClick={() => void changeOrderStatus(primaryAction.nextStatus)}
          className={`ot-btn min-h-11 w-full rounded-md px-4 py-2 text-[14.5px] font-bold disabled:opacity-60 ${
            primaryAction.prominent
              ? "bg-ot-action font-extrabold text-ot-on-action hover:bg-ot-action-hover"
              : "border border-ot-control bg-ot-paper text-ot-ink hover:bg-ot-surface-alt"
          }`}
        >
          {primaryAction.label}
        </button>
      )}

      {primaryAction.kind === "detail" && showDetail && (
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
