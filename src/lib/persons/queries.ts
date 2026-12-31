import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier, type FuzzyDate } from "@/lib/dates";
import { searchTerms } from "@/lib/search/normalize";

export type PersonListItem = {
  id: string;
  givenNames: string[];
  surname: string | null;
  birthSurname: string | null;
  nickname: string | null;
  sex: "M" | "K" | "N";
  occupation: string | null;
  birth: FuzzyDate | null;
  death: FuzzyDate | null;
  hasDeath: boolean;
  /** Imiona, wszystkie nazwiska i przydomek bez polskich znaków (liczy baza) — do szukania w przeglądarce. */
  searchText: string;
};

type Row = {
  id: string;
  given_names: string[];
  surname: string | null;
  birth_surname: string | null;
  nickname: string | null;
  sex: "M" | "K" | "N";
  occupation: string | null;
  b_q: DateQualifier | null;
  b_y: number | null;
  b_m: number | null;
  b_d: number | null;
  b_y2: number | null;
  d_q: DateQualifier | null;
  d_y: number | null;
  d_m: number | null;
  d_d: number | null;
  d_y2: number | null;
  has_death: boolean;
  search_text: string;
};

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Lista osób (bez usuniętych) z rokiem urodzenia i śmierci; wyszukiwanie odporne na polskie znaki. */
export async function listPersons(database: Db, query = ""): Promise<PersonListItem[]> {
  const terms = searchTerms(query);
  const filter = terms.length
    ? sql.join(
        terms.map((t) => sql`p.search_text like ${"%" + likeEscape(t) + "%"}`),
        sql` and `,
      )
    : sql`true`;
  const rows = await database.execute<Row>(sql`
    select p.id, p.given_names, p.surname, p.birth_surname, p.nickname, p.sex, p.occupation, p.search_text,
      b.date_qualifier as b_q, b.date_year as b_y, b.date_month as b_m, b.date_day as b_d, b.date2_year as b_y2,
      d.date_qualifier as d_q, d.date_year as d_y, d.date_month as d_m, d.date_day as d_d, d.date2_year as d_y2,
      (d.id is not null) as has_death
    from persons p
    left join lateral (
      select * from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('urodzenie', 'chrzest')
      order by (e.type = 'urodzenie') desc, e.date_sort_key nulls last limit 1
    ) b on true
    left join lateral (
      select * from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('smierc', 'pochowek')
      order by (e.type = 'smierc') desc, e.date_sort_key nulls last limit 1
    ) d on true
    where p.deleted_at is null and ${filter}`);

  const collator = new Intl.Collator("pl", { sensitivity: "base" });
  return rows
    .map(
      (r): PersonListItem => ({
        id: r.id,
        givenNames: r.given_names,
        surname: r.surname,
        birthSurname: r.birth_surname,
        nickname: r.nickname,
        sex: r.sex,
        occupation: r.occupation,
        birth: fromRow({ dateQualifier: r.b_q, dateYear: r.b_y, dateMonth: r.b_m, dateDay: r.b_d, date2Year: r.b_y2 }),
        death: fromRow({ dateQualifier: r.d_q, dateYear: r.d_y, dateMonth: r.d_m, dateDay: r.d_d, date2Year: r.d_y2 }),
        hasDeath: r.has_death,
        searchText: r.search_text,
      }),
    )
    .sort(
      (a, b) =>
        collator.compare(a.surname ?? a.birthSurname ?? "", b.surname ?? b.birthSurname ?? "") ||
        collator.compare(a.givenNames.join(" "), b.givenNames.join(" ")) ||
        (a.birth?.year ?? 9999) - (b.birth?.year ?? 9999) ||
        a.id.localeCompare(b.id),
    );
}

export { displayName, initials, lifeSpan } from "./format";
