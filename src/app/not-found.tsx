import Link from "next/link";

export const metadata = { title: "Nie ma takiej strony" };

/** Polska strona 404 (zamiast domyślnej angielskiej „This page could not be found”). */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">Nie ma takiej strony</h1>
      <p className="text-muted">Adres jest błędny albo strona została przeniesiona. Wróć do drzewa i poszukaj stamtąd.</p>
      <div>
        <Link href="/drzewo" className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent">
          Wróć do drzewa
        </Link>
      </div>
    </main>
  );
}
