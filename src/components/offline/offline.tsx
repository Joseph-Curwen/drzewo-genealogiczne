"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { btn } from "@/components/edit/fields";
import { Modal } from "@/components/edit/modal";
import { OFFLINE_CACHE as CACHE, OFFLINE_LOOK } from "./offline-clear";

/*
  „Działaj bez zasięgu”: strony otwarte na tym urządzeniu działają także bez internetu (np. na cmentarzu). Włącza to
  świadomie każda osoba na własnym urządzeniu — dopiero wtedy rejestrowany jest service worker (`public/sw.js`), który
  zapisuje otwierane strony w pamięci przeglądarki. Ekran logowania (wylogowanie, wygasła sesja) czyści tę pamięć.
*/

const KEY = "drzewo:bez-zasiegu";
/** Strony zapisywane od razu po włączeniu. */
const MAIN_PAGES = ["/drzewo", "/osoby", "/mapa?warstwa=groby", "/mapa", "/ciekawostki", "/kronika", "/os-czasu", "/galeria"];

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function isOn(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
const supported = () => typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof caches !== "undefined";

function ask(worker: ServiceWorker, message: unknown): Promise<{ ok?: boolean; saved?: number }> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve({}), 30000);
    channel.port1.onmessage = (e) => {
      window.clearTimeout(timer);
      resolve(e.data as { ok?: boolean; saved?: number });
    };
    worker.postMessage(message, [channel.port2]);
  });
}

async function enable(): Promise<number> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const ready = await navigator.serviceWorker.ready;
  window.localStorage.setItem(KEY, "1");
  listeners.forEach((l) => l());
  const here = window.location.pathname + window.location.search;
  const { saved = 0 } = ready.active ? await ask(ready.active, { type: "zapisz", urls: [...new Set([here, ...MAIN_PAGES])] }) : {};
  return saved;
}

async function disable() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nic nie było zapisane */
  }
  listeners.forEach((l) => l());
  for (const name of [CACHE, OFFLINE_LOOK]) await caches.delete(name).catch(() => false);
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
}

// Okno żyje poza menu (w `OfflineBar`): menu zamyka się przy kliknięciu poza nim i zabrałoby okno ze sobą.
let dialogOpen = false;
const setOpen = (open: boolean) => {
  dialogOpen = open;
  listeners.forEach((l) => l());
};

/** Wiersz w menu (telefon, tablet): otwiera okno, w którym włącza się i wyłącza pracę bez zasięgu na tym urządzeniu. */
export function OfflineToggle() {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  const can = useSyncExternalStore(subscribe, supported, () => false);
  if (!can) return null;
  return (
    <button type="button" onClick={() => setOpen(true)} aria-pressed={on} data-testid="bez-zasiegu" className="flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-left font-medium hover:bg-bg">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-muted">
        <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />
      </svg>
      <span>{on ? "Bez zasięgu: włączone" : "Działaj bez zasięgu"}</span>
    </button>
  );
}

function OfflineDialog() {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  const open = useSyncExternalStore(subscribe, () => dialogOpen, () => false);
  const [state, setState] = useState<{ busy?: boolean; saved?: number; error?: string }>({});
  const turnOn = async () => {
    setState({ busy: true });
    try {
      setState({ saved: await enable() });
    } catch {
      setState({ error: "Nie udało się włączyć. Ta przeglądarka nie pozwala zapisywać stron (np. tryb prywatny)." });
    }
  };
  const turnOff = async () => {
    setState({ busy: true });
    await disable().catch(() => {});
    setState({});
    setOpen(false);
  };
  return (
    <>
      {open ? (
        <Modal title="Drzewo bez zasięgu" onClose={() => setOpen(false)} wide>
          <div className="grid gap-3 text-sm" data-testid="okno-bez-zasiegu">
            {on ? (
              <>
                <p>
                  <strong className="font-semibold">Włączone na tym urządzeniu.</strong>{" "}
                  {state.saved !== undefined ? `Zapisano ${state.saved} głównych stron. ` : ""}
                  Strony i karty osób, które otworzysz, będą działać także bez internetu — pokażą się w takim stanie, w jakim były ostatnio.
                </p>
                <p className="text-muted">Bez zasięgu nie działają: pełne zdjęcia i dokumenty (są miniatury), tło mapy, szukanie w treści i edycja. Wylogowanie usuwa zapisane strony.</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={btn.secondary} disabled={state.busy} onClick={() => void turnOff()}>
                    Wyłącz i usuń zapisane strony
                  </button>
                  <button type="button" className={btn.primary} onClick={() => setOpen(false)}>
                    Gotowe
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>Na cmentarzu albo u rodziny na wsi bywa słaby zasięg. Po włączeniu strony, które otworzysz na tym urządzeniu, będą działać także bez internetu.</p>
                <p className="rounded-[10px] bg-accent-soft px-3 py-2">
                  Dane rodziny zostaną wtedy w pamięci <strong className="font-semibold">tego urządzenia</strong> — do wylogowania albo wyłączenia tej opcji. Włącz tylko na własnym telefonie lub tablecie.
                </p>
                {state.error ? (
                  <p role="alert" className="rounded-[10px] bg-danger-soft px-3 py-2 text-danger">
                    {state.error}
                  </p>
                ) : null}
                <div className="flex justify-end gap-2">
                  <button type="button" className={btn.secondary} onClick={() => setOpen(false)}>
                    Anuluj
                  </button>
                  <button type="button" className={btn.primary} disabled={state.busy} onClick={() => void turnOn()}>
                    {state.busy ? "Zapisywanie stron…" : "Włącz na tym urządzeniu"}
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

const subscribeOnline = (l: () => void) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};

/**
 * W layoucie aplikacji: pilnuje, żeby włączona praca bez zasięgu miała swojego service workera (po aktualizacji strony),
 * a bez połączenia pokazuje pasek z wyjaśnieniem.
 */
export function OfflineBar() {
  const offline = useSyncExternalStore(subscribeOnline, () => !navigator.onLine, () => false);
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  useEffect(() => {
    if (on && supported()) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, [on]);
  return (
    <>
      <OfflineDialog />
      {offline ? (
        <div role="status" data-testid="pasek-bez-zasiegu" className="border-b border-border bg-accent-soft px-4 py-1.5 text-center text-[13px]">
          Brak połączenia z internetem. {on ? "Widzisz strony zapisane na tym urządzeniu — mogą być nieaktualne." : "Strona zadziała znowu, gdy wróci zasięg."}
        </div>
      ) : null}
    </>
  );
}
