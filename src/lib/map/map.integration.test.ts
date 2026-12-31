/**
 * E6 na prawdziwym Postgresie (TEST_DATABASE_URL): zdarzenia mapy, groby, zdarzenia rodziny na osi czasu osoby.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { getPersonDetails } from "@/lib/persons/details";
import { buildTimeline } from "@/lib/persons/timeline";
import { sampleId as id, seedDatabase } from "@/lib/seed";
import { cemeteries } from "./model";
import { loadMapEvents } from "./queries";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("mapa i oś czasu (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(async () => {
    ({ db, end } = testDb());
    await truncateGenealogy(db);
    await seedDatabase(db);
  });
  afterAll(async () => {
    await end?.();
  });

  it("loadMapEvents: zdarzenia ze współrzędnymi, ślub = oboje partnerzy, grób z GPS", async () => {
    const events = await loadMapEvents(db);
    expect(events.length).toBeGreaterThan(50);
    expect(events.every((e) => e.lat != null || e.type === "pochowek")).toBe(true);
    const wedding = events.find((e) => e.type === "slub" && e.personIds.includes(id("p19")))!;
    expect(wedding.personIds.sort()).toEqual([id("p19"), id("p22")].sort());
    const burials = events.filter((e) => e.type === "pochowek");
    expect(burials).toHaveLength(3);
    const antoni = burials.find((e) => e.personIds[0] === id("p01"))!;
    expect(antoni).toMatchObject({ lat: 52.21622, lng: 22.04271, grave: { section: "A", row: "3", number: "12", gps: true } });
    const list = cemeteries(burials, (x) => x);
    expect(list.map((c) => [c.name, c.graves.length])).toEqual([
      ["Cmentarz parafialny w Brzeźnie", 2],
      ["Cmentarz w Zalesiu", 1],
    ]);
  });

  it("usunięta osoba znika z mapy", async () => {
    await db.execute(`update persons set deleted_at = now() where id = '${id("p08")}'`);
    const events = await loadMapEvents(db);
    expect(events.some((e) => e.personIds.includes(id("p08")))).toBe(false);
    await db.execute(`update persons set deleted_at = null where id = '${id("p08")}'`);
  });

  it("karta osoby: zdarzenia rodziny i współrzędne zdarzeń → oś czasu z wiekiem", async () => {
    const d = (await getPersonDetails(db, id("p19")))!;
    expect(d.family.map((f) => f.kind).sort()).toContain("narodziny-dziecka");
    expect(d.events.find((e) => e.type === "urodzenie")!.lat).not.toBeNull();
    const items = buildTimeline(d);
    const labels = items.map((i) => i.label);
    expect(labels).toContain("Śmierć ojca");
    expect(labels).toContain("Narodziny syna");
    expect(items.find((i) => i.label === "Narodziny syna")!.age).toMatch(/\d+ lat/);
  });
});
