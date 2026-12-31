"use client";

import { useEffect, useState } from "react";

/**
 * „Wyślij link”: na telefonie systemowe okno udostępniania, gdzie indziej kopia do schowka. `href` — adres względny
 * albo funkcja, która go zbuduje w chwili kliknięcia. Bez tekstu z bazy w linku poza identyfikatorami.
 */
export function ShareLink({ href, title, label, className, testId }: { href: string | (() => string); title: string; label: string; className?: string; testId?: string }) {
  const [state, setState] = useState<"" | "ok" | "err">("");
  useEffect(() => {
    if (!state) return;
    const t = window.setTimeout(() => setState(""), 2600);
    return () => window.clearTimeout(t);
  }, [state]);
  const send = async () => {
    const url = new URL(typeof href === "function" ? href() : href, window.location.origin).href;
    // Okno udostępniania tylko na urządzeniach dotykowych: na komputerze bywa puste albo myli.
    if (typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // ktoś zamknął okno
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setState("ok");
    } catch {
      setState("err");
    }
  };
  return (
    <button type="button" onClick={() => void send()} className={className} data-testid={testId} data-link={state === "ok" ? "skopiowany" : undefined}>
      <span aria-live="polite">{state === "ok" ? "Skopiowano link ✓" : state === "err" ? "Nie udało się skopiować" : label}</span>
    </button>
  );
}
