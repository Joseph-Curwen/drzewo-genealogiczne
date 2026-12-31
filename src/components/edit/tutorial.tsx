"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "./modal";

/*
  Samouczek trybu edycji (prośba właściciela 8.11.2026: „nie chcę każdemu tłumaczyć, jak edytować drzewo”).
  Otwiera się sam przy pierwszym wejściu w edycję na danym urządzeniu (localStorage), potem z przycisku „?” obok Cofnij/Ponów.
*/

const KEY = "drzewo:samouczek-edycji";

export function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true; // tryb prywatny / zablokowane dane — nie narzucamy okna przy każdym wejściu
  }
}

function markSeen() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* bez pamięci — trudno */
  }
}

/** Mała karta z czterema plusami i uchwytem łączenia — ten sam układ co na płótnie (karta 150×52 na środku pola 340×180). */
function HandlesPicture() {
  const plus = "absolute grid h-7 w-7 place-items-center rounded-full border-2 border-surface bg-accent text-[15px] leading-none font-semibold text-on-accent";
  const tag = "absolute text-[12px] leading-none font-medium whitespace-nowrap";
  return (
    <div className="relative mx-auto my-3 h-[180px] w-[340px] max-w-full" aria-hidden="true">
      <div className="karta-wybrana absolute top-[64px] left-[95px] flex h-[52px] w-[150px] flex-col justify-center rounded-[var(--radius-card)] border-[1.5px] border-female bg-surface px-2.5">
        <p className="truncate text-[13px] font-semibold">Anna Kowalska</p>
        <p className="truncate text-[11px] text-muted">ur. 1952</p>
      </div>
      <span className={`${plus} top-[46px] left-[156px]`}>+</span>
      <span className={`${tag} top-[24px] left-[170px] -translate-x-1/2`}>rodzic</span>
      <span className={`${plus} top-[106px] left-[156px]`}>+</span>
      <span className={`${tag} top-[146px] left-[170px] -translate-x-1/2`}>dziecko</span>
      <span className={`${plus} top-[76px] left-[73px]`}>+</span>
      <span className={`${tag} top-[84px] right-[272px]`}>rodzeństwo</span>
      <span className={`${plus} top-[76px] left-[239px]`}>+</span>
      <span className={`${tag} top-[84px] left-[272px]`}>partner</span>
      <span className="absolute top-[108px] left-[236px] grid h-6 w-6 place-items-center rounded-full border-2 border-accent bg-surface text-[11px] text-accent">⤳</span>
    </div>
  );
}

type Step = { title: string; body: ReactNode };

const STEPS: Step[] = [
  {
    title: "Jak edytować drzewo",
    body: (
      <>
        <p>Jesteś w trybie edycji. Wszystko robi się bezpośrednio na drzewie — w kilku krokach pokażemy, jak.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Zmiany zapisują się od razu i widzi je cała rodzina.</li>
          <li>Każdą zmianę można cofnąć — nie bój się próbować.</li>
        </ul>
      </>
    ),
  },
  {
    title: "1. Wybierz osobę",
    body: (
      <>
        <p>
          Kliknij (na telefonie: stuknij) kartę osoby. Karta dostanie wyraźną obwódkę, a z boku (na telefonie od dołu) otworzy się jej
          profil na zakładce <strong>Edycja</strong>.
        </p>
        <p className="mt-2">
          Tam zmienisz <strong>dane osobowe</strong>, dodasz <strong>daty</strong> (urodzenie, ślub, śmierć — także niepewne, np. „ok. 1890”),
          <strong> związki</strong>, <strong>zdjęcia</strong>, <strong>dokumenty</strong> i <strong>linki</strong>. Na dole jest „Usuń osobę”.
        </p>
        <p className="mt-2 text-muted">Osobę znajdziesz też wyszukiwarką (Ctrl F) albo na liście w zakładce „Osoby”.</p>
      </>
    ),
  },
  {
    title: "2. Plusy wokół karty",
    body: (
      <>
        <p>Przy wybranej osobie pojawiają się cztery plusy. Każdy dodaje krewnego w tym kierunku, w którym leży na drzewie:</p>
        <HandlesPicture />
        <ul className="space-y-1">
          <li>
            <strong>+ u góry</strong> — rodzic (matka lub ojciec),
          </li>
          <li>
            <strong>+ na dole</strong> — dziecko,
          </li>
          <li>
            <strong>+ z prawej</strong> — partner, mąż lub żona,
          </li>
          <li>
            <strong>+ z lewej</strong> — brat lub siostra.
          </li>
        </ul>
        <p className="mt-2">
          W oknie wybierzesz: <strong>Nowa osoba</strong> (wpisujesz imię i nazwisko) albo <strong>Istniejąca osoba</strong> — gdy ktoś już
          jest w drzewie, wyszukujesz go i tylko łączymy, bez tworzenia kopii.
        </p>
      </>
    ),
  },
  {
    title: "3. Łączenie dwóch osób",
    body: (
      <>
        <p>
          Mały okrągły przycisk <strong>⤳</strong> w prawym dolnym rogu wybranej karty służy do łączenia osób, które już są na drzewie.
        </p>
        <p className="mt-2">
          Przytrzymaj go i <strong>przeciągnij na kartę innej osoby</strong>, potem puść. Zapytamy, jak je połączyć: jako parę (związek) albo
          jako rodzica i dziecko.
        </p>
      </>
    ),
  },
  {
    title: "4. Pomyłka? Cofnij",
    body: (
      <>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Przyciski <strong>↶ Cofnij</strong> i <strong>↷ Ponów</strong> są u góry drzewa (na komputerze także Ctrl+Z i Ctrl+Shift+Z).
          </li>
          <li>
            Zakładka <strong>Historia</strong> pokazuje wszystkie zmiany: kto, kiedy i co zmienił. Można tam cofnąć dowolną zmianę albo
            przywrócić stan drzewa z wybranego dnia.
          </li>
          <li>
            Po zapisie może pojawić się dymek <strong>„Do sprawdzenia”</strong> (np. dziecko urodzone przed rodzicem). To tylko podpowiedź —
            zmiana i tak jest zapisana.
          </li>
          <li>
            Gdy skończysz, kliknij <strong>„Zakończ edycję”</strong> u góry strony.
          </li>
        </ul>
        <p className="mt-3 text-muted">Ten samouczek otworzysz ponownie przyciskiem „?” obok Cofnij / Ponów.</p>
      </>
    ),
  },
];

export function EditTutorial({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const last = i === STEPS.length - 1;
  const close = () => {
    markSeen();
    onClose();
  };
  useEffect(() => {
    // Zamknięcie w dowolny sposób (Esc, tło, ×) też liczy się jako „widziane”.
    return markSeen;
  }, []);
  return (
    <Modal title={step.title} onClose={close} wide>
      <div className="text-[15px] leading-relaxed" data-testid="samouczek">
        {step.body}
      </div>
      <div className="mt-5 flex items-center gap-2">
        <span className="flex gap-1.5" aria-label={`Krok ${i + 1} z ${STEPS.length}`}>
          {STEPS.map((s, k) => (
            <span key={s.title} aria-hidden="true" className={`h-2 w-2 rounded-full ${k === i ? "bg-accent" : "bg-border"}`} />
          ))}
        </span>
        <span className="ml-auto" />
        {i > 0 ? (
          <button type="button" onClick={() => setI(i - 1)} className="h-11 rounded-full border border-border px-4 text-sm font-medium hover:bg-bg">
            Wstecz
          </button>
        ) : (
          <button type="button" onClick={close} className="h-11 rounded-full px-4 text-sm font-medium text-muted hover:bg-bg">
            Pomiń
          </button>
        )}
        <button
          type="button"
          onClick={() => (last ? close() : setI(i + 1))}
          className="h-11 rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
        >
          {last ? "Zaczynamy" : "Dalej"}
        </button>
      </div>
    </Modal>
  );
}
