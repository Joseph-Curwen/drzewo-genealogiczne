"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/edit/modal";
import { PersonPicker } from "@/components/edit/person-picker";
import { ShareLink } from "@/components/ui/share-link";
import { fieldClass, SelectField } from "@/components/edit/fields";
import { normalizeSearch } from "@/lib/search/normalize";
import { plural } from "@/lib/persons/format";
import type { GenerationRange } from "@/lib/tree/generations";
import type { TreeData } from "@/lib/tree/model";
import type { SurnameOption, TreeViewFilter } from "@/lib/tree/view";

const PILL = "inline-flex min-h-11 items-center justify-center rounded-full border px-4 text-sm font-medium";
const OFF = "border-border hover:bg-bg";
const ON = "border-transparent bg-accent text-on-accent";

const ALL = "wszystkie";
const COUNTS = [...["0", "1", "2", "3", "4", "5", "6"].map((n) => [n, n === "0" ? "żadnego" : `${n} ${plural(Number(n), "pokolenie", "pokolenia", "pokoleń")}`] as const), [ALL, ALL] as const];
const toCount = (v: string) => (v === ALL ? null : Number(v));
const fromCount = (n: number | null | undefined, fallback: string) => (n === undefined ? fallback : n === null || n > 6 ? ALL : String(n));

/** „Widok drzewa”: od kogo zaczynać, ile pokoleń, kolory gałęzi, jedno nazwisko. Zapamiętywane na tym urządzeniu. */
export function ViewDialog({
  tree,
  me,
  who: initialWho,
  toGenerations,
  filter,
  range,
  rowLabels,
  colorsOf,
  canColor,
  surnames,
  onMe,
  onShowMe,
  onFilter,
  onRange,
  onRowLabels,
  onColors,
  share,
  onClose,
}: {
  tree: TreeData;
  me: string | null;
  /** Od kogo liczyć pokolenia i kolory, gdy nic jeszcze nie wybrano. */
  who: string | null;
  /** Otwarte z karty osoby — od razu część o pokoleniach. */
  toGenerations: boolean;
  filter: TreeViewFilter | null;
  range: GenerationRange | null;
  rowLabels: boolean;
  colorsOf: string | null;
  canColor: (personId: string) => boolean;
  onRange: (r: GenerationRange | null) => void;
  onRowLabels: (on: boolean) => void;
  onColors: (personId: string | null) => void;
  surnames: SurnameOption[];
  onMe: (id: string | null) => void;
  onShowMe: () => void;
  onFilter: (f: TreeViewFilter | null) => void;
  /** Adres drzewa z obecnym widokiem (gałąź, pokolenia, kolory, wybrana osoba). */
  share: () => string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [who, setWho] = useState(initialWho);
  const [up, setUp] = useState(fromCount(range?.up, "2"));
  const [down, setDown] = useState(fromCount(range?.down, "2"));
  const generations = useRef<HTMLElement>(null);
  useEffect(() => {
    if (toGenerations) generations.current?.scrollIntoView({ block: "start" });
  }, [toGenerations]);
  const colored = !!who && colorsOf === who;
  const shown = useMemo(() => {
    const q = normalizeSearch(query);
    return q ? surnames.filter((s) => normalizeSearch(s.label).includes(q)) : surnames;
  }, [surnames, query]);
  const myBranch = filter?.kind === "galaz" && filter.personId === me;
  return (
    <Modal title="Widok drzewa" onClose={onClose} wide>
      <section aria-labelledby="widok-start" data-testid="widok-start">
        <h3 id="widok-start" className="font-semibold">
          Zacznij ode mnie
        </h3>
        <p className="mb-3 text-[13px] text-muted">Znajdź siebie, a drzewo będzie otwierać się na Tobie. Zapamiętamy to tylko na tym urządzeniu.</p>
        <PersonPicker tree={tree} exclude={[]} value={me} onChange={onMe} label="Znajdź siebie" chosenLabel="Drzewo zaczyna się od" autoFocus={false} />
        {me ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={`${PILL} ${OFF}`} onClick={onShowMe}>
              Pokaż mnie na drzewie
            </button>
            <button type="button" aria-pressed={myBranch} className={`${PILL} ${myBranch ? ON : OFF}`} onClick={() => onFilter(myBranch ? null : { kind: "galaz", personId: me })}>
              Tylko moja gałąź
            </button>
          </div>
        ) : null}
      </section>
      <section ref={generations} aria-labelledby="widok-pokolenia" className="mt-5 scroll-mt-4 border-t border-border pt-4" data-testid="widok-pokolenia">
        <h3 id="widok-pokolenia" className="font-semibold">
          Pokolenia i gałęzie
        </h3>
        <p className="mb-3 text-[13px] text-muted">Tylko kilka pokoleń wokół jednej osoby. Dalsze odsłonisz krok po kroku plakietkami „+12 przodków” na brzegu drzewa.</p>
        <PersonPicker tree={tree} exclude={[]} value={who} onChange={setWho} label="Od kogo liczyć" chosenLabel="Liczone od" autoFocus={false} />
        {who ? (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <SelectField label="W górę (przodkowie)" value={up} onChange={setUp} options={COUNTS} />
              <SelectField label="W dół (potomkowie)" value={down} onChange={setDown} options={COUNTS} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={up === ALL && down === ALL}
                className={`${PILL} ${ON} disabled:opacity-40`}
                onClick={() => onRange({ personId: who, up: toCount(up), down: toCount(down), open: [] })}
              >
                Pokaż tylko te pokolenia
              </button>
              {range ? (
                <button type="button" className={`${PILL} ${OFF}`} onClick={() => onRange(null)}>
                  Wszystkie pokolenia
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={colored}
                disabled={!canColor(who)}
                className={`${PILL} ${colored ? ON : OFF} disabled:opacity-40`}
                onClick={() => onColors(colored ? null : who)}
              >
                Kolory czworga dziadków
              </button>
            </div>
            <p className="mt-2 text-[12px] text-muted">
              {canColor(who) ? "Kolory pokazują, przez którego z dziadków ktoś jest spokrewniony z tą osobą — jak w wachlarzu." : "Kolorów nie da się włączyć: ta osoba nie ma wpisanych rodziców."}
            </p>
          </>
        ) : null}
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" checked={rowLabels} onChange={(e) => onRowLabels(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          Podpisy pokoleń z boku drzewa
        </label>
      </section>
      <section aria-labelledby="widok-nazwisko" className="mt-5 border-t border-border pt-4" data-testid="widok-nazwisko">
        <h3 id="widok-nazwisko" className="font-semibold">
          Pokaż tylko jedno nazwisko
        </h3>
        <p className="mb-3 text-[13px] text-muted">Osoby urodzone z tym nazwiskiem, ich mężowie i żony. Gałąź wybranej osoby włączysz w jej karcie.</p>
        {surnames.length > 8 ? (
          <input type="search" aria-label="Szukaj nazwiska" placeholder="Szukaj nazwiska…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} mb-2`} />
        ) : null}
        <ul className="max-h-[38dvh] overflow-y-auto rounded-[10px] border border-border" aria-label="Nazwiska">
          {shown.length === 0 ? <li className="px-3 py-3 text-sm text-muted">Nie ma takiego nazwiska.</li> : null}
          {shown.map((s) => {
            const on = filter?.kind === "nazwisko" && filter.key === s.key;
            return (
              <li key={s.key} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onFilter(on ? null : { kind: "nazwisko", key: s.key })}
                  className={`flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left ${on ? "bg-accent text-on-accent" : "hover:bg-accent-soft"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{s.label}</span>
                  <span className={`shrink-0 text-[13px] ${on ? "" : "text-muted"}`}>{s.count}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {filter ? (
        <button type="button" className={`${PILL} ${ON} mt-4 w-full`} onClick={() => onFilter(null)}>
          Pokaż wszystkich
        </button>
      ) : null}
      <section aria-labelledby="widok-link" className="mt-5 border-t border-border pt-4" data-testid="widok-link">
        <h3 id="widok-link" className="font-semibold">
          Wyślij ten widok rodzinie
        </h3>
        <p className="mb-3 text-[13px] text-muted">Link otworzy drzewo ustawione tak jak teraz: ta sama gałąź lub nazwisko, pokolenia i kolory. U odbiorcy nic się nie zapisuje, a hasło nadal jest potrzebne.</p>
        <ShareLink href={share} title="Drzewo genealogiczne" label="Skopiuj link do tego widoku" className={`${PILL} ${OFF}`} testId="link-widoku" />
      </section>
    </Modal>
  );
}
