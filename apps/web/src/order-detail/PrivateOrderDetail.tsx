import type { OrderDetail } from "@roda/shared";
import { useEffect, useState } from "react";
import { ApiError, getOrderDetail } from "../lib/api";
import { type DetailResult, OrderDetailView } from "./OrderDetailView";

interface PrivateOrderDetailProps {
  orderId: OrderDetail["id"];
  onBack: () => void;
  onSessionExpired: () => void;
}

export function PrivateOrderDetail({ orderId, onBack, onSessionExpired }: PrivateOrderDetailProps) {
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

  return <OrderDetailView result={result} onBack={onBack} />;
}
