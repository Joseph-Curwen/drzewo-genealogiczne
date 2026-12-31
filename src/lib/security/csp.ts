/**
 * Content Security Policy budowana per żądanie (nonce dla skryptów Next.js).
 * Źródła zewnętrzne: kafelki OSM (E3), Supabase Storage (E4), w E7 Turnstile.
 */
export function buildCsp(nonce: string, isDev: boolean, storage: string | null = null): string {
  // Magazyn plików (Supabase Storage): wysyłanie zdjęć (connect) i podgląd pełnych plików (img) — od E4.
  const files = storage ? ` ${storage}` : "";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Style inline są potrzebne React Flow i Tailwind (atrybuty style=…); nie wykonują kodu.
    "style-src 'self' 'unsafe-inline'",
    // Kafelki mapy OpenStreetMap (edycja miejsc, od E6 także widok „Mapa”).
    `img-src 'self' blob: data: https://tile.openstreetmap.org${files}`,
    "font-src 'self'",
    `connect-src 'self'${files}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Bez upgrade tylko dla atrapy magazynu po http://127.0.0.1 w testach e2e (na produkcji magazyn jest zawsze https).
    ...(isDev || storage?.startsWith("http:") ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** Pochodzenie magazynu plików (https://xxx.supabase.co) z SUPABASE_URL; null, gdy brak lub nie https. */
export function storageOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    // http tylko dla atrapy magazynu w testach e2e (127.0.0.1); na produkcji zawsze https.
    if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}
