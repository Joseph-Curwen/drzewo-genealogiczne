"use client";

import { useState } from "react";
import { ApiError, apiPost } from "@/components/edit/api";
import { btn, TextArea, TextField } from "@/components/edit/fields";
import { Modal } from "@/components/edit/modal";
import { REPORT_MAX, REPORT_MIN, REPORT_NAME_MAX } from "@/lib/reports/limits";

const NAME_KEY = "drzewo:imie-zglaszajacego";
function savedName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * „Zgłoś błąd lub uzupełnienie”: wiadomość do osoby prowadzącej drzewo (e-mail, `POST /api/zgloszenia`).
 * Niczego nie zmienia w drzewie. Imię zgłaszającego zostaje na tym urządzeniu, żeby nie wpisywać go drugi raz.
 */
export function ReportDialog({ personId, personName, defaultName, onClose }: { personId: string; personName: string; /** Imię z trybu edycji, jeśli jest. */ defaultName: string | null; onClose: () => void }) {
  const [text, setText] = useState("");
  const [name, setName] = useState(() => savedName() || defaultName || "");
  const [state, setState] = useState<{ sending?: boolean; error?: string; done?: boolean }>({});
  const tooShort = text.trim().length < REPORT_MIN;

  const send = async () => {
    if (tooShort) return setState({ error: "Napisz, co trzeba poprawić albo dopisać." });
    setState({ sending: true });
    try {
      await apiPost("/api/zgloszenia", { personId, text: text.trim().slice(0, REPORT_MAX), name: name.trim().slice(0, REPORT_NAME_MAX) || undefined });
      try {
        if (name.trim()) window.localStorage.setItem(NAME_KEY, name.trim().slice(0, REPORT_NAME_MAX));
      } catch {
        /* tryb prywatny — imię wpisze się następnym razem */
      }
      setState({ done: true });
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.message : "Nie udało się wysłać zgłoszenia. Spróbuj ponownie." });
    }
  };

  return (
    <Modal title={state.done ? "Wysłano" : "Zgłoś błąd lub uzupełnienie"} onClose={onClose} wide>
      {state.done ? (
        <div data-testid="zgloszenie-wyslane">
          <p className="text-sm">
            Dziękujemy! Wiadomość o osobie <strong>{personName}</strong> trafiła do osoby prowadzącej drzewo. Poprawka pojawi się po sprawdzeniu.
          </p>
          <div className="mt-4 flex justify-end">
            <button type="button" className={btn.primary} onClick={onClose}>
              Zamknij
            </button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-3"
          data-testid="zgloszenie"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <p className="text-[13px] text-muted">
            Dotyczy: <strong className="text-fg">{personName}</strong>. Widzisz błąd w dacie, brakuje dziecka, masz zdjęcie albo wspomnienie? Napisz — wiadomość dostanie osoba prowadząca drzewo. Na
            stronie nic się samo nie zmieni.
          </p>
          <TextArea label="Co trzeba poprawić albo dopisać?" value={text} onChange={(v) => setText(v.slice(0, REPORT_MAX))} rows={5} hint={text.length > REPORT_MAX - 200 ? `${text.length} / ${REPORT_MAX} znaków` : undefined} />
          <TextField label="Twoje imię (żeby było wiadomo, kogo dopytać)" value={name} onChange={(v) => setName(v.slice(0, REPORT_NAME_MAX))} autoCapitalize="words" />
          {state.error ? (
            <p role="alert" className="rounded-[10px] bg-danger-soft px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className={btn.secondary} onClick={onClose}>
              Anuluj
            </button>
            <button type="submit" className={btn.primary} disabled={state.sending}>
              {state.sending ? "Wysyłanie…" : "Wyślij"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
