"use client";

import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/components/edit/api";
import type { MediaText } from "@/lib/media/model";
import { findTerms, highlight } from "@/lib/media/text";

/** Tekst z wyróżnionymi szukanymi słowami. */
export function Marked({ text, terms }: { text: string; terms: string[] }) {
  return terms.length
    ? highlight(text, terms).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-[3px] bg-[#ecb252] px-0.5 text-[#1c1814]">
            {p.text}
          </mark>
        ) : (
          p.text
        ),
      )
    : text;
}

type Tab = "translation" | "transcription";

/** Przepisana treść obok skanu (na telefonie pod nim): tłumaczenie i oryginał. */
export function TextPanel({ mediaId, terms }: { mediaId: string; terms: string[] }) {
  const [text, setText] = useState<MediaText | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Tab | null>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    apiGet<MediaText>(`/api/pliki/${mediaId}/tresc`, ctrl.signal)
      .then(setText)
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [mediaId, attempt]);

  const both = !!text?.translation && !!text.transcription;
  // Najpierw po polsku, chyba że szukane słowo jest tylko w oryginale.
  const has = (t: string | null) => !!t && findTerms(t, terms).length > 0;
  const tab: Tab = picked ?? (!text?.translation || (terms.length && !has(text.translation) && has(text.transcription)) ? "transcription" : "translation");
  const shown = text?.[tab] ?? null;

  useEffect(() => {
    const box = body.current;
    const mark = box?.querySelector("mark");
    if (box) box.scrollTop = mark ? Math.max(0, mark.offsetTop - box.clientHeight / 3) : 0;
  }, [shown]);

  return (
    <section
      aria-label="Treść dokumentu"
      data-testid="tresc-dokumentu"
      className="flex h-[52%] shrink-0 flex-col border-white/15 bg-[#1b1c21] max-sm:border-t sm:h-auto sm:w-[min(440px,45%)] sm:border-l"
    >
      <div className="flex shrink-0 items-center gap-1.5 px-4 pt-3 pb-2 text-[13px]">
        {both ? (
          (
            [
              ["translation", "Tłumaczenie"],
              ["transcription", "Oryginał"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setPicked(k)} className={`min-h-9 rounded-full px-3 font-medium pointer-coarse:min-h-10 ${tab === k ? "bg-white/20" : "text-white/70 hover:bg-white/10"}`}>
              {label}
            </button>
          ))
        ) : (
          <h2 className="font-medium text-white/70">{tab === "translation" ? "Tłumaczenie" : "Treść dokumentu"}</h2>
        )}
      </div>
      <div ref={body} tabIndex={0} aria-label="Tekst dokumentu" role="region" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 text-base leading-relaxed break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-inset">
        {error ? (
          <>
            <p>{error}</p>
            <button
              type="button"
              className="min-h-11 underline underline-offset-2"
              onClick={() => {
                setError(null);
                setAttempt((n) => n + 1);
              }}
            >
              Spróbuj ponownie
            </button>
          </>
        ) : !text ? (
          <p className="text-white/60">Wczytywanie treści…</p>
        ) : shown ? (
          <Marked text={shown} terms={terms} />
        ) : (
          <p className="text-white/60">Treść została usunięta.</p>
        )}
      </div>
    </section>
  );
}
