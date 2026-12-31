import type { Role } from "@/lib/db/schema";

/**
 * Dziennik logowań w panelu administratora (E7) — czyste funkcje opisu wpisów (testowane bez bazy).
 * Źródła: `login_attempts` (każda próba logowania, udana i nieudana) i `security_log` (pozostałe zdarzenia).
 */

export const ROLE_NAME: Record<Role, string> = { viewer: "Podgląd", editor: "Edycja", admin: "Administrator" };

/** „Android · Chrome”, „iPhone · Safari”, „Windows · Edge”… — z nagłówka User-Agent, bez bibliotek. */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return "nieznane urządzenie";
  const system = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : null;
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser\//.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS\//.test(ua)
          ? "Firefox"
          : /CriOS\/|Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : /curl|wget|python|bot|spider|crawl/i.test(ua)
                ? "program automatyczny"
                : null;
  const parts = [system, browser].filter(Boolean);
  return parts.length ? parts.join(" · ") : "inne urządzenie";
}

let regionNames: Intl.DisplayNames | null = null;

/** Kod kraju z Vercel (`x-vercel-ip-country`, np. „PL”) → „Polska”. */
export function countryName(code: string | null | undefined): string | null {
  if (!code || !/^[A-Z]{2}$/i.test(code)) return null;
  try {
    regionNames ??= new Intl.DisplayNames(["pl"], { type: "region" });
    return regionNames.of(code.toUpperCase()) ?? code;
  } catch {
    return code.toUpperCase();
  }
}

/** „10 lis 2026, 22:05” w strefie Warszawy. */
export function journalTime(d: Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export type LoginRow = { success: boolean; role: Role | null; reason: string | null };

/** Opis próby logowania: „Podgląd”, „Edycja (z podglądu)”, „Nieudane — złe hasło”, „Zablokowane — za dużo prób”. */
export function describeLogin(row: LoginRow): { title: string; detail: string | null } {
  if (row.success) {
    const who = row.role ? ROLE_NAME[row.role] : "Logowanie";
    return { title: who, detail: row.reason === "konfiguracja" ? "pierwsza konfiguracja 2FA" : null };
  }
  const path = row.role === "admin" ? "administrator" : row.role === "editor" ? "hasło edycji" : null;
  if (row.reason === "limit") return { title: "Zablokowane", detail: `za dużo nieudanych prób${path ? ` (${path})` : ""}` };
  return { title: "Nieudane", detail: row.reason ?? (path ? `błąd (${path})` : null) };
}

export type EventRow = { type: string; role: Role | null; details: unknown };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Opis zdarzenia z `security_log` po polsku. */
export function describeEvent(row: EventRow): string {
  const d = (row.details && typeof row.details === "object" ? row.details : {}) as Record<string, unknown>;
  const role = row.role ? ROLE_NAME[row.role] : null;
  switch (row.type) {
    case "logowanie":
      return `Logowanie${role ? `: ${role}` : ""}${d.z === "podgląd" ? " (z podglądu)" : ""}`;
    case "wylogowanie":
      return `Wylogowanie${role ? `: ${role}` : ""}`;
    case "zmiana_hasla": {
      const target = typeof d.rola === "string" && d.rola in ROLE_NAME ? ROLE_NAME[d.rola as Role] : null;
      return `Zmiana hasła${target ? `: ${target}` : ""}`;
    }
    case "konfiguracja_2fa":
      return "Konfiguracja weryfikacji dwuetapowej administratora";
    case "eksport": {
      const format = d.format === "gedcom" ? "GEDCOM" : d.format === "json" ? "JSON" : d.format === "ze-strony" ? "strony przez program do wysyłania" : "danych";
      const n = num(d.osoby);
      return `Pobranie kopii ${format}${n !== null ? ` (osoby: ${n})` : ""}`;
    }
    case "kopia": {
      const n = num(d.osoby);
      if (d.ok === true) return `Kopia zapasowa wysłana e-mailem${n !== null ? ` (osoby: ${n})` : ""}`;
      return `Nieudana wysyłka kopii zapasowej${typeof d.kod === "string" ? ` (${d.kod})` : ""}`;
    }
    case "wysylanie":
      if (d.klucz === "utworzony") return "Utworzono klucz do wysyłania z folderu badań";
      if (d.klucz === "wylaczony") return "Wyłączono klucz do wysyłania z folderu badań";
      return d.ok === true ? `Wysłano dane z folderu badań (zmian: ${num(d.zmian) ?? 0})` : "Nieudane wysłanie danych z folderu badań";
    case "zgloszenie":
      return d.ok === true ? "Zgłoszenie błędu lub uzupełnienia wysłane e-mailem" : `Nieudane zgłoszenie błędu lub uzupełnienia${typeof d.kod === "string" ? ` (${d.kod})` : ""}`;
    case "tryb_odczytu":
      return d.wlaczony === true ? "Włączono tryb tylko do odczytu" : "Wyłączono tryb tylko do odczytu";
    case "alert":
      return `Alert${typeof d.opis === "string" ? `: ${d.opis}` : ""}`;
    default:
      return row.type;
  }
}

/** Filtr listy logowań w adresie strony (`?pokaz=`). */
export type LoginFilter = "wszystkie" | "nieudane";

export function parseLoginFilter(v: unknown): LoginFilter {
  return v === "nieudane" ? "nieudane" : "wszystkie";
}

export function parsePage(v: unknown): number {
  const n = typeof v === "string" ? Number.parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
}
