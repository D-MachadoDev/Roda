import { formatValidationErrors, updateProfileSchema, type WorkshopPublicDTO } from "@roda/shared";
import { type FormEvent, useRef, useState } from "react";
import { BrandMark } from "./components/BrandMark";
import { ApiError, apiRequest } from "./lib/api";

const WORKSHOP_TYPES = [
  "Motos",
  "Carros",
  "Celulares",
  "Electrodomésticos",
  "Mixto / Otro",
] as const;

export function CompleteProfilePage({
  workshop,
  onComplete,
}: {
  workshop: WorkshopPublicDTO;
  onComplete: (workshop: WorkshopPublicDTO) => void;
}) {
  const [workshopName, setWorkshopName] = useState(workshop?.workshopName ?? "");
  const [phone, setPhone] = useState(workshop?.phone ?? "");
  const [city, setCity] = useState(workshop?.city ?? "");
  const [workshopType, setWorkshopType] = useState(workshop?.workshopType ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameRef = useRef<HTMLInputElement | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const parsed = updateProfileSchema.safeParse({
      workshopName,
      phone,
      city,
      workshopType,
    });
    if (!parsed.success) {
      const formatted = formatValidationErrors(parsed.error);
      setFieldErrors(formatted.fieldErrors);
      setFormError(formatted.message);
      if (formatted.fieldErrors.workshopName) {
        nameRef.current?.focus();
      } else if (formatted.fieldErrors.phone) {
        phoneRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const { workshop: updated } = await apiRequest<{ workshop: WorkshopPublicDTO }>(
        "/api/auth/profile",
        {
          method: "PATCH",
          body: JSON.stringify(parsed.data),
          headers: { "X-Expected-Workshop-Id": workshop.id },
          signal: AbortSignal.timeout(15000),
        },
      );
      if (updated.id !== workshop.id || !updated.onboardingCompletedAt) {
        setFormError("La sesión cambió. Recarga la página para verificar el taller.");
        return;
      }
      onComplete(updated);
    } catch (error) {
      if (error instanceof ApiError) {
        setFieldErrors(error.fieldErrors);
        setFormError(error.message);
      } else {
        setFormError("No pudimos guardar los datos de tu taller. Inténtalo de nuevo.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-svh flex-col bg-ot-ground px-4 py-6 text-ot-ink sm:px-6 sm:py-10">
      <main className="mx-auto my-auto w-full max-w-md">
        <section className="ot-sheet ot-profile-sheet">
          <div className="mb-4 flex items-center gap-3 border-b border-ot-rule-soft pb-3">
            <BrandMark size={36} />
            <div>
              <h1 className="text-[1.25rem] font-extrabold leading-tight tracking-tight text-ot-ink">
                Completa tu taller
              </h1>
              <p className="text-[13px] text-ot-muted">
                Completa los datos del taller para abrir el panel de órdenes.
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-ot-error-edge bg-ot-error-bg px-3.5 py-2.5 text-[14px] font-medium text-ot-error"
            >
              {formError}
            </div>
          )}

          <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="profile-workshopName"
                className="mb-1 block text-[14px] font-semibold text-ot-ink"
              >
                Nombre del taller
              </label>
              <input
                ref={nameRef}
                id="profile-workshopName"
                type="text"
                autoComplete="organization"
                value={workshopName}
                onChange={(e) => setWorkshopName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.workshopName)}
                aria-describedby={
                  fieldErrors.workshopName ? "profile-workshopName-error" : undefined
                }
                placeholder="Ej. Taller Los Andes"
                className={`min-h-11 w-full rounded-md border px-3 py-2 text-[15px] text-ot-ink placeholder:text-ot-muted ${
                  fieldErrors.workshopName
                    ? "border-ot-error-edge bg-ot-error-bg"
                    : "border-ot-control bg-ot-paper"
                }`}
              />
              {fieldErrors.workshopName && (
                <p
                  id="profile-workshopName-error"
                  className="mt-1 text-[13px] font-medium text-ot-error"
                >
                  {fieldErrors.workshopName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="profile-phone"
                className="mb-1 block text-[14px] font-semibold text-ot-ink"
              >
                Teléfono / WhatsApp <span className="font-normal text-ot-muted">(opcional)</span>
              </label>
              <input
                ref={phoneRef}
                id="profile-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={Boolean(fieldErrors.phone)}
                placeholder="Ej. 300 412 8891"
                className={`min-h-11 w-full rounded-md border px-3 py-2 text-[15px] text-ot-ink placeholder:text-ot-muted ${
                  fieldErrors.phone
                    ? "border-ot-error-edge bg-ot-error-bg"
                    : "border-ot-control bg-ot-paper"
                }`}
              />
              {fieldErrors.phone && (
                <p className="mt-1 text-[13px] font-medium text-ot-error">{fieldErrors.phone}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="profile-city"
                  className="mb-1 block text-[14px] font-semibold text-ot-ink"
                >
                  Ciudad <span className="font-normal text-ot-muted">(opcional)</span>
                </label>
                <input
                  id="profile-city"
                  type="text"
                  autoComplete="address-level2"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Ej. Medellín"
                  className="min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-3 py-2 text-[15px] text-ot-ink placeholder:text-ot-muted"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-type"
                  className="mb-1 block text-[14px] font-semibold text-ot-ink"
                >
                  Rubro <span className="font-normal text-ot-muted">(opcional)</span>
                </label>
                <select
                  id="profile-type"
                  value={workshopType}
                  onChange={(e) => setWorkshopType(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-ot-control bg-ot-paper px-3 py-2 text-[15px] text-ot-ink"
                >
                  <option value="">Selecciona…</option>
                  {WORKSHOP_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="ot-btn min-h-12 w-full rounded-md bg-ot-action px-4 py-2.5 text-[15px] font-extrabold text-ot-on-action hover:bg-ot-action-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "Guardando…" : "Guardar y entrar al panel"}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
