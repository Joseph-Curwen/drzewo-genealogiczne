import type { Metadata } from "next";
import Link from "next/link";
import { secondaryButtonClass, SuccessMessage } from "@/components/ui/form";
import { db } from "@/lib/db";
import { backupConfig } from "@/lib/backup";
import { adminEmail } from "@/lib/env";
import { loginSummary } from "@/lib/security/journal-queries";
import { journalTime } from "@/lib/security/journal";
import { getSettings } from "@/lib/settings";
import { lastSync } from "@/lib/sync/key";
import { BackupForm, ReadOnlyForm, SyncKeyForm } from "./admin-tools";
import { PasswordForm } from "./password-form";
import { SampleMedia } from "./sample-media";
import { loadTree } from "@/lib/tree/queries";
import { surnameOptions } from "@/lib/tree/view";
import { StartPersonForm } from "./start-person";
import { TourSurnameForm } from "./tour-surname";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Administracja" };
// Akcja „Wczytaj przykładowe zdjęcia i dokumenty” — najwyżej minuta, potem komunikat zamiast wiecznego „Wczytywanie…”.
export const maxDuration = 60;

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  await requirePage("admin");
  const params = await searchParams;
  const database = db();
  const [{ sample_data, read_only_mode, sync_key, tour_surname }, summary, sent, tree] = await Promise.all([
    getSettings(database, ["sample_data", "read_only_mode", "sync_key", "tour_surname"]),
    loginSummary(database),
    lastSync(database),
    loadTree(database),
  ]);
  const backup = backupConfig();
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Administracja</h1>
      <p className="mb-6 text-muted">Hasła, logowania, tryb tylko do odczytu, kopie zapasowe oraz import i eksport danych.</p>
      {params.skonfigurowano ? (
        <div className="mb-6">
          <SuccessMessage>Weryfikacja dwuetapowa włączona. Od teraz logujesz się hasłem i kodem z aplikacji.</SuccessMessage>
        </div>
      ) : null}
      <section aria-labelledby="hasla">
        <h2 id="hasla" className="mb-1 text-lg font-semibold">
          Hasła
        </h2>
        <p className="mb-4 text-sm text-muted">
          Podgląd i administrator: min. 8 znaków. Edycja: bez wymagań. Każda rola musi mieć inne hasło. Po zmianie wszystkie urządzenia
          zalogowane starym hasłem zostaną wylogowane.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <PasswordForm role="viewer" title="Podgląd" description="Dla rodziny — tylko oglądanie." />
          <PasswordForm role="editor" title="Edycja" description="Dla osób, które uzupełniają drzewo." />
          <PasswordForm role="admin" title="Administrator" description="Twoje hasło (kod z aplikacji się nie zmienia)." />
        </div>
      </section>
      <section aria-labelledby="bezpieczenstwo" className="mt-8">
        <h2 id="bezpieczenstwo" className="mb-1 text-lg font-semibold">
          Logowania i bezpieczeństwo
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col items-start gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
            <h3 className="font-medium">Dziennik logowań</h3>
            <p className="text-sm text-muted">
              Kto i kiedy wchodził na stronę (rola, urządzenie, kraj, adres IP), nieudane próby oraz zmiany haseł, pobrania i wysłane kopie.
            </p>
            <ul className="text-sm" data-testid="podsumowanie-logowan">
              <li>
                Nieudane próby w ostatnich 24 h: <strong className="font-semibold">{summary.failed24h}</strong>
              </li>
              <li>
                Poprzednie logowanie administratora:{" "}
                <strong className="font-semibold">{summary.previousAdmin ? journalTime(summary.previousAdmin) : "brak"}</strong>
              </li>
            </ul>
            <Link href="/admin/dziennik" className={secondaryButtonClass}>
              Otwórz dziennik logowań
            </Link>
          </div>
          <ReadOnlyForm enabled={read_only_mode === true} />
        </div>
      </section>
      <section aria-labelledby="srodek" className="mt-8">
        <h2 id="srodek" className="mb-3 text-lg font-semibold">
          Kto jest na środku drzewa
        </h2>
        <StartPersonForm tree={tree} />
      </section>
      <section aria-labelledby="samouczek" className="mt-8">
        <h2 id="samouczek" className="mb-3 text-lg font-semibold">
          Rodzina w samouczku
        </h2>
        <TourSurnameForm options={surnameOptions(tree)} saved={tour_surname ?? ""} />
      </section>
      <section aria-labelledby="dane" className="mt-8">
        <h2 id="dane" className="mb-1 text-lg font-semibold">
          Import i eksport danych
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col items-start gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
            <h3 className="font-medium">Kopia danych (eksport)</h3>
            <p className="text-sm text-muted">
              Całe drzewo do pobrania: GEDCOM — dla innych programów (MyHeritage, Ancestry, Gramps), JSON — pełna kopia do ponownego
              wczytania tutaj. Zdjęć i skanów nie ma w plikach (zostają w drzewie). Każde pobranie trafia do dziennika bezpieczeństwa.
            </p>
            <div className="flex flex-wrap gap-2">
              <a href="/api/eksport/gedcom" download className={secondaryButtonClass} data-testid="eksport-gedcom">
                Pobierz GEDCOM (.ged)
              </a>
              <a href="/api/eksport/json" download className={secondaryButtonClass} data-testid="eksport-json">
                Pobierz kopię JSON
              </a>
            </div>
          </div>
          <BackupForm to={"config" in backup ? backup.config.to : adminEmail()} missing={"missing" in backup ? backup.missing : []} />
          <div className="flex flex-col items-start gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
            <h3 className="font-medium">Import z pliku</h3>
            <p className="text-sm text-muted">
              GEDCOM (np. z MyHeritage) albo JSON (np. notatki przepisane do formatu importu). Przed zapisem zobaczysz podgląd: ile osób,
              które już są w drzewie, co trzeba sprawdzić. Import można cofnąć jednym kliknięciem.
            </p>
            <Link href="/admin/import" className={secondaryButtonClass}>
              Importuj plik…
            </Link>
          </div>
          <SyncKeyForm createdAt={sync_key ? journalTime(new Date(sync_key.createdAt)) : null} lastRun={sent ? journalTime(sent) : null} />
        </div>
      </section>
      {sample_data === true ? (
        <section aria-labelledby="przyklady" className="mt-8 max-w-xl">
          <h2 id="przyklady" className="mb-3 text-lg font-semibold">
            Przykładowe zdjęcia i dokumenty
          </h2>
          <SampleMedia />
        </section>
      ) : null}
    </main>
  );
}
