import {
  type BudgetVerificationState,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderDetail,
  type PublicOrderView,
} from "@roda/shared";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { OrderPlaceholder } from "../components/OrderPlaceholder";
import { PlateTag } from "../components/PlateTag";
import { SectionJump } from "../components/SectionJump";
import { StageProgressBar } from "../components/StageProgressBar";
import { StatusBadge, StatusGlyph } from "../components/StatusBadge";
import type { StageAttempt } from "./stage-attempt";

const approvalCopy: Record<BudgetVerificationState, string> = {
  missing_budget: "Sin presupuesto registrado",
  pending: "Pendiente de aprobación",
  unverified_legacy: "La decisión anterior no está verificada.",
  stale: "La decisión anterior no corresponde al presupuesto vigente.",
  approved_verified: "Presupuesto aprobado",
  rejected_verified: "Presupuesto rechazado",
};
const pesos = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
function amount(value: number) {
  return `$ ${pesos.format(value)} COP`;
}

const date = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});
export function formatOrderDate(iso: string) {
  return date.format(new Date(iso));
}

export type DetailResult =
  | { kind: "loading"; checkingSession?: boolean }
  | { kind: "error"; onRetry: () => void }
  | { kind: "unavailable" }
  | { kind: "success"; order: OrderDetail };

export interface OrderDetailViewProps {
  result: DetailResult;
  onBack: () => void;
  suppressFocus: boolean;
  pendingStage?: Pick<StageAttempt, "clientRequestId" | "status" | "note">;
  renderCustomerEmail?: (order: OrderDetail) => ReactNode;
  renderBudget?: (order: OrderDetail) => ReactNode;
  renderPhotos?: (order: OrderDetail) => ReactNode;
  renderStage?: (order: OrderDetail) => ReactNode;
}

export function Budget({
  order,
  children,
  totalFirst = false,
  approval,
}: {
  children?: ReactNode;
  totalFirst?: boolean;
  approval?: OrderDetail["approval"];
  order: Pick<PublicOrderView, "budgetItems" | "budgetTotalCop" | "budgetVerificationState">;
}) {
  const missing = !order.budgetItems.length;
  const total = (
    <section
      id={totalFirst ? "importe-publico" : undefined}
      tabIndex={totalFirst ? -1 : undefined}
      className="ot-total-band"
      aria-label="Total del presupuesto"
    >
      <span className="ot-total-band-label">Total del presupuesto</span>
      <strong className="ot-total-band-value">
        {missing ? "Sin presupuesto todavía" : amount(order.budgetTotalCop)}
      </strong>
      {!missing && order.budgetTotalCop === 0 && <span>Sin costo</span>}
      {totalFirst && (
        <span className="text-[13px] text-[var(--ot-header-muted)]">
          {missing
            ? "Esta orden no tiene presupuesto registrado aún. Puedes seguir su avance más abajo."
            : `${order.budgetItems.length} ${order.budgetItems.length === 1 ? "concepto incluido" : "conceptos incluidos"} · La respuesta no implica pago ni entrega y no cambia la etapa`}
        </span>
      )}
    </section>
  );
  return (
    <>
      {totalFirst && total}
      <section className={totalFirst ? "ot-sheet" : "ot-sheet ot-receipt ot-detail-main"}>
        <div className="space-y-3">
          <h2 className="ot-section-title">
            {totalFirst ? "Qué incluye el arreglo" : "Presupuesto desglosado"}
          </h2>
          {!totalFirst && !missing && total}
        </div>
        {missing ? (
          <p className="mt-3 text-[14px] text-ot-muted">{approvalCopy.missing_budget}</p>
        ) : (
          <ul
            className="ot-perforation mt-3 divide-y divide-ot-rule-soft"
            aria-label="Conceptos del presupuesto"
          >
            {order.budgetItems.map((item) => (
              <li key={item.id} className="ot-receipt-item text-sm">
                <div className="ot-receipt-main">
                  <p className="font-semibold text-ot-ink">{item.description}</p>
                  <p className="text-ot-muted ot-tabular">
                    {item.quantity} × {amount(item.unitPriceCop)} por unidad
                  </p>
                </div>
                <strong className="ot-receipt-price text-ot-ink">
                  {amount(item.lineTotalCop)}
                </strong>
              </li>
            ))}
          </ul>
        )}
        {!totalFirst && (
          <div
            className={`mt-4 rounded-md border p-4 ${
              order.budgetVerificationState === "approved_verified"
                ? "border-ot-success-edge bg-ot-success-bg text-ot-success"
                : order.budgetVerificationState === "rejected_verified"
                  ? "border-ot-error-edge bg-ot-error-bg text-ot-error"
                  : "border-ot-rule bg-ot-ground text-ot-secondary"
            }`}
          >
            <h3 className="text-[14px] font-bold">
              Respuesta desde el enlace sobre el presupuesto
            </h3>
            <p className="mt-1 text-[14px]">
              {order.budgetVerificationState
                ? approvalCopy[order.budgetVerificationState]
                : "Aprobación sin confirmar"}
            </p>
            {approval && (
              <p className="text-[13px]">
                Registrado el{" "}
                <time dateTime={approval.decidedAt}>{formatOrderDate(approval.decidedAt)}</time>
              </p>
            )}
          </div>
        )}
        {totalFirst && !missing && order.budgetVerificationState && (
          <p className="mt-3 text-sm text-ot-secondary">
            {approvalCopy[order.budgetVerificationState]}
          </p>
        )}
        {children}
      </section>
    </>
  );
}

export function OrderDetailView({
  result,
  onBack,
  suppressFocus,
  pendingStage,
  renderStage,
  renderPhotos,
  renderCustomerEmail,
  renderBudget,
}: OrderDetailViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const order = result.kind === "success" ? result.order : null;
  useLayoutEffect(() => {
    if (!suppressFocus && result.kind !== "loading") heading.current?.focus();
  }, [result.kind, suppressFocus]);
  const back = (
    <button
      type="button"
      className={
        result.kind === "unavailable"
          ? "ot-back ot-btn ot-secondary-action"
          : "ot-back text-sm font-medium"
      }
      onClick={onBack}
    >
      ← Volver a órdenes
    </button>
  );
  if (!order) {
    return (
      <div className={result.kind === "loading" ? "space-y-5" : "ot-order-failure space-y-5"}>
        <div className="ot-tracking-head space-y-2.5">
          {result.kind !== "unavailable" && back}
          <h1 className="ot-page-title" tabIndex={-1} ref={heading}>
            {result.kind === "loading" ? (
              <span className="ot-ghost-order-title">
                <span className="sr-only">Detalle de la orden</span>
                <i />
                <i />
              </span>
            ) : result.kind === "unavailable" ? (
              "Orden no disponible"
            ) : (
              "Detalle de la orden"
            )}
          </h1>
          {result.kind === "loading" && (
            <p role="status" className="ot-ghost-status ot-detail-status">
              {result.checkingSession ? "Verificando sesión…" : "Cargando orden…"}
            </p>
          )}
        </div>
        {result.kind === "loading" && (
          <>
            <div aria-hidden="true" className="ot-ghost-nav ot-jumps ot-detail-links">
              <span />
              <span />
              <span />
            </div>
            <div aria-hidden="true" className="ot-ghost-cta" />
            <OrderPlaceholder />
          </>
        )}
        {result.kind === "error" && (
          <section className="ot-sheet ot-recover-order">
            <p role="alert" className="error">
              No pudimos cargar la orden. Revisa tu conexión y vuelve a intentarlo desde aquí.
            </p>
            <button
              type="button"
              className="ot-btn ot-secondary-action ot-retry"
              onClick={result.onRetry}
            >
              Reintentar
            </button>
          </section>
        )}
        {result.kind === "unavailable" && (
          <section className="ot-sheet ot-recover-order">
            <p>Vuelve al listado para consultar las órdenes de tu taller.</p>
            {back}
          </section>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="ot-tracking-head space-y-2.5">
        {back}
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <h1 className="ot-ident ot-ident-lg w-fit" ref={heading} tabIndex={-1}>
            {order.id}
            <span className="sr-only"> · {order.equipmentLabel}</span>
          </h1>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-xl font-extrabold leading-tight tracking-tight text-ot-ink sm:text-2xl">
              {order.equipmentLabel}
            </p>
            {order.plateOrSerial && (
              <PlateTag
                value={order.plateOrSerial}
                equipmentLabel={order.equipmentLabel}
                size="md"
              />
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-ot-secondary">Etapa actual</span>
            <StatusBadge status={order.status} />
            {pendingStage && (
              <span aria-live="polite">
                Por confirmar: {ORDER_STATUS_LABELS[pendingStage.status]}
              </span>
            )}
          </span>
          {order.budgetVerificationState === "approved_verified" && (
            <span className="inline-flex items-center gap-1 rounded border border-ot-success-edge bg-ot-success-bg px-2.5 py-0.5 text-[13px] font-semibold text-ot-success">
              Presupuesto aprobado
            </span>
          )}
          {order.budgetVerificationState === "rejected_verified" && (
            <span className="inline-flex items-center gap-1 rounded border border-ot-error-edge bg-ot-error-bg px-2.5 py-0.5 text-[13px] font-semibold text-ot-error">
              × Presupuesto rechazado
            </span>
          )}
        </div>
        <p className="text-[13.5px] text-ot-muted">
          Creada el {formatOrderDate(order.createdAt)} · Última actualización:{" "}
          {formatOrderDate(order.updatedAt)}
        </p>
      </div>
      <nav className="ot-jumps" aria-label="Secciones de la orden">
        <SectionJump target="presupuesto-orden" label="Presupuesto" />
        {renderStage && <SectionJump target="acciones-orden" label="Compartir y actualizar" />}
        {renderPhotos && <SectionJump target="fotos-orden" label="Fotos e historial" />}
      </nav>
      <details className="ot-stage-disclosure">
        <summary>
          Recorrido de etapas (paso {ORDER_STATUSES.indexOf(order.status) + 1} de{" "}
          {ORDER_STATUSES.length})
        </summary>
        <div className="space-y-3">
          <StageProgressBar status={order.status} compact />
          <p className="text-sm">Las etapas sin marca aún no tienen registro.</p>
          <ol aria-label="Progreso de etapas de la orden" className="ot-stage-strip">
            {ORDER_STATUSES.map((status) => {
              const isCurrent = order.status === status;
              const isRecorded = order.statusHistory.some((event) => event.status === status);
              return (
                <li
                  key={status}
                  data-state={isCurrent ? "current" : isRecorded ? "recorded" : "pending"}
                  aria-current={isCurrent ? "step" : undefined}
                  className="ot-stage-step"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <StatusGlyph status={status} />
                    <span className="min-w-0 break-words">{ORDER_STATUS_LABELS[status]}</span>
                  </div>
                  <p className={isCurrent || isRecorded ? "mt-1 text-sm" : "sr-only"}>
                    {isCurrent ? "Actual" : isRecorded ? "Registrada" : "Sin registro"}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </details>
      <div className="ot-detail-grid">
        <section className="ot-sheet ot-detail-main">
          <h2 className="ot-section-title">Cliente y equipo</h2>
          <dl className="mt-3 grid grid-cols-1 gap-3.5 text-[14px] sm:grid-cols-2">
            <div>
              <dt className="text-[12.5px] font-semibold text-ot-muted">Cliente</dt>
              <dd className="mt-0.5 font-semibold text-ot-ink">{order.customerName}</dd>
            </div>
            <div>
              <dt className="text-[12.5px] font-semibold text-ot-muted">Teléfono</dt>
              <dd className="mt-0.5 font-mono font-medium text-ot-ink">{order.customerPhone}</dd>
            </div>
            <div>
              <dt className="text-[12.5px] font-semibold text-ot-muted">Vehículo o equipo</dt>
              <dd className="mt-0.5 font-medium text-ot-ink">{order.equipmentLabel}</dd>
            </div>
            <div>
              <dt className="text-[12.5px] font-semibold text-ot-muted">Placa o serial</dt>
              <dd className="mt-0.5 font-mono text-ot-ink">
                {order.plateOrSerial ?? "No registrada"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[12.5px] font-semibold text-ot-muted">Problema reportado</dt>
              <dd className="mt-1 whitespace-pre-wrap rounded-md border border-ot-rule-soft bg-ot-ground p-3 leading-relaxed text-ot-ink">
                {order.problemDescription}
              </dd>
            </div>
          </dl>
          {renderCustomerEmail?.(order)}
        </section>
        <div id="presupuesto-orden" tabIndex={-1} className="ot-detail-main min-w-0 space-y-4">
          <Budget order={order} approval={order.approval}>
            {renderBudget?.(order)}
          </Budget>
        </div>
        <aside id="acciones-orden" tabIndex={-1} className="ot-detail-aside min-w-0 space-y-4">
          {renderStage?.(order)}
        </aside>
        <div id="fotos-orden" tabIndex={-1} className="ot-detail-main min-w-0 space-y-4">
          {renderPhotos?.(order)}
          <section className="ot-sheet">
            <h2 className="ot-section-title">Historial</h2>
            <ol className="ot-timeline mt-3 space-y-3">
              {order.statusHistory.map((event) => (
                <li key={event.id} className="relative min-w-0">
                  <span
                    className="ot-timeline-dot"
                    aria-hidden="true"
                    data-kind={
                      event.createdAt === order.approval?.decidedAt && order.approval.verified
                        ? "approval"
                        : undefined
                    }
                  />
                  <div>
                    <strong>{ORDER_STATUS_LABELS[event.status]}</strong>
                    <p className="text-[13px] text-ot-muted">{formatOrderDate(event.createdAt)}</p>
                    {event.note && <p className="whitespace-pre-wrap">{event.note}</p>}
                  </div>
                </li>
              ))}
              {pendingStage && (
                <li key={`pending:${pendingStage.clientRequestId}`} className="relative min-w-0">
                  <span className="ot-timeline-dot" aria-hidden="true" />
                  <div>
                    <strong>{ORDER_STATUS_LABELS[pendingStage.status]}</strong>
                    <p className="text-[13px] text-ot-muted">Pendiente de confirmar</p>
                    {pendingStage.note && (
                      <p className="whitespace-pre-wrap">{pendingStage.note}</p>
                    )}
                  </div>
                </li>
              )}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
