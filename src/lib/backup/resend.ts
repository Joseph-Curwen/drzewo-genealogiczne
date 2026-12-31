/**
 * Wysyłka e-maila przez Resend (https://resend.com) — zwykłe `fetch` do REST API, bez SDK.
 * Klucz tylko na serwerze (`RESEND_API_KEY`), nigdy w przeglądarce ani w logach.
 */

export type MailAttachment = { filename: string; content: Buffer };

export type Mail = {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: MailAttachment[];
};

export class MailError extends Error {
  constructor(
    message: string,
    /** Kod z odpowiedzi Resend (np. `validation_error`) albo `network` / `timeout` — do dziennika, bez treści wiadomości. */
    readonly code: string,
  ) {
    super(message);
    this.name = "MailError";
  }
}

/** Resend przyjmuje wiadomość do 40 MB (po zakodowaniu załączników base64) — zostawiamy zapas. */
export const MAX_ATTACHMENTS_BYTES = 28 * 1024 * 1024;

const DEFAULT_API = "https://api.resend.com";

type ResendErrorBody = { name?: string; message?: string; statusCode?: number };

/** Polski komunikat dla administratora na podstawie odpowiedzi Resend. */
export function describeResendError(status: number, body: ResendErrorBody | null, to: string): MailError {
  const name = body?.name ?? `http_${status}`;
  const message = body?.message ?? "";
  if (/testing emails|verify a domain/i.test(message)) {
    return new MailError(
      `Resend na darmowym koncie bez własnej domeny wysyła tylko na adres, którym założono konto Resend. ` +
        `Ustaw w Vercel ADMIN_EMAIL na ten sam adres (teraz: ${to}) albo zweryfikuj domenę w Resend.`,
      name,
    );
  }
  if (name === "missing_api_key" || name === "invalid_api_key" || name === "restricted_api_key" || status === 401) {
    return new MailError(
      "Resend odrzucił klucz. Sprawdź RESEND_API_KEY w Vercel (pełny klucz zaczynający się od „re_”, uprawnienie „Sending access” lub „Full access”) i zrób Redeploy.",
      name,
    );
  }
  if (name === "invalid_from_address" || /from/i.test(message)) {
    return new MailError(
      "Resend nie przyjął adresu nadawcy. Usuń RESEND_FROM w Vercel (domyślny nadawca działa bez domeny) albo wpisz adres z domeny zweryfikowanej w Resend.",
      name,
    );
  }
  if (status === 429 || name === "rate_limit_exceeded" || name === "daily_quota_exceeded" || name === "monthly_quota_exceeded") {
    return new MailError("Resend chwilowo nie przyjmuje wiadomości (limit wysyłek). Spróbuj ponownie później.", name);
  }
  return new MailError(`Resend nie wysłał wiadomości (błąd ${status}${message ? `: ${message.slice(0, 200)}` : ""}).`, name);
}

/** Wysyła wiadomość. Zwraca identyfikator wiadomości z Resend. Rzuca `MailError` z polskim komunikatem. */
export async function sendMail(
  mail: Mail,
  opts: { apiKey: string; apiUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<{ id: string }> {
  const size = mail.attachments.reduce((s, a) => s + a.content.length, 0);
  if (size > MAX_ATTACHMENTS_BYTES) {
    throw new MailError(`Kopia jest za duża na e-mail (${Math.round(size / 1024 / 1024)} MB). Pobierz pliki ręcznie przyciskami eksportu.`, "too_large");
  }
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${(opts.apiUrl ?? DEFAULT_API).replace(/\/+$/, "")}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: mail.from,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: mail.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })),
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new MailError(
      timeout ? "Resend nie odpowiedział w ciągu 30 s. Spróbuj ponownie za chwilę." : "Nie udało się połączyć z Resend. Spróbuj ponownie za chwilę.",
      timeout ? "timeout" : "network",
    );
  }
  const body = (await res.json().catch(() => null)) as (ResendErrorBody & { id?: string }) | null;
  if (!res.ok) throw describeResendError(res.status, body, mail.to);
  if (!body?.id) throw new MailError("Resend nie potwierdził wysłania wiadomości.", "no_id");
  return { id: body.id };
}
