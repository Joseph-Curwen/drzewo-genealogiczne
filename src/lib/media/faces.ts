import type { MediaTag } from "./model";

/*
  Podpisy zaznaczonych twarzy: żaden nie zasłania innego podpisu ani cudzej twarzy i nie wystaje poza zdjęcie na boki.
  Pełne imiona i nazwiska, gdy wszystkie się mieszczą; inaczej (telefon, osoby blisko siebie) same imiona.
*/

export type FaceLabel = { id: string; text: string; /** Lewy górny róg podpisu, px od rogu zdjęcia. */ x: number; y: number };
type Box = { x1: number; y1: number; x2: number; y2: number };
type Face = Pick<MediaTag, "id" | "name" | "shortName" | "face">;

const GAP = 4;
const hit = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

function place(faces: { id: string; text: string; box: Box }[], size: { width: number; height: number }, width: (text: string) => number, height: number, force: boolean): FaceLabel[] | null {
  const placed: Box[] = [];
  const out: FaceLabel[] = [];
  for (const f of faces) {
    const w = width(f.text);
    const mid = (f.box.x1 + f.box.x2) / 2 - w / 2;
    const x = Math.max(0, Math.min(mid, size.width - w));
    const row = height + 2;
    // Pod twarzą, nad nią, potem coraz niższe wiersze pod twarzą (tylko przy samych imionach).
    const tops = [f.box.y2 + GAP, f.box.y1 - GAP - height, ...(force ? [1, 2, 3].map((i) => f.box.y2 + GAP + i * row) : [])];
    const boxes = tops.map((y) => ({ x1: x, y1: y, x2: x + w, y2: y + height }));
    const inside = boxes.filter((b) => b.y1 >= 0 && b.y2 <= size.height);
    const free = w <= size.width ? inside.find((b) => !placed.some((o) => hit(b, o)) && !faces.some((o) => o !== f && hit(b, o.box))) : undefined;
    // Tłum na małym zdjęciu: lepiej zasłonić fragment cudzej ramki niż inny podpis.
    const chosen = free ?? (force ? (inside.find((b) => !placed.some((o) => hit(b, o))) ?? boxes[0]!) : null);
    if (!chosen) return null;
    placed.push(chosen);
    out.push({ id: f.id, text: f.text, x: chosen.x1, y: chosen.y1 });
  }
  return out;
}

/** `size` = rozmiar zdjęcia na ekranie (px), `width` = szerokość podpisu z marginesami (px). */
export function faceLabels(tags: Face[], size: { width: number; height: number }, width: (text: string) => number, height = 22): FaceLabel[] {
  const faces = tags
    .filter((t) => t.face)
    .map((t) => ({
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      box: { x1: t.face!.x * size.width, y1: t.face!.y * size.height, x2: (t.face!.x + t.face!.w) * size.width, y2: (t.face!.y + t.face!.h) * size.height },
    }))
    .sort((a, b) => a.box.x1 - b.box.x1 || (a.id < b.id ? -1 : 1));
  const full = place(faces.map((f) => ({ ...f, text: f.name })), size, width, height, false);
  return full ?? place(faces.map((f) => ({ ...f, text: f.shortName })), size, width, height, true)!;
}
