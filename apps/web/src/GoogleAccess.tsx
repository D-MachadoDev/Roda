import type { AuthProvidersDTO } from "@roda/shared";
import { useEffect, useState } from "react";
import { apiRequest } from "./lib/api";

type Intent = "login" | "register";
const key = "roda-google-intent";
const messages = new Map([
  ["email_link_invalid", "El enlace no es válido o ya se usó. Solicita otro enlace para entrar."],
  ["email_link_expired", "El enlace venció. Solicita otro enlace para entrar."],
  ["google_cancelled", "Cancelaste el acceso con Google. Puedes volver a intentarlo."],
  [
    "google_account_exists",
    "Ya existe una cuenta con ese correo. Elige «Entrar» y usa tu método de acceso habitual.",
  ],
  [
    "google_not_registered",
    "Esta cuenta de Google no está registrada. Elige «Crear cuenta» para registrarte.",
  ],
  ["google_not_configured", "El acceso con Google no está disponible. Usa tu correo y contraseña."],
  [
    "google_auth_failed",
    "No pudimos verificar tu cuenta de Google. Vuelve a intentarlo o usa tu contraseña.",
  ],
]);

export function consumeAccessReturn() {
  const url = new URL(location.href);
  const code = url.pathname === "/acceso" ? url.searchParams.get("error") : null;
  let intent: Intent = code === "google_account_exists" ? "register" : "login";
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (code?.startsWith("google_") && (saved === "register" || saved === "login")) intent = saved;
  } catch {
    // El navegador puede bloquear el almacenamiento de esta pestaña.
  }
  const message = messages.get(code ?? "");
  if (!message) return null;
  url.searchParams.delete("error");
  history.replaceState(history.state, "", url);
  return { intent, message };
}

const unavailable: AuthProvidersDTO = {
  google: false,
  emailLink: false,
  passwordReset: false,
  demoLogin: false,
};

export function useAccessProviders() {
  const [providers, setProviders] = useState<AuthProvidersDTO | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    apiRequest<Partial<AuthProvidersDTO>>("/api/auth/providers", { signal })
      .then((result) => {
        if (signal.aborted) return;
        setProviders({
          google: result?.google === true,
          emailLink: result?.emailLink === true,
          passwordReset: result?.passwordReset === true,
          demoLogin: result?.demoLogin === true,
        });
      })
      .catch(() => {
        if (!signal.aborted) setProviders(unavailable);
      });
    return () => controller.abort();
  }, []);
  return providers;
}

export function startGoogleAccess(intent: Intent) {
  try {
    sessionStorage.setItem(key, intent);
  } catch {
    // Solo se recuerda el modo, nunca los campos del formulario.
  }
  location.assign(`/api/auth/google/start?intent=${intent}`);
}

export function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
