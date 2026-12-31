"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useState } from "react";
import type { PlaceHit } from "@/app/api/miejsca/route";
import type { ChangeInput } from "@/lib/changes";
import { PLACE_KIND_LABEL } from "@/lib/labels";
import { apiGet, newId } from "./api";
import { btn, fieldClass, Label, SelectField } from "./fields";

const MapPicker = dynamic(() => import("./map-picker").then((m) => m.MapPicker), {
  ssr: false,
  loading: () => <div className="grid h-56 place-items-center rounded-[12px] border border-border text-sm text-muted">Wczytywanie mapy…</div>,
});

type PlaceKind = keyof typeof PLACE_KIND_LABEL;

export type PlaceValue = {
  id: string | null;
  name: string;
  kind: PlaceKind;
  lat: number | null;
  lng: number | null;
  /** Nowe miejsce (utworzone przy zapisie formularza). */
  isNew: boolean;
  /** Zmienione współrzędne istniejącego miejsca. */
  moved: boolean;
};

export const NO_PLACE: PlaceValue = { id: null, name: "", kind: "miejscowosc", lat: null, lng: null, isNew: false, moved: false };

export function placeFrom(id: string | null, name: string | null): PlaceValue {
  return id ? { ...NO_PLACE, id, name: name ?? "" } : { ...NO_PLACE };
}

/** Zmiany do zapisania razem z formularzem (nowe miejsce / nowe współrzędne) + identyfikator miejsca do zdarzenia. */
export function placeChanges(p: PlaceValue): { placeId: string | null; changes: ChangeInput[] } {
  if (!p.name.trim() && !p.id) return { placeId: null, changes: [] };
  if (p.isNew || !p.id) {
    const id = newId();
    return { placeId: id, changes: [{ op: "create", entity: "place", id, data: { name: p.name.trim(), kind: p.kind, lat: p.lat, lng: p.lng } }] };
  }
  if (p.moved) return { placeId: p.id, changes: [{ op: "update", entity: "place", id: p.id, data: { lat: p.lat, lng: p.lng } }] };
  return { placeId: p.id, changes: [] };
}

/**
 * Miejsce: podpowiedzi z istniejących miejsc; nowe miejsce można wyszukać na mapie (OpenStreetMap)
 * i poprawić pinezką. Współrzędne zapisujemy w bazie.
 */
export function PlaceInput({ label, value, onChange, defaultKind = "miejscowosc" }: { label: string; value: PlaceValue; onChange: (v: PlaceValue) => void; defaultKind?: PlaceKind }) {
  const id = useId();
  const [query, setQuery] = useState(value.name);
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [showMap, setShowMap] = useState(false);
  const [geo, setGeo] = useState<{ busy: boolean; error: string | null; results: { label: string; lat: number; lng: number }[] }>({ busy: false, error: null, results: [] });

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      apiGet<{ places: PlaceHit[] }>(`/api/miejsca?q=${encodeURIComponent(query)}`, ctrl.signal)
        .then((r) => setHits(r.places))
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, open]);

  const pick = (h: PlaceHit) => {
    onChange({ id: h.id, name: h.name, kind: h.kind as PlaceKind, lat: h.lat, lng: h.lng, isNew: false, moved: false });
    setQuery(h.name);
    setOpen(false);
  };
  const createNew = () => {
    onChange({ ...NO_PLACE, name: query.trim(), kind: defaultKind, isNew: true });
    setOpen(false);
    setShowMap(true);
  };
  const clear = () => {
    onChange({ ...NO_PLACE });
    setQuery("");
    setShowMap(false);
  };
  const findOnMap = () => {
    setGeo({ busy: true, error: null, results: [] });
    apiGet<{ results: { label: string; lat: number; lng: number }[] }>(`/api/miejsca/geokoduj?q=${encodeURIComponent(value.name)}`)
      .then((r) => {
        setGeo({ busy: false, error: r.results.length ? null : "Nie znaleziono na mapie — ustaw pinezkę ręcznie.", results: r.results });
        if (r.results[0]) onChange({ ...value, lat: r.results[0].lat, lng: r.results[0].lng, moved: !value.isNew });
      })
      .catch((e: unknown) => setGeo({ busy: false, error: e instanceof Error ? e.message : "Błąd wyszukiwania.", results: [] }));
  };

  const exact = hits.some((h) => h.name.toLocaleLowerCase("pl") === query.trim().toLocaleLowerCase("pl"));
  const chosen = value.id || value.isNew;

  return (
    <div className="relative">
      <Label htmlFor={id}>{label}</Label>
      {chosen ? (
        <div className="flex items-center gap-2 rounded-[10px] border border-border px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="font-medium">{value.name}</span>
            <span className="ml-1.5 text-[12px] text-muted">
              {value.isNew ? "nowe miejsce · " : ""}
              {value.lat != null ? "na mapie" : "bez współrzędnych"}
            </span>
          </span>
          <button type="button" className={btn.small} onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
            {showMap ? "Ukryj mapę" : "Mapa"}
          </button>
          <button type="button" className={btn.small} onClick={clear} aria-label={`Usuń miejsce: ${value.name}`}>
            Zmień
          </button>
        </div>
      ) : (
        <>
          <input
            id={id}
            role="combobox"
            aria-controls={`${id}-lista`}
            aria-expanded={open && query.trim().length > 0}
            aria-autocomplete="list"
            className={fieldClass}
            placeholder="np. Brzeźno, parafia św. Anny"
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
          />
          {open && query.trim() ? (
            <ul id={`${id}-lista`} role="listbox" aria-label="Podpowiedzi miejsc" className="absolute inset-x-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-[10px] border border-border bg-surface py-1 shadow-[var(--shadow-card)]">
              {hits.map((h) => (
                <li key={h.id} role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)} className="flex min-h-11 cursor-pointer flex-col justify-center px-3 py-1.5 hover:bg-accent-soft">
                  <span>{h.name}</span>
                  <span className="text-[12px] text-muted">{[PLACE_KIND_LABEL[h.kind as PlaceKind], h.details].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
              {!exact ? (
                <li role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={createNew} className="flex min-h-11 cursor-pointer items-center px-3 font-medium text-accent hover:bg-accent-soft">
                  + Nowe miejsce: „{query.trim()}”
                </li>
              ) : null}
            </ul>
          ) : null}
        </>
      )}
      {chosen && showMap ? (
        <div className="mt-2 space-y-2">
          {value.isNew ? (
            <SelectField label="Rodzaj miejsca" value={value.kind} onChange={(kind) => onChange({ ...value, kind })} options={Object.entries(PLACE_KIND_LABEL) as [PlaceKind, string][]} />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn.small} onClick={findOnMap} disabled={geo.busy}>
              {geo.busy ? "Szukam…" : `Znajdź „${value.name}” na mapie`}
            </button>
            {geo.results.length > 1 ? (
              <select
                aria-label="Wyniki wyszukiwania na mapie"
                className="h-9 min-w-0 flex-1 rounded-full border border-border bg-surface px-2 text-[13px]"
                onChange={(e) => {
                  const r = geo.results[Number(e.target.value)];
                  if (r) onChange({ ...value, lat: r.lat, lng: r.lng, moved: !value.isNew });
                }}
              >
                {geo.results.map((r, i) => (
                  <option key={i} value={i}>
                    {r.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          {geo.error ? <p className="text-[13px] text-danger">{geo.error}</p> : null}
          <MapPicker label={`Mapa: ${value.name}`} lat={value.lat} lng={value.lng} onChange={(lat, lng) => onChange({ ...value, lat, lng, moved: !value.isNew })} />
          <p className="text-[12px] text-muted">Kliknij w mapę albo przeciągnij pinezkę, żeby poprawić położenie.</p>
        </div>
      ) : null}
    </div>
  );
}

export { MapPicker };
