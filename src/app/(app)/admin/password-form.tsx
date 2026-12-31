"use client";

import { useActionState } from "react";
import { ErrorMessage, Field, SuccessMessage } from "@/components/ui/form";
import type { Role } from "@/lib/db/schema";
import { changePasswordAction, type PasswordState } from "./actions";

export function PasswordForm({ role, title, description }: { role: Role; title: string; description: string }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePasswordAction, {});
  return (
    <form
      action={action}
      aria-labelledby={`pw-${role}`}
      className="flex flex-col gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]"
      noValidate
    >
      <div>
        <h3 id={`pw-${role}`} className="font-semibold">
          {title}
        </h3>
        <p className="text-sm text-muted">{description}</p>
      </div>
      <input type="hidden" name="role" value={role} />
      <Field id={`${role}-password`} name="password" label="Nowe hasło" type="password" autoComplete="new-password" required disabled={pending} />
      <Field id={`${role}-password2`} name="password2" label="Powtórz nowe hasło" type="password" autoComplete="new-password" required disabled={pending} />
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button
        type="submit"
        disabled={pending}
        className="h-11 rounded-[var(--radius-card)] bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-60"
      >
        {pending ? "Zapisuję…" : "Zmień hasło"}
      </button>
    </form>
  );
}
