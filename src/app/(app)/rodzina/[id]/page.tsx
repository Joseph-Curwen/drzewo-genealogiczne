import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LinkedText } from "@/components/links/linked-text";
import { requirePage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatPl } from "@/lib/dates";
import { loadUnionEvents } from "@/lib/family/queries";
import { familySheet, lifeYears, type SheetLink, type SheetPartner } from "@/lib/family/sheet";
import { CHILD_RELATION_LABEL, EVENT_LABEL, UNION_TYPE_LABEL } from "@/lib/labels";
import { loadLinks } from "@/lib/links/queries";
import { displayName, plural } from "@/lib/persons/format";
import type { TreeFact, TreePerson } from "@/lib/tree/model";
import { loadTree } from "@/lib/tree/queries";

export const metadata: Metadata = { title: "Karta rodziny" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK = "underline decoration-border underline-offset-2 hover:decoration-accent";
const SEX_EDGE = { M: "border-l-male", K: "border-l-female", N: "border-l-unknown" } as const;

/** „12 marca 1850, Zalesie” — chrzest i pochówek zamiast urodzenia i śmierci są podpisane. */
function fact(f: TreeFact | null, substitute: string): string {
  if (!f) return "";
  const text = [formatPl(f.date), f.place].filter(Boolean).join(", ");
  return text && f.substitute ? `${substitute}: ${text}` : text;
}
const ageOf = (p: TreePerson) => {
  const n = lifeYears(p);
  if (n == null) return "";
  if (n === 0) return "poniżej roku";
  const approx = p.birth?.date?.qualifier !== "dokladna" || p.death?.date?.qualifier !== "dokladna";
  return `${approx ? "ok. " : ""}${n} ${plural(n, "rok", "lata", "lat")}`;
};

function PersonName({ p }: { p: TreePerson }) {
  return (
    <Link href={`/drzewo?osoba=${p.id}`} className={`font-semibold ${LINK}`}>
      {displayName(p)}
    </Link>
  );
}

function Families({ list, label }: { list: SheetLink[]; label: string }) {
  if (!list.length) return null;
  return (
    <>
      {label}
      {list.map((f, i) => (
        <span key={f.unionId}>
          {i ? ", " : ""}
          <Link href={`/rodzina/${f.unionId}`} className={`text-accent ${LINK}`}>
            {f.label}
          </Link>
        </span>
      ))}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function PartnerCard({ partner }: { partner: SheetPartner }) {
  const p = partner.person;
  const born = fact(p.birth, "chrzest");
  const died = fact(p.death, "pochówek");
  const age = ageOf(p);
  const o = partner.origin;
  return (
    <section aria-label={`${partner.role}: ${displayName(p)}`} data-testid="karta-rodziny-osoba" className={`rounded-[var(--radius-card)] border border-l-4 border-border bg-surface p-4 shadow-[var(--shadow-soft)] ${SEX_EDGE[p.sex]}`}>
      <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">{partner.role}</p>
      <h2 className="text-lg leading-snug tracking-tight">
        <PersonName p={p} />
      </h2>
      <dl className="mt-2 divide-y divide-border">
        <Row label="Urodzenie">{born || <span className="text-muted">nieznane</span>}</Row>
        {p.living ? null : <Row label="Śmierć">{died ? `${died}${age ? ` · ${age}` : ""}` : <span className="text-muted">data nieznana</span>}</Row>}
        {p.occupation ? <Row label="Zawód">{p.occupation}</Row> : null}
        <Row label="Rodzice">
          {o ? (
            <>
              {[o.father, o.mother].filter((x): x is TreePerson => !!x).map((x, i) => (
                <span key={x.id}>
                  {i ? " i " : ""}
                  <Link href={`/drzewo?osoba=${x.id}`} className={LINK}>
                    {displayName(x)}
                  </Link>
                </span>
              ))}{" "}
              <Link href={`/rodzina/${o.unionId}`} className={`text-[13px] whitespace-nowrap text-accent ${LINK}`}>
                karta ich rodziny ›
              </Link>
            </>
          ) : (
            <span className="text-muted">nie ma ich w drzewie</span>
          )}
        </Row>
        {partner.others.length ? (
          <Row label="Inne związki">
            <Families list={partner.others} label="" />
          </Row>
        ) : null}
      </dl>
    </section>
  );
}

/** „Karta rodziny”: jedno małżeństwo jak w arkuszu genealogicznym — rodzice, ślub i wszystkie dzieci w jednej tabeli. */
export default async function FamilyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("viewer");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [tree, events] = await Promise.all([loadTree(db()), loadUnionEvents(db(), id)]);
  const sheet = familySheet(tree, id);
  if (!sheet) notFound();
  const links = await loadLinks(db(), events.map((e) => e.description));
  const { union, partners, children } = sheet;
  const first = partners[0]?.person ?? children[0]?.person;
  const living = children.filter((c) => c.person.living).length;

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-4 sm:py-6" data-testid="karta-rodziny">
      <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">Karta rodziny · {UNION_TYPE_LABEL[union.type] === "nieznany" ? "związek" : UNION_TYPE_LABEL[union.type]}</p>
      <h1 className="mt-0.5 text-2xl leading-tight font-semibold tracking-tight">{sheet.title}</h1>
      <div className="mt-2 flex flex-wrap gap-2">
        {first ? (
          <Link href={`/drzewo?osoba=${first.id}`} className="inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-bg">
            Pokaż na drzewie
          </Link>
        ) : null}
        {partners[0] && children.length ? (
          <Link href={`/potomkowie?osoba=${partners[0].person.id}`} className="inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-bg">
            Wszyscy potomkowie
          </Link>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {partners.map((p) => (
          <PartnerCard key={p.person.id} partner={p} />
        ))}
        {partners.length === 1 ? (
          <section className="grid place-items-center rounded-[var(--radius-card)] border border-dashed border-border p-4 text-sm text-muted">Drugiej osoby nie ma w drzewie.</section>
        ) : null}
      </div>

      {events.length ? (
        <section aria-label="Zdarzenia rodziny" className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
          <h2 className="text-base font-semibold tracking-tight">Ślub i inne zdarzenia</h2>
          <ul className="mt-1 divide-y divide-border">
            {events.map((e) => (
              <li key={e.id} className="py-2 text-sm">
                <span className="font-medium">{e.type === "inne" ? (e.customLabel ?? "Inne") : (EVENT_LABEL[e.type] ?? e.type)}</span>
                {e.date || e.place ? <span> · {[formatPl(e.date), e.place].filter(Boolean).join(", ")}</span> : null}
                {e.description ? (
                  <p className="mt-0.5 text-[13px] text-muted">
                    <LinkedText text={e.description} links={links} />
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Dzieci" className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
        <h2 className="text-base font-semibold tracking-tight">
          Dzieci <span className="font-normal text-muted">({children.length}{living ? `, żyjących: ${living}` : ""})</span>
        </h2>
        {children.length ? (
          <>
            <div aria-hidden="true" className="mt-2 hidden grid-cols-[2rem_1.4fr_1.2fr_1.2fr_1.2fr] gap-3 border-b border-border pb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase sm:grid">
              <span>Lp.</span>
              <span>Imię i nazwisko</span>
              <span>Urodzenie</span>
              <span>Śmierć</span>
              <span>Własna rodzina</span>
            </div>
            <ol className="divide-y divide-border">
              {children.map((c, i) => {
                const p = c.person;
                const born = fact(p.birth, "chrzest");
                const died = fact(p.death, "pochówek");
                const age = ageOf(p);
                return (
                  <li key={p.id} data-testid="dziecko-rodziny" className="grid grid-cols-[2rem_1fr] gap-x-3 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[2rem_1.4fr_1.2fr_1.2fr_1.2fr]">
                    <span className="text-muted tabular-nums">{i + 1}.</span>
                    <span className="min-w-0">
                      <PersonName p={p} />
                      {c.relation !== "biologiczne" ? <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px]">{CHILD_RELATION_LABEL[c.relation]}</span> : null}
                    </span>
                    <span className="max-sm:col-start-2">
                      <span className="text-muted sm:hidden">ur. </span>
                      {born || <span className="text-muted">nieznane</span>}
                    </span>
                    <span className="max-sm:col-start-2">
                      {p.living ? (
                        <span className="text-muted">żyje</span>
                      ) : (
                        <>
                          <span className="text-muted sm:hidden">zm. </span>
                          {died || <span className="text-muted">data nieznana</span>}
                          {age ? <span className="text-muted"> · {age}</span> : null}
                        </>
                      )}
                    </span>
                    <span className="max-sm:col-start-2">
                      {c.families.length ? <Families list={c.families} label="z: " /> : <span className="text-muted max-sm:hidden">—</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">W drzewie nie ma dzieci tej pary.</p>
        )}
      </section>
    </main>
  );
}
