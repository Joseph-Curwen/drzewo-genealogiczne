"use client";

import Link from "next/link";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ANNIVERSARY_KINDS, ANNIVERSARY_LABEL, anniversaryText, inDaysText, isRound, MONTHS_GEN, MONTHS_NOM, upcoming, type Anniversary, type AnniversaryKind, type Day } from "@/lib/calendar";

const CHIP = "inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 text-[13px] font-medium whitespace-nowrap pointer-coarse:min-h-10";
const chip = (on: boolean) => `${CHIP} ${on ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"}`;
const KIND_MARK: Record<AnniversaryKind, string> = { urodziny: "kat-urodziny", slub: "kat-slub", smierc: "kat-smierc" };

function Names({ item }: { item: Anniversary }) {
  return (
    <>
      {item.persons.map((p, i) => (
        <Fragment key={p.id}>
          {i ? " i " : ""}
          <Link href={`/drzewo?osoba=${p.id}`} className="font-medium underline decoration-border underline-offset-2 hover:decoration-accent">
            {p.name}
          </Link>
        </Fragment>
      ))}
    </>
  );
}

/**
 * Kalendarz rocznic: najbliższe u góry, niżej dwanaście miesięcy od bieżącego. `today` podaje serwer (czas polski),
 * więc wszyscy widzą ten sam „dziś”.
 */
export function CalendarView({ items, today, tabs }: { items: Anniversary[]; today: Day; tabs?: ReactNode }) {
  const [kinds, setKinds] = useState<Set<AnniversaryKind>>(() => new Set(ANNIVERSARY_KINDS));
  const [round, setRound] = useState(false);
  /** Rok, w którym wypadnie najbliższa taka rocznica (minione w tym roku — za rok). */
  const yearOf = (a: Anniversary) => (a.month > today.month || (a.month === today.month && a.day >= today.day) ? today.year : today.year + 1);
  const shown = useMemo(
    () => items.filter((a) => kinds.has(a.kind) && (!round || isRound(a, a.month > today.month || (a.month === today.month && a.day >= today.day) ? today.year : today.year + 1))),
    [items, kinds, round, today],
  );
  const next = useMemo(() => upcoming(shown, today, 6), [shown, today]);
  const months = Array.from({ length: 12 }, (_, i) => ((today.month - 1 + i) % 12) + 1);
  const present = ANNIVERSARY_KINDS.filter((k) => items.some((a) => a.kind === k));

  return (
    <div data-testid="kalendarz-rocznic">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Kalendarz rocznic</h1>
        {tabs}
      </div>
      <p className="mt-1 text-sm text-muted">Urodziny, rocznice ślubów i śmierci z pełną datą. Miesiące zaczynają się od bieżącego.</p>

      {!items.length ? (
        <p className="mt-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">W drzewie nie ma jeszcze zdarzeń z pełną datą (dzień, miesiąc i rok).</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Co pokazać">
            {present.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kinds.has(k)}
                className={chip(kinds.has(k))}
                onClick={() =>
                  setKinds((cur) => {
                    const n = new Set(cur);
                    if (n.has(k)) n.delete(k);
                    else n.add(k);
                    return n;
                  })
                }
              >
                {ANNIVERSARY_LABEL[k]}
              </button>
            ))}
            <button type="button" aria-pressed={round} className={chip(round)} onClick={() => setRound((v) => !v)}>
              Tylko okrągłe
            </button>
          </div>

          {next.length ? (
            <section aria-label="Najbliższe rocznice" className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]" data-testid="najblizsze-rocznice">
              <h2 className="text-base font-semibold tracking-tight">Najbliższe</h2>
              <ul className="mt-2 divide-y divide-border">
                {next.map(({ item, year, inDays }) => (
                  <li key={item.key} className="flex flex-wrap items-baseline gap-x-2 py-2 text-sm">
                    <span className={`w-20 shrink-0 text-[12.5px] font-semibold ${inDays === 0 ? "text-accent" : "text-muted"}`}>{inDaysText(inDays)}</span>
                    <span className="min-w-0 flex-1">
                      <Names item={item} />
                      <span className="text-muted">
                        {" "}
                        · {item.day} {MONTHS_GEN[item.month - 1]} · {anniversaryText(item, year)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <nav aria-label="Miesiące" className="sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-10 -mx-4 mt-4 flex gap-1 overflow-x-auto border-b border-border bg-bg/95 px-4 py-2 backdrop-blur">
            {months.map((m) => (
              <a key={m} href={`#miesiac-${m}`} className={`${CHIP} border-border bg-surface hover:bg-bg`}>
                {MONTHS_NOM[m - 1].slice(0, 3).toLowerCase()}
              </a>
            ))}
          </nav>

          {months.map((m) => {
            const list = shown.filter((a) => a.month === m);
            return (
              <section key={m} id={`miesiac-${m}`} aria-label={MONTHS_NOM[m - 1]} className="scroll-mt-32 pt-4">
                <h2 className="text-lg font-semibold tracking-tight">
                  {MONTHS_NOM[m - 1]}
                  <span className="ml-2 text-[13px] font-normal text-muted">{list.length || "nic"}</span>
                </h2>
                {list.length ? (
                  <ul className="mt-1.5 divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface">
                    {list.map((a) => {
                      const year = yearOf(a);
                      const isToday = a.month === today.month && a.day === today.day;
                      return (
                        <li key={a.key} data-testid="rocznica" className={`flex items-baseline gap-3 px-3 py-2 text-sm ${isToday ? "bg-accent-soft" : ""}`}>
                          <span className="w-6 shrink-0 text-right text-base font-semibold tabular-nums">{a.day}</span>
                          <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 self-start rounded-full ${KIND_MARK[a.kind]}`} />
                          <span className="min-w-0 flex-1">
                            <Names item={a} />
                            <span className="text-muted"> · {anniversaryText(a, year)}</span>
                            <span className="text-[12.5px] text-muted"> ({a.year})</span>
                            {isToday ? <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-on-accent">dziś</span> : null}
                            {isRound(a, year) ? <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[11.5px] font-medium">okrągła</span> : null}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </section>
            );
          })}
          <p className="mt-4 text-[12.5px] text-muted">
            <span aria-hidden="true" className="mr-1 inline-block h-2.5 w-2.5 rounded-full kat-urodziny" /> urodziny
            <span aria-hidden="true" className="mr-1 ml-3 inline-block h-2.5 w-2.5 rounded-full kat-slub" /> ślub
            <span aria-hidden="true" className="mr-1 ml-3 inline-block h-2.5 w-2.5 rounded-full kat-smierc" /> śmierć
          </p>
        </>
      )}
    </div>
  );
}
