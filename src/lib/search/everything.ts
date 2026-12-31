import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { textFragment } from "@/lib/media/text";
import { storyUrl, type StoryKind } from "@/lib/stories/model";
import { FOUND_LABEL, FOUND_LIMIT, FOUND_MIN, type FoundGroup } from "./found";
import { searchTerms } from "./normalize";

/*
  „Szukaj wszystkiego” (pole szukania na drzewie): poza osobami — miejsca, dokumenty i zdjęcia (podpis, źródło, przepisana treść),
  ciekawostki i opowieści. Każde słowo zapytania musi wystąpić; ta sama reguła bez polskich znaków co wszędzie (`drzewo_normalize`).
  Osoby szuka przeglądarka (ma całe drzewo), tu jest reszta.
*/

const all = (terms: string[], text: SQL) => sql.join(terms.map((t) => sql`position(${t}::text in ${text}) > 0`), sql` and `);
const short = (text: string, max = 90) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export async function searchEverything(database: Db, query: string): Promise<FoundGroup[]> {
  const terms = [...new Set(searchTerms(query))];
  if (terms.join("").length < FOUND_MIN) return [];
  const fragment = (text: string | null) => (text ? textFragment(text, terms, 45) : null);

  const [places, files, curiosities, stories] = await Promise.all([
    // Tylko miejsca, które coś pokazują na mapie: mają współrzędne i zdarzenie.
    database.execute<{ id: string; name: string; details: string | null; n: number; total: number }>(sql`
      select p.id, p.name, p.details, count(e.id)::int as n, (count(*) over ())::int as total
      from places p join events e on e.place_id = p.id and e.deleted_at is null
      where p.deleted_at is null and p.lat is not null and ${all(terms, sql`drzewo_normalize(concat_ws(' ', p.name, p.details))`)}
      group by p.id order by count(e.id) desc, p.name, p.id limit ${FOUND_LIMIT}`),
    database.execute<{ id: string; kind: string; caption: string | null; source: string | null; transcription: string | null; translation: string | null; total: number }>(sql`
      select id, kind, caption, source, transcription, translation, (count(*) over ())::int as total from media
      where deleted_at is null and ${all(terms, sql`drzewo_normalize(concat_ws(' ', caption, source, translation, transcription))`)}
      order by ${all(terms, sql`drzewo_normalize(coalesce(caption, ''))`)} desc, caption nulls last, id limit ${FOUND_LIMIT}`),
    database.execute<{ id: string; number: string; body: string; total: number }>(sql`
      select id, number, body, (count(*) over ())::int as total from curiosities
      where deleted_at is null and ${all(terms, sql`drzewo_normalize(concat_ws(' ', number, body, source))`)}
      order by interest desc nulls last, number, id limit ${FOUND_LIMIT}`),
    database.execute<{ id: string; number: string; kind: StoryKind; title: string; body: string; total: number }>(sql`
      select id, number, kind, title, body, (count(*) over ())::int as total from stories
      where deleted_at is null and ${all(terms, sql`drzewo_normalize(concat_ws(' ', number, title, body))`)}
      order by ${all(terms, sql`drzewo_normalize(title)`)} desc, kind, number, id limit ${FOUND_LIMIT}`),
  ]);

  const groups: FoundGroup[] = [
    {
      kind: "miejsce",
      label: FOUND_LABEL.miejsce,
      total: places[0]?.total ?? 0,
      items: places.map((p) => ({ id: p.id, title: p.name, note: [p.details, `zdarzeń: ${p.n}`].filter(Boolean).join(" · "), href: `/mapa?szukaj=${encodeURIComponent(p.name)}` })),
    },
    {
      kind: "plik",
      label: FOUND_LABEL.plik,
      total: files[0]?.total ?? 0,
      items: files.map((f) => ({
        id: f.id,
        title: f.caption ? short(f.caption) : f.kind === "dokument" ? "Dokument bez podpisu" : "Zdjęcie bez podpisu",
        // Trafienie w podpisie widać w tytule; inaczej urywek treści albo źródło.
        note: fragment(f.caption) ? (f.source ? short(f.source, 60) : null) : (fragment(f.translation) ?? fragment(f.transcription) ?? (f.source ? short(f.source, 60) : null)),
        href: `/galeria?plik=${f.id}`,
      })),
    },
    {
      kind: "ciekawostka",
      label: FOUND_LABEL.ciekawostka,
      total: curiosities[0]?.total ?? 0,
      items: curiosities.map((c) => ({ id: c.id, title: `Ciekawostka ${c.number}`, note: fragment(c.body) ?? short(c.body), href: `/ciekawostki#${encodeURIComponent(c.number)}` })),
    },
    {
      kind: "opowiesc",
      label: FOUND_LABEL.opowiesc,
      total: stories[0]?.total ?? 0,
      items: stories.map((s) => ({ id: s.id, title: short(s.title), note: fragment(s.body), href: storyUrl(s) })),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}
