import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import { orderUnions, type UnionTiming } from "./union-order";

const y = (year: number, month?: number, qualifier: FuzzyDate["qualifier"] = "dokladna"): FuzzyDate => ({ qualifier, year, month });
const u = (id: string, order: number, t: Partial<Omit<UnionTiming, "id" | "order">> = {}): UnionTiming => ({ id, order, start: null, firstChild: null, before: [], births: [], ...t });

describe("który to związek: wcześniejszy = pierwszy", () => {
  it("data ślubu wygrywa z numerem zapisanym w pliku", () => {
    expect(orderUnions([u("a", 1, { start: y(1922) }), u("b", 2, { start: y(1905) })])).toEqual(["b", "a"]);
    expect(orderUnions([u("a", 1, { start: y(1930) }), u("b", 2, { start: y(1922) }), u("c", 3, { start: y(1905) })])).toEqual(["c", "b", "a"]);
    expect(orderUnions([u("a", 1, { start: y(1922, 9) }), u("b", 2, { start: y(1922, 2) })])).toEqual(["b", "a"]);
    expect(orderUnions([u("a", 1, { start: y(1922, undefined, "ok") }), u("b", 2, { start: y(1905, undefined, "ok") })])).toEqual(["b", "a"]);
  });

  it("bez daty ślubu: pierwsze dziecko, koniec związku, śmierć partnera, wiek partnerów", () => {
    expect(orderUnions([u("a", 1, { firstChild: y(1925) }), u("b", 2, { firstChild: y(1908) })])).toEqual(["b", "a"]);
    // Pierwsza żona zmarła przed drugim ślubem.
    expect(orderUnions([u("a", 1, { start: y(1922) }), u("b", 2, { before: [y(1920), y(1950)] })])).toEqual(["b", "a"]);
    // Druga żona była dzieckiem, gdy brano pierwszy ślub.
    expect(orderUnions([u("a", 1, { births: [y(1900), y(1915)] }), u("b", 2, { start: y(1922) })])).toEqual(["b", "a"]);
    expect(orderUnions([u("a", 1, { start: y(1910, undefined, "po"), before: [y(1940)] }), u("b", 2, { start: y(1905) })])).toEqual(["b", "a"]);
  });

  it("gdy z dat nic nie wynika, zostaje numer z pliku", () => {
    expect(orderUnions([u("b", 2), u("a", 1)])).toEqual(["a", "b"]);
    expect(orderUnions([u("a", 1, { start: y(1922) }), u("b", 2, { start: y(1922, 3) })])).toEqual(["a", "b"]);
    // Śmierć długo po drugim ślubie nie mówi, który związek był wcześniej.
    expect(orderUnions([u("a", 1, { before: [y(1950)] }), u("b", 2, { start: y(1922) })])).toEqual(["a", "b"]);
    expect(orderUnions([u("a", 1, { start: y(1922, undefined, "przed") }), u("b", 2, { start: y(1905) })])).toEqual(["a", "b"]);
  });

  it("związek bez dat między datowanymi: dziury nie psują kolejności, a sprzeczne daty nie wieszają obliczeń", () => {
    expect(orderUnions([u("x", 1), u("a", 2, { start: y(1922) }), u("b", 3, { start: y(1905) })])).toEqual(["x", "b", "a"]);
    const broken = u("z", 1, { start: { qualifier: "miedzy", year: 1950, year2: 1900 } });
    expect(orderUnions([broken, u("a", 2, { start: y(1922) }), u("b", 3, { start: y(1905) })]).sort()).toEqual(["a", "b", "z"]);
    expect(orderUnions([])).toEqual([]);
  });
});
