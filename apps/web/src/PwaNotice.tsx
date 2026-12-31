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
export function PwaNotice() {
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
    <aside
      className="ot-pwa-bar mb-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
      aria-label="Aplicación Roda"
    >
      <div className="flex flex-1 items-center gap-2.5">
        <BrandMark size={26} />
        <p className="text-sm text-ot-secondary" aria-live="polite">
          {update
            ? "Hay una actualización. Guarda tus cambios antes de recargar."
            : message ||
              (available
                ? "Abre Roda desde la pantalla de inicio."
                : "En Safari, selecciona Compartir y luego Agregar a inicio.")}
        </p>
      </div>
      {update ? (
        <button
          className="ot-btn min-h-11 rounded-md border border-ot-control px-3 py-1.5 text-sm font-semibold"
          type="button"
          onClick={refresh}
        >
          Actualizar y recargar
        </button>
      ) : available ? (
        <button
          className="ot-btn min-h-11 rounded-md bg-ot-action px-3 py-1.5 text-sm font-semibold text-ot-on-action"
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
        className="ot-btn min-h-11 rounded-md border border-ot-control px-3 py-1.5 text-sm font-semibold"
        type="button"
        onClick={() => setHidden(true)}
      >
        Cerrar aviso
      </button>
    </aside>
  );
}
