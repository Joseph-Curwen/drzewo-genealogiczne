import type * as Leaflet from "leaflet";

/**
 * Kafelki OpenStreetMap — jedno miejsce dla wszystkich map aplikacji.
 *
 * Serwery OSM odrzucają (403 „Access blocked”) kafelki pobierane bez nagłówka Referer, a strona wysyła
 * `Referrer-Policy: no-referrer` (`next.config.ts`). Dlatego tylko obrazki kafelków dostają
 * `referrerPolicy = "strict-origin"`: OSM widzi sam adres strony (bez ścieżki i `?osoba=…`),
 * reszta aplikacji dalej nie wysyła odsyłacza nigdzie.
 */
export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const OSM_TILE_OPTIONS = {
  maxZoom: 19,
  referrerPolicy: "strict-origin",
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
} as const;

export function addOsmTiles(L: typeof Leaflet, map: Leaflet.Map): Leaflet.TileLayer {
  return L.tileLayer(OSM_TILE_URL, { ...OSM_TILE_OPTIONS }).addTo(map);
}
