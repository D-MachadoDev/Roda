import { updateOrderStatusSchema } from "@roda/shared";

const storagePrefix = "roda:pending-order-stage:";

export const stageAttemptSchema = updateOrderStatusSchema.required({
  expectedVersion: true,
  clientRequestId: true,
});

const stageMarkerSchema = stageAttemptSchema.omit({ note: true });

export type StageAttempt = ReturnType<typeof stageAttemptSchema.parse>;
export type StageMarker = Omit<StageAttempt, "note"> & { hasNote: boolean };

export function stageMarker(attempt: StageAttempt): StageMarker {
  return { ...stageMarkerSchema.parse(attempt), hasNote: Boolean(attempt.note) };
}

export function readStageAttempt(storageKey: string): StageMarker | null {
  const raw = window.sessionStorage.getItem(storageKey);
  if (raw === null) return null;
  const stored = JSON.parse(raw);
  const marker = stageMarkerSchema.parse(stored);
  if (typeof stored.hasNote === "boolean" && !("note" in stored)) {
    return { ...marker, hasNote: stored.hasNote };
  }

  // Upgrade older tabs without retaining their note.
  const hasNote = typeof stored.note === "string" && Boolean(stored.note.trim());
  const upgraded = { ...marker, hasNote };
  window.sessionStorage.setItem(storageKey, JSON.stringify(upgraded));
  return upgraded;
}

export function stripLegacyStageNotes() {
  try {
    const keys = Object.keys(window.sessionStorage);
    for (const key of keys) {
      if (!key.startsWith(storagePrefix)) continue;
      try {
        readStageAttempt(key);
      } catch {
        // The order-specific recovery screen handles unreadable markers.
      }
    }
  } catch {
    // Storage access may be disabled by the browser.
  }
}

export function stageAttemptKey(workshopId: string, orderId: string): string {
  return `${storagePrefix}${workshopId}:${orderId}`;
}
