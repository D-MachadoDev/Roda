import { ORDER_STATUS_LABELS, type OrderStatus } from "@roda/shared";

const PROGRESS_STEPS = [
  { key: "received", label: "Recibido" },
  { key: "review", label: "Revisión" },
  { key: "approval", label: "Aprobar" },
  { key: "delivery", label: "Entrega" },
] as const;

function mapStatusToStepIndex(status: OrderStatus): {
  activeIndex: number;
  allDone: boolean;
} {
  switch (status) {
    case "received":
      return { activeIndex: 0, allDone: false };
    case "diagnosing":
      return { activeIndex: 1, allDone: false };
    case "awaiting_approval":
      return { activeIndex: 2, allDone: false };
    case "in_repair":
    case "ready":
      return { activeIndex: 3, allDone: false };
    case "delivered":
      return { activeIndex: 3, allDone: true };
  }
}

export interface StageProgressBarProps {
  status: OrderStatus;
  compact?: boolean;
}

export function StageProgressBar({ status, compact = false }: StageProgressBarProps) {
  const { activeIndex, allDone } = mapStatusToStepIndex(status);
  const statusLabel = ORDER_STATUS_LABELS[status];

  return (
    <fieldset
      className={compact ? "ot-progress ot-progress-compact" : "ot-progress"}
      aria-label={`Avance: ${statusLabel} (paso ${activeIndex + 1} de 4)`}
    >
      <div className="ot-progress-track" aria-hidden="true">
        {PROGRESS_STEPS.map((step, index) => {
          const state =
            allDone || index < activeIndex ? "done" : index === activeIndex ? "active" : "pending";
          return <span key={step.key} className="ot-progress-seg" data-state={state} />;
        })}
      </div>
      <div className="ot-progress-labels" aria-hidden="true">
        {PROGRESS_STEPS.map((step, index) => {
          const isCurrent = !allDone && index === activeIndex;
          const isDone = allDone || index < activeIndex;
          return (
            <span
              key={step.key}
              className="ot-progress-label"
              data-state={isCurrent ? "active" : isDone ? "done" : "pending"}
            >
              {step.label}
            </span>
          );
        })}
      </div>
    </fieldset>
  );
}
