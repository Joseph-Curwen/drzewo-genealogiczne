"use client";

import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { faceLabels } from "@/lib/media/faces";
import { fileUrl, thumbUrl, type Rect } from "@/lib/media/model";
import { clampView, fitInto, FULL, rectBetween, viewFor, zoomAt, type Pt, type Size, type View } from "@/lib/media/zoom";
import type { ImageSlide } from "./slides";

const percent = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

let ruler: CanvasRenderingContext2D | null = null;
/** Szerokość podpisu twarzy (12 px + marginesy) krojem strony. */
function labelWidth(text: string): number {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return text.length * 7 + 12;
  ruler.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(ruler.measureText(text).width) + 13;
}

/**
 * Zdjęcie z powiększaniem i przesuwaniem; przy powiększeniu 1× przesunięcie palcem zmienia slajd (`onSwipe`).
 * `target` — nazwany fragment: skan przybliża się do niego, reszta jest przyciemniona.
 * `marking` — jeden palec albo mysz rysuje prostokąt (dwa palce i kółko nadal powiększają), `drawn` to narysowany.
 */
export function ZoomImage({
  slide,
  showFaces = false,
  onSwipe,
  target = null,
  marking,
}: {
  slide: ImageSlide;
  showFaces?: boolean;
  onSwipe?: (dir: number) => void;
  target?: Rect | null;
  marking?: { drawn: Rect | null; onDraw: (r: Rect) => void };
}) {
  const [view, setView] = useState<View>(FULL);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const pointers = useRef(new Map<number, Pt>());
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ start: Pt; view: View; dist: number; mid: Pt } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ a: Pt; b: Pt } | null>(null);
  const [area, setArea] = useState<Size | null>(null);
  const [natural, setNatural] = useState<Size | null>(slide.width && slide.height ? { w: slide.width, h: slide.height } : null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Ramka dopasowana do proporcji zdjęcia — zaznaczenia (w % zdjęcia) leżą dokładnie na nim.
  const size = area?.w && area.h && natural ? fitInto(natural, area) : null;
  const fit = size ? { width: size.w, height: size.h } : null;

  // Wybrany fragment (także po obróceniu telefonu) ustawia kamerę; odznaczenie wraca do całości.
  const goal = !target ? "" : area && natural && size ? [target.x, target.y, target.w, target.h, area.w, area.h].join() : null;
  const [reached, setReached] = useState("");
  if (goal !== null && goal !== reached) {
    setReached(goal);
    setView(target && natural && area ? viewFor(target, natural, area) : FULL);
  }

  const zoom = (from: View, factor: number, at: Pt) => (area ? zoomAt(from, factor, at, area) : from);

  const rel = (e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };

  /** Punkt na zdjęciu w ułamkach (ramka jest już powiększona i przesunięta). */
  const onImage = (e: { clientX: number; clientY: number }): Pt => {
    const r = frame.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onDown = (e: RPointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, rel(e));
    const pts = [...pointers.current.values()];
    const mid = pts.length === 2 ? { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 } : pts[0]!;
    const dist = pts.length === 2 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : 0;
    gesture.current = { start: mid, view, dist, mid };
    setDragging(true);
    // Drugi palec = powiększanie, więc zaczęty prostokąt znika.
    if (marking) setDraft(pts.length === 1 ? { a: onImage(e), b: onImage(e) } : null);
  };
  const onMove = (e: RPointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, rel(e));
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && g.dist > 0) {
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      setView(zoom(g.view, dist / g.dist, g.mid));
    } else if (marking) {
      if (draft) setDraft({ a: draft.a, b: onImage(e) });
    } else if (pts.length === 1) {
      const p = pts[0]!;
      if (g.view.s > 1 && area) setView(clampView({ s: g.view.s, x: g.view.x + p.x - g.start.x, y: g.view.y + p.y - g.start.y }, area));
    }
  };
  const onUp = (e: RPointerEvent) => {
    const g = gesture.current;
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) {
      // Z dwóch palców został jeden — dalej przesuwamy od bieżącego miejsca.
      const rest = [...pointers.current.values()][0]!;
      gesture.current = { start: rest, view, dist: 0, mid: rest };
      return;
    }
    gesture.current = null;
    setDragging(false);
    if (marking) {
      const r = draft && e.type !== "pointercancel" ? rectBetween(draft.a, draft.b) : null;
      setDraft(null);
      if (r && r.w > 0.005 && r.h > 0.005) marking.onDraw(r);
      return;
    }
    if (onSwipe && g && p && g.view.s === 1 && view.s === 1) {
      const dx = p.x - g.start.x;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(p.y - g.start.y)) onSwipe(dx < 0 ? 1 : -1);
    }
  };

  const drawn = draft ? rectBetween(draft.a, draft.b) : (marking?.drawn ?? null);
  return (
    <div
      ref={box}
      className={`absolute inset-0 flex ${marking ? "cursor-crosshair" : ""} touch-none items-center justify-center overflow-hidden select-none`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={(e) => setView(zoom(view, Math.exp(-e.deltaY * 0.0015), rel(e)))}
      onDoubleClick={marking ? undefined : (e) => setView(view.s > 1 ? FULL : zoom(view, 2.5, rel(e)))}
      data-testid="powiekszenie"
    >
      <div
        ref={frame}
        className="relative max-h-full max-w-full"
        style={{
          ...(fit ?? {}),
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
          transition: dragging ? "none" : target ? "transform 320ms ease-in-out" : "transform 120ms ease-out",
        }}
      >
        {failed ? (
          <p className="p-6 text-center text-white/70">Nie udało się wczytać pliku. Mógł zostać usunięty.</p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={fileUrl(slide.mediaId)}
            alt={slide.title ?? "Zdjęcie"}
            draggable={false}
            onLoad={(e) => {
              setLoaded(true);
              const img = e.currentTarget;
              if (!natural && img.naturalWidth) setNatural({ w: img.naturalWidth, h: img.naturalHeight });
            }}
            onError={() => setFailed(true)}
            className={`block max-h-full max-w-full object-contain ${fit ? "h-full w-full" : ""}`}
            style={!loaded && slide.hasThumb ? { background: `center / contain no-repeat url("${thumbUrl(slide.mediaId)}")` } : undefined}
          />
        )}
        {/* Grubości dzielone przez powiększenie — na ekranie zawsze takie same. */}
        {target && !marking ? (
          <div
            data-testid="zaznaczony-fragment"
            className="pointer-events-none absolute border-[#ecb252]"
            style={{ ...percent(target), borderWidth: 2.5 / view.s, borderRadius: 6 / view.s, outline: `${4 / view.s}px solid rgb(236 178 82 / 0.35)`, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.38)" }}
          />
        ) : null}
        {drawn ? <div data-testid="rysowany-fragment" className="pointer-events-none absolute border-dashed border-[#ecb252] bg-[#ecb252]/20" style={{ ...percent(drawn), borderWidth: 2 / view.s }} /> : null}
        {showFaces
          ? slide.tags
              .filter((t) => t.face)
              .map((t) => (
                <div
                  key={t.id}
                  className="pointer-events-none absolute rounded-[6px] border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
                  style={percent(t.face!)}
                />
              ))
          : null}
        {showFaces && fit
          ? faceLabels(slide.tags, fit, labelWidth).map((l) => (
              <span
                key={l.id}
                data-testid="podpis-twarzy"
                className="pointer-events-none absolute rounded bg-black/70 px-1.5 py-0.5 text-[12px] leading-[18px] whitespace-nowrap"
                style={{ left: l.x, top: l.y }}
              >
                {l.text}
              </span>
            ))
          : null}
      </div>
    </div>
  );
}
