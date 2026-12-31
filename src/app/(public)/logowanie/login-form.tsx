"use client";

import { useActionState } from "react";
import { ErrorMessage, inputClass, primaryButtonClass } from "@/components/ui/form";
import { loginAction, type LoginState } from "./actions";

export function LoginForm({ dalej }: { dalej?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {dalej ? <input type="hidden" name="dalej" value={dalej} /> : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Hasło
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          disabled={pending || state.locked}
          aria-describedby={state.error ? "password-error" : undefined}
          aria-invalid={state.error ? true : undefined}
          className={inputClass}
        />
      </div>
      {state.error ? (
        <ErrorMessage id="password-error">{state.error}</ErrorMessage>
      ) : null}
      <button
        type="submit"
        disabled={pending || state.locked}
        className={primaryButtonClass}
      >
        {pending ? "Sprawdzam…" : "Wejdź"}
      </button>
    </form>
  );
}
