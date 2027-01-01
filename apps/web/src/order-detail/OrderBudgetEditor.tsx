import { createBudgetRevisionSchema, editBudgetSchema, type OrderDetail } from "@roda/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { SectionJump, useSideReview } from "../components/SectionJump";
import { ApiError, apiRequest } from "../lib/api";
import { BudgetRevisionSummary, budgetAmount } from "./BudgetRevisionSummary";

const button = "ot-btn min-h-11 rounded-md bg-ot-action px-4 py-2 font-bold text-ot-on-action";
const secondary = "ot-btn ot-secondary-action";
const field =
  "min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-2 py-1 text-ot-ink";

type Row = { key: string; description: string; quantity: string; price: string };

export function OrderBudgetEditor({
  order,
  locked,
  onChange,
  onExpired,
}: {
  order: OrderDetail;
  locked: boolean;
  onChange: (next: OrderDetail) => void;
  onExpired: () => void;
}) {
  const [editor, setEditor] = useState<{ version?: number; rows: Row[]; reason: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  const editingTitle = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const sideReview = useSideReview();
  const editing = Boolean(editor);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) {
      editingTitle.current?.focus({ preventScroll: true });
      editingTitle.current?.scrollIntoView({ block: "start" });
    } else if (wasEditing.current) opener.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const revision = order.pendingRevision;
  const propose =
    order.budgetDecision === "approved" &&
    ["in_repair", "awaiting_approval"].includes(order.status);
  const editable =
    (order.budgetDecision === null || order.budgetDecision === "rejected") &&
    ["received", "diagnosing", "awaiting_approval"].includes(order.status);
  const title = revision
    ? "Reemplazar incremento"
    : propose
      ? "Reportar incremento"
      : "Editar presupuesto";
  if (!revision && !editable && !propose && !message && !error) return null;

  function start() {
    setError("");
    setMessage("");
    setEditor({
      version: order.version,
      reason: revision?.reason ?? "",
      rows: (revision?.items ?? order.budgetItems).map((item) => ({
        key: item.id,
        description: item.description,
        quantity: String(item.quantity),
        price: String(item.unitPriceCop),
      })),
    });
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || locked) return;
    const id = encodeURIComponent(order.id);
    const base = `/api/orders/${id}`;
    let path: string;
    let init: RequestInit;
    let confirmation: string;
    if (!event && revision) {
      path = `${base}/budget-revisions/${encodeURIComponent(revision.id)}`;
      init = { method: "DELETE" };
      confirmation = "Cancelaste el incremento.";
    } else if (editor) {
      const draft = {
        expectedVersion: editor.version,
        reason: editor.reason,
        items: editor.rows.map(({ description, quantity, price }) => ({
          description,
          quantity: Number(quantity),
          unitPriceCop: Number(price),
        })),
      };
      const parsed = (propose ? createBudgetRevisionSchema : editBudgetSchema).safeParse(draft);
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Revisa los conceptos del presupuesto.");
        return;
      }
      path = `${base}/${propose ? "budget-revisions" : "budget"}`;
      init = { method: propose ? "POST" : "PATCH", body: JSON.stringify(parsed.data) };
      confirmation = propose ? "" : "Presupuesto guardado.";
    } else return;

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await apiRequest<OrderDetail>(path, {
        ...init,
        signal: AbortSignal.timeout(20000),
      });
      if (!mounted.current) return;
      onChange(updated);
      setEditor(undefined);
      setMessage(confirmation);
    } catch (issue) {
      if (!mounted.current) return;
      if (issue instanceof ApiError && issue.status === 401) return onExpired();
      if (issue instanceof ApiError && issue.currentOrder) {
        onChange(issue.currentOrder);
        setEditor(undefined);
      }
      setError(issue instanceof ApiError ? issue.message : "No pudimos guardar el presupuesto.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function updateRow(key: string, change: Partial<Row>) {
    setEditor(
      (current) =>
        current && {
          ...current,
          rows: current.rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
        },
    );
  }

  const review = editor && (
    <div id="editor-review" tabIndex={-1} className="ot-save-review">
      {!sideReview && <h3 className="ot-section-title">Revisa el presupuesto</h3>}
      <ul aria-label="Resumen del presupuesto">
        {editor.rows.map((row) => (
          <li key={row.key}>
            {row.description || "Concepto sin descripción"} · {row.quantity || "—"} ×{" "}
            {row.price ? row.price + " COP" : "precio pendiente"}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="ot-editor-total font-bold">
        Nuevo total ·{" "}
        {budgetAmount(
          editor.rows.reduce((sum, row) => sum + Number(row.quantity) * Number(row.price), 0),
        )}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="ot-action-row">
        <button className={button} type="submit">
          {propose ? "Enviar propuesta" : "Guardar presupuesto"}
        </button>
        <button
          className={secondary}
          type="button"
          onClick={() => {
            setEditor(undefined);
            setError("");
          }}
        >
          Cancelar edición
        </button>
      </div>
    </div>
  );
  const controls = (
    <>
      {!editor ? (
        (editable || propose || revision) && (
          <div className="ot-action-row">
            {(editable || propose) && (
              <button
                ref={opener}
                className={button}
                type="button"
                disabled={locked || busy}
                onClick={start}
              >
                {title}
              </button>
            )}
            {revision && (
              <button
                className={secondary}
                disabled={locked || busy}
                type="button"
                onClick={() => void save()}
              >
                Cancelar incremento
              </button>
            )}
          </div>
        )
      ) : (
        <form className="ot-budget-editor space-y-3" onSubmit={(event) => void save(event)}>
          <h2 ref={editingTitle} tabIndex={-1} className="ot-section-title">
            {title}
          </h2>
          <SectionJump target="editor-fields" label="Ir a los conceptos" />
          {!sideReview && <SectionJump target="editor-review" label="Revisar conceptos y total" />}
          <fieldset className="space-y-3" disabled={locked || busy}>
            {sideReview && review}
            <div id="editor-fields" tabIndex={-1} className="space-y-3">
              {propose && (
                <label className="block">
                  Motivo del incremento
                  <textarea
                    className={field}
                    rows={2}
                    value={editor.reason}
                    maxLength={500}
                    required
                    onChange={(event) =>
                      setEditor({ ...editor, reason: event.currentTarget.value })
                    }
                  />
                </label>
              )}
              {editor.rows.map((row, index) => (
                <div
                  key={row.key}
                  className="ot-budget-fields rounded-md border border-ot-rule p-3"
                >
                  <label>
                    Concepto {index + 1}
                    <input
                      className={field}
                      aria-label={`Concepto ${index + 1}`}
                      value={row.description}
                      maxLength={200}
                      required
                      onChange={(event) =>
                        updateRow(row.key, { description: event.currentTarget.value })
                      }
                    />
                    <span aria-hidden="true" className="ot-field-review">
                      {row.description}
                    </span>
                  </label>
                  <label>
                    Cantidad
                    <input
                      className={field}
                      type="number"
                      value={row.quantity}
                      min={1}
                      required
                      onChange={(event) =>
                        updateRow(row.key, { quantity: event.currentTarget.value })
                      }
                    />
                  </label>
                  <label>
                    Precio unitario (COP)
                    <input
                      className={field}
                      type="number"
                      value={row.price}
                      min={0}
                      required
                      onChange={(event) => updateRow(row.key, { price: event.currentTarget.value })}
                    />
                  </label>
                  <button
                    className={secondary}
                    type="button"
                    aria-label={`Quitar concepto ${index + 1}`}
                    disabled={editor.rows.length === 1}
                    onClick={() =>
                      setEditor({
                        ...editor,
                        rows: editor.rows.filter((item) => item.key !== row.key),
                      })
                    }
                  >
                    Quitar
                  </button>
                </div>
              ))}
              <button
                className={secondary}
                type="button"
                disabled={editor.rows.length >= 50}
                onClick={() =>
                  setEditor({
                    ...editor,
                    rows: [
                      ...editor.rows,
                      { key: crypto.randomUUID(), description: "", quantity: "1", price: "0" },
                    ],
                  })
                }
              >
                Agregar concepto
              </button>
            </div>
            {sideReview ? (
              <SectionJump target="editor-review" label="Revisar conceptos y total" />
            ) : (
              review
            )}
          </fieldset>
        </form>
      )}
      {busy && <p role="status">Guardando…</p>}
      {message && <p role="status">{message}</p>}
      {!editing && error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );

  return revision ? (
    <BudgetRevisionSummary revision={revision}>{controls}</BudgetRevisionSummary>
  ) : (
    <div className="ot-budget-actions space-y-3">{controls}</div>
  );
}
