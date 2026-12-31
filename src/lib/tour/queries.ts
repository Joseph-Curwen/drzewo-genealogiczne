import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { Richness } from "./tour";

/** Liczba plików, na których osoba jest oznaczona, i opowieści o niej (bez kosza). */
export async function loadRichness(database: Db): Promise<Richness> {
  const rows = await database.execute<{ id: string; files: number; stories: number }>(sql`
    select p.id,
      (select count(*)::int from media_tags t join media m on m.id = t.media_id and m.deleted_at is null where t.person_id = p.id) as files,
      (select count(*)::int from story_persons sp join stories s on s.id = sp.story_id and s.deleted_at is null where sp.person_id = p.id) as stories
    from persons p where p.deleted_at is null`);
  return new Map(rows.map((r) => [r.id, { files: r.files, stories: r.stories }]));
}
