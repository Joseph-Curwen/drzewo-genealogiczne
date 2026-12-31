"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/*
  Zwinięte gałęzie zapamiętane na tym urządzeniu (localStorage) — każdy członek rodziny zwija u siebie,
  nikomu innemu nic się nie zmienia. Gdy przeglądarka blokuje zapis (tryb prywatny), działa tylko w pamięci.
*/

const KEY = "drzewo:zwiniete-galezie";
const listeners = new Set<() => void>();
let memory = "[]";

function read(): string {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function parse(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  } catch {
    return [];
  }
}

export function useCollapsedBranches(): [string[], (next: string[]) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  const list = useMemo(() => parse(raw), [raw]);
  const set = useCallback((next: string[]) => {
    memory = JSON.stringify([...new Set(next)]);
    try {
      window.localStorage.setItem(KEY, memory);
    } catch {
      // brak dostępu do pamięci przeglądarki — zostaje stan w pamięci strony
    }
    for (const l of listeners) l();
  }, []);
  return [list, set];
}
