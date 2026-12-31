import { DEFAULT_LAYOUT_OPTIONS, type LayoutNode } from "@/lib/layout";
import type { TreeData } from "./model";
import { surnameForms } from "./view";

/*
  Nazwiska rodzin widoczne z daleka — jak nazwy miast na mapie. Osoby z tym samym nazwiskiem od urodzenia, stojące blisko
  siebie, tworzą skupisko; podpis leży nad nim, im większa rodzina, tym większy. Podpisy nigdy na siebie nie nachodzą:
  większe skupiska mają pierwszeństwo, mniejsze pojawiają się po przybliżeniu.
*/

/** `surname` — klucz nazwiska (`surnameKey`), do wyróżnienia całej rodziny po kliknięciu podpisu. */
export type SurnameLabel = { key: string; surname: string; text: string; count: number; x: number; y: number; size: number };

/** Zasięg skupiska na ekranie (px) — dalej stojąca część tej samej rodziny dostaje własny podpis. */
const REACH_X = 190;
const REACH_Y = 120;
/** Przerwa między wierszami, w której podpis nie zasłania kart — używana, gdy ma na ekranie choć tyle pikseli. */
const MIN_GAP = 14;
const PITCH = DEFAULT_LAYOUT_OPTIONS.cardHeight + DEFAULT_LAYOUT_OPTIONS.rowGap;

/** Wysokość liter na ekranie (px): 13 dla dwóch osób, najwyżej 26. */
export const labelSize = (count: number) => Math.min(26, Math.round(10 + 4.2 * Math.log2(count)));

export type SurnameCluster = { key: string; text: string; count: number; x: number; y: number };

/** Skupiska tego samego nazwiska, największe pierwsze. `scale` — piksele na jednostkę płótna, `reach` — zasięg skupiska w pikselach. */
export function surnameClusters(
  nodes: Pick<LayoutNode, "personId" | "x" | "y" | "width" | "height">[],
  tree: TreeData,
  scale: { x: number; y: number },
  reach: { x: number; y: number },
): SurnameCluster[] {
  const person = new Map(tree.persons.map((p) => [p.id, p]));
  const families = new Map<string, { x: number; y: number; sex: string; form: string }[]>();
  for (const n of nodes) {
    const p = n.personId ? person.get(n.personId) : undefined;
    const name = p && surnameForms(p.birthSurname ?? p.surname);
    if (!p || !name) continue;
    const at = { x: (n.x + n.width / 2) * scale.x, y: (n.y + n.height / 2) * scale.y, sex: p.sex, form: name.male };
    const family = families.get(name.key);
    if (family) family.push(at);
    else families.set(name.key, [at]);
  }

  const clusters: SurnameCluster[] = [];
  for (const [key, all] of families) {
    let rest = all;
    while (rest.length > 1) {
      // Najgęstsze miejsce rodziny: osoba z największą liczbą krewnych w zasięgu.
      let best: typeof rest = [];
      for (const c of rest) {
        const near = rest.filter((o) => Math.abs(o.x - c.x) <= reach.x && Math.abs(o.y - c.y) <= reach.y);
        if (near.length > best.length) best = near;
      }
      if (best.length < 2) break;
      const taken = new Set(best);
      rest = rest.filter((o) => !taken.has(o));
      const male = best.find((o) => o.sex !== "K");
      const form = (male ?? best[0]!).form;
      const mean = (f: (o: (typeof best)[number]) => number) => best.reduce((s, o) => s + f(o), 0) / best.length;
      clusters.push({ key, text: male ? form : (surnameForms(form)?.female ?? form), count: best.length, x: mean((o) => o.x), y: mean((o) => o.y) });
    }
  }
  return clusters.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || a.x - b.x || a.y - b.y);
}

/**
 * Położenia w układzie płótna. `zoom` — powiększenie, dla którego liczone są odstępy; `width` — szerokość napisu na ekranie.
 * Najpierw najbliższa przerwa między wierszami (podpis nie zasłania kart), potem środek skupiska i miejsca nad i pod nim;
 * gdy wszędzie ciasno, podpis się nie pojawia.
 */
export function surnameLabels(
  nodes: Pick<LayoutNode, "personId" | "x" | "y" | "width" | "height">[],
  tree: TreeData,
  zoom: number,
  width: (text: string, size: number) => number,
): SurnameLabel[] {
  const clusters = surnameClusters(nodes, tree, { x: zoom, y: zoom }, { x: REACH_X, y: REACH_Y });
  type Box = [number, number, number, number];
  const placed: Box[] = [];
  const out: SurnameLabel[] = [];
  for (const c of clusters) {
    const size = labelSize(c.count);
    const w = width(c.text, size) + 10;
    const h = size * 1.25;
    const box = (dy: number): Box => [c.x - w / 2, c.y + dy - h / 2, c.x + w / 2, c.y + dy + h / 2];
    const gap = (Math.round((c.y / zoom + DEFAULT_LAYOUT_OPTIONS.rowGap / 2) / PITCH) * PITCH - DEFAULT_LAYOUT_OPTIONS.rowGap / 2) * zoom - c.y;
    const inGap = DEFAULT_LAYOUT_OPTIONS.rowGap * zoom >= MIN_GAP ? [gap, gap + (gap > 0 ? -PITCH : PITCH) * zoom] : [];
    const dy = [...inGap, 0, -h, h, -2 * h, 2 * h].find((d) => {
      const b = box(d);
      return !placed.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3]);
    });
    if (dy === undefined) continue;
    placed.push(box(dy));
    out.push({ key: `${c.key}|${Math.round(c.x)}|${Math.round(c.y)}`, surname: c.key, text: c.text, count: c.count, x: c.x / zoom, y: (c.y + dy) / zoom, size });
  }
  return out;
}
