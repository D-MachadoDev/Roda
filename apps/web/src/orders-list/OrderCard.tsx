import { ORDER_STATUS_LABELS, ORDER_STATUSES } from "@roda/shared";
import { PlateTag } from "../components/PlateTag";
import { StageProgressBar } from "../components/StageProgressBar";
import { StatusBadge } from "../components/StatusBadge";
import { stageBlockReason } from "../stage-availability";
import {
  buildPublicTrackingUrl,
  formatCop,
  type OrderActionProps,
  OrderPrimaryAction,
  useOrderAction,
} from "./OrderActions";

function formatShortDate(iso: string) {
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

export function OrderCard(props: OrderActionProps) {
  const { onOpen } = props;
  const action = useOrderAction(props);
  const { order, isPending, isUncertain, changeOrderStatus, reasonId } = action;
  const isPriority = order.status === "awaiting_approval" || isUncertain;
  const selectId = `status-select-${order.id}`;

  return (
    <li
      key={order.id}
      data-uncertain={isUncertain ? "true" : undefined}
      className={`ot-sheet flex flex-col justify-between gap-3 ${
        isPriority ? "ot-bay-card-priority" : ""
      } ${isUncertain ? "border-ot-warning-edge bg-ot-warning-bg/35" : ""}`}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="ot-section-title min-w-[min(100%,11rem)] flex-1">
            <button
              type="button"
              onClick={() => onOpen(order.id)}
              className="inline-flex min-h-11 items-center hover:underline hover:underline-offset-2"
            >
              {order.equipmentLabel}
            </button>
          </h2>
          <StatusBadge status={order.status} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PlateTag value={order.plateOrSerial} equipmentLabel={order.equipmentLabel} />
          <span className="ot-ident">{order.id}</span>
          {isUncertain && (
            <span className="inline-flex items-center rounded border border-ot-warning-edge bg-ot-warning-bg px-2 py-0.5 text-[12px] font-bold text-ot-warning">
              Estado por comprobar
            </span>
          )}
          {order.budgetVerificationState === "approved_verified" && (
            <span className="inline-flex items-center gap-1 rounded border border-ot-success-edge bg-ot-success-bg px-2 py-0.5 text-[12px] font-bold text-ot-success">
              <span>Aprobado</span>
            </span>
          )}
          {order.budgetVerificationState === "rejected_verified" && (
            <span className="inline-flex items-center gap-1 rounded border border-ot-error-edge bg-ot-error-bg px-2 py-0.5 text-[12px] font-bold text-ot-error">
              <span aria-hidden="true">×</span>
              <span>Rechazado</span>
            </span>
          )}
        </div>

        <StageProgressBar status={order.status} compact />

        <div className="flex flex-wrap items-end justify-between gap-2 border-t border-dashed border-ot-rule pt-2.5">
          <div className="min-w-0 text-[13.5px] text-ot-secondary">
            <p className="font-bold text-ot-ink">{order.customerName}</p>
            <p className="text-[12.5px] text-ot-muted ot-tabular">
              {order.customerPhone} · {formatShortDate(order.updatedAt)}
            </p>
          </div>
          <p className="text-[1.15rem] font-extrabold text-ot-ink ot-tabular whitespace-nowrap">
            {formatCop(order.budgetTotalCop)}
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        <OrderPrimaryAction action={action} open={() => onOpen(order.id)} showSelectReason />

        {/* Utilidades secundarias discretas sin competir con la acción principal */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ot-rule-soft pt-2 text-[13px]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpen(order.id)}
              data-order-id={order.id}
              className="inline-flex min-h-11 items-center font-semibold text-ot-link underline underline-offset-2"
            >
              Ver detalle<span className="sr-only"> · {order.equipmentLabel}</span>
            </button>
            <a
              href={buildPublicTrackingUrl(order.publicToken)}
              className="inline-flex min-h-11 items-center font-medium text-ot-secondary underline underline-offset-2"
            >
              Enlace cliente
            </a>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
            <label htmlFor={selectId} className="text-[12px] font-semibold text-ot-muted">
              Estado de {order.id}
            </label>
            <select
              id={selectId}
              value={order.status}
              disabled={isPending}
              aria-busy={isPending}
              aria-describedby={stageBlockReason(order, "delivered") ? reasonId : undefined}
              onChange={(event) => {
                const nextStatus = ORDER_STATUSES.find(
                  (status) => status === event.currentTarget.value,
                );
                if (nextStatus) void changeOrderStatus(nextStatus);
              }}
              className="min-h-11 min-w-0 max-w-full rounded border border-ot-rule bg-ot-surface-alt px-2 py-1 text-[12.5px] font-semibold text-ot-ink disabled:opacity-60"
            >
              {ORDER_STATUSES.map((statusOption) => (
                <option
                  key={statusOption}
                  value={statusOption}
                  disabled={Boolean(stageBlockReason(order, statusOption))}
                >
                  {ORDER_STATUS_LABELS[statusOption]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </li>
  );
}
