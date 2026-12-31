import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CertaintyBadge } from "@/components/curiosities/curiosity";
import { StoryText } from "@/components/stories/story-text";
import { requirePage } from "@/lib/auth/session";
import { formatPl } from "@/lib/dates";
import { db } from "@/lib/db";
import { loadLinks } from "@/lib/links/queries";
import { storyUrl } from "@/lib/stories/model";
import { loadChapters, loadStories } from "@/lib/stories/queries";
import { parseStory } from "@/lib/stories/text";

/** Tytuł karty bez nazwy rozdziału: metadane powstają także bez zalogowania. */
export const metadata: Metadata = { title: "Kronika" };

/** Jeden rozdział kroniki: tekst ze skanami i przypisami, spis śródtytułów, poprzedni i następny. */
export default async function ChapterPage({ params }: { params: Promise<{ numer: string }> }) {
  await requirePage("viewer");
  let number: string;
  try {
    number = decodeURIComponent((await params).numer);
  } catch {
    notFound();
  }
  const [[chapter], all] = await Promise.all([loadStories(db(), "rozdzial", number), loadChapters(db())]);
  if (!chapter) notFound();
  const links = await loadLinks(db(), [chapter.body, chapter.source]);
  const at = all.findIndex((c) => c.number === number);
  const sections = parseStory(chapter.body).blocks.flatMap((b, i) => (b.t === "h" ? [{ i, text: b.text }] : []));
  const neighbour = (c: (typeof all)[number] | undefined, label: string, align: string) =>
    c ? (
      <Link href={storyUrl(c)} className={`min-w-0 flex-1 rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3 hover:border-accent ${align}`}>
        <span className="block text-[12px] text-muted">{label}</span>
        <span className="block font-medium">{c.title}</span>
      </Link>
    ) : (
      <span className="flex-1 max-sm:hidden" />
    );

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6">
      <nav aria-label="Powrót">
        <Link href="/kronika" className="inline-flex min-h-10 items-center text-sm font-medium text-accent underline underline-offset-2">
          ‹ Wszystkie rozdziały
        </Link>
      </nav>
      <article className="mt-1" data-testid="rozdzial">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">{chapter.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          {chapter.date ? <span className="font-semibold text-accent tabular-nums">{formatPl(chapter.date)}</span> : null}
          <CertaintyBadge certainty={chapter.certainty} />
        </p>
        {sections.length > 2 ? (
          <nav aria-label="W tym rozdziale" className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3">
            <p className="text-[13px] font-semibold text-muted">W tym rozdziale</p>
            <ol className="mt-1">
              {sections.map((s) => (
                <li key={s.i}>
                  <a href={`#czesc-${chapter.number}-${s.i}`} className="inline-flex min-h-8 items-center text-accent underline underline-offset-2 pointer-coarse:min-h-10">
                    {s.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="mt-5">
          <StoryText story={chapter} links={links} large />
        </div>
      </article>
      {all.length > 1 ? (
        <nav aria-label="Sąsiednie rozdziały" className="mt-8 flex gap-3 max-sm:flex-col">
          {neighbour(all[at - 1], "Poprzedni rozdział", "")}
          {neighbour(all[at + 1], "Następny rozdział", "sm:text-right")}
        </nav>
      ) : null}
    </main>
  );
}
