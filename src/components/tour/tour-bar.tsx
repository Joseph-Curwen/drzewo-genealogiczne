"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { TOUR_URL } from "@/lib/app";
import { isTourKey, TOUR } from "@/lib/tour/tour";

const LINK = "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap pointer-coarse:h-10";

/** Pasek pod menu na stronach otwartych z samouczka (`?pokaz=`): co widać i przejście do następnej możliwości. */
export function TourBar() {
  const key = useSearchParams().get("pokaz");
  const pathname = usePathname();
  const [closed, setClosed] = useState<string | null>(null);
  const i = TOUR.findIndex((t) => t.key === key);
  if (!isTourKey(key) || pathname.startsWith(TOUR_URL) || closed === key) return null;
  const step = TOUR[i]!;
  const next = TOUR[i + 1];
  return (
    <section aria-label="Co tu można zobaczyć?" data-testid="pasek-samouczka" className="border-b border-border bg-accent-soft">
      <div className="mx-auto flex max-w-[104rem] items-center gap-x-4 gap-y-2 px-4 py-2 max-md:flex-wrap">
        <p className="min-w-0 flex-1 text-[13.5px] leading-snug max-md:basis-[80%] sm:text-sm">
          <strong className="font-semibold">{step.title}.</strong> {step.bar}
        </p>
        <button
          type="button"
          onClick={() => setClosed(key)}
          aria-label="Zamknij podpowiedź"
          title="Zamknij podpowiedź"
          className="grid h-9 w-9 shrink-0 place-items-center self-start rounded-full text-lg leading-none text-muted hover:bg-surface md:order-3 md:self-center"
        >
          <span aria-hidden="true">×</span>
        </button>
        <div className="flex items-center gap-2 max-md:w-full max-md:justify-between">
          <Link href={TOUR_URL} className={`${LINK} border border-border bg-surface hover:bg-bg`}>
            <span aria-hidden="true">‹&nbsp;</span>Wszystkie możliwości
          </Link>
          <Link href={next ? `${TOUR_URL}/${next.key}` : "/drzewo"} prefetch={false} className={`${LINK} bg-accent text-on-accent`}>
            {next ? "Następna" : "Przejdź do drzewa"}
            <span aria-hidden="true">&nbsp;›</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
