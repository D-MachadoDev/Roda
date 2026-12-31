export interface WorkshopVocabulary {
  kind: "automotive" | "electronics" | "neutral";
  itemLabel: string;
  itemLabelLower: string;
  identifierLabel: string;
  itemPlaceholder: string;
  identifierPlaceholder: string;
  newOrderCta: string;
  searchHint: string;
  searchPlaceholder: string;
  intakeSectionTitle: string;
  intakeSubtitle: string;
  emptyStateDescription: string;
}

const intakeBudgetHint =
  "Puedes editar el presupuesto hasta que el cliente lo apruebe. Si surge un costo adicional durante la reparación, puedes reportar un incremento.";

const AUTOMOTIVE_PATTERN =
  /\b(motos?|carros?|autos?|automotriz|automoviles?|vehiculos?|mecanica|bicicletas?)\b/i;

const ELECTRONICS_PATTERN =
  /\b(celulares?|telefonos?|smartphones?|electronica|electrodomesticos?|computadores?|laptops?|tablets?|equipos?|lineas?\s+blanca|tecnico)\b/i;

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function getWorkshopVocabulary(workshopType?: string | null): WorkshopVocabulary {
  const normalized = workshopType ? normalizeText(workshopType) : "";

  if (normalized && AUTOMOTIVE_PATTERN.test(normalized)) {
    return {
      kind: "automotive",
      itemLabel: "Vehículo",
      itemLabelLower: "vehículo",
      identifierLabel: "Placa",
      itemPlaceholder: "Ej. Moto Honda CB125F",
      identifierPlaceholder: "Ej. KLM-48E",
      newOrderCta: "+ Recibir vehículo",
      searchHint: "Busca por placa, vehículo o cliente y avanza con una acción clara.",
      searchPlaceholder: "Placa, vehículo, cliente o código",
      intakeSectionTitle: "Datos del cliente y vehículo",
      intakeSubtitle: `Registra el ingreso con los datos del cliente y del vehículo. ${intakeBudgetHint}`,
      emptyStateDescription:
        "Registra tu primer vehículo con fotos y presupuesto para compartir el enlace de seguimiento por WhatsApp.",
    };
  }

  if (normalized && ELECTRONICS_PATTERN.test(normalized)) {
    return {
      kind: "electronics",
      itemLabel: "Equipo",
      itemLabelLower: "equipo",
      identifierLabel: "Serial / IMEI",
      itemPlaceholder: "Ej. iPhone 13 128GB",
      identifierPlaceholder: "Ej. SN-882104",
      newOrderCta: "+ Recibir equipo",
      searchHint: "Busca por serial, equipo o cliente y avanza con una acción clara.",
      searchPlaceholder: "Serial, equipo, cliente o código",
      intakeSectionTitle: "Datos del cliente y equipo",
      intakeSubtitle: `Registra el ingreso con los datos del cliente y del equipo. ${intakeBudgetHint}`,
      emptyStateDescription:
        "Registra tu primer equipo con fotos y presupuesto para compartir el enlace de seguimiento por WhatsApp.",
    };
  }

  return {
    kind: "neutral",
    itemLabel: "Vehículo o equipo",
    itemLabelLower: "vehículo o equipo",
    identifierLabel: "Placa o serial",
    itemPlaceholder: "Ej. Moto Honda CB125F o iPhone 13",
    identifierPlaceholder: "Ej. KLM-48E o SN-882104",
    newOrderCta: "+ Nueva orden",
    searchHint: "Busca por placa, serial, equipo o cliente y avanza con una acción clara.",
    searchPlaceholder: "Placa, serial, equipo, cliente o código",
    intakeSectionTitle: "Datos del cliente y equipo",
    intakeSubtitle: `Registra el ingreso con los datos del cliente y de su vehículo o equipo. ${intakeBudgetHint}`,
    emptyStateDescription:
      "Registra tu primera orden con fotos y presupuesto para compartir el enlace de seguimiento por WhatsApp.",
  };
}
