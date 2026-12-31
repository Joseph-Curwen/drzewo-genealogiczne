import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { APP_NAME } from "@/lib/app";
import { sessionTag, backupConfig, warsawDateTime, type BackupConfig } from "@/lib/backup";
import { MailError, sendMail, type Mail } from "@/lib/backup/resend";
import type { Db } from "@/lib/db";
import { persons, securityLog, type Role } from "@/lib/db/schema";
import { displayName } from "@/lib/persons/format";
import { REPORT_COOLDOWN_SECONDS, REPORT_DAILY_LIMIT, REPORT_MAX, REPORT_NAME_MAX } from "./limits";

export * from "./limits";

/*
  „Zgłoś błąd lub uzupełnienie”: każdy zalogowany (także podgląd) może z karty osoby napisać do prowadzącego drzewo.
  Wiadomość idzie e-mailem do administratora tą samą drogą co kopia zapasowa (Resend, `RESEND_API_KEY` + `ADMIN_EMAIL`);
  w bazie zostaje tylko wpis w dzienniku bezpieczeństwa (bez treści). Niczego nie zmienia w drzewie.
*/

const ROLE_NAME: Record<Role, string> = { viewer: "podgląd", editor: "edycja", admin: "administrator" };
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Nagłówek wiadomości nie może mieć nowej linii (wstrzyknięcie nagłówków) ani być bardzo długi. */
const oneLine = (s: string, max: number) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);

export type ReportInput = { personName: string; personUrl: string; text: string; reporter: string | null; role: Role };

/** Treść wiadomości do administratora. Tekst zgłoszenia jest zwykłym tekstem — w HTML zawsze zakodowany. */
export function reportMail(input: ReportInput, now: Date, cfg: { from: string; to: string }): Mail {
  const who = input.reporter ? oneLine(input.reporter, REPORT_NAME_MAX) : null;
  const person = oneLine(input.personName, 120);
  const text = input.text.replace(/\r\n?/g, "\n").trim().slice(0, REPORT_MAX);
  const signed = `${who ?? "Ktoś z rodziny (bez podpisu)"} · hasło: ${ROLE_NAME[input.role]} · ${warsawDateTime(now)}`;
  return {
    from: cfg.from,
    to: cfg.to,
    subject: `${APP_NAME}: uwaga do osoby — ${person}`,
    text: [`Uwaga do osoby: ${person}`, input.personUrl, "", text, "", `Zgłasza: ${signed}`, "Wiadomość wysłana przyciskiem „Zgłoś błąd lub uzupełnienie” w karcie osoby."].join("\n"),
    html: [
      `<p>Uwaga do osoby: <strong>${escapeHtml(person)}</strong><br><a href="${escapeHtml(input.personUrl)}">Otwórz tę osobę na drzewie</a></p>`,
      `<blockquote style="margin:12px 0;padding:8px 14px;border-left:3px solid #985a06;white-space:pre-wrap">${escapeHtml(text)}</blockquote>`,
      `<p>Zgłasza: ${escapeHtml(signed)}</p>`,
      '<p style="color:#666">Wiadomość wysłana przyciskiem „Zgłoś błąd lub uzupełnienie” w karcie osoby.</p>',
    ].join("\n"),
    attachments: [],
  };
}

export type ReportResult = { ok: true; id: string } | { ok: false; status: number; code: string; error: string };

/** Czy zgłoszenia są włączone (jest klucz wysyłki i adres administratora). */
export const reportsEnabled = () => !("missing" in backupConfig());

export async function sendReport(
  database: Db,
  input: { sessionId: string; role: Role; personId: string; text: string; reporter: string | null; origin: string },
  opts: { now?: Date; config?: BackupConfig; fetchImpl?: typeof fetch } = {},
): Promise<ReportResult> {
  const now = opts.now ?? new Date();
  let config = opts.config;
  if (!config) {
    const c = backupConfig();
    if ("missing" in c) return { ok: false, status: 503, code: "config", error: "Zgłoszenia e-mailem nie są włączone. Napisz do osoby prowadzącej drzewo." };
    config = c.config;
  }
  const [person] = await database
    .select({ givenNames: persons.givenNames, surname: persons.surname, birthSurname: persons.birthSurname })
    .from(persons)
    .where(and(eq(persons.id, input.personId), isNull(persons.deletedAt)))
    .limit(1);
  if (!person) return { ok: false, status: 404, code: "osoba", error: "Nie ma już takiej osoby w drzewie." };

  const day = await database
    .select({ at: securityLog.at, details: securityLog.details })
    .from(securityLog)
    .where(and(eq(securityLog.type, "zgloszenie"), gt(securityLog.at, new Date(now.getTime() - 24 * 3600 * 1000))))
    .orderBy(desc(securityLog.id))
    .limit(REPORT_DAILY_LIMIT + 1);
  const sent = day.filter((r) => (r.details as { ok?: boolean } | null)?.ok === true);
  const tag = sessionTag(input.sessionId);
  const recent = now.getTime() - REPORT_COOLDOWN_SECONDS * 1000;
  if (sent.some((r) => (r.details as { sesja?: string }).sesja === tag && r.at.getTime() > recent)) {
    return { ok: false, status: 429, code: "cooldown", error: "Poprzednie zgłoszenie wysłano przed chwilą. Spróbuj za pół minuty." };
  }
  if (sent.length >= REPORT_DAILY_LIMIT) return { ok: false, status: 429, code: "limit", error: "Dziś wysłano już bardzo dużo zgłoszeń. Spróbuj jutro albo napisz do osoby prowadzącej drzewo." };

  const mail = reportMail({ personName: displayName(person), personUrl: `${input.origin}/drzewo?osoba=${input.personId}`, text: input.text, reporter: input.reporter, role: input.role }, now, config);
  try {
    const { id } = await sendMail(mail, { apiKey: config.apiKey, apiUrl: config.apiUrl, fetchImpl: opts.fetchImpl });
    return { ok: true, id };
  } catch (e) {
    // Komunikaty Resend są dla administratora (nazwy zmiennych) — zgłaszający dostaje ogólny.
    if (e instanceof MailError) return { ok: false, status: 502, code: e.code, error: "Nie udało się wysłać zgłoszenia. Spróbuj ponownie za chwilę." };
    throw e;
  }
}
