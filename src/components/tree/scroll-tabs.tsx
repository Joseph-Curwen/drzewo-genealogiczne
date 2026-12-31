"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Poziomy pasek zakładek, który da się przewinąć każdym sposobem: palcem, kółkiem myszy (pionowe kółko
 * przewija w bok), strzałkami „‹ ›” po bokach (widoczne tylko, gdy coś jest schowane) — a wybrana
 * zakładka sama wjeżdża w pole widzenia.
 */
export function ScrollTabs({ label, activeKey, children }: { label: string; activeKey: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    // Kółko myszy: pionowy ruch przewija pasek w bok (natywnie tylko Shift + kółko).
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      const next = Math.max(0, Math.min(max, el.scrollLeft + e.deltaY));
      if (next === el.scrollLeft) return;
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("scroll", update);
    };
  }, [update]);

  // Wybrana zakładka zawsze cała widoczna (także po przełączeniu z innej osoby / w tryb edycji).
  useEffect(() => {
    const el = ref.current;
    const tab = el?.querySelector<HTMLElement>(`[data-tab="${activeKey}"]`);
    if (!el || !tab) return;
    const pad = 32;
    if (tab.offsetLeft < el.scrollLeft + pad) el.scrollLeft = Math.max(0, tab.offsetLeft - pad);
    else if (tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth - pad)
      el.scrollLeft = tab.offsetLeft + tab.offsetWidth - el.clientWidth + pad;
    update();
  }, [activeKey, update]);

  const scrollBy = (dir: -1 | 1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.6), behavior: "smooth" });
  };

  const arrow = "absolute top-0 bottom-px z-10 flex w-10 items-center text-lg leading-none text-muted hover:text-fg";
  return (
    <div className="relative mt-3 shrink-0 border-b border-border">
      <div ref={ref} role="tablist" aria-label={label} className="relative flex gap-1 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      {edges.left ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Przewiń zakładki w lewo"
          onClick={() => scrollBy(-1)}
          className={`${arrow} left-0 justify-start bg-linear-to-r from-surface from-55% to-transparent pl-2`}
        >
          ‹
        </button>
      ) : null}
      {edges.right ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Przewiń zakładki w prawo"
          data-testid="zakladki-dalej"
          onClick={() => scrollBy(1)}
          className={`${arrow} right-0 justify-end bg-linear-to-l from-surface from-55% to-transparent pr-2`}
        >
          ›
        </button>
      ) : null}
    </div>
  );
}
