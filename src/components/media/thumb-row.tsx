"use client";

import { thumbUrl } from "@/lib/media/model";

export type ThumbFile = { id: string; caption: string | null; hasThumb: boolean; pdf: boolean };

/** Rząd małych miniatur (oś czasu osoby, panel miejsca na mapie, opowieści); stuknięcie otwiera plik w nakładce. */
export function ThumbRow({ files, onOpen, testId, className = "mt-1.5" }: { files: ThumbFile[]; onOpen: (index: number) => void; testId?: string; className?: string }) {
  if (!files.length) return null;
  return (
    <ul className={`flex flex-wrap gap-2 ${className}`} data-testid={testId}>
      {files.map((f, i) => (
        <li key={f.id}>
          <button
            type="button"
            onClick={() => onOpen(i)}
            title={f.caption ?? undefined}
            aria-label={`Otwórz: ${f.caption ?? (f.pdf ? "dokument PDF" : "zdjęcie")}`}
            className="group relative block h-20 w-16 overflow-hidden rounded-[8px] border border-border bg-bg"
          >
            {f.hasThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbUrl(f.id)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover group-hover:opacity-90" />
            ) : (
              <span className="grid h-full w-full place-items-center text-[12px] font-semibold text-muted">{f.pdf ? "PDF" : "plik"}</span>
            )}
            {f.pdf && f.hasThumb ? (
              <span className="absolute right-1 bottom-1 rounded-[5px] bg-surface/90 px-1 text-[10px] font-semibold" aria-hidden="true">
                PDF
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
