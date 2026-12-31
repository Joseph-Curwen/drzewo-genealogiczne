import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ENTITIES } from "@/lib/changes/entities";
import { buildSeedRows, parseFixtureDate, sampleId, seedSqlFile } from "./index";

const camel = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => k !== "id").map(([k, v]) => [k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase()), v]));

describe("dane przykładowe", () => {
  const rows = buildSeedRows();

  it("identyfikatory są deterministyczne i w formacie UUID", () => {
    expect(sampleId("p01")).toBe(sampleId("p01"));
    expect(sampleId("p01")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("każdy wiersz przechodzi tę samą walidację co zapis przez applyChange()", () => {
    const map = [
      ["persons", ENTITIES.person],
      ["unions", ENTITIES.union],
      ["union_children", ENTITIES.unionChild],
      ["guardianships", ENTITIES.guardianship],
      ["events", ENTITIES.event],
      ["places", ENTITIES.place],
      ["links", ENTITIES.link],
      ["link_persons", ENTITIES.linkPerson],
      ["citations", ENTITIES.citation],
    ] as const;
    for (const [table, def] of map) {
      for (const row of rows[table]) {
        const r = def.schema.safeParse(camel(row));
        expect(r.success, `${table} ${JSON.stringify(row)}: ${r.error?.issues[0]?.message}`).toBe(true);
      }
    }
  });

  it("zawiera przypadki wymagane w specyfikacji", () => {
    const unionsOf = (key: string) => rows.unions.filter((u) => u.partner_a_id === sampleId(key) || u.partner_b_id === sampleId(key));
    expect(unionsOf("p01")).toHaveLength(3); // wdowiec, trzy małżeństwa
    expect(unionsOf("p04")).toHaveLength(2); // wdowa z powtórnym ślubem
    expect(rows.unions.some((u) => u.end_reason === "rozwod")).toBe(true);
    expect(rows.unions.some((u) => u.type === "nieformalny")).toBe(true);
    expect(rows.unions.some((u) => u.partner_b_id === null)).toBe(true); // nieznany ojciec
    expect(rows.union_children.filter((c) => c.relation === "adoptowane")).toHaveLength(2);
    expect(rows.union_children.filter((c) => c.child_id === sampleId("p28"))).toHaveLength(2); // biologiczna + adopcyjna
    expect(rows.events.some((e) => e.type === "inne")).toBe(true);
    expect(rows.events.some((e) => e.grave_lat != null)).toBe(true);
    expect(rows.events.some((e) => e.date_qualifier === "miedzy")).toBe(true);
    expect(rows.guardianships).toHaveLength(1);
    const twins = rows.events.filter((e) => e.type === "urodzenie" && e.date_year === 1925 && e.date_month === 5 && e.date_day === 5);
    expect(twins).toHaveLength(2);
  });

  it("format dat w pliku z danymi", () => {
    expect(parseFixtureDate("ok 1852")).toMatchObject({ date_qualifier: "ok", date_year: 1852, date_month: null });
    expect(parseFixtureDate("po 1900-05")).toMatchObject({ date_qualifier: "po", date_year: 1900, date_month: 5 });
    expect(parseFixtureDate("1890..1895")).toMatchObject({ date_qualifier: "miedzy", date_year: 1890, date2_year: 1895 });
    expect(() => parseFixtureDate("12.03.1852")).toThrow();
  });

  it("docs/sql/dane-przykladowe.sql jest aktualny (pnpm seed:sql)", () => {
    expect(readFileSync("docs/sql/dane-przykladowe.sql", "utf8")).toBe(seedSqlFile());
    expect(readFileSync("docs/sql/duze-drzewo-500.sql", "utf8")).toBe(seedSqlFile("duze"));
  });
});
