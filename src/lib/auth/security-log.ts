import type { Db } from "@/lib/db";
import { securityLog, type Role } from "@/lib/db/schema";

export type SecurityEventType =
  | "logowanie"
  | "wylogowanie"
  | "zmiana_hasla"
  | "konfiguracja_2fa"
  | "alert"
  | "eksport"
  /** Dane z folderu badań (details: ok, zmian) i utworzenie/wyłączenie klucza (details: klucz). */
  | "wysylanie"
  /** E7: kopia zapasowa e-mailem (details: ok, osoby, rozmiar, błąd). */
  | "kopia"
  /** E7: przełączenie trybu tylko do odczytu (details: wlaczony). */
  | "tryb_odczytu"
  /** Zgłoszenie błędu lub uzupełnienia z karty osoby, wysłane e-mailem (details: ok, osoba, sesja — bez treści). */
  | "zgloszenie";

/** Dopisuje wpis do dziennika bezpieczeństwa (tabela tylko do dopisywania). Błąd zapisu nie przerywa akcji. */
export async function logSecurity(
  database: Db,
  entry: {
    type: SecurityEventType;
    role?: Role | null;
    ip?: string | null;
    userAgent?: string | null;
    country?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await database.insert(securityLog).values({
      type: entry.type,
      role: entry.role ?? null,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
      country: entry.country ?? null,
      details: entry.details ?? null,
    });
  } catch (e) {
    console.error("Nie udało się zapisać dziennika bezpieczeństwa", e);
  }
}
