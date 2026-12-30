import {
  type BudgetItemInput,
  type CreateOrderParsed,
  calculateBudgetTotalCop,
  createOrderSchema,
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
import {
  ApiError,
  createOrderWithAttempt,
  fetchCurrentWorkshop,
  getOrderAttempt,
  listOrders,
  loginWorkshop,
  logoutWorkshop,
  registerWorkshop,
} from "./lib/api";
import "./index.css";
import {
  NewOrderForm,
  type OrderDraft,
  type OrderLine,
  type OrderState,
} from "./order/NewOrderForm";
import { PrivateOrderDetail } from "./order-detail/PrivateOrderDetail";
import { stripLegacyStageNotes } from "./order-detail/stage-attempt";
import { useOrderDetailRoute } from "./order-detail/use-order-detail-route";
import { type OrdersFilters, OrdersList, type OrdersResult } from "./orders-list/OrdersList";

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
  | { state: "error"; message: string; errors: Record<string, string> }
  | {
      state: "success" | "current" | "leaving" | "logoutError" | "newOrder" | "orderCreated";
      workshop: WorkshopPublicDTO;
      order?: OrderDetail;
      conflictResolved?: boolean;
      sessionNotice?: string;
    };

function WorkshopAccess() {
  const [view, setView] = useState<View>({ state: "loading" });
  const [mode, setMode] = useState<"login" | "register">("login");
  const [draft, setDraft] = useState<OrderDraft>(createInitialDraft);
  const [orderState, setOrderState] = useState<OrderState>({ kind: "editing" });
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);
  const [storedPendingKey, setStoredPendingKey] = useState<string | null>(null);
  const [storedCheckStatus, setStoredCheckStatus] = useState<
    "idle" | "checking" | "notVisible" | "error"
  >("idle");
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
  const orderInFlightRef = useRef(false);
  const registering = mode === "register";
  const busyText = registering ? "Registrando taller…" : "Entrando…";
  const feedback = useRef<HTMLParagraphElement>(null);
  const newOrderHeadingRef = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const pending = view.state === "pending";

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
        if (workshop === null) setView({ state: "ready" });
        else if (typeof workshop?.workshopName === "string" && workshop.workshopName.trim()) {
          confirmWorkshop(workshop);
        } else setView({ state: "unavailable" });
      })
      .catch(() => {
        if (!signal.aborted) setView({ state: "unavailable" });
      });
    return () => controller.abort();
  }, [view.state, confirmWorkshop]);

  useEffect(() => {
    if (view.state === "newOrder") {
      newOrderHeadingRef.current?.focus();
      return;
    }
    if (view.state === "signedOut") form.current?.querySelector("input")?.focus();
    if (
      ["error", "success", "unavailable", "current", "logoutError", "orderCreated"].includes(
        view.state,
      )
    ) {
      const invalid = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      (invalid ?? feedback.current)?.focus();
    }
  }, [view]);

  function selectMode(next: typeof mode) {
    if (mode === next || pending) return;
    setMode(next);
    setView({ state: "ready" });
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
  const activeWorkshopId = orderId ? null : workshopId;

  const clearInMemoryOrderFlow = useCallback(() => {
    activeWorkshopIdRef.current = null;
    ordersRequestRef.current += 1;
    setOrdersResult({ kind: "loading" });
    setOrdersSearchError(undefined);
    attemptKeyRef.current = null;
    pendingAttemptRef.current = null;
    setPendingAttempt(null);
    setStoredPendingKey(null);
    setStoredCheckStatus("idle");
    setDraft(createInitialDraft());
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
    setOrderState({ kind: "editing" });
    setView({ state: "newOrder", workshop });
  }

  function clearStaleOrderError() {
    if (pendingAttemptRef.current) return;
    setOrderState((prev) => (prev.kind === "error" ? { kind: "editing" } : prev));
  }

  async function leave(workshop: WorkshopPublicDTO) {
    setView({ state: "leaving", workshop });
    try {
      await logoutWorkshop();
      // Conserva la clave pendiente por taller en sessionStorage para reanudar si el taller vuelve a entrar.
      clearInMemoryOrderFlow();
      setOrdersQuery(DEFAULT_ORDERS_QUERY);
      setOrdersDraft(filtersFromQuery(DEFAULT_ORDERS_QUERY));
      if (window.location.search) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
      }
      setMode("login");
      setView({ state: "signedOut" });
    } catch {
      setView({ state: "logoutError", workshop });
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
    if (!key || orderInFlightRef.current) return;
    orderInFlightRef.current = true;
    setStoredCheckStatus("checking");
    try {
      const recovered = await getOrderAttempt(workshop.id, key);
      if (recovered) {
        clearOrderAttempt(workshop.id);
        setDraft(createInitialDraft());
        setOrderState({ kind: "editing" });
        setView({ state: "orderCreated", workshop, order: recovered });
        return;
      }
      setStoredCheckStatus("notVisible");
    } catch (error) {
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
      orderInFlightRef.current = false;
    }
  }

  async function checkOrderAttempt(workshop: WorkshopPublicDTO) {
    if (orderInFlightRef.current) return;
    const current = pendingAttemptRef.current;
    const attemptKey = current?.key ?? attemptKeyRef.current;
    if (!attemptKey) {
      setOrderState({ kind: "editing" });
      return;
    }

    orderInFlightRef.current = true;
    setOrderState({ kind: "checking" });
    try {
      const recovered = await getOrderAttempt(workshop.id, attemptKey);
      if (recovered) {
        clearOrderAttempt(workshop.id);
        setDraft(createInitialDraft());
        setOrderState({ kind: "editing" });
        setView({ state: "orderCreated", workshop, order: recovered });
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
      orderInFlightRef.current = false;
    }
  }

  async function submitAttemptPayload(
    workshop: WorkshopPublicDTO,
    attemptKey: string,
    payload: CreateOrderParsed,
  ) {
    if (orderInFlightRef.current) return;
    orderInFlightRef.current = true;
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
      clearOrderAttempt(workshop.id);
      setDraft(createInitialDraft());
      setOrderState({ kind: "editing" });
      setView({ state: "orderCreated", workshop, order });
    } catch (error) {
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
          if (existing) {
            clearOrderAttempt(workshop.id);
            setDraft(createInitialDraft());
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
      orderInFlightRef.current = false;
    }
  }

  async function saveOrder(workshop: WorkshopPublicDTO) {
    if (orderInFlightRef.current || pendingAttemptRef.current) return;
    const rawPayload = {
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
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
    if (!current?.payload || !current.notVisibleYet || orderInFlightRef.current) return;
    await submitAttemptPayload(workshop, current.key, current.payload);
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

  const handleSearchOrders = useCallback(() => {
    const parsed = listOrdersQuerySchema.safeParse({
      q: ordersDraft.q,
      status: ordersDraft.status || undefined,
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
  }, [ordersDraft, ordersQuery.pageSize]);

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

  if (orderId && workshopId) {
    return (
      <main>
        <PrivateOrderDetail
          key={`${workshopId}:${orderId}`}
          orderId={orderId}
          workshopId={workshopId}
          onBack={backToList}
          onSessionExpired={handleDetailSessionExpired}
          onWorkshopChanged={handleDetailWorkshopChanged}
        />
      </main>
    );
  }

  return (
    <main>
      {!isOrdersView && (
        <header>
          <img src="/roda-icon.svg" width="44" height="44" alt="" />
          <div>
            <h1
              ref={isNewOrder ? newOrderHeadingRef : undefined}
              tabIndex={isNewOrder ? -1 : undefined}
            >
              {isNewOrder ? "Nueva orden" : "Roda"}
            </h1>
            {view.state === "orderCreated" ? (
              <p>Orden registrada</p>
            ) : isNewOrder ? (
              <p>{view.workshop.workshopName}</p>
            ) : view.state === "loading" || view.state === "unavailable" ? null : (
              <p>Acceso al taller</p>
            )}
          </div>
        </header>
      )}
      {isNewOrder ? (
        <>
          <NewOrderForm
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
            <button type="button" onClick={() => void resendPendingOrder(view.workshop)}>
              Reenviar mismo intento
            </button>
          )}
          <button
            type="button"
            disabled={orderLocked}
            onClick={() => {
              if (orderLocked) return;
              // Si hay clave fijada tras recarga, se conserva al volver al taller.
              if (!storedPendingKey) {
                resetOrderFlow();
              } else {
                attemptKeyRef.current = null;
                setDraft(createInitialDraft());
                setOrderState({ kind: "editing" });
              }
              setView({ state: "current", workshop: view.workshop });
            }}
          >
            Volver al taller
          </button>
        </>
      ) : view.state === "loading" || view.state === "sessionChanging" ? (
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
      ) : view.state === "orderCreated" && view.order ? (
        <>
          <p className="confirmation" ref={feedback} tabIndex={-1}>
            {view.conflictResolved ? (
              <>
                El intento anterior ya estaba registrado como orden <strong>{view.order.id}</strong>{" "}
                para <strong>{view.order.customerName}</strong> (total estimado:{" "}
                <strong>{formatBudgetAmount(view.order.budgetTotalCop)}</strong>). No se aplicaron
                tus cambios nuevos.
              </>
            ) : (
              <>
                Orden <strong>{view.order.id}</strong> registrada para{" "}
                <strong>{view.order.customerName}</strong>. Total estimado:{" "}
                <strong>{formatBudgetAmount(view.order.budgetTotalCop)}</strong>.
              </>
            )}
          </p>
          <button type="button" onClick={() => openNewOrder(view.workshop)}>
            Nueva orden
          </button>
          <button
            type="button"
            onClick={() => setView({ state: "current", workshop: view.workshop })}
          >
            Volver al taller
          </button>
        </>
      ) : "workshop" in view ? (
        <>
          <div className="workshop-bar">
            <div className="workshop-bar-id">
              <img src="/roda-icon.svg" width="32" height="32" alt="" />
              <p
                className="confirmation"
                ref={view.state === "logoutError" || view.sessionNotice ? undefined : feedback}
                tabIndex={-1}
              >
                {view.state === "success" ? (
                  <>
                    Registraste <strong>{view.workshop.workshopName}</strong> en Roda.
                  </>
                ) : (
                  <>
                    Tu taller · <strong>{view.workshop.workshopName}</strong>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              disabled={view.state === "leaving"}
              onClick={() => leave(view.workshop)}
            >
              {view.state === "leaving" ? "Cerrando sesión…" : "Cerrar sesión"}
            </button>
          </div>
          {view.sessionNotice && (
            <p role="alert" className="error" ref={feedback} tabIndex={-1}>
              {view.sessionNotice}
            </p>
          )}
          {view.state === "logoutError" && (
            <p role="alert" className="error" ref={feedback} tabIndex={-1}>
              No pudimos confirmar el cierre de sesión. Inténtalo de nuevo.
            </p>
          )}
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
                  disabled={storedCheckStatus === "checking"}
                  onClick={() => void checkStoredAttempt(view.workshop)}
                >
                  Comprobar orden
                </button>
                {storedCheckStatus === "notVisible" && (
                  <button type="button" onClick={() => reenterOrderWithStoredKey(view.workshop)}>
                    Volver a ingresar los datos
                  </button>
                )}
              </div>
            </div>
          )}
          <OrdersList
            query={ordersQuery}
            draft={ordersDraft}
            searchError={ordersSearchError}
            result={ordersResult}
            onDraft={handleDraftChange}
            onSearch={handleSearchOrders}
            onClear={handleClearOrders}
            onPage={handleOrdersPage}
            onOpen={(id) => {
              if (view.state !== "leaving" && !orderInFlightRef.current) openOrder(id);
            }}
            onCreate={
              storedPendingKey || view.state === "leaving"
                ? undefined
                : () => openNewOrder(view.workshop)
            }
          />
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
stripLegacyStageNotes();
createRoot(root).render(
  <StrictMode>
    <WorkshopAccess />
  </StrictMode>,
);
