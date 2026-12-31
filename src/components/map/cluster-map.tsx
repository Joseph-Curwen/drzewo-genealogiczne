"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { LayerGroup, Map as LMap } from "leaflet";
import { clusterLabel, clusterSpots, placeLabels, type MapSpot } from "@/lib/map/model";
import { addOsmTiles } from "@/components/map/osm-tiles";

/** Powiększenie, od którego grupa pinezek po kliknięciu pokazuje listę zamiast przybliżać. */
const LIST_ZOOM = 15;

/** Szerokość podpisu w pikselach (krój i odstępy jak `.pin-podpis` w globals.css, najwyżej 190 px). */
let measure: CanvasRenderingContext2D | null = null;
function labelWidth(text: string): number {
  measure ??= document.createElement("canvas").getContext("2d");
  if (!measure) return Math.min(190, text.length * 7 + 14);
  measure.font = `600 12px ${getComputedStyle(document.body).fontFamily}`;
  return Math.min(190, Math.ceil(measure.measureText(text).width) + 14);
}

export type FlyTo = { points: [number, number][]; zoom: number; nonce: number };
/** Linia między dwoma punktami (mapa w czasie: przeprowadzka); `strong` = rysowana wyraźniej. */
export type MapLine = { key: string; from: [number, number]; to: [number, number]; weight: number; strong: boolean };

type State = { spots: MapSpot[]; selected: string[]; onSelect: (spots: MapSpot[]) => void; unit: string };

function drawLines(L: typeof import("leaflet"), group: LayerGroup, lines: MapLine[]) {
  group.clearLayers();
  for (const l of lines) {
    L.polyline([l.from, l.to], { weight: l.weight, opacity: l.strong ? 0.85 : 0.35, className: "linia-przeprowadzki", interactive: false }).addTo(group);
  }
}

function drawPins(L: typeof import("leaflet"), m: LMap, group: LayerGroup, st: State) {
  group.clearLayers();
  const clusters = clusterSpots(st.spots, (lat, lng) => m.latLngToLayerPoint([lat, lng]));
  const labels = placeLabels(clusters, labelWidth);
  for (const c of clusters) {
    const pos = m.layerPointToLatLng([c.x, c.y]);
    const isSel = c.spots.some((s) => st.selected.includes(s.key));
    const single = c.spots.length === 1;
    const icon = single
      ? L.divIcon({
          className: `pin-ikona${isSel ? " pin-wybrana" : ""}`,
          html: c.count > 1 ? `<span aria-hidden="true"><b>${c.count}</b></span>` : '<span aria-hidden="true"></span>',
          iconSize: [26, 26],
          iconAnchor: [13, 26],
        })
      : L.divIcon({
          className: `pin-grupa${isSel ? " pin-wybrana" : ""}`,
          html: `<span aria-hidden="true">${c.count}</span>`,
          iconSize: [38, 38],
          iconAnchor: [19, 19],
        });
    const names = c.spots.map((s) => s.name);
    const title = `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` i ${names.length - 3} więcej` : ""} — ${st.unit}: ${c.count}`;
    const marker = L.marker(single ? [c.spots[0].lat, c.spots[0].lng] : pos, { icon, title, alt: title, keyboard: true, riseOnHover: true });
    const side = labels.get(c.key);
    if (side) {
      // Nazwa miejsca pochodzi z bazy — wstawiana jako tekst (textContent), nigdy jako HTML.
      const text = document.createElement("span");
      text.textContent = clusterLabel(c);
      const offset: Record<typeof side, [number, number]> = single
        ? { right: [15, -13], left: [-15, -13], bottom: [0, 2] }
        : { right: [21, 0], left: [-21, 0], bottom: [0, 21] };
      marker.bindTooltip(text, { permanent: true, direction: side, offset: offset[side], className: "pin-podpis", opacity: 1 });
    }
    marker.on("click", () => {
      if (single || m.getZoom() >= LIST_ZOOM) {
        st.onSelect(c.spots);
        return;
      }
      m.fitBounds(L.latLngBounds(c.spots.map((s) => [s.lat, s.lng] as [number, number])), { padding: [60, 60], maxZoom: LIST_ZOOM + 1 });
    });
    marker.addTo(group);
  }
}

function fitAll(L: typeof import("leaflet"), m: LMap, points: [number, number][]) {
  if (!points.length) m.setView([52.1, 19.4], 6);
  else if (points.length === 1) m.setView(points[0], 13);
  else m.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 13 });
}
const pointsOf = (spots: MapSpot[]) => spots.map((s) => [s.lat, s.lng] as [number, number]);

/**
 * Mapa OpenStreetMap z pinezkami pogrupowanymi wg odległości na ekranie (przelicza się po każdej zmianie powiększenia).
 * Pinezka = miejsce (licznik, gdy zdarzeń jest więcej); grupa = kilka miejsc — kliknięcie przybliża, a przy dużym
 * przybliżeniu pokazuje listę. Obok pinezek nazwy miejsc (te, które się mieszczą — `placeLabels`). Ikony to wyłącznie liczby
 * i stałe klasy — żaden tekst z bazy nie trafia do HTML.
 */
export function ClusterMap({
  spots,
  selected,
  onSelect,
  fitKey,
  flyTo,
  label,
  lines,
  unit = "zdarzenia",
  fitPoints,
  className = "",
}: {
  spots: MapSpot[];
  /** Klucze wybranych miejsc (wyróżnione pinezki). */
  selected: string[];
  onSelect: (spots: MapSpot[]) => void;
  /** Zmiana klucza = dopasowanie widoku do wszystkich pinezek (np. po zmianie filtrów). */
  fitKey: string;
  /** Przejście do punktów („Pokaż na mapie” przy grobie, wyszukane miejsce); jeden punkt — przybliżenie co najmniej `zoom`. */
  flyTo: FlyTo | null;
  label: string;
  /** Linie pod pinezkami (mapa w czasie). */
  lines?: MapLine[];
  /** Co liczy pinezka — w opisie dla czytników ekranu. */
  unit?: string;
  /** Punkty, do których dopasowuje się widok, gdy mają być inne niż pinezki (mapa w czasie: wszystkie znane miejsca). */
  fitPoints?: [number, number][];
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const lineLayer = useRef<LayerGroup | null>(null);
  const state = useRef<State>({ spots, selected, onSelect, unit });
  const lineState = useRef<MapLine[]>(lines ?? []);
  const fit = useRef<[number, number][]>(fitPoints ?? pointsOf(spots));
  useEffect(() => {
    state.current = { spots, selected, onSelect, unit };
    lineState.current = lines ?? [];
    fit.current = fitPoints ?? pointsOf(spots);
  });

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      leaflet.current = L;
      const m = L.map(el.current, { zoomControl: true, attributionControl: true, worldCopyJump: true });
      addOsmTiles(L, m);
      lineLayer.current = L.layerGroup().addTo(m);
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      drawLines(L, lineLayer.current, lineState.current);
      m.on("zoomend", () => drawPins(L, m, layer.current!, state.current));
      fitAll(L, m, fit.current);
      drawPins(L, m, layer.current, state.current);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
      lineLayer.current = null;
    };
  }, []);

  // Mapa zmienia wysokość także bez zmiany okna („Cała mapa” na telefonie) — bez tego nowa część zostaje pusta.
  useEffect(() => {
    const ro = new ResizeObserver(() => map.current?.invalidateSize({ animate: false }));
    ro.observe(el.current!);
    return () => ro.disconnect();
  }, []);

  // Nowe dane albo wybór → pinezki od nowa; zmiana filtrów → dopasowanie widoku.
  useEffect(() => {
    if (leaflet.current && map.current && layer.current) drawPins(leaflet.current, map.current, layer.current, { spots, selected, onSelect, unit });
  }, [spots, selected, onSelect, unit]);
  useEffect(() => {
    if (leaflet.current && lineLayer.current) drawLines(leaflet.current, lineLayer.current, lines ?? []);
  }, [lines]);
  useEffect(() => {
    if (leaflet.current && map.current) fitAll(leaflet.current, map.current, fit.current);
  }, [fitKey]);
  useEffect(() => {
    const m = map.current;
    if (!flyTo?.points.length || !m || !leaflet.current) return;
    if (flyTo.points.length === 1) m.setView(flyTo.points[0], Math.max(m.getZoom(), flyTo.zoom));
    else m.fitBounds(leaflet.current.latLngBounds(flyTo.points), { padding: [60, 60], maxZoom: flyTo.zoom });
  }, [flyTo]);

  return <div ref={el} role="application" aria-label={label} data-testid="mapa" className={`relative isolate z-0 h-full w-full ${className}`} />;
}
