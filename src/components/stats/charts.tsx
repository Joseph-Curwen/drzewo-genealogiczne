import Link from "next/link";
import type { ReactNode } from "react";
import type { Bar } from "@/lib/stats";

/*
  Wykresy „Rodziny w liczbach”: sam HTML i CSS (bez biblioteki). Jedna seria = jeden kolor (akcent); wartość stoi przy
  końcu słupka, a pełny opis pokazuje się po najechaniu, fokusie albo stuknięciu. Tekst zawsze w kolorach tekstu.
*/

const TIP =
  "pointer-events-none absolute z-20 hidden w-max max-w-[15rem] rounded-[9px] bg-fg px-2.5 py-1.5 text-[12.5px] leading-snug text-bg shadow-[var(--shadow-card)] group-hover:block group-focus-visible:block group-focus-within:block";

const fmt = (v: number) => v.toLocaleString("pl-PL", { maximumFractionDigits: 1 });

function Row({ href, label, children }: { href?: string; label: string; children: ReactNode }) {
  const cls = "group relative grid min-h-8 grid-cols-[minmax(5.5rem,34%)_minmax(0,1fr)] items-center gap-2 rounded-[8px] px-1.5 outline-offset-2 hover:bg-bg";
  return href ? (
    <Link href={href} aria-label={label} className={cls}>
      {children}
    </Link>
  ) : (
    <div tabIndex={0} aria-label={label} className={cls}>
      {children}
    </div>
  );
}

/** Słupki poziome: nazwa, słupek od wspólnej linii, wartość przy końcu. `tip` — pełne zdanie do dymka i czytnika ekranu. */
export function HBars({ bars, tip, value = (b) => fmt(b.value), empty = "brak danych" }: { bars: Bar[]; tip: (b: Bar) => string; value?: (b: Bar) => string; empty?: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="space-y-0.5" data-testid="slupki">
      {bars.map((b) => {
        const none = b.n === 0;
        return (
          <li key={b.label}>
            <Row href={b.href} label={none ? `${b.label}: ${empty}` : tip(b)}>
              <span className="truncate text-[13px]">{b.label}</span>
              <span className="flex min-w-0 items-center gap-2">
                {none ? (
                  <span className="text-[12.5px] text-muted">{empty}</span>
                ) : (
                  <>
                    <span aria-hidden="true" className="h-3.5 min-w-[3px] rounded-r-[4px] bg-accent" style={{ width: `calc((100% - 5.5rem) * ${b.value / max})` }} />
                    <span className="shrink-0 text-[13px] font-semibold whitespace-nowrap tabular-nums">{value(b)}</span>
                  </>
                )}
              </span>
              {none ? null : (
                <span role="tooltip" className={`${TIP} top-full left-[38%] mt-0.5`}>
                  {tip(b)}
                </span>
              )}
            </Row>
          </li>
        );
      })}
    </ul>
  );
}

/** Słupki pionowe (kolejność ma znaczenie: miesiące, liczba dzieci): wartość na szczycie, podpis pod spodem. */
export function Columns({ bars, tip, short }: { bars: Bar[]; tip: (b: Bar) => string; /** Krótki podpis pod słupkiem (domyślnie cała nazwa). */ short?: (b: Bar) => string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="flex h-44 items-stretch gap-0.5 border-b border-border" data-testid="kolumny">
      {bars.map((b) => (
        <li key={b.label} tabIndex={0} aria-label={tip(b)} className="group relative flex min-w-0 flex-1 flex-col items-center justify-end rounded-t-[8px] outline-offset-2 hover:bg-bg">
          <span className="text-[12px] font-semibold tabular-nums">{b.value ? fmt(b.value) : ""}</span>
          <span aria-hidden="true" className="w-[min(24px,70%)] rounded-t-[4px] bg-accent" style={{ height: `${(b.value / max) * 78}%`, minHeight: b.value ? 3 : 0 }} />
          <span className="absolute top-full mt-1 max-w-full truncate text-[11.5px] text-muted">{short ? short(b) : b.label}</span>
          <span role="tooltip" className={`${TIP} bottom-full left-1/2 mb-1 -translate-x-1/2`}>
            {tip(b)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ramka jednego zestawienia: tytuł, jedno zdanie wyjaśnienia, wykres. */
export function StatCard({ title, note, children, wide = false }: { title: string; note?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)] ${wide ? "lg:col-span-2" : ""}`}>
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {note ? <p className="mt-0.5 mb-3 text-[12.5px] leading-relaxed text-muted">{note}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}
