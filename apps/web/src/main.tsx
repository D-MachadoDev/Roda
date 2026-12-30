import { formatValidationErrors, type RegisterInput, registerSchema } from "@roda/shared";
import { type FormEvent, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ApiError, fetchCurrentWorkshop, registerWorkshop } from "./lib/api";
import "./index.css";

const fields = [
  { name: "workshopName", label: "Nombre del taller", type: "text", autoComplete: "organization" },
  { name: "email", label: "Correo electrónico", type: "email", autoComplete: "username" },
  { name: "password", label: "Contraseña", type: "password", autoComplete: "new-password" },
] as const satisfies readonly {
  name: keyof RegisterInput;
  label: string;
  type: string;
  autoComplete: string;
}[];

type View =
  | { state: "loading" | "unavailable" | "ready" | "pending" }
  | { state: "error"; message: string; errors: Record<string, string> }
  | { state: "success" | "current"; name: string };

function WorkshopRegistration() {
  const [view, setView] = useState<View>({ state: "loading" });
  const feedback = useRef<HTMLParagraphElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const pending = view.state === "pending";

  useEffect(() => {
    if (view.state !== "loading") return;
    const controller = new AbortController();
    const { signal } = controller;
    fetchCurrentWorkshop(signal)
      .then((workshop) => {
        if (signal.aborted) return;
        if (workshop === null) setView({ state: "ready" });
        else if (typeof workshop?.workshopName === "string" && workshop.workshopName.trim()) {
          setView({ state: "current", name: workshop.workshopName });
        } else setView({ state: "unavailable" });
      })
      .catch(() => {
        if (!signal.aborted) setView({ state: "unavailable" });
      });
    return () => controller.abort();
  }, [view.state]);

  useEffect(() => {
    if (view.state === "error" || view.state === "success" || view.state === "unavailable") {
      const invalid = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      (invalid ?? feedback.current)?.focus();
    }
  }, [view]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const parsed = registerSchema.safeParse(Object.fromEntries(values));
    if (!parsed.success) {
      const { message, fieldErrors } = formatValidationErrors(parsed.error);
      setView({ state: "error", message, errors: fieldErrors });
      return;
    }

    setView({ state: "pending" });
    try {
      const workshop = await registerWorkshop(parsed.data);
      setView({ state: "success", name: workshop.workshopName });
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setView({
          state: "error",
          message: error.message,
          errors: error.status === 409 ? { email: error.message } : error.fieldErrors,
        });
      } else {
        setView({
          state: "error",
          message:
            "No pudimos confirmar el registro. Verifica si el taller ya existe antes de volver a intentarlo.",
          errors: {},
        });
      }
    }
  }

  const fieldErrors = view.state === "error" ? view.errors : {};
  return (
    <main>
      <header>
        <img src="/roda-icon.svg" width="44" height="44" alt="" />
        <div>
          <h1>Roda</h1>
          {view.state === "success" ? (
            <p>Taller registrado</p>
          ) : view.state === "current" ? (
            <p>Tu taller</p>
          ) : view.state === "loading" || view.state === "unavailable" ? null : (
            <p>Registrar un taller</p>
          )}
        </div>
      </header>
      {view.state === "loading" ? (
        <p role="status">Verificando sesión…</p>
      ) : view.state === "unavailable" ? (
        <>
          <p role="alert" className="error" ref={feedback} tabIndex={-1}>
            No pudimos verificar tu sesión.
          </p>
          <button type="button" onClick={() => setView({ state: "loading" })}>
            Reintentar
          </button>
        </>
      ) : view.state === "current" ? (
        <p className="confirmation" role="status">
          <strong>{view.name}</strong>
        </p>
      ) : view.state === "success" ? (
        <p className="confirmation" ref={feedback} tabIndex={-1}>
          Registraste <strong>{view.name}</strong> en Roda.
        </p>
      ) : (
        <form ref={form} method="post" noValidate onSubmit={submit}>
          <fieldset disabled={pending} aria-label="Datos del taller">
            {fields.map(({ name, label, type, autoComplete }) => (
              <div className="field" key={name}>
                <label htmlFor={name}>{label}</label>
                <input
                  id={name}
                  name={name}
                  type={type}
                  autoComplete={autoComplete}
                  required
                  aria-invalid={Boolean(fieldErrors[name])}
                  aria-describedby={
                    fieldErrors[name] ? `${name}-error` : name === "password" ? "hint" : undefined
                  }
                />
                {fieldErrors[name] ? (
                  <p className="error" id={`${name}-error`}>
                    {fieldErrors[name]}
                  </p>
                ) : name === "password" ? (
                  <p id="hint">De 8 a 128 caracteres.</p>
                ) : null}
              </div>
            ))}
          </fieldset>
          {view.state === "error" && !fields.some(({ name }) => fieldErrors[name]) && (
            <p className="error" ref={feedback} tabIndex={-1} role="alert">
              {view.message}
            </p>
          )}
          <button type="submit" disabled={pending}>
            {pending ? "Registrando taller…" : "Registrar taller"}
          </button>
          <span role="status" className="sr-only">
            {pending ? "Registrando taller…" : ""}
          </span>
        </form>
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Falta el contenedor de Roda.");
createRoot(root).render(
  <StrictMode>
    <WorkshopRegistration />
  </StrictMode>,
);
