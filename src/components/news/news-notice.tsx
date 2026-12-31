"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/components/edit/api";
import { newsSince, newsSummary, newsTotal, nextVisits, parseVisits, type NewsCounts } from "@/lib/news";

const KEY = "drzewo:wizyty";

/**
 * „Od Twojej ostatniej wizyty przybyło…” — pasek na drzewie. Wizyty liczy to urządzenie (localStorage): po kilku godzinach
 * przerwy poprzednie wejście staje się „poprzednią wizytą”. Pierwsze wejście niczego nie pokazuje. Zamknięcie albo
 * „Zobacz” chowa pasek do następnej wizyty.
 */
export function NewsNotice({ className = "" }: { className?: string }) {
  const [news, setNews] = useState<{ since: string; counts: NewsCounts } | null>(null);
  useEffect(() => {
    const now = new Date();
    let since: string | null = null;
    try {
      const visits = nextVisits(parseVisits(window.localStorage.getItem(KEY)), now);
      window.localStorage.setItem(KEY, JSON.stringify(visits));
      since = newsSince(visits, now);
    } catch {
      return; // tryb prywatny — bez pamięci wizyt nie ma „od ostatniej wizyty”
    }
    if (!since) return;
    const ctrl = new AbortController();
    apiGet<{ since: string; counts: NewsCounts }>(`/api/nowosci?od=${encodeURIComponent(since)}`, ctrl.signal)
      .then((r) => {
        if (newsTotal(r.counts) > 0) setNews(r);
      })
      .catch(() => {
        /* powiadomienie nie jest konieczne */
      });
    return () => ctrl.abort();
  }, []);
  if (!news) return null;
  const dismiss = () => {
    setNews(null);
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ prev: null, cur: new Date().toISOString() }));
    } catch {
      /* zostaje do zamknięcia strony */
    }
  };
  return (
    <div role="status" data-testid="powiadomienie-nowosci" className={`anim-wejscie flex w-fit max-w-full items-center gap-1 rounded-[var(--radius-card)] border border-border bg-surface py-1 pr-1 pl-3.5 text-[13px] shadow-[var(--shadow-card)] ${className}`}>
      <p className="min-w-0 flex-1 py-1">
        <span className="max-sm:hidden">Od Twojej ostatniej wizyty przybyło: </span>
        <span className="sm:hidden">Nowe: </span>
        <strong className="font-semibold">{newsSummary(news.counts)}</strong>
      </p>
      <Link href={`/ciekawostki/nowosci?od=${encodeURIComponent(news.since)}`} onClick={dismiss} className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-3.5 font-medium text-on-accent">
        Zobacz
      </Link>
      <button type="button" onClick={dismiss} aria-label="Zamknij powiadomienie o nowościach" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg text-muted hover:bg-bg">
        ×
      </button>
    </div>
  );
}
