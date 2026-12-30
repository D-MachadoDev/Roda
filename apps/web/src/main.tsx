import {
  formatValidationErrors,
  loginSchema,
  type RegisterInput,
  registerSchema,
} from "@roda/shared";
import { type FormEvent, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ApiError,
  fetchCurrentWorkshop,
  loginWorkshop,
  logoutWorkshop,
  registerWorkshop,
} from "./lib/api";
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
  | { state: "loading" | "unavailable" | "ready" | "signedOut" | "pending" }
  | { state: "error"; message: string; errors: Record<string, string> }
  | { state: "success" | "current" | "leaving" | "logoutError"; name: string };

function WorkshopAccess() {
  const [view, setView] = useState<View>({ state: "loading" });
  const [mode, setMode] = useState<"login" | "register">("login");
  const registering = mode === "register";
  const busyText = registering ? "Registrando taller…" : "Entrando…";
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
    if (view.state === "signedOut") form.current?.querySelector("input")?.focus();
    if (["error", "success", "unavailable", "current", "logoutError"].includes(view.state)) {
      const invalid = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      (invalid ?? feedback.current)?.focus();
    }
  }, [view]);

  function selectMode(next: typeof mode) {
    if (mode === next || pending) return;
    setMode(next);
    setView({ state: "ready" });
  }

  async function leave(name: string) {
    setView({ state: "leaving", name });
    try {
      await logoutWorkshop();
      setMode("login");
      setView({ state: "signedOut" });
    } catch {
      setView({ state: "logoutError", name });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const input = Object.fromEntries(values);
    const parsed = registering
      ? { mode: "register" as const, ...registerSchema.safeParse(input) }
      : { mode: "login" as const, ...loginSchema.safeParse(input) };
    if (!parsed.success) {
      const { message, fieldErrors } = formatValidationErrors(parsed.error);
      setView({ state: "error", message, errors: fieldErrors });
      return;
    }

    setView({ state: "pending" });
    try {
      const workshop =
        parsed.mode === "register"
          ? await registerWorkshop(parsed.data)
          : await loginWorkshop(parsed.data);
      setView({ state: registering ? "success" : "current", name: workshop.workshopName });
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
          message: !registering
            ? "No pudimos iniciar sesión. Inténtalo de nuevo."
            : "No pudimos confirmar el registro. Verifica si el taller ya existe antes de volver a intentarlo.",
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
          ) : "name" in view ? (
            <p>Tu taller</p>
          ) : view.state === "loading" || view.state === "unavailable" ? null : (
            <p>Acceso al taller</p>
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
      ) : "name" in view ? (
        <>
          <p
            className="confirmation"
            ref={view.state === "logoutError" ? undefined : feedback}
            tabIndex={-1}
          >
            {view.state === "success" ? (
              <>
                Registraste <strong>{view.name}</strong> en Roda.
              </>
            ) : (
              <strong>{view.name}</strong>
            )}
          </p>
          {view.state === "logoutError" && (
            <p role="alert" className="error" ref={feedback} tabIndex={-1}>
              No pudimos confirmar el cierre de sesión. Inténtalo de nuevo.
            </p>
          )}
          <button
            type="button"
            disabled={view.state === "leaving"}
            onClick={() => leave(view.name)}
          >
            {view.state === "leaving" ? "Cerrando sesión…" : "Cerrar sesión"}
          </button>
        </>
      ) : (
        <>
          <fieldset className="modes" disabled={pending} aria-label="Modo de acceso">
            <button type="button" aria-pressed={!registering} onClick={() => selectMode("login")}>
              Entrar
            </button>
            <button type="button" aria-pressed={registering} onClick={() => selectMode("register")}>
              Crear cuenta
            </button>
          </fieldset>
          <form key={mode} ref={form} method="post" noValidate onSubmit={submit}>
            <fieldset
              disabled={pending}
              aria-label={registering ? "Datos del taller" : "Datos de acceso"}
            >
              {fields
                .filter((field) => registering || field.name !== "workshopName")
                .map(({ name, label, type, autoComplete }) => (
                  <div className="field" key={name}>
                    <label htmlFor={name}>{label}</label>
                    <input
                      id={name}
                      name={name}
                      type={type}
                      autoComplete={
                        !registering && type === "password" ? "current-password" : autoComplete
                      }
                      required
                      aria-invalid={Boolean(fieldErrors[name])}
                      aria-describedby={
                        fieldErrors[name]
                          ? `${name}-error`
                          : registering && name === "password"
                            ? "hint"
                            : undefined
                      }
                    />
                    {fieldErrors[name] ? (
                      <p className="error" id={`${name}-error`}>
                        {fieldErrors[name]}
                      </p>
                    ) : registering && name === "password" ? (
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
              {pending ? busyText : registering ? "Registrar taller" : "Iniciar sesión"}
            </button>
            <span role="status" className="sr-only">
              {pending ? busyText : ""}
            </span>
          </form>
        </>
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Falta el contenedor de Roda.");
createRoot(root).render(
  <StrictMode>
    <WorkshopAccess />
  </StrictMode>,
);
