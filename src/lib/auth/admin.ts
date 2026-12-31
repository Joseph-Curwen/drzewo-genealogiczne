import { eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { credentials, type Role } from "@/lib/db/schema";
import { hashPassword, validateNewPassword, verifyPassword } from "./password";
import { decryptSecret, encryptionKeyFrom, encryptSecret, newTotpSecret, safeEqual, verifyTotp } from "./totp";

/*
  Administrator: hasło + kod TOTP. Pierwsza konfiguracja (lub ponowna, gdy 2FA wyłączono w bazie)
  wymaga jednorazowego kodu ADMIN_SETUP_CODE ze zmiennych środowiskowych Vercel.
*/

export type AdminState = "brak" | "niedokonczony" | "gotowy";

export async function adminState(database: Db): Promise<AdminState> {
  const [row] = await database
    .select({ enabled: credentials.totpEnabled })
    .from(credentials)
    .where(eq(credentials.role, "admin"));
  if (!row) return "brak";
  return row.enabled ? "gotowy" : "niedokonczony";
}

export type SetupConfig = { setupCode: string | undefined; encryptionKey: string | undefined };

export const MIN_SETUP_CODE = 16;
export const MIN_ENCRYPTION_KEY = 32;

/** Problemy z konfiguracją (bez ujawniania wartości) — do wyświetlenia na stronie konfiguracji. */
export function setupProblems(config: SetupConfig): string[] {
  const problems: string[] = [];
  const check = (name: string, value: string | undefined, min: number) => {
    if (!value) problems.push(`${name}: strona jej nie widzi (brak zmiennej albo nie było „Redeploy” po jej dodaniu).`);
    else if (value.length < min) problems.push(`${name}: za krótka — ma ${value.length} znaków, potrzeba co najmniej ${min}.`);
  };
  check("APP_ENCRYPTION_KEY", config.encryptionKey, MIN_ENCRYPTION_KEY);
  check("ADMIN_SETUP_CODE", config.setupCode, MIN_SETUP_CODE);
  return problems;
}

export function setupAvailable(config: SetupConfig): boolean {
  return setupProblems(config).length === 0;
}

function checkSetupCode(config: SetupConfig, code: string): boolean {
  if (!setupAvailable(config)) return false;
  return safeEqual(code.trim(), config.setupCode!);
}

/** Krok 1: kod konfiguracji + nowe hasło → zapis hasła i nowego (jeszcze nieaktywnego) sekretu 2FA. */
export async function startAdminSetup(
  database: Db,
  config: SetupConfig,
  input: { code: string; password: string; password2: string },
): Promise<{ ok: true; secret: string } | { ok: false; error: string; badCode?: boolean }> {
  if ((await adminState(database)) === "gotowy") return { ok: false, error: "Administrator jest już skonfigurowany." };
  if (!checkSetupCode(config, input.code)) return { ok: false, error: "Nieprawidłowy kod konfiguracji.", badCode: true };
  if (input.password !== input.password2) return { ok: false, error: "Hasła się różnią." };
  const weak = validateNewPassword(input.password, "admin");
  if (weak) return { ok: false, error: weak };

  const key = encryptionKeyFrom(config.encryptionKey);
  const secret = newTotpSecret();
  const values = {
    passwordHash: await hashPassword(input.password),
    totpSecretEnc: encryptSecret(secret, key),
    totpEnabled: false,
    totpLastStep: null,
    updatedAt: new Date(),
  };
  await database
    .insert(credentials)
    .values({ role: "admin", ...values })
    .onConflictDoUpdate({ target: credentials.role, set: { ...values, sessionVersion: sql`${credentials.sessionVersion} + 1` } });
  return { ok: true, secret };
}

/** Krok 2: kod z aplikacji potwierdza, że telefon ma sekret → 2FA włączone. */
export async function confirmAdminSetup(
  database: Db,
  config: SetupConfig,
  input: { code: string; token: string },
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; error: string; badCode?: boolean }> {
  if (!checkSetupCode(config, input.code)) return { ok: false, error: "Nieprawidłowy kod konfiguracji.", badCode: true };
  const [row] = await database.select().from(credentials).where(eq(credentials.role, "admin"));
  if (!row || row.totpEnabled || !row.totpSecretEnc) return { ok: false, error: "Zacznij konfigurację od początku." };
  const secret = decryptSecret(row.totpSecretEnc, encryptionKeyFrom(config.encryptionKey));
  const check = verifyTotp(secret, input.token, row.totpLastStep, now);
  if (!check.ok) return { ok: false, error: "Kod z aplikacji się nie zgadza. Sprawdź godzinę w telefonie i spróbuj z nowym kodem." };
  await database
    .update(credentials)
    .set({ totpEnabled: true, totpLastStep: check.step, updatedAt: new Date() })
    .where(eq(credentials.role, "admin"));
  return { ok: true };
}

/** Logowanie administratora: zawsze liczy argon2 (stały czas), kod TOTP sprawdzany tylko przy dobrym haśle. */
export async function verifyAdminLogin(
  database: Db,
  encryptionKey: string | undefined,
  input: { password: string; token: string },
  now = Date.now(),
): Promise<boolean> {
  const [row] = await database.select().from(credentials).where(eq(credentials.role, "admin"));
  const passwordOk = await verifyPassword(row?.passwordHash, input.password);
  if (!row || !passwordOk || !row.totpEnabled || !row.totpSecretEnc) return false;
  const secret = decryptSecret(row.totpSecretEnc, encryptionKeyFrom(encryptionKey));
  const check = verifyTotp(secret, input.token, row.totpLastStep, now);
  if (!check.ok) return false;
  // Warunek na totp_last_step chroni przed wyścigiem dwóch logowań tym samym kodem.
  const updated = await database
    .update(credentials)
    .set({ totpLastStep: check.step })
    .where(
      sql`${credentials.role} = 'admin' and (${credentials.totpLastStep} is null or ${credentials.totpLastStep} < ${check.step})`,
    )
    .returning({ role: credentials.role });
  return updated.length === 1;
}

/** Zmiana hasła roli (panel administratora). Podnosi session_version → wszystkie sesje tej roli wygasają. */
export async function changeRolePassword(
  database: Db,
  role: Role,
  input: { password: string; password2: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (input.password !== input.password2) return { ok: false, error: "Hasła się różnią." };
  const weak = validateNewPassword(input.password, role);
  if (weak) return { ok: false, error: weak };
  // To samo hasło dla dwóch ról pozwalałoby wejść z wyższymi uprawnieniami — odrzucamy.
  const others = await database.select().from(credentials);
  for (const other of others) {
    if (other.role !== role && (await verifyPassword(other.passwordHash, input.password))) {
      return { ok: false, error: "To hasło jest już używane przez inną rolę. Każda rola musi mieć inne hasło." };
    }
  }
  const passwordHash = await hashPassword(input.password);
  if (role === "admin") {
    const updated = await database
      .update(credentials)
      .set({ passwordHash, sessionVersion: sql`${credentials.sessionVersion} + 1`, updatedAt: new Date() })
      .where(eq(credentials.role, "admin"))
      .returning({ role: credentials.role });
    if (updated.length === 0) return { ok: false, error: "Administrator nie jest skonfigurowany." };
  } else {
    await database
      .insert(credentials)
      .values({ role, passwordHash })
      .onConflictDoUpdate({
        target: credentials.role,
        set: { passwordHash, sessionVersion: sql`${credentials.sessionVersion} + 1`, updatedAt: new Date() },
      });
  }
  return { ok: true };
}
