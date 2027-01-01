import { passwordForgotSchema, passwordResetSchema } from "@roda/shared";
import { type FormEvent, useState } from "react";
import { AppLayout } from "./AppLayout";
import { ApiError, apiRequest } from "./lib/api";
import { AccessHeading } from "./RodaAccess";

const inputClass =
  "min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-3 py-2 text-base text-ot-ink";
const linkClass = "inline-flex min-h-11 items-center text-ot-link underline underline-offset-2";

export function consumePasswordResetToken(): string | null {
  const url = new URL(location.href);
  if (url.pathname !== "/restablecer-contrasena") return null;
  const token = url.searchParams.get("token");
  if (url.search) history.replaceState(history.state, "", url.pathname);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export function ResetPasswordPage({ reset, token }: { reset: boolean; token: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || message || (reset && !token)) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = reset
      ? passwordResetSchema.safeParse({ ...fields, token })
      : passwordForgotSchema.safeParse(fields);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revisa los datos e inténtalo otra vez.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ message: string }>(
        reset ? "/api/auth/password/reset" : "/api/auth/password/forgot",
        { method: "POST", body: JSON.stringify(parsed.data) },
      );
      setMessage(result.message);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "No pudimos completar la solicitud.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppLayout page="access">
      <section className="ot-sheet ot-recovery w-full">
        <AccessHeading
          title={reset ? "Restablecer contraseña" : "Recuperar contraseña"}
          description={
            reset
              ? token
                ? "Usa entre 8 y 128 caracteres. Escribe la misma contraseña en ambos campos."
                : undefined
              : "Escribe el correo del taller para solicitar un enlace de recuperación."
          }
        />
        {reset && !token ? (
          <p role="alert">El enlace no es válido. Solicita otro para recuperar tu contraseña.</p>
        ) : message ? (
          <p className="ot-confirm-note" role="status">
            {message}
          </p>
        ) : (
          <form className="space-y-3.5" onSubmit={(event) => void submit(event)}>
            <fieldset className="space-y-3.5" disabled={busy}>
              {reset ? (
                <>
                  <label className="block">
                    Nueva contraseña
                    <input
                      className={inputClass}
                      name="newPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                      required
                    />
                  </label>
                  <label className="block">
                    Confirma la nueva contraseña
                    <input
                      className={inputClass}
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                      required
                    />
                  </label>
                </>
              ) : (
                <label className="block">
                  Correo del taller
                  <input
                    className={inputClass}
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                  />
                </label>
              )}
              <button
                className="ot-btn min-h-11 w-full rounded-md bg-ot-action px-4 py-2 font-bold text-ot-on-action"
                type="submit"
              >
                {busy ? "Enviando…" : reset ? "Guardar contraseña" : "Enviar enlace"}
              </button>
            </fieldset>
          </form>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="ot-action-row">
          {reset && !message && (
            <a
              className={token ? linkClass : "ot-btn ot-secondary-action"}
              href="/recuperar-contrasena"
            >
              Solicitar otro enlace
            </a>
          )}
          <a className={linkClass} href="/acceso">
            Volver a iniciar sesión
          </a>
        </div>
      </section>
    </AppLayout>
  );
}
