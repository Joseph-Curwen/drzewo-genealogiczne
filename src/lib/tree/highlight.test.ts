import { describe, expect, it } from "vitest";
import { linesOf } from "./highlight";

const e = (id: string, kind: "partner" | "child" | "secondary", unionId: string, nodeId: string) => ({ id, kind, unionId, nodeId });

// Dziadkowie (U0) → ojciec i stryj; ojciec + matka (U1) → osoba i siostra; osoba + żona (U2) → syn; U3 = rodzina adopcyjna osoby.
const edges = [
  e("dziadek", "partner", "U0", "dziadek"),
  e("babcia", "partner", "U0", "babcia"),
  e("ojciec-dz", "child", "U0", "ojciec"),
  e("stryj", "child", "U0", "stryj"),
  e("ojciec", "partner", "U1", "ojciec"),
  e("matka", "partner", "U1", "matka"),
  e("osoba-dz", "child", "U1", "osoba"),
  e("siostra", "child", "U1", "siostra"),
  e("opiekun", "partner", "U3", "opiekun"),
  e("osoba-adopcja", "secondary", "U3", "osoba"),
  e("osoba", "partner", "U2", "osoba"),
  e("zona", "partner", "U2", "zona"),
  e("syn", "child", "U2", "syn"),
];

describe("linie wybranej osoby", () => {
  it("rodzice (obie rodziny), partner i dzieci — bez rodzeństwa i dziadków", () => {
    const lit = linesOf(edges, "osoba");
    expect([...lit.edges].sort()).toEqual(["matka", "ojciec", "opiekun", "osoba", "osoba-adopcja", "osoba-dz", "syn", "zona"]);
    expect([...lit.unions].sort()).toEqual(["U1", "U2", "U3"]);
  });
  it("nikt nie jest wybrany albo osoba bez powiązań — nic", () => {
    expect(linesOf(edges, null).edges.size).toBe(0);
    expect(linesOf(edges, "nieznajomy").edges.size).toBe(0);
  });
});
