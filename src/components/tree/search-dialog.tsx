"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { apiGet } from "@/components/edit/api";
import { FOUND_MIN, type Found, type FoundGroup } from "@/lib/search/found";
import { searchTerms } from "@/lib/search/normalize";
import type { TreePerson } from "@/lib/tree/model";
import { searchPersons, type SearchEntry } from "@/lib/tree/relations";
import { SEX_BORDER, cardName, personSubtitle } from "./person-node";

type Row = { person: string } | { found: Found; group: FoundGroup };
const HEAD = "px-3 pt-2.5 pb-1 text-[11.5px] font-semibold tracking-wide text-muted uppercase";

/**
 * Wyszukiwarka na płótnie (Ctrl F / ⌘F lub „/”): osoby od razu (z drzewa w przeglądarce), a po chwili także miejsca,
 * dokumenty i zdjęcia, ciekawostki i opowieści (`GET /api/szukaj`). Puste pole pokazuje ostatnio oglądane osoby.
 */
export function SearchDialog({
  entries,
  persons,
  recent,
  personsOnly = false,
  onPick,
  onClose,
}: {
  entries: SearchEntry[];
  persons: Map<string, TreePerson>;
  /** Ostatnio oglądane na tym urządzeniu (od najnowszej). */
  recent: string[];
  /** Wachlarz i wykres potomków: wybór osoby do środka — bez miejsc, dokumentów i opowieści. */
  personsOnly?: boolean;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const empty = !query.trim();
  const found = useMemo(() => searchPersons(entries, query, 30), [entries, query]);
  const lately = useMemo(() => recent.filter((id) => persons.has(id)), [recent, persons]);

  // Reszta: z serwera, z opóźnieniem — odpowiedź na stare zapytanie jest pomijana.
  const wanted = searchTerms(query).join(" ");
  const [other, setOther] = useState<{ q: string; groups: FoundGroup[] } | null>(null);
  useEffect(() => {
    if (personsOnly || wanted.replaceAll(" ", "").length < FOUND_MIN) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      apiGet<{ groups: FoundGroup[] }>(`/api/szukaj?q=${encodeURIComponent(wanted)}`, ctrl.signal)
        .then((r) => setOther({ q: wanted, groups: r.groups }))
        .catch(() => {
          /* same osoby też są wynikiem — bez komunikatu o błędzie */
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [wanted, personsOnly]);
  const groups = useMemo(() => (other && other.q === wanted ? other.groups : []), [other, wanted]);
  const waiting = !personsOnly && !empty && wanted.replaceAll(" ", "").length >= FOUND_MIN && other?.q !== wanted;

  const rows = useMemo<Row[]>(
    () => [...(empty ? lately : found).map((person) => ({ person })), ...(empty ? [] : groups.flatMap((group) => group.items.map((item) => ({ found: item, group }))))],
    [empty, lately, found, groups],
  );
  const current = Math.min(active, rows.length - 1);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const pick = (row: Row | undefined) => {
    if (!row) return;
    if ("person" in row) onPick(row.person);
    else {
      onClose();
      router.push(row.found.href);
    }
  };

  return (
    // Rozwija się w miejscu pola „Szukaj…” (lewy górny róg płótna) — jedno miejsce wyszukiwania, nie drugie okno.
    <div className="absolute inset-0 z-30 bg-black/10" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={personsOnly ? "Szukaj osoby" : "Szukaj osoby, miejsca, dokumentu"}
        className="absolute inset-x-3 top-3 overflow-hidden rounded-[var(--radius-card)] border border-accent bg-surface shadow-[var(--shadow-card)] sm:right-auto sm:w-[28rem]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive(Math.min(current + 1, rows.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive(Math.max(current - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(rows[current]);
          }
        }}
      >
        <div className="flex items-center gap-2 border-b border-border px-3">
          <span aria-hidden="true" className="text-lg text-muted">
            ⌕
          </span>
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={listId}
            aria-activedescendant={rows[current] ? `${listId}-${current}` : undefined}
            aria-label={personsOnly ? "Szukaj osoby" : "Szukaj osoby, miejsca, dokumentu"}
            placeholder={personsOnly ? "Imię, nazwisko, przydomek…" : "Osoba, miejsce, dokument, słowo…"}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            className="h-11 min-w-0 flex-1 bg-transparent text-base"
            // Ramka całego pola (akcent) już pokazuje fokus — bez drugiej obwódki z globalnego :focus-visible.
            style={{ outline: "none" }}
          />
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2 py-1 text-xs text-muted">
            Esc
          </button>
        </div>
        <ul id={listId} role="listbox" aria-label="Wyniki" className="max-h-[min(64vh,32rem)] overflow-y-auto pb-1 empty:hidden" data-testid="wyniki-szukania">
          {empty && lately.length ? (
            <li role="presentation" className={HEAD}>
              Ostatnio oglądane
            </li>
          ) : null}
          {!empty && rows.length === 0 && !waiting ? <li role="presentation" className="px-4 py-6 text-center text-muted">{personsOnly ? "Nikogo nie znaleziono." : "Nic nie znaleziono."}</li> : null}
          {!empty && found.length && groups.length ? (
            <li role="presentation" className={HEAD}>
              Osoby
            </li>
          ) : null}
          {rows.map((row, i) => {
            const selected = i === current;
            const common = {
              id: `${listId}-${i}`,
              role: "option" as const,
              "aria-selected": selected,
              onMouseEnter: () => setActive(i),
              onClick: () => pick(row),
            };
            if ("person" in row) {
              const p = persons.get(row.person)!;
              return (
                <li key={row.person} {...common} className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${selected ? "bg-accent-soft" : ""}`}>
                  <span aria-hidden="true" className={`h-8 w-1 shrink-0 rounded-full border-l-[3px] ${SEX_BORDER[p.sex]}`} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {cardName(p, true)}
                      {p.nickname ? <span className="font-normal text-muted"> „{p.nickname}”</span> : null}
                    </span>
                    <span className="block truncate text-[13px] text-muted">{[personSubtitle(p), p.occupation].filter(Boolean).join(" · ")}</span>
                  </span>
                </li>
              );
            }
            const first = row.group.items[0] === row.found;
            return (
              <li key={`${row.group.kind}:${row.found.id}`} role="presentation">
                {first ? (
                  <div className={HEAD}>
                    {row.group.label}
                    {row.group.total > row.group.items.length ? <span className="font-normal normal-case"> · pierwsze {row.group.items.length} z {row.group.total}</span> : null}
                  </div>
                ) : null}
                <div {...common} data-rodzaj={row.group.kind} className={`cursor-pointer px-3 py-2 ${selected ? "bg-accent-soft" : ""}`}>
                  <span className="block truncate font-medium">{row.found.title}</span>
                  {row.found.note ? <span className="block truncate text-[13px] text-muted">{row.found.note}</span> : null}
                </div>
              </li>
            );
          })}
          {waiting ? (
            <li role="presentation" className="px-3 py-2 text-[13px] text-muted">
              Szukam też w miejscach, dokumentach i opowieściach…
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
