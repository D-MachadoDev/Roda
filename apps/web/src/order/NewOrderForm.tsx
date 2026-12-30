import type { BudgetItemInput, CreateOrderParsed, FormattedValidationError } from "@roda/shared";
import { useId, useLayoutEffect, useRef } from "react";
import "./new-order.css";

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
    type: "text" | "tel" | "numeric" | "area" = "text",
  ) {
    const id = `${prefix}-${name}`;
    const issue = error?.fieldErrors[name];
    const control = {
      name,
      id,
      value,
      required: name !== "plateOrSerial",
      "aria-invalid": Boolean(issue),
      "aria-describedby": issue ? `${id}-error` : undefined,
    };
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        {type === "area" ? (
          <textarea {...control} rows={3} onChange={(e) => change(e.currentTarget.value)} />
        ) : (
          <input
            {...control}
            type={type === "tel" ? "tel" : "text"}
            inputMode={type === "numeric" ? "numeric" : undefined}
            onChange={(e) => change(e.currentTarget.value)}
          />
        )}
        {issue && (
          <p className="error" id={`${id}-error`}>
            {issue}
          </p>
        )}
      </div>
    );
  }

  function detail(name: Field, label: string, type?: "tel" | "area") {
    return field(name, label, draft[name], (value) => props.onField(name, value), type);
  }

  return (
    <form
      className="roda-order"
      ref={form}
      noValidate
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && rows.length) props.onSave();
      }}
    >
      <fieldset disabled={locked} className="order-details">
        <legend>Cliente</legend>
        {detail("customerName", "Nombre del cliente")}
        {detail("customerPhone", "Celular del cliente", "tel")}
      </fieldset>
      <fieldset disabled={locked} className="order-details">
        <legend>Ingreso al taller</legend>
        {detail("equipmentLabel", "Equipo o vehículo")}
        {detail("plateOrSerial", "Placa o serial (opcional)")}
        {detail("problemDescription", "Problema reportado", "area")}
      </fieldset>
      <fieldset disabled={locked} className="order-budget">
        <legend>Presupuesto inicial</legend>
        <p>Usa pesos enteros. Si un concepto no tiene costo, escribe 0 en el precio.</p>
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
            <fieldset key={row.id} className="order-line">
              <legend>Concepto {index + 1}</legend>
              {line("description", "Descripción")}
              {line("quantity", "Cantidad")}
              {line("unitPriceCop", "Precio unitario (COP)")}
              {rows.length > 1 && (
                <button
                  type="button"
                  className="order-remove"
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
          className="order-add"
          type="button"
          onClick={() => {
            focusAfterEdit.current = rows.length;
            props.onAdd();
          }}
        >
          Agregar concepto
        </button>
      </fieldset>
      <div className="order-summary" role="status">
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
          >
            Comprobar orden
          </button>
        </>
      ) : (
        <>
          <span className="sr-only" role="status">
            {locked ? "Guardando orden…" : ""}
          </span>
          <button type="submit" disabled={locked || !rows.length}>
            {locked ? "Guardando orden…" : "Crear orden"}
          </button>
        </>
      )}
    </form>
  );
}
