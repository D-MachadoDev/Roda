import {
  type ListOrdersQueryParsed,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderStatus,
  type OrderSummary,
  type PaginatedOrdersResponse,
} from "@roda/shared";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { getWorkshopVocabulary } from "../lib/vocabulary";
import { OrderCard } from "./OrderCard";
import { OrdersTable } from "./OrdersTable";

const vocab = getWorkshopVocabulary();
type ListView = "cards" | "table";
const viewKey = "roda-order-view";

function storedListView(): ListView {
  try {
    return localStorage.getItem(viewKey) === "table" ? "table" : "cards";
  } catch {
    return "cards";
  }
}

export type OrdersFilters = { q: string; status: OrderStatus | "" };
export type OrdersResult =
  | { kind: "loading" }
  | { kind: "error"; onRetry: () => void }
  | { kind: "success"; data: PaginatedOrdersResponse };

export interface OrdersListProps {
  query: ListOrdersQueryParsed;
  disabled?: boolean;
  draft: OrdersFilters;
  searchError?: string;
  result: OrdersResult;
  onDraft: (filters: OrdersFilters) => void;
  onSearch: (filters?: OrdersFilters) => void;
  onRefresh: () => void;
  onSessionCheck: () => void;
  onClear: () => void;
  onPage: (page: number) => void;
  onOpen: (id: OrderSummary["id"]) => void;
  onCreate?: () => void;
}

function Filters({
  draft,
  onDraft,
  onSearch,
  onClear,
  query,
  searchError,
  view,
  onView,
  searchRef,
  zeroMatches,
}: OrdersListProps & {
  view: ListView;
  onView: (view: ListView) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  zeroMatches: boolean;
}) {
  const id = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  useLayoutEffect(() => {
    if (searchError) searchRef.current?.focus();
  }, [searchError, searchRef]);
  const hasActiveFilters = Boolean(query.q || query.status);
  const activeStageLabel = query.status ? ORDER_STATUS_LABELS[query.status] : "";
  function changeStatus(status: OrdersFilters["status"]) {
    onSearch({ ...draft, status });
  }
  return (
    <section
      aria-label="Filtros y búsqueda de órdenes"
      className="space-y-2.5 border-b border-ot-rule pb-3 sm:space-y-3 sm:pb-3.5"
    >
      <search>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSearch();
          }}
          className="ot-order-search flex-1 flex-wrap items-end gap-2"
        >
          <div className="ot-order-search-field min-w-0 basis-48 grow">
            <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-ot-secondary">
              Buscar orden
            </label>
            <input
              ref={searchRef}
              id={id}
              name="q"
              type="search"
              value={draft.q}
              aria-invalid={Boolean(searchError)}
              aria-describedby={searchError ? `${id}-error` : undefined}
              onChange={(event) => onDraft({ ...draft, q: event.currentTarget.value })}
              placeholder={vocab.searchPlaceholder}
              className="min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-3 py-2 text-[14px] text-ot-ink placeholder:text-ot-muted"
            />
          </div>
          <button
            type="submit"
            className="ot-btn min-h-11 rounded-md bg-[var(--ot-header)] px-3.5 py-2 text-[14px] font-bold text-[var(--ot-on-header)] hover:opacity-95"
          >
            Buscar
          </button>
          {hasActiveFilters && !zeroMatches && (
            <button
              type="button"
              onClick={() => {
                onClear();
                searchRef.current?.focus();
              }}
              className="ot-btn min-h-11 rounded-md border border-ot-rule bg-ot-paper px-3.5 py-2 text-[14px] font-semibold text-ot-secondary hover:bg-ot-surface-alt"
            >
              Limpiar filtros
            </button>
          )}
        </form>
      </search>
      {searchError && (
        <p className="error" role="alert" id={`${id}-error`}>
          {searchError}
        </p>
      )}
      <div className="ot-mobile-filters-bar">
        <button
          type="button"
          className="ot-btn ot-secondary-action ot-mobile-filters-toggle"
          aria-expanded={filtersOpen}
          aria-controls={`${id}-panel`}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <span>
            {activeStageLabel && !filtersOpen
              ? `Filtros y vista · ${activeStageLabel}`
              : "Filtros y vista"}
          </span>
          <span aria-hidden="true">{filtersOpen ? "▴" : "▾"}</span>
        </button>
      </div>
      <div
        id={`${id}-panel`}
        data-open={filtersOpen ? "true" : "false"}
        className="ot-mobile-filters-panel flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between"
      >
        <div className="ot-all-stages ot-stage-filter flex items-center gap-2 sm:shrink-0">
          <label
            htmlFor={`${id}-stage`}
            className="text-[13px] font-semibold text-ot-secondary whitespace-nowrap"
          >
            Etapa
          </label>
          <select
            id={`${id}-stage`}
            value={query.status ?? ""}
            onChange={(event) => {
              const status = event.currentTarget.value;
              changeStatus(ORDER_STATUSES.find((option) => option === status) ?? "");
            }}
            className="min-h-11 flex-1 rounded-md border border-ot-control bg-ot-paper px-2.5 py-1.5 text-[13.5px] font-semibold text-ot-ink sm:w-52 sm:flex-none"
          >
            <option value="">Todas</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ORDER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <fieldset aria-label="Vista de órdenes" className="access-modes ot-view-selector">
          <button type="button" aria-pressed={view === "cards"} onClick={() => onView("cards")}>
            Tarjetas
          </button>
          <button type="button" aria-pressed={view === "table"} onClick={() => onView("table")}>
            Tabla
          </button>
        </fieldset>
      </div>
    </section>
  );
}

function Results({
  result,
  query,
  onOpen,
  onPage,
  onCreate,
  onClear,
  onRefresh,
  onSessionCheck,
  view,
  searchRef,
}: OrdersListProps & { view: ListView; searchRef: React.RefObject<HTMLInputElement | null> }) {
  if (result.kind === "loading")
    return (
      <>
        <p role="status" className="text-[14px] text-ot-muted ot-tabular">
          Cargando órdenes…
        </p>
        {view === "table" ? (
          <OrdersTable onOpen={onOpen} onRefresh={onRefresh} onSessionCheck={onSessionCheck} />
        ) : (
          <div aria-hidden="true" className="grid gap-3.5 md:grid-cols-2">
            {["first", "second", "third"].slice(0, query.pageSize).map((slot) => (
              <div className="ot-sheet ot-order-card ot-ghost-card flex flex-col gap-3" key={slot}>
                <div className="ot-ghost-identity">
                  <span />
                  <span />
                </div>
                <div className="ot-ghost-identity">
                  <span />
                  <span />
                </div>
                <div className="ot-ghost-track">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <div className="ot-ghost-contact">
                  <div className="ot-ghost-pair">
                    <span />
                    <span />
                  </div>
                  <i />
                </div>
                <div className="ot-ghost-cta" />
                <div className="ot-ghost-guidance">
                  <i />
                </div>
                <div className="ot-ghost-nav">
                  <span />
                  <span />
                </div>
                <div className="ot-ghost-stage">
                  <small>Cambiar etapa</small>
                  <i />
                </div>
              </div>
            ))}
          </div>
        )}
      </>
    );
  if (result.kind === "error")
    return (
      <div className="orders-message ot-sheet ot-empty-state">
        <p role="alert" className="error font-semibold">
          No pudimos cargar las órdenes. Revisa tu conexión y reintenta con la misma búsqueda.
        </p>
        <button
          type="button"
          className="ot-btn ot-secondary-action ot-retry"
          onClick={result.onRetry}
        >
          Reintentar
        </button>
      </div>
    );
  const { items, page, total, totalPages } = result.data;
  if (total === 0) {
    return query.q || query.status ? (
      <div className="orders-message ot-sheet ot-empty-state">
        <h2 className="ot-section-title">No hay órdenes con estos filtros</h2>
        <p className="text-[14px] text-ot-secondary">
          {query.status ? `Etapa seleccionada: ${ORDER_STATUS_LABELS[query.status]}. ` : ""}Cambia
          la búsqueda o limpia los filtros para ver todas las órdenes.
        </p>
        <button
          type="button"
          className="ot-btn ot-secondary-action"
          onClick={() => {
            onClear();
            searchRef.current?.focus();
          }}
        >
          Limpiar filtros
        </button>
      </div>
    ) : (
      <div className="orders-message ot-sheet ot-empty-state">
        <h2 className="ot-section-title">Todavía no hay órdenes en el taller.</h2>
        <p className="text-[14px] text-ot-secondary">
          Registra el primer equipo o vehículo para preparar su presupuesto y compartir el avance.
        </p>
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            className="ot-btn ot-mobile-full flex min-h-11 items-center justify-center rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
          >
            Crear orden
          </button>
        )}
      </div>
    );
  }
  if (!items.length)
    return (
      <div className="orders-message ot-sheet ot-empty-state">
        <p role="status" className="text-[14px] text-ot-secondary">
          Esta página ya no tiene órdenes.
        </p>
        <button type="button" className="ot-btn ot-secondary-action" onClick={() => onPage(1)}>
          Volver a la primera página
        </button>
      </div>
    );
  return (
    <>
      <p role="status" className="text-[14px] text-ot-muted ot-tabular">
        {total === 1 ? "1 orden encontrada" : `${total} órdenes encontradas`}
      </p>
      {view === "table" ? (
        <OrdersTable
          orders={items}
          onOpen={onOpen}
          onRefresh={onRefresh}
          onSessionCheck={onSessionCheck}
        />
      ) : (
        <ul className="grid gap-3.5 md:grid-cols-2" aria-label="Órdenes por última actualización">
          {items.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              onOpen={onOpen}
              onRefresh={onRefresh}
              onSessionCheck={onSessionCheck}
            />
          ))}
        </ul>
      )}
      {totalPages > 1 && (
        <nav aria-label="Páginas de órdenes" className="ot-pagination">
          <button
            type="button"
            className="ot-btn ot-secondary-action"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            Anterior
          </button>
          <span className="ot-tabular text-[14px] font-semibold text-ot-secondary">
            Página {page} de {totalPages}
          </span>
          <button
            type="button"
            className="ot-btn ot-secondary-action"
            disabled={page >= totalPages}
            onClick={() => onPage(page + 1)}
          >
            Siguiente
          </button>
        </nav>
      )}
    </>
  );
}

export function OrdersList(props: OrdersListProps) {
  const [view, setView] = useState<ListView>(storedListView);
  const searchRef = useRef<HTMLInputElement>(null);
  function changeView(next: ListView) {
    setView(next);
    try {
      localStorage.setItem(viewKey, next);
    } catch {
      // Esta pestaña puede usar la vista aunque el navegador bloquee el almacenamiento.
    }
  }
  const region = useRef<HTMLElement>(null);
  const pendingFocus = useRef(false);
  const pendingSearchFocus = useRef(false);
  const { query } = props;
  const [received, setReceived] = useState({ query, result: props.result });
  if (received.result !== props.result) setReceived({ query, result: props.result });
  // The query changes in the click handler before the request effect marks it as loading.
  // Keep stale zero results from temporarily unmounting the filters.
  const result: OrdersResult =
    received.result === props.result && received.query !== query
      ? { kind: "loading" }
      : props.result;
  useLayoutEffect(() => {
    if (pendingSearchFocus.current && result.kind !== "loading" && !props.disabled) {
      pendingSearchFocus.current = false;
      searchRef.current?.focus();
      return;
    }
    if (pendingFocus.current && result.kind !== "loading") {
      pendingFocus.current = false;
      if (
        document.activeElement === document.body ||
        region.current?.contains(document.activeElement)
      )
        region.current?.focus();
    }
  }, [result, props.disabled]);
  function clearAndFocusSearch() {
    pendingSearchFocus.current = true;
    props.onClear();
    searchRef.current?.focus();
  }
  const empty = result.kind === "success" && result.data.total === 0 && !query.q && !query.status;
  const zeroMatches =
    result.kind === "success" && result.data.total === 0 && Boolean(query.q || query.status);
  return (
    <div inert={props.disabled} className="space-y-4 sm:space-y-5">
      <div className="ot-list-heading flex flex-wrap items-center justify-between gap-2.5 border-b border-ot-rule pb-2.5 sm:items-end sm:gap-3 sm:pb-3">
        <div>
          <h1 className="ot-page-title">Órdenes del taller</h1>
          {!empty && (
            <p className="mt-1 hidden text-[14px] text-ot-muted sm:block">{vocab.searchHint}</p>
          )}
        </div>
        {!empty && props.onCreate && (
          <button
            type="button"
            onClick={props.onCreate}
            className="ot-btn ot-list-create flex min-h-11 shrink-0 items-center justify-center rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
          >
            {vocab.newOrderCta}
          </button>
        )}
      </div>
      {!empty && (
        <Filters
          {...props}
          onClear={clearAndFocusSearch}
          view={view}
          onView={changeView}
          searchRef={searchRef}
          zeroMatches={zeroMatches}
        />
      )}
      <section
        className="orders-results space-y-4 sm:space-y-5"
        aria-label="Resultados"
        ref={region}
        tabIndex={-1}
      >
        <Results
          view={view}
          searchRef={searchRef}
          {...props}
          onClear={clearAndFocusSearch}
          onPage={(next) => {
            pendingFocus.current = true;
            props.onPage(next);
          }}
          result={
            result.kind === "error"
              ? {
                  kind: "error",
                  onRetry: () => {
                    pendingFocus.current = true;
                    result.onRetry();
                  },
                }
              : result
          }
        />
      </section>
    </div>
  );
}
