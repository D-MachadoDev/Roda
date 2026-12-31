import { type ChangeEvent, useState } from "react";
import { readThemePreference, setThemePreference, type ThemePreference } from "../lib/theme";

export interface ThemeToggleProps {
  variant?: "header" | "surface";
  className?: string;
}

export function ThemeToggle({ variant = "surface", className = "" }: ThemeToggleProps) {
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference());

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = event.target.value as ThemePreference;
    setPreference(next);
    setThemePreference(next);
  }

  const selectClass =
    variant === "header"
      ? "min-h-11 rounded-md border border-[var(--ot-header-rule)] bg-[var(--ot-header-deep)] px-2.5 py-1.5 text-base font-semibold text-[var(--ot-on-header)] hover:border-[var(--ot-header-mark)] focus-visible:outline-[var(--ot-header-mark)] sm:text-[13px]"
      : "min-h-11 rounded-md border border-ot-rule bg-ot-paper px-2.5 py-1.5 text-base font-semibold text-ot-secondary hover:border-ot-control hover:text-ot-ink sm:text-[13px]";

  return (
    <select
      aria-label="Tema"
      value={preference}
      onChange={handleChange}
      className={`${selectClass} ${className}`.trim()}
    >
      <option value="system">Sistema</option>
      <option value="light">Claro</option>
      <option value="dark">Oscuro</option>
    </select>
  );
}
