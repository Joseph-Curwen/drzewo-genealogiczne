"use client";

import { useEffect } from "react";

/** Pamięć stron, kart osób i miniatur w przeglądarce (dane rodziny) — ta sama nazwa co w `public/sw.js`. */
export const OFFLINE_CACHE = "drzewo-bez-zasiegu-v1";
/** Pamięć plików wyglądu (skrypty, style, ikony — nic o rodzinie); usuwana dopiero przy wyłączeniu pracy bez zasięgu. */
export const OFFLINE_LOOK = "drzewo-wyglad-v1";

/**
 * Na ekranie logowania: sesji nie ma (wylogowanie, wygaśnięcie, zmiana hasła) — zapisane strony, karty i miniatury znikają
 * z urządzenia. Pliki wyglądu zostają (ekran logowania sam z nich korzysta).
 */
export function OfflineClear() {
  useEffect(() => {
    if (typeof caches !== "undefined") void caches.delete(OFFLINE_CACHE).catch(() => false);
  }, []);
  return null;
}
