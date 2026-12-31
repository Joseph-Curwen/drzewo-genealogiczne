"use client";

import Link from "next/link";
import { Fragment, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useHistoryBackdrop } from "@/components/tree/device-store";
import { placeHistory } from "@/lib/history";
import { displayName } from "@/lib/persons/format";
import { lifeBars } from "@/lib/tree/lifespans";
import type { TreeData } from "@/lib/tree/model";

const SEX_BAR = { M: "border-male", K: "border-female", N: "border-unknown" } as const;
const ROW = 30;
/** Telefon: nazwisko nad paskiem, zawsze przy lewej krawędzi ekranu, więc nigdy nie jest ucięte. */
const PHONE_ROW = 42;
const PHONE_BAR = 12;
const SCALES = [2, 3, 4, 6, 8, 11, 15];
const subscribeResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};

/** Paski życia wg pokoleń z przewijaną (w poziomie i pionie) skalą lat. Kliknięcie paska → osoba na drzewie. */
export function FamilyTimeline({ tree, tabs }: { tree: TreeData; tabs?: ReactNode }) {
  const { generations, undated, min, max } = useMemo(() => lifeBars(tree), [tree]);
  // Telefon: na start drobniejsza skala (więcej lat na ekranie); przyciski przesuwają skalę względem startowej.
  const phone = useSyncExternalStore(subscribeResize, () => window.innerWidth < 640, () => false);
  const [delta, setDelta] = useState(0);
  const scale = Math.min(SCALES.length - 1, Math.max(0, (phone ? 0 : 3) + delta));
  const setScale = (f: (s: number) => number) => setDelta(f(scale) - (phone ? 0 : 3));
  const px = SCALES[scale];
  const width = (max - min) * px;
  const step = px >= 8 ? 10 : px >= 4 ? 20 : 50;
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let y = Math.ceil(min / step) * step; y <= max; y += step) out.push(y);
    return out;
  }, [min, max, step]);
  const nowX = (new Date().getFullYear() - min) * px;
  // Tło historyczne: epoki i wydarzenia pod skalą lat, wydarzenia dodatkowo jako pasy za paskami życia.
  const [history, setHistory] = useHistoryBackdrop();
  const backdrop = useMemo(() => (history ? placeHistory(min, max, px, (label) => label.length * 6.4) : null), [history, min, max, px]);

  if (!generations.length) {
    return <p className="m-4 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">W drzewie nie ma jeszcze osób z datami.</p>;
  }

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2">
        <h1 className="mr-auto text-lg font-semibold tracking-tight">Oś czasu rodziny</h1>
        {tabs}
        <button
          type="button"
          aria-pressed={history}
          onClick={() => setHistory(!history)}
          title="Wojny, powstania i zmiany państwa w tle osi czasu"
          className={`inline-flex h-9 items-center rounded-full border px-3 text-[13px] font-medium ${history ? "border-transparent bg-accent text-on-accent" : "border-border hover:bg-bg"}`}
        >
          Tło historyczne
        </button>
        <span className="text-[12.5px] text-muted">Skala</span>
        <div className="flex gap-1" role="group" aria-label="Skala lat">
          <button type="button" aria-label="Pomniejsz skalę" disabled={scale === 0} onClick={() => setScale((s) => Math.max(0, s - 1))} className="grid h-9 w-9 place-items-center rounded-full border border-border text-lg disabled:opacity-40">
            −
          </button>
          <button type="button" aria-label="Powiększ skalę" disabled={scale === SCALES.length - 1} onClick={() => setScale((s) => Math.min(SCALES.length - 1, s + 1))} className="grid h-9 w-9 place-items-center rounded-full border border-border text-lg disabled:opacity-40">
            +
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
      {/* Wygaszenie prawej krawędzi: znak, że oś przewija się w bok (na telefonie część lat jest poza ekranem). */}
      <div className="pointer-events-none absolute inset-y-0 right-0 z-20 w-8 bg-gradient-to-l from-bg to-transparent" aria-hidden="true" />
      <div className="absolute inset-0 overflow-auto overscroll-contain" data-testid="os-czasu-rodziny" tabIndex={0} aria-label="Paski życia (przewijane)">
        <div className="relative" style={{ width: width + 32 }}>
          {/* Skala lat — przyklejona u góry. */}
          <div className="sticky top-0 z-10 border-b border-border bg-bg/95 backdrop-blur">
            <div className="relative h-7" aria-hidden="true">
              {ticks.map((y) => (
                <span key={y} className="absolute top-1 -translate-x-1/2 text-[11px] text-muted tabular-nums" style={{ left: 16 + (y - min) * px }}>
                  {y}
                </span>
              ))}
            </div>
            {backdrop ? (
              <ul className="relative" style={{ height: 20 + backdrop.lanes * 17 }} aria-label="Tło historyczne" data-testid="tlo-historyczne">
                {backdrop.eras.map((e) => (
                  <li key={e.key} title={`${e.label} (${e.years})`} className="absolute top-0 h-[17px] truncate border-l border-line px-1.5 text-[11px] leading-[17px] font-semibold text-muted" style={{ left: 16 + e.x, width: e.width }}>
                    {e.lane === 0 ? e.label : <span className="sr-only">{e.label}</span>}
                    <span className="sr-only"> ({e.years})</span>
                  </li>
                ))}
                {backdrop.events.map((e) => (
                  <li key={e.key} title={`${e.label} (${e.years})`} className="absolute h-[15px] text-[11px] leading-[15px] whitespace-nowrap" style={{ left: 16 + e.x, top: 19 + (e.lane ?? 0) * 17 }}>
                    <span aria-hidden="true" className="tlo-znak absolute top-0 left-0 h-full rounded-[2px]" style={{ width: e.width }} />
                    <span className={e.lane == null ? "sr-only" : "relative pl-1.5"}>
                      {e.label} <span className="text-muted">{e.years}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {/* Linie dziesięcioleci i „dziś”. */}
          <div className="pointer-events-none absolute inset-x-0 top-7 bottom-0" aria-hidden="true">
            {ticks.map((y) => (
              <span key={y} className="absolute top-0 bottom-0 border-l border-border/70" style={{ left: 16 + (y - min) * px }} />
            ))}
            {backdrop?.events.map((e) => (
              <span key={e.key} className="tlo-okres absolute top-0 bottom-0" style={{ left: 16 + e.x, width: e.width }} />
            ))}
            <span className="absolute top-0 bottom-0 border-l-2 border-accent/60" style={{ left: 16 + nowX }} title="dziś" />
          </div>
          {generations.map((g) => (
            <Fragment key={g.index}>
              <h2 className="sticky left-0 z-[5] w-fit px-4 pt-3 pb-1 text-[12px] font-semibold tracking-wide text-muted uppercase">Pokolenie {g.index}</h2>
              <ul className="relative" style={{ height: g.bars.length * (phone ? PHONE_ROW : ROW) }} aria-label={`Pokolenie ${g.index}`}>
                {g.bars.map((b, i) => (
                  <li key={b.id} className={phone ? "absolute inset-x-0" : "absolute"} style={phone ? { top: i * PHONE_ROW, height: PHONE_ROW } : { top: i * ROW + 3, left: 16 + (b.start - min) * px, height: ROW - 6 }}>
                    <Link
                      href={`/drzewo?osoba=${b.id}`}
                      data-testid="pasek-zycia"
                      aria-label={`${b.name}${b.span ? `, ${b.span}` : ""}`}
                      title={`${b.name}${b.span ? ` (${b.span})` : ""}`}
                      className={`group relative flex h-full whitespace-nowrap ${phone ? "items-start pt-1" : "items-center"}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute ${phone ? "bottom-1 rounded-[5px]" : "inset-y-0 left-0 rounded-[7px]"} border-[1.5px] bg-surface shadow-[var(--shadow-soft)] group-hover:bg-accent-soft ${SEX_BAR[b.sex]} ${
                          b.fuzzyStart ? "pasek-od" : ""
                        } ${b.fuzzyEnd ? "pasek-do" : ""} ${b.living ? "pasek-zyje" : ""}`}
                        style={{ width: Math.max(8, (b.end - b.start) * px), ...(phone ? { left: 16 + (b.start - min) * px, height: PHONE_BAR } : {}) }}
                      />
                      <span className={phone ? "sticky left-4 max-w-[calc(100vw-2.5rem)] truncate text-[13px] leading-[18px]" : "relative px-2 text-[12.5px] leading-none"}>
                        <span className="font-medium">{b.name}</span>
                        <span className="ml-1.5 text-muted">{b.span}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Fragment>
          ))}
          {undated.length ? (
            <div className="sticky left-0 w-fit max-w-[calc(100vw-2rem)] px-4 pt-4 pb-6 text-[13px] text-muted">
              Bez dat (nie pokazano):{" "}
              {undated.map((p, i) => (
                <Fragment key={p.id}>
                  {i ? ", " : ""}
                  <Link href={`/drzewo?osoba=${p.id}`} className="text-accent underline underline-offset-2">
                    {displayName(p)}
                  </Link>
                </Fragment>
              ))}
            </div>
          ) : (
            <div className="h-6" />
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
