"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TOUR_COOKIE, TOUR_URL } from "@/lib/app";
import { TOUR } from "@/lib/tour/tour";
import { TourPicture } from "./pictures";

/** Od tej chwili samouczek nie otwiera się sam: od razu w przeglądarce (dla następnej strony) i na stałe z serwera. */
function markTourSeen() {
  document.cookie = `${TOUR_COOKIE}=1; path=/; max-age=604800; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? "";
  void fetch("/api/samouczek", { method: "POST", keepalive: true, headers: { "x-csrf-token": token } }).catch(() => {});
}

export function TourView() {
  // Widziany dopiero, gdy ktoś stąd gdzieś przejdzie (kafel, „Przejdź do drzewa”, menu) — nie po przypadkowym zamknięciu strony.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("a[href]")) markTourSeen();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, []);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Co tu można zobaczyć?</h1>
          <p className="mt-1 text-[15px] text-muted">Wybierz, co chcesz zobaczyć. Otworzy się od razu na gotowym przykładzie.</p>
        </div>
        <Link href="/drzewo" prefetch={false} className="inline-flex h-11 items-center rounded-full border border-border bg-surface px-5 text-sm font-medium hover:bg-bg">
          Przejdź do drzewa
        </Link>
      </div>
      <ol className="mt-4 grid gap-3 sm:mt-6 sm:grid-cols-2 sm:gap-4 lg:grid-cols-6" data-testid="kafle">
        {TOUR.map((step, i) => (
          <li key={step.key} className={i < 2 ? "lg:col-span-3" : `lg:col-span-2 ${i === 4 ? "sm:max-lg:col-span-2" : ""}`}>
            <Tile step={step} order={i} />
          </li>
        ))}
      </ol>
    </>
  );
}

function Tile({ step, order }: { step: (typeof TOUR)[number]; order: number }) {
  // Animacja gra raz po wejściu (kafel po kaflu) i jeszcze raz po najechaniu myszą.
  const [played, setPlayed] = useState(0);
  return (
    <Link
      href={`${TOUR_URL}/${step.key}`}
      prefetch={false}
      data-testid={`kafel-${step.key}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setPlayed((n) => n + 1);
      }}
      className="group grid h-full grid-cols-[7.5rem_1fr] overflow-hidden rounded-[var(--radius-sheet)] border border-border bg-surface shadow-[var(--shadow-soft)] transition-shadow hover:shadow-[var(--shadow-card)] sm:flex sm:flex-col"
    >
      <span className="grid place-items-center bg-accent-soft/60 sm:h-44 sm:py-3">
        <TourPicture key={played} name={step.key} delay={played ? 0 : order * 350} />
      </span>
      <span className="flex flex-1 flex-col p-3.5 sm:p-5">
        <span className="text-[17px] leading-tight font-semibold sm:text-lg">{step.title}</span>
        <span className="mt-1 flex-1 text-[13.5px] leading-snug text-muted sm:text-[15px]">{step.text}</span>
        <span className="mt-2.5 inline-flex h-9 w-fit items-center rounded-full bg-accent px-4 text-[13px] font-medium text-on-accent sm:mt-4 sm:h-10 sm:text-sm">
          Pokaż<span aria-hidden="true">&nbsp;›</span>
        </span>
      </span>
    </Link>
  );
}
