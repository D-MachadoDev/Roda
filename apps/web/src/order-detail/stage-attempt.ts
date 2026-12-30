import { updateOrderStatusSchema } from "@roda/shared";

export const stageAttemptSchema = updateOrderStatusSchema.required({
  expectedVersion: true,
  clientRequestId: true,
});

export type StageAttempt = ReturnType<typeof stageAttemptSchema.parse>;

export function readStageAttempt(storageKey: string): StageAttempt | null {
  const raw = window.sessionStorage.getItem(storageKey);
  return raw === null ? null : stageAttemptSchema.parse(JSON.parse(raw));
}

export function stageAttemptKey(workshopId: string, orderId: string): string {
  return `roda:pending-order-stage:${workshopId}:${orderId}`;
}
