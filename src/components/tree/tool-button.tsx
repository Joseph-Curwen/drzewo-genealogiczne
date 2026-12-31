import type { ReactNode } from "react";

/** Kwadratowy przycisk widoku (powiększanie, „całe drzewo”) — drzewo i wachlarz. */
export function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-11 w-11 place-items-center rounded-[var(--radius-card)] border border-border bg-surface text-lg text-fg shadow-[var(--shadow-soft)] hover:bg-bg"
    >
      {children}
    </button>
  );
}
