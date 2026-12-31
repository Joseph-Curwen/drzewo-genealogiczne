import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "@/lib/db";
import { truncateGenealogy } from "@/lib/db/test-utils";
import { GENEALOGY_TABLES } from "@/lib/db/tables";
import { seedStatements } from ".";

const file = readFileSync("docs/sql/wyczysc-przed-prawdziwymi-danymi.sql", "utf8");

describe.skipIf(!process.env.TEST_DATABASE_URL)("plik SQL czyszczący bazę przed prawdziwymi danymi", () => {
  const t = process.env.TEST_DATABASE_URL ? createDb(process.env.TEST_DATABASE_URL) : null!;
  const run = () => t.sql.begin((tx) => tx.unsafe(file.replace(/^(BEGIN|COMMIT);$/gm, "")));
  const count = async () => (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from persons`))[0]!.n;
  afterAll(async () => {
    await truncateGenealogy(t.db);
    await t.sql.end();
  });

  it("usuwa fikcyjną rodzinę i nie rusza prawdziwych danych", async () => {
    for (const name of GENEALOGY_TABLES.filter((x) => x !== "settings")) expect(file).toContain(`"${name}"`);
    await truncateGenealogy(t.db);
    for (const s of seedStatements()) await t.sql.unsafe(s);
    await run();
    expect(await count()).toBe(0);
    await t.sql.unsafe(`insert into persons (id, given_names) values (gen_random_uuid(), '{Prawdziwa}')`);
    await expect(run()).rejects.toThrow("nie ma danych przykładowych");
    await t.sql.unsafe(`insert into settings (key, value) values ('sample_data', 'true'); insert into sync_runs (summary, base) values ('{}', '{}')`);
    await expect(run()).rejects.toThrow("Wysłano już folder badań");
    expect(await count()).toBe(1);
  });
});
