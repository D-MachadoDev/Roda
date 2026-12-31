export type PlateOrSerialKind = "colombia_plate" | "serial" | "reference";

export interface ClassifiedPlateOrSerial {
  kind: PlateOrSerialKind;
  label: "COLOMBIA" | "SERIE" | "REF";
  displayValue: string;
  rawValue: string;
}

const COLOMBIA_CAR_PLATE_RE = /^[A-Z]{3}\d{3}$/;
const COLOMBIA_MOTO_PLATE_RE = /^[A-Z]{3}\d{2}[A-Z]$/;

const NON_VEHICLE_EQUIPMENT_RE =
  /\b(celular|iphone|galaxy|xiaomi|redmi|huawei|motorola|tel[eé]fono|tablet|ipad|computador|port[aá]til|laptop|impresora|televisor|tv|licuadora|batidora|nevera|refrigerador|lavadora|secadora|microondas|horno|cafetera|plancha|ventilador|consola|bicicleta|patineta|electrodom[eé]stico)\b/i;

const SERIAL_PATTERN_RE = /^(?:SN|S\/N|SER|SERIE|IMEI|MAC|NS)\b|^[A-Z]{1,3}[-_ ]?\d{4,}$|^\d{6,}$/i;

/**
 * Classifies an equipment identifier (`plateOrSerial`) into either a
 * Colombian vehicular license plate (`ABC-123`, `SIM-12A`, `KLM-48E`) or a
 * neutral technical identifier (`SERIE` / `REF`).
 */
export function classifyPlateOrSerial(
  value: string | null | undefined,
  equipmentLabel?: string,
): ClassifiedPlateOrSerial | null {
  if (!value) {
    return null;
  }

  const rawValue = value.trim();
  if (rawValue.length === 0) {
    return null;
  }

  const upper = rawValue.toUpperCase();
  const compact = upper.replace(/[\s-]+/g, "");
  const isNonVehicleEquipment =
    typeof equipmentLabel === "string" && NON_VEHICLE_EQUIPMENT_RE.test(equipmentLabel);

  if (
    !isNonVehicleEquipment &&
    (COLOMBIA_CAR_PLATE_RE.test(compact) || COLOMBIA_MOTO_PLATE_RE.test(compact))
  ) {
    return {
      kind: "colombia_plate",
      label: "COLOMBIA",
      displayValue: `${compact.slice(0, 3)}-${compact.slice(3)}`,
      rawValue,
    };
  }

  if (SERIAL_PATTERN_RE.test(upper) || SERIAL_PATTERN_RE.test(compact)) {
    return {
      kind: "serial",
      label: "SERIE",
      displayValue: upper,
      rawValue,
    };
  }

  return {
    kind: "reference",
    label: "REF",
    displayValue: upper,
    rawValue,
  };
}
