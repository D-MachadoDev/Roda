import { formatValidationErrors, type OrderDetail, updateCustomerEmailSchema } from "@roda/shared";
import { useState } from "react";
import { ApiError, apiRequest } from "../lib/api";

export function CustomerEmailEditor({
  order,
  locked,
  onExpired,
  onChange,
}: {
  order: OrderDetail;
  locked: boolean;
  onExpired: () => void;
  onChange: (order: OrderDetail) => void;
}) {
  const [draft, setDraft] = useState<{ value: string; version: number | undefined } | null>(null);
  const value = draft?.value ?? null;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const disabled = locked || busy || order.status === "delivered";

  async function save() {
    if (disabled || !draft) return;
    const parsed = updateCustomerEmailSchema.safeParse({
      expectedVersion: draft.version,
      customerEmail: draft.value.trim() || null,
    });
    setMessage("");
    if (!parsed.success) {
      const issue = formatValidationErrors(parsed.error);
      setError(issue.fieldErrors.customerEmail ?? issue.message);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await apiRequest<OrderDetail>(
        `/api/orders/${encodeURIComponent(order.id)}/customer-email`,
        { method: "PATCH", body: JSON.stringify(parsed.data), signal: AbortSignal.timeout(20_000) },
      );
      onChange(next);
      setDraft(null);
      setMessage("Correo actualizado.");
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else
        setError(failure instanceof ApiError ? failure.message : "No pudimos guardar el correo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mt-4 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="field">
        Correo del cliente
        <input
          type="email"
          aria-label="Correo del cliente"
          autoComplete="email"
          maxLength={254}
          value={value ?? order.customerEmail ?? ""}
          disabled={disabled}
          onChange={(event) => {
            setDraft({
              value: event.currentTarget.value,
              version: draft ? draft.version : order.version,
            });
            setError("");
            setMessage("");
          }}
        />
        <span aria-hidden="true" className="ot-field-review">
          {value ?? order.customerEmail}
        </span>
      </label>
      {order.status !== "delivered" && (
        <button
          type="submit"
          className="ot-btn ot-secondary-action"
          disabled={disabled || value === null || value.trim() === (order.customerEmail ?? "")}
        >
          {busy ? "Guardando…" : "Guardar correo"}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </form>
  );
}
