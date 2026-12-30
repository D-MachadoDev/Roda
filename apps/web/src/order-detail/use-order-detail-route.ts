import type { OrderDetail } from "@roda/shared";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type OrderId = OrderDetail["id"];

interface ListOrigin {
  orderId: OrderId;
  workshopId: string;
  scrollX: number;
  scrollY: number;
}

function readOrderId(): OrderId | null {
  return /^\/ordenes\/([\w-]+)\/?$/.exec(window.location.pathname)?.[1] ?? null;
}

function readListOrigin(): ListOrigin | null {
  const origin = (window.history.state as { orderListOrigin?: ListOrigin } | null)?.orderListOrigin;
  return origin && origin.orderId === readOrderId() ? origin : null;
}

export function useOrderDetailRoute(workshopId: string | null, resultsReady: boolean) {
  const [orderId, setOrderId] = useState(readOrderId);
  const focusResultsOnReturn = useRef(false);
  const listOrigin = useRef<ListOrigin | null>(null);

  useEffect(() => {
    listOrigin.current = readListOrigin();
    function followHistory() {
      const nextOrderId = readOrderId();
      if (nextOrderId) listOrigin.current = readListOrigin();
      setOrderId(nextOrderId);
    }
    window.addEventListener("popstate", followHistory);
    return () => window.removeEventListener("popstate", followHistory);
  }, []);

  useLayoutEffect(() => {
    const origin = listOrigin.current;
    if (orderId || !workshopId || !resultsReady) return;
    if (focusResultsOnReturn.current) {
      focusResultsOnReturn.current = false;
      document.querySelector<HTMLElement>(".orders-results")?.focus();
      return;
    }
    if (!origin) return;
    listOrigin.current = null;
    if (origin.workshopId !== workshopId) return;
    const button = document.querySelector<HTMLButtonElement>(
      `button[data-order-id="${CSS.escape(origin.orderId)}"]`,
    );
    const target = button ?? document.querySelector<HTMLElement>(".orders-results");
    target?.focus({ preventScroll: true });
    window.scrollTo(origin.scrollX, origin.scrollY);
  }, [orderId, resultsReady, workshopId]);

  function openOrder(id: OrderId) {
    if (!workshopId) return;
    listOrigin.current = {
      orderId: id,
      workshopId,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    };
    window.history.pushState(
      { orderListOrigin: listOrigin.current, ordersWorkshopId: workshopId },
      "",
      `/ordenes/${encodeURIComponent(id)}${window.location.search}`,
    );
    setOrderId(id);
    window.scrollTo(0, 0);
  }

  function backToList() {
    if (readListOrigin()?.workshopId === workshopId) {
      window.history.back();
      return;
    }
    listOrigin.current = null;
    focusResultsOnReturn.current = true;
    window.history.replaceState({ ordersWorkshopId: workshopId }, "", `/${window.location.search}`);
    setOrderId(null);
  }

  const discardOrderRoute = useCallback(() => {
    listOrigin.current = null;
    focusResultsOnReturn.current = false;
    window.history.replaceState(null, "", "/");
    setOrderId(null);
  }, []);

  return { orderId, openOrder, backToList, discardOrderRoute };
}
