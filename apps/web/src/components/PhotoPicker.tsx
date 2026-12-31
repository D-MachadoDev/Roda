import { type ComponentProps, useId } from "react";

type PhotoPickerProps = Pick<
  ComponentProps<"input">,
  "accept" | "multiple" | "name" | "onChange" | "required"
> & { selection: string };

export function PhotoPicker({ selection, multiple, ...input }: PhotoPickerProps) {
  const id = useId();
  return (
    <div className="ot-photo-picker">
      <input
        {...input}
        id={id}
        className="sr-only"
        type="file"
        multiple={multiple}
        aria-describedby={`${id}-selection`}
      />
      <label className="ot-photo-picker-button" htmlFor={id}>
        {multiple ? "Elegir fotos" : "Elegir foto"}
      </label>
      <span id={`${id}-selection`} aria-live="polite">
        {selection || (multiple ? "Sin archivos seleccionados" : "Sin archivo seleccionado")}
      </span>
    </div>
  );
}
