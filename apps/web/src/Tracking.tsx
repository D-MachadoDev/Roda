import {
  type BudgetDecision,
  type BudgetOtpChallengeResponse,
  ORDER_STATUS_META,
  ORDER_STATUSES,
  type PublicOrderView,
} from "@roda/shared";
import { useEffect, useRef, useState } from "react";
import { BrandMark } from "./components/BrandMark";
import { Credit } from "./components/Credit";
import { PlateTag } from "./components/PlateTag";
import { StageProgressBar } from "./components/StageProgressBar";
import { StatusBadge, StatusGlyph } from "./components/StatusBadge";
import { ThemeToggle } from "./components/ThemeToggle";
import { ApiError, apiRequest } from "./lib/api";
import { BudgetRevisionSummary } from "./order-detail/BudgetRevisionSummary";
import { Budget } from "./order-detail/OrderDetailView";
import { Gallery, Share } from "./Photos";
import { PwaNotice } from "./PwaNotice";

const date = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});
const endpoint = (token: string) => `/api/public/orders/${encodeURIComponent(token)}`;
function historyLabel(order: PublicOrderView, event: PublicOrderView["statusHistory"][number]) {
  if (event.publicLabel) return event.publicLabel;
  const approval = order.approval;
  if (approval?.verified && event.createdAt === approval.decidedAt) {
    const action =
      approval.decision === "approved" ? "Presupuesto aprobado" : "Presupuesto rechazado";
    return approval.verificationMethod === "email_otp" ? `${action} por correo` : action;
  }
  return ORDER_STATUS_META[event.status].label;
}

function nextStep(order: PublicOrderView) {
  const state = order.budgetVerificationState;
  if (order.status !== "awaiting_approval") return ORDER_STATUS_META[order.status].description;
  if (state === "approved_verified")
    return "Aprobaste el presupuesto. El taller aún no ha cambiado la etapa.";
  if (state === "rejected_verified")
    return "Rechazaste el presupuesto. Habla con el taller si necesitas ajustes.";
  if (!order.budgetItems.length || state === "missing_budget")
    return "Consulta con el taller cuándo estará disponible el presupuesto.";
  if (
    !order.emailVerificationAvailable ||
    !["pending", "stale", "unverified_legacy"].includes(state ?? "")
  )
    return "Consulta con el taller cómo continuar con el presupuesto.";
  return state === "stale"
    ? "El presupuesto cambió. Revisa el nuevo total antes de decidir."
    : "Revisa el total y elige si apruebas o rechazas el presupuesto. Confirma con el código que recibas por correo.";
}

function Decision({
  order,
  update,
  reload,
}: {
  order: PublicOrderView;
  update: (order: PublicOrderView) => void;
  reload: () => void;
}) {
  const [challenge, setChallenge] = useState<BudgetOtpChallengeResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [check, setCheck] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const revisionId = order.pendingRevision?.id;
  useEffect(() => {
    if (challenge) input.current?.focus();
  }, [challenge]);
  if (
    !revisionId &&
    !["pending", "stale", "unverified_legacy"].includes(order.budgetVerificationState ?? "")
  )
    return null;
  async function submit(decision: BudgetDecision, code?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    const path = `${endpoint(order.publicToken)}/budget-decision/`;
    const init: RequestInit = {
      method: "POST",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify(
        code
          ? { decision, revisionId, challengeId: challenge?.challengeId, code }
          : { decision, revisionId },
      ),
    };
    try {
      if (code) update(await apiRequest<PublicOrderView>(`${path}verify`, init));
      else setChallenge(await apiRequest<BudgetOtpChallengeResponse>(`${path}request-code`, init));
    } catch (e) {
      if (e instanceof ApiError && e.code === "OTP_INVALID") {
        setError(e.message);
      } else if (
        e instanceof ApiError &&
        ["OTP_EXPIRED", "OTP_ATTEMPTS_EXHAUSTED"].includes(e.code ?? "")
      ) {
        setChallenge(undefined);
        setError(e.message);
      } else if (e instanceof ApiError && e.code === "CUSTOMER_EMAIL_MISSING") {
        setError(e.message);
      } else if (code || (e instanceof ApiError && [404, 409].includes(e.status))) {
        setCheck(true);
        setError(
          "No pudimos confirmar tu decisión. Consulta el estado actual antes de volver a intentarlo.",
        );
      } else setError(e instanceof ApiError ? e.message : "No pudimos solicitar el código.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ot-sheet space-y-3">
      <h2 className="ot-section-title">
        {revisionId ? "Tu respuesta al incremento" : "Tu decisión"}
      </h2>
      {!order.emailVerificationAvailable ? (
        <p>La verificación por correo no está disponible. Consulta con el taller.</p>
      ) : check ? (
        <button type="button" onClick={reload}>
          Consultar estado
        </button>
      ) : challenge ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(challenge.decision, input.current?.value);
          }}
        >
          <p role="status">
            Busca el código en el correo registrado con el taller. Vence el{" "}
            {date.format(new Date(challenge.expiresAt))} (Colombia).
          </p>
          <label className="field">
            Código de 6 dígitos
            <input
              ref={input}
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoComplete="one-time-code"
              readOnly={busy}
            />
          </label>
          <div className="ot-action-row">
            <button
              type="submit"
              className="ot-btn min-h-11 rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
              disabled={busy}
            >
              {challenge.decision === "approved" ? "Confirmar aprobación" : "Confirmar rechazo"}
            </button>
            <button
              type="button"
              className="ot-btn ot-secondary-action"
              disabled={busy}
              onClick={() => {
                setChallenge(undefined);
                setError("");
              }}
            >
              Cambiar decisión o pedir otro código
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>
            Elige una opción para solicitar un código por correo. Tu decisión se guarda al confirmar
            el código.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className="ot-btn min-h-11 rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover disabled:opacity-60"
              disabled={busy}
              onClick={() => void submit("approved")}
            >
              {revisionId ? "Aprobar incremento" : "Aprobar con código al correo"}
            </button>
            <button
              className="ot-btn ot-decision-reject min-h-11 rounded-md px-4 py-2 text-[14px] font-bold disabled:opacity-60"
              type="button"
              disabled={busy}
              onClick={() => void submit("rejected")}
            >
              {revisionId ? "Rechazar incremento" : "Rechazar con código al correo"}
            </button>
          </div>
        </>
      )}
      {busy && <p role="status">{challenge ? "Verificando…" : "Solicitando código…"}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
export function Tracking({ token }: { token: string }) {
  const [result, setResult] = useState<PublicOrderView | "loading" | "missing" | "error">(
    "loading",
  );
  const [retry, setRetry] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  function reload() {
    setResult("loading");
    setRetry((n) => n + 1);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry refreshes this URL.
  useEffect(() => {
    document.title = "Seguimiento · Roda";
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) {
      setResult("missing");
      return;
    }
    const controller = new AbortController();
    apiRequest<PublicOrderView>(endpoint(token), {
      credentials: "omit",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data?.publicToken === token ? data : "error");
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setResult(e instanceof ApiError && e.status === 404 ? "missing" : "error");
      });
    return () => controller.abort();
  }, [token, retry]);
  useEffect(() => {
    if (result !== "loading") title.current?.focus();
  }, [result]);
  const order = typeof result === "object" ? result : null;
  const status = order && ORDER_STATUS_META[order.status];
  return (
    <div className="flex min-h-svh flex-col bg-ot-ground text-ot-ink">
      <a href="#seguimiento-principal" className="skip-link">
        Saltar al seguimiento de la orden
      </a>
      <header className="ot-header">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a
            href="#seguimiento-principal"
            aria-label={`Roda, inicio del seguimiento · ${order?.workshopName ?? "Roda"} · Seguimiento de reparación`}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-sm"
          >
            <BrandMark size={32} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-extrabold leading-tight text-[var(--ot-on-header)]">
                {order ? order.workshopName : "Roda"}
              </p>
              <p className="text-[12px] text-[var(--ot-header-muted)]">Seguimiento de reparación</p>
            </div>
          </a>
          <div className="flex flex-wrap items-center gap-2.5">
            <ThemeToggle variant="header" />
            {order && (
              <div className="ot-order-stamp">
                <span className="ot-order-stamp-label">ORDEN</span>
                <span className="ot-order-stamp-code" data-testid="public-order-code">
                  {order.id}
                </span>
              </div>
            )}
          </div>
        </div>
      </header>
      <main
        id="seguimiento-principal"
        tabIndex={-1}
        className="ot-main mx-auto w-full max-w-5xl flex-1 py-4 outline-none sm:py-6"
      >
        <PwaNotice />
        {order && status ? (
          <div className="space-y-4 sm:space-y-5">
            <section className="space-y-2.5 border-b border-ot-rule pb-4">
              <h1 ref={title} tabIndex={-1} className="ot-page-title">
                {order.equipmentLabel}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <PlateTag
                  value={order.plateOrSerial}
                  equipmentLabel={order.equipmentLabel}
                  size="md"
                />
                <StatusBadge status={order.status} />
              </div>
              <StageProgressBar status={order.status} compact />
              <p className="text-[13.5px] font-medium text-ot-secondary">
                {status.description}{" "}
                <span className="text-ot-muted">
                  · Actualizado el{" "}
                  <time dateTime={order.updatedAt}>{date.format(new Date(order.updatedAt))}</time>
                </span>
              </p>
            </section>
            <div className="ot-detail-grid">
              <div className="ot-detail-main min-w-0 space-y-4">
                {order.pendingRevision && (
                  <BudgetRevisionSummary revision={order.pendingRevision}>
                    <Decision
                      key={order.pendingRevision.id}
                      order={order}
                      update={setResult}
                      reload={reload}
                    />
                  </BudgetRevisionSummary>
                )}
                <Budget order={order} totalFirst />
                {order.photos.length > 0 && (
                  <section className="ot-sheet space-y-3">
                    <h2 className="ot-section-title">Fotos de ingreso ({order.photos.length})</h2>
                    <p className="mt-1 text-[13px] text-ot-muted">Toca una foto para ampliarla.</p>
                    <Gallery photos={order.photos} />
                  </section>
                )}
                {!order.pendingRevision && (
                  <Decision order={order} update={setResult} reload={reload} />
                )}
              </div>
              <aside className="ot-detail-aside space-y-4">
                <section className="ot-sheet">
                  <h2 className="ot-section-title">Motivo y etapas</h2>
                  <p className="mt-2 whitespace-pre-wrap rounded-md border border-ot-rule-soft bg-ot-surface-alt p-3 text-[13.5px] leading-relaxed text-ot-secondary">
                    {order.problemDescription}
                  </p>
                  <ol
                    aria-label="Progreso de la reparación"
                    className="mt-3 divide-y divide-ot-rule-soft"
                  >
                    {ORDER_STATUSES.map((step) => {
                      const current = order.status === step;
                      const recorded = order.statusHistory.some((event) => event.status === step);
                      return (
                        <li
                          key={step}
                          aria-current={current ? "step" : undefined}
                          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm ${current ? "border-l-[3px] border-l-[var(--ot-header-mark)] bg-ot-surface-alt px-2.5 font-bold text-ot-ink" : ""}`}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <StatusGlyph status={step} />
                            <span className="min-w-0">{ORDER_STATUS_META[step].label}</span>
                          </span>
                          <span className="text-[12px] font-medium text-ot-muted">
                            {current ? "Actual" : recorded ? "Registrada" : "Pendiente"}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  <h3 className="mt-3 text-sm font-bold">
                    {order.status === "delivered" ? "Entrega" : "Siguiente paso"}
                  </h3>
                  <p className="text-sm text-ot-secondary">{nextStep(order)}</p>
                </section>
                <section className="ot-sheet space-y-3">
                  <h2 className="ot-section-title">Historial de novedades</h2>
                  <ol className="ot-timeline">
                    {order.statusHistory.map((event) => (
                      <li className="relative pb-3" key={event.id}>
                        <span
                          className="ot-timeline-dot"
                          aria-hidden="true"
                          data-kind={
                            historyLabel(order, event).endsWith("por correo")
                              ? "approval"
                              : "general"
                          }
                        />
                        <strong>{historyLabel(order, event)}</strong>
                        <p className="text-[13px] text-ot-muted">
                          {date.format(new Date(event.createdAt))}
                        </p>
                      </li>
                    ))}
                  </ol>
                  {!order.statusHistory.length && <p>Sin cambios registrados.</p>}
                </section>
                <Share token={token} />
              </aside>
            </div>
          </div>
        ) : (
          <section className="ot-sheet mx-auto max-w-lg p-8 text-center">
            <BrandMark size={44} className="mx-auto mb-3" />
            <h1 tabIndex={-1} ref={title} className="text-xl font-bold text-ot-ink">
              {result === "missing" ? "Orden no encontrada" : "Seguimiento de la orden"}
            </h1>
            {result === "loading" ? (
              <p role="status">Cargando orden…</p>
            ) : result === "missing" ? (
              <p>Solicita al taller un enlace vigente.</p>
            ) : (
              <>
                <p role="alert">No pudimos cargar la orden.</p>
                <button type="button" className="ot-back" onClick={reload}>
                  Reintentar
                </button>
              </>
            )}
          </section>
        )}
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 py-3 text-right sm:px-6">
        <Credit />
      </footer>
    </div>
  );
}
