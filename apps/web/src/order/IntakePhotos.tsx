import { useEffect, useState } from "react";
import { PhotoPicker } from "../components/PhotoPicker";

export interface IntakePhoto {
  id: string;
  file: File;
  caption: string;
  visible: boolean;
}

const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
const maxBytes = 5 * 1024 * 1024;

function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return url ? <img className="ot-photo w-full" src={url} alt={file.name} /> : null;
}

export function IntakePhotos({
  photos,
  onChange,
}: {
  photos: readonly IntakePhoto[];
  onChange: (photos: readonly IntakePhoto[]) => void;
}) {
  const [error, setError] = useState("");
  function select(files: FileList | null) {
    if (!files) return;
    const incoming = Array.from(files);
    if (
      incoming.some(
        (file) => !allowedTypes.includes(file.type) || file.size > maxBytes || file.size === 0,
      )
    ) {
      setError("Selecciona fotos JPG, PNG o WebP de hasta 5 MB.");
      return;
    }
    if (incoming.length + photos.length > 5) {
      setError("Puedes agregar hasta cinco fotos por orden.");
      return;
    }
    setError("");
    onChange([
      ...photos,
      ...incoming.map((file) => ({ file, id: crypto.randomUUID(), caption: "", visible: false })),
    ]);
  }

  return (
    <section id="ingreso-fotos" tabIndex={-1} className="ot-sheet ot-intake-section">
      <div className="flex items-start gap-3">
        <span className="ot-intake-num" aria-hidden="true">
          02
        </span>
        <div className="min-w-0">
          <h2 className="ot-section-title">
            Fotos iniciales de ingreso{" "}
            <span className="text-[14px] font-normal text-ot-muted">(opcional)</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-ot-muted">
            Formatos JPG, PNG o WebP hasta 5 MB por foto. Elige qué fotos podrá ver el cliente.
          </p>
        </div>
      </div>
      <div className="mt-4">
        <PhotoPicker
          accept={allowedTypes.join(",")}
          multiple
          selection={
            photos.length === 1
              ? (photos[0]?.file.name ?? "")
              : photos.length
                ? `${photos.length} archivos seleccionados`
                : ""
          }
          onChange={(event) => {
            select(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
      </div>
      {error && (
        <p className="error mt-2" role="alert">
          {error}
        </p>
      )}
      {photos.length > 0 && (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {photos.map((photo) => (
            <li key={photo.id} className="space-y-2 rounded-md border border-ot-rule p-3">
              <Preview file={photo.file} />
              <p className="break-words text-sm font-semibold">{photo.file.name}</p>
              <label className="field">
                Descripción
                <input
                  value={photo.caption}
                  maxLength={200}
                  onChange={(event) => {
                    const caption = event.currentTarget.value;
                    onChange(
                      photos.map((item) => (item.id === photo.id ? { ...item, caption } : item)),
                    );
                  }}
                />
              </label>
              <label className="ot-photo-visibility flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={photo.visible}
                  onChange={(event) => {
                    const visible = event.currentTarget.checked;
                    onChange(
                      photos.map((item) => (item.id === photo.id ? { ...item, visible } : item)),
                    );
                  }}
                />
                Mostrar al cliente
              </label>
              <button
                type="button"
                className="ot-back"
                onClick={() => onChange(photos.filter((item) => item.id !== photo.id))}
              >
                Quitar foto
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
