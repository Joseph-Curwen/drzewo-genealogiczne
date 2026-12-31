"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { searchTerms } from "@/lib/search/normalize";
import { RowHint } from "./row-hint";

export type PersonRow = {
  id: string;
  name: string;
  initials: string;
  nickname: string | null;
  dead: boolean;
  sub: string;
  sex: "M" | "K" | "N";
  /** Tekst do szukania z bazy (`persons.search_text`): bez polskich znaków, małe litery. */
  text: string;
};

const SEX_BORDER = { M: "border-male", K: "border-female", N: "border-unknown" } as const;

/**
 * Lista osób, która zawęża się przy każdej literze (w przeglądarce, bez zapytań do serwera). Szukane słowo jest też
 * w adresie (`?q=`), więc „wstecz” z karty osoby wraca do tej samej listy.
 */
export function PersonsView({ persons }: { persons: PersonRow[] }) {
  const fromUrl = useSearchParams().get("q")?.slice(0, 100) ?? "";
  const [query, setQuery] = useState(fromUrl);
  // Adres zmieniony gdzie indziej (np. „Osoby” w menu) ustawia pole; nasz własny zapis — nie, bo cofałby pisanie.
  const [seen, setSeen] = useState(fromUrl);
  const [written, setWritten] = useState(fromUrl);
  if (fromUrl !== seen) {
    setSeen(fromUrl);
    if (fromUrl !== written) {
      setWritten(fromUrl);
      setQuery(fromUrl);
    }
  }

  const wanted = query.trim();
  const save = () => {
    if (wanted === written) return;
    setWritten(wanted);
    window.history.replaceState(null, "", wanted ? `?q=${encodeURIComponent(wanted)}` : window.location.pathname);
  };
  useEffect(() => {
    if (wanted === written) return;
    const timer = setTimeout(save, 300);
    return () => clearTimeout(timer);
  });

  // Przy bardzo długiej liście pisanie ma pierwszeństwo przed rysowaniem wyników.
  const deferred = useDeferredValue(wanted);
  const shown = useMemo(() => {
    const terms = searchTerms(deferred);
    return terms.length ? persons.filter((p) => terms.every((t) => p.text.includes(t))) : persons;
  }, [persons, deferred]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          Osoby{" "}
          <span role="status" className="text-base font-normal text-muted">
            ({deferred ? `${shown.length} z ${persons.length}` : persons.length})
          </span>
        </h1>
        <form
          role="search"
          className="w-full sm:w-auto"
          onSubmit={(e) => {
            // Lista jest już zawężona — Enter tylko chowa klawiaturę telefonu.
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <label htmlFor="q" className="sr-only">
            Szukaj osoby
          </label>
          <input
            id="q"
            name="q"
            type="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj: imię, nazwisko, przydomek…"
            className="h-11 w-full min-w-0 rounded-[var(--radius-card)] border border-border bg-surface px-3 text-base outline-none focus:border-accent sm:w-80"
          />
        </form>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">
          <p>{persons.length ? `Nikogo nie znaleziono dla „${deferred}”.` : "W drzewie nie ma jeszcze żadnych osób."}</p>
          {persons.length ? (
            <button type="button" className="mt-2 min-h-11 px-3 font-medium text-accent underline" onClick={() => setQuery("")}>
              Pokaż wszystkich
            </button>
          ) : null}
        </div>
      ) : (
        // Kliknięcie osoby zaraz po wpisaniu: adres zapisany od razu, żeby „wstecz” wróciło do wyników.
        <ul className="grid gap-2 sm:grid-cols-2" aria-label="Lista osób" onClickCapture={save}>
          {shown.map((p) => (
            <Row key={p.id} p={p} />
          ))}
        </ul>
      )}
    </>
  );
}

const Row = memo(function Row({ p }: { p: PersonRow }) {
  return (
    <li data-testid="osoba" className="min-w-0">
      {/* Kliknięcie → drzewo z otwartą kartą tej osoby (w trybie edycji od razu zakładka „Edycja”). */}
      <Link
        href={`/drzewo?osoba=${p.id}`}
        className={`flex min-w-0 items-center gap-3 rounded-[var(--radius-card)] border-[1.5px] bg-surface px-3 py-2.5 shadow-[var(--shadow-soft)] transition-colors hover:bg-accent-soft ${SEX_BORDER[p.sex]}`}
      >
        <span
          aria-hidden="true"
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[1.5px] bg-avatar text-[13px] font-semibold ${SEX_BORDER[p.sex]}`}
        >
          {p.initials}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold leading-tight">
            {p.name}
            {p.nickname ? <span className="font-normal text-muted"> „{p.nickname}”</span> : null}
            {p.dead ? (
              <span className="font-normal text-muted" title="nie żyje">
                {" "}
                †
              </span>
            ) : null}
          </p>
          {p.sub ? <p className="truncate text-sm text-muted">{p.sub}</p> : null}
        </div>
        <RowHint />
      </Link>
    </li>
  );
});
