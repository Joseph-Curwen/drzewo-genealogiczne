"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type MouseEvent } from "react";
import { apiGet } from "@/components/edit/api";
import { mediaSlide, type Slide } from "@/components/media/slides";
import { Viewer } from "@/components/media/viewer";
import { splitLinks, type Links } from "@/lib/links/links";
import type { MediaItem } from "@/lib/media/model";

const LINK = "text-accent underline underline-offset-2";

/**
 * Tekst z badań z klikalnymi źródłami: nasz dokument otwiera się w nakładce, numer prowadzi do ciekawostki albo opowieści,
 * adres www do nowej karty. `links` — trafienia znalezione przez serwer (`loadLinks`); bez nich działają same adresy www.
 */
export function LinkedText({ text, links, onPage, className = LINK }: { text: string; links?: Links; /** Odnośnik do strony aplikacji — np. gdy cel jest na tej samej stronie. */ onPage?: (href: string) => void; className?: string }) {
  const parts = useMemo(() => splitLinks(text, links), [text, links]);
  return parts.map((p, i) => {
    const t = p.target;
    if (!t) return p.text;
    if (t.kind === "www") {
      return (
        <a key={i} href={t.url} target="_blank" rel="noopener noreferrer" title={t.url} className={`${className} [overflow-wrap:anywhere]`}>
          {p.text}
          <span aria-hidden="true"> ↗</span>
        </a>
      );
    }
    if (t.kind === "plik") return <FileLink key={i} id={t.id} text={p.text} className={className} />;
    const href = t.kind === "galeria" ? `/galeria?szukaj=${encodeURIComponent(t.query)}` : t.href;
    return (
      <Link key={i} href={href} onClick={onPage ? (e) => !e.metaKey && !e.ctrlKey && !e.shiftKey && onPage(href) : undefined} className={className}>
        {p.text}
      </Link>
    );
  });
}

/** Odnośnik do dokumentu: nakładka na miejscu; w nowej karcie (albo gdy pobranie się nie uda) — galeria z tym plikiem. */
function FileLink({ id, text, className }: { id: string; text: string; className: string }) {
  const router = useRouter();
  const [slide, setSlide] = useState<Slide | null>(null);
  const [busy, setBusy] = useState(false);
  const href = `/galeria?plik=${id}`;
  const open = async (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      setSlide(mediaSlide(await apiGet<MediaItem>(`/api/pliki/${id}`)));
    } catch {
      router.push(href);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <a href={href} onClick={open} aria-busy={busy} className={`${className} ${busy ? "opacity-60" : ""}`}>
        {text}
      </a>
      {slide ? <Viewer slides={[slide]} label="Źródło" onClose={() => setSlide(null)} onSelectPerson={(p) => router.push(`/drzewo?osoba=${p}`)} /> : null}
    </>
  );
}
