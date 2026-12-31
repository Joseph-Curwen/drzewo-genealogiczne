import type { Metadata } from "next";
import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { formatPl } from "@/lib/dates";
import { db } from "@/lib/db";
import { thumbUrl } from "@/lib/media/model";
import { storyUrl } from "@/lib/stories/model";
import { loadChapters } from "@/lib/stories/queries";
import { excerpt } from "@/lib/stories/text";

export const metadata: Metadata = { title: "Kronika" };

/** Historia rodziny w rozdziałach — spis treści. */
export default async function ChroniclePage() {
  await requirePage("viewer");
  const chapters = await loadChapters(db());
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Kronika rodziny</h1>
      {chapters.length ? (
        <ol className="mt-4 space-y-3" aria-label="Spis rozdziałów" data-testid="spis-rozdzialow">
          {chapters.map((c) => (
            <li key={c.id}>
              <Link href={storyUrl(c)} className="group flex gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)] hover:border-accent">
                <span className="min-w-0 flex-1">
                  {c.date ? <span className="block text-[13px] font-semibold text-accent tabular-nums">{formatPl(c.date)}</span> : null}
                  <span className="block text-lg leading-snug font-semibold group-hover:underline">{c.title}</span>
                  <span className="mt-1 line-clamp-3 leading-relaxed text-muted">{excerpt(c.body, 240)}</span>
                </span>
                {c.cover ? (
                  <span className="h-28 w-24 shrink-0 overflow-hidden rounded-[10px] border border-border bg-bg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={thumbUrl(c.cover)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-10 text-center text-muted">Nie ma jeszcze żadnych rozdziałów. Pojawią się tu po wysłaniu folderu badań.</p>
      )}
    </main>
  );
}
