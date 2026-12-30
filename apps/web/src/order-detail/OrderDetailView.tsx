import {
  type BudgetVerificationState,
  ORDER_STATUS_LABELS,
  type OrderDetail,
  type OrderStatus,
} from "@roda/shared";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import "./order-detail.css";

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

export type DetailResult =
  | { kind: "loading" }
  | { kind: "error"; onRetry: () => void }
  | { kind: "unavailable" }
  | { kind: "success"; order: OrderDetail };

export interface OrderDetailViewProps {
  result: DetailResult;
  onBack: () => void;
  provisionalStatus?: OrderStatus;
  renderStage?: (order: OrderDetail) => ReactNode;
}

function Budget({ order }: { order: OrderDetail }) {
  const missing = !order.budgetItems.length || order.budgetVerificationState === "missing_budget";
  return (
    <section>
      <h2>Presupuesto</h2>
      {missing ? (
        <p>{approvalCopy.missing_budget}</p>
      ) : (
        <>
          <p>
            {order.budgetVerificationState
              ? approvalCopy[order.budgetVerificationState]
              : "Aprobación sin confirmar"}
          </p>
          <ul aria-label="Conceptos del presupuesto">
            {order.budgetItems.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.description}</strong>
                  <p>
                    {item.quantity} × {amount(item.unitPriceCop)}
                  </p>
                </div>
                <span>{amount(item.lineTotalCop)}</span>
              </li>
            ))}
          </ul>
          <div className="detail-total">
            <span>Total del presupuesto</span>
            <strong>{amount(order.budgetTotalCop)}</strong>
          </div>
        </>
      )}
    </section>
  );
}

export function OrderDetailView({
  result,
  onBack,
  provisionalStatus,
  renderStage,
}: OrderDetailViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const order = result.kind === "success" ? result.order : null;
  useLayoutEffect(() => {
    if (result.kind !== "loading") heading.current?.focus();
  }, [result.kind]);
  return (
    <div className="roda-detail">
      <button type="button" className="detail-back" onClick={onBack}>
        Volver al listado
      </button>
      <h1 tabIndex={-1} ref={heading}>
        {order
          ? order.equipmentLabel
          : result.kind === "unavailable"
            ? "Orden no disponible"
            : "Detalle de la orden"}
      </h1>
      {result.kind === "loading" && (
        <>
          <p role="status">Cargando orden…</p>
          <div aria-hidden="true" className="detail-placeholder">
            <span />
            <span />
            <span />
          </div>
        </>
      )}
      {result.kind === "error" && (
        <>
          <p role="alert" className="error">
            No pudimos cargar la orden.
          </p>
          <button type="button" onClick={result.onRetry}>
            Reintentar
          </button>
        </>
      )}
      {result.kind === "unavailable" && (
        <p>Vuelve al listado para consultar las órdenes de tu taller.</p>
      )}
      {order && (
        <>
          <div className="detail-meta">
            <p>
              Orden {order.id}
              {order.plateOrSerial && <> · Placa o serial: {order.plateOrSerial}</>}
            </p>
            <strong aria-live="polite">
              {provisionalStatus
                ? `${ORDER_STATUS_LABELS[provisionalStatus]} · Por confirmar`
                : ORDER_STATUS_LABELS[order.status]}
            </strong>
          </div>
          <section className="detail-intake">
            <div>
              <h2>Cliente</h2>
              <strong>{order.customerName}</strong>
              <p>{order.customerPhone}</p>
            </div>
            <div>
              <h2>Problema reportado</h2>
              <div className="detail-text">{order.problemDescription}</div>
            </div>
          </section>
          <Budget order={order} />
          {renderStage?.(order)}
        </>
      )}
    </div>
  );
}
