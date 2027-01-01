import type { ReactNode } from "react";
import { BrandMark } from "./components/BrandMark";
import { ThemeToggle } from "./components/ThemeToggle";

export function AccessHeading({ title, description }: { title: string; description?: string }) {
  return (
    <header className="ot-access-header">
      <div className="ot-access-heading">
        <div className="ot-access-heading-brand">
          <a
            href="/"
            aria-label="Roda, inicio del acceso"
            className="ot-access-logo-link inline-flex shrink-0 items-center justify-center rounded-sm"
          >
            <BrandMark size={36} />
          </a>
          <h1 className="ot-access-title font-extrabold leading-tight tracking-tight text-ot-ink">
            {title}
          </h1>
        </div>
        <ThemeToggle />
      </div>
      {description && (
        <p className="ot-access-description text-[13.5px] font-medium text-ot-muted">
          {description}
        </p>
      )}
    </header>
  );
}

export interface RodaAccessProps {
  modes: ReactNode;
  google?: ReactNode;
  googleUnavailable?: boolean;
  description?: string;
  form: ReactNode;
  demo?: ReactNode;
  emailLink?: ReactNode;
  passwordReset?: ReactNode;
}

export function RodaAccess({
  modes,
  google,
  googleUnavailable,
  description,
  form,
  demo,
  emailLink,
  passwordReset,
}: RodaAccessProps) {
  return (
    <section className="ot-sheet ot-access-sheet w-full">
      <AccessHeading title="Roda" description={description ?? "Accede a tu taller"} />
      {modes}
      {google && !googleUnavailable && (
        <>
          <div className="ot-access-google">{google}</div>
          <div className="ot-access-divider relative flex items-center gap-3 text-[12px] font-semibold text-ot-muted">
            <span className="h-px flex-1 bg-ot-rule" aria-hidden="true" />o con tu correo
            <span className="h-px flex-1 bg-ot-rule" aria-hidden="true" />
          </div>
        </>
      )}
      {form}
      {demo && (
        <div className="ot-access-demo border-t border-ot-rule-soft">
          {demo}
          <p className="ot-access-demo-note text-center text-[12.5px] text-ot-muted">
            Taller de prueba con datos de ejemplo
          </p>
        </div>
      )}
      {googleUnavailable && google && (
        <div className="ot-access-google ot-google-off">{google}</div>
      )}
      {(emailLink || passwordReset) && (
        <div
          className={`ot-access-links ${emailLink && passwordReset ? "ot-access-links-pair" : ""}`}
        >
          {emailLink}
          {passwordReset}
        </div>
      )}
    </section>
  );
}
