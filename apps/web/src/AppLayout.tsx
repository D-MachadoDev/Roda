import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { BrandMark } from "./components/BrandMark";
import { Credit } from "./components/Credit";
import { ThemeToggle } from "./components/ThemeToggle";
import { PwaNotice } from "./PwaNotice";

interface LayoutProps {
  children: ReactNode;
  page: "access" | "list" | "intake" | "detail" | "saved" | "tracking";
  identity?: ReactNode;
  email?: string;
  logout?: ReactNode;
  onList?: () => void;
}

const COMPACT_ACCESS_HEIGHT = "(max-height: 45.999rem)";

function useCompactAccessViewport(active: boolean) {
  const [compact, setCompact] = useState(() =>
    active && typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(COMPACT_ACCESS_HEIGHT).matches
      : false,
  );
  useEffect(() => {
    if (!active || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      setCompact(false);
      return;
    }
    const media = window.matchMedia(COMPACT_ACCESS_HEIGHT);
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [active]);
  return compact;
}

export function AppLayout({ page, children, identity, email, logout, onList }: LayoutProps) {
  const deferAccessPwaNotice = useCompactAccessViewport(page === "access");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [prevPage, setPrevPage] = useState(page);
  const optionsId = useId();
  const optionsToggleRef = useRef<HTMLButtonElement>(null);
  if (prevPage !== page) {
    setPrevPage(page);
    setOptionsOpen(false);
  }
  useEffect(() => {
    if (!optionsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOptionsOpen(false);
        optionsToggleRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [optionsOpen]);
  if (page === "access") {
    return (
      <div className="ot-access-shell flex min-h-svh w-full flex-col overflow-x-clip bg-ot-ground text-ot-ink">
        <a href="#acceso-principal" className="skip-link">
          Saltar al contenido principal
        </a>
        <main
          id="acceso-principal"
          tabIndex={-1}
          className="ot-access mx-auto my-auto outline-none"
        >
          <div className="ot-access-brand">
            <p className="ot-access-brand-name">
              <BrandMark size={48} />
              Roda
            </p>
            <p className="ot-access-brand-title">Órdenes de reparación para talleres</p>
            <p>Registra el ingreso, prepara el presupuesto y comparte el avance con tu cliente.</p>
          </div>
          {children}
        </main>
        {!deferAccessPwaNotice && (
          <div className="ot-access-notice mx-auto w-full max-w-[27rem]">
            <PwaNotice />
          </div>
        )}
        <footer className="ot-access-footer text-center">
          <Credit />
        </footer>
      </div>
    );
  }
  const topNotice = page === "list";
  const notice = (
    <div key="notice" className={topNotice ? "ot-list-notice" : "ot-pwa-slot"}>
      <PwaNotice compact={topNotice || page === "detail"} />
    </div>
  );
  const logoClass =
    "inline-flex min-h-11 w-fit items-center gap-2.5 rounded-sm text-[17px] font-extrabold tracking-tight";
  return (
    <div className="flex min-h-svh flex-col bg-ot-ground text-ot-ink">
      <a href="#contenido-principal" className="skip-link">
        Saltar al contenido principal
      </a>
      <header className="ot-header">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2 sm:gap-x-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-4">
            {onList ? (
              <a
                href={`/${window.location.search}`}
                aria-label="Roda, inicio del taller"
                aria-current={page === "list" ? "page" : undefined}
                onClick={(event) => {
                  if (page !== "intake" && page !== "saved") return;
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onList();
                }}
                className={logoClass}
              >
                <BrandMark size={34} />
                <span>Roda</span>
              </a>
            ) : (
              <span className={logoClass}>
                <BrandMark size={34} />
                <span>Roda</span>
              </span>
            )}
            <nav
              aria-label="Principal"
              className="flex min-w-0 flex-wrap items-center gap-x-1 sm:gap-x-1.5"
            >
              <button
                type="button"
                disabled={!onList || page === "list"}
                onClick={onList}
                aria-current={page === "list" ? "page" : undefined}
                className="ot-header-link text-sm font-medium"
              >
                Órdenes
              </button>
            </nav>
          </div>
          {identity && (
            <div className="min-w-0 max-w-60 text-left [overflow-wrap:anywhere] sm:ml-auto sm:text-right lg:border-r lg:border-[var(--ot-header-rule)] lg:pr-3">
              {identity}
              <p className="hidden truncate text-[12px] text-[var(--ot-header-muted)] lg:block">
                {email}
              </p>
            </div>
          )}
          <button
            ref={optionsToggleRef}
            type="button"
            className="ot-header-options-toggle"
            aria-expanded={optionsOpen}
            aria-controls={optionsId}
            onClick={() => setOptionsOpen((open) => !open)}
          >
            <span>Opciones</span>
            <span aria-hidden="true">{optionsOpen ? "▴" : "▾"}</span>
          </button>
          <div
            id={optionsId}
            data-open={optionsOpen ? "true" : "false"}
            className="ot-header-options-panel min-w-0"
          >
            <ThemeToggle variant="header" />
            {logout}
          </div>
        </div>
      </header>
      <main
        id="contenido-principal"
        tabIndex={-1}
        className="ot-main mx-auto w-full max-w-7xl flex-1 py-5 outline-none sm:py-7"
      >
        {topNotice && notice}
        {children}
        {!topNotice && notice}
      </main>
      <footer className="mt-auto border-t border-ot-rule-soft bg-ot-paper/60 px-4 py-3 text-[13px] text-ot-muted sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <p className="font-medium text-ot-secondary">
            Roda · Registro de órdenes y seguimiento para talleres
          </p>
          <p>Enlace público sin cuenta ni datos de contacto expuestos.</p>
          <Credit />
        </div>
      </footer>
    </div>
  );
}
