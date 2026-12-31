import type { OrderDetail, WorkshopPublicDTO } from "@roda/shared";
import { useEffect, useState } from "react";
import { ApiError, getOrderDetail } from "../lib/api";
import { type DetailResult, OrderDetailView } from "./OrderDetailView";
import { OrderDetailWithStage } from "./OrderDetailWithStage";

interface PrivateOrderDetailProps {
  orderId: OrderDetail["id"];
  workshopId: string;
  suppressFocus: boolean;
  onBack: () => void;
  onSessionExpired: () => void;
  onWorkshopChanged: (workshop: WorkshopPublicDTO) => void;
}

export function PrivateOrderDetail({
  orderId,
  workshopId,
  suppressFocus,
  onBack,
  onSessionExpired,
  onWorkshopChanged,
}: PrivateOrderDetailProps) {
  const [result, setResult] = useState<DetailResult>({ kind: "loading" });
  const [retry, setRetry] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: retry requests the same order again.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getOrderDetail(orderId, signal)
      .then((order) => {
        if (signal.aborted) return;
        setResult(order ? { kind: "success", order } : { kind: "unavailable" });
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
          return;
        }
        setResult({
          kind: "error",
          onRetry: () => {
            setResult({ kind: "loading" });
            setRetry((previous) => previous + 1);
          },
        });
      });
    return () => controller.abort();
  }, [orderId, onSessionExpired, retry]);

  if (result.kind === "success") {
    return (
      <OrderDetailWithStage
        initialOrder={result.order}
        workshopId={workshopId}
        suppressFocus={suppressFocus}
        onBack={onBack}
        onSessionExpired={onSessionExpired}
        onWorkshopChanged={onWorkshopChanged}
        onUnavailable={() => setResult({ kind: "unavailable" })}
      />
    );
  }
  return <OrderDetailView result={result} onBack={onBack} suppressFocus={suppressFocus} />;
}
