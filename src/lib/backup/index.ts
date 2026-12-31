import { and, desc, eq, gt } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { securityLog } from "@/lib/db/schema";
import { adminEmail } from "@/lib/env";
import { exportJsonText, exportPackage } from "@/lib/export/package";
import { writeGedcom } from "@/lib/gedcom/from-package";
import { APP_NAME } from "@/lib/app";
import { MailError, sendMail, type Mail, type MailAttachment } from "./resend";

/**
 * Kopia zapasowa na żądanie (E7): przycisk w panelu administratora wysyła e-mailem na `ADMIN_EMAIL` dwa pliki —
 * JSON (pełna kopia do ponownego wczytania: Administracja → Import) i GEDCOM (dla innych programów).
 * Bez harmonogramu i bez zdjęć (decyzje właściciela 9.11.2026).
 */

/** Nadawca, gdy nie ma własnej domeny w Resend — działa od razu, ale tylko na adres właściciela konta Resend. */
export const DEFAULT_FROM = `${APP_NAME} <onboarding@resend.dev>`;
/** Minimalny odstęp między kopiami (podwójne kliknięcie, odświeżenie strony). */
export const BACKUP_COOLDOWN_SECONDS = 60;

export type BackupConfig = { apiKey: string; to: string; from: string; apiUrl?: string };

/** Konfiguracja z env albo lista brakujących zmiennych (komunikat dla panelu). */
export function backupConfig(): { config: BackupConfig } | { missing: string[] } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = adminEmail();
  const missing = [...(apiKey ? [] : ["RESEND_API_KEY"]), ...(to ? [] : ["ADMIN_EMAIL"])];
  if (!apiKey || !to) return { missing };
  return {
    config: {
      apiKey,
      to,
      from: process.env.RESEND_FROM?.trim() || DEFAULT_FROM,
      apiUrl: process.env.RESEND_API_URL?.trim() || undefined,
    },
  };
}

/** Data i godzina po polsku w strefie Warszawy, np. „10 listopada 2026, 22:05”. */
export function warsawDateTime(d: Date): string {
  const day = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", day: "numeric", month: "long", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" }).format(d);
  return `${day}, ${time}`;
}

/** Dzień w strefie Warszawy, RRRR-MM-DD (nazwy plików). */
export function warsawDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) return `${n} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type BackupContent = { attachments: MailAttachment[]; persons: number; unions: number; bytes: number };

/** Pliki kopii: te same co przyciski „Pobierz kopię JSON” i „Pobierz GEDCOM”. */
export async function buildBackup(database: Db, now: Date): Promise<BackupContent & { familyName: string | null }> {
  const pkg = await exportPackage(database, now);
  const day = warsawDay(now);
  const attachments: MailAttachment[] = [
    { filename: `drzewo-${day}.json`, content: Buffer.from(exportJsonText(pkg), "utf8") },
    { filename: `drzewo-${day}.ged`, content: Buffer.from("﻿" + writeGedcom(pkg, { now, familyName: pkg.rodzina }), "utf8") },
  ];
  return {
    attachments,
    persons: pkg.persons.length,
    unions: pkg.unions.length,
    bytes: attachments.reduce((s, a) => s + a.content.length, 0),
    familyName: pkg.rodzina ?? null,
  };
}

/** Treść wiadomości: liczby, data i krótka instrukcja przywracania. Bez danych osób w treści (są tylko w załącznikach). */
export function backupMail(content: BackupContent & { familyName: string | null }, now: Date, cfg: { from: string; to: string }): Mail {
  const when = warsawDateTime(now);
  const counts = `${plural(content.persons, "osoba", "osoby", "osób")}, ${plural(content.unions, "związek", "związki", "związków")}`;
  const title = content.familyName ? `${APP_NAME} — ${content.familyName}` : APP_NAME;
  const lines = [
    `Kopia zapasowa drzewa z ${when} (${counts}).`,
    "",
    "W załącznikach:",
    "• plik .json — pełna kopia; przywracanie: Administracja → Import i eksport danych → Importuj plik… → wybierz ten plik,",
    "• plik .ged (GEDCOM) — dla innych programów (MyHeritage, Ancestry, Gramps).",
    "",
    "Zdjęć i skanów nie ma w kopii (zostają w magazynie plików strony).",
    "Zachowaj tę wiadomość (np. w osobnym folderze poczty). Kopię wysłano na żądanie z panelu administratora.",
  ];
  const html = [
    `<p>Kopia zapasowa drzewa z <strong>${escapeHtml(when)}</strong> (${escapeHtml(counts)}).</p>`,
    "<p>W załącznikach:</p>",
    "<ul>",
    "<li>plik <strong>.json</strong> — pełna kopia; przywracanie: Administracja → Import i eksport danych → Importuj plik… → wybierz ten plik,</li>",
    "<li>plik <strong>.ged</strong> (GEDCOM) — dla innych programów (MyHeritage, Ancestry, Gramps).</li>",
    "</ul>",
    "<p>Zdjęć i skanów nie ma w kopii (zostają w magazynie plików strony).</p>",
    '<p style="color:#666">Zachowaj tę wiadomość (np. w osobnym folderze poczty). Kopię wysłano na żądanie z panelu administratora.</p>',
  ].join("\n");
  return {
    from: cfg.from,
    to: cfg.to,
    subject: `${title}: kopia zapasowa z ${when}`,
    text: lines.join("\n"),
    html,
    attachments: content.attachments,
  };
}

export type BackupResult =
  | { ok: true; to: string; persons: number; unions: number; bytes: number; id: string }
  | { ok: false; error: string; code: string };

/** Krótki znacznik sesji do dziennika (kopie z tej samej sesji — zabezpieczenie przed podwójnym kliknięciem). */
export const sessionTag = (sessionId: string) => sessionId.slice(0, 12);

/** Czy w ostatniej minucie ta sama sesja wysłała już kopię (podwójne kliknięcie, odświeżenie strony). */
async function recentlySent(database: Db, now: Date, sessionId: string | undefined): Promise<boolean> {
  const since = new Date(now.getTime() - BACKUP_COOLDOWN_SECONDS * 1000);
  const rows = await database
    .select({ details: securityLog.details })
    .from(securityLog)
    .where(and(eq(securityLog.type, "kopia"), gt(securityLog.at, since)))
    .orderBy(desc(securityLog.id))
    .limit(20);
  const tag = sessionId ? sessionTag(sessionId) : undefined;
  return rows.some((r) => {
    const d = r.details as { ok?: boolean; sesja?: string } | null;
    return d?.ok === true && (tag === undefined || d.sesja === tag);
  });
}

/** Buduje kopię i wysyła ją e-mailem. Wynik (także nieudany) zapisuje wywołujący w dzienniku bezpieczeństwa. */
export async function sendBackup(
  database: Db,
  opts: { now?: Date; config?: BackupConfig; fetchImpl?: typeof fetch; sessionId?: string } = {},
): Promise<BackupResult> {
  const now = opts.now ?? new Date();
  let config = opts.config;
  if (!config) {
    const c = backupConfig();
    if ("missing" in c) {
      return {
        ok: false,
        code: "config",
        error: `Brak konfiguracji wysyłki: ${c.missing.join(", ")}. Dodaj ${c.missing.length > 1 ? "zmienne" : "zmienną"} w Vercel i zrób Redeploy.`,
      };
    }
    config = c.config;
  }
  if (await recentlySent(database, now, opts.sessionId)) {
    return { ok: false, code: "cooldown", error: "Kopia została wysłana przed chwilą. Sprawdź skrzynkę (także folder „Spam”) albo spróbuj za minutę." };
  }
  const content = await buildBackup(database, now);
  try {
    const { id } = await sendMail(backupMail(content, now, config), { apiKey: config.apiKey, apiUrl: config.apiUrl, fetchImpl: opts.fetchImpl });
    return { ok: true, to: config.to, persons: content.persons, unions: content.unions, bytes: content.bytes, id };
  } catch (e) {
    if (e instanceof MailError) return { ok: false, error: e.message, code: e.code };
    throw e;
  }
}
