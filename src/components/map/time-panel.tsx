"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EVENT_LABEL } from "@/lib/labels";
import type { MapEvent, MapSpot } from "@/lib/map/model";
import { stayIn, type Stays } from "@/lib/map/time";
import { plural } from "@/lib/persons/format";

const eventTitle = (e: MapEvent) => (e.type === "inne" ? (e.customLabel ?? "inne zdarzenie") : (EVENT_LABEL[e.type] ?? e.type)).toLowerCase();
const FIRST = 30;

/** Suwak lat na mapie: rok, krok w obie strony i odtwarzanie (rok co 120 ms; zatrzymuje się na końcu). */
export function YearSlider({ year, min, max, onChange }: { year: number; min: number; max: number; onChange: (year: number) => void }) {
  const [playing, setPlaying] = useState(false);
  const current = useRef(year);
  useEffect(() => {
    current.current = year;
  });
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (current.current >= max) setPlaying(false);
      else onChange(current.current + 1);
    }, 120);
    return () => window.clearInterval(timer);
  }, [playing, max, onChange]);
  const step = (by: number) => {
    setPlaying(false);
    onChange(Math.min(max, Math.max(min, year + by)));
  };
  const ROUND = "grid h-10 w-10 shrink-0 place-items-center rounded-full text-base";
  const BTN = `${ROUND} border border-border bg-surface hover:bg-bg disabled:opacity-40`;
  return (
    <div
      data-testid="suwak-lat"
      className="absolute inset-x-3 bottom-7 z-10 mx-auto flex max-w-xl items-center gap-2 rounded-[var(--radius-card)] border border-border bg-surface/95 px-3 py-2 shadow-[var(--shadow-card)] backdrop-blur"
    >
      <button
        type="button"
        className={`${ROUND} bg-accent text-[13px] text-on-accent`}
        aria-label={playing ? "Zatrzymaj" : "Odtwórz kolejne lata"}
        title={playing ? "Zatrzymaj" : "Odtwórz kolejne lata"}
        onClick={() => {
          if (!playing && year >= max) onChange(min);
          setPlaying((v) => !v);
        }}
      >
        <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
      </button>
      <button type="button" className={`${BTN} max-sm:hidden`} aria-label="Rok wcześniej" disabled={year <= min} onClick={() => step(-1)}>
        <span aria-hidden="true">‹</span>
      </button>
      <output className="w-12 shrink-0 text-center text-lg font-semibold tabular-nums" data-testid="rok-mapy" aria-live="off">
        {year}
      </output>
      <button type="button" className={`${BTN} max-sm:hidden`} aria-label="Rok później" disabled={year >= max} onClick={() => step(1)}>
        <span aria-hidden="true">›</span>
      </button>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={year}
        aria-label="Rok"
        onChange={(e) => {
          setPlaying(false);
          onChange(Number(e.target.value));
        }}
        className="suwak h-10 min-w-0 flex-1"
      />
    </div>
  );
}

type Info = { name: (id: string) => string; age: (id: string, year: number) => string; kin: (id: string) => string | null };

/** Panel mapy w czasie: ile osób i miejsc w wybranym roku, lista miejsc, a po wybraniu pinezki — kto tam wtedy był. */
export function TimePanel({ year, spots, selected, stays, onPick, ...info }: { year: number; spots: MapSpot[]; selected: MapSpot[]; stays: Stays; onPick: (spot: MapSpot) => void } & Info) {
  const people = spots.reduce((n, s) => n + s.events.length, 0);
  const sorted = [...spots].sort((a, b) => b.events.length - a.events.length || a.name.localeCompare(b.name, "pl"));
  return (
    <div data-testid="mapa-czas">
      <p className="text-sm">
        <strong className="font-semibold">Rok {year}:</strong>{" "}
        {people ? (
          <>
            {people} {plural(people, "osoba", "osoby", "osób")} w {spots.length} {plural(spots.length, "miejscu", "miejscach", "miejscach")}.
          </>
        ) : (
          "o nikim nie wiemy, gdzie wtedy był."
        )}
      </p>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
        Każda osoba stoi w ostatnim znanym miejscu: tam, gdzie się urodziła, wzięła ślub, zamieszkała albo zmarła. Linie to przeprowadzki do tego roku, wyraźniejsze z ostatnich
        10 lat.
      </p>
      {selected.length ? (
        selected.map((s) => <SpotPeople key={s.key} spot={s} year={year} stays={stays} {...info} />)
      ) : sorted.length ? (
        <ul className="mt-3 space-y-1" aria-label={`Miejsca w roku ${year}`}>
          {sorted.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={() => onPick(s)} className="flex min-h-10 w-full items-center gap-2 rounded-[10px] border border-border px-3 py-1.5 text-left hover:bg-bg">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
                <span className="shrink-0 text-[12.5px] text-muted">
                  {s.events.length} {plural(s.events.length, "osoba", "osoby", "osób")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SpotPeople({ spot, year, stays, name, age, kin }: { spot: MapSpot; year: number; stays: Stays } & Info) {
  const [all, setAll] = useState(false);
  const rows = spot.events
    .map((e) => ({ id: e.personIds[0], stay: stayIn(stays, e.personIds[0], year) }))
    .sort((a, b) => name(a.id).localeCompare(name(b.id), "pl"));
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <section className="mt-3 border-t border-border pt-3" aria-label={spot.name}>
      <h2 className="text-base leading-snug font-semibold">{spot.name}</h2>
      <p className="text-[12.5px] text-muted">
        W roku {year}: {rows.length} {plural(rows.length, "osoba", "osoby", "osób")}
      </p>
      <ul className="mt-2 space-y-1.5">
        {shown.map(({ id, stay }) => (
          <li key={id} data-testid="osoba-w-miejscu" className="rounded-[10px] border border-border px-3 py-2">
            <Link href={`/drzewo?osoba=${id}`} className="font-medium underline decoration-border underline-offset-2 hover:decoration-accent">
              {name(id)}
            </Link>
            {kin(id) ? <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px]">{kin(id)}</span> : null}
            <p className="text-[12.5px] text-muted">
              {[age(id, year), stay ? `tu od ${stay.from} (${eventTitle(stay.event)})` : null].filter(Boolean).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-[13px] text-accent underline underline-offset-2">
          Pokaż wszystkich ({rows.length})
        </button>
      ) : null}
    </section>
  );
}
