"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { elevateToEditorAction, setEditorNameAction, type ActionResult } from "@/app/(app)/edit-actions";
import { ErrorMessage, inputClass, primaryButtonClass } from "@/components/ui/form";
import { useEdit } from "./edit-context";
import { Modal } from "./modal";

/** Wyjątek akcji serwera (sieć, błąd bazy) nie może wywrócić całej strony — pokazujemy komunikat w oknie. */
async function safe(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    return { ok: false, error: "Nie udało się połączyć z serwerem. Spróbuj ponownie za chwilę." };
  }
}

/**
 * Przełącznik „Edytuj” w górnym pasku.
 * - Podgląd → jedno okno: hasło edycji + imię edytującego (podpis w historii zmian).
 * - Edycja / administrator z zapamiętanym imieniem (sesja albo ciasteczko z poprzedniej wizyty) → od razu tryb edycji,
 *   bez żadnego pytania. Okno z imieniem tylko przy pierwszym wejściu na tym urządzeniu.
 */
export function EditToggle({ nameHint, contactEmail = null }: { nameHint: string | null; contactEmail?: string | null }) {
  const edit = useEdit();
  const router = useRouter();
  const [dialog, setDialog] = useState<"password" | "name" | null>(null);
  const [entering, start] = useTransition();

  if (edit.readOnly && edit.role !== "admin") return null;

  const enter = () => {
    if (edit.role === "viewer") setDialog("password");
    else if (edit.editorName) edit.setEditing(true);
    else if (nameHint) {
      // Imię z poprzedniej wizyty — zapisujemy je w nowej sesji bez pytania.
      start(async () => {
        const res = await safe(() => setEditorNameAction(nameHint));
        if (res.ok) {
          edit.setEditing(true);
          router.refresh();
        } else setDialog("name");
      });
    } else setDialog("name");
  };
  const done = () => {
    setDialog(null);
    edit.setEditing(true);
    router.refresh();
  };

  return (
    <>
      <button
        type="button"
        aria-pressed={edit.editing}
        aria-label={edit.editing ? "Zakończ edycję" : "Edytuj"}
        title={edit.editing ? "Zakończ edycję" : "Edytuj"}
        disabled={entering}
        onClick={() => (edit.editing ? edit.setEditing(false) : enter())}
        // Telefon: przycisk podpisany (sama ikona ołówka nie była zrozumiała); w trybie edycji krótkie „Zakończ”
        // (pełna nazwa w aria-label), żeby pasek górny mieścił się w jednym wierszu.
        className={`inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors max-[440px]:px-3 ${
          edit.editing ? "bg-accent text-on-accent" : "border border-border hover:bg-bg"
        }`}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" strokeLinejoin="round" />
        </svg>
        <span>
          {edit.editing ? (
            <>
              Zakończ<span className="max-[440px]:hidden xl:max-[1400px]:hidden"> edycję</span>
            </>
          ) : (
            "Edytuj"
          )}
        </span>
      </button>
      {dialog === "password" ? <PasswordDialog initialName={nameHint ?? ""} contactEmail={contactEmail} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog === "name" ? <NameDialog initial={edit.editorName ?? nameHint ?? ""} onClose={() => setDialog(null)} onDone={done} /> : null}
    </>
  );
}

function PasswordDialog({
  initialName,
  contactEmail,
  onClose,
  onDone,
}: {
  initialName: string;
  contactEmail: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal title="Wejście w edycję" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await safe(() => elevateToEditorAction(password, name));
            if (res.ok) onDone();
            else setError(res.error);
          });
        }}
      >
        <p className="text-sm text-muted">
          Jesteś zalogowany(-a) hasłem <strong className="font-medium text-fg">podglądu</strong>. Żeby zmieniać drzewo, wpisz hasło edycji —
          wystarczy raz, potem ta przeglądarka pamięta dostęp do edycji.
        </p>
        <label htmlFor="haslo-edycji" className="text-sm font-medium">
          Hasło edycji
        </label>
        <input id="haslo-edycji" type="password" autoComplete="current-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <label htmlFor="imie-edytujacego" className="text-sm font-medium">
          Twoje imię <span className="font-normal text-muted">(podpis w historii zmian)</span>
        </label>
        <input id="imie-edytujacego" autoComplete="given-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <button type="submit" className={primaryButtonClass} disabled={pending || !password || name.trim().length < 2}>
          {pending ? "Sprawdzanie…" : "Zaczynam edycję"}
        </button>
      </form>
      {/* Kontakt z prowadzącym drzewo (adres z env ADMIN_EMAIL — nie w repo, widoczny tylko po zalogowaniu). */}
      <div className="mt-4 border-t border-border pt-3 text-sm" data-testid="kontakt-edycja">
        <p className="font-medium">Nie masz hasła edycji, a chcesz coś zmienić?</p>
        {contactEmail ? (
          <>
            <p className="mt-1 text-muted">Napisz do osoby, która prowadzi drzewo — opisz, co i u kogo zmienić, albo poproś o hasło edycji:</p>
            <a
              href={`mailto:${contactEmail}?subject=${encodeURIComponent("Drzewo genealogiczne — prośba o zmianę")}`}
              className="mt-1 inline-block font-medium [overflow-wrap:anywhere] text-accent underline underline-offset-2"
            >
              {contactEmail}
            </a>
          </>
        ) : (
          <p className="mt-1 text-muted">Skontaktuj się z osobą, która prowadzi drzewo — poda hasło albo sama wprowadzi zmianę.</p>
        )}
      </div>
    </Modal>
  );
}

function NameDialog({ initial, onClose, onDone }: { initial: string; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal title="Jak podpisać Twoje zmiany?" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await safe(() => setEditorNameAction(name));
            if (res.ok) onDone();
            else setError(res.error);
          });
        }}
      >
        <p className="text-sm text-muted">Imię pojawi się w historii zmian, np. „Anna dodała datę chrztu”.</p>
        <label htmlFor="imie-edytujacego" className="text-sm font-medium">
          Twoje imię
        </label>
        <input id="imie-edytujacego" autoComplete="given-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} />
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <button type="submit" className={primaryButtonClass} disabled={pending || name.trim().length < 2}>
          {pending ? "Zapisywanie…" : "Zaczynam edycję"}
        </button>
      </form>
    </Modal>
  );
}
