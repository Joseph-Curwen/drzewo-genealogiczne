import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFLINE_CACHE, OFFLINE_LOOK } from "./offline-clear";

/* Service worker jest zwykłym plikiem JS w `public/` — tu pilnujemy reguł, których nie wolno zgubić przy zmianach. */
const sw = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
const fn = <T>(name: string) => new Function(`${/const isLook[\s\S]*?const isData[^\n]*\n/.exec(sw)![0]}; return ${name};`)() as (path: string) => T;

describe("praca bez zasięgu: co wolno zapisać na urządzeniu", () => {
  const isPage = fn<boolean>("isPage");
  const isData = fn<boolean>("isData");
  const isLook = fn<boolean>("isLook");
  const isThumb = fn<boolean>("isThumb");

  it("ta sama nazwa pamięci w service workerze i na ekranie logowania (który ją czyści)", () => {
    expect(sw).toContain(`const CACHE = "${OFFLINE_CACHE}";`);
    expect(sw).toContain(`const LOOK = "${OFFLINE_LOOK}";`);
  });

  it("w pamięci wyglądu (zostaje po wylogowaniu) nie ma nic o rodzinie: same skrypty, style i ikony", () => {
    for (const p of ["/_next/static/chunks/a.js", "/_next/static/css/b.css", "/ikona.svg", "/ikona-192.png", "/manifest.webmanifest"]) expect(isLook(p), p).toBe(true);
    for (const p of ["/api/pliki/123/miniatura", "/api/osoby/123", "/drzewo", "/osoby", "/_next/image", "/api/pliki/123/plik"]) expect(isLook(p), p).toBe(false);
    // Miniatury (zdjęcia rodziny) idą do pamięci danych, tej czyszczonej przy wylogowaniu.
    expect(sw).toContain("if (isLook(url.pathname)) event.respondWith(cacheFirst(event, key, LOOK));");
    expect(sw).toContain("else if (isThumb(url.pathname)) event.respondWith(cacheFirst(event, key, CACHE));");
  });

  it("strony do oglądania tak; logowanie, administracja, historia i wszystkie API jako strony — nie", () => {
    for (const p of ["/drzewo", "/osoby", "/mapa", "/galeria", "/ciekawostki/liczby", "/kronika/R1", "/rodzina/abc", "/"]) expect(isPage(p), p).toBe(true);
    for (const p of ["/logowanie", "/logowanie/admin", "/admin", "/admin/dziennik", "/historia", "/api/osoby", "/api/eksport/json", "/api/wysylanie/pobierz", "/sw.js", "/_next/data"]) expect(isPage(p), p).toBe(false);
  });

  it("z danych tylko karta osoby i treść dokumentu; z plików tylko miniatury", () => {
    expect(isData("/api/osoby/123")).toBe(true);
    expect(isData("/api/pliki/123/tresc")).toBe(true);
    for (const p of ["/api/osoby", "/api/osoby/123/usuwanie", "/api/zmiany", "/api/zmiany/stos", "/api/historia", "/api/eksport/json", "/api/wysylanie/pobierz", "/api/pliki/123/plik", "/api/szukaj"]) expect(isData(p), p).toBe(false);
    expect(isThumb("/api/pliki/123/miniatura")).toBe(true);
    expect(isThumb("/api/pliki/123/plik")).toBe(false);
  });

  it("tylko GET, tylko własna strona, tylko odpowiedź 200; kopie mają termin", () => {
    expect(sw).toContain('if (req.method !== "GET") return;');
    expect(sw).toContain("if (url.origin !== self.location.origin) return;");
    expect(sw).toContain('res.status !== 200 || res.type !== "basic" || res.redirected');
    // Kopia treści brana od razu, przed jakimkolwiek czekaniem (inaczej odpowiedź jest już w użyciu i nic się nie zapisuje).
    expect(/function store\(key, res, name = CACHE\) \{[^}]*?const copy = res\.clone\(\);/.test(sw)).toBe(true);
    expect(/async function store/.test(sw)).toBe(false);
    expect(sw).toContain("MAX_AGE_MS = 30 * 24 * 3600 * 1000");
  });
});
