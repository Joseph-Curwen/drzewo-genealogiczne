"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ParentRole } from "@/lib/persons/note";

const R = 6;
const LENGTH = 2 * Math.PI * R;
const GAP = 8;

/**
 * Pewność pokrewieństwa: pierścień wypełniony do `percent` i liczba. Wyjaśnienie po najechaniu myszką, na telefonie po
 * stuknięciu, z klawiatury po przejściu na pole. Dymek w <body>, bo karta osoby przewija się i przycina zawartość.
 */
export function KinshipCertainty({ role, percent }: { role: ParentRole; percent: number }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open || !button.current || !tip.current) return;
    const b = button.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const left = Math.max(GAP, Math.min(b.left + b.width / 2 - t.width / 2, window.innerWidth - t.width - GAP));
    const above = b.top - t.height - GAP;
    tip.current.style.left = `${left}px`;
    tip.current.style.top = `${above >= GAP ? above : b.bottom + GAP}px`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (e: PointerEvent) => !button.current?.contains(e.target as Node) && close();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("pointerdown", outside, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        data-testid="pewnosc"
        aria-label={`Pewność pokrewieństwa: ${percent}%`}
        aria-describedby={open ? id : undefined}
        onPointerDown={(e) => {
          touch.current = e.pointerType === "touch";
        }}
        onPointerEnter={(e) => e.pointerType !== "touch" && setOpen(true)}
        onPointerLeave={(e) => e.pointerType !== "touch" && setOpen(false)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((v) => (touch.current ? !v : true))}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !open) return;
          e.stopPropagation();
          setOpen(false);
        }}
        // Niewidoczne pole dotyku wokół małej plakietki.
        className="relative inline-flex min-h-6 shrink-0 cursor-help items-center gap-1 rounded-full bg-accent-soft pr-2 pl-1 text-[12px] font-medium tabular-nums pointer-coarse:before:absolute pointer-coarse:before:-inset-2 pointer-coarse:before:content-['']"
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" strokeWidth="3" className="-rotate-90 text-accent" aria-hidden="true">
          <circle cx="8" cy="8" r={R} stroke="currentColor" opacity="0.25" />
          <circle cx="8" cy="8" r={R} stroke="currentColor" strokeDasharray={`${(LENGTH * percent) / 100} ${LENGTH}`} />
        </svg>
        {percent}%
      </button>
      {open
        ? createPortal(
            <div
              ref={tip}
              id={id}
              role="tooltip"
              data-testid="pewnosc-opis"
              className="anim-pojaw pointer-events-none fixed z-50 w-max max-w-[260px] rounded-[10px] bg-fg px-3 py-2 text-pretty text-[13px] leading-snug text-bg shadow-[var(--shadow-card)]"
            >
              <p className="font-semibold">Pewność pokrewieństwa: {percent}%</p>
              <p className="opacity-80">Na tyle jesteśmy pewni, że to {role} tej osoby.</p>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
