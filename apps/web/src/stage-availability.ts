import {
  isBudgetGatedStatus,
  isBudgetRevisionGatedStatus,
  type OrderStatus,
  type OrderSummary,
} from "@roda/shared";

export function stageBlockReason(order: OrderSummary, status: OrderStatus) {
  if (isBudgetRevisionGatedStatus(status) && order.hasPendingBudgetRevision) {
    return "El cliente debe responder al incremento antes de marcar la orden como lista o entregada.";
  }
  if (!isBudgetGatedStatus(status)) return null;
  switch (order.budgetVerificationState) {
    case "approved_verified":
      return null;
    case "missing_budget":
      return "Agrega un concepto al presupuesto y pide aprobación, aunque el total sea cero.";
    case "rejected_verified":
      return "El cliente rechazó el presupuesto. Revísalo antes de continuar.";
    default:
      return "El presupuesto vigente requiere aprobación, incluso si el total es cero.";
  }
}
