"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { LinkedText } from "@/components/links/linked-text";
import { mediaSlide } from "@/components/media/slides";
import { ThumbRow } from "@/components/media/thumb-row";
import { Viewer } from "@/components/media/viewer";
import { formatPl } from "@/lib/dates";
import type { Links } from "@/lib/links/links";
import { fileUrl, isPdfItem, thumbUrl } from "@/lib/media/model";
import type { Story, StoryFile } from "@/lib/stories/model";
import { parseStory, type Inline } from "@/lib/stories/text";

/** Podpis pliku: opis, a pod nim data i miejsce. */
const caption = (f: StoryFile) => f.media.caption ?? (isPdfItem(f.media) ? "dokument PDF" : "zdjęcie");
const short = (t: string) => (t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t);

/**
 * Treść opowieści albo rozdziału: akapity, śródtytuły, skany w tekście, przypisy i osoby. Tekst z bazy zawsze jako tekst
 * (nigdy HTML). Stuknięcie w skan otwiera nakładkę ze wszystkimi plikami tej opowieści.
 */
export function StoryText({ story, links, large = false }: { story: Story; links: Links; /** Rozdział: większe litery i skany. */ large?: boolean }) {
  const router = useRouter();
  const text = useMemo(() => parseStory(story.body), [story.body]);
  const [open, setOpen] = useState<number | null>(null);
  const byNumber = new Map(story.files.map((f, i) => [f.n, { f, i }]));
  const rest = story.files.filter((f) => !text.files.has(f.n));
  const anchor = (kind: "przypis" | "odsylacz", n: number) => `${kind}-${story.number}-${n}`;
  const firstUse = new Set<number>();

  const linked = (t: string) => <LinkedText text={t} links={links} />;
  const line = (parts: Inline[]) =>
    parts.map((p, i) => {
      if (p.t === "b") return <strong key={i}>{linked(p.text)}</strong>;
      if (p.t === "i") return <em key={i}>{linked(p.text)}</em>;
      if (p.t === "note") {
        return (
          <sup key={i} id={anchor("odsylacz", p.n)} className="scroll-mt-28">
            <a href={`#${anchor("przypis", p.n)}`} aria-label={`Przypis ${p.n}`} className="px-0.5 font-medium text-accent">
              {p.n}
            </a>
          </sup>
        );
      }
      if (p.t === "file") {
        const hit = byNumber.get(p.n);
        return hit ? (
          // Odnośnik, nie przycisk — długi podpis łamie się razem z tekstem.
          <a
            key={i}
            href={`/galeria?plik=${hit.f.media.id}`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              setOpen(hit.i);
            }}
            className="text-accent underline underline-offset-2"
          >
            {short(caption(hit.f))}
          </a>
        ) : (
          <span key={i}>dokument {p.n}</span>
        );
      }
      return <Fragment key={i}>{linked(p.text)}</Fragment>;
    });

  return (
    <>
      <div className={large ? "space-y-4 text-[17px] leading-[1.75]" : "space-y-3 leading-relaxed"} data-testid="tekst-opowiesci">
        {text.blocks.map((b, i) => {
          if (b.t === "h") {
            return (
              <h3 key={i} id={`czesc-${story.number}-${i}`} className={`scroll-mt-28 font-semibold tracking-tight ${large ? "pt-3 text-xl" : "pt-1 text-base"}`}>
                {b.text}
              </h3>
            );
          }
          if (b.t === "p") {
            return (
              <p key={i} className="whitespace-pre-line">
                {line(b.content)}
              </p>
            );
          }
          const hit = byNumber.get(b.n);
          if (!hit) return null; // plik usunięty na stronie
          const again = firstUse.has(b.n);
          firstUse.add(b.n);
          return <Figure key={i} file={hit.f} large={large && !again} onOpen={() => setOpen(hit.i)} />;
        })}
      </div>
      {rest.length ? (
        <div className="mt-4">
          <h3 className="text-[13px] font-semibold text-muted">{text.files.size ? "Pozostałe dokumenty" : "Dokumenty i zdjęcia"}</h3>
          <ThumbRow files={rest.map((f) => ({ id: f.media.id, caption: f.media.caption, hasThumb: f.media.hasThumb, pdf: isPdfItem(f.media) }))} onOpen={(i) => setOpen(story.files.indexOf(rest[i]!))} testId="pliki-opowiesci" />
        </div>
      ) : null}
      {story.persons.length ? (
        <p className="mt-4 flex flex-wrap items-center gap-1.5" data-testid="osoby-opowiesci">
          <span className="mr-1 text-[13px] text-muted">Osoby:</span>
          {story.persons.map((p) => (
            <Link key={p.id} href={`/drzewo?osoba=${p.id}`} className="inline-flex min-h-8 items-center rounded-full border border-border px-3 text-[13px] font-medium hover:bg-bg pointer-coarse:min-h-10">
              {p.name}
            </Link>
          ))}
        </p>
      ) : null}
      {text.notes.length ? (
        <section aria-label="Przypisy" className="mt-5 border-t border-border pt-3 text-[13px] leading-relaxed text-muted" data-testid="przypisy">
          <h3 className="font-semibold">Przypisy</h3>
          <ol className="mt-1 space-y-1">
            {text.notes.map((n, i) => (
              <li key={i} id={anchor("przypis", i + 1)} className="flex scroll-mt-28 gap-2 rounded target:bg-accent-soft target:text-fg">
                <a href={`#${anchor("odsylacz", i + 1)}`} aria-label={`Wróć do miejsca przypisu ${i + 1}`} className="min-w-6 shrink-0 text-right font-medium text-accent tabular-nums">
                  {i + 1}.
                </a>
                <span className="min-w-0 break-words whitespace-pre-line">{line(n)}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {story.source ? <p className="mt-3 text-[13px] break-words text-muted">Źródło: {linked(story.source)}</p> : null}
      {open !== null ? (
        <Viewer slides={story.files.map((f) => mediaSlide(f.media))} start={open} label={story.title} onClose={() => setOpen(null)} onSelectPerson={(id) => router.push(`/drzewo?osoba=${id}`)} />
      ) : null}
    </>
  );
}

/** Skan w tekście. Miniatura pod spodem widać od razu, pełny plik wczytuje się dopiero przy przewinięciu. */
function Figure({ file, large, onOpen }: { file: StoryFile; large: boolean; onOpen: () => void }) {
  const m = file.media;
  const pdf = isPdfItem(m);
  const ratio = !pdf && m.width && m.height ? m.width / m.height : null;
  // Pionowy skan nie może zająć kilku ekranów: szerokość wynika z największej wysokości.
  const maxHeight = large ? 560 : 340;
  const width = ratio ? Math.round(Math.min(maxHeight * ratio, 720)) : undefined;
  return (
    <figure className="py-1">
      <button type="button" onClick={onOpen} aria-label={`Otwórz: ${caption(file)}`} className="mx-auto block max-w-full overflow-hidden rounded-[12px] border border-border bg-bg" style={{ width }}>
        {pdf ? (
          <span className="flex items-center gap-3 p-3 text-left text-[14px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {m.hasThumb ? <img src={thumbUrl(m.id)} alt="" loading="lazy" className="h-28 rounded border border-border bg-white" /> : null}
            <span className="font-medium">Dokument PDF{m.pageCount ? ` (stron: ${m.pageCount})` : ""}</span>
          </span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={fileUrl(m.id)}
            alt={caption(file)}
            loading="lazy"
            decoding="async"
            width={m.width ?? undefined}
            height={m.height ?? undefined}
            className={ratio ? "h-auto w-full" : "mx-auto max-h-[560px] max-w-full"}
            style={m.hasThumb ? { background: `center / cover no-repeat url("${thumbUrl(m.id)}")` } : undefined}
          />
        )}
      </button>
      <figcaption className="mx-auto mt-1.5 max-w-xl text-center text-[13px] leading-snug text-muted">
        {[m.caption, formatPl(m.date), m.place].filter(Boolean).join(" · ")}
      </figcaption>
    </figure>
  );
}
