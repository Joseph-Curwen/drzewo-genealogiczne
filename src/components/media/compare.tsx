"use client";

import { useState } from "react";
import { thumbUrl, type MediaRegion } from "@/lib/media/model";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import { RegionChips } from "./region-bar";
import type { ImageSlide } from "./slides";
import { ZoomImage } from "./zoom-image";

/** Tyle miniatur naraz przy wyborze drugiego dokumentu — reszta po „Pokaż więcej”. */
const PAGE = 60;

const nameOf = (s: ImageSlide) => s.title ?? "bez podpisu";

/** Dwa skany obok siebie (na telefonie jeden pod drugim); każdy powiększa się i przesuwa osobno. */
export function Compare({ slides, first, regionsOf }: { slides: ImageSlide[]; first: string; regionsOf: (s: ImageSlide) => MediaRegion[] }) {
  const [keys, setKeys] = useState<[string, string | null]>([first, null]);
  const [picking, setPicking] = useState<0 | 1 | null>(1);
  return (
    <div className="grid min-h-0 flex-1 grid-rows-2 gap-px bg-white/20 sm:grid-cols-2 sm:grid-rows-1" data-testid="porownanie">
      {([0, 1] as const).map((side) => {
        const slide = slides.find((s) => s.key === keys[side]);
        const name = side === 0 ? "Pierwszy dokument" : "Drugi dokument";
        return (
          <section key={side} aria-label={name} className="flex min-h-0 min-w-0 flex-col bg-[#101114]">
            {picking === side || !slide ? (
              <Picker
                slides={slides.filter((s) => s.key !== keys[side === 0 ? 1 : 0])}
                onPick={(key) => {
                  setKeys(side === 0 ? [key, keys[1]] : [keys[0], key]);
                  setPicking(null);
                }}
                onCancel={slide ? () => setPicking(null) : undefined}
              />
            ) : (
              <Pane key={slide.key} slide={slide} regions={regionsOf(slide)} onChange={() => setPicking(side)} />
            )}
          </section>
        );
      })}
    </div>
  );
}

function Pane({ slide, regions, onChange }: { slide: ImageSlide; regions: MediaRegion[]; onChange: () => void }) {
  const [region, setRegion] = useState<string | null>(null);
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 px-3 py-1 text-[13px]">
        <p className="min-w-0 flex-1 truncate font-medium" title={slide.title ?? undefined}>
          {nameOf(slide)}
          {slide.lines[0] ? <span className="ml-2 font-normal text-white/60">{slide.lines[0]}</span> : null}
        </p>
        <button type="button" aria-label={`Wybierz inny dokument zamiast: ${nameOf(slide)}`} className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-white/30 px-3 hover:bg-white/10 pointer-coarse:min-h-10" onClick={onChange}>
          Zmień
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <ZoomImage slide={slide} target={regions.find((r) => r.id === region)?.rect ?? null} />
      </div>
      {regions.length ? (
        <div className="shrink-0 px-3 py-1 text-[13px]">
          <RegionChips regions={regions} selected={region} onSelect={setRegion} />
        </div>
      ) : null}
    </>
  );
}

function Picker({ slides, onPick, onCancel }: { slides: ImageSlide[]; onPick: (key: string) => void; onCancel?: () => void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const terms = searchTerms(query);
  const found = terms.length
    ? slides.filter((s) => {
        const text = normalizeSearch([s.title, s.source, ...s.lines, ...s.tags.map((t) => t.name)].filter(Boolean).join(" "));
        return terms.every((t) => text.includes(t));
      })
    : slides;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="wybor-dokumentu">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <h2 className="mr-auto text-sm font-medium">Z czym porównać?</h2>
        {slides.length > 6 ? (
          <input
            type="search"
            value={query}
            placeholder="Szukaj po podpisie lub osobie"
            aria-label="Szukaj dokumentu do porównania"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            className="h-10 min-w-0 flex-1 basis-44 rounded-full border border-white/30 bg-white/10 px-3.5 text-base text-white outline-none placeholder:text-white/50 focus-visible:ring-2 focus-visible:ring-white/60 sm:max-w-64 sm:text-sm"
          />
        ) : null}
        {onCancel ? (
          <button type="button" className="inline-flex min-h-10 items-center rounded-full border border-white/30 px-3 text-[13px] hover:bg-white/10" onClick={onCancel}>
            Anuluj
          </button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {found.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
            {found.slice(0, limit).map((s) => (
              <li key={s.key}>
                <button type="button" className="block w-full rounded-[10px] pb-1 text-left outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60" onClick={() => onPick(s.key)} aria-label={`Porównaj z: ${nameOf(s)}`}>
                  <span className="block aspect-square overflow-hidden rounded-[10px] bg-white/10">
                    {s.hasThumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbUrl(s.mediaId)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : null}
                  </span>
                  <span className="mt-1 mx-0.5 line-clamp-2 text-[12px] leading-tight">{nameOf(s)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-white/60">Nic nie pasuje.</p>
        )}
        {found.length > limit ? (
          <button type="button" className="mt-3 inline-flex min-h-11 items-center rounded-full border border-white/30 px-4 text-[13px]" onClick={() => setLimit(limit + PAGE)}>
            Pokaż więcej (zostało {found.length - limit})
          </button>
        ) : null}
      </div>
    </div>
  );
}
