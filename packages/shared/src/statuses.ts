export const ORDER_STATUSES = [
  "received",
  "diagnosing",
  "awaiting_approval",
  "in_repair",
  "ready",
  "delivered",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type OrderStatusTone = "neutral" | "info" | "warning" | "accent" | "success" | "muted";

export interface OrderStatusMeta {
  readonly label: string;
  readonly description: string;
  readonly tone: OrderStatusTone;
}

// Textos y tonos centralizados para que taller, vista pública y API muestren el mismo mensaje.
export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusMeta> = {
  received: {
    label: "Recibido",
    description: "El equipo ingresó al taller y quedó registrado.",
    tone: "neutral",
  },
  diagnosing: {
    label: "En diagnóstico",
    description: "El técnico está revisando la falla reportada.",
    tone: "info",
  },
  awaiting_approval: {
    label: "Esperando aprobación",
    description: "El presupuesto está listo y espera tu respuesta.",
    tone: "warning",
  },
  in_repair: {
    label: "En reparación",
    description: "El trabajo aprobado está en curso.",
    tone: "accent",
  },
  ready: {
    label: "Listo para entregar",
    description: "La reparación terminó; ya puedes recoger tu equipo.",
    tone: "success",
  },
  delivered: {
    label: "Entregado",
    description: "El equipo fue entregado al cliente.",
    tone: "muted",
  },
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  received: ORDER_STATUS_META.received.label,
  diagnosing: ORDER_STATUS_META.diagnosing.label,
  awaiting_approval: ORDER_STATUS_META.awaiting_approval.label,
  in_repair: ORDER_STATUS_META.in_repair.label,
  ready: ORDER_STATUS_META.ready.label,
  delivered: ORDER_STATUS_META.delivered.label,
};

export const BUDGET_DECISIONS = ["approved", "rejected"] as const;

export type BudgetDecision = (typeof BUDGET_DECISIONS)[number];

// Exige aprobación del presupuesto vigente para respetar lo que el cliente autorizó.
export const BUDGET_GATED_STATUSES = [
  "in_repair",
  "ready",
  "delivered",
] as const satisfies readonly OrderStatus[];

export function isBudgetRevisionGatedStatus(status: OrderStatus): boolean {
  return status === "ready" || status === "delivered";
}

export function isBudgetGatedStatus(status: OrderStatus): boolean {
  return (BUDGET_GATED_STATUSES as readonly string[]).includes(status);
}
