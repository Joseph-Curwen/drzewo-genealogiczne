import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { buildSeedRows } from "@/lib/seed";
import { generateLargeFixture } from "@/lib/seed/large";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { toLayoutInput } from "./model";
import { labelSize, surnameLabels } from "./surname-labels";
import { surnameOptions } from "./view";

const width = (t: string, size: number) => t.length * size * 0.6;

describe("nazwiska rodzin widoczne z daleka", () => {
  const big = treeFromSeed(buildSeedRows(generateLargeFixture()));
  const L = computeLayout(toLayoutInput(big));

  it("podpisy nigdy na siebie nie nachodzą, a po przybliżeniu jest ich więcej", () => {
    const counts = [0.04, 0.1, 0.2, 0.4].map((zoom) => {
      const labels = surnameLabels(L.nodes, big, zoom, width);
      const boxes = labels.map((l) => {
        const [w, h] = [width(l.text, l.size), l.size];
        return [l.x * zoom - w / 2, l.y * zoom - h / 2, l.x * zoom + w / 2, l.y * zoom + h / 2] as const;
      });
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], `${zoom}`).toBe(false)),
      );
      return labels.length;
    });
    expect(counts[0]).toBeGreaterThan(5);
    expect(counts[3]).toBeGreaterThan(counts[0]!);
  });

  it("większe skupisko — większe litery; tylko nazwiska z drzewa, w tej samej formie co w oknie „Widok”", () => {
    expect(labelSize(2)).toBeLessThan(labelSize(8));
    expect(labelSize(500)).toBe(26);
    const known = new Set(surnameOptions(big).flatMap((o) => o.label.split(" / ")));
    for (const l of surnameLabels(L.nodes, big, 0.2, width)) {
      expect(known.has(l.text), l.text).toBe(true);
      expect(l.count).toBeGreaterThan(1);
    }
  });

  it("małe drzewo: główna rodzina podpisana, pojedyncze nazwiska nie; same kobiety — forma żeńska", () => {
    const tree = treeFromSeed(buildSeedRows());
    const nodes = computeLayout(toLayoutInput(tree)).nodes;
    const texts = surnameLabels(nodes, tree, 0.3, width).map((l) => l.text);
    expect(texts).toContain("Łęcki");
    const two = tree.persons.slice(0, 3).map((p, i) => ({ ...p, sex: "K" as const, surname: null, birthSurname: i < 2 ? "Żółkiewska" : "Sowa" }));
    const at = (i: number) => ({ personId: two[i]!.id, x: i * 200, y: 0, width: 184, height: 64 });
    expect(surnameLabels([at(0), at(1), at(2)], { ...tree, persons: two }, 0.3, width).map((l) => l.text)).toEqual(["Żółkiewska"]);
    expect(surnameLabels([], tree, 0.3, width)).toEqual([]);
  });
});
