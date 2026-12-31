import { formatPl } from "@/lib/dates";
import { isPdfItem, type MediaItem, type MediaRegion, type MediaTag } from "@/lib/media/model";
import type { DetailSource } from "@/lib/persons/details";

/** Co pokazuje nakładka `Viewer` — te same „slajdy” dla galerii, dowodów i kroniki. */
export type Slide =
  | {
      kind: "image";
      key: string;
      mediaId: string;
      width: number | null;
      height: number | null;
      hasThumb: boolean;
      hasText?: boolean;
      title: string | null;
      lines: string[];
      source?: string | null;
      sourceUrl?: string | null;
      tags: MediaTag[];
      regions: MediaRegion[];
    }
  | { kind: "pdf"; key: string; mediaId: string; page: number | null; pageCount: number | null; hasThumb: boolean; hasText?: boolean; title: string | null; lines: string[]; source?: string | null; sourceUrl?: string | null; tags: MediaTag[] }
  | { kind: "link"; key: string; url: string; title: string | null; lines: string[] };

export function mediaSlide(m: MediaItem): Slide {
  const lines = [[formatPl(m.date), m.place].filter(Boolean).join(", ")].filter(Boolean);
  return isPdfItem(m)
    ? { kind: "pdf", key: m.id, mediaId: m.id, page: null, pageCount: m.pageCount, hasThumb: m.hasThumb, hasText: m.hasText, title: m.caption, lines, source: m.source, sourceUrl: m.sourceUrl, tags: m.tags }
    : { kind: "image", key: m.id, mediaId: m.id, width: m.width, height: m.height, hasThumb: m.hasThumb, hasText: m.hasText, title: m.caption, lines, source: m.source, sourceUrl: m.sourceUrl, tags: m.tags, regions: m.regions };
}

/** Dowód → slajd. `subject` = czego dotyczy („Chrzest”), sygnatura i notatka pod spodem. */
export function sourceSlide(s: DetailSource, subject: string, media?: MediaItem): Slide {
  const lines = [subject ? `Dowód: ${subject}` : null, s.note].filter((x): x is string => !!x);
  if (s.media) {
    const m = s.media;
    if (m.mimeType === "application/pdf") {
      return { kind: "pdf", key: s.id, mediaId: m.id, page: s.page, pageCount: m.pageCount, hasThumb: m.hasThumb, hasText: m.hasText, title: s.reference ?? m.caption, lines, source: media?.source, sourceUrl: media?.sourceUrl, tags: [] };
    }
    return {
      kind: "image",
      key: s.id,
      mediaId: m.id,
      width: media?.width ?? null,
      height: media?.height ?? null,
      hasThumb: m.hasThumb,
      hasText: m.hasText,
      title: s.reference ?? m.caption,
      lines: [...(s.reference && m.caption ? [m.caption] : []), ...lines],
      source: media?.source,
      sourceUrl: media?.sourceUrl,
      tags: [],
      regions: media?.regions ?? [],
    };
  }
  return {
    kind: "link",
    key: s.id,
    url: s.link?.url ?? "",
    title: s.reference ?? s.link?.title ?? s.link?.url ?? "link",
    lines: [...(s.reference && s.link?.title ? [s.link.title] : []), ...(s.page ? [`strona ${s.page}`] : []), ...lines],
  };
}

export type ImageSlide = Extract<Slide, { kind: "image" }>;
