import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import type { TreeChild, TreeData, TreePerson, TreeUnion } from "@/lib/tree/model";
import { dailyTrivia, triviaFacts } from ".";

const day = (s: string): FuzzyDate => {
  const [year, month, d] = s.split("-").map(Number);
  return { qualifier: "dokladna", year: year!, month: month ?? null, day: d ?? null };
};
const person = (id: string, birth: string | null, death: string | null, extra: Partial<TreePerson> = {}): TreePerson => ({
  id,
  givenNames: [id],
  surname: "Lis",
  birthSurname: null,
  otherSurnames: [],
  nickname: null,
  sex: "K",
  occupation: null,
  birth: birth ? { date: day(birth), place: null } : null,
  death: death ? { date: day(death), place: null } : null,
  hasDeath: !!death,
  living: !death,
  photo: null,
  ...extra,
});
const union = (id: string, a: string, b: string | null, start: string | null, extra: Partial<TreeUnion> = {}): TreeUnion => ({
  id, partnerA: a, partnerB: b, type: "malzenstwo", orderA: 1, orderB: 1, endReason: null, start: start ? day(start) : null, end: null, ...extra,
});
const child = (unionId: string, childId: string, relation: TreeChild["relation"] = "biologiczne"): TreeChild => ({
  id: `${unionId}-${childId}`, unionId, childId, relation, isPrimary: true, birthOrder: null,
});
const tree = (persons: TreePerson[], unions: TreeUnion[] = [], children: TreeChild[] = []): TreeData => ({ persons, unions, children, guardianships: [], familyName: null });
const now = { year: 2026, month: 5, day: 10 };
const texts = (t: TreeData, d = now) => triviaFacts(t, d).map((f) => f.text);
const get = (t: TreeData, id: string) => triviaFacts(t, now).find((f) => f.id === id)?.text;

describe("ciekawostki", () => {
  it("puste drzewo — brak ciekawostek", () => {
    expect(dailyTrivia(tree([]), now)).toEqual([]);
  });

  it("dzisiejsze rocznice: urodziny żyjących, narodziny i śmierć zmarłych, ślub — z odmianą", () => {
    const t = tree(
      [person("Ala", "1974-05-10", null), person("Ewa", "1924-05-10", "2004-05-10"), person("Jan", "1970-01-01", null, { sex: "M" })],
      [union("u", "Ala", "Jan", "2004-05-10")],
    );
    expect(texts(t)).toEqual(
      expect.arrayContaining([
        "Dziś urodziny: Ala Lis — 52 lata.",
        "Dziś mijają 102 lata od narodzin: Ewa Lis (1924–2004).",
        "Dziś mijają 22 lata od śmierci: Ewa Lis (1924–2004).",
        "Dziś mijają 22 lata od ślubu: Ala Lis i Jan Lis.",
      ]),
    );
    expect(dailyTrivia(t, now).slice(0, 4).every((f) => f.kind === "dzis")).toBe(true);
    expect(texts(t, { ...now, day: 11 }).some((x) => x.startsWith("Dziś"))).toBe(false);
  });

  it("data chrztu nie udaje daty urodzenia; data przybliżona nie daje rocznicy", () => {
    const t = tree([
      person("Ala", null, "1950", { birth: { date: day("1876-05-10"), place: "Parafia", substitute: true } }),
      person("Ewa", null, "1950", { birth: { date: { ...day("1876-05-10"), qualifier: "ok" }, place: null } }),
    ]);
    expect(texts(t).filter((x) => /rocznic|mija/i.test(x))).toEqual([]);
  });

  it("rozwód: bez rocznicy ślubu i bez rekordu małżeństwa", () => {
    const t = tree(
      [person("A", "1900", "1990"), person("B", "1900", "1990"), person("C", "1900", "1980"), person("D", "1900", "1980")],
      [union("u1", "A", "B", "1920-05-10", { endReason: "rozwod", end: day("1985") }), union("u2", "C", "D", "1950-06-01")],
    );
    expect(texts(t).filter((x) => /ślub|małżeństwo/i.test(x))).toEqual([]);
  });

  it("rekord tylko wtedy, gdy jest pewny", () => {
    expect(get(tree([person("A", "1900-01-01", "1990-02-01"), person("B", "1900-01-01", "1980-01-01")]), "rekord:wiek")).toContain("A Lis (1900–1990) — 90 lat");
    // Same lata: 90 albo 89 — nie wiadomo, kto żył dłużej.
    expect(get(tree([person("A", "1900", "1990"), person("B", "1900-01-01", "1989-02-01")]), "rekord:wiek")).toBeUndefined();
    // Ktoś żyjący jest starszy.
    expect(get(tree([person("A", "1900-01-01", "1990-02-01"), person("B", "1930-01-01", null)]), "rekord:wiek")).toBeUndefined();
  });

  it("bliźnięta tylko z tego samego biologicznego związku; adopcji nie ujawniamy", () => {
    const persons = [person("M", "1900", "1980"), person("A", "1925-05-05", null), person("B", "1925-05-05", null)];
    const u = [union("u", "M", null, null, { type: "nieznany" })];
    expect(texts(tree(persons, u, [child("u", "A"), child("u", "B")]))).toContain("A Lis i B Lis to bliźnięta (data urodzenia: 5 maja 1925).");
    const adopted = texts(tree(persons, u, [child("u", "A"), child("u", "B", "adoptowane")]));
    expect(adopted.some((x) => x.includes("bliźnięta"))).toBe(false);
    expect(adopted.some((x) => /adop/i.test(x))).toBe(false);
  });

  it("kolejność: ten sam dzień — ta sama, bez powtórek; każda ma link", () => {
    const t = tree(Array.from({ length: 12 }, (_, i) => person(`P${i}`, `19${10 + i}`, `19${60 + i}`, { occupation: `zawód ${i}`, nickname: `N${i}` })));
    const a = dailyTrivia(t, now);
    expect(dailyTrivia({ ...t, persons: [...t.persons] }, now)).toEqual(a);
    expect(new Set(a.map((f) => f.id)).size).toBe(a.length);
    expect(a.every((f) => f.link.href.startsWith("/"))).toBe(true);
    const firsts = new Set(Array.from({ length: 20 }, (_, i) => dailyTrivia(t, { ...now, day: i + 1 })[0]!.id));
    expect(firsts.size).toBeGreaterThan(5);
  });
});
