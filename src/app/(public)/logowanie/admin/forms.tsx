"use client";

import { useActionState } from "react";
import { ErrorMessage, Field, primaryButtonClass } from "@/components/ui/form";
import { adminLoginAction, adminSetupAction, type AdminLoginState, type AdminSetupState } from "./actions";

const tokenInput = {
  inputMode: "numeric" as const,
  autoComplete: "one-time-code",
  pattern: "[0-9 ]*",
  maxLength: 7,
  placeholder: "123456",
};

export function AdminLoginForm() {
  const [state, action, pending] = useActionState<AdminLoginState, FormData>(adminLoginAction, {});
  const disabled = pending || state.locked;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="password" label="Hasło administratora" type="password" autoComplete="current-password" autoFocus required disabled={disabled} />
      <Field id="token" label="Kod z aplikacji (6 cyfr)" required disabled={disabled} {...tokenInput} />
      {state.error ? <ErrorMessage id="admin-error">{state.error}</ErrorMessage> : null}
      <button type="submit" disabled={disabled} className={primaryButtonClass}>
        {pending ? "Sprawdzam…" : "Zaloguj"}
      </button>
    </form>
  );
}

export function AdminSetupForm() {
  const [state, action, pending] = useActionState<AdminSetupState, FormData>(adminSetupAction, { step: "start" });

  if (state.step === "qr") {
    return (
      <form action={action} className="flex flex-col gap-4" noValidate>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>
            Otwórz na telefonie aplikację <strong>Google Authenticator</strong> (albo Authy, Microsoft Authenticator) i dodaj
            nowe konto skanując kod QR.
          </li>
          <li>Wpisz poniżej 6 cyfr, które pokaże aplikacja.</li>
        </ol>
        {/* eslint-disable-next-line @next/next/no-img-element -- obraz QR jako data: URL generowany na serwerze */}
        <img src={state.qr} alt="Kod QR do aplikacji uwierzytelniającej" width={200} height={200} className="mx-auto rounded-lg bg-white p-2" />
        <p className="text-center text-xs text-muted">
          Nie możesz zeskanować? Wpisz ręcznie klucz:
          <br />
          <code data-testid="totp-secret" className="mt-1 inline-block select-all font-mono text-sm text-fg">
            {state.secret}
          </code>
        </p>
        <Field id="token" label="Kod z aplikacji (6 cyfr)" autoFocus required disabled={pending} {...tokenInput} />
        {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Sprawdzam…" : "Potwierdź i zaloguj"}
        </button>
      </form>
    );
  }

  const disabled = pending || state.locked;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field
        id="code"
        label="Kod konfiguracji"
        type="password"
        autoComplete="off"
        autoFocus
        required
        disabled={disabled}
        hint="Wartość zmiennej ADMIN_SETUP_CODE z ustawień Vercel (opis w README.md)."
      />
      <Field
        id="password"
        label="Nowe hasło administratora"
        type="password"
        autoComplete="new-password"
        required
        disabled={disabled}
        hint="Min. 8 znaków. Inne niż hasła podglądu i edycji."
      />
      <Field id="password2" label="Powtórz hasło" type="password" autoComplete="new-password" required disabled={disabled} />
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      <button type="submit" disabled={disabled} className={primaryButtonClass}>
        {pending ? "Sprawdzam…" : "Dalej"}
      </button>
    </form>
  );
}
