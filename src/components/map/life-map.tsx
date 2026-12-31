"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { addOsmTiles } from "@/components/map/osm-tiles";

export type LifePoint = { lat: number; lng: number; title: string };

/**
 * Mini-mapa życia osoby (specyfikacja 9.1): kolejne miejsca jej zdarzeń połączone linią w kolejności chronologicznej,
 * pinezki z numerami. Ikony to wyłącznie liczby — tytuły (z bazy) idą tylko do atrybutu `title`.
 */
export function LifeMap({ points }: { points: LifePoint[] }) {
  const el = useRef<HTMLDivElement>(null);
  const key = points.map((p) => `${p.lat},${p.lng}`).join(";");
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
      addOsmTiles(L, map);
      const latlngs = points.map((p) => [p.lat, p.lng] as [number, number]);
      if (latlngs.length > 1) L.polyline(latlngs, { className: "trasa-zycia", weight: 3, opacity: 0.8, dashArray: "6 6" }).addTo(map);
      // Kilka zdarzeń w tym samym miejscu — jedna pinezka z numerami „1, 4”.
      const byPlace = new Map<string, { lat: number; lng: number; nums: number[]; titles: string[] }>();
      points.forEach((p, i) => {
        const k = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
        const cur = byPlace.get(k) ?? { lat: p.lat, lng: p.lng, nums: [], titles: [] };
        cur.nums.push(i + 1);
        cur.titles.push(`${i + 1}. ${p.title}`);
        byPlace.set(k, cur);
      });
      for (const p of byPlace.values()) {
        const label = p.nums.length > 2 ? `${p.nums[0]}…${p.nums[p.nums.length - 1]}` : p.nums.join(",");
        const icon = L.divIcon({ className: "pin-numer", html: `<span aria-hidden="true">${label}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
        L.marker([p.lat, p.lng], { icon, title: p.titles.join("\n"), keyboard: false }).addTo(map);
      }
      if (latlngs.length === 1) map.setView(latlngs[0], 11);
      else map.fitBounds(L.latLngBounds(latlngs), { padding: [24, 24], maxZoom: 12 });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
    // Punkty porównywane po współrzędnych (nowa tablica przy każdym renderze karty).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <div ref={el} role="img" aria-label="Mapa: miejsca z życia osoby w kolejności zdarzeń" data-testid="mapa-zycia" className="relative isolate z-0 h-44 w-full overflow-hidden rounded-[12px] border border-border" />;
}
