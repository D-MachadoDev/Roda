import { classifyPlateOrSerial } from "../lib/plate";

export interface PlateTagProps {
  value: string | null | undefined;
  equipmentLabel?: string;
  size?: "sm" | "md";
}

export function PlateTag({ value, equipmentLabel, size = "sm" }: PlateTagProps) {
  const classified = classifyPlateOrSerial(value, equipmentLabel);
  if (!classified) {
    return null;
  }

  if (classified.kind === "colombia_plate") {
    return (
      <span
        className={`ot-co-plate ${size === "md" ? "ot-co-plate-md" : ""}`}
        data-plate-kind="colombia"
        role="img"
        aria-label={`Placa Colombia ${classified.displayValue}`}
      >
        <span className="ot-co-plate-rivets" aria-hidden="true">
          <i />
          <i />
        </span>
        <strong className="ot-co-plate-code">{classified.displayValue}</strong>
        <span className="ot-co-plate-country" aria-hidden="true">
          {classified.label}
        </span>
      </span>
    );
  }

  return (
    <span
      className={`ot-tech-tag ${size === "md" ? "ot-tech-tag-md" : ""}`}
      data-plate-kind={classified.kind}
      role="img"
      aria-label={`${classified.label === "SERIE" ? "Serial" : "Referencia"} ${classified.displayValue}`}
    >
      <span className="ot-tech-tag-label" aria-hidden="true">
        {classified.label}
      </span>
      <strong className="ot-tech-tag-code">{classified.displayValue}</strong>
    </span>
  );
}
