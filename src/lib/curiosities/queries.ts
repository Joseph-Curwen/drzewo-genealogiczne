import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { displayName } from "@/lib/persons/format";
import type { Curiosity } from "./model";

export type { Curiosity } from "./model";

/** Ciekawostki (bez kosza) wg numeru; `personId` — tylko dotyczące tej osoby, od najciekawszej. */
export async function loadCuriosities(database: Db, personId?: string): Promise<Curiosity[]> {
  const only = personId ? sql`and c.id in (select curiosity_id from curiosity_persons where person_id = ${personId})` : sql``;
  const rows = await database.execute<{
    id: string;
    number: string;
    body: string;
    source: string | null;
    certainty: Curiosity["certainty"];
    interest: number | null;
    persons: { id: string; given_names: string[]; surname: string | null; birth_surname: string | null }[];
  }>(sql`
    select c.id, c.number, c.body, c.source, c.certainty, c.interest,
      coalesce((select json_agg(json_build_object('id', p.id, 'given_names', p.given_names, 'surname', p.surname, 'birth_surname', p.birth_surname) order by p.surname, p.id)
        from curiosity_persons cp join persons p on p.id = cp.person_id and p.deleted_at is null where cp.curiosity_id = c.id), '[]'::json) as persons
    from curiosities c where c.deleted_at is null ${only}
    order by ${personId ? sql`c.interest desc nulls last,` : sql``} length(c.number), c.number`);
  return rows.map((r) => ({
    ...r,
    persons: r.persons.map((p) => ({ id: p.id, name: displayName({ givenNames: p.given_names, surname: p.surname, birthSurname: p.birth_surname }) })),
  }));
}
