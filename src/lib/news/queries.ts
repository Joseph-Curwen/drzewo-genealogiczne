import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { displayName, lifeSpan } from "@/lib/persons/format";
import { storyUrl, type StoryKind } from "@/lib/stories/model";
import type { TreeData } from "@/lib/tree/model";
import { NEWS_DAYS, type NewsCounts, type NewsItem } from "./index";

/** Najwyżej tyle wpisów jednego rodzaju trafia na stronę (reszta jest starsza i tak). */
const MAX_ROWS = 600;

/** Początek okna nowości: nie dalej niż `NEWS_DAYS` wstecz. `od` z adresu albo z urządzenia — może być czymkolwiek. */
export function newsFloor(now: Date, since?: string | null): Date {
  const floor = now.getTime() - NEWS_DAYS * 24 * 3600 * 1000;
  const wanted = since ? Date.parse(since) : NaN;
  return new Date(Number.isNaN(wanted) ? floor : Math.min(Math.max(wanted, floor), now.getTime()));
}

const short = (text: string, max = 110) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Ile czego dodano od chwili `since` (bez kosza). */
export async function countNews(database: Db, since: Date): Promise<NewsCounts> {
  const at = since.toISOString();
  const [row] = await database.execute<NewsCounts>(sql`
    select
      (select count(*) from persons where deleted_at is null and created_at > ${at}::timestamptz)::int as osoba,
      (select count(*) from media where deleted_at is null and created_at > ${at}::timestamptz)::int as plik,
      (select count(*) from stories where deleted_at is null and created_at > ${at}::timestamptz)::int as opowiesc,
      (select count(*) from curiosities where deleted_at is null and created_at > ${at}::timestamptz)::int as ciekawostka`);
  return row ?? { osoba: 0, plik: 0, opowiesc: 0, ciekawostka: 0 };
}

/** Wpisy dodane od chwili `since`, od najnowszych. Osoby z drzewa (nazwisko i lata jak wszędzie), reszta z bazy. */
export async function loadNews(database: Db, tree: TreeData, since: Date): Promise<NewsItem[]> {
  const at = since.toISOString();
  const [people, files, stories, curiosities] = await Promise.all([
    database.execute<{ id: string; at: string }>(sql`select id, created_at::text as at from persons where deleted_at is null and created_at > ${at}::timestamptz order by created_at desc, id limit ${MAX_ROWS}`),
    database.execute<{ id: string; kind: string; caption: string | null; mime: string; at: string }>(
      sql`select id, kind, caption, mime_type as mime, created_at::text as at from media where deleted_at is null and created_at > ${at}::timestamptz order by created_at desc, id limit ${MAX_ROWS}`,
    ),
    database.execute<{ id: string; number: string; kind: StoryKind; title: string; at: string }>(
      sql`select id, number, kind, title, created_at::text as at from stories where deleted_at is null and created_at > ${at}::timestamptz order by created_at desc, id limit ${MAX_ROWS}`,
    ),
    database.execute<{ id: string; number: string; body: string; at: string }>(
      sql`select id, number, body, created_at::text as at from curiosities where deleted_at is null and created_at > ${at}::timestamptz order by created_at desc, id limit ${MAX_ROWS}`,
    ),
  ]);
  const byId = new Map(tree.persons.map((p) => [p.id, p]));
  const iso = (x: string) => new Date(x).toISOString();
  return [
    ...people.flatMap((r): NewsItem[] => {
      const p = byId.get(r.id);
      return p ? [{ kind: "osoba", id: r.id, title: displayName(p), note: lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath }) || null, href: `/drzewo?osoba=${r.id}`, at: iso(r.at) }] : [];
    }),
    ...files.map((f): NewsItem => ({
      kind: "plik",
      id: f.id,
      title: f.caption ? short(f.caption, 80) : f.kind === "dokument" || f.mime === "application/pdf" ? "Dokument bez podpisu" : "Zdjęcie bez podpisu",
      note: null,
      href: `/galeria?plik=${f.id}`,
      at: iso(f.at),
      thumb: true,
    })),
    ...stories.map((s): NewsItem => ({ kind: "opowiesc", id: s.id, title: short(s.title, 80), note: s.kind === "rozdzial" ? "rozdział kroniki" : null, href: storyUrl(s), at: iso(s.at) })),
    ...curiosities.map((c): NewsItem => ({ kind: "ciekawostka", id: c.id, title: `Ciekawostka ${c.number}`, note: short(c.body), href: `/ciekawostki#${encodeURIComponent(c.number)}`, at: iso(c.at) })),
  ];
}
