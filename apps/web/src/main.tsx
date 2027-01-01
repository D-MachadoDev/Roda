import {
  type BudgetItemInput,
  type CreateOrderParsed,
  calculateBudgetTotalCop,
  createOrderSchema,
  emailLinkStartSchema,
  formatValidationErrors,
  type ListOrdersQueryParsed,
  listOrdersQuerySchema,
  loginSchema,
  type OrderDetail,
  type RegisterInput,
  registerSchema,
  type WorkshopPublicDTO,
} from "@roda/shared";
import { type FormEvent, StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CompleteProfilePage } from "./CompleteProfilePage";
import { BrandMark } from "./components/BrandMark";
import {
  consumeAccessReturn,
  GoogleGlyph,
  startGoogleAccess,
  useAccessProviders,
} from "./GoogleAccess";
import {
  ApiError,
  apiRequest,
  createOrderWithAttempt,
  fetchCurrentWorkshop,
  getOrderAttempt,
  listOrders,
  loginWorkshop,
  logoutWorkshop,
  registerWorkshop,
} from "./lib/api";
import { initializeTheme } from "./lib/theme";
import { getWorkshopVocabulary } from "./lib/vocabulary";
import type { IntakePhoto } from "./order/IntakePhotos";
import { uploadOrderPhoto } from "./Photos";
import { consumePasswordResetToken, ResetPasswordPage } from "./ResetPasswordPage";
import { RodaAccess } from "./RodaAccess";
import { Tracking } from "./Tracking";
import "./index.css";
import { AppLayout } from "./AppLayout";
import {
  NewOrderForm,
  type OrderDraft,
  type OrderLine,
  type OrderState,
} from "./order/NewOrderForm";
import { OrderDetailView } from "./order-detail/OrderDetailView";
import { PrivateOrderDetail } from "./order-detail/PrivateOrderDetail";
import { stripLegacyStageNotes } from "./order-detail/stage-attempt";
import { useOrderDetailRoute } from "./order-detail/use-order-detail-route";
import { type OrdersFilters, OrdersList, type OrdersResult } from "./orders-list/OrdersList";

import "./flow-states.css";

const DEFAULT_ORDERS_QUERY: ListOrdersQueryParsed = { page: 1, pageSize: 10 };

function filtersFromQuery(query: ListOrdersQueryParsed): OrdersFilters {
  return {
    q: query.q ?? "",
    status: query.status ?? "",
  };
}

function readOrdersQueryFromUrl(): ListOrdersQueryParsed {
  const raw = Object.fromEntries(new URLSearchParams(window.location.search).entries());
  const parsed = listOrdersQuerySchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_ORDERS_QUERY;
}

function buildOrdersSearch(query: ListOrdersQueryParsed): string {
  const params = new URLSearchParams();
  if (query.q) {
    params.set("q", query.q);
  }
  if (query.status) {
    params.set("status", query.status);
  }
  if (query.page > 1) {
    params.set("page", String(query.page));
  }
  if (query.pageSize !== DEFAULT_ORDERS_QUERY.pageSize) {
    params.set("pageSize", String(query.pageSize));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

function pushOrdersQueryUrl(query: ListOrdersQueryParsed): void {
  const nextSearch = buildOrdersSearch(query);
  if (window.location.search === nextSearch) return;
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  window.history.pushState(window.history.state, "", nextUrl);
}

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

const copFormatter = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

function createEmptyLine(): OrderLine {
  return {
    id: crypto.randomUUID(),
    description: "",
    quantity: "1",
    unitPriceCop: "",
  };
}

function createInitialDraft(): OrderDraft {
  return {
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    equipmentLabel: "",
    plateOrSerial: "",
    problemDescription: "",
    budgetItems: [createEmptyLine()],
  };
}

function parseExplicitInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : Number.NaN;
}

function computeDraftTotalCop(rows: readonly OrderLine[]): number | null {
  if (rows.length === 0) return null;
  const validItems: Array<Pick<BudgetItemInput, "quantity" | "unitPriceCop">> = [];
  for (const row of rows) {
    const quantity = parseExplicitInt(row.quantity);
    const unitPriceCop = parseExplicitInt(row.unitPriceCop);
    if (
      quantity === undefined ||
      unitPriceCop === undefined ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isInteger(unitPriceCop) ||
      unitPriceCop < 0
    ) {
      return null;
    }
    validItems.push({ quantity, unitPriceCop });
  }
  return calculateBudgetTotalCop(validItems);
}

function formatBudgetAmount(amount: number): string {
  return `$ ${copFormatter.format(amount)} COP`;
}

// Persiste solo la clave del intento por taller en la pestaña actual (sin datos de cliente ni presupuesto).
function pendingAttemptStorageKey(workshopId: string): string {
  return `roda:pending-order-attempt:${workshopId}`;
}

function readStoredAttemptKey(workshopId: string): string | null {
  try {
    const value = window.sessionStorage.getItem(pendingAttemptStorageKey(workshopId));
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeStoredAttemptKey(workshopId: string, key: string): void {
  try {
    window.sessionStorage.setItem(pendingAttemptStorageKey(workshopId), key);
  } catch {
    // Si sessionStorage no está disponible, se conserva al menos en memoria.
  }
}

function clearStoredAttemptKey(workshopId: string): void {
  try {
    window.sessionStorage.removeItem(pendingAttemptStorageKey(workshopId));
  } catch {
    // Ignora errores de almacenamiento al limpiar.
  }
}

interface PendingAttempt {
  key: string;
  // Snapshot inmutable del payload realmente enviado; null solo tras recarga sin datos en memoria.
  payload: CreateOrderParsed | null;
  notVisibleYet: boolean;
}

type View =
  | { state: "loading" | "sessionChanging" | "unavailable" | "ready" | "signedOut" | "pending" }
  | { state: "emailRequested" | "accessChanged" | "demoPending" }
  | { state: "error"; message: string; errors: Record<string, string> }
  | {
      state: "success" | "current" | "leaving" | "logoutError" | "newOrder" | "orderCreated";
      workshop: WorkshopPublicDTO;
      order?: OrderDetail;
      conflictResolved?: boolean;
      photoWarning?: boolean;
      logoutFailed?: boolean;
      sessionNotice?: string;
    };

const tracking = /^\/seguimiento(?:\/|$)/.test(location.pathname);
const accessReturn = tracking ? null : consumeAccessReturn();

function WorkshopAccess() {
  const callback = useRef(accessReturn);
  const providers = useAccessProviders();
  const demoPending = useRef(false);
  const [view, setView] = useState<View>({ state: "loading" });
  const [mode, setMode] = useState<"login" | "register" | "email">(accessReturn?.intent ?? "login");
  const [draft, setDraft] = useState<OrderDraft>(createInitialDraft);
  const [orderState, setOrderState] = useState<OrderState>({ kind: "editing" });
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);
  const [storedPendingKey, setStoredPendingKey] = useState<string | null>(null);
  const [storedCheckStatus, setStoredCheckStatus] = useState<
    "idle" | "checking" | "notVisible" | "error"
  >("idle");
  const [intakePhotos, setIntakePhotos] = useState<readonly IntakePhoto[]>([]);
  const [ordersReloadTick, setOrdersReloadTick] = useState(0);
  const [ordersQuery, setOrdersQuery] = useState<ListOrdersQueryParsed>(DEFAULT_ORDERS_QUERY);
  const [ordersDraft, setOrdersDraft] = useState<OrdersFilters>(() =>
    filtersFromQuery(DEFAULT_ORDERS_QUERY),
  );
  const [ordersSearchError, setOrdersSearchError] = useState<string | undefined>(undefined);
  const [ordersResult, setOrdersResult] = useState<OrdersResult>({ kind: "loading" });
  const lastConfirmedWorkshop = useRef<string | null>(null);
  const activeWorkshopIdRef = useRef<string | null>(null);
  const ordersRequestRef = useRef(0);
  const attemptKeyRef = useRef<string | null>(null);
  const pendingAttemptRef = useRef<PendingAttempt | null>(null);
  const orderOperationRef = useRef<symbol | null>(null);
  const registering = mode === "register";
  const byEmail = mode === "email";
  const busyText = byEmail
    ? "Solicitando enlace…"
    : registering
      ? "Registrando taller…"
      : "Entrando…";
  const retryAccess = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const newOrderHeadingRef = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const pending = view.state === "pending" || view.state === "demoPending";

  const bindOrdersLocation = useCallback((confirmedId: string, workshopChanged = false) => {
    const historyState = window.history.state;
    const origin = historyState?.ordersWorkshopId;
    const foreign = Boolean(origin && origin !== confirmedId);
    const url =
      foreign || workshopChanged ? `${window.location.pathname}${window.location.hash}` : undefined;
    window.history.replaceState({ ...historyState, ordersWorkshopId: confirmedId }, "", url);
    const query = readOrdersQueryFromUrl();
    setOrdersQuery(query);
    setOrdersDraft(filtersFromQuery(query));
    setOrdersSearchError(undefined);
    return foreign;
  }, []);

  const confirmWorkshop = useCallback(
    (workshop: WorkshopPublicDTO, state: "current" | "success" = "current") => {
      const previous = lastConfirmedWorkshop.current;
      const changed = previous !== null && previous !== workshop.id;
      const foreign = bindOrdersLocation(workshop.id, changed);
      lastConfirmedWorkshop.current = workshop.id;
      setStoredPendingKey(readStoredAttemptKey(workshop.id));
      setStoredCheckStatus("idle");
      setView({
        state,
        workshop,
        sessionNotice:
          changed || foreign
            ? "Cambió el taller de la sesión. Se limpió el borrador anterior para proteger tus datos."
            : undefined,
      });
    },
    [bindOrdersLocation],
  );

  useEffect(() => {
    if (view.state !== "loading") return;
    const controller = new AbortController();
    const { signal } = controller;
    fetchCurrentWorkshop(signal)
      .then((workshop) => {
        if (signal.aborted) return;
        const result = callback.current;
        callback.current = null;
        if (workshop === null) {
          setView(
            result ? { state: "error", message: result.message, errors: {} } : { state: "ready" },
          );
        } else if (typeof workshop?.workshopName === "string" && workshop.workshopName.trim()) {
          confirmWorkshop(workshop);
        } else setView({ state: "unavailable" });
      })
      .catch(() => {
        if (!signal.aborted) setView({ state: "unavailable" });
      });
    return () => controller.abort();
  }, [view.state, confirmWorkshop]);

  useEffect(() => {
    if ("workshop" in view && view.logoutFailed) {
      feedback.current?.focus();
      return;
    }
    if (view.state === "newOrder") {
      newOrderHeadingRef.current?.focus();
      return;
    }
    if (view.state === "ready" && retryAccess.current) {
      retryAccess.current = false;
      form.current?.querySelector("input")?.focus({ preventScroll: true });
    }
    if (view.state === "signedOut" || view.state === "accessChanged")
      form.current?.querySelector("input")?.focus();
    if (
      [
        "emailRequested",
        "error",
        "success",
        "unavailable",
        "current",
        "logoutError",
        "orderCreated",
      ].includes(view.state)
    ) {
      const invalid = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      (invalid ?? feedback.current)?.focus();
    }
  }, [view]);

  function selectMode(next: typeof mode) {
    if (
      mode === next ||
      pending ||
      demoPending.current ||
      (next === "email" && !providers?.emailLink)
    )
      return;
    setMode(next);
    setView({ state: byEmail || next === "email" ? "accessChanged" : "ready" });
  }

  const isOrdersView =
    view.state === "current" ||
    view.state === "success" ||
    view.state === "leaving" ||
    view.state === "logoutError";
  const workshopId = isOrdersView ? view.workshop.id : null;
  const { orderId, openOrder, backToList, discardOrderRoute } = useOrderDetailRoute(
    workshopId,
    ordersResult.kind === "success",
  );
  const profilePending = "workshop" in view && view.workshop.onboardingCompletedAt === null;
  const activeWorkshopId =
    orderId || view.state === "leaving" || profilePending ? null : workshopId;

  const clearInMemoryOrderFlow = useCallback(() => {
    activeWorkshopIdRef.current = null;
    ordersRequestRef.current += 1;
    orderOperationRef.current = null;
    setOrdersResult({ kind: "loading" });
    setOrdersSearchError(undefined);
    attemptKeyRef.current = null;
    pendingAttemptRef.current = null;
    setPendingAttempt(null);
    setStoredPendingKey(null);
    setStoredCheckStatus("idle");
    setDraft(createInitialDraft());
    setIntakePhotos([]);
    setOrderState({ kind: "editing" });
  }, []);

  const handleDetailSessionExpired = useCallback(() => {
    clearInMemoryOrderFlow();
    setMode("login");
    setView({ state: "signedOut" });
  }, [clearInMemoryOrderFlow]);

  const handleDetailWorkshopChanged = useCallback(
    (workshop: WorkshopPublicDTO) => {
      clearInMemoryOrderFlow();
      discardOrderRoute();
      confirmWorkshop(workshop);
    },
    [clearInMemoryOrderFlow, confirmWorkshop, discardOrderRoute],
  );

  const handleWorkshopSessionChange = useCallback(
    async (previousWorkshopId: string, clearNewMarker: boolean) => {
      clearInMemoryOrderFlow();
      setView({ state: "sessionChanging" });
      if (clearNewMarker) {
        clearStoredAttemptKey(previousWorkshopId);
      }
      try {
        const nextWorkshop = await fetchCurrentWorkshop();
        if (nextWorkshop === null) {
          setMode("login");
          setView({ state: "signedOut" });
          return;
        }
        confirmWorkshop(nextWorkshop);
      } catch {
        setView({ state: "unavailable" });
      }
    },
    [clearInMemoryOrderFlow, confirmWorkshop],
  );

  useEffect(() => {
    const handlePopState = () => {
      if (workshopId) bindOrdersLocation(workshopId);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [bindOrdersLocation, workshopId]);

  useEffect(() => {
    activeWorkshopIdRef.current = activeWorkshopId;
    if (!activeWorkshopId || ordersReloadTick < 0) {
      ordersRequestRef.current += 1;
      setOrdersResult({ kind: "loading" });
      return;
    }

    const requestId = ordersRequestRef.current + 1;
    ordersRequestRef.current = requestId;
    const controller = new AbortController();
    setOrdersResult({ kind: "loading" });

    listOrders(activeWorkshopId, ordersQuery, controller.signal)
      .then((data) => {
        if (
          controller.signal.aborted ||
          ordersRequestRef.current !== requestId ||
          activeWorkshopIdRef.current !== activeWorkshopId
        ) {
          return;
        }
        setOrdersResult({ kind: "success", data });
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          ordersRequestRef.current !== requestId ||
          activeWorkshopIdRef.current !== activeWorkshopId
        ) {
          return;
        }
        if (error instanceof ApiError && error.status === 403) {
          void handleWorkshopSessionChange(activeWorkshopId, false);
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          clearInMemoryOrderFlow();
          setMode("login");
          setView({ state: "signedOut" });
          return;
        }
        setOrdersResult({
          kind: "error",
          onRetry: () => setOrdersReloadTick((tick) => tick + 1),
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    activeWorkshopId,
    ordersQuery,
    ordersReloadTick,
    clearInMemoryOrderFlow,
    handleWorkshopSessionChange,
  ]);

  function clearOrderAttempt(workshopId?: string) {
    attemptKeyRef.current = null;
    pendingAttemptRef.current = null;
    setPendingAttempt(null);
    if (workshopId) {
      clearStoredAttemptKey(workshopId);
      setStoredPendingKey(null);
      setStoredCheckStatus("idle");
    }
  }

  function resetOrderFlow(workshopId?: string) {
    clearOrderAttempt(workshopId);
    setDraft(createInitialDraft());
    setIntakePhotos([]);
    setOrderState({ kind: "editing" });
  }

  function openNewOrder(workshop: WorkshopPublicDTO) {
    if (pendingAttemptRef.current || readStoredAttemptKey(workshop.id)) return;
    resetOrderFlow();
    setView({ state: "newOrder", workshop });
  }

  // Reabre el formulario vacío fijando la misma clave recuperada (sin datos personales en almacenamiento).
  function reenterOrderWithStoredKey(workshop: WorkshopPublicDTO) {
    const key = storedPendingKey ?? readStoredAttemptKey(workshop.id);
    if (!key) return;
    attemptKeyRef.current = key;
    pendingAttemptRef.current = null;
    setPendingAttempt(null);
    setStoredPendingKey(key);
    setDraft(createInitialDraft());
    setIntakePhotos([]);
    setOrderState({ kind: "editing" });
    setView({ state: "newOrder", workshop });
  }

  function clearStaleOrderError() {
    if (pendingAttemptRef.current) return;
    setOrderState((prev) => (prev.kind === "error" ? { kind: "editing" } : prev));
  }

  async function leave(workshop: WorkshopPublicDTO) {
    if (view.state === "newOrder" && orderOperationRef.current) return;
    activeWorkshopIdRef.current = null;
    orderOperationRef.current = null;
    setStoredCheckStatus((status) => (status === "checking" ? "idle" : status));
    setView({ state: "leaving", workshop });
    try {
      await logoutWorkshop();
      // Conserva la clave pendiente por taller en sessionStorage para reanudar si el taller vuelve a entrar.
      clearInMemoryOrderFlow();
      setOrdersQuery(DEFAULT_ORDERS_QUERY);
      setOrdersDraft(filtersFromQuery(DEFAULT_ORDERS_QUERY));
      if (orderId) {
        discardOrderRoute();
      } else if (window.location.search) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
      }
      setMode("login");
      setView({ state: "signedOut" });
    } catch {
      if (view.state === "newOrder" || view.state === "orderCreated") {
        setView({ ...view, logoutFailed: true });
      } else {
        setView({ state: "logoutError", workshop });
      }
    }
  }

  function setUncertainPending(
    workshop: WorkshopPublicDTO,
    attempt: PendingAttempt,
    message: string,
  ) {
    pendingAttemptRef.current = attempt;
    attemptKeyRef.current = attempt.key;
    setPendingAttempt(attempt);
    setStoredPendingKey(attempt.key);
    writeStoredAttemptKey(workshop.id, attempt.key);
    setOrderState({
      kind: "pending",
      message,
      onCheck: () => {
        void checkOrderAttempt(workshop);
      },
    });
  }

  async function checkStoredAttempt(workshop: WorkshopPublicDTO) {
    const key = storedPendingKey ?? readStoredAttemptKey(workshop.id);
    if (!key || orderOperationRef.current) return;
    const operation = Symbol();
    orderOperationRef.current = operation;
    setStoredCheckStatus("checking");
    try {
      const recovered = await getOrderAttempt(workshop.id, key);
      if (orderOperationRef.current !== operation) return;
      if (recovered) {
        clearOrderAttempt(workshop.id);
        setDraft(createInitialDraft());
        setIntakePhotos([]);
        setOrderState({ kind: "editing" });
        setView({
          state: "orderCreated",
          workshop,
          order: recovered,
          photoWarning: intakePhotos.length > 0,
        });
        return;
      }
      setStoredCheckStatus("notVisible");
    } catch (error) {
      if (orderOperationRef.current !== operation) return;
      if (error instanceof ApiError && error.status === 401) {
        clearInMemoryOrderFlow();
        setMode("login");
        setView({ state: "signedOut" });
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        await handleWorkshopSessionChange(workshop.id, false);
        return;
      }
      setStoredCheckStatus("error");
    } finally {
      if (orderOperationRef.current === operation) orderOperationRef.current = null;
    }
  }

  async function checkOrderAttempt(workshop: WorkshopPublicDTO) {
    if (orderOperationRef.current) return;
    const current = pendingAttemptRef.current;
    const attemptKey = current?.key ?? attemptKeyRef.current;
    if (!attemptKey) {
      setOrderState({ kind: "editing" });
      return;
    }

    const operation = Symbol();
    orderOperationRef.current = operation;
    setOrderState({ kind: "checking" });
    try {
      const recovered = await getOrderAttempt(workshop.id, attemptKey);
      if (orderOperationRef.current !== operation) return;
      if (recovered) {
        clearOrderAttempt(workshop.id);
        setDraft(createInitialDraft());
        setIntakePhotos([]);
        setOrderState({ kind: "editing" });
        setView({
          state: "orderCreated",
          workshop,
          order: recovered,
          photoWarning: intakePhotos.length > 0,
        });
        return;
      }
      // 404 ATTEMPT_NOT_VISIBLE no garantiza que el PUT anterior no llegue tarde.
      const stillPending: PendingAttempt = {
        key: attemptKey,
        payload: current?.payload ?? null,
        notVisibleYet: true,
      };
      setUncertainPending(
        workshop,
        stillPending,
        "Aún no vemos la orden, pero el envío anterior podría llegar tarde. Vuelve a comprobar o reenvía el mismo intento.",
      );
    } catch (error) {
      if (orderOperationRef.current !== operation) return;
      if (error instanceof ApiError && error.status === 401) {
        clearInMemoryOrderFlow();
        setMode("login");
        setView({ state: "signedOut" });
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        await handleWorkshopSessionChange(workshop.id, false);
        return;
      }
      setUncertainPending(
        workshop,
        current ?? { key: attemptKey, payload: null, notVisibleYet: false },
        "No pudimos comprobar el estado de la orden. Inténtalo de nuevo antes de enviarla.",
      );
    } finally {
      if (orderOperationRef.current === operation) orderOperationRef.current = null;
    }
  }

  async function submitAttemptPayload(
    workshop: WorkshopPublicDTO,
    attemptKey: string,
    payload: CreateOrderParsed,
  ) {
    if (orderOperationRef.current) return;
    const operation = Symbol();
    orderOperationRef.current = operation;
    const hadPriorStoredMarker = readStoredAttemptKey(workshop.id) !== null;
    const snapshot: PendingAttempt = { key: attemptKey, payload, notVisibleYet: false };
    pendingAttemptRef.current = snapshot;
    attemptKeyRef.current = attemptKey;
    setPendingAttempt(snapshot);
    setStoredPendingKey(attemptKey);
    // Fija la clave antes del PUT para poder recuperar tras una recarga o pérdida de respuesta.
    writeStoredAttemptKey(workshop.id, attemptKey);
    setOrderState({ kind: "saving" });
    try {
      const order = await createOrderWithAttempt(workshop.id, attemptKey, payload);
      if (orderOperationRef.current !== operation) return;
      let photoWarning = false;
      for (const photo of intakePhotos) {
        if (orderOperationRef.current !== operation) return;
        try {
          await uploadOrderPhoto(order.id, workshop.id, photo.file, photo.caption, photo.visible);
        } catch {
          photoWarning = true;
          break;
        }
      }
      if (orderOperationRef.current !== operation) return;
      clearOrderAttempt(workshop.id);
      setDraft(createInitialDraft());
      setIntakePhotos([]);
      setOrderState({ kind: "editing" });
      setView({ state: "orderCreated", workshop, order, photoWarning });
    } catch (error) {
      if (orderOperationRef.current !== operation) return;
      if (error instanceof ApiError && error.status === 400) {
        clearOrderAttempt(workshop.id);
        setOrderState({
          kind: "error",
          error: {
            message: error.message,
            fieldErrors: error.fieldErrors,
          },
        });
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        clearInMemoryOrderFlow();
        setMode("login");
        setView({ state: "signedOut" });
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        // Si fue la primera solicitud sin marcador previo, el 403 confirma que no se procesó.
        await handleWorkshopSessionChange(workshop.id, !hadPriorStoredMarker);
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        // El mismo intento ya fue registrado con otros datos: consulta la orden real sin afirmar que se editaron.
        try {
          const existing = await getOrderAttempt(workshop.id, attemptKey);
          if (orderOperationRef.current !== operation) return;
          if (existing) {
            clearOrderAttempt(workshop.id);
            setDraft(createInitialDraft());
            setIntakePhotos([]);
            setOrderState({ kind: "editing" });
            setView({
              state: "orderCreated",
              workshop,
              order: existing,
              conflictResolved: true,
            });
            return;
          }
        } catch (lookupError) {
          if (orderOperationRef.current !== operation) return;
          if (lookupError instanceof ApiError && lookupError.status === 401) {
            clearInMemoryOrderFlow();
            setMode("login");
            setView({ state: "signedOut" });
            return;
          }
          if (lookupError instanceof ApiError && lookupError.status === 403) {
            // El 409 confirmó que existe un intento previo: conservar el marcador de A.
            await handleWorkshopSessionChange(workshop.id, false);
            return;
          }
          // Si falla la consulta, permanece en pending para reintentar comprobar sin perder la clave.
        }
        setUncertainPending(
          workshop,
          snapshot,
          "El intento anterior ya estaba registrado con otros datos. Compruébalo para ver la orden guardada.",
        );
        return;
      }
      setUncertainPending(
        workshop,
        snapshot,
        "No se confirmó el guardado. Comprueba si la orden se creó antes de volver a enviarla.",
      );
    } finally {
      if (orderOperationRef.current === operation) orderOperationRef.current = null;
    }
  }

  async function saveOrder(workshop: WorkshopPublicDTO) {
    if (orderOperationRef.current || pendingAttemptRef.current) return;
    const rawPayload = {
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      customerEmail: draft.customerEmail,
      equipmentLabel: draft.equipmentLabel,
      plateOrSerial: draft.plateOrSerial,
      problemDescription: draft.problemDescription,
      budgetItems: draft.budgetItems.map((line) => ({
        description: line.description,
        quantity: parseExplicitInt(line.quantity),
        unitPriceCop: parseExplicitInt(line.unitPriceCop),
      })),
    };

    const parsed = createOrderSchema.safeParse(rawPayload);
    if (!parsed.success) {
      setOrderState({ kind: "error", error: formatValidationErrors(parsed.error) });
      return;
    }

    const attemptKey = attemptKeyRef.current ?? crypto.randomUUID();
    await submitAttemptPayload(workshop, attemptKey, parsed.data);
  }

  async function resendPendingOrder(workshop: WorkshopPublicDTO) {
    const current = pendingAttemptRef.current;
    if (!current?.payload || !current.notVisibleYet || orderOperationRef.current) return;
    await submitAttemptPayload(workshop, current.key, current.payload);
  }

  async function enterDemo() {
    if (mode !== "login" || pending || demoPending.current || !providers?.demoLogin) return;
    demoPending.current = true;
    setView({ state: "demoPending" });
    try {
      const result = await apiRequest<{ workshop: WorkshopPublicDTO }>("/api/auth/demo", {
        method: "POST",
      });
      if (!result?.workshop?.id || !result.workshop.workshopName) throw new Error();
      confirmWorkshop(result.workshop);
    } catch {
      setView({
        state: "error",
        message: "No pudimos abrir el taller de demostración. Inténtalo de nuevo.",
        errors: {},
      });
    } finally {
      demoPending.current = false;
    }
  }

  function enterGoogle() {
    if (mode === "email" || pending || demoPending.current || !providers?.google) return;
    startGoogleAccess(mode);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || demoPending.current || (byEmail && !providers?.emailLink)) return;
    const values = new FormData(event.currentTarget);
    const input = Object.fromEntries(values);
    const parsed = byEmail
      ? { mode: "email" as const, ...emailLinkStartSchema.safeParse({ email: input.email }) }
      : registering
        ? { mode: "register" as const, ...registerSchema.safeParse(input) }
        : { mode: "login" as const, ...loginSchema.safeParse(input) };
    if (!parsed.success) {
      const { message, fieldErrors } = formatValidationErrors(parsed.error);
      setView({ state: "error", message, errors: fieldErrors });
      return;
    }

    setView({ state: "pending" });
    if (parsed.mode === "email") {
      try {
        const result = await apiRequest<{ ok: boolean }>("/api/auth/email/start", {
          method: "POST",
          body: JSON.stringify({ email: parsed.data.email }),
        });
        if (result?.ok !== true) throw new Error();
        setView({ state: "emailRequested" });
      } catch {
        setView({
          state: "error",
          message:
            "No pudimos confirmar la solicitud. Revisa tu correo antes de volver a intentarlo.",
          errors: {},
        });
      }
      return;
    }
    try {
      const workshop =
        parsed.mode === "register"
          ? await registerWorkshop(parsed.data)
          : await loginWorkshop(parsed.data);
      confirmWorkshop(workshop, registering ? "success" : "current");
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
  const isNewOrder = view.state === "newOrder";
  const orderBusy = orderState.kind === "saving" || orderState.kind === "checking";
  const orderLocked = orderBusy || pendingAttempt !== null;
  const canResendPending =
    orderState.kind === "pending" &&
    pendingAttempt !== null &&
    pendingAttempt.notVisibleYet &&
    pendingAttempt.payload !== null;

  const handleDraftChange = useCallback((next: OrdersFilters) => {
    setOrdersDraft(next);
    setOrdersSearchError(undefined);
  }, []);

  const handleSearchOrders = useCallback(
    (filters = ordersDraft) => {
      const parsed = listOrdersQuerySchema.safeParse({
        q: filters.q,
        status: filters.status || undefined,
        page: 1,
        pageSize: ordersQuery.pageSize,
      });
      if (!parsed.success) {
        const formatted = formatValidationErrors(parsed.error);
        setOrdersSearchError(formatted.fieldErrors.q ?? formatted.message);
        return;
      }
      setOrdersSearchError(undefined);
      setOrdersDraft(filtersFromQuery(parsed.data));
      setOrdersQuery(parsed.data);
      pushOrdersQueryUrl(parsed.data);
      setOrdersReloadTick((tick) => tick + 1);
    },
    [ordersDraft, ordersQuery.pageSize],
  );

  const handleClearOrders = useCallback(() => {
    const nextQuery: ListOrdersQueryParsed = {
      page: 1,
      pageSize: ordersQuery.pageSize,
    };
    setOrdersSearchError(undefined);
    setOrdersDraft(filtersFromQuery(nextQuery));
    setOrdersQuery(nextQuery);
    pushOrdersQueryUrl(nextQuery);
    setOrdersReloadTick((tick) => tick + 1);
  }, [ordersQuery.pageSize]);

  const handleOrdersPage = useCallback(
    (nextPage: number) => {
      const parsed = listOrdersQuerySchema.safeParse({
        ...ordersQuery,
        page: nextPage,
      });
      if (!parsed.success) return;
      setOrdersSearchError(undefined);
      setOrdersQuery(parsed.data);
      pushOrdersQueryUrl(parsed.data);
      setOrdersReloadTick((tick) => tick + 1);
    },
    [ordersQuery],
  );

  const identity = isOrdersView ? (
    <p
      className="sr-only lg:not-sr-only lg:truncate text-sm font-semibold"
      ref={view.state === "logoutError" || view.sessionNotice ? undefined : feedback}
      tabIndex={-1}
    >
      {view.state === "success" ? (
        <>
          Registraste <strong>{view.workshop.workshopName}</strong> en Roda.
        </>
      ) : (
        <>{view.workshop.workshopName}</>
      )}
    </p>
  ) : "workshop" in view ? (
    <strong className="sr-only lg:not-sr-only lg:truncate text-sm font-semibold">
      {view.workshop.workshopName}
    </strong>
  ) : undefined;
  const logout =
    "workshop" in view ? (
      <button
        type="button"
        className="ot-header-link ot-btn text-sm font-medium whitespace-nowrap disabled:opacity-60"
        disabled={view.state === "leaving" || (isNewOrder && orderBusy)}
        onClick={() => leave(view.workshop)}
      >
        {view.state === "leaving" ? "Cerrando sesión…" : "Cerrar sesión"}
      </button>
    ) : undefined;
  const logoutError = "workshop" in view && (view.state === "logoutError" || view.logoutFailed) && (
    <p role="alert" className="error" ref={feedback} tabIndex={-1}>
      No pudimos confirmar el cierre de sesión. Inténtalo de nuevo.
    </p>
  );

  if (isOrdersView && profilePending) {
    return (
      <CompleteProfilePage
        key={view.workshop.id}
        workshop={view.workshop}
        onComplete={confirmWorkshop}
      />
    );
  }

  if (orderId && view.state === "loading") {
    return (
      <AppLayout page="detail" onList={backToList}>
        <OrderDetailView
          result={{ kind: "loading", checkingSession: true }}
          onBack={backToList}
          suppressFocus
        />
      </AppLayout>
    );
  }

  if (orderId && workshopId) {
    const leaving = view.state === "leaving";
    return (
      <AppLayout
        page="detail"
        onList={leaving ? undefined : backToList}
        identity={identity}
        email={"workshop" in view ? view.workshop.email : undefined}
        logout={logout}
      >
        {logoutError}
        {leaving && <p role="status">Cerrando sesión…</p>}
        <div hidden={leaving} inert={leaving}>
          <PrivateOrderDetail
            key={`${workshopId}:${orderId}`}
            orderId={orderId}
            workshopId={workshopId}
            onBack={backToList}
            onSessionExpired={handleDetailSessionExpired}
            onWorkshopChanged={handleDetailWorkshopChanged}
            suppressFocus={leaving || view.state === "logoutError"}
          />
        </div>
      </AppLayout>
    );
  }

  function returnToList() {
    if (view.state !== "newOrder" && view.state !== "orderCreated") return;
    if (view.state === "newOrder") {
      if (orderLocked) return;
      const hasInput =
        draft.customerName ||
        draft.customerPhone ||
        draft.customerEmail ||
        draft.equipmentLabel ||
        draft.plateOrSerial ||
        draft.problemDescription ||
        intakePhotos.length > 0 ||
        draft.budgetItems.length > 1 ||
        draft.budgetItems.some(
          (line) => line.description || line.unitPriceCop || line.quantity !== "1",
        );
      if (hasInput && !window.confirm("¿Volver a órdenes y descartar los datos sin guardar?"))
        return;
      // Si hay clave fijada tras recarga, se conserva al volver al taller.
      if (!storedPendingKey) {
        resetOrderFlow();
      } else {
        attemptKeyRef.current = null;
        setDraft(createInitialDraft());
        setIntakePhotos([]);
        setOrderState({ kind: "editing" });
      }
    }
    setView({ state: "current", workshop: view.workshop });
  }
  const create =
    isOrdersView && !storedPendingKey && view.state !== "leaving"
      ? () => openNewOrder(view.workshop)
      : undefined;
  return (
    <AppLayout
      page={
        isOrdersView
          ? "list"
          : isNewOrder
            ? "intake"
            : view.state === "orderCreated"
              ? "saved"
              : "access"
      }
      onList={isNewOrder && orderLocked ? undefined : returnToList}
      identity={identity}
      email={"workshop" in view ? view.workshop.email : undefined}
      logout={logout}
    >
      {(isNewOrder || view.state === "orderCreated") && logoutError}
      {isNewOrder && (
        <header className="ot-operating-head mx-auto mb-5 flex max-w-5xl flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="ot-page-title" ref={newOrderHeadingRef} tabIndex={-1}>
              Nueva orden de reparación
            </h1>
            <button
              type="button"
              className="ot-back text-sm font-medium"
              disabled={orderLocked}
              onClick={returnToList}
            >
              ← Volver a órdenes
            </button>
            <p className="mt-1 max-w-2xl text-[14px] text-ot-muted">
              {getWorkshopVocabulary().intakeSubtitle}
            </p>
          </div>
          <span className="rounded border border-ot-rule bg-ot-paper px-3 py-1.5 text-[12.5px] font-medium text-ot-secondary ot-tabular">
            {intakePhotos.length} {intakePhotos.length === 1 ? "foto" : "fotos"} ·{" "}
            {draft.budgetItems.length} {draft.budgetItems.length === 1 ? "concepto" : "conceptos"}
          </span>
        </header>
      )}
      {isNewOrder ? (
        <div className="mx-auto max-w-5xl space-y-4">
          <NewOrderForm
            photos={intakePhotos}
            onPhotos={setIntakePhotos}
            draft={draft}
            state={orderState}
            totalCop={computeDraftTotalCop(draft.budgetItems)}
            onField={(name, value) => {
              clearStaleOrderError();
              setDraft((prev) => ({ ...prev, [name]: value }));
            }}
            onLine={(id, key, value) => {
              clearStaleOrderError();
              setDraft((prev) => ({
                ...prev,
                budgetItems: prev.budgetItems.map((line) =>
                  line.id === id ? { ...line, [key]: value } : line,
                ),
              }));
            }}
            onAdd={() => {
              clearStaleOrderError();
              setDraft((prev) => ({
                ...prev,
                budgetItems: [...prev.budgetItems, createEmptyLine()],
              }));
            }}
            onRemove={(id) => {
              clearStaleOrderError();
              setDraft((prev) => ({
                ...prev,
                budgetItems: prev.budgetItems.filter((line) => line.id !== id),
              }));
            }}
            onSave={() => {
              void saveOrder(view.workshop);
            }}
          />
          {canResendPending && (
            <button
              type="button"
              className="ot-btn ot-secondary-action"
              onClick={() => void resendPendingOrder(view.workshop)}
            >
              Reenviar mismo intento
            </button>
          )}
        </div>
      ) : view.state === "loading" || view.state === "sessionChanging" ? (
        <RodaAccess
          modes={null}
          form={
            <>
              <p role="status">Verificando sesión…</p>
              <div className="ot-access-loading" aria-hidden="true">
                <span className="ot-ghost-tabs" />
                <span className="ot-ghost-input" />
                <span className="ot-ghost-input" />
                <span />
                <span className="ot-ghost-tabs" />
                <div className="ot-ghost-support">
                  <i />
                  <div className="ot-ghost-links">
                    <i />
                    <i />
                  </div>
                </div>
              </div>
            </>
          }
        />
      ) : view.state === "unavailable" ? (
        <RodaAccess
          modes={null}
          form={
            <>
              <p role="alert" className="error" ref={feedback} tabIndex={-1}>
                No pudimos verificar tu sesión. Revisa tu conexión y reintenta antes de ingresar tus
                datos.
              </p>
              <button
                className="ot-btn ot-secondary-action ot-retry mt-3"
                type="button"
                onClick={() => {
                  retryAccess.current = true;
                  setView({ state: "loading" });
                }}
              >
                Reintentar
              </button>
            </>
          }
        />
      ) : view.state === "orderCreated" && view.order ? (
        <section className="ot-sheet mx-auto max-w-lg space-y-4" aria-labelledby="saved-title">
          <header className="flex items-center gap-3 border-b border-ot-rule-soft pb-3">
            <BrandMark size={38} />
            <h1 id="saved-title" className="ot-page-title">
              Orden registrada
            </h1>
          </header>
          <p
            className="text-sm text-ot-secondary"
            ref={view.logoutFailed ? undefined : feedback}
            tabIndex={-1}
          >
            {view.conflictResolved ? (
              <>
                El intento anterior ya estaba registrado como orden <strong>{view.order.id}</strong>{" "}
                para <strong>{view.order.customerName}</strong> (total estimado:{" "}
                <strong>
                  {view.order.budgetItems.length
                    ? formatBudgetAmount(view.order.budgetTotalCop)
                    : "Sin presupuesto todavía"}
                </strong>
                ). No se aplicaron tus cambios nuevos.
              </>
            ) : (
              <>
                Orden <strong className="ot-ident">{view.order.id}</strong> registrada para{" "}
                <strong>{view.order.customerName}</strong>.
                <span className="ot-saved-line">
                  Equipo <strong>{view.order.equipmentLabel}</strong>
                </span>
                <span className="ot-saved-line">
                  Total estimado{" "}
                  <strong>
                    {view.order.budgetItems.length
                      ? formatBudgetAmount(view.order.budgetTotalCop)
                      : "Sin presupuesto todavía"}
                  </strong>
                </span>
              </>
            )}
          </p>
          {!view.conflictResolved && (
            <p className="text-sm text-ot-secondary">
              Vuelve al taller para abrir la orden y compartir el seguimiento.
            </p>
          )}
          {view.photoWarning && (
            <p role="alert" className="error">
              La orden se guardó, pero no pudimos confirmar todas las fotos. Revisa el detalle antes
              de volver a subirlas.
            </p>
          )}
          <div className="ot-action-row">
            <button
              className="ot-btn min-h-11 rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
              type="button"
              onClick={returnToList}
            >
              Volver al taller
            </button>
            <button
              type="button"
              className="ot-btn ot-secondary-action"
              onClick={() => openNewOrder(view.workshop)}
            >
              Nueva orden
            </button>
          </div>
        </section>
      ) : "workshop" in view ? (
        <>
          {view.sessionNotice && (
            <p role="alert" className="error" ref={feedback} tabIndex={-1}>
              {view.sessionNotice}
            </p>
          )}
          {logoutError}
          {storedPendingKey && (
            <div className="pending-attempt-box">
              <p role="status">
                {storedCheckStatus === "checking"
                  ? "Comprobando el intento anterior…"
                  : storedCheckStatus === "notVisible"
                    ? "Aún no vemos la orden anterior, pero el envío podría llegar tarde. Puedes volver a comprobar o volver a ingresar los datos con el mismo intento."
                    : storedCheckStatus === "error"
                      ? "No pudimos comprobar el intento anterior. Inténtalo de nuevo antes de crear otra orden."
                      : "Hay un envío de orden sin confirmar en esta pestaña. Compruébalo antes de crear otra orden."}
              </p>
              <div className="pending-attempt-actions">
                <button
                  type="button"
                  disabled={view.state === "leaving" || storedCheckStatus === "checking"}
                  onClick={() => void checkStoredAttempt(view.workshop)}
                >
                  Comprobar orden
                </button>
                {storedCheckStatus === "notVisible" && (
                  <button
                    type="button"
                    disabled={view.state === "leaving"}
                    onClick={() => reenterOrderWithStoredKey(view.workshop)}
                  >
                    Volver a ingresar los datos
                  </button>
                )}
              </div>
            </div>
          )}
          <OrdersList
            key={view.workshop.id}
            disabled={view.state === "leaving"}
            onRefresh={() => setOrdersReloadTick((tick) => tick + 1)}
            onSessionCheck={() => void handleWorkshopSessionChange(view.workshop.id, false)}
            query={ordersQuery}
            draft={ordersDraft}
            searchError={ordersSearchError}
            result={ordersResult}
            onDraft={handleDraftChange}
            onSearch={handleSearchOrders}
            onClear={handleClearOrders}
            onPage={handleOrdersPage}
            onOpen={(id) => {
              if (view.state !== "leaving" && !orderOperationRef.current) openOrder(id);
            }}
            onCreate={create}
          />
        </>
      ) : (
        <RodaAccess
          modes={
            byEmail ? null : (
              <fieldset
                className="access-modes ot-access-modes grid grid-cols-2 gap-1 rounded-md border border-ot-control bg-ot-surface-alt"
                disabled={pending}
                aria-label="Modo de acceso"
              >
                <button
                  type="button"
                  className="ot-btn min-h-11 rounded px-3 py-2 text-[14px] font-bold"
                  aria-pressed={!registering}
                  onClick={() => selectMode("login")}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  className="ot-btn min-h-11 rounded px-3 py-2 text-[14px] font-bold"
                  aria-pressed={registering}
                  onClick={() => selectMode("register")}
                >
                  Crear cuenta
                </button>
              </fieldset>
            )
          }
          description={
            registering
              ? "Crea la cuenta de tu taller"
              : byEmail
                ? "Recibe un enlace para entrar sin contraseña"
                : undefined
          }
          googleUnavailable={providers !== null && !providers?.google}
          google={
            byEmail ? null : (
              <>
                {providers?.google && (
                  <button
                    type="button"
                    className="ot-btn flex min-h-11 w-full items-center justify-center gap-2.5 rounded-md border border-ot-control bg-ot-paper px-4 py-2 text-[14.5px] font-bold text-ot-ink hover:bg-ot-surface-alt disabled:opacity-60"
                    disabled={pending}
                    onClick={enterGoogle}
                  >
                    <GoogleGlyph /> Continuar con Google
                  </button>
                )}
                {!providers?.google && (
                  <small
                    className="ot-access-google-status text-[12px] text-ot-muted"
                    id="roda-google-status"
                    role="status"
                  >
                    {providers === null
                      ? "Comprobando el acceso con Google…"
                      : "Google no está disponible. Usa tu correo y contraseña."}
                  </small>
                )}
              </>
            )
          }
          form={
            <form
              className="ot-access-form"
              key={registering ? "register" : "login"}
              ref={form}
              method="post"
              onInput={() => {
                if (view.state === "emailRequested") setView({ state: "ready" });
              }}
              noValidate
              onSubmit={submit}
            >
              <fieldset
                className="ot-access-fieldset"
                hidden={view.state === "emailRequested"}
                disabled={pending}
                aria-label={registering ? "Datos del taller" : "Datos de acceso"}
              >
                {fields
                  .filter((field) =>
                    byEmail ? field.name === "email" : registering || field.name !== "workshopName",
                  )
                  .map(({ name, label, type, autoComplete }) => (
                    <div className="field" key={name}>
                      <label
                        className="ot-access-label block text-[14px] font-semibold text-ot-ink"
                        htmlFor={name}
                      >
                        {label}
                      </label>
                      <input
                        className="min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-3 py-2 text-base text-ot-ink sm:text-[15px]"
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
                        <p id="hint" className="ot-access-hint">
                          De 8 a 128 caracteres.
                        </p>
                      ) : null}
                    </div>
                  ))}
              </fieldset>
              {view.state === "error" && !fields.some(({ name }) => fieldErrors[name]) && (
                <p className="error" ref={feedback} tabIndex={-1} role="alert">
                  {view.message}
                </p>
              )}
              {view.state === "emailRequested" && (
                <p className="ot-confirm-note" role="status" ref={feedback} tabIndex={-1}>
                  Si el correo es válido, recibirás un enlace para entrar. Revisa también el correo
                  no deseado.
                </p>
              )}
              <button
                onClick={
                  view.state === "emailRequested"
                    ? (event) => {
                        event.preventDefault();
                        setView({ state: "accessChanged" });
                      }
                    : undefined
                }
                className="ot-btn ot-access-submit w-full rounded-md bg-ot-action px-4 py-2.5 text-[15px] font-extrabold text-ot-on-action hover:bg-ot-action-hover disabled:opacity-60"
                type="submit"
                disabled={pending}
              >
                {view.state === "pending"
                  ? busyText
                  : byEmail
                    ? view.state === "emailRequested"
                      ? "Solicitar otro enlace"
                      : "Enviar enlace a mi correo"
                    : registering
                      ? "Crear cuenta del taller"
                      : "Entrar al panel"}
              </button>
              <span role="status" className="sr-only">
                {view.state === "pending" ? busyText : ""}
              </span>
            </form>
          }
          demo={
            mode === "login" && providers?.demoLogin ? (
              <>
                <button
                  type="button"
                  disabled={pending}
                  className="ot-btn min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-4 py-2 text-[14.5px] font-bold text-ot-ink hover:bg-ot-surface-alt disabled:opacity-60"
                  onClick={() => void enterDemo()}
                >
                  {view.state === "demoPending"
                    ? "Abriendo el taller de prueba…"
                    : "Entrar con cuenta demo"}
                </button>
                <span role="status" className="sr-only">
                  {view.state === "demoPending" ? "Abriendo el taller de prueba…" : ""}
                </span>
              </>
            ) : null
          }
          passwordReset={
            mode === "login" && providers?.passwordReset && !pending ? (
              <a
                className="inline-flex min-h-11 items-center text-[13px] font-semibold text-ot-link underline underline-offset-2"
                href="/recuperar-contrasena"
              >
                ¿Olvidaste tu contraseña?
              </a>
            ) : null
          }
          emailLink={
            byEmail ? (
              <button
                className="inline-flex min-h-11 items-center text-[13px] font-semibold text-ot-link underline underline-offset-2"
                type="button"
                disabled={pending}
                onClick={() => selectMode("login")}
              >
                Volver a entrar con contraseña
              </button>
            ) : mode === "login" && providers?.emailLink ? (
              <button
                type="button"
                disabled={pending}
                className="inline-flex min-h-11 items-center text-[13px] font-semibold text-ot-link underline underline-offset-2"
                onClick={() => selectMode("email")}
              >
                Recibir enlace sin contraseña
              </button>
            ) : null
          }
        />
      )}
    </AppLayout>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Falta el contenedor de Roda.");
initializeTheme();
const reset = location.pathname === "/restablecer-contrasena";
const forgot = location.pathname === "/recuperar-contrasena";
const resetToken = consumePasswordResetToken();
if (!tracking && !reset && !forgot) stripLegacyStageNotes();

let page = <WorkshopAccess />;
if (tracking) page = <Tracking token={location.pathname.split("/")[2] ?? ""} />;
else if (reset || forgot) page = <ResetPasswordPage reset={reset} token={resetToken} />;
createRoot(root).render(<StrictMode>{page}</StrictMode>);
