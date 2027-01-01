import type { OrderDetail, OrderPhotoDTO } from "@roda/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { PhotoPicker } from "./components/PhotoPicker";
import { ApiError, apiRequest, deleteOrderPhoto, getOrderDetail } from "./lib/api";

function LinkTools({ link }: { link: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [copy, setCopy] = useState<"idle" | "pending" | "done" | "manual">("idle");
  useEffect(() => {
    if (copy === "manual") {
      field.current?.focus();
      field.current?.select();
    }
  }, [copy]);
  async function copyLink() {
    if (copy === "pending") return;
    setCopy("pending");
    try {
      await navigator.clipboard.writeText(link);
      setCopy("done");
    } catch {
      setCopy("manual");
    }
  }
  return (
    <>
      {copy !== "manual" ? (
        <div className="field">
          <span>Enlace de seguimiento</span>
          <code className="ot-link-value ot-readable-link">
            {link.slice(0, link.lastIndexOf("/") + 1)}
            <wbr />
            <span>{link.slice(link.lastIndexOf("/") + 1)}</span>
          </code>
        </div>
      ) : (
        <label className="field">
          Enlace de seguimiento
          <textarea
            aria-label="Enlace de seguimiento"
            rows={3}
            className="ot-link-value"
            ref={field}
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
      <div className="ot-action-row">
        <a
          className="ot-btn ot-secondary-action"
          href={link}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir vista pública<span className="sr-only"> (abre otra pestaña)</span>
        </a>
        <button
          className="ot-btn ot-secondary-action"
          type="button"
          aria-disabled={copy === "pending"}
          onClick={copyLink}
        >
          Copiar enlace
        </button>
      </div>
      <p aria-live="polite" aria-atomic="true">
        {copy === "done" && "Enlace copiado."}
        {copy === "manual" &&
          "No se pudo copiar. Usa la opción Copiar del dispositivo o Ctrl+C sobre el enlace seleccionado."}
      </p>
    </>
  );
}

export function Share({ token, privateView = false }: { token: string; privateView?: boolean }) {
  const link = `${location.origin}/seguimiento/${encodeURIComponent(token)}`;
  return (
    <section className="ot-sheet space-y-3" aria-label="Compartir seguimiento">
      <h2 className="ot-section-title">
        {privateView ? "Compartir por WhatsApp" : "Compartir seguimiento"}
      </h2>
      <p>Quien tenga el enlace podrá ver esta orden. Compártelo solo con personas de confianza.</p>
      {privateView && <LinkTools key={link} link={link} />}
      <a
        className="ot-btn flex min-h-11 w-full items-center justify-center rounded-md bg-ot-action px-3 py-2.5 text-center text-[14.5px] leading-tight font-extrabold text-ot-on-action hover:bg-ot-action-hover"
        href={`https://wa.me/?text=${encodeURIComponent(link)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {privateView ? "Abrir en WhatsApp" : "Compartir por WhatsApp"}
      </a>
    </section>
  );
}
export function Gallery({
  photos,
  renderActions,
}: {
  photos: OrderPhotoDTO[];
  renderActions?: (photo: OrderPhotoDTO) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<OrderPhotoDTO | null>(null);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {photos.map((photo, i) => {
          const url = new URL(photo.url, location.origin);
          if (url.origin !== location.origin || !photo.url.startsWith("/")) return null;
          return (
            <figure key={photo.id}>
              <button
                type="button"
                aria-label={`Ampliar ${photo.caption || `foto ${i + 1}`}`}
                className="block w-full"
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  setSelected(photo);
                  dialog.current?.showModal();
                }}
              >
                <img
                  className="ot-photo-thumb w-full"
                  alt={photo.caption || `Foto ${i + 1}`}
                  loading="lazy"
                  src={photo.url}
                />
              </button>
              {(photo.caption || renderActions) && (
                <figcaption className="space-y-2">
                  {photo.caption && <p>{photo.caption}</p>}
                  {renderActions?.(photo)}
                </figcaption>
              )}
            </figure>
          );
        })}
      </div>
      <dialog
        ref={dialog}
        aria-label="Foto de la orden"
        className="ot-dialog ot-sheet"
        onClose={() => {
          setSelected(null);
          trigger.current?.focus();
        }}
      >
        <button type="button" className="ot-back" onClick={() => dialog.current?.close()}>
          Cerrar foto
        </button>
        {selected && (
          <img
            className="max-h-[75svh] max-w-full object-contain"
            src={selected.url}
            alt={selected.caption || "Foto ampliada"}
          />
        )}
      </dialog>
    </>
  );
}

function read(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export async function uploadOrderPhoto(
  orderId: string,
  workshopId: string,
  file: File,
  caption: string,
  visibleToCustomer: boolean,
) {
  const dataUrl = await read(file);
  return apiRequest<OrderPhotoDTO>(`/api/orders/${encodeURIComponent(orderId)}/photos`, {
    method: "POST",
    headers: { "X-Expected-Workshop-Id": workshopId },
    body: JSON.stringify({ dataUrl, caption: caption.trim() || undefined, visibleToCustomer }),
    signal: AbortSignal.timeout(30000),
  });
}

export function PhotoEditor({
  order,
  workshopId,
  onExpired,
  onRefresh,
  onRemove,
}: {
  order: OrderDetail;
  workshopId: string;
  onExpired: () => void;
  onRefresh: (order: OrderDetail) => void;
  onRemove: (photoId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [selectedFilename, setSelectedFilename] = useState("");
  const [confirmPhoto, setConfirmPhoto] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirmPhoto && !removing) confirmButton.current?.focus();
  }, [confirmPhoto, removing]);

  async function remove(photoId: string) {
    if (busy || removing || uncertain || confirmPhoto !== photoId) return;
    setRemoving(true);
    setMessage("Eliminando foto…");
    setRemoveError("");
    try {
      try {
        await deleteOrderPhoto(order.id, workshopId, photoId);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        const updated = await getOrderDetail(order.id, AbortSignal.timeout(15_000));
        if (!updated) {
          setUncertain(true);
          setConfirmPhoto(null);
          setMessage("No pudimos confirmar la eliminación. Recarga la orden.");
          heading.current?.focus();
          return;
        }
        onRefresh(updated);
        if (updated.photos.some((photo) => photo.id === photoId)) {
          setMessage("");
          setRemoveError("La foto sigue en la orden. Inténtalo de nuevo.");
          return;
        }
      }
      setConfirmPhoto(null);
      onRemove(photoId);
      setMessage("La foto ya no aparece en la orden.");
      heading.current?.focus();
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        onExpired();
        return;
      }
      setMessage("");
      setRemoveError("No pudimos confirmar la eliminación. Inténtalo de nuevo.");
    } finally {
      setRemoving(false);
    }
  }

  async function save(form: HTMLFormElement) {
    const data = new FormData(form);
    const file = data.get("photo");
    if (busy || removing || confirmPhoto || uncertain) return;
    if (!(file instanceof File) || !file.size) {
      setMessage("Elige una foto antes de guardar.");
      form.querySelector<HTMLInputElement>('input[name="photo"]')?.focus();
      return;
    }
    setBusy(true);
    setMessage("Guardando foto…");
    let saved = false;
    try {
      await uploadOrderPhoto(
        order.id,
        workshopId,
        file,
        String(data.get("caption")),
        data.has("visible"),
      );
      saved = true;
      form.reset();
      setSelectedFilename("");
      const next = await getOrderDetail(order.id, AbortSignal.timeout(15000));
      if (!next) {
        onExpired();
        return;
      }
      onRefresh(next);
      setMessage("Foto guardada.");
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        onExpired();
        return;
      }
      if (!saved && error instanceof ApiError && error.status >= 400 && error.status < 500)
        setMessage(error.message);
      else {
        setUncertain(true);
        setMessage(
          saved
            ? "Foto guardada. Recarga para verla."
            : "No pudimos confirmar la carga. Recarga y revisa las fotos antes de repetirla.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="order-photo-gallery" className="ot-sheet space-y-3">
      <h2 ref={heading} tabIndex={-1} className="ot-section-title">
        Fotos iniciales
      </h2>
      <Gallery
        photos={order.photos}
        renderActions={(photo) => (
          <>
            <button
              type="button"
              className="ot-btn ot-secondary-action"
              aria-expanded={confirmPhoto === photo.id}
              disabled={busy || removing || uncertain}
              onClick={(event) => {
                removeTrigger.current = event.currentTarget;
                setRemoveError("");
                setConfirmPhoto(photo.id);
              }}
            >
              Eliminar foto
            </button>
            {confirmPhoto === photo.id && (
              <div className="space-y-2">
                <p>Se quitará de la orden y de su enlace de seguimiento.</p>
                <div className="ot-action-row">
                  <button
                    ref={confirmButton}
                    type="button"
                    className="ot-btn ot-decision-reject"
                    disabled={removing}
                    onClick={() => void remove(photo.id)}
                  >
                    Confirmar eliminación
                  </button>
                  <button
                    type="button"
                    className="ot-btn ot-secondary-action"
                    disabled={removing}
                    onClick={() => {
                      setConfirmPhoto(null);
                      setRemoveError("");
                      removeTrigger.current?.focus();
                    }}
                  >
                    Cancelar
                  </button>
                </div>
                {removeError && (
                  <p role="alert" className="error">
                    {removeError}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(event.currentTarget);
        }}
      >
        <fieldset
          className="space-y-3"
          disabled={busy || removing || confirmPhoto !== null || uncertain}
        >
          <PhotoPicker
            name="photo"
            accept="image/jpeg,image/png,image/webp"
            selection={selectedFilename}
            onChange={(event) => setSelectedFilename(event.currentTarget.files?.[0]?.name ?? "")}
          />
          <label className="field">
            Descripción (opcional)
            <input name="caption" />
          </label>
          <label className="ot-photo-visibility text-sm">
            <input type="checkbox" name="visible" />
            Mostrar al cliente
          </label>
          <p>
            Si marcas esta opción, la foto y su descripción serán visibles en el enlace de
            seguimiento.
          </p>
          <button type="submit">Guardar foto</button>
        </fieldset>
        <p aria-live="polite">{message}</p>
        {uncertain && (
          <button
            type="button"
            className="ot-btn ot-secondary-action mt-2"
            onClick={() => location.reload()}
          >
            Recargar orden
          </button>
        )}
      </form>
    </section>
  );
}
