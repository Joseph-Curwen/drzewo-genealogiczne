import Link from "next/link";
import type { ReactNode } from "react";

/** Przełącznik widoku drzewa: całe drzewo ↔ wachlarz przodków ↔ wykres potomków (wybrana osoba przechodzi razem z widokiem). */
export function ViewSwitch({ current, personId, children }: { current: "drzewo" | "wachlarz" | "potomkowie"; personId: string | null; children?: ReactNode }) {
  const query = personId ? `?osoba=${personId}` : "";
  return (
    <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
      <nav
        aria-label="Widok drzewa"
        data-testid="przelacznik-widoku"
        className="flex gap-0.5 rounded-full border border-border bg-surface p-1 text-[13px] font-medium shadow-[var(--shadow-soft)]"
      >
        {(
          [
            ["drzewo", "Drzewo"],
            ["wachlarz", "Wachlarz"],
            ["potomkowie", "Potomkowie"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={`/${key}${query}`}
            aria-current={key === current ? "page" : undefined}
            className={`inline-flex h-9 items-center rounded-full px-3.5 max-sm:px-2.5 pointer-coarse:h-10 ${key === current ? "bg-accent text-on-accent" : "hover:bg-bg"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
