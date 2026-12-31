import type { Metadata } from "next";
import Link from "next/link";
import { PageTabs } from "@/components/ui/page-tabs";
import { requirePage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { groupNews, NEWS_DAYS, NEWS_LABEL, newsSummary, type NewsCounts, type NewsItem } from "@/lib/news";
import { loadNews, newsFloor } from "@/lib/news/queries";
import { loadTree } from "@/lib/tree/queries";

export const metadata: Metadata = { title: "Co nowego" };

function Item({ item }: { item: NewsItem }) {
  return (
    <li data-testid="nowosc">
      <Link href={item.href} className="group flex min-h-11 items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-bg">
        {item.thumb ? (
          // Miniatura przez serwer (jak w galerii); PDF bez miniatury zostaje pustym polem.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/pliki/${item.id}/miniatura`} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-[8px] border border-border bg-bg object-cover" />
        ) : null}
        <span className="min-w-0">
          <span className="block truncate font-medium underline decoration-border underline-offset-2 group-hover:decoration-accent">{item.title}</span>
          {item.note ? <span className="block truncate text-[13px] text-muted">{item.note}</span> : null}
        </span>
      </Link>
    </li>
  );
}

/**
 * „Co nowego”: co ostatnio dodano do drzewa (osoby, zdjęcia i dokumenty, opowieści, ciekawostki), dzień po dniu.
 * To nie historia zmian — bez poprawek, usunięć i bez tego, kto dodał. `?od=<chwila>` (z powiadomienia na drzewie)
 * zaznacza to, co przybyło od poprzedniej wizyty.
 */
export default async function NewsPage({ searchParams }: PageProps<"/ciekawostki/nowosci">) {
  await requirePage("viewer");
  const params = await searchParams;
  const now = new Date();
  const od = typeof params.od === "string" && !Number.isNaN(Date.parse(params.od)) ? newsFloor(now, params.od.slice(0, 40)).toISOString() : null;
  const items = await loadNews(db(), await loadTree(db()), newsFloor(now));
  const days = groupNews(items, od);
  const fresh = od ? items.filter((i) => i.at > od) : [];
  const counts: NewsCounts = { osoba: 0, plik: 0, opowiesc: 0, ciekawostka: 0 };
  for (const i of fresh) counts[i.kind] += 1;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6" data-testid="co-nowego">
      <PageTabs
        label="Ciekawostki i liczby"
        className="mb-4"
        tabs={[
          { href: "/ciekawostki", label: "Ciekawostki", current: false },
          { href: "/ciekawostki/liczby", label: "Rodzina w liczbach", current: false },
          { href: "/ciekawostki/nowosci", label: "Co nowego", current: true },
        ]}
      />
      <h1 className="text-2xl font-semibold tracking-tight">Co nowego</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Osoby, zdjęcia, dokumenty, opowieści i ciekawostki dodane w ostatnich {NEWS_DAYS} dniach, od najnowszych. Poprawek w istniejących wpisach tu nie widać.
      </p>
      {od ? (
        <p role="status" data-testid="nowe-od-wizyty" className="mt-3 rounded-[var(--radius-card)] border border-border bg-accent-soft px-4 py-2.5 text-sm">
          {fresh.length ? (
            <>
              Od Twojej poprzedniej wizyty przybyło: <strong className="font-semibold">{newsSummary(counts)}</strong>. Te dni mają znaczek „nowe”.
            </>
          ) : (
            "Od Twojej poprzedniej wizyty nic nie przybyło."
          )}
        </p>
      ) : null}

      {days.length === 0 ? <p className="mt-6 text-muted">W ostatnich {NEWS_DAYS} dniach niczego nie dodano.</p> : null}
      {days.map((day) => (
        <section key={day.day} aria-label={day.label} className="mt-5 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]" data-testid="dzien-nowosci">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            {day.label}
            {day.fresh ? <span className="rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-on-accent">nowe</span> : null}
          </h2>
          {day.groups.map((g) => (
            <div key={g.kind} className="mt-3">
              <h3 className="text-[12px] font-semibold tracking-wide text-muted uppercase">
                {NEWS_LABEL[g.kind]} <span className="font-normal normal-case">· {g.total}</span>
              </h3>
              <ul className="mt-1 grid gap-x-3 sm:grid-cols-2">
                {g.items.map((item) => (
                  <Item key={item.id} item={item} />
                ))}
              </ul>
              {g.total > g.items.length ? (
                <p className="mt-1 px-2 text-[13px] text-muted">
                  … i jeszcze {g.total - g.items.length}.{" "}
                  {g.kind === "plik" ? (
                    <Link href="/galeria" className="text-accent underline underline-offset-2">
                      Zobacz w galerii
                    </Link>
                  ) : g.kind === "osoba" ? (
                    <Link href="/osoby" className="text-accent underline underline-offset-2">
                      Zobacz listę osób
                    </Link>
                  ) : null}
                </p>
              ) : null}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
