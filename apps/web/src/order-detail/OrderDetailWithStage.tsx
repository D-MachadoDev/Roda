import {
  formatValidationErrors,
  type OrderDetail,
  type OrderStatus,
  type WorkshopPublicDTO,
} from "@roda/shared";
import { useEffect, useRef, useState } from "react";
import { ApiError, fetchCurrentWorkshop, updateOrderStatus } from "../lib/api";
import { PhotoEditor, Share } from "../Photos";
import { stageBlockReason } from "../stage-availability";
import { CustomerEmailEditor } from "./CustomerEmailEditor";
import { OrderBudgetEditor } from "./OrderBudgetEditor";
import { OrderDetailView } from "./OrderDetailView";
import { OrderStage, type StageFeedback } from "./OrderStage";
import {
  readStageAttempt,
  type StageAttempt,
  type StageMarker,
  stageAttemptKey,
  stageAttemptSchema,
  stageMarker,
} from "./stage-attempt";

interface Props {
  initialOrder: OrderDetail;
  workshopId: string;
  suppressFocus: boolean;
  onBack: () => void;
  onSessionExpired: () => void;
  onWorkshopChanged: (workshop: WorkshopPublicDTO) => void;
  onUnavailable: () => void;
}

function isVersionedOrder(
  order: OrderDetail | undefined,
  id: string,
): order is OrderDetail & { version: number } {
  return (
    order?.id === id && Number.isSafeInteger(order.version) && Array.isArray(order.statusHistory)
  );
}

export function OrderDetailWithStage({
  initialOrder,
  workshopId,
  suppressFocus,
  onBack,
  onSessionExpired,
  onWorkshopChanged,
  onUnavailable,
}: Props) {
  const storageKey = stageAttemptKey(workshopId, initialOrder.id);
  const [restored] = useState(() => {
    try {
      return { attempt: readStageAttempt(storageKey), error: false };
    } catch {
      return { attempt: null, error: true };
    }
  });
  const [attempt, setAttempt] = useState<StageMarker | null>(restored.attempt);
  const [snapshot, setSnapshot] = useState<StageAttempt | null>(null);
  const needsNote = Boolean(attempt?.hasNote && !snapshot);
  const [order, setOrder] = useState(initialOrder);
  const [selected, setSelected] = useState(initialOrder.status);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();
  const [error, setError] = useState(
    restored.error
      ? "No pudimos recuperar los cambios de esta pestaña. Recarga antes de guardar."
      : "",
  );
  const [blocked, setBlocked] = useState(restored.error);
  const [feedback, setFeedback] = useState<StageFeedback>(attempt ? "uncertain" : "idle");
  const inFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function resolveAttempt(next: OrderDetail, outcome: StageFeedback) {
    try {
      window.sessionStorage.removeItem(storageKey);
      setAttempt(null);
      setSnapshot(null);
    } catch {
      setBlocked(true);
      setError("Recarga la página antes de enviar otro cambio.");
    }
    setOrder(next);
    setSelected(next.status);
    setFeedback(outcome);
    if (outcome === "saved" || outcome === "resolved") setNote("");
  }

  async function send(snapshot: StageAttempt, retry: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const marker = stageMarker(snapshot);
      if (!retry) {
        try {
          window.sessionStorage.setItem(storageKey, JSON.stringify(marker));
        } catch {
          setBlocked(true);
          setError("No pudimos preparar el cambio en esta pestaña. Recarga antes de guardar.");
          return;
        }
      }
      setError("");
      setAttempt(marker);
      setSnapshot(snapshot);
      setSelected(snapshot.status);
      setFeedback("saving");
      const updated = await updateOrderStatus(order.id, snapshot);
      if (!mounted.current) return;
      if (!isVersionedOrder(updated, order.id)) {
        setSelected(order.status);
        setFeedback("uncertain");
        return;
      }
      const recovered = snapshot.clientRequestId === restored.attempt?.clientRequestId;
      resolveAttempt(updated, recovered ? "resolved" : "saved");
    } catch (failure) {
      if (!mounted.current) return;
      setSelected(order.status);
      setFeedback("uncertain");

      if (!(failure instanceof ApiError)) return;
      if (failure.status === 401) {
        onSessionExpired();
        return;
      }
      if (failure.status === 404) {
        try {
          const currentWorkshop = await fetchCurrentWorkshop(AbortSignal.timeout(10_000));
          if (!mounted.current) return;
          if (currentWorkshop?.id === workshopId) {
            if (!retry) resolveAttempt(order, "rollback");
            onUnavailable();
          } else if (currentWorkshop) {
            onWorkshopChanged(currentWorkshop);
          } else {
            onSessionExpired();
          }
        } catch {
          // The session could not be verified. Hide order data and keep the attempt.
          if (mounted.current) onSessionExpired();
        }
        return;
      }

      const current = failure.currentOrder;
      if (failure.status === 409 && isVersionedOrder(current, order.id)) {
        if (
          failure.code === "ORDER_STATUS_CONFLICT" &&
          (!retry || current.version > snapshot.expectedVersion)
        ) {
          resolveAttempt(current, "conflict");
        } else if (failure.code === "BUDGET_REVISION_PENDING" && !retry) {
          resolveAttempt(current, "rollback");
          setError(failure.message);
        } else if (failure.code === "BUDGET_APPROVAL_REQUIRED") {
          if (retry) {
            setOrder(current);
            setSelected(current.status);
          } else {
            resolveAttempt(current, "approvalRequired");
          }
        }
        return;
      }

      // A rejection of a replay cannot establish that the earlier request did not arrive.
      if (retry) return;
      if (
        failure.status === 400 ||
        failure.status === 413 ||
        failure.code === "ORDER_VERSION_REQUIRED" ||
        (failure.status === 500 && failure.code === "ORDER_STATUS_SIMULATED_FAILURE")
      ) {
        const next = isVersionedOrder(current, order.id) ? current : order;
        resolveAttempt(next, "rollback");
        setNoteError(failure.fieldErrors.note);
        if (failure.status !== 500 && !failure.fieldErrors.note) setError(failure.message);
      }
    } finally {
      inFlight.current = false;
    }
  }

  function save() {
    if (attempt || inFlight.current || blocked || stageBlockReason(order, selected)) return;
    const parsed = stageAttemptSchema.safeParse({
      status: selected,
      note,
      expectedVersion: order.version,
      clientRequestId: crypto.randomUUID(),
    });
    if (!parsed.success) {
      const validation = formatValidationErrors(parsed.error);
      if (validation.fieldErrors.note) {
        setNoteError(validation.fieldErrors.note);
      } else {
        setBlocked(true);
        setError(validation.message);
      }
      return;
    }
    if (parsed.data.status === order.status && !parsed.data.note) return;
    void send(parsed.data, false);
  }

  function selectStatus(status: OrderStatus) {
    if (attempt || inFlight.current || blocked || stageBlockReason(order, status)) return;
    setSelected(status);
    setError("");
    setFeedback("idle");
  }

  function retryAttempt() {
    if (!attempt || blocked || inFlight.current) return;
    if (snapshot) {
      void send(snapshot, true);
      return;
    }
    if (attempt.hasNote && !note.trim()) return;
    const parsed = stageAttemptSchema.safeParse({
      ...attempt,
      note: attempt.hasNote ? note : undefined,
    });
    if (!parsed.success) {
      const validation = formatValidationErrors(parsed.error);
      setNoteError(validation.fieldErrors.note);
      if (!validation.fieldErrors.note) setError(validation.message);
      return;
    }
    void send(parsed.data, true);
  }

  function editNote(value: string) {
    if ((attempt && !needsNote) || inFlight.current || blocked) return;
    setNote(value);
    setNoteError(undefined);
    setError("");
    if (!attempt) setFeedback("idle");
  }

  return (
    <OrderDetailView
      result={{ kind: "success", order }}
      onBack={onBack}
      suppressFocus={suppressFocus}
      pendingStage={feedback === "saving" ? (snapshot ?? undefined) : undefined}
      renderCustomerEmail={(confirmed) => (
        <CustomerEmailEditor
          order={confirmed}
          locked={suppressFocus || Boolean(attempt || blocked)}
          onExpired={onSessionExpired}
          onChange={(next) =>
            setOrder((previous) =>
              (next.version ?? 0) >= (previous.version ?? 0) ? next : previous,
            )
          }
        />
      )}
      renderBudget={(confirmed) => (
        <OrderBudgetEditor
          order={confirmed}
          locked={suppressFocus || Boolean(attempt || blocked)}
          onExpired={onSessionExpired}
          onChange={(next) =>
            setOrder((previous) =>
              (next.version ?? 0) >= (previous.version ?? 0) ? next : previous,
            )
          }
        />
      )}
      renderPhotos={(confirmed) => (
        <PhotoEditor
          order={confirmed}
          workshopId={workshopId}
          onExpired={() => {
            if (mounted.current) onSessionExpired();
          }}
          onRemove={(photoId) =>
            setOrder((previous) => ({
              ...previous,
              photos: previous.photos.filter((photo) => photo.id !== photoId),
            }))
          }
          onRefresh={(next) =>
            setOrder((prev) => ((next.version ?? 0) >= (prev.version ?? 0) ? next : prev))
          }
        />
      )}
      renderStage={(confirmed) => (
        <>
          <div id="compartir-presupuesto" tabIndex={-1}>
            <Share token={confirmed.publicToken} privateView />
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <OrderStage
            order={confirmed}
            selected={selected}
            note={note}
            noteError={noteError}
            feedback={feedback}
            locked={Boolean(attempt || blocked)}
            onSelect={selectStatus}
            onNote={editNote}
            onSave={save}
            recoveringNote={needsNote && !blocked}
            onRetry={attempt && !blocked ? retryAttempt : undefined}
          />
        </>
      )}
    />
  );
}
