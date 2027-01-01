import { useSyncExternalStore } from "react";

const desktop = "(min-width: 64rem)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(desktop);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

// Keep keyboard traversal and the visible review in the same sequence.
export function useSideReview() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(desktop).matches,
    () => false,
  );
}

export function SectionJump({ target, label }: { target: string; label: string }) {
  return (
    <button
      type="button"
      className="ot-jump"
      aria-controls={target}
      onClick={() => {
        const section = document.getElementById(target);
        section?.focus({ preventScroll: true });
        section?.scrollIntoView({ block: "start" });
      }}
    >
      {label}
    </button>
  );
}
