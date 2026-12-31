"use client";

import { useActionState } from "react";
import { ErrorMessage, SuccessMessage } from "@/components/ui/form";
import { sendBackupAction, setReadOnlyAction, syncKeyAction, type AdminActionState, type SyncKeyState } from "./actions";

const panel = "flex flex-col items-start gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]";
const primary = "h-11 rounded-[var(--radius-card)] bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-60";
const secondary = "h-11 rounded-[var(--radius-card)] border border-border px-4 text-sm font-medium hover:bg-bg disabled:opacity-60";

/** Przełącznik „tryb tylko do odczytu”. Stan po zapisie odświeża layout (pasek u góry strony). */
export function ReadOnlyForm({ enabled }: { enabled: boolean }) {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(setReadOnlyAction, {});
  return (
    <form action={action} className={panel} data-testid="tryb-odczytu">
      <h3 className="font-medium">Tryb tylko do odczytu</h3>
      <p className="text-sm text-muted">
        Na czas porządków albo gdy coś niepokojącego dzieje się w historii zmian: osoby z hasłem edycji mogą tylko oglądać drzewo (przycisk
        „Edytuj” znika, zapis jest blokowany na serwerze). Ty jako administrator możesz dalej zmieniać i importować dane.
      </p>
      <p className="text-sm">
        Teraz:{" "}
        <strong className="font-semibold" data-testid="tryb-odczytu-stan">
          {enabled ? "włączony — edycja zablokowana" : "wyłączony — edycja działa"}
        </strong>
      </p>
      <input type="hidden" name="wlacz" value={enabled ? "0" : "1"} />
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button type="submit" disabled={pending} className={enabled ? primary : secondary}>
        {pending ? "Zapisuję…" : enabled ? "Wyłącz tryb tylko do odczytu" : "Włącz tryb tylko do odczytu"}
      </button>
    </form>
  );
}

/** „Wyślij kopię na e-mail” — JSON + GEDCOM na adres administratora (Resend). */
export function BackupForm({ to, missing }: { to: string | null; missing: string[] }) {
  const [state, action, pending] = useActionState<AdminActionState>(sendBackupAction, {});
  return (
    <form action={action} className={panel} data-testid="kopia-email">
      <h3 className="font-medium">Kopia zapasowa na e-mail</h3>
      <p className="text-sm text-muted">
        Wysyła na Twój adres dwa pliki: kopię JSON (do przywrócenia drzewa przez „Importuj plik…”) i GEDCOM (dla innych programów). Zdjęć i
        skanów nie ma w kopii. Dobrze zrobić ją przed większym importem albo raz na jakiś czas.
      </p>
      {to ? (
        <p className="text-sm">
          Adres: <strong className="font-semibold break-all">{to}</strong>
        </p>
      ) : null}
      {missing.length ? (
        <ErrorMessage>
          Wysyłka nie jest jeszcze skonfigurowana — brakuje w Vercel: {missing.join(", ")} (opis w README.md). Do tego czasu
          możesz pobrać pliki przyciskami powyżej.
        </ErrorMessage>
      ) : null}
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button type="submit" disabled={pending || missing.length > 0} className={primary}>
        {pending ? "Wysyłanie…" : "Wyślij kopię na e-mail"}
      </button>
    </form>
  );
}

/** Klucz i program do wysyłania folderu badań z komputera (drugi czat Claude Code). */
export function SyncKeyForm({ createdAt, lastRun }: { createdAt: string | null; lastRun: string | null }) {
  const [state, action, pending] = useActionState<SyncKeyState, FormData>(syncKeyAction, {});
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${state.key}\n`], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "drzewo-klucz.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <form action={action} className={panel} data-testid="wysylanie">
      <h3 className="font-medium">Wysyłanie z folderu badań</h3>
      <p className="text-sm text-muted">
        Program na Twoim komputerze porównuje folder badań ze stroną, a po Twojej zgodzie wysyła zmiany. Potrzebuje klucza. Klucz pozwala
        wysyłać dane do drzewa i odczytać jego zawartość ze zdjęciami — bez dostępu do haseł, ustawień i bazy. Nie wklejaj go do czatu i nie
        trzymaj w folderze badań.
      </p>
      <p className="text-sm">
        Klucz: <strong className="font-semibold" data-testid="wysylanie-stan">{createdAt ? `działa od ${createdAt}` : "brak — wysyłanie wyłączone"}</strong>
        {lastRun ? (
          <>
            <br />
            Ostatnie wysłanie: <strong className="font-semibold">{lastRun}</strong>
          </>
        ) : null}
      </p>
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      {state.key ? (
        <button type="button" onClick={download} className={primary}>
          Pobierz drzewo-klucz.txt
        </button>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="akcja" value="utworz" disabled={pending} className={createdAt || state.key ? secondary : primary}>
          {createdAt ? "Utwórz nowy klucz (stary przestanie działać)" : "Utwórz klucz"}
        </button>
        {createdAt ? (
          <button type="submit" name="akcja" value="wylacz" disabled={pending} className={secondary}>
            Wyłącz klucz
          </button>
        ) : null}
        <a href="/drzewo-wyslij.py" download className={`${secondary} inline-flex items-center`}>
          Pobierz program
        </a>
      </div>
    </form>
  );
}
