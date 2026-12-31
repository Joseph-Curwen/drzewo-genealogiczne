"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PersonPicker } from "@/components/edit/person-picker";
import { formatPl } from "@/lib/dates";
import { navigationLinks } from "@/lib/media/navigation";
import {
  cemeteries,
  filterEvents,
  MAP_CATEGORIES,
  MAP_CATEGORY_LABEL,
  searchPlaces,
  spotsOf,
  type MapCategory,
  type MapEvent,
  type MapSpot,
  type PlaceHit,
} from "@/lib/map/model";
import { buildStays, movesUntil, presentIn, timeRange } from "@/lib/map/time";
import { displayName, lifeSpan, plural } from "@/lib/persons/format";
import { ageAt } from "@/lib/persons/timeline";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import type { TreeData } from "@/lib/tree/model";
import { buildIndex, focusSet } from "@/lib/tree/relations";

import { useMyKin } from "@/components/kinship/my-kin";
import type { FlyTo, MapLine } from "./cluster-map";
import { PlacePanel } from "./place-panel";
import { TimePanel, YearSlider } from "./time-panel";

const ClusterMap = dynamic(() => import("./cluster-map").then((m) => m.ClusterMap), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-bg" aria-hidden="true" />,
});

export type MapLayer = "zdarzenia" | "groby" | "czas";
type Layer = MapLayer;
type Scope = "osoba" | "przodkowie" | "potomkowie";
const SCOPE_LABEL: Record<Scope, string> = { osoba: "tylko ta osoba", przodkowie: "z przodkami", potomkowie: "z potomkami" };

const noopSubscribe = () => () => {};
const useUserAgent = () => useSyncExternalStore(noopSubscribe, () => navigator.userAgent, () => "");

const CHIP = "inline-flex min-h-9 items-center rounded-full border px-3 text-[13px] font-medium";
const chip = (on: boolean) => `${CHIP} ${on ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"}`;

export function MapView({
  tree,
  events,
  initialLayer,
  initialYear = null,
  initialQuery = "",
}: {
  tree: TreeData;
  events: MapEvent[];
  initialLayer: Layer;
  initialYear?: number | null;
  /** Słowo w polu szukania od razu po wejściu (`?szukaj=` — link z wyszukiwarki na drzewie). */
  initialQuery?: string;
}) {
  const persons = useMemo(() => new Map(tree.persons.map((p) => [p.id, p])), [tree]);
  const index = useMemo(() => buildIndex(tree), [tree]);
  const name = useCallback((id: string) => (persons.get(id) ? displayName(persons.get(id)!) : "N.N."), [persons]);
  const life = useCallback(
    (id: string) => {
      const p = persons.get(id);
      return p ? lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath }) : "";
    },
    [persons],
  );
  const { kin } = useMyKin(tree);
  const ua = useUserAgent();

  const [layer, setLayerState] = useState<Layer>(initialLayer);
  const [categories, setCategories] = useState<Set<MapCategory>>(() => new Set(MAP_CATEGORIES));
  const [personId, setPersonId] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("osoba");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<MapSpot[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [flyTo, setFlyTo] = useState<FlyTo | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const placeRef = useRef<HTMLElement>(null);
  /** Telefon: panel schowany, mapa na cały ekran. */
  const [mapOnly, setMapOnly] = useState(false);

  // Mapa w czasie: ostatnie znane miejsce każdej osoby w wybranym roku i przeprowadzki do tego roku.
  const stays = useMemo(() => buildStays(events, tree.persons), [events, tree]);
  const range = useMemo(() => timeRange(stays), [stays]);
  const [pickedYear, setPickedYear] = useState<number | null>(initialYear);
  const year0 = range ? Math.min(range[1], Math.max(range[0], pickedYear ?? Math.round((range[0] + range[1]) / 2))) : 0;
  const setYear0 = useCallback((y: number) => {
    setPickedYear(y);
    const url = new URL(window.location.href);
    url.searchParams.set("rok", String(y));
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const timeSpots = useMemo(() => (layer === "czas" ? presentIn(stays, year0) : []), [layer, stays, year0]);
  const lines = useMemo<MapLine[]>(
    () => (layer === "czas" ? movesUntil(stays, year0).map((m) => ({ key: m.key, from: m.from, to: m.to, weight: Math.min(6, 1.5 + m.count), strong: m.recent })) : []),
    [layer, stays, year0],
  );
  const ageIn = useCallback(
    (id: string, y: number) => {
      const b = persons.get(id)?.birth;
      return b?.date && !b.substitute ? ageAt(b.date, { qualifier: "ok", year: y }) : "";
    },
    [persons],
  );

  const setLayer = (l: Layer) => {
    setLayerState(l);
    setSelected([]);
    setQuery("");
    const url = new URL(window.location.href);
    if (l === "zdarzenia") url.searchParams.delete("warstwa");
    else url.searchParams.set("warstwa", l);
    if (l === "czas" && range) url.searchParams.set("rok", String(year0));
    else url.searchParams.delete("rok");
    window.history.replaceState(window.history.state, "", url);
  };

  const personSet = useMemo(() => {
    if (!personId) return null;
    return scope === "osoba" ? new Set([personId]) : focusSet(index, personId, scope).persons;
  }, [personId, scope, index]);
  const year = (v: string) => (/^\d{3,4}$/.test(v.trim()) ? Number(v.trim()) : null);

  const shown = useMemo(
    () =>
      layer === "groby"
        ? events.filter((e) => e.type === "pochowek")
        : filterEvents(events, { categories, persons: personSet, from: year(from), to: year(to) }),
    [layer, events, categories, personSet, from, to],
  );
  const eventSpots = useMemo(() => spotsOf(shown), [shown]);
  const spots = layer === "czas" ? timeSpots : eventSpots;
  const withoutCoords = shown.filter((e) => e.lat == null).length;
  // W czasie: zmiana roku nie przestawia mapy (pinezki mają się zmieniać w miejscu) — widok obejmuje wszystkie znane miejsca.
  const filterKey = layer === "czas" ? "czas" : `${layer}|${[...categories].sort().join(",")}|${personId}|${scope}|${year(from)}|${year(to)}`;
  const allTimePoints = useMemo(() => {
    const seen = new Map<string, [number, number]>();
    for (const list of stays.values()) for (const st of list) seen.set(st.key, [st.lat, st.lng]);
    return [...seen.values()];
  }, [stays]);
  const activeFilters = (categories.size < MAP_CATEGORIES.length ? 1 : 0) + (personId ? 1 : 0) + (year(from) || year(to) ? 1 : 0);
  const selectedKeys = useMemo(() => selected.map((s) => s.key), [selected]);
  // Wybór ze starego zestawu filtrów (miejsca już niewidoczne) — pomijany.
  const visibleSelected = selected.filter((s) => spots.some((x) => x.key === s.key)).map((s) => spots.find((x) => x.key === s.key)!);
  const onSelect = useCallback(
    (list: MapSpot[]) => {
      setSelected(list);
      // Wybrana pinezka przy schowanym panelu: panel wraca z opisem miejsca, a pinezka zostaje na widocznej części mapy.
      if (!mapOnly || !list.length) return;
      setMapOnly(false);
      setFlyTo((f) => ({ points: [[list[0].lat, list[0].lng]], zoom: 0, nonce: (f?.nonce ?? 0) + 1 }));
    },
    [mapOnly],
  );
  const searching = searchTerms(query).length > 0;
  const hits = useMemo(() => (layer !== "groby" ? searchPlaces(spots, query) : []), [layer, spots, query]);
  // Groby: pole szukania zawęża listę — cmentarz po nazwie albo osoba pochowana.
  const graves = useMemo(() => {
    if (layer !== "groby") return [];
    const terms = searchTerms(query);
    const match = (e: MapEvent) => {
      const text = normalizeSearch([e.place?.name, e.place?.details, ...e.personIds.map(name)].filter(Boolean).join(" "));
      return terms.every((t) => text.includes(t));
    };
    return cemeteries(shown.filter(match), name);
  }, [layer, shown, name, query]);
  const goTo = (points: [number, number][], zoom: number) => setFlyTo((f) => ({ points, zoom, nonce: (f?.nonce ?? 0) + 1 }));
  const openPlace = (h: PlaceHit) => {
    setQuery("");
    setSelected(h.spots);
    goTo(
      h.spots.map((s) => [s.lat, s.lng]),
      14,
    );
    // Panel bywa przewinięty albo zajęty filtrami — wybrane miejsce ma być od razu widoczne.
    requestAnimationFrame(() => placeRef.current?.scrollIntoView({ block: "nearest" }));
  };

  return (
    <div className="absolute inset-0 flex flex-col sm:flex-row">
      <div className={`relative shrink-0 sm:order-2 sm:h-auto sm:flex-1 ${mapOnly ? "h-full" : "h-[52%]"}`}>
        <ClusterMap
          spots={spots}
          selected={selectedKeys}
          onSelect={onSelect}
          fitKey={filterKey}
          flyTo={flyTo}
          label={layer === "groby" ? "Mapa grobów" : layer === "czas" ? `Mapa rodziny w roku ${year0}` : "Mapa zdarzeń rodziny"}
          lines={lines}
          unit={layer === "czas" ? "osoby" : "zdarzenia"}
          fitPoints={layer === "czas" ? allTimePoints : undefined}
        />
        {layer === "czas" && range ? <YearSlider year={year0} min={range[0]} max={range[1]} onChange={setYear0} /> : null}
        <button
          type="button"
          onClick={() => setMapOnly((v) => !v)}
          aria-expanded={!mapOnly}
          className="absolute top-3 right-3 z-10 inline-flex h-11 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-medium shadow-[var(--shadow-soft)] sm:hidden"
        >
          {mapOnly ? "Pokaż panel" : "Cała mapa"}
        </button>
      </div>

      <aside className={`min-h-0 flex-1 overflow-y-auto border-t border-border bg-surface ${mapOnly ? "max-sm:hidden" : ""} sm:order-1 sm:w-[360px] sm:flex-none sm:border-t-0 sm:border-r`} aria-label="Panel mapy">
        <div className="sticky top-0 z-10 border-b border-border bg-surface/95 px-4 pt-3 pb-2 backdrop-blur">
          <div role="tablist" aria-label="Warstwa mapy" className="flex gap-1 rounded-full bg-bg p-1">
            {(
              [
                ["zdarzenia", "Zdarzenia"],
                ["groby", "Groby"],
                ["czas", "W czasie"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={layer === key}
                onClick={() => setLayer(key)}
                className={`h-9 flex-1 rounded-full text-sm font-medium ${layer === key ? "bg-surface shadow-[var(--shadow-soft)]" : "text-muted hover:text-fg"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits.length) openPlace(hits[0]);
              else if (e.key === "Escape") setQuery("");
            }}
            aria-label={layer === "groby" ? "Szukaj grobu" : "Szukaj miejsca"}
            placeholder={layer === "groby" ? "Szukaj cmentarza lub osoby…" : "Szukaj miejsca…"}
            autoComplete="off"
            className="mt-2 h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-base"
          />
          {layer !== "groby" && searching ? (
            <ul aria-label="Znalezione miejsca" data-testid="mapa-wyniki" className="mt-1.5 max-h-60 overflow-y-auto rounded-[10px] border border-border bg-surface">
              {hits.map((h) => (
                <li key={h.key} className="border-b border-border last:border-b-0">
                  <button type="button" onClick={() => openPlace(h)} className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-bg">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{h.name}</span>
                      {h.details ? <span className="block text-[12.5px] text-muted">{h.details}</span> : null}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-muted">
                      {h.count} {layer === "czas" ? plural(h.count, "osoba", "osoby", "osób") : plural(h.count, "zdarzenie", "zdarzenia", "zdarzeń")}
                    </span>
                  </button>
                </li>
              ))}
              {!hits.length ? (
                <li className="px-3 py-2.5 text-sm text-muted">
                  {layer === "czas" ? `W roku ${year0} nikogo tam nie było.` : activeFilters ? "Nie ma takiego miejsca przy wybranych filtrach." : "Nie ma takiego miejsca na mapie."}
                </li>
              ) : null}
            </ul>
          ) : null}
          <p className="mt-2 text-[12.5px] text-muted" data-testid="mapa-licznik">
            {layer === "czas" ? (
              `Osoby ze znanym miejscem: ${spots.reduce((n, sp) => n + sp.events.length, 0)} · miejsca: ${spots.length}`
            ) : (
              <>
                {layer === "groby" ? `Groby: ${shown.length}` : `Zdarzenia na mapie: ${shown.length - withoutCoords}`} · miejsca: {spots.length}
                {withoutCoords ? ` · bez współrzędnych: ${withoutCoords}` : ""}
              </>
            )}
          </p>
        </div>

        <div className="px-4 py-3">
          {layer === "zdarzenia" ? (
            <>
              <button
                type="button"
                className="mb-2 inline-flex h-10 items-center rounded-full border border-border px-4 text-sm font-medium sm:hidden"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                Filtry{activeFilters ? ` (${activeFilters})` : ""} {filtersOpen ? "▴" : "▾"}
              </button>
              <section aria-label="Filtry" className={`${filtersOpen ? "block" : "hidden"} space-y-3 pb-3 sm:block`}>
                <fieldset>
                  <legend className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">Rodzaj zdarzenia</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {MAP_CATEGORIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={categories.has(c)}
                        className={chip(categories.has(c))}
                        onClick={() =>
                          setCategories((cur) => {
                            const next = new Set(cur);
                            if (next.has(c)) next.delete(c);
                            else next.add(c);
                            return next;
                          })
                        }
                      >
                        {MAP_CATEGORY_LABEL[c]}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <PersonPicker tree={tree} exclude={[]} value={personId} onChange={setPersonId} label="Osoba lub gałąź rodziny" chosenLabel="Osoba lub gałąź rodziny" autoFocus={false} />
                  {personId ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Zakres">
                      {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => (
                        <button key={s} type="button" aria-pressed={scope === s} className={chip(scope === s)} onClick={() => setScope(s)}>
                          {SCOPE_LABEL[s]}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <fieldset>
                  <legend className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">Lata</legend>
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor="mapa-od">
                      Od roku
                    </label>
                    <input id="mapa-od" inputMode="numeric" placeholder="od" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 w-24 rounded-[10px] border border-border bg-surface px-3 text-base" />
                    <span aria-hidden="true">–</span>
                    <label className="sr-only" htmlFor="mapa-do">
                      Do roku
                    </label>
                    <input id="mapa-do" inputMode="numeric" placeholder="do" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 w-24 rounded-[10px] border border-border bg-surface px-3 text-base" />
                  </div>
                </fieldset>
                {activeFilters ? (
                  <button
                    type="button"
                    className="text-[13px] text-accent underline underline-offset-2"
                    onClick={() => {
                      setCategories(new Set(MAP_CATEGORIES));
                      setPersonId(null);
                      setScope("osoba");
                      setFrom("");
                      setTo("");
                    }}
                  >
                    Wyczyść filtry
                  </button>
                ) : null}
              </section>

              <section ref={placeRef} aria-label="Wybrane miejsce" className="scroll-mt-40 border-t border-border pt-3" data-testid="mapa-miejsce">
                {visibleSelected.length ? (
                  <PlacePanel key={visibleSelected.map((s) => s.key).join("|")} spots={visibleSelected} name={name} life={life} kin={kin} />
                ) : (
                  <p className="text-sm text-muted">Kliknij pinezkę albo wyszukaj miejsce, żeby zobaczyć, co wydarzyło się w tym miejscu.</p>
                )}
              </section>
            </>
          ) : layer === "czas" ? (
            range ? (
              <TimePanel
                year={year0}
                spots={spots}
                selected={visibleSelected}
                stays={stays}
                name={name}
                age={ageIn}
                kin={kin}
                onPick={(sp) => {
                  setSelected([sp]);
                  goTo([[sp.lat, sp.lng]], 11);
                }}
              />
            ) : (
              <p className="text-sm text-muted">Żadne zdarzenie w drzewie nie ma jeszcze jednocześnie daty i miejsca na mapie.</p>
            )
          ) : (
            <GravesList
              cemeteries={graves}
              name={name}
              life={life}
              ua={ua}
              selected={selectedKeys}
              onShow={(lat, lng) => goTo([[lat, lng]], 16)}
              searching={searching}
            />
          )}
        </div>
      </aside>
    </div>
  );
}

function GravesList({
  cemeteries: list,
  name,
  life,
  ua,
  selected,
  onShow,
  searching,
}: {
  cemeteries: ReturnType<typeof cemeteries>;
  name: (id: string) => string;
  life: (id: string) => string;
  ua: string;
  selected: string[];
  onShow: (lat: number, lng: number) => void;
  searching: boolean;
}) {
  if (!list.length) return <p className="text-sm text-muted">{searching ? "Nie ma takiego cmentarza ani osoby na liście grobów." : "W drzewie nie ma jeszcze żadnych pochówków."}</p>;
  return (
    <div className="space-y-5" data-testid="groby">
      {list.map((c) => {
        const nav = c.lat != null && c.lng != null ? navigationLinks(c.lat, c.lng, ua) : null;
        return (
          <section key={c.key} aria-label={c.name}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-base leading-snug font-semibold">{c.name}</h2>
                {c.details ? <p className="text-[12.5px] text-muted">{c.details}</p> : null}
              </div>
              {nav ? (
                <a href={nav.primary.href} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 shrink-0 items-center rounded-full border border-border px-3 text-[13px] font-medium hover:bg-bg">
                  Nawiguj
                </a>
              ) : null}
            </div>
            <ul className="mt-2 space-y-2">
              {c.graves.map((g) => {
                const pid = g.event.personIds[0];
                const loc = [g.event.grave?.section && `kwatera ${g.event.grave.section}`, g.event.grave?.row && `rząd ${g.event.grave.row}`, g.event.grave?.number && `nr ${g.event.grave.number}`]
                  .filter(Boolean)
                  .join(", ");
                const gnav = g.exact && g.lat != null && g.lng != null ? navigationLinks(g.lat, g.lng, ua) : null;
                const key = g.lat != null && g.lng != null ? `${g.lat.toFixed(5)},${g.lng.toFixed(5)}` : null;
                return (
                  <li
                    key={g.event.id}
                    data-testid="grob"
                    className={`rounded-[10px] border px-3 py-2 ${key && selected.includes(key) ? "border-accent bg-accent-soft" : "border-border"}`}
                  >
                    <Link href={`/drzewo?osoba=${pid}`} className="font-medium underline decoration-border underline-offset-2 hover:decoration-accent">
                      {pid ? name(pid) : "N.N."}
                    </Link>
                    {pid && life(pid) ? <span className="text-[12.5px] text-muted"> · {life(pid)}</span> : null}
                    {loc || g.event.date ? (
                      <p className="text-[12.5px] text-muted">{[loc, g.event.date ? `pochówek ${formatPl(g.event.date)}` : null].filter(Boolean).join(" · ")}</p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {g.lat != null && g.lng != null ? (
                        <button type="button" className="inline-flex h-9 items-center rounded-full border border-border px-3 text-[13px] hover:bg-bg" onClick={() => onShow(g.lat!, g.lng!)}>
                          Pokaż na mapie
                        </button>
                      ) : null}
                      {gnav ? (
                        <a href={gnav.primary.href} target="_blank" rel="noopener noreferrer" data-testid="nawiguj-grob" className="inline-flex h-9 items-center rounded-full bg-accent px-3 text-[13px] font-medium text-on-accent">
                          Nawiguj do grobu ({gnav.primary.label})
                        </a>
                      ) : null}
                      {!g.exact ? <span className="text-[12px] text-muted">{g.lat != null ? "dokładne położenie grobu nieznane" : "brak współrzędnych"}</span> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
