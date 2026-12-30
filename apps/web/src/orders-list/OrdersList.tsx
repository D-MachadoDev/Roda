import {
  type ListOrdersQueryParsed,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderStatus,
  type OrderSummary,
  type PaginatedOrdersResponse,
} from "@roda/shared";
import { useId, useLayoutEffect, useRef } from "react";
import "./orders-list.css";

export type OrdersFilters = { q: string; status: OrderStatus | "" };
export type OrdersResult =
  | { kind: "loading" }
  | { kind: "error"; onRetry: () => void }
  | { kind: "success"; data: PaginatedOrdersResponse };

export interface OrdersListProps {
  query: ListOrdersQueryParsed;
  draft: OrdersFilters;
  searchError?: string;
  result: OrdersResult;
  onDraft: (filters: OrdersFilters) => void;
  onSearch: () => void;
  onClear: () => void;
  onPage: (page: number) => void;
  onOpen: (id: OrderSummary["id"]) => void;
  onCreate?: () => void;
}

function Filters({ draft, onDraft, onSearch, onClear, query, searchError }: OrdersListProps) {
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (searchError) search.current?.focus();
  }, [searchError]);
  const statuses: OrdersFilters["status"][] = ["", ...ORDER_STATUSES];
  const label = (status: OrdersFilters["status"]) =>
    status ? ORDER_STATUS_LABELS[status] : "Todos los estados";
  return (
    <search aria-label="Órdenes del taller">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearch();
        }}
        className="orders-filters"
      >
        <div className="field">
          <label htmlFor={id}>Buscar orden</label>
          <input
            ref={search}
            id={id}
            type="search"
            value={draft.q}
            aria-invalid={Boolean(searchError)}
            aria-describedby={searchError ? `${id}-error` : `${id}-hint`}
            onChange={(e) => onDraft({ ...draft, q: e.currentTarget.value })}
          />
        </div>
        <label className="field orders-select">
          Estado
          <select
            value={draft.status}
            onChange={(e) => {
              const selected = statuses.find((s) => s === e.currentTarget.value);
              if (selected !== undefined) onDraft({ ...draft, status: selected });
            }}
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <details className="orders-compact">
          <summary>Estado · {label(draft.status)}</summary>
          <fieldset>
            <legend className="sr-only">Estado</legend>
            {statuses.map((s) => (
              <label key={s}>
                <input
                  type="radio"
                  name={`${id}-status`}
                  checked={s === draft.status}
                  onChange={() => onDraft({ ...draft, status: s })}
                />
                {label(s)}
              </label>
            ))}
          </fieldset>
        </details>
        <button type="submit">Buscar</button>
        {searchError ? (
          <p className="error" id={`${id}-error`} role="alert">
            {searchError}
          </p>
        ) : (
          <p id={`${id}-hint`}>
            Busca por número de orden, cliente, celular, equipo, placa, serial o problema.
          </p>
        )}
      </form>
      {(query.q || query.status) && (
        <div className="orders-applied">
          <p>
            {query.q && (
              <>
                Búsqueda aplicada: <strong>{query.q}</strong> ·{" "}
              </>
            )}
            {label(query.status ?? "")}
          </p>
          <button
            type="button"
            onClick={() => {
              onClear();
              search.current?.focus();
            }}
          >
            Limpiar filtros
          </button>
        </div>
      )}
    </search>
  );
}

function Results({ result, query, onOpen, onPage, onCreate }: OrdersListProps) {
  if (result.kind === "loading")
    return (
      <>
        <p role="status">Cargando órdenes…</p>
        <div aria-hidden="true">
          {["first", "second", "third"].slice(0, query.pageSize).map((slot) => (
            <div className="orders-row orders-placeholder" key={slot}>
              <span />
              <span />
              <span />
              <span />
            </div>
          ))}
        </div>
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
      <p role="status">
        {total === 1 ? "1 orden" : `${total} órdenes`} · Página {page} de {totalPages}
      </p>
      <ul aria-label="Órdenes por última actualización">
        {items.map((order) => (
          <li className="orders-row" key={order.id}>
            <div>
              <h2>{order.equipmentLabel}</h2>
              <p>
                {order.plateOrSerial && <>{order.plateOrSerial} · </>}
                {order.id}
              </p>
            </div>
            <div>
              <p>Cliente</p>
              {order.customerName}
            </div>
            <div>
              <p>Estado</p>
              <strong>{ORDER_STATUS_LABELS[order.status]}</strong>
            </div>
            <button type="button" data-order-id={order.id} onClick={() => onOpen(order.id)}>
              Abrir orden
              <span className="sr-only">
                {" "}
                {order.id} · {order.equipmentLabel}
              </span>
            </button>
          </li>
        ))}
      </ul>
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
    <div className="roda-orders">
      <header>
        <h1>Órdenes del taller</h1>
        {!empty && props.onCreate && (
          <button type="button" onClick={props.onCreate}>
            Nueva orden
          </button>
        )}
      </header>
      <Filters {...props} />
      <section className="orders-results" aria-label="Resultados" ref={region} tabIndex={-1}>
        <Results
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
