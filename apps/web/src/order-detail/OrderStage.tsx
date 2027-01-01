import {
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderDetail,
  type OrderStatus,
} from "@roda/shared";
import { useId, useLayoutEffect, useRef } from "react";
import { stageBlockReason } from "../stage-availability";

export type StageFeedback =
  | "idle"
  | "saving"
  | "saved"
  | "resolved"
  | "rollback"
  | "conflict"
  | "approvalRequired"
  | "uncertain";
export interface OrderStageProps {
  order: OrderDetail;
  selected: OrderStatus;
  note: string;
  noteError?: string;
  feedback: StageFeedback;
  onSelect: (status: OrderStatus) => void;
  onNote: (text: string) => void;
  onSave: () => void;
  onRetry?: () => void;
  locked?: boolean;
  recoveringNote?: boolean;
}

export function OrderStage({
  order,
  selected,
  note,
  noteError,
  feedback,
  onSelect,
  onNote,
  onSave,
  onRetry,
  locked = false,
  recoveringNote = false,
}: OrderStageProps) {
  const id = useId();
  const notice = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const saving = feedback === "saving";
  const blocked = stageBlockReason(order, selected);
  const approvalReason = stageBlockReason(order, "in_repair");
  const finishReason = stageBlockReason(order, "delivered");
  const canShare =
    order.hasPendingBudgetRevision ||
    (order.budgetVerificationState !== "missing_budget" &&
      order.budgetVerificationState !== "rejected_verified");
  const disabled =
    saving ||
    locked ||
    Boolean(blocked) ||
    Boolean(noteError) ||
    (selected === order.status && !note.trim());
  const current = ORDER_STATUS_LABELS[order.status];
  const messages: Record<StageFeedback, string> = {
    idle: "",
    saving: "Guardando cambios…",
    saved: `Cambios guardados. Etapa actual: ${current}.`,
    resolved: `Intento resuelto. Etapa actual: ${current}. Consulta en el historial la nota que quedó registrada.`,
    rollback: `No se guardó el cambio. La última etapa confirmada es «${current}».`,
    conflict: `La orden cambió en otra sesión. La etapa vigente es «${current}». Revisa la orden y la nota antes de guardar.`,
    approvalRequired: `No se guardó el cambio. El presupuesto vigente requiere aprobación. Etapa actual: ${current}.`,
    uncertain: recoveringNote
      ? "No pudimos confirmar si se guardó el cambio. Vuelve a ingresar la nota original y reenvía. Si el primer envío llegó, su nota seguirá en el historial."
      : "No pudimos confirmar si se guardó el cambio. Reenvía el mismo cambio para comprobarlo.",
  };
  const warning =
    feedback === "rollback" ||
    feedback === "conflict" ||
    feedback === "approvalRequired" ||
    feedback === "uncertain";
  useLayoutEffect(() => {
    if (noteError) input.current?.focus();
    else if (feedback !== "idle" && feedback !== "saving") notice.current?.focus();
  }, [feedback, noteError]);
  return (
    <section className="ot-sheet space-y-3">
      <h2 className="ot-section-title">Actualizar estado</h2>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) onSave();
        }}
      >
        <fieldset
          disabled={saving || locked}
          aria-describedby={finishReason ? `${id}-gate` : undefined}
        >
          <label className="field">
            Etapa de la orden
            <select
              aria-label="Etapa de la orden"
              value={selected}
              onChange={(event) => {
                const status = ORDER_STATUSES.find(
                  (option) => option === event.currentTarget.value,
                );
                if (status) onSelect(status);
              }}
            >
              {ORDER_STATUSES.map((status) => (
                <option
                  key={status}
                  value={status}
                  disabled={Boolean(stageBlockReason(order, status))}
                >
                  {ORDER_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <span aria-hidden="true" className="ot-field-review">
              {ORDER_STATUS_LABELS[selected]}
            </span>
          </label>
        </fieldset>
        {finishReason && (
          <div id={`${id}-gate`} className="space-y-1 text-sm text-ot-secondary">
            {approvalReason && <p>{approvalReason}</p>}
            {finishReason !== approvalReason && <p>{finishReason}</p>}
            <a
              className="inline-flex min-h-11 items-center text-ot-link underline"
              href={canShare ? "#compartir-presupuesto" : "#presupuesto-orden"}
            >
              {canShare ? "Ir a compartir presupuesto" : "Ir al presupuesto"}
            </a>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-note`}>Nota para el historial (opcional)</label>
          <textarea
            ref={input}
            id={`${id}-note`}
            rows={2}
            value={note}
            disabled={saving || (locked && !recoveringNote)}
            onChange={(e) => onNote(e.currentTarget.value)}
            aria-invalid={Boolean(noteError)}
            aria-describedby={`${id}-hint`}
          />
          <p id={`${id}-hint`} className={noteError ? "error" : undefined}>
            {noteError || "Máximo 500 caracteres."}
          </p>
        </div>
        {feedback !== "idle" && (
          <p
            ref={notice}
            tabIndex={-1}
            role={warning ? "alert" : "status"}
            className={warning ? "error" : undefined}
          >
            {messages[feedback]}
          </p>
        )}
        <button
          type="submit"
          disabled={disabled}
          aria-describedby={blocked ? `${id}-gate` : undefined}
        >
          {saving ? "Guardando…" : selected === order.status ? "Guardar nota" : "Guardar cambio"}
        </button>
        {feedback === "uncertain" && onRetry && (
          <button
            type="button"
            className="ot-btn ot-secondary-action"
            onClick={onRetry}
            disabled={recoveringNote && (!note.trim() || Boolean(noteError))}
          >
            Reenviar el mismo cambio
          </button>
        )}
      </form>
    </section>
  );
}
