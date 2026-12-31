import { describe, expect, it } from "vitest";
import { buildSeedRows, sampleId } from "@/lib/seed";
import { generateLargeFixture } from "@/lib/seed/large";
import { layoutInputFromSeed } from "../../../tests/support/layout-from-seed";
import { placeRow } from "./coords";
import { computeLayout, LayoutError, type LayoutInput, type LayoutResult } from "./index";

const sample = layoutInputFromSeed(buildSeedRows());
const id = sampleId;
const uid = (k: string) => sampleId(k);

function checkInvariants(input: LayoutInput, L: LayoutResult) {
  // Każda osoba dokładnie raz.
  const personNodes = L.nodes.filter((n) => n.kind === "person");
  expect(personNodes).toHaveLength(input.persons.length);
  expect(new Set(personNodes.map((n) => n.personId)).size).toBe(input.persons.length);
  // Brak nakładania kart w wierszu.
  const byRow = new Map<number, typeof L.nodes>();
  for (const n of L.nodes) byRow.set(n.row, [...(byRow.get(n.row) ?? []), n]);
  for (const row of byRow.values()) {
    const sorted = [...row].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.x).toBeGreaterThanOrEqual(sorted[i - 1]!.x + sorted[i - 1]!.width + 20);
  }
  // Partnerzy w jednym wierszu.
  const node = new Map(L.nodes.map((n) => [n.id, n]));
  for (const u of L.unions) {
    const rows = new Set(u.nodeIds.map((n) => node.get(n)!.row));
    expect(rows.size).toBe(1);
  }
  // Współrzędne skończone.
  for (const e of L.edges) for (const [x, y] of e.points) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
}

describe("układ drzewa — dane przykładowe", () => {
  const L = computeLayout(sample);
  const node = (key: string) => L.nodes.find((n) => n.personId === id(key))!;
  const union = (key: string) => L.unions.find((u) => u.id === uid(key))!;
  const centerX = (key: string) => node(key).x + node(key).width / 2;

  it("każda osoba dokładnie raz, bez nakładania, partnerzy w jednym wierszu", () => {
    checkInvariants(sample, L);
  });

  it("partnerzy sąsiadują; między partnerami 3. związku stoi tylko partner z 2. związku", () => {
    const row = L.nodes.filter((n) => n.row === node("p01").row).sort((a, b) => a.x - b.x);
    const order = row.map((n) => n.personId);
    const i = (k: string) => order.indexOf(id(k));
    expect(i("p02")).toBe(i("p01") - 1); // 1. żona po lewej, tuż obok
    expect(i("p03")).toBe(i("p01") + 1); // 2. żona po prawej, tuż obok
    expect(i("p04")).toBe(i("p01") + 2); // 3. żona dalej (mostek nad 2.)
    expect(i("p09")).toBe(i("p04") + 1); // Agnieszka i jej 1. mąż Wojciech obok siebie
    // Mostek: linia partnera 3. związku wychodzi ponad karty.
    const bridge = L.edges.find((e) => e.kind === "partner" && e.unionId === uid("u03") && e.nodeId === id("p01"))!;
    expect(Math.min(...bridge.points.map((p) => p[1]))).toBeLessThan(node("p01").y);
    expect(union("u03").label).toBe(3);
    expect(union("u01").label).toBe(1);
  });

  it("dzieci z 1., 2. i 3. związku pod własnymi punktami związku, w tej kolejności", () => {
    const mean = (...keys: string[]) => keys.reduce((s, k) => s + centerX(k), 0) / keys.length;
    expect(union("u01").x).toBeLessThan(union("u02").x);
    expect(union("u02").x).toBeLessThan(union("u03").x);
    expect(mean("p05", "p06")).toBeLessThan(mean("p07", "p08"));
    expect(mean("p07", "p08")).toBeLessThan(centerX("p11") + 1);
    for (const [u, kids] of [
      ["u01", ["p05", "p06"]],
      ["u02", ["p07", "p08"]],
      ["u03", ["p11"]],
    ] as const) {
      for (const k of kids) {
        const e = L.edges.find((x) => x.kind === "child" && x.nodeId === id(k))!;
        expect(e.unionId).toBe(uid(u));
        expect(e.points[0]).toEqual([union(u).x, union(u).y]);
        expect(e.points[e.points.length - 1]).toEqual([centerX(k), node(k).y]);
      }
    }
  });

  it("małżeństwo kuzynów: jedna karta każdego z nich, linie z dwóch rodzin do jednego bloku", () => {
    expect(L.nodes.filter((n) => n.personId === id("p19"))).toHaveLength(1);
    expect(L.nodes.filter((n) => n.personId === id("p22"))).toHaveLength(1);
    expect(L.edges.find((e) => e.kind === "child" && e.nodeId === id("p19"))!.unionId).toBe(uid("u06"));
    expect(L.edges.find((e) => e.kind === "child" && e.nodeId === id("p22"))!.unionId).toBe(uid("u07"));
    expect(node("p19").row).toBe(node("p22").row);
    expect(Math.abs(centerX("p19") - centerX("p22"))).toBeLessThan(node("p19").width + 60);
  });

  it("adopcja: rodzina główna linią ciągłą, biologiczna przerywaną; nieznany ojciec jako osobny węzeł", () => {
    const toMagda = L.edges.filter((e) => e.nodeId === id("p28") && e.kind !== "partner");
    expect(toMagda.map((e) => [e.kind, e.unionId]).sort()).toEqual(
      [
        ["child", uid("u10")],
        ["secondary", uid("u09")],
      ].sort(),
    );
    const unknown = L.nodes.find((n) => n.kind === "unknown")!;
    expect(unknown.unionId).toBe(uid("u12"));
    expect(unknown.row).toBe(node("p20").row);
    expect(Math.abs(unknown.x - node("p20").x)).toBeLessThan(node("p20").width + unknown.width);
  });

  it("wiersze pokoleń: rodzice wiersz wyżej niż dzieci", () => {
    expect(node("p23").row).toBe(node("p26").row - 1); // ojciec
    expect(node("p19").row).toBe(node("p26").row - 2); // dziadek
    expect(L.rows.map((r) => r.index)).toEqual(L.rows.map((_, i) => i));
  });

  it("deterministyczny: ta sama kolejność wyniku niezależnie od kolejności danych wejściowych", () => {
    const shuffled: LayoutInput = {
      persons: [...sample.persons].reverse(),
      unions: [...sample.unions].reverse(),
      children: [...sample.children].reverse(),
    };
    expect(computeLayout(shuffled)).toEqual(L);
    expect(computeLayout(sample)).toEqual(L);
  });
});

describe("układ drzewa — przypadki brzegowe", () => {
  it("pusta lista i pojedyncza osoba", () => {
    expect(computeLayout({ persons: [], unions: [], children: [] }).nodes).toEqual([]);
    const one = computeLayout({ persons: [{ id: "a", sex: "K" }], unions: [], children: [] });
    expect(one.nodes).toHaveLength(1);
    expect(one.edges).toHaveLength(0);
  });

  it("cykl rodzic–dziecko: czytelny błąd zamiast zawieszenia", () => {
    const input: LayoutInput = {
      persons: [
        { id: "a", sex: "M" },
        { id: "b", sex: "K" },
        { id: "c", sex: "M" },
      ],
      unions: [
        { id: "u1", partnerA: "a", partnerB: "b" },
        { id: "u2", partnerA: "c", partnerB: null },
      ],
      children: [
        { unionId: "u1", childId: "c" },
        { unionId: "u2", childId: "a" },
      ],
    };
    expect(() => computeLayout(input)).toThrow(LayoutError);
    try {
      computeLayout(input);
    } catch (e) {
      expect((e as LayoutError).code).toBe("cycle");
      expect((e as LayoutError).personIds.sort()).toEqual(["a", "c"]);
    }
  });

  it("związek z własnym wnukiem: błąd pętli pokoleń zamiast zawieszenia", () => {
    const input: LayoutInput = {
      persons: ["a", "b", "c", "d"].map((x) => ({ id: x, sex: "N" as const })),
      unions: [
        { id: "u1", partnerA: "a", partnerB: null },
        { id: "u2", partnerA: "b", partnerB: null },
        { id: "u3", partnerA: "a", partnerB: "c" },
      ],
      children: [
        { unionId: "u1", childId: "b" },
        { unionId: "u2", childId: "c" },
      ],
    };
    expect(() => computeLayout(input)).toThrow(/pokoleń/);
  });

  it("odwołania do nieistniejących osób i duplikaty są pomijane", () => {
    const L = computeLayout({
      persons: [
        { id: "a", sex: "M" },
        { id: "b", sex: "K" },
        { id: "c", sex: "K" },
      ],
      unions: [{ id: "u1", partnerA: "a", partnerB: "zz" }],
      children: [
        { unionId: "u1", childId: "c" },
        { unionId: "u1", childId: "c" },
        { unionId: "u9", childId: "b" },
      ],
    });
    expect(L.nodes.filter((n) => n.kind === "unknown")).toHaveLength(1);
    expect(L.edges.filter((e) => e.kind === "child")).toHaveLength(1);
  });

  it("PAV: brak nakładania przy zachowaniu kolejności i najmniejszym przesunięciu", () => {
    expect(placeRow([0, 0, 0], [1, 1, 1], [10, 10, 10])).toEqual([-10, 0, 10]);
    expect(placeRow([0, 100], [1, 1], [10, 10])).toEqual([0, 100]);
    expect(placeRow([5, 0], [3, 1], [10, 10])).toEqual([1.25, 11.25]);
  });
});

describe("układ drzewa — 500 osób", () => {
  const rows = buildSeedRows(generateLargeFixture());
  const input = layoutInputFromSeed(rows);

  it("generator daje 500 osób i wszystkie przypadki szczególne", () => {
    expect(input.persons).toHaveLength(500);
    expect(rows.unions.some((u) => u.partner_b_id === null)).toBe(true);
    expect(rows.unions.some((u) => (u.order_a as number) > 1 || (u.order_b as number) > 1)).toBe(true);
    expect(rows.union_children.some((c) => c.relation === "adoptowane")).toBe(true);
  });

  it("układ poprawny i szybki (< 200 ms)", () => {
    computeLayout(input); // rozgrzewka JIT
    const t0 = performance.now();
    const L = computeLayout(input);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(200);
    checkInvariants(input, L);
    // Zwartość: szerokość nie więcej niż 1,5 × najszerszy wiersz upakowany ciasno.
    const per = new Map<number, number>();
    for (const n of L.nodes) per.set(n.row, (per.get(n.row) ?? 0) + n.width + 40);
    expect(L.bounds.width).toBeLessThan(1.5 * Math.max(...per.values()) + 2000);
  });
});
