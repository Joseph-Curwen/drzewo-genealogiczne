"use client";

import { useEffect } from "react";

/**
 * Ekran błędu po polsku (zamiast domyślnego angielskiego „This page couldn't load”).
 * Pokazuje kod błędu (`digest`) — ten sam kod jest w logach Vercel, więc łatwo znaleźć przyczynę.
 */
export function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">Coś poszło nie tak</h1>
      <p className="text-muted">
        Strona nie wczytała się poprawnie. Twoje zapisane zmiany są bezpieczne. Spróbuj ponownie — a jeśli błąd wraca, prześlij
        administratorowi kod poniżej.
      </p>
      {error.digest ? (
        <p className="text-sm text-muted">
          Kod błędu: <code className="rounded bg-accent-soft px-1.5 py-0.5 text-fg">{error.digest}</code>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="h-11 rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
        >
          Spróbuj ponownie
        </button>
        <a href="/drzewo" className="inline-flex h-11 items-center rounded-full border border-border px-5 text-sm font-medium">
          Wróć do drzewa
        </a>
      </div>
    </main>
  );
}
