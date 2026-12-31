"use client";

import { memo, useMemo } from "react";
import type { LayoutResult } from "@/lib/layout";
import { linesOf } from "@/lib/tree/highlight";
import type { FocusSet } from "@/lib/tree/relations";

const styleClass = (i: number) => (i >= 3 ? "s3" : i === 2 ? "s2" : "");

/**
 * Łamana z zaokrąglonymi narożnikami (Bursztyn): promień do 10 px, nie więcej niż połowa krótszego z sąsiednich
 * odcinków — krótkie „schodki” zostają czytelne, a linie nie wychodzą poza swój przebieg.
 */
export function roundedPath(points: readonly (readonly [number, number])[], radius = 10): string {
  if (!points.length) return "";
  let d = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]!;
    const next = points[i + 1];
    if (!next) {
      d += ` L${x},${y}`;
      break;
    }
    const [px, py] = points[i - 1]!;
    const lenIn = Math.hypot(x - px, y - py);
    const lenOut = Math.hypot(next[0] - x, next[1] - y);
    const r = Math.min(radius, lenIn / 2, lenOut / 2);
    if (r < 1) {
      d += ` L${x},${y}`;
      continue;
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    const ax = round(x - ((x - px) / lenIn) * r);
    const ay = round(y - ((y - py) / lenIn) * r);
    const bx = round(x + ((next[0] - x) / lenOut) * r);
    const by = round(y + ((next[1] - y) / lenOut) * r);
    d += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
  }
  return d;
}

/**
 * Wszystkie linie drzewa jako jeden rysunek SVG pod kartami (w układzie współrzędnych płótna).
 * Kropki związków reagują na najechanie / dotknięcie (podpowiedź „1. małżeństwo · 1920–1935”).
 */
function TreeLinesView({
  layout,
  focus,
  onUnion,
  guards = [],
  selectedId = null,
  far = false,
}: {
  layout: LayoutResult;
  focus: FocusSet | null;
  onUnion: (unionId: string | null) => void;
  /** „Wychowywane przez”: cienkie przerywane linie (tylko dla wybranej osoby / trybu skupienia). */
  guards?: { id: string; x1: number; y1: number; x2: number; y2: number }[];
  /** Wybrana osoba: jej linie (rodzice, partnerzy, dzieci) grubsze, w akcencie i nad pozostałymi. */
  selectedId?: string | null;
  /** Mocne oddalenie — wyróżnione linie jeszcze grubsze, żeby było je widać. */
  far?: boolean;
}) {
  const { bounds } = layout;
  const pad = 40;
  const personOfNode = (nodeId: string) => (nodeId.startsWith("?") ? null : nodeId);
  const edgeOn = (unionId: string, nodeId: string) => {
    if (!focus) return true;
    const pid = personOfNode(nodeId);
    return focus.unions.has(unionId) && (pid === null || focus.persons.has(pid));
  };

  const lit = useMemo(() => linesOf(layout.edges, selectedId), [layout, selectedId]);

  return (
    <svg
      className="tree-lines absolute overflow-visible"
      style={{ left: bounds.x - pad, top: bounds.y - pad }}
      width={bounds.width + 2 * pad}
      height={bounds.height + 2 * pad}
      viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + 2 * pad} ${bounds.height + 2 * pad}`}
      aria-hidden="true"
    >
      {layout.edges.map((e) => (
        <path
          key={e.id}
          className={`ln ${styleClass(e.styleIndex)} ${e.kind === "secondary" ? "sec" : ""} ${edgeOn(e.unionId, e.nodeId) ? "" : "dim"}`}
          d={roundedPath(e.points)}
        />
      ))}
      {layout.edges.map((e) =>
        lit.edges.has(e.id) && edgeOn(e.unionId, e.nodeId) ? (
          <path key={`w-${e.id}`} data-testid="linia-wybranej" className={`ln sel ${far ? "sel-daleko" : ""} ${e.kind === "secondary" ? "sec" : ""}`} d={roundedPath(e.points)} />
        ) : null,
      )}
      {guards.map((g) => {
        const my = (g.y1 + g.y2) / 2;
        return <path key={g.id} className="guard" data-testid="linia-opieki" d={`M${g.x1},${g.y1} C${g.x1},${my} ${g.x2},${my} ${g.x2},${g.y2}`} />;
      })}
      {layout.unions.map((u) => {
        const on = !focus || focus.unions.has(u.id);
        return (
          <g key={u.id} className={on ? "" : "dim"}>
            <circle cx={u.x} cy={u.y} r={4} className={`dot ${styleClass(u.styleIndex)} ${lit.unions.has(u.id) ? "sel" : ""}`} />
            {u.label ? (
              <text x={u.x} y={u.y - 9} className="lbl">
                {u.label}.
              </text>
            ) : null}
            <circle
              cx={u.x}
              cy={u.y}
              r={13}
              // „nopan”: przesuwanie płótna nie startuje z kropki, więc stuknięcie palcem zawsze dochodzi jako kliknięcie.
              className="hit nopan"
              data-testid="zwiazek"
              data-zwiazek={u.id}
              onPointerEnter={(ev) => ev.pointerType === "mouse" && onUnion(u.id)}
              onPointerLeave={(ev) => ev.pointerType === "mouse" && onUnion(null)}
              onClick={(ev) => {
                ev.stopPropagation();
                onUnion(u.id);
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}

export const TreeLines = memo(TreeLinesView);
