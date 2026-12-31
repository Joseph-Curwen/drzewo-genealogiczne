import { and, count, desc, eq, gt, ne } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { loginAttempts, securityLog, type Role } from "@/lib/db/schema";
import type { LoginFilter } from "./journal";

export const JOURNAL_PAGE_SIZE = 50;

export type LoginEntry = {
  id: number;
  at: Date;
  role: Role | null;
  success: boolean;
  ip: string;
  userAgent: string | null;
  country: string | null;
  reason: string | null;
};

export type EventEntry = {
  id: number;
  at: Date;
  type: string;
  role: Role | null;
  ip: string | null;
  userAgent: string | null;
  country: string | null;
  details: unknown;
};

/** Próby logowania od najnowszej, stronami po 50. */
export async function loadLogins(database: Db, opts: { filter: LoginFilter; page: number }): Promise<{ rows: LoginEntry[]; total: number }> {
  const where = opts.filter === "nieudane" ? eq(loginAttempts.success, false) : undefined;
  const [rows, [totalRow]] = await Promise.all([
    database
      .select({
        id: loginAttempts.id,
        at: loginAttempts.at,
        role: loginAttempts.role,
        success: loginAttempts.success,
        ip: loginAttempts.ip,
        userAgent: loginAttempts.userAgent,
        country: loginAttempts.country,
        reason: loginAttempts.reason,
      })
      .from(loginAttempts)
      .where(where)
      .orderBy(desc(loginAttempts.at), desc(loginAttempts.id))
      .limit(JOURNAL_PAGE_SIZE)
      .offset((opts.page - 1) * JOURNAL_PAGE_SIZE),
    database.select({ n: count() }).from(loginAttempts).where(where),
  ]);
  return { rows, total: totalRow?.n ?? 0 };
}

/**
 * Pozostałe zdarzenia (wylogowania, zmiany haseł, eksporty, kopie, tryb tylko do odczytu…) — bez „logowanie”,
 * bo każde logowanie jest już na liście prób logowania.
 */
export async function loadEvents(database: Db, opts: { page: number }): Promise<{ rows: EventEntry[]; total: number }> {
  const where = ne(securityLog.type, "logowanie");
  const [rows, [totalRow]] = await Promise.all([
    database
      .select({
        id: securityLog.id,
        at: securityLog.at,
        type: securityLog.type,
        role: securityLog.role,
        ip: securityLog.ip,
        userAgent: securityLog.userAgent,
        country: securityLog.country,
        details: securityLog.details,
      })
      .from(securityLog)
      .where(where)
      .orderBy(desc(securityLog.at), desc(securityLog.id))
      .limit(JOURNAL_PAGE_SIZE)
      .offset((opts.page - 1) * JOURNAL_PAGE_SIZE),
    database.select({ n: count() }).from(securityLog).where(where),
  ]);
  return { rows, total: totalRow?.n ?? 0 };
}

/** Podsumowanie u góry: nieudane próby z ostatnich 24 h i POPRZEDNIE udane logowanie administratora (ostatnie to zwykle bieżące). */
export async function loginSummary(database: Db, now = new Date()): Promise<{ failed24h: number; previousAdmin: Date | null }> {
  const since = new Date(now.getTime() - 24 * 3600_000);
  const [[failed], admins] = await Promise.all([
    database
      .select({ n: count() })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.success, false), gt(loginAttempts.at, since))),
    database
      .select({ at: loginAttempts.at })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.success, true), eq(loginAttempts.role, "admin")))
      .orderBy(desc(loginAttempts.at))
      .limit(2),
  ]);
  return { failed24h: failed?.n ?? 0, previousAdmin: admins[1]?.at ?? null };
}
