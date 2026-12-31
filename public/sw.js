/*
  Drzewo genealogiczne — praca bez zasięgu (service worker). Działa TYLKO na urządzeniach, na których ktoś sam włączył
  „Działaj bez zasięgu” (src/components/offline); bez tego nie jest w ogóle rejestrowany.

  Zasady:
  - strony i dane zawsze najpierw z sieci; kopia z pamięci urządzenia tylko, gdy sieci nie ma (albo nie odpowiada);
  - zapisywane są wyłącznie odpowiedzi 200 z tej samej strony: otwarte strony, karty osób, miniatury i pliki wyglądu;
  - nigdy: logowanie, administracja, historia zmian, eksport, wysyłanie, zapisy (POST) i pełne pliki;
  - kopia starsza niż 30 dni jest usuwana; ekran logowania (wylogowanie, wygasła sesja) usuwa wszystko, co dotyczy rodziny.

  Dwie osobne pamięci: CACHE = strony, karty osób, treści i miniatury (dane rodziny — znikają przy wylogowaniu) oraz
  LOOK = pliki wyglądu aplikacji (skrypty, style, ikony; nic o rodzinie — potrzebne też ekranowi logowania, więc zostają).
*/
const CACHE = "drzewo-bez-zasiegu-v1";
const LOOK = "drzewo-wyglad-v1";
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const SLOW_MS = 7000;
const STAMP = "x-zapisano";

const isLook = (path) => path.startsWith("/_next/static/") || /^\/(ikona[\w-]*\.(svg|png)|manifest\.webmanifest)$/.test(path);
const isThumb = (path) => /^\/api\/pliki\/[^/]+\/miniatura$/.test(path);
const isPage = (path) => !/^\/(logowanie|admin|historia|co-tu-mozna|api|_next)(\/|$)/.test(path) && path !== "/sw.js";
const isData = (path) => /^\/api\/osoby\/[^/]+$/.test(path) || /^\/api\/pliki\/[^/]+\/tresc$/.test(path);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(Promise.all([self.clients.claim(), prune()])));

async function prune() {
  for (const name of [CACHE, LOOK]) {
    if (!(await caches.has(name))) continue;
    const cache = await caches.open(name);
    for (const req of await cache.keys()) {
      const res = await cache.match(req, { ignoreVary: true });
      if (res && expired(res)) await cache.delete(req);
    }
  }
}
const expired = (res) => Date.now() - Number(res.headers.get(STAMP) || 0) > MAX_AGE_MS;

/**
 * Kopia odpowiedzi z chwilą zapisu (do usuwania starych). Kopię treści trzeba wziąć OD RAZU (`clone` przed pierwszym
 * `await`), bo przeglądarka zaczyna czytać odpowiedź, gdy tylko ją dostanie — potem sklonować się już nie da.
 */
function store(key, res, name = CACHE) {
  if (!res || res.status !== 200 || res.type !== "basic" || res.redirected) return Promise.resolve();
  const copy = res.clone();
  const headers = new Headers(res.headers);
  headers.set(STAMP, String(Date.now()));
  return copy
    .blob()
    .then((body) => caches.open(name).then((cache) => cache.put(key, new Response(body, { status: 200, statusText: res.statusText, headers }))))
    .catch(() => {});
}

async function saved(key, loose, name = CACHE) {
  if (!(await caches.has(name))) return undefined;
  const cache = await caches.open(name);
  const hit = (await cache.match(key, { ignoreVary: true })) || (loose ? await cache.match(key, { ignoreVary: true, ignoreSearch: true }) : undefined);
  if (hit && expired(hit)) {
    await cache.delete(key);
    return undefined;
  }
  return hit;
}

const offlinePage = () =>
  new Response(
    '<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brak połączenia</title>' +
      '<body style="font-family:system-ui,sans-serif;background:#f7f2ea;color:#2a221a;margin:0;padding:48px 20px;max-width:28rem;margin-inline:auto">' +
      '<h1 style="font-size:1.25rem">Brak połączenia z internetem</h1>' +
      "<p>Tej strony nie ma jeszcze w pamięci urządzenia. Bez zasięgu działają strony, które były wcześniej otwarte na tym urządzeniu.</p>" +
      '<p><a href="/drzewo" style="color:#985a06;font-weight:600">Wróć do drzewa</a></p></body></html>',
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

/** Najpierw sieć; bez sieci (albo gdy nie odpowiada kilka sekund) — kopia z urządzenia. */
async function networkFirst(event, key, page) {
  const fromNet = fetch(event.request).then((res) => {
    event.waitUntil(store(key, res));
    return res;
  });
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, null));
  try {
    const first = await Promise.race([fromNet, slow]);
    if (first) return first;
    return (await saved(key, page)) || (await fromNet);
  } catch (e) {
    const hit = await saved(key, page);
    if (hit) return hit;
    if (page) return offlinePage();
    throw e;
  }
}

async function cacheFirst(event, key, name) {
  const hit = await saved(key, false, name);
  if (hit) return hit;
  const res = await fetch(event.request);
  event.waitUntil(store(key, res, name));
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Przejścia wewnątrz aplikacji (RSC) zostają przy sieci: bez niej Next.js sam otwiera stronę od nowa, a ta jest w pamięci.
  if (req.headers.get("rsc") || url.searchParams.has("_rsc")) return;
  const key = url.pathname + url.search;
  if (isLook(url.pathname)) event.respondWith(cacheFirst(event, key, LOOK));
  else if (isThumb(url.pathname)) event.respondWith(cacheFirst(event, key, CACHE));
  else if (req.mode === "navigate" && isPage(url.pathname)) event.respondWith(networkFirst(event, key, true));
  else if (isData(url.pathname)) event.respondWith(networkFirst(event, key, false));
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  const reply = (msg) => event.ports[0] && event.ports[0].postMessage(msg);
  // Po włączeniu: główne strony od razu do pamięci, żeby działały bez wcześniejszego otwierania.
  if (data.type === "zapisz" && Array.isArray(data.urls)) {
    event.waitUntil(
      Promise.all(
        data.urls
          .filter((u) => typeof u === "string" && u.startsWith("/") && isPage(new URL(u, self.location.origin).pathname))
          .slice(0, 12)
          .map((u) =>
            fetch(u, { credentials: "same-origin", headers: { accept: "text/html" } })
              .then((res) => (res.status === 200 && !res.redirected ? store(u, res).then(() => 1) : 0))
              .catch(() => 0),
          ),
      ).then((done) => reply({ ok: true, saved: done.reduce((a, b) => a + b, 0) })),
    );
  }
});
