"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Bulb } from "@/components/bulb";
import { dailyTrivia, today } from "@/lib/trivia";
import type { TreeData } from "@/lib/tree/model";

/*
  Okienko „Ciekawostka na dziś” w rogu płótna. Włączone albo wyłączone — zapamiętane na tym urządzeniu (localStorage);
  po wyłączeniu zostaje sama żarówka, którą można je włączyć z powrotem.
*/

const KEY = "drzewo:ciekawostki";
const listeners = new Set<() => void>();
let memory: "wl" | "wyl" | null = null;

function read(): "wl" | "wyl" {
  if (memory) return memory;
  try {
    return window.localStorage.getItem(KEY) === "wyl" ? "wyl" : "wl";
  } catch {
    return "wl";
  }
}
function save(next: "wl" | "wyl") {
  memory = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    /* tryb prywatny — zostaje w pamięci strony */
  }
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function TriviaCard({ tree, onSelect }: { tree: TreeData; onSelect: (personId: string) => void }) {
  // Serwer i hydratacja: nic (nie znamy ani ustawienia, ani daty u oglądającego).
  const state = useSyncExternalStore(subscribe, read, () => null);
  if (!state) return null;
  if (state === "wyl") {
    return (
      <button
        type="button"
        onClick={() => save("wl")}
        aria-label="Pokaż ciekawostkę"
        title="Pokaż ciekawostkę"
        data-testid="ciekawostka-wlacz"
        className="absolute bottom-17 left-3 z-10 grid h-11 w-11 place-items-center rounded-full border border-border bg-surface text-accent shadow-[var(--shadow-soft)] hover:bg-bg"
      >
        <Bulb />
      </button>
    );
  }
  return <TriviaBox tree={tree} onSelect={onSelect} />;
}

function TriviaBox({ tree, onSelect }: { tree: TreeData; onSelect: (personId: string) => void }) {
  const [day] = useState(() => today());
  const deck = useMemo(() => dailyTrivia(tree, day), [tree, day]);
  const [n, setN] = useState(0);
  const index = deck.length ? n % deck.length : 0;
  const item = deck[index];
  if (!item) return null;
  const { personId, href, label } = item.link;
  const linkClass = "inline-flex min-h-9 items-center font-semibold text-accent hover:underline pointer-coarse:min-h-11";
  return (
    <section
      aria-label="Ciekawostka"
      data-testid="ciekawostka"
      className="anim-wejscie absolute bottom-17 left-3 z-10 w-80 max-w-[calc(100%-5.5rem)] rounded-[var(--radius-card)] border border-border bg-surface pt-1 pr-1 pb-1 pl-3.5 text-[13px] shadow-[var(--shadow-card)]"
    >
      <div className="flex items-center gap-1.5">
        <span className="text-accent">
          <Bulb />
        </span>
        <h2 className="min-w-0 flex-1 font-semibold">{index === 0 ? "Ciekawostka na dziś" : "Czy wiesz, że…"}</h2>
        <button
          type="button"
          onClick={() => save("wyl")}
          aria-label="Wyłącz ciekawostki"
          title="Wyłącz ciekawostki"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg leading-none text-muted hover:bg-bg pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <p aria-live="polite" data-testid="ciekawostka-tekst" className="pr-2.5 text-sm leading-snug">
        {item.text}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-3 pr-1">
        {personId ? (
          <button type="button" onClick={() => onSelect(personId)} className={linkClass}>
            {label} ›
          </button>
        ) : (
          <Link href={href} className={linkClass}>
            {label} ›
          </Link>
        )}
        {deck.length > 1 ? (
          <button type="button" onClick={() => setN(index + 1)} className="inline-flex min-h-9 items-center rounded-full px-2.5 font-medium hover:bg-bg pointer-coarse:min-h-11">
            Następna
          </button>
        ) : null}
      </div>
    </section>
  );
}
