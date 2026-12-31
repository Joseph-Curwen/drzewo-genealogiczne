"use client";

import { LIMITS, sniff, type StoredMime, type ThumbMime } from "@/lib/media/files";

/*
  Przygotowanie plików w przeglądarce przed wysłaniem (sekcja 8 specyfikacji):
  - zdjęcia: ponowne zapisanie przez <canvas> → WebP (starsze Safari: JPEG), dłuższy bok 2560 px
    (dokumenty 4000 px i wyższa jakość — tekst ma być czytelny), miniatura 400 px. Zapis przez canvas usuwa
    wszystkie ukryte dane (EXIF, w tym GPS); obrót z aparatu jest uwzględniany przy rysowaniu.
  - PDF: bez zmian; miniatura 1. strony i liczba stron przez pdf.js (ładowany dopiero tutaj).
*/

export type PreparedFile = {
  name: string;
  mime: StoredMime;
  blob: Blob;
  thumbMime: ThumbMime | null;
  thumb: Blob | null;
  width: number | null;
  height: number | null;
  pageCount: number | null;
};

async function head(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, 32).arrayBuffer());
}

/** Komunikat, gdy pliku nie przyjmujemy (typ, rozmiar); null — w porządku. */
export async function checkInput(file: File): Promise<string | null> {
  const type = sniff(await head(file));
  if (type === "image/heic" || /\.hei[cf]$/i.test(file.name)) {
    return `„${file.name}”: ten format (HEIC) nie jest obsługiwany — zapisz zdjęcie jako JPG.`;
  }
  if (type === "application/pdf") {
    return file.size > LIMITS.pdfBytes ? `„${file.name}”: PDF może mieć najwyżej 45 MB.` : null;
  }
  if (type === "image/jpeg" || type === "image/png" || type === "image/webp") {
    return file.size > LIMITS.imageInputBytes ? `„${file.name}”: zdjęcie może mieć najwyżej 30 MB.` : null;
  }
  return `„${file.name}”: to nie jest zdjęcie (JPG, PNG, WebP) ani PDF.`;
}

export async function isPdfFile(file: File): Promise<boolean> {
  return sniff(await head(file)) === "application/pdf";
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Nie udało się odczytać zdjęcia."));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** WebP, a gdy przeglądarka nie umie go zapisać (starsze Safari zwraca PNG) — JPEG. */
async function encode(canvas: HTMLCanvasElement, quality: number): Promise<{ blob: Blob; mime: "image/webp" | "image/jpeg" }> {
  const webp = await toBlob(canvas, "image/webp", quality);
  if (webp && webp.type === "image/webp") return { blob: webp, mime: "image/webp" };
  const jpeg = await toBlob(canvas, "image/jpeg", quality);
  if (!jpeg) throw new Error("Nie udało się przygotować zdjęcia.");
  return { blob: jpeg, mime: "image/jpeg" };
}

function draw(source: CanvasImageSource, w: number, h: number, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // przezroczyste PNG → białe tło (JPEG nie ma przezroczystości)
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function prepareImage(file: File, document: boolean): Promise<PreparedFile> {
  const img = await loadImage(file);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error(`„${file.name}”: nie udało się odczytać zdjęcia.`);
  const main = draw(img, w, h, document ? LIMITS.documentSide : LIMITS.photoSide);
  const encoded = await encode(main, document ? 0.92 : 0.85);
  const thumbCanvas = draw(main, main.width, main.height, LIMITS.thumbSide);
  const thumb = await encode(thumbCanvas, 0.8);
  const size = { width: main.width, height: main.height };
  // Zwolnienie pamięci dużego płótna (iPhone ma limit pamięci na <canvas>).
  main.width = main.height = 0;
  return {
    name: file.name,
    mime: encoded.mime,
    blob: encoded.blob,
    thumbMime: thumb.mime,
    thumb: thumb.blob,
    width: size.width,
    height: size.height,
    pageCount: null,
  };
}

/** PDF: plik bez zmian + miniatura 1. strony. Gdy pdf.js nie da rady (np. PDF z hasłem) — bez miniatury. */
export async function preparePdf(file: File): Promise<PreparedFile> {
  let thumb: { blob: Blob; mime: ThumbMime } | null = null;
  let pageCount: number | null = null;
  try {
    const pdfjs = await import("pdfjs-dist");
    // Bez osobnego wątku (worker): pdf.js użyje modułu w tym samym wątku — wystarczy do jednej strony,
    // a nie wymaga dodatkowego pliku ani zmian w CSP.
    const g = globalThis as { pdfjsWorker?: unknown };
    g.pdfjsWorker ??= await import("pdfjs-dist/build/pdf.worker.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    pageCount = doc.numPages;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (LIMITS.thumbSide * 1.5) / Math.max(base.width, base.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    thumb = await encode(draw(canvas, canvas.width, canvas.height, LIMITS.thumbSide), 0.85);
    await task.destroy();
  } catch {
    thumb = null;
  }
  return {
    name: file.name,
    mime: "application/pdf",
    blob: file,
    thumbMime: thumb?.mime ?? null,
    thumb: thumb?.blob ?? null,
    width: null,
    height: null,
    pageCount,
  };
}
