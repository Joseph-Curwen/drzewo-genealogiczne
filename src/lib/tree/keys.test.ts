import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { child, person, tree, union } from "../../../tests/support/tree-builder";
import { arrowTarget, isArrowKey } from "./keys";
import { toLayoutInput } from "./model";
import { buildIndex } from "./relations";

// Dziadkowie (dz, ba) → ojciec (oj) z żoną (ma) → dzieci: a, b, c; a ma męża (zi) i dziecko (wn).
const data = tree(
  [person("dz", { sex: "M" }), person("ba", { sex: "K" }), person("oj", { sex: "M" }), person("ma", { sex: "K" }), person("a", { sex: "K" }), person("b", { sex: "M" }), person("c", { sex: "K" }), person("zi", { sex: "M" }), person("wn", { sex: "M" })],
  [union("u1", "dz", "ba"), union("u2", "oj", "ma"), union("u3", "zi", "a")],
  [child("u1", "oj"), child("u2", "a"), child("u2", "b"), child("u2", "c"), child("u3", "wn")],
);
const index = buildIndex(data);
const nodes = new Map(computeLayout(toLayoutInput(data)).nodes.map((n) => [n.id, n]));
const go = (from: string, key: Parameters<typeof arrowTarget>[3]) => arrowTarget(index, nodes, from, key);

describe("strzałki na drzewie", () => {
  it("w górę: ojciec, a gdy go nie ma — matka; w dół: pierwsze dziecko z lewej", () => {
    expect(go("b", "ArrowUp")).toBe("oj");
    expect(go("oj", "ArrowUp")).toBe("dz");
    expect(go("dz", "ArrowUp")).toBeNull();
    expect(go("ma", "ArrowUp")).toBeNull();
    const first = [...["a", "b", "c"]].sort((x, y) => nodes.get(x)!.x - nodes.get(y)!.x)[0];
    expect(go("oj", "ArrowDown")).toBe(first);
    expect(go("ma", "ArrowDown")).toBe(first);
    expect(go("a", "ArrowDown")).toBe("wn");
    expect(go("wn", "ArrowDown")).toBeNull();
    const onlyMother = buildIndex(tree([person("m", { sex: "K" }), person("d", { sex: "M" })], [union("u", null, "m")], [child("u", "d")]));
    const n2 = new Map(computeLayout(toLayoutInput(tree([person("m", { sex: "K" }), person("d", { sex: "M" })], [union("u", null, "m")], [child("u", "d")]))).nodes.map((n) => [n.id, n]));
    expect(arrowTarget(onlyMother, n2, "d", "ArrowUp")).toBe("m");
  });

  it("w lewo i w prawo: sąsiednia karta w wierszu, na brzegu nic", () => {
    const row = ["a", "b", "c", "zi"].sort((x, y) => nodes.get(x)!.x - nodes.get(y)!.x);
    for (let i = 0; i < row.length; i++) {
      expect(go(row[i], "ArrowRight")).toBe(row[i + 1] ?? null);
      expect(go(row[i], "ArrowLeft")).toBe(row[i - 1] ?? null);
    }
    // Małżonkowie stoją obok siebie.
    expect([go("oj", "ArrowLeft"), go("oj", "ArrowRight")]).toContain("ma");
  });

  it("osoba spoza widoku i rozpoznanie klawisza", () => {
    expect(arrowTarget(index, nodes, "nikt", "ArrowUp")).toBeNull();
    const without = new Map([...nodes].filter(([id]) => id !== "oj"));
    expect(arrowTarget(index, without, "b", "ArrowUp")).toBe("ma");
    expect(isArrowKey("ArrowUp")).toBe(true);
    expect(isArrowKey("Enter")).toBe(false);
  });
});
