import { z } from "zod";

/**
 * Zmienne środowiskowe czytane leniwie (dopiero przy pierwszym użyciu),
 * żeby `next build` nie wymagał dostępu do bazy.
 */
const schema = z.object({
  DATABASE_URL: z.string().url({ message: "DATABASE_URL musi być adresem postgresql://…" }),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /**
   * Klucz do szyfrowania sekretu 2FA administratora (AES-256-GCM). Dowolny losowy ciąg min. 32 znaków
   * (np. wygenerowany w menedżerze haseł) — z niego wyliczany jest 256-bitowy klucz.
   * Długość sprawdzana przy użyciu (src/lib/auth/totp.ts), żeby literówka nie wyłączyła całej strony.
   */
  APP_ENCRYPTION_KEY: z.string().trim().optional(),
  /** Jednorazowy kod pozwalający ustawić hasło i 2FA administratora, dopóki administrator nie jest skonfigurowany. */
  ADMIN_SETUP_CODE: z.string().trim().optional(),
  /** Supabase Storage (E4): adres projektu i klucz serwisowy — wyłącznie na serwerze, nigdy w przeglądarce. */
  SUPABASE_URL: z.string().trim().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional(),
  /** Sekret, którym Vercel Cron podpisuje wywołanie sprzątania kosza (`/api/cron/kosz`). */
  CRON_SECRET: z.string().trim().optional(),
  /** „local” — pliki w katalogu na dysku (testy e2e, praca lokalna bez Supabase). */
  STORAGE_DRIVER: z.enum(["supabase", "local"]).optional(),
  STORAGE_LOCAL_DIR: z.string().optional(),
  /**
   * Adres e-mail administratora (właściciela drzewa) — nie w repo, tylko w Vercel. Pokazywany zalogowanym w oknie
   * „Wejście w edycję” (kontakt, gdy ktoś nie ma hasła edycji); w E7 także adres kopii zapasowej.
   */
  ADMIN_EMAIL: z.string().trim().optional(),
  /** E7: klucz Resend (kopia zapasowa e-mailem) — tylko na serwerze. `RESEND_FROM` opcjonalny nadawca, `RESEND_API_URL` tylko testy e2e (atrapa). */
  RESEND_API_KEY: z.string().trim().optional(),
  RESEND_FROM: z.string().trim().optional(),
  RESEND_API_URL: z.string().trim().optional(),
  /** Tylko do testów e2e po HTTP (bez TLS): ciasteczko sesji bez flagi Secure. */
  E2E_INSECURE_COOKIE: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Brak lub błędna konfiguracja środowiska: ${problems}`);
  }
  cached = parsed.data;
  return cached;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Adres kontaktowy administratora albo null (brak lub niepoprawny — wtedy ogólny komunikat, bez wywracania strony). */
export function adminEmail(): string | null {
  const v = process.env.ADMIN_EMAIL?.trim();
  return v && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) ? v : null;
}
