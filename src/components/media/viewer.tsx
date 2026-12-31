"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { splitLinks, withoutTargets } from "@/lib/links/links";
import { fileUrl, thumbUrl, type MediaRegion, type Rect } from "@/lib/media/model";
import { Compare } from "./compare";
import { RegionChips, RegionEditor } from "./region-bar";
import type { ImageSlide, Slide } from "./slides";
import { TextPanel } from "./text-panel";
import { ZoomImage } from "./zoom-image";

/*
  Nakładka do oglądania (bez wychodzenia z drzewa): zdjęcia z powiększaniem (kółko myszy, dwuklik, dwa palce,
  przeciąganie), przewijanie (strzałki, przesunięcie palcem), osoby na zdjęciu z zaznaczeniem twarzy.
  Nazwane fragmenty skanu przybliżają się po stuknięciu; „Porównaj” kładzie obok siebie dwa skany z tego samego zestawu.
  Te same „slajdy” dla galerii i dowodów: zdjęcie/skan, PDF (otwiera się w nowej karcie na właściwej stronie), link.
*/

const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;

export function Viewer({
  slides,
  start = 0,
  label,
  onClose,
  onSelectPerson,
  onEdit,
  terms = [],
  openText = false,
}: {
  slides: Slide[];
  start?: number;
  label: string;
  onClose: () => void;
  onSelectPerson?: (id: string) => void;
  /** Tryb edycji: „Zmień” przy zdjęciu (opis, osoby, twarze) i zaznaczanie fragmentów. */
  onEdit?: (mediaId: string) => void;
  /** Szukane słowa — wyróżnione w przepisanej treści. */
  terms?: string[];
  /** Od razu pokaż treść (bez tego: otwarta na szerokim ekranie, na telefonie pod przyciskiem „Treść”). */
  openText?: boolean;
}) {
  const [index, setIndex] = useState(Math.min(start, Math.max(0, slides.length - 1)));
  const [showFaces, setShowFaces] = useState(false);
  const [showText, setShowText] = useState(() => openText || (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches));
  /** Telefon: opis pod zdjęciem schowany (długie źródło i wiele osób zabierały miejsce zdjęciu); zostaje przy następnych. */
  const [bare, setBare] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const slide = slides[index];
  // Wybrany fragment, zaznaczanie i porównanie dotyczą tylko bieżącego slajdu — po przejściu dalej znikają.
  const [picked, setPicked] = useState<{ key: string; region: string } | null>(null);
  const [mark, setMark] = useState<{ key: string; drawn: Rect | null } | null>(null);
  const [comparing, setComparing] = useState(false);
  /** Fragmenty dodane i usunięte przed chwilą w tej nakładce (karta pod spodem pobiera dane na nowo dopiero dla następnej). */
  const [changed, setChanged] = useState<Record<string, MediaRegion[]>>({});
  const regionsOf = (s: ImageSlide) => changed[s.mediaId] ?? s.regions;
  const marking = mark && slide && mark.key === slide.key ? mark : null;
  const go = (d: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + d)));
  /** Esc: najpierw wychodzi z porównania albo z zaznaczania, dopiero potem zamyka. */
  const back = comparing ? "compare" : marking ? "mark" : null;

  // Od razu przy wstawieniu okna (layout), żeby Esc działał także wtedy, gdy otwiera się po pobraniu opisu, a nie wprost od kliknięcia.
  useLayoutEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (back === "compare") setComparing(false);
        else if (back === "mark") setMark(null);
        else onClose();
      } else if (back || (e.target as Element | null)?.tagName === "INPUT") return;
      else if (e.key === "ArrowRight") setIndex((i) => Math.min(slides.length - 1, i + 1));
      else if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, slides.length, back]);

  if (!slide || typeof document === "undefined") return null;
  const tags = slide.kind === "link" ? [] : slide.tags;
  const regions = slide.kind === "image" ? regionsOf(slide) : [];
  const region = regions.find((r) => picked?.key === slide.key && picked.region === r.id) ?? null;
  const pick = (id: string | null) => setPicked(id ? { key: slide.key, region: id } : null);
  // Ten sam skan może być w zestawie kilka razy (dowód dwóch faktów) — do porównania liczy się raz.
  const seen = new Set(slide.kind === "image" ? [slide.mediaId] : []);
  const images = slides.filter((s): s is ImageSlide => s.kind === "image" && (s.key === slide.key || (!seen.has(s.mediaId) && !!seen.add(s.mediaId))));
  const textOf = slide.kind !== "link" && slide.hasText ? slide.mediaId : null;
  const hasFaces = tags.some((t) => t.face);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={label} data-testid="nakladka" className="fixed inset-0 z-[60] flex flex-col bg-[#101114]/95 text-white">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <p className="min-w-0 flex-1 truncate text-sm text-white/80">
          {label}
          {slides.length > 1 && !comparing ? <span className="ml-2 tabular-nums">{index + 1} / {slides.length}</span> : null}
        </p>
        {slide.kind === "image" && images.length > 1 && !marking ? (
          <button type="button" aria-pressed={comparing} className={`inline-flex min-h-10 items-center rounded-full border px-3 text-[13px] whitespace-nowrap ${comparing ? "border-white bg-white text-[#1a1c21]" : "border-white/30"}`} onClick={() => setComparing((v) => !v)}>
            {comparing ? "Zakończ porównanie" : "Porównaj"}
          </button>
        ) : null}
        {textOf && !comparing ? (
          <button type="button" aria-pressed={showText} className={`inline-flex min-h-10 items-center rounded-full border px-3 text-[13px] ${showText ? "border-white bg-white text-[#1a1c21]" : "border-white/30"}`} onClick={() => setShowText((v) => !v)}>
            Treść
          </button>
        ) : null}
        {onEdit && slide.kind !== "link" && !comparing ? (
          <button type="button" className="inline-flex min-h-10 items-center rounded-full border border-white/30 px-3 text-[13px]" onClick={() => onEdit(slide.mediaId)}>
            Zmień
          </button>
        ) : null}
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Zamknij" className="grid h-11 w-11 place-items-center rounded-full text-2xl hover:bg-white/10">
          ×
        </button>
      </div>

      {comparing && slide.kind === "image" ? (
        <Compare slides={images} first={slide.key} regionsOf={regionsOf} />
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <div className="relative min-h-0 min-w-0 flex-1">
            {slide.kind === "image" ? (
              <ZoomImage
                key={slide.key}
                slide={slide}
                showFaces={showFaces && !marking}
                onSwipe={go}
                target={marking ? null : (region?.rect ?? null)}
                marking={marking ? { drawn: marking.drawn, onDraw: (drawn) => setMark({ key: slide.key, drawn }) } : undefined}
              />
            ) : slide.kind === "pdf" ? (
              <PdfPanel slide={slide} />
            ) : (
              <LinkPanel slide={slide} />
            )}
            {slides.length > 1 && !marking ? (
              <>
                <button
                  type="button"
                  aria-label="Poprzedni"
                  disabled={index === 0}
                  onClick={() => go(-1)}
                  className="absolute top-1/2 left-2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-2xl disabled:opacity-20 sm:grid"
                >
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="Następny"
                  disabled={index === slides.length - 1}
                  onClick={() => go(1)}
                  className="absolute top-1/2 right-2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-2xl disabled:opacity-20 sm:grid"
                >
                  ›
                </button>
              </>
            ) : null}
          </div>
            {textOf && showText ? <TextPanel key={textOf} mediaId={textOf} terms={terms} /> : null}
          </div>

          {slide.kind !== "link" && !marking ? (
            <button
              type="button"
              aria-expanded={!bare}
              className="flex h-11 w-full shrink-0 items-center justify-center gap-1.5 text-[13px] text-white/80 sm:hidden"
              onClick={() => setBare((v) => !v)}
            >
              {bare ? "Pokaż opis" : "Ukryj opis"}
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={bare ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
              </svg>
            </button>
          ) : null}
          <div
            data-testid="nakladka-opis"
            className={`shrink-0 space-y-1 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm max-sm:overflow-y-auto max-sm:overscroll-contain max-sm:pt-0 ${
              marking ? "" : bare && slide.kind !== "link" ? "max-sm:hidden" : textOf && showText ? "max-sm:max-h-[18dvh]" : "max-sm:max-h-[32dvh]"
            }`}
          >
            {slide.title ? <p className="font-medium" data-testid="nakladka-tytul">{slide.title}</p> : null}
            {slide.lines.map((l) => (
              <p key={l} className="text-white/70">
                {l}
              </p>
            ))}
            {slide.kind !== "link" ? <SourceLine source={slide.source ?? null} url={slide.sourceUrl ?? null} /> : null}
            {slide.kind === "image" && !marking ? <RegionChips regions={regions} selected={region?.id ?? null} onSelect={pick} /> : null}
            {onEdit && slide.kind === "image" ? (
              <RegionEditor
                key={slide.key}
                mediaId={slide.mediaId}
                title={slide.title}
                regions={regions}
                selected={region}
                marking={!!marking}
                drawn={marking?.drawn ?? null}
                onMarking={(on) => setMark(on ? { key: slide.key, drawn: null } : null)}
                onChange={(next, select) => {
                  setChanged({ ...changed, [slide.mediaId]: next });
                  pick(select);
                }}
              />
            ) : null}
            {tags.length && !marking ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-white/60">Na zdjęciu:</span>
                {tags.map((t) =>
                  onSelectPerson ? (
                    <button key={t.id} type="button" className="rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20" onClick={() => onSelectPerson(t.personId)}>
                      {t.name}
                    </button>
                  ) : (
                    <span key={t.id} className="rounded-full bg-white/10 px-2.5 py-1">
                      {t.name}
                    </span>
                  ),
                )}
                {hasFaces && slide.kind === "image" ? (
                  <button type="button" aria-pressed={showFaces} className="rounded-full border border-white/30 px-2.5 py-1" onClick={() => setShowFaces((v) => !v)}>
                    {showFaces ? "Ukryj zaznaczenia" : "Pokaż twarze"}
                  </button>
                ) : null}
              </div>
            ) : null}
            {slides.length > 1 && !marking ? <p className="text-[12px] text-white/50 sm:hidden">Przesuń palcem, żeby zobaczyć następny.</p> : null}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

/** Źródło pliku: opis jest odnośnikiem do strony www, jeśli ją znamy (adres w osobnym polu albo w samym opisie). */
function SourceLine({ source, url }: { source: string | null; url: string | null }) {
  if (!source && !url) return null;
  const link = "underline underline-offset-2 [overflow-wrap:anywhere]";
  return (
    <p className="text-white/70" data-testid="zrodlo-pliku">
      {source ? "Źródło: " : ""}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" title={url} className={`${link} text-white`}>
          {source ? withoutTargets(source) : null}
          <span className={source ? "sr-only" : undefined}>{source ? " — " : ""}Otwórz źródło w internecie</span>
          <span aria-hidden="true"> ↗</span>
        </a>
      ) : (
        splitLinks(source!).map((p, i) =>
          p.target?.kind === "www" ? (
            <a key={i} href={p.target.url} target="_blank" rel="noopener noreferrer" title={p.target.url} className={`${link} text-white`}>
              {p.text}
              <span aria-hidden="true"> ↗</span>
            </a>
          ) : (
            p.text
          ),
        )
      )}
    </p>
  );
}

function PdfPanel({ slide }: { slide: Extract<Slide, { kind: "pdf" }> }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
      {slide.hasThumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbUrl(slide.mediaId)} alt="" className="max-h-[55%] rounded bg-white shadow-lg" />
      ) : (
        <div className="grid h-40 w-32 place-items-center rounded bg-white/10 text-3xl" aria-hidden="true">
          PDF
        </div>
      )}
      <p className="text-sm text-white/70">
        Dokument PDF{slide.pageCount ? ` · ${slide.pageCount} ${plural(slide.pageCount, "strona", "strony", "stron")}` : ""}
      </p>
      <a
        href={fileUrl(slide.mediaId, slide.page)}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="otworz-pdf"
        className="inline-flex h-11 items-center rounded-full bg-white px-5 text-sm font-medium text-[#1a1c21]"
      >
        {slide.page ? `Otwórz PDF na stronie ${slide.page}` : "Otwórz PDF"}
      </a>
    </div>
  );
}

function LinkPanel({ slide }: { slide: Extract<Slide, { kind: "link" }> }) {
  let host = "";
  try {
    host = new URL(slide.url).hostname;
  } catch {
    /* zły adres — pokazujemy sam tekst */
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-4xl" aria-hidden="true">
        🔗
      </p>
      <p className="max-w-md text-base font-medium break-words">{slide.title}</p>
      {host ? <p className="text-sm text-white/60">{host}</p> : null}
      <a href={slide.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center rounded-full bg-white px-5 text-sm font-medium text-[#1a1c21]">
        Otwórz stronę
      </a>
    </div>
  );
}
