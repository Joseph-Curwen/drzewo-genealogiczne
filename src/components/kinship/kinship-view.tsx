"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PersonPicker } from "@/components/edit/person-picker";
import { cardName, personSubtitle, SEX_BORDER } from "@/components/tree/person-node";
import { kinIndex, relationship, stepLabel, type KinIndex, type Relation } from "@/lib/kinship";
import type { TreeData, TreePerson } from "@/lib/tree/model";

/** Wybór dwóch osób i wynik: nazwa, dopiski, wyjaśnienie, druga strona relacji, ścieżka. */
export function KinshipView({ tree, initialWho, initialFor }: { tree: TreeData; initialWho: string | null; initialFor: string | null }) {
  const persons = useMemo(() => new Map(tree.persons.map((p) => [p.id, p])), [tree]);
  const index = useMemo(() => kinIndex(tree), [tree]);
  const [who, setWho] = useState<string | null>(initialWho && persons.has(initialWho) ? initialWho : null);
  const [forId, setFor] = useState<string | null>(initialFor && persons.has(initialFor) ? initialFor : null);

  // Adres odzwierciedla wybór — można go wysłać rodzinie.
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [k, v] of [
      ["kto", who],
      ["dla", forId],
    ] as const) {
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [who, forId]);

  const relations = useMemo(() => (who && forId ? relationship(index, forId, who) : null), [index, who, forId]);
  const reverse = useMemo(() => (who && forId ? relationship(index, who, forId) : null), [index, who, forId]);
  const name = (id: string) => (persons.get(id) ? cardName(persons.get(id)!, true) : "?");

  return (
    <div className="space-y-5">
      <div className="grid gap-4 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)] sm:grid-cols-[1fr_auto_1fr] sm:items-end">
        <PersonPicker tree={tree} exclude={forId ? [forId] : []} value={who} onChange={setWho} label="Kim jest…" chosenLabel="Kim jest…" autoFocus={!who} />
        <button
          type="button"
          onClick={() => {
            setWho(forId);
            setFor(who);
          }}
          disabled={!who && !forId}
          className="inline-flex h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium hover:bg-bg disabled:opacity-40"
          aria-label="Zamień osoby miejscami"
          title="Zamień osoby miejscami"
        >
          ⇄
        </button>
        <PersonPicker tree={tree} exclude={who ? [who] : []} value={forId} onChange={setFor} label="…dla kogo?" chosenLabel="…dla" autoFocus={!!who && !forId} />
      </div>

      {who && forId && relations ? (
        <section aria-label="Wynik" data-testid="pokrewienstwo-wynik" className="rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
          {relations.length === 0 ? (
            <p className="text-muted">
              W drzewie nie ma znanego pokrewieństwa ani powinowactwa między tymi osobami.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted">
                Kim jest <strong className="font-medium text-fg">{name(who)}</strong> dla osoby <strong className="font-medium text-fg">{name(forId)}</strong>?
              </p>
              <RelationLine r={relations[0]} big />
              {relations.slice(1).map((r, i) => (
                <div key={i} className="mt-2">
                  <p className="text-[13px] text-muted">a także:</p>
                  <RelationLine r={r} />
                </div>
              ))}
              {reverse?.length ? (
                <p className="mt-3 border-t border-border pt-3 text-sm">
                  <span className="text-muted">W drugą stronę — {name(forId)} dla osoby {name(who)}: </span>
                  <strong className="font-semibold" data-testid="pokrewienstwo-odwrotnie">{reverse[0].term}</strong>
                  {reverse[0].details.length ? <span className="text-muted"> ({reverse[0].details.join(", ")})</span> : null}
                </p>
              ) : null}
              <PathList index={index} from={forId} r={relations[0]} persons={persons} />
              <Link
                href={`/drzewo?sciezka=${forId},${who}`}
                className="mt-4 inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
              >
                Pokaż ścieżkę na drzewie
              </Link>
            </>
          )}
        </section>
      ) : (
        <p className="text-sm text-muted">{who || forId ? "Wybierz drugą osobę." : "Zacznij od wpisania imienia lub nazwiska."}</p>
      )}
    </div>
  );
}

function PathList({ index, from, r, persons }: { index: KinIndex; from: string; r: Relation; persons: Map<string, TreePerson> }) {
  if (r.path.length < 2) return null;
  const items = [
    { id: from, label: "początek" },
    ...r.path.map((s) => ({
      id: s.to,
      label: stepLabel(index, s) + (s.relation && s.relation !== "biologiczne" ? ` (${s.relation === "wychowanek" ? "wychowanek" : "adopcja"})` : ""),
    })),
  ];
  return (
    <div className="mt-4">
      <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-muted uppercase">Ścieżka</h2>
      <ol className="relative ml-1 border-l border-border" data-testid="pokrewienstwo-sciezka">
        {items.map(({ id, label }, i) => {
          const p = persons.get(id);
          return (
            <li key={i} className="relative mb-2 pl-4 last:mb-0">
              <span className="absolute top-2 -left-[5px] h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
              <span className="text-[12px] text-muted">{label}</span>
              <Link
                href={`/drzewo?osoba=${id}`}
                className={`mt-0.5 flex min-w-0 items-center gap-2 rounded-[10px] border-[1.5px] bg-surface px-3 py-1.5 hover:bg-accent-soft ${p ? SEX_BORDER[p.sex] : ""}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p ? cardName(p, true) : "?"}</span>
                  {p ? <span className="block truncate text-[12px] text-muted">{personSubtitle(p)}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="mt-1 text-[12px] text-muted">Przy każdej osobie: kim jest dla osoby powyżej.</p>
    </div>
  );
}

function RelationLine({ r, big = false }: { r: Relation; big?: boolean }) {
  return (
    <div>
      <p className={big ? "mt-1 text-2xl font-semibold tracking-tight" : "text-lg font-semibold"} data-testid={big ? "pokrewienstwo-nazwa" : undefined}>
        {r.term}
      </p>
      {r.details.length || r.alias || r.explain ? (
        <p className="mt-1 flex flex-wrap gap-1.5 text-[13px]">
          {r.explain ? <span className="rounded-full bg-bg px-2.5 py-0.5">{r.explain}</span> : null}
          {r.alias ? <span className="rounded-full bg-bg px-2.5 py-0.5">inaczej: {r.alias}</span> : null}
          {r.details.map((d) => (
            <span key={d} className="rounded-full bg-accent-soft px-2.5 py-0.5">
              {d}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}
