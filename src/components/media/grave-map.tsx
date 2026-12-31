"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { addOsmTiles } from "@/components/map/osm-tiles";

/** Mała mapa grobu (tylko podgląd, bez przesuwania pinezki). Kafelki OpenStreetMap. */
export function GraveMap({ lat, lng }: { lat: number; lng: number }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView([lat, lng], 17);
      addOsmTiles(L, map);
      const icon = L.divIcon({ className: "pin-ikona", html: '<span aria-hidden="true"></span>', iconSize: [26, 26], iconAnchor: [13, 26] });
      L.marker([lat, lng], { icon, keyboard: false }).addTo(map);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [lat, lng]);
  return <div ref={el} role="img" aria-label="Mapa: położenie grobu" className="relative isolate z-0 h-44 w-full overflow-hidden rounded-[12px] border border-border" />;
}

