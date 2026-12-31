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

const quickFilters = [
  { label: "Todas", status: "" },
  { label: "Esperando", status: "awaiting_approval" },
  { label: "Reparando", status: "in_repair" },
  { label: "Listas", status: "ready" },
] satisfies { label: string; status: OrdersFilters["status"] }[];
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
}: OrdersListProps & {
  view: ListView;
  onView: (view: ListView) => void;
}) {
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (searchError) search.current?.focus();
  }, [searchError]);
  const hasActiveFilters = query.q || query.status;
  function changeStatus(status: OrdersFilters["status"]) {
    onSearch({ ...draft, status });
  }
  return (
    <section
      aria-label="Filtros y búsqueda de órdenes"
      className="space-y-3 border-b border-ot-rule pb-3.5"
    >
      <search>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSearch();
          }}
          className="flex flex-1 flex-wrap items-end gap-2"
        >
          <div className="min-w-0 basis-48 grow">
            <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-ot-secondary">
              Buscar orden
            </label>
            <input
              ref={search}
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
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                onClear();
                search.current?.focus();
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
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <fieldset aria-label="Filtros rápidos de estado" className="ot-filter-row">
            {quickFilters.map(({ label, status }) => (
              <button
                key={label}
                type="button"
                aria-pressed={(query.status ?? "") === status}
                onClick={() => changeStatus(status)}
                className="ot-btn ot-filter-chip"
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="flex items-center gap-2 sm:shrink-0">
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
            <option value="">Todas las etapas</option>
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
  onRefresh,
  onSessionCheck,
  view,
}: OrdersListProps & { view: ListView }) {
  if (result.kind === "loading")
    return (
      <>
        <p role="status">Cargando órdenes…</p>
        {view === "table" ? (
          <OrdersTable onOpen={onOpen} onRefresh={onRefresh} onSessionCheck={onSessionCheck} />
        ) : (
          <div aria-hidden="true" className="grid gap-3.5 md:grid-cols-2">
            {["first", "second", "third"].slice(0, query.pageSize).map((slot) => (
              <div className="ot-sheet orders-placeholder" key={slot}>
                <span />
                <span />
                <span />
                <span />
              </div>
            ))}
          </div>
        )}
      </>
    );
  if (result.kind === "error")
    return (
      <div className="orders-message">
        <p role="alert" className="error">
          No pudimos cargar las órdenes.
        </p>
        <button type="button" onClick={result.onRetry}>
          Reintentar
        </button>
      </div>
    );
  const { items, page, total, totalPages } = result.data;
  if (total === 0) {
    return query.q || query.status ? (
      <p role="status">
        No hay órdenes con estos filtros. Prueba otro término o limpia los filtros.
      </p>
    ) : (
      <div className="orders-message">
        <p role="status">Todavía no hay órdenes en el taller.</p>
        {onCreate && (
          <button type="button" onClick={onCreate}>
            Crear orden
          </button>
        )}
      </div>
    );
  }
  if (!items.length)
    return (
      <div className="orders-message">
        <p role="status">Esta página ya no tiene órdenes.</p>
        <button type="button" onClick={() => onPage(1)}>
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
        <nav aria-label="Páginas de órdenes">
          <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Anterior
          </button>
          <span>
            Página {page} de {totalPages}
          </span>
          <button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
            Siguiente
          </button>
        </nav>
      )}
    </>
  );
}

export function OrdersList(props: OrdersListProps) {
  const [view, setView] = useState(storedListView);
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
  const { result, query } = props;
  useLayoutEffect(() => {
    if (pendingFocus.current && result.kind !== "loading") {
      pendingFocus.current = false;
      if (
        document.activeElement === document.body ||
        region.current?.contains(document.activeElement)
      )
        region.current?.focus();
    }
  }, [result]);
  const empty = result.kind === "success" && result.data.total === 0 && !query.q && !query.status;
  return (
    <div inert={props.disabled} className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ot-rule pb-3">
        <div>
          <h1 className="ot-page-title">Órdenes del taller</h1>
          <p className="mt-1 text-[14px] text-ot-muted">{vocab.searchHint}</p>
        </div>
        {!empty && props.onCreate && (
          <button
            type="button"
            onClick={props.onCreate}
            className="ot-btn ot-list-create flex min-h-11 items-center justify-center rounded-md bg-ot-action px-4 py-2 text-[14px] font-extrabold text-ot-on-action hover:bg-ot-action-hover"
          >
            {vocab.newOrderCta}
          </button>
        )}
      </div>
      <Filters {...props} view={view} onView={changeView} />
      <section
        className="orders-results space-y-4 sm:space-y-5"
        aria-label="Resultados"
        ref={region}
        tabIndex={-1}
      >
        <Results
          view={view}
          {...props}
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
