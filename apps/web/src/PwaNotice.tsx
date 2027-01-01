import { useEffect, useState } from "react";
import { BrandMark } from "./components/BrandMark";
import {
  activateWaitingServiceWorker,
  createInstallPromptController,
  isIosSafari,
  isStandaloneDisplayMode,
  registerServiceWorker,
  type ServiceWorkerRegistrationLike,
} from "./lib/pwa";

const install = createInstallPromptController();
let waiting: ServiceWorkerRegistrationLike | undefined;
const changes = new EventTarget();
void registerServiceWorker({
  onUpdateAvailable: (registration) => {
    waiting = registration;
    changes.dispatchEvent(new Event("update"));
  },
});
export function PwaNotice({ compact = false }: { compact?: boolean }) {
  const [available, setAvailable] = useState(install.canPrompt);
  const [update, setUpdate] = useState(waiting);
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    function notify() {
      setUpdate(waiting);
      setHidden(false);
    }
    changes.addEventListener("update", notify);
    const unsubscribe = install.subscribe(setAvailable);
    return () => {
      unsubscribe();
      changes.removeEventListener("update", notify);
    };
  }, []);
  function refresh() {
    if (!activateWaitingServiceWorker(update)) {
      setMessage("Vuelve a abrir Roda para actualizar.");
      setUpdate(undefined);
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), {
      once: true,
    });
  }
  if (
    hidden ||
    (!message && !update && (isStandaloneDisplayMode() || (!available && !isIosSafari())))
  )
    return null;
  return (
    <aside className="ot-pwa-bar" aria-label="Aplicación Roda">
      <div className="ot-pwa-message">
        <BrandMark size={20} />
        <p className="text-[13px] text-ot-secondary" aria-live="polite">
          {update
            ? "Hay una actualización. Guarda tus cambios antes de recargar."
            : message ||
              (available
                ? compact
                  ? "Accede desde tu pantalla de inicio."
                  : "Abre Roda desde la pantalla de inicio."
                : "En Safari, selecciona Compartir y luego Agregar a inicio.")}
        </p>
      </div>
      <div className="ot-pwa-actions">
        {update ? (
          <button
            className="ot-btn ot-secondary-action min-h-11 px-3 py-1.5 text-[13px] font-semibold"
            type="button"
            onClick={refresh}
          >
            Actualizar y recargar
          </button>
        ) : available ? (
          <button
            className="ot-btn ot-secondary-action min-h-11 px-3 py-1.5 text-[13px] font-semibold"
            type="button"
            onClick={() => {
              void install
                .promptInstall()
                .catch(() => setMessage("Usa el menú del navegador para instalar Roda."));
            }}
          >
            Instalar Roda
          </button>
        ) : null}
        <button
          className="ot-btn min-h-11 rounded-md border border-ot-rule bg-ot-paper px-3 py-1.5 text-[13px] font-semibold text-ot-secondary hover:bg-ot-surface-alt"
          type="button"
          onClick={(event) => {
            setHidden(true);
            event.currentTarget.closest("main")?.focus({ preventScroll: true });
          }}
        >
          Cerrar aviso
        </button>
      </div>
    </aside>
  );
}
