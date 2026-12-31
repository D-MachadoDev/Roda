import type { PendingBudgetRevision } from "@roda/shared";
import { type ReactNode, useId } from "react";

const format = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
export const budgetAmount = (amount: number) => `$ ${format.format(amount)} COP`;

export function BudgetRevisionSummary({
  revision,
  children,
}: {
  revision: PendingBudgetRevision;
  children?: ReactNode;
}) {
  const heading = useId();
  return (
    <section className="ot-sheet ot-bay-card-priority space-y-3" aria-labelledby={heading}>
      <h2 id={heading} className="ot-section-title">
        Incremento pendiente de aprobación
      </h2>
      <p className="whitespace-pre-wrap">{revision.reason}</p>
      <dl className="space-y-2">
        <div className="flex flex-wrap justify-between gap-2">
          <dt>Presupuesto aprobado</dt>
          <dd>{budgetAmount(revision.baseTotalCop)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <dt>Diferencia</dt>
          <dd>+ {budgetAmount(revision.deltaCop)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-2 border-t border-ot-rule pt-2 font-bold">
          <dt>Nuevo total</dt>
          <dd>{budgetAmount(revision.proposedTotalCop)}</dd>
        </div>
      </dl>
      <ul className="divide-y divide-ot-rule-soft" aria-label="Conceptos propuestos">
        {revision.items.map((item) => (
          <li className="flex flex-wrap justify-between gap-2 py-2" key={item.id}>
            <span>
              {item.quantity} × {item.description}
            </span>
            <span>{budgetAmount(item.lineTotalCop)}</span>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
