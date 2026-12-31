"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { GenerationRange } from "@/lib/tree/generations";
import type { TreeViewFilter } from "@/lib/tree/view";

/*
  Ustawienia widoku drzewa zapamiętane na tym urządzeniu (localStorage): „Zacznij ode mnie”, „Pokaż tylko…”, liczba pokoleń,
  podpisy pokoleń i kolory gałęzi.
  Każdy w rodzinie ma swoje, nikomu innemu nic się nie zmienia. Bez dostępu do pamięci przeglądarki (tryb prywatny)
  działają do zamknięcia strony. Na serwerze i przy hydratacji: brak ustawienia.
*/

function deviceValue(key: string) {
  const listeners = new Set<() => void>();
  let memory: string | null = null;
  const read = () => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memory;
    }
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };
  const write = (value: string | null) => {
    memory = value;
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      /* zostaje stan w pamięci strony */
    }
    listeners.forEach((l) => l());
  };
  return { useRaw: () => useSyncExternalStore(subscribe, read, () => null), write };
}

const start = deviceValue("drzewo:zacznij-ode-mnie");
const view = deviceValue("drzewo:pokaz-tylko");
const generations = deviceValue("drzewo:pokolenia");
const rowLabels = deviceValue("drzewo:podpisy-pokolen");
const colors = deviceValue("drzewo:kolory-galezi");
const history = deviceValue("drzewo:tlo-historyczne");

/** Osoba, od której zaczyna się drzewo na tym urządzeniu („Zacznij ode mnie”). */
export function useMyStart(): [string | null, (personId: string | null) => void] {
  return [start.useRaw(), start.write];
}

function parseView(raw: string | null): TreeViewFilter | null {
  try {
    const v = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    if (v?.kind === "galaz" && typeof v.personId === "string") return { kind: "galaz", personId: v.personId };
    if (v?.kind === "nazwisko" && typeof v.key === "string") return { kind: "nazwisko", key: v.key };
  } catch {
    /* uszkodzony zapis — całe drzewo */
  }
  return null;
}
const setView = (next: TreeViewFilter | null) => view.write(next ? JSON.stringify(next) : null);

export function useTreeFilter(): [TreeViewFilter | null, (next: TreeViewFilter | null) => void] {
  const raw = view.useRaw();
  return [useMemo(() => parseView(raw), [raw]), setView];
}

function parseRange(raw: string | null): GenerationRange | null {
  try {
    const v = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    const count = (x: unknown) => (typeof x === "number" && x >= 0 ? x : null);
    if (typeof v?.personId === "string") {
      const open = Array.isArray(v.open) ? v.open.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
      return { personId: v.personId, up: count(v.up), down: count(v.down), open };
    }
  } catch {
    /* uszkodzony zapis — wszystkie pokolenia */
  }
  return null;
}
const setRange = (next: GenerationRange | null) => generations.write(next ? JSON.stringify(next) : null);

/** Ile pokoleń wokół której osoby (null = wszystkie). */
export function useGenerationRange(): [GenerationRange | null, (next: GenerationRange | null) => void] {
  const raw = generations.useRaw();
  return [useMemo(() => parseRange(raw), [raw]), setRange];
}

const setRowLabels = (on: boolean) => rowLabels.write(on ? null : "wyl");
/** Podpisy pokoleń z boku drzewa — włączone, dopóki ktoś ich nie wyłączy. */
export function useRowLabels(): [boolean, (on: boolean) => void] {
  return [rowLabels.useRaw() !== "wyl", setRowLabels];
}

/** Osoba, której czworo dziadków koloruje drzewo (null = bez kolorów). */
export function useBranchColors(): [string | null, (personId: string | null) => void] {
  return [colors.useRaw(), colors.write];
}

const setHistory = (on: boolean) => history.write(on ? null : "wyl");
/** Tło historyczne na osi czasu rodziny — włączone, dopóki ktoś go nie wyłączy. */
export function useHistoryBackdrop(): [boolean, (on: boolean) => void] {
  return [history.useRaw() !== "wyl", setHistory];
}

const recent = deviceValue("drzewo:ostatnio-ogladane");
const RECENT_MAX = 8;
function parseRecent(raw: string | null): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
/** Dopisuje osobę na początek „ostatnio oglądanych” (to urządzenie, najwyżej osiem). */
export function rememberPerson(personId: string) {
  let before: string[] = [];
  try {
    before = parseRecent(window.localStorage.getItem("drzewo:ostatnio-ogladane"));
  } catch {
    /* tryb prywatny — lista tylko w pamięci strony */
  }
  if (before[0] === personId) return;
  recent.write(JSON.stringify([personId, ...before.filter((id) => id !== personId)].slice(0, RECENT_MAX)));
}
/** Ostatnio oglądane osoby, od najnowszej. */
export function useRecentPersons(): string[] {
  const raw = recent.useRaw();
  return useMemo(() => parseRecent(raw), [raw]);
}

const never = () => () => {};
/** false na serwerze i przy hydratacji, potem true — dopiero wtedy znane są ustawienia z tego urządzenia. */
export const useOnDevice = () => useSyncExternalStore(never, () => true, () => false);
