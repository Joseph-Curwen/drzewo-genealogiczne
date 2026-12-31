import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { JOURNAL_PAGE_SIZE, loadEvents, loadLogins } from "@/lib/security/journal-queries";
import { countryName, describeEvent, describeLogin, describeUserAgent, journalTime, parseLoginFilter, parsePage } from "@/lib/security/journal";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dziennik logowań" };

/**
 * Dziennik logowań (E7, tylko administrator — layout `/admin`): próby logowania z `login_attempts` (udane i nieudane)
 * oraz pozostałe zdarzenia z `security_log`. Tylko do odczytu — wpisów nie da się zmienić ani usunąć (trigger w bazie).
 */
export default async function JournalPage({ searchParams }: PageProps<"/admin/dziennik">) {
  await requirePage("admin");
  const params = await searchParams;
  const filter = parseLoginFilter(params.pokaz);
  const page = parsePage(params.strona);
  const eventsPage = parsePage(params.zdarzenia);
  const database = db();
  const [logins, events] = await Promise.all([loadLogins(database, { filter, page }), loadEvents(database, { page: eventsPage })]);

  const href = (p: { pokaz?: string; strona?: number; zdarzenia?: number }) => {
    const q = new URLSearchParams();
    const f = p.pokaz ?? filter;
    if (f !== "wszystkie") q.set("pokaz", f);
    const s = p.strona ?? page;
    if (s > 1) q.set("strona", String(s));
    const z = p.zdarzenia ?? eventsPage;
    if (z > 1) q.set("zdarzenia", String(z));
    const qs = q.toString();
    return `/admin/dziennik${qs ? `?${qs}` : ""}`;
  };
  const pages = (total: number) => Math.max(1, Math.ceil(total / JOURNAL_PAGE_SIZE));
  const tab = (active: boolean) =>
    `inline-flex h-9 items-center rounded-full px-3.5 text-sm font-medium ${active ? "bg-accent text-on-accent" : "border border-border hover:bg-bg"}`;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      <p className="mb-2 text-sm">
        <Link href="/admin" className="text-accent underline-offset-2 hover:underline">
          ‹ Administracja
        </Link>
      </p>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Dziennik logowań</h1>
      <p className="mb-5 text-sm text-muted">
        Godziny według czasu polskiego. Kraj i adres IP podaje Vercel — przy telefonie w sieci komórkowej adres często się zmienia, a kraj bywa
        przybliżony. Wpisów nie da się zmienić ani usunąć.
      </p>

      <section aria-labelledby="proby">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 id="proby" className="mr-2 text-lg font-semibold">
            Próby logowania
          </h2>
          <Link href={href({ pokaz: "wszystkie", strona: 1 })} className={tab(filter === "wszystkie")} aria-current={filter === "wszystkie" ? "page" : undefined}>
            Wszystkie
          </Link>
          <Link href={href({ pokaz: "nieudane", strona: 1 })} className={tab(filter === "nieudane")} aria-current={filter === "nieudane" ? "page" : undefined}>
            Tylko nieudane
          </Link>
        </div>
        {logins.rows.length === 0 ? (
          <p className="text-sm text-muted">{filter === "nieudane" ? "Brak nieudanych prób." : "Brak wpisów."}</p>
        ) : (
          <ul className="divide-y divide-border rounded-[var(--radius-sheet)] border border-border bg-surface" data-testid="lista-logowan">
            {logins.rows.map((r) => {
              const d = describeLogin(r);
              const country = countryName(r.country);
              return (
                <li key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                  <span className="w-40 shrink-0 text-[13px] text-muted tabular-nums">{journalTime(r.at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`font-medium ${r.success ? "" : "text-danger"}`}>{d.title}</span>
                    {d.detail ? <span className="text-muted"> — {d.detail}</span> : null}
                    <span className="block text-[13px] text-muted">
                      {[describeUserAgent(r.userAgent), country, r.ip].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Pager page={page} pages={pages(logins.total)} total={logins.total} link={(n) => href({ strona: n })} />
      </section>

      <section aria-labelledby="zdarzenia" className="mt-8">
        <h2 id="zdarzenia" className="mb-3 text-lg font-semibold">
          Inne zdarzenia
        </h2>
        {events.rows.length === 0 ? (
          <p className="text-sm text-muted">Brak wpisów.</p>
        ) : (
          <ul className="divide-y divide-border rounded-[var(--radius-sheet)] border border-border bg-surface" data-testid="lista-zdarzen">
            {events.rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="w-40 shrink-0 text-[13px] text-muted tabular-nums">{journalTime(r.at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{describeEvent(r)}</span>
                  <span className="block text-[13px] text-muted">
                    {[describeUserAgent(r.userAgent), countryName(r.country), r.ip].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Pager page={eventsPage} pages={pages(events.total)} total={events.total} link={(n) => href({ zdarzenia: n })} />
      </section>
    </main>
  );
}

function Pager({ page, pages, total, link }: { page: number; pages: number; total: number; link: (n: number) => string }) {
  if (pages <= 1) return null;
  const btn = "inline-flex h-9 items-center rounded-full border border-border px-3.5 text-sm font-medium hover:bg-bg";
  return (
    <nav aria-label="Strony" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      {page > 1 ? (
        <Link href={link(page - 1)} className={btn}>
          ‹ Nowsze
        </Link>
      ) : null}
      <span className="text-muted">
        Strona {Math.min(page, pages)} z {pages} (wpisów: {total})
      </span>
      {page < pages ? (
        <Link href={link(page + 1)} className={btn}>
          Starsze ›
        </Link>
      ) : null}
    </nav>
  );
}
