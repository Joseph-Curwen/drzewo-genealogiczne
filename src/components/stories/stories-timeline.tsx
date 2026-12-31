"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { CertaintyBadge } from "@/components/curiosities/curiosity";
import { formatPl } from "@/lib/dates";
import type { Links } from "@/lib/links/links";
import { thumbUrl } from "@/lib/media/model";
import { byDecade, filterStories, type Story } from "@/lib/stories/model";
import { excerpt, plainText } from "@/lib/stories/text";
import { StoryText } from "./story-text";

const EXCERPT = 220;
const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
};

/** Opowieści rodziny ułożone na osi czasu: rok, obraz, tytuł, początek tekstu; całość po rozwinięciu. */
export function StoriesTimeline({ items, links, tabs }: { items: Story[]; links: Links; tabs?: ReactNode }) {
  const [query, setQuery] = useState("");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Link do opowieści (#O05) i do jej przypisu (#przypis-O05-1) od razu ją rozwija.
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const linked = (s: Story) => hash === s.number || hash.startsWith(`przypis-${s.number}-`) || hash.startsWith(`odsylacz-${s.number}-`);
  const shown = useMemo(() => filterStories(items, query), [items, query]);
  const groups = useMemo(() => byDecade(shown), [shown]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Oś czasu rodziny</h1>
        {tabs}
      </div>
      {items.length > 5 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="search"
            aria-label="Szukaj w opowieściach"
            placeholder="Słowo, osoba, rok…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-base sm:w-80"
          />
          <p className="text-sm text-muted" role="status">
            {shown.length === items.length ? `Razem: ${items.length}` : `Pokazano ${shown.length} z ${items.length}`}
          </p>
        </div>
      ) : null}
      <div className="mt-2" data-testid="opowiesci">
        {groups.map((g) => (
          <section key={g.decade ?? "bez"} aria-label={g.decade ? `Lata ${g.decade}–${g.decade + 9}` : "Bez daty"}>
            <h2 className="pt-5 pb-2 text-[13px] font-semibold tracking-wide text-muted tabular-nums">{g.decade ? `${g.decade}–${g.decade + 9}` : "Bez daty"}</h2>
            <ol className="relative ml-1.5 space-y-4 border-l-2 border-border pb-1 pl-5 sm:pl-7">
              {g.items.map((s) => (
                <StoryCard key={s.id} story={s} links={links} open={toggled[s.id] ?? linked(s)} marked={linked(s)} onToggle={(v) => setToggled({ ...toggled, [s.id]: v })} />
              ))}
            </ol>
          </section>
        ))}
        {!shown.length ? <p className="mt-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-10 text-center text-muted">Żadna opowieść nie pasuje do szukanych słów.</p> : null}
      </div>
    </>
  );
}

function StoryCard({ story: s, links, open, marked, onToggle }: { story: Story; links: Links; open: boolean; marked: boolean; onToggle: (open: boolean) => void }) {
  const cover = s.files.find((f) => f.media.hasThumb)?.media ?? null;
  const intro = excerpt(s.body, EXCERPT);
  const more = s.files.length > 0 || s.persons.length > 0 || !!s.source || intro !== plainText(s.body) || s.body.includes("[[");
  return (
    <li id={s.number} className="relative scroll-mt-24" data-testid="opowiesc">
      <span aria-hidden="true" className="absolute top-5 -left-[27px] h-3 w-3 rounded-full border-2 border-bg bg-accent sm:-left-[35px]" />
      <article className={`flow-root rounded-[var(--radius-card)] border bg-surface p-4 shadow-[var(--shadow-soft)] ${marked ? "border-accent" : "border-border"}`}>
        {cover && !open ? (
          <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onToggle(true)} className="float-right mb-1 ml-4 h-24 w-20 overflow-hidden rounded-[10px] border border-border bg-bg sm:h-32 sm:w-28">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumbUrl(cover.id)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          </button>
        ) : null}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          {s.date ? <span className="font-semibold text-accent tabular-nums">{formatPl(s.date)}</span> : null}
          <CertaintyBadge certainty={s.certainty} />
        </p>
        <h3 className="mt-1 text-lg leading-snug font-semibold">{s.title}</h3>
        {!open ? <p className="mt-1.5 leading-relaxed">{intro}</p> : null}
        {open ? (
          <div className="mt-2">
            <StoryText story={s} links={links} />
          </div>
        ) : null}
        {more ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? `Zwiń: ${s.title}` : `Czytaj całość: ${s.title}`}
            onClick={() => onToggle(!open)}
            className="mt-1 flex min-h-10 items-center text-[14px] font-medium text-accent underline underline-offset-2"
          >
            {open ? "Zwiń" : "Czytaj całość"}
          </button>
        ) : null}
      </article>
    </li>
  );
}
