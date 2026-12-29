import type { z } from "zod";
import type { BudgetItemInput } from "./schemas.js";

export interface FormattedValidationError {
  message: string;
  fieldErrors: Record<string, string>;
}

const DEFAULT_VALIDATION_MESSAGE = "Los datos enviados no son válidos.";

/**
 * Calcula el total en pesos colombianos (COP, sin decimales) de una lista de conceptos.
 */
export function calculateBudgetTotalCop(
  items: ReadonlyArray<Pick<BudgetItemInput, "quantity" | "unitPriceCop">>,
): number {
  let total = 0;
  for (const item of items) {
    total += item.quantity * item.unitPriceCop;
  }
  return total;
}

// Usa el mismo formato en el navegador y el servidor para detectar cambios tras la aprobación.
export function canonicalBudgetPayload(
  items: ReadonlyArray<Pick<BudgetItemInput, "description" | "quantity" | "unitPriceCop">>,
): string {
  const normalizedItems = items.map((item) => ({
    d: item.description.trim(),
    q: item.quantity,
    p: item.unitPriceCop,
  }));
  return JSON.stringify({
    items: normalizedItems,
    total: calculateBudgetTotalCop(items),
  });
}

// Unifica los celulares colombianos en el formato +573XXXXXXXXX para enviarles SMS.
export function normalizeMobilePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^[0-9+\-\s()]+$/.test(trimmed)) {
    return null;
  }
  const digits = trimmed.replace(/\D+/g, "");
  if (digits.length === 10 && digits.startsWith("3")) {
    return `+57${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("573")) {
    return `+${digits}`;
  }
  return null;
}

/**
 * Oculta el teléfono completo en vistas públicas y deja visibles solo los últimos 4 dígitos.
 */
export function maskPhone(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  const last4 = digits.slice(-4);
  if (last4.length < 4) {
    return "***";
  }
  return `*** *** ${last4}`;
}

/**
 * Convierte los errores de Zod en un formato único para formularios y respuestas de la API:
 * conserva solo el primer error de cada campo para no saturar al usuario.
 */
export function formatValidationErrors(error: z.ZodError): FormattedValidationError {
  const fieldErrors: Record<string, string> = {};
  let message = DEFAULT_VALIDATION_MESSAGE;

  for (const [index, issue] of error.issues.entries()) {
    if (index === 0 && issue.message.length > 0) {
      message = issue.message;
    }

    const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
    if (!(key in fieldErrors)) {
      fieldErrors[key] = issue.message;
    }
  }

  return { message, fieldErrors };
}
