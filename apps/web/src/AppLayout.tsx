import type { ReactNode } from "react";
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
  onCreate?: () => void;
}

export function AppLayout({
  page,
  children,
  identity,
  email,
  logout,
  onList,
  onCreate,
}: LayoutProps) {
  if (page === "access") {
    return (
      <div className="flex min-h-svh w-full flex-col overflow-x-clip bg-ot-ground px-4 py-5 text-ot-ink sm:px-6 lg:py-8">
        <a href="#acceso-principal" className="skip-link">
          Saltar al contenido principal
        </a>
        <div className="mx-auto w-full max-w-[27rem]">
          <PwaNotice />
        </div>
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
        <footer className="pt-4 text-center">
          <Credit />
        </footer>
      </div>
    );
  }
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
              <button
                type="button"
                disabled={!onCreate || page === "intake"}
                onClick={onCreate}
                aria-current={page === "intake" ? "page" : undefined}
                className="ot-header-link text-sm font-medium"
              >
                Nueva orden
              </button>
            </nav>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:gap-x-3">
            {identity && (
              <div className="min-w-0 max-w-60 text-right [overflow-wrap:anywhere] lg:border-r lg:border-[var(--ot-header-rule)] lg:pr-3">
                {identity}
                <p className="hidden truncate text-[12px] text-[var(--ot-header-muted)] lg:block">
                  {email}
                </p>
              </div>
            )}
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
        <PwaNotice />
        {children}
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
