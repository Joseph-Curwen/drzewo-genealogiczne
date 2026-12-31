"use client";

import { useState } from "react";

export type ThemeChoice = "system" | "jasny" | "ciemny";
export const THEME_COOKIE = "motyw";

const LABEL: Record<ThemeChoice, string> = { system: "automatyczny (jak w systemie)", jasny: "dzienny", ciemny: "nocny" };

/** Co widać teraz: wybór z ciasteczka, a przy „automatycznym” — ustawienie systemu. */
function effective(theme: ThemeChoice): "jasny" | "ciemny" {
  if (theme !== "system") return theme;
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "ciemny" : "jasny";
}

/**
 * Motyw: prosty przełącznik dzienny ↔ nocny — każde kliknięcie od razu zmienia wygląd (wcześniejszy trzeci stan
 * „automatyczny” sprawiał, że pierwsze kliknięcie często nic nie zmieniało). Dopóki nikt nie kliknął, obowiązuje
 * ustawienie systemu. Wybór zapisany w ciasteczku (bez śledzenia), dzięki czemu serwer od razu renderuje właściwe
 * kolory — bez mignięcia przy wczytywaniu.
 *
 * `variant="row"`: szeroki wiersz z podpisem (w menu na telefonie); domyślnie okrągły przycisk w pasku górnym.
 */
export function ThemeToggle({ initial, variant = "icon" }: { initial: ThemeChoice; variant?: "icon" | "row" }) {
  const [theme, setTheme] = useState<ThemeChoice>(initial);
  const change = () => {
    const next = effective(theme) === "ciemny" ? "jasny" : "ciemny";
    setTheme(next);
    document.documentElement.dataset.theme = next === "ciemny" ? "dark" : "light";
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  };
  const icon =
    theme === "ciemny" ? (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
    ) : theme === "jasny" ? (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    ) : (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" />
      </svg>
    );
  if (variant === "row") {
    return (
      <button
        type="button"
        onClick={change}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-left font-medium hover:bg-bg"
        aria-label={`Motyw: ${LABEL[theme]}. Zmień motyw`}
        data-motyw={theme}
      >
        <span className="text-muted">{icon}</span>
        <span>Motyw dzienny / nocny</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={change}
      className="grid h-10 w-10 place-items-center rounded-full border border-border text-muted transition-colors hover:bg-bg hover:text-fg"
      aria-label={`Motyw: ${LABEL[theme]}. Zmień motyw`}
      title="Zmień motyw: dzienny / nocny"
      data-motyw={theme}
    >
      {icon}
    </button>
  );
}
