"use client";

import { useState } from "react";

export const TEXT_COOKIE = "litery";

/**
 * „Większe litery”: tekst na stronie większy o 15% (karty osób, opowieści, listy, okna). Drzewo ma własne przybliżanie,
 * a pasek górny zostaje bez zmian — inaczej nie zmieściłby się w jednym wierszu. Wybór w ciasteczku (bez śledzenia),
 * więc serwer od razu wysyła stronę z właściwą wielkością; reguły w `globals.css` (`html[data-litery="duze"]`).
 *
 * `variant="row"`: wiersz w menu na telefonie; domyślnie okrągły przycisk „Aa” w pasku górnym.
 */
export function TextSizeToggle({ initial, variant = "icon" }: { initial: boolean; variant?: "icon" | "row" }) {
  const [large, setLarge] = useState(initial);
  const change = () => {
    const next = !large;
    setLarge(next);
    if (next) document.documentElement.dataset.litery = "duze";
    else delete document.documentElement.dataset.litery;
    document.cookie = `${TEXT_COOKIE}=${next ? "duze" : ""}; path=/; max-age=${next ? 31536000 : 0}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  };
  const label = large ? "Większe litery: włączone. Wróć do zwykłych" : "Większe litery";
  if (variant === "row") {
    return (
      <button type="button" onClick={change} aria-pressed={large} aria-label={label} data-testid="litery" className="flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-left font-medium hover:bg-bg">
        <span aria-hidden="true" className="w-[18px] text-center text-[13px] font-semibold text-muted">
          Aa
        </span>
        <span>{large ? "Zwykłe litery" : "Większe litery"}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={change}
      aria-pressed={large}
      aria-label={label}
      title={large ? "Wróć do zwykłych liter" : "Większe litery"}
      data-testid="litery"
      className={`grid h-10 w-10 place-items-center rounded-full border text-[13px] font-semibold transition-colors ${large ? "border-transparent bg-accent text-on-accent" : "border-border text-muted hover:bg-bg hover:text-fg"}`}
    >
      <span aria-hidden="true">Aa</span>
    </button>
  );
}
