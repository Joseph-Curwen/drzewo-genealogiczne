"use client";

import { useReactFlow, useStore } from "@xyflow/react";
import { memo, useEffect, useMemo, useRef } from "react";
import { DEFAULT_LAYOUT_OPTIONS, type LayoutResult } from "@/lib/layout";
import type { BranchColors } from "@/lib/tree/branches";
import { miniBars, miniFrame, miniNames, miniTarget, miniView, type MiniFrame } from "@/lib/tree/mini-map";
import type { TreeData } from "@/lib/tree/model";

const MAX_WIDTH = 320;
const MIN_WIDTH = 180;
/** Miejsce na przyciski przy lewym dolnym rogu płótna („Drzewo / Wachlarz”, „Widok”) i na okienko z ciekawostką nad nimi. */
const LEFT_BUTTONS = 280;
const LEFT_TRIVIA = 344;
const NAME_SIZE = 10.5;
const nameWidth = (text: string) => text.length * NAME_SIZE * 0.6;

type Props = {
  /** Wycinek drzewa („Potomkowie”, „Dzieci”…): gdy widać go w całości, miniatura tylko zasłaniałaby osoby. */
  part: boolean;
  layout: LayoutResult;
  tree: TreeData;
  /** Wyróżnione osoby (tryb skupienia, pokolenie, kliknięte nazwisko) — w akcencie, reszta przygasa. */
  focus: Set<string> | null;
  colors: BranchColors | null;
  selectedId: string | null;
  /** Odstęp od prawej krawędzi płótna (przyciski, otwarta karta osoby). */
  right: number;
};

/** Miniatura całego drzewa: gdzie teraz jesteśmy i skok w inne miejsce (kliknięcie, przeciąganie ramki, kółko myszy). */
export function MiniTree({ layout, tree, focus, colors, selectedId, right, part }: Props) {
  const rf = useReactFlow();
  const [tx, ty, zoom] = useStore((s) => s.transform);
  const paneWidth = useStore((s) => s.width);
  const paneHeight = useStore((s) => s.height);
  const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(paneWidth - right - LEFT_TRIVIA)));
  const f = useMemo(() => miniFrame(layout.bounds, layout.rows.length, DEFAULT_LAYOUT_OPTIONS.cardWidth, width), [layout, width]);

  const svg = useRef<SVGSVGElement>(null);
  /** Przeciąganie: odległość kursora od środka ramki (złapana ramka nie skacze pod kursor). */
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const view = { x: -tx / zoom, y: -ty / zoom, width: paneWidth / zoom, height: paneHeight / zoom };
  const b = layout.bounds;
  const whole = b.x >= view.x && b.y >= view.y && b.x + b.width <= view.x + view.width && b.y + b.height <= view.y + view.height;
  const shown = paneWidth - right - width >= LEFT_BUTTONS && !(part && whole);

  // Kółko nad miniaturą przybliża drzewo; nasłuch ręczny, bo Reactowy `onWheel` nie może zatrzymać powiększania strony (Ctrl).
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      void rf.zoomTo(rf.getZoom() * 2 ** (-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), { duration: 0 });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [rf, shown]);

  if (!shown) return null;
  const frame = miniView(view, f);
  const selected = selectedId ? layout.nodes.find((n) => n.personId === selectedId) : undefined;

  const point = (e: React.PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const moveTo = (p: { x: number; y: number }) => {
    const c = miniTarget({ x: (p.x - f.ox) / f.sx, y: (p.y - f.oy) / f.sy }, view, layout.bounds);
    void rf.setCenter(c.x, c.y, { zoom, duration: 0 });
  };

  return (
    <div
      data-testid="miniatura"
      className="absolute bottom-3 z-[5] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-soft)] max-sm:hidden"
      style={{ right, width: f.width + 2, height: f.height + 2 }}
    >
      <svg
        ref={svg}
        width={f.width}
        height={f.height}
        role="img"
        aria-label="Miniatura drzewa"
        className="miniatura block cursor-pointer touch-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const p = point(e);
          const inside = p.x >= frame.x && p.x <= frame.x + frame.width && p.y >= frame.y && p.y <= frame.y + frame.height;
          grab.current = inside ? { dx: p.x - frame.x - frame.width / 2, dy: p.y - frame.y - frame.height / 2 } : { dx: 0, dy: 0 };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (!inside) moveTo(p);
        }}
        onPointerMove={(e) => {
          if (!grab.current) return;
          const p = point(e);
          moveTo({ x: p.x - grab.current.dx, y: p.y - grab.current.dy });
        }}
        onPointerUp={() => (grab.current = null)}
        onPointerCancel={() => (grab.current = null)}
      >
        <title>Miniatura drzewa — kliknij albo przeciągnij ramkę, żeby przejść w inne miejsce</title>
        <Bars layout={layout} f={f} focus={focus} colors={colors} />
        {/* Widać całe drzewo — sama obwódka, bez wypełnienia, które przyciemniałoby całą miniaturę. */}
        <rect data-testid="miniatura-ramka" className={`ramka ${frame.width > 0.9 * f.width ? "cala" : ""}`} x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={3} />
        {focus ? null : <Names layout={layout} tree={tree} f={f} />}
        {selected ? <circle className="wybrana" cx={(selected.x + selected.width / 2) * f.sx + f.ox} cy={(selected.y + selected.height / 2) * f.sy + f.oy} r={4.5} /> : null}
      </svg>
    </div>
  );
}

/* Pasy i nazwiska nie zmieniają się przy przesuwaniu płótna, więc nie rysują się przy każdej klatce. */

const Bars = memo(function Bars({ layout, f, focus, colors }: Pick<Props, "layout" | "focus" | "colors"> & { f: MiniFrame }) {
  const base = useMemo(() => miniBars(layout.nodes, f), [layout, f]);
  const branches = useMemo(
    () => (colors ? ([0, 1, 2, 3] as const).map((b) => miniBars(layout.nodes.filter((n) => n.personId && colors.of.get(n.personId)?.includes(b)), f, 1.5)) : []),
    [layout, f, colors],
  );
  const lit = useMemo(() => (focus ? miniBars(layout.nodes.filter((n) => n.personId && focus.has(n.personId)), f, 2) : ""), [layout, f, focus]);
  return (
    <>
      <path d={base} className={focus ? "pasy przygaszone" : "pasy"} />
      {branches.map((d, b) => (d ? <path key={b} d={d} fill={`var(--gal-${b})`} opacity={focus ? 0.25 : 1} /> : null))}
      {lit ? <path d={lit} className="wyroznione" data-testid="miniatura-wyroznione" /> : null}
    </>
  );
});

const Names = memo(function Names({ layout, tree, f }: Pick<Props, "layout" | "tree"> & { f: MiniFrame }) {
  const names = useMemo(() => miniNames(layout.nodes, tree, f, nameWidth, NAME_SIZE + 3), [layout, tree, f]);
  return names.map((n) => (
    <text key={n.key} x={n.x} y={n.y} fontSize={NAME_SIZE} data-testid="miniatura-nazwisko">
      {n.text}
    </text>
  ));
});
