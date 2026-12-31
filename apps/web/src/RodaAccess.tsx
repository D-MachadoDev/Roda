import type { ReactNode } from "react";
import { BrandMark } from "./components/BrandMark";
import { ThemeToggle } from "./components/ThemeToggle";

export function AccessHeading({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-4">
      <div className="ot-access-heading">
        <div className="flex min-w-0 items-center gap-3">
          <a
            href="/"
            aria-label="Roda, inicio del acceso"
            className="inline-flex min-h-11 shrink-0 items-center rounded-sm"
          >
            <BrandMark size={38} />
          </a>
          <h1 className="ot-access-title font-extrabold leading-tight tracking-tight text-ot-ink">
            {title}
          </h1>
        </div>
        <ThemeToggle />
      </div>
      {description && <p className="text-[13.5px] font-medium text-ot-muted">{description}</p>}
    </header>
  );
}

export interface RodaAccessProps {
  modes: ReactNode;
  google?: ReactNode;
  form: ReactNode;
  demo?: ReactNode;
  emailLink?: ReactNode;
  passwordReset?: ReactNode;
}

export function RodaAccess({
  modes,
  google,
  form,
  demo,
  emailLink,
  passwordReset,
}: RodaAccessProps) {
  return (
    <section className="ot-sheet w-full">
      <AccessHeading title="Roda" description="Accede a tu taller" />
      {modes}
      {google && (
        <>
          <div className="mb-4">{google}</div>
          <div className="relative mb-4 flex items-center gap-3 text-[12px] font-semibold text-ot-muted">
            <span className="h-px flex-1 bg-ot-rule" aria-hidden="true" />o con tu correo
            <span className="h-px flex-1 bg-ot-rule" aria-hidden="true" />
          </div>
        </>
      )}
      {form}
      {demo && (
        <div className="mt-4 border-t border-ot-rule-soft pt-3.5">
          {demo}
          <p className="mt-1.5 text-center text-[12.5px] text-ot-muted">
            Taller de prueba con datos de ejemplo
          </p>
        </div>
      )}
      {(emailLink || passwordReset) && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
          {emailLink}
          {passwordReset}
        </div>
      )}
    </section>
  );
}
