"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { Map as LMap, Marker } from "leaflet";
import { addOsmTiles } from "@/components/map/osm-tiles";

/**
 * Mapa OpenStreetMap z przesuwaną pinezką (Leaflet). Kliknięcie w mapę lub przeciągnięcie pinezki ustawia współrzędne.
 * Kafelki ładowane z tile.openstreetmap.org (dozwolone w CSP).
 */
export function MapPicker({ lat, lng, onChange, label }: { lat: number | null; lng: number | null; onChange: (lat: number, lng: number) => void; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      const has = lat != null && lng != null;
      const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView(has ? [lat!, lng!] : [52.1, 19.4], has ? 14 : 5);
      addOsmTiles(L, m);
      const icon = L.divIcon({ className: "pin-ikona", html: '<span aria-hidden="true"></span>', iconSize: [26, 26], iconAnchor: [13, 26] });
      const place = (la: number, ln: number) => {
        if (!marker.current) {
          marker.current = L.marker([la, ln], { draggable: true, icon, keyboard: true, title: "Pinezka — przeciągnij" }).addTo(m);
          marker.current.on("dragend", () => {
            const p = marker.current!.getLatLng();
            cb.current(round(p.lat), round(p.lng));
          });
        } else marker.current.setLatLng([la, ln]);
      };
      if (has) place(lat!, lng!);
      m.on("click", (e) => {
        place(e.latlng.lat, e.latlng.lng);
        cb.current(round(e.latlng.lat), round(e.latlng.lng));
      });
      map.current = m;
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // Mapa tworzona raz; zmiany współrzędnych z zewnątrz obsługuje efekt niżej.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Współrzędne zmienione z zewnątrz (np. wynik wyszukiwania) → przesunięcie pinezki i mapy.
  useEffect(() => {
    const m = map.current;
    if (!m || lat == null || lng == null) return;
    void import("leaflet").then((L) => {
      if (!map.current) return;
      if (marker.current) marker.current.setLatLng([lat, lng]);
      else {
        const icon = L.divIcon({ className: "pin-ikona", html: '<span aria-hidden="true"></span>', iconSize: [26, 26], iconAnchor: [13, 26] });
        marker.current = L.marker([lat, lng], { draggable: true, icon }).addTo(m);
        marker.current.on("dragend", () => {
          const p = marker.current!.getLatLng();
          cb.current(round(p.lat), round(p.lng));
        });
      }
      if (!m.getBounds().contains([lat, lng])) m.setView([lat, lng], Math.max(m.getZoom(), 13));
    });
  }, [lat, lng]);

  return <div ref={el} role="application" aria-label={label} className="relative isolate z-0 h-56 w-full overflow-hidden rounded-[12px] border border-border" />;
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;
