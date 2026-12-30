import {
  isBudgetGatedStatus,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderDetail,
  type OrderStatus,
} from "@roda/shared";
import { useId, useLayoutEffect, useRef } from "react";
import "./order-stage.css";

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

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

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
  const approved =
    order.budgetVerificationState === "approved_verified" && order.budgetItems.length > 0;
  const blocked = !approved && isBudgetGatedStatus(selected);
  const disabled =
    saving ||
    locked ||
    blocked ||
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
    <>
      <section className="roda-stage">
        <h2>Cambiar etapa</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled) onSave();
          }}
        >
          <fieldset
            disabled={saving || locked}
            aria-describedby={approved ? undefined : `${id}-gate`}
          >
            <legend>Etapa de la orden</legend>
            {ORDER_STATUSES.map((status) => (
              <label key={status}>
                <input
                  type="radio"
                  name={id}
                  checked={selected === status}
                  disabled={!approved && isBudgetGatedStatus(status)}
                  onChange={() => onSelect(status)}
                />
                {ORDER_STATUS_LABELS[status]}
              </label>
            ))}
          </fieldset>
          {!approved && (
            <p id={`${id}-gate`}>
              Para reparar, marcar como listo o entregar, se necesita la aprobación verificada del
              presupuesto vigente, incluso si el total es cero.
            </p>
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
          <button type="submit" disabled={disabled}>
            {saving ? "Guardando…" : selected === order.status ? "Guardar nota" : "Guardar cambio"}
          </button>
          {feedback === "uncertain" && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={recoveringNote && (!note.trim() || Boolean(noteError))}
            >
              Reenviar el mismo cambio
            </button>
          )}
        </form>
      </section>
      <section className="roda-history">
        <h2>Historial de etapas</h2>
        {!order.statusHistory.length ? (
          <p>No hay cambios registrados.</p>
        ) : (
          <ol>
            {order.statusHistory.map((event) => (
              <li key={event.id}>
                <div>
                  <strong>{ORDER_STATUS_LABELS[event.status]}</strong>
                  {event.note && <p>{event.note}</p>}
                </div>
                <time dateTime={event.createdAt}>
                  {dateFormat.format(new Date(event.createdAt))}
                </time>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
