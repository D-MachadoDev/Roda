import { ORDER_STATUS_LABELS, ORDER_STATUSES, type OrderStatus } from "@roda/shared";

const stepLabels: Record<OrderStatus, string> = {
  received: "Recibido",
  diagnosing: "Revisión",
  awaiting_approval: "Aprobar",
  in_repair: "Reparación",
  ready: "Listo",
  delivered: "Entrega",
};

export interface StageProgressBarProps {
  status: OrderStatus;
  compact?: boolean;
  approvalLabel?: string;
}

export function StageProgressBar({
  status,
  compact = false,
  approvalLabel,
}: StageProgressBarProps) {
  const activeIndex = ORDER_STATUSES.indexOf(status);
  const allDone = status === "delivered";
  const statusLabel =
    status === "awaiting_approval" && approvalLabel ? approvalLabel : ORDER_STATUS_LABELS[status];

  return (
    <fieldset
      className={compact ? "ot-progress ot-progress-compact" : "ot-progress"}
      aria-label={`Avance: ${statusLabel} (paso ${activeIndex + 1} de ${ORDER_STATUSES.length})`}
    >
      <div className="ot-progress-track" aria-hidden="true">
        {ORDER_STATUSES.map((step, index) => {
          const state =
            allDone || index < activeIndex ? "done" : index === activeIndex ? "active" : "pending";
          return <span key={step} className="ot-progress-seg" data-state={state} />;
        })}
      </div>
      <div className="ot-progress-labels" aria-hidden="true">
        {ORDER_STATUSES.map((step, index) => {
          const isCurrent = index === activeIndex;
          const isDone = allDone || index < activeIndex;
          return (
            <span
              key={step}
              className="ot-progress-label"
              data-state={isCurrent ? "active" : isDone ? "done" : "pending"}
            >
              {step === "awaiting_approval" && approvalLabel ? approvalLabel : stepLabels[step]}
            </span>
          );
        })}
      </div>
    </fieldset>
  );
}
