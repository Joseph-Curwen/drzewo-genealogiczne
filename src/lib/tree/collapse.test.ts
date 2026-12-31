import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { applyCollapse, branchKey, branchPerson, hasDescendants, hiddenByCollapse } from "./collapse";
import { toLayoutInput } from "./model";

const tree = treeFromSeed(buildSeedRows());
const keys = (set: Set<string>) => [...set].sort();
const ids = (...k: string[]) => k.map((x) => id(x)).sort();

describe("zwijanie gałęzi", () => {
  it("zwinięcie osoby ukrywa jej potomków i ich partnerów spoza drzewa; ona i jej małżonek zostają", () => {
    // Andrzej Łęcki: syn Piotr (z 1. małżeństwa) i synowa Anna. Magdalena — rodzina główna to adopcja przez ojczyma → zostaje.
    expect(keys(hiddenByCollapse(tree, [id("p23")]))).toEqual(ids("p26", "p36"));
    // Ewa: dzieci z obu małżeństw + synowa.
    expect(keys(hiddenByCollapse(tree, [id("p25")]))).toEqual(ids("p26", "p36", "p28", "p29"));
  });

  it("małżeństwo kuzynów: partner z własnymi rodzicami w drzewie zostaje widoczny", () => {
    const hidden = hiddenByCollapse(tree, [id("p10")]); // Stanisław → m.in. Kazimierz i jego potomkowie
    expect(hidden.has(id("p19"))).toBe(true); // Kazimierz
    expect(hidden.has(id("p22"))).toBe(false); // Maria — córka Franciszka, ma własnych rodziców
    expect(hidden.has(id("p23"))).toBe(true); // Andrzej — potomek zwiniętej gałęzi
    expect(hidden.has(id("p33"))).toBe(true); // Henryk Sowa — mąż Danuty, bez rodziców w drzewie
    // Rodzina Wróbli łączyła się z drzewem tylko przez Andrzeja (ukrytego) — też znika, nie „wisi” osobno.
    for (const k of ["p25", "p27", "p28", "p29", "p30", "p31", "p34"]) expect(hidden.has(id(k)), k).toBe(true);
    expect(hidden.has(id("p10"))).toBe(false); // sama zwinięta osoba
    expect(hidden.has(id("p18"))).toBe(false); // jej żona
  });

  it("drzewo po zwinięciu: bez węzłów „nieznany” po usuniętych partnerach, układ poprawny", () => {
    const hidden = hiddenByCollapse(tree, [id("p10")]);
    const filtered = applyCollapse(tree, hidden);
    expect(filtered.persons).toHaveLength(tree.persons.length - hidden.size);
    const L = computeLayout(toLayoutInput(filtered));
    expect(L.nodes.filter((n) => n.kind === "unknown")).toHaveLength(0); // Irena (matka Jerzego) też ukryta
    expect(L.nodes.find((n) => n.personId === id("p22"))).toBeDefined();
    expect(L.unions.find((u) => u.id === id("u06"))).toBeDefined(); // związek zwiniętej osoby zostaje (bez dzieci)
    // Jedno spójne drzewo — nic nie wisi osobno.
    expect(new Set(L.nodes.map((n) => n.row)).size).toBeGreaterThan(1);
    expect(L.bounds.width).toBeLessThan(computeLayout(toLayoutInput(tree)).bounds.width);
    expect(L.edges.filter((e) => e.unionId === id("u06") && e.kind !== "partner")).toHaveLength(0);
  });

  it("kilka zwiniętych gałęzi naraz; osoby bez potomków nie da się zwinąć", () => {
    const both = hiddenByCollapse(tree, [id("p23"), id("p24")]);
    expect(both.has(id("p26"))).toBe(true);
    expect(both.has(id("p31"))).toBe(true); // Karolina — córka Barbary
    expect(hasDescendants(tree, id("p26"))).toBe(false);
    expect(hasDescendants(tree, id("p01"))).toBe(true);
    expect(applyCollapse(tree, new Set())).toBe(tree);
  });

  it("zwinięcie przodków: znikają oni i wszystko, co łączyło się tylko przez nich; osoba i jej potomkowie zostają", () => {
    const hidden = hiddenByCollapse(tree, [branchKey(id("p22"), "gora")]); // Maria z domu Żółkiewska
    expect(hidden.has(id("p07"))).toBe(true); // ojciec
    expect(hidden.has(id("p17"))).toBe(true); // matka
    for (const k of ["p22", "p19", "p23", "p26"]) expect(hidden.has(id(k)), k).toBe(false);
    expect(hidden.has(id("p10"))).toBe(false); // teść — trzyma się drzewa przez męża
    // Przodkowie i potomkowie naraz; nieznany wpis niczego nie psuje.
    const both = hiddenByCollapse(tree, [branchKey(id("p22"), "gora"), id("p23"), "gora:brak"]);
    expect(both.has(id("p07")) && both.has(id("p26"))).toBe(true);
    expect(branchPerson(branchKey("x", "gora"))).toBe("x");
    expect(branchPerson(branchKey("x", "dol"))).toBe("x");
    const L = computeLayout(toLayoutInput(applyCollapse(tree, both)));
    expect(L.nodes.length).toBeGreaterThan(0);
  });
});
