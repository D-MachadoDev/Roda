import type { BudgetItemInput, CreateOrderParsed, FormattedValidationError } from "@roda/shared";
import { useId, useLayoutEffect, useRef } from "react";
import { PlateTag } from "../components/PlateTag";
import { SectionJump, useSideReview } from "../components/SectionJump";
import { type IntakePhoto, IntakePhotos } from "./IntakePhotos";

type Field = Exclude<keyof CreateOrderParsed, "budgetItems">;
export type OrderLine = Record<keyof BudgetItemInput, string> & { id: string };
export type OrderDraft = Record<Field, string> & { budgetItems: readonly OrderLine[] };

export type OrderState =
  | { kind: "editing" | "saving" }
  | { kind: "checking" }
  | { kind: "error"; error: FormattedValidationError }
  | { kind: "pending"; message?: string; onCheck: () => void };

export interface NewOrderFormProps {
  draft: OrderDraft;
  state: OrderState;
  totalCop: number | null;
  onField: (name: Field, value: string) => void;
  onLine: (id: string, key: keyof BudgetItemInput, value: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onSave: () => void;
  photos: readonly IntakePhoto[];
  onPhotos: (photos: readonly IntakePhoto[]) => void;
}

const pesos = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

export function NewOrderForm(props: NewOrderFormProps) {
  const { draft, state, totalCop } = props;
  const rows = draft.budgetItems;
  const prefix = useId();
  const form = useRef<HTMLFormElement>(null);
  const focusAfterEdit = useRef<number | null>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const error = state.kind === "error" ? state.error : undefined;
  const locked = state.kind !== "editing" && state.kind !== "error";

  useLayoutEffect(() => {
    const index = focusAfterEdit.current;
    if (index === null || !rows[index]) return;
    focusAfterEdit.current = null;
    const target = form.current?.elements.namedItem(`budgetItems.${index}.description`);
    if (target instanceof HTMLInputElement) target.focus();
  }, [rows]);

  useLayoutEffect(() => {
    if (error || state.kind === "pending") {
      const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      (first ?? feedback.current)?.focus();
    }
  }, [error, state.kind]);

  function field(
    name: string,
    label: string,
    value: string,
    change: (value: string) => void,
    type: "text" | "tel" | "email" | "numeric" | "area" = "text",
  ) {
    const id = `${prefix}-${name}`;
    const issue = error?.fieldErrors[name];
    const control = {
      name,
      id,
      value,
      required: name !== "plateOrSerial" && name !== "customerEmail",
      "aria-invalid": Boolean(issue),
      "aria-describedby":
        [issue ? `${id}-error` : "", name === "plateOrSerial" ? `${id}-hint` : ""]
          .filter(Boolean)
          .join(" ") || undefined,
    };
    return (
      <div className={`field ${type === "area" ? "sm:col-span-2" : ""}`}>
        <label htmlFor={id}>{label}</label>
        {type === "area" ? (
          <textarea {...control} rows={3} onChange={(e) => change(e.currentTarget.value)} />
        ) : (
          <input
            {...control}
            type={type === "numeric" ? "text" : type}
            autoComplete={type === "email" ? "email" : undefined}
            placeholder={name === "plateOrSerial" ? "Ej: ABC-123 o SIM-12A" : undefined}
            inputMode={type === "numeric" ? "numeric" : undefined}
            onChange={(e) => change(e.currentTarget.value)}
          />
        )}
        {name === "plateOrSerial" && (
          <small id={`${id}-hint`}>
            Si el equipo no tiene placa, puedes usar su número de serie.
          </small>
        )}
        {issue && (
          <p className="error" id={`${id}-error`}>
            {issue}
          </p>
        )}
      </div>
    );
  }

  function detail(name: Field, label: string, type?: "tel" | "email" | "area") {
    return field(name, label, draft[name], (value) => props.onField(name, value), type);
  }

  const sideReview = useSideReview();
  const review = (
    <section
      id="ingreso-total"
      tabIndex={-1}
      className="ot-sheet ot-save-review"
      aria-label="Revisar la orden"
    >
      <h2 className="ot-section-title">Revisa la orden</h2>
      {draft.equipmentLabel && <p>{draft.equipmentLabel}</p>}
      {rows.some((row) => row.description || row.unitPriceCop) && (
        <ul aria-label="Resumen de conceptos">
          {rows.map((row) => (
            <li key={row.id}>
              {row.description || "Concepto sin descripción"} · {row.quantity || "—"} ×{" "}
              {row.unitPriceCop ? row.unitPriceCop + " COP" : "precio pendiente"}
            </li>
          ))}
        </ul>
      )}
      <div
        className="ot-form-footer flex flex-wrap items-center justify-between gap-2 ot-tabular"
        role="status"
      >
        <span>Total estimado</span>
        <strong>
          {!rows.length || totalCop === null ? "Por calcular" : `$ ${pesos.format(totalCop)} COP`}
        </strong>
      </div>
      {error && (
        <p className="error" role="alert" tabIndex={-1} ref={feedback}>
          {error.fieldErrors.budgetItems ??
            error.fieldErrors._form ??
            (Object.values(error.fieldErrors).includes(error.message)
              ? "Revisa los campos marcados antes de crear la orden."
              : error.message)}
        </p>
      )}
      {state.kind === "pending" || state.kind === "checking" ? (
        <>
          <p tabIndex={-1} ref={feedback} role="status">
            {state.kind === "checking"
              ? "Comprobando la orden…"
              : (state.message ??
                "No se confirmó el guardado. Comprueba si la orden se creó antes de volver a enviarla.")}
          </p>
          <button
            type="button"
            disabled={state.kind === "checking"}
            onClick={state.kind === "pending" ? state.onCheck : undefined}
            className="ot-btn ot-mobile-full min-h-11 rounded-md border border-ot-control bg-ot-paper px-4 py-2 text-[14px] font-semibold text-ot-ink hover:bg-ot-surface-alt disabled:opacity-60"
          >
            Comprobar orden
          </button>
        </>
      ) : (
        <>
          <span className="sr-only" role="status">
            {locked ? "Guardando orden…" : ""}
          </span>
          <button
            type="submit"
            className="ot-btn ot-mobile-full min-h-12 rounded-md bg-ot-action px-4 py-2.5 text-[15px] font-extrabold text-ot-on-action hover:bg-ot-action-hover disabled:opacity-60"
            disabled={locked || !rows.length}
          >
            {locked ? "Guardando orden…" : "Crear orden"}
          </button>
        </>
      )}
    </section>
  );
  return (
    <form
      className="ot-entry-form"
      ref={form}
      noValidate
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && rows.length) props.onSave();
      }}
    >
      <nav aria-label="Secciones de la nueva orden" className="ot-jumps">
        <SectionJump target="ingreso-datos" label="Datos" />
        <SectionJump target="ingreso-fotos" label="Fotos" />
        <SectionJump target="ingreso-presupuesto" label="Presupuesto" />
        {!sideReview && !locked && (
          <SectionJump target="ingreso-total" label="Ir al total para revisar" />
        )}
      </nav>
      {sideReview && review}
      <fieldset id="ingreso-datos" tabIndex={-1} disabled={locked} className="space-y-5">
        <section className="ot-sheet ot-intake-section">
          <div className="flex items-start gap-3">
            <span className="ot-intake-num" aria-hidden="true">
              01
            </span>
            <div className="min-w-0">
              <h2 className="ot-section-title">Datos del cliente y equipo</h2>
              <p className="mt-0.5 text-[13px] text-ot-muted">
                Usa el teléfono para compartir el enlace por WhatsApp y el correo para enviar
                códigos de aprobación. Estos datos son privados.
              </p>
            </div>
          </div>
          <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
            {detail("customerName", "Nombre del cliente")}
            {detail("customerPhone", "Teléfono / WhatsApp del cliente", "tel")}
            {detail("equipmentLabel", "Equipo o vehículo")}
            <div className="space-y-2">
              {detail("plateOrSerial", "Placa o serial (opcional)")}
              {draft.plateOrSerial.trim() && (
                <PlateTag value={draft.plateOrSerial} equipmentLabel={draft.equipmentLabel} />
              )}
            </div>
            {detail("customerEmail", "Correo del cliente (opcional)", "email")}
            {detail("problemDescription", "Problema reportado", "area")}
          </div>
        </section>
        <IntakePhotos photos={props.photos} onChange={props.onPhotos} />
        <section
          id="ingreso-presupuesto"
          tabIndex={-1}
          className="ot-sheet ot-intake-section space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="ot-intake-num" aria-hidden="true">
              03
            </span>
            <div className="min-w-0">
              <h2 className="ot-section-title">Presupuesto inicial</h2>
              <p className="mt-0.5 text-[13px] text-ot-muted">
                Agrega repuestos o mano de obra en pesos colombianos (COP). Si un concepto no tiene
                costo, escribe 0 en el precio.
              </p>
            </div>
          </div>
          {rows.map((row, index) => {
            const line = (key: keyof BudgetItemInput, label: string) =>
              field(
                `budgetItems.${index}.${key}`,
                label,
                row[key],
                (value) => props.onLine(row.id, key, value),
                key === "description" ? "text" : "numeric",
              );
            return (
              <fieldset
                key={row.id}
                aria-labelledby={`budget-line-${row.id}`}
                className="grid min-w-0 gap-3 rounded-md border border-ot-rule bg-ot-ground p-3 sm:grid-cols-3"
              >
                <p
                  className="ot-budget-line-title text-sm font-semibold"
                  id={`budget-line-${row.id}`}
                >
                  Concepto {index + 1}
                </p>
                {line("description", "Descripción")}
                {line("quantity", "Cantidad")}
                {line("unitPriceCop", "Precio unitario (COP)")}
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="ot-btn ot-secondary-action order-remove"
                    aria-label={`Quitar concepto ${index + 1}`}
                    onClick={() => {
                      focusAfterEdit.current = Math.min(index, rows.length - 2);
                      props.onRemove(row.id);
                    }}
                  >
                    Quitar
                  </button>
                )}
              </fieldset>
            );
          })}
          <button
            className="ot-btn min-h-11 rounded-md border border-ot-control bg-ot-tint px-3.5 py-2 text-[14px] font-semibold text-ot-link hover:bg-ot-paper"
            type="button"
            onClick={() => {
              focusAfterEdit.current = rows.length;
              props.onAdd();
            }}
          >
            Agregar concepto
          </button>
        </section>
        {sideReview && <SectionJump target="ingreso-total" label="Ir al total para revisar" />}
      </fieldset>
      {!sideReview && review}
    </form>
  );
}
