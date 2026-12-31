import "server-only";

/*
  Geokodowanie przez Nominatim (OpenStreetMap). Zasady usługi: najwyżej 1 zapytanie na sekundę, własny User-Agent,
  wyniki zapisujemy w bazie (`places.lat/lng`) — nie geokodujemy przy każdym wyświetleniu.
  Zapytania wysyła tylko serwer (przeglądarka nie łączy się z Nominatim; CSP tego nie pozwala).
*/

export type GeocodeResult = { name: string; label: string; lat: number; lng: number };

export class GeocodeError extends Error {}

const cache = new Map<string, { at: number; results: GeocodeResult[] }>();
let queue: Promise<unknown> = Promise.resolve();
let last = 0;

function userAgent(): string {
  return process.env.NOMINATIM_USER_AGENT?.trim() || "DrzewoGenealogiczne/1.0 (prywatna strona rodzinna)";
}

/** Kolejka: kolejne zapytania co najmniej 1,1 s po poprzednim. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  queue = run.catch(() => {});
  return run;
}

export async function geocode(query: string): Promise<GeocodeResult[]> {
  const key = query.toLocaleLowerCase("pl");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.results;
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("accept-language", "pl");
  const res = await throttled(() =>
    fetch(url, { headers: { "User-Agent": userAgent(), Accept: "application/json" }, signal: AbortSignal.timeout(8000) }).catch(() => null),
  );
  if (!res || !res.ok) throw new GeocodeError("Wyszukiwarka map jest chwilowo niedostępna. Ustaw pinezkę ręcznie albo spróbuj później.");
  const body = (await res.json().catch(() => [])) as { name?: string; display_name?: string; lat?: string; lon?: string }[];
  const results = body
    .map((r) => ({ name: r.name || (r.display_name ?? "").split(",")[0]!, label: r.display_name ?? "", lat: Number(r.lat), lng: Number(r.lon) }))
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.label);
  cache.set(key, { at: Date.now(), results });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return results;
}
