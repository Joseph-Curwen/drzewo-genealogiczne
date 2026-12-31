"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CERTAINTIES, CERTAINTY_LABEL, familyOptions, filterCuriosities, ORDER_LABEL, sortCuriosities, splitTitle, type Certainty, type Curiosity, type CuriosityOrder } from "@/lib/curiosities/model";
import { LinkedText } from "@/components/links/linked-text";
import type { Links } from "@/lib/links/links";
import { CertaintyBadge, Stars } from "./curiosity";

const CHIP = "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap pointer-coarse:min-h-10";
const chip = (on: boolean) => `${CHIP} ${on ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"}`;

const SELECT = "h-11 w-full min-w-0 rounded-[10px] border border-border bg-surface px-3 text-base";

/** Rodzina, pewność i kolejność są w adresie: po powrocie z karty osoby albo dokumentu lista jest taka sama. */
function setParams(next: Record<string, string | null>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(next)) {
    if (v) p.set(k, v);
    else p.delete(k);
  }
  window.history.replaceState(null, "", p.size ? `?${p}` : window.location.pathname);
}

/**
 * Wszystkie ciekawostki z badań: szukanie, rodzina, pewność (łączą się), osobno te bez wskazanej osoby; kolejność od
 * najciekawszych. `families` — rodziny każdej osoby i nazwy rodzin.
 */
export function CuriositiesView({ items, links, families }: { items: Curiosity[]; links: Links; families: { of: Map<string, string[]>; labels: Map<string, string> } }) {
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const certainty = CERTAINTIES.find((c) => c === params.get("pewnosc")) ?? null;
  const setCertainty = (c: Certainty | null) => setParams({ pewnosc: c });
  const options = useMemo(() => familyOptions(items, families.of, families.labels), [items, families]);
  const family = options.find((o) => o.key === params.get("rodzina")) ?? null;
  const familyKey = family?.key ?? null;
  const rated = items.some((c) => c.interest);
  const orders: CuriosityOrder[] = rated ? ["najciekawsze", "najnowsze", "numer"] : ["numer", "najnowsze"];
  const order = orders.find((o) => o === params.get("kolejnosc")) ?? orders[0]!;
  const [loose, setLoose] = useState(false);
  // Telefon: filtry schowane pod przyciskiem, żeby od razu było widać pierwszą ciekawostkę. Komputer: zawsze widoczne.
  const [open, setOpen] = useState(false);
  const active = [family?.label, certainty ? CERTAINTY_LABEL[certainty] : null, loose ? "bez wskazanej osoby" : null].filter((x): x is string => !!x);
  const [target, setTarget] = useState<{ number: string } | null>(null);
  const matching = useMemo(
    () => sortCuriosities(filterCuriosities(items, { query, certainty: null, loose, family: familyKey ? { key: familyKey, of: families.of } : null }), order),
    [items, query, loose, familyKey, families, order],
  );
  const shown = certainty ? matching.filter((c) => c.certainty === certainty) : matching;
  const hasLoose = items.some((c) => !c.persons.length);

  // Odwołanie „zob. C72” do ciekawostki ukrytej przez filtr: najpierw znikają filtry (te z adresu usuwa sam odnośnik), potem
  // przewijamy. „Wstecz” wraca do wybranej rodziny.
  const pending = useRef<string | null>(null);
  const goTo = (number: string) => {
    pending.current = number;
    setQuery("");
    setLoose(false);
    setTarget({ number });
  };
  const onPage = (href: string) => {
    if (href.startsWith("/ciekawostki#")) goTo(decodeURIComponent(href.slice("/ciekawostki#".length)));
  };
  const plainAddress = !params.size;
  useEffect(() => {
    if (!pending.current || !plainAddress) return;
    document.getElementById(pending.current)?.scrollIntoView({ block: "center" });
    pending.current = null;
  }, [target, plainAddress]);

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">Ciekawostki</h1>
        <p className="text-sm text-muted" role="status" data-testid="ciekawostki-licznik">
          {shown.length === items.length ? `Razem: ${items.length}` : `Pokazano ${shown.length} z ${items.length}`}
        </p>
      </div>
      {items.length ? (
        <section aria-label="Filtry" className="mt-3 space-y-2.5">
          <div className="flex gap-2">
            <input
              type="search"
              aria-label="Szukaj w ciekawostkach"
              placeholder="Słowo, osoba, źródło, numer…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 w-full min-w-0 rounded-[10px] border border-border bg-surface px-3 text-base sm:w-96"
            />
            {items.length > 1 ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls="filtry-ciekawostek"
                onClick={() => setOpen((v) => !v)}
                className={`h-11 shrink-0 rounded-[10px] border px-4 text-sm font-medium sm:hidden ${active.length ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface"}`}
              >
                Filtry{active.length ? ` (${active.length})` : ""}
              </button>
            ) : null}
          </div>
          {active.length && !open ? (
            <p className="flex items-center gap-2 text-[13px] text-muted sm:hidden">
              <span className="min-w-0 flex-1">Wybrane: {active.join(", ")}</span>
              <button
                type="button"
                className="min-h-10 shrink-0 px-2 font-medium text-accent underline underline-offset-2"
                onClick={() => {
                  setLoose(false);
                  setParams({ rodzina: null, pewnosc: null });
                }}
              >
                Wyczyść
              </button>
            </p>
          ) : null}
          <div id="filtry-ciekawostek" className={`space-y-2.5 ${open ? "" : "max-sm:hidden"}`}>
            <div className="grid gap-2 min-[420px]:grid-cols-2">
              {options.length > 1 ? (
                <select
                  aria-label="Rodzina"
                  value={familyKey ?? ""}
                  onChange={(e) => {
                    setLoose(false);
                    setParams({ rodzina: e.target.value || null });
                  }}
                  className={SELECT}
                >
                  <option value="">Wszystkie rodziny</option>
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label} ({o.count})
                    </option>
                  ))}
                </select>
              ) : null}
              {items.length > 1 ? (
                <select aria-label="Kolejność" value={order} onChange={(e) => setParams({ kolejnosc: e.target.value === orders[0] ? null : e.target.value })} className={SELECT}>
                  {orders.map((o) => (
                    <option key={o} value={o}>
                      Kolejność: {ORDER_LABEL[o]}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            {family ? <p className="text-[13px] text-muted">Osoby urodzone z tym nazwiskiem oraz ich mężowie i żony.</p> : null}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pewność">
              {[null, ...CERTAINTIES].map((k) => (
                <button key={k ?? "wszystkie"} type="button" aria-pressed={certainty === k} onClick={() => setCertainty(k)} className={chip(certainty === k)}>
                  {k ? CERTAINTY_LABEL[k] : "wszystkie"}
                  <span className="text-[12px] tabular-nums opacity-75">{k ? matching.filter((c) => c.certainty === k).length : matching.length}</span>
                </button>
              ))}
              {hasLoose && !family ? (
                <button type="button" aria-pressed={loose} onClick={() => setLoose((v) => !v)} className={chip(loose)}>
                  bez wskazanej osoby
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}
      {shown.length ? (
        <ul className="mt-4 space-y-3" data-testid="lista-ciekawostek">
          {shown.map((c) => {
            const { title, rest } = splitTitle(c.body);
            return (
              <li
                key={c.id}
                id={c.number}
                className={`scroll-mt-24 rounded-[var(--radius-card)] border bg-surface p-4 shadow-[var(--shadow-soft)] target:border-accent ${target?.number === c.number ? "border-accent" : "border-border"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-muted tabular-nums">{c.number}</span>
                  <CertaintyBadge certainty={c.certainty} />
                  <Stars n={c.interest} />
                </div>
                {title ? <h2 className="mt-1 font-semibold"><LinkedText text={title} links={links} onPage={onPage} /></h2> : null}
                {rest ? (
                  <p className="mt-1 leading-relaxed whitespace-pre-line">
                    <LinkedText text={rest} links={links} onPage={onPage} />
                  </p>
                ) : null}
                {c.persons.length ? (
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    {c.persons.map((p) => (
                      <Link key={p.id} href={`/drzewo?osoba=${p.id}`} className="inline-flex min-h-8 items-center rounded-full border border-border px-3 text-[13px] font-medium hover:bg-bg pointer-coarse:min-h-10">
                        {p.name}
                      </Link>
                    ))}
                  </p>
                ) : null}
                {c.source ? <p className="mt-2 text-[13px] break-words text-muted">Źródło: <LinkedText text={c.source} links={links} onPage={onPage} /></p> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-10 text-center text-muted">
          {items.length ? "Nic nie pasuje do wybranych filtrów." : "Nie ma jeszcze żadnych ciekawostek. Pojawią się tu po wysłaniu folderu badań."}
        </p>
      )}
    </>
  );
}
