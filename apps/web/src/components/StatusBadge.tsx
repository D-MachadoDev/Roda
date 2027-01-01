import { ORDER_STATUS_META, type OrderStatus } from "@roda/shared";

export interface StatusBadgeProps {
  status: OrderStatus;
  label?: string;
}

/**
 * Shape glyph unique to each order stage so status remains distinguishable
 * in grayscale / color-vision deficiency (WCAG 2.2 SC 1.4.1).
 */
export function StatusGlyph({ status }: { status: OrderStatus }) {
  switch (status) {
    case "received":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle cx="6" cy="6" r="4.25" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    case "diagnosing":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle cx="6" cy="6" r="4.25" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="6" cy="6" r="1.8" fill="currentColor" />
        </svg>
      );
    case "awaiting_approval":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M6 1.25 10.75 6 6 10.75 1.25 6Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "in_repair":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect
            x="1.75"
            y="1.75"
            width="8.5"
            height="8.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect x="3.5" y="3.5" width="3" height="5" rx="0.5" fill="currentColor" />
        </svg>
      );
    case "ready":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect x="1.25" y="1.25" width="9.5" height="9.5" rx="2" fill="currentColor" />
          <path
            d="M3.5 6.2 5.2 7.9 8.6 4.4"
            stroke="var(--ot-success-bg)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "delivered":
      return (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect
            x="1.75"
            y="1.75"
            width="8.5"
            height="8.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray="2 1.8"
          />
          <path d="M4 6h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function StatusBadge({ status, label }: StatusBadgeProps) {
  const { label: defaultLabel, tone } = ORDER_STATUS_META[status];

  return (
    <span className="ot-status" data-tone={tone}>
      <StatusGlyph status={status} />
      <span>{label ?? defaultLabel}</span>
    </span>
  );
}
