import type { Metadata } from "next";
import Link from "next/link";
import { Columns, HBars, StatCard } from "@/components/stats/charts";
import { PageTabs } from "@/components/ui/page-tabs";
import { requirePage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { plural } from "@/lib/persons/format";
import { familyStats, type Bar } from "@/lib/stats";
import { loadTree } from "@/lib/tree/queries";

export const metadata: Metadata = { title: "Rodzina w liczbach" };

const num = (v: number) => v.toLocaleString("pl-PL", { maximumFractionDigits: 1 });
/** „62 lata”, „62,4 roku” (ułamek zawsze z „roku”). */
const yearsText = (v: number) => `${num(v)} ${Number.isInteger(v) ? plural(v, "rok", "lata", "lat") : "roku"}`;
const people = (n: number) => `${n} ${plural(n, "osoby", "osób", "osób")}`;
const persons = (n: number) => `${n} ${plural(n, "osoba", "osoby", "osób")}`;

/** „Rodzina w liczbach”: zestawienia wyliczone z drzewa (długość życia, śluby, dzieci, imiona, miesiące urodzin). */
export default async function StatsPage() {
  await requirePage("viewer");
  const s = familyStats(await loadTree(db()));
  const ageTip = (who: string) => (b: Bar) => `${b.label}: ${who} średnio ${yearsText(b.value)} (z ${people(b.n ?? 0)})`;
  const hasWeddings = s.marriage.maleAll || s.marriage.femaleAll;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 sm:py-6">
      <PageTabs
        label="Ciekawostki i liczby"
        className="mb-4"
        tabs={[
          { href: "/ciekawostki", label: "Ciekawostki", current: false },
          { href: "/ciekawostki/liczby", label: "Rodzina w liczbach", current: true },
          { href: "/ciekawostki/nowosci", label: "Co nowego", current: false },
        ]}
      />
      <h1 className="text-2xl font-semibold tracking-tight">Rodzina w liczbach</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Wszystko policzone z tego, co jest wpisane w drzewie. Do średnich wchodzą tylko osoby z pewnymi datami, dlatego przy każdej widać, z ilu osób jest liczona.
      </p>

      <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" data-testid="kafle-liczb">
        {s.tiles.map((t) => {
          const body = (
            <>
              <span className="block text-[12.5px] text-muted">{t.label}</span>
              <span className="mt-0.5 block text-2xl font-semibold tracking-tight tabular-nums">{t.value}</span>
              {t.note ? <span className="block text-[12px] text-muted">{t.note}</span> : null}
            </>
          );
          const cls = "block h-full rounded-[var(--radius-card)] border border-border bg-surface px-3.5 py-3 shadow-[var(--shadow-soft)]";
          return (
            <li key={t.label}>
              {t.href ? (
                <Link href={t.href} className={`${cls} hover:bg-bg`}>
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {s.lifespan.length ? (
          <StatCard
            title="Jak długo żyli"
            note={
              <>
                Średnia długość życia dorosłych (od 18 lat) według lat urodzenia.
                {s.lifespanAll ? ` Razem: ${yearsText(s.lifespanAll.value)}, z ${people(s.lifespanAll.n)}.` : ""}
              </>
            }
          >
            <HBars bars={s.lifespan} tip={ageTip("urodzeni w tych latach żyli")} value={(b) => yearsText(b.value)} />
          </StatCard>
        ) : null}

        {s.children.length ? (
          <StatCard
            title="Ile dzieci w rodzinie"
            note={
              <>
                Liczba rodzin z daną liczbą dzieci wpisanych w drzewie.
                {s.childrenAll ? ` Średnio ${num(s.childrenAll.value)} dziecka na rodzinę.` : ""}
                {s.largest ? (
                  <>
                    {" "}
                    <Link href={`/rodzina/${s.largest.unionId}`} className="text-accent underline underline-offset-2">
                      Największa rodzina: {s.largest.count} dzieci
                    </Link>
                    .
                  </>
                ) : null}
              </>
            }
          >
            <Columns bars={s.children} tip={(b) => `${b.label} ${plural(Number.parseInt(b.label, 10), "dziecko", "dzieci", "dzieci")}: ${b.value} ${plural(b.value, "rodzina", "rodziny", "rodzin")}`} />
            <p className="mt-6 text-center text-[12px] text-muted">liczba dzieci</p>
          </StatCard>
        ) : null}

        {hasWeddings ? (
          <StatCard title="W jakim wieku brali ślub" note="Średni wiek przy pierwszym ślubie według lat ślubu. Dwa osobne wykresy w tej samej skali lat." wide>
            <div className="grid gap-5 sm:grid-cols-2">
              {(
                [
                  ["Mężczyźni", s.marriage.male, s.marriage.maleAll, "mężczyźni mieli"],
                  ["Kobiety", s.marriage.female, s.marriage.femaleAll, "kobiety miały"],
                ] as const
              ).map(([title, bars, all, who]) => (
                <div key={title}>
                  <h3 className="mb-1.5 text-[13px] font-semibold">
                    {title}
                    {all ? <span className="font-normal text-muted"> · razem średnio {yearsText(all.value)}, z {people(all.n)}</span> : null}
                  </h3>
                  <HBars bars={bars} tip={ageTip(who)} value={(b) => yearsText(b.value)} />
                </div>
              ))}
            </div>
          </StatCard>
        ) : null}

        {s.maleNames.length ? (
          <StatCard title="Najczęstsze imiona męskie" note="Pierwsze imię. Kliknij imię, żeby zobaczyć te osoby.">
            <HBars bars={s.maleNames} tip={(b) => `${b.label}: ${persons(b.value)}`} />
          </StatCard>
        ) : null}
        {s.femaleNames.length ? (
          <StatCard title="Najczęstsze imiona żeńskie" note="Pierwsze imię. Kliknij imię, żeby zobaczyć te osoby.">
            <HBars bars={s.femaleNames} tip={(b) => `${b.label}: ${persons(b.value)}`} />
          </StatCard>
        ) : null}

        {s.namesByCentury.length ? (
          <StatCard title="Imiona w każdym stuleciu" note="Trzy najczęstsze imiona osób urodzonych w danym wieku." wide>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-sm" data-testid="imiona-wieki">
                <thead>
                  <tr className="border-b border-border text-[12px] tracking-wide text-muted uppercase">
                    <th scope="col" className="py-1.5 pr-3 font-semibold">
                      Wiek
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-semibold">
                      Męskie
                    </th>
                    <th scope="col" className="py-1.5 font-semibold">
                      Żeńskie
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.namesByCentury.map((r) => (
                    <tr key={r.century} className="border-b border-border last:border-b-0">
                      <th scope="row" className="py-2 pr-3 font-medium whitespace-nowrap">
                        {r.century}
                      </th>
                      {[r.male, r.female].map((list, i) => (
                        <td key={i} className="py-2 pr-3">
                          {list.length
                            ? list.map((b, j) => (
                                <span key={b.label}>
                                  {j ? ", " : ""}
                                  <Link href={b.href ?? "/osoby"} className="underline decoration-border underline-offset-2 hover:decoration-accent">
                                    {b.label}
                                  </Link>{" "}
                                  <span className="text-muted tabular-nums">({b.value})</span>
                                </span>
                              ))
                            : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </StatCard>
        ) : null}

        {s.monthsTotal ? (
          <StatCard title="W którym miesiącu się rodzili" note={`Urodzenia z dokładną datą: ${s.monthsTotal}.`} wide>
            <Columns bars={s.months} tip={(b) => `${b.label}: ${b.value} ${plural(b.value, "urodzenie", "urodzenia", "urodzeń")}`} short={(b) => b.label.slice(0, 3)} />
            <div className="h-6" />
          </StatCard>
        ) : null}

        {s.surnames.length ? (
          <StatCard title="Najliczniejsze nazwiska" note="Nazwisko od urodzenia. Kliknij, żeby zobaczyć tę rodzinę na drzewie.">
            <HBars bars={s.surnames} tip={(b) => `${b.label}: ${persons(b.value)}`} />
          </StatCard>
        ) : null}
        {s.birthPlaces.length ? (
          <StatCard title="Gdzie się rodzili" note="Miejsca urodzenia wpisane w drzewie.">
            <HBars bars={s.birthPlaces} tip={(b) => `${b.label}: ${b.value} ${plural(b.value, "urodzenie", "urodzenia", "urodzeń")}`} />
          </StatCard>
        ) : null}
      </div>
    </main>
  );
}
