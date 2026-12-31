import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { loginAttempts, type Role } from "@/lib/db/schema";

/*
  Limit prób logowania. Próba jest zapisywana jako nieudana ZANIM sprawdzimy hasło (`reserveLoginAttempt`), a po udanym
  logowaniu poprawiana — dzięki temu sto równoczesnych prób nie prześlizgnie się między policzeniem a zapisem (audyt E8, S1).
  Próby odrzucone przez limit nie liczą się do limitów, więc jedna osoba nie zablokuje całej rodziny (audyt E8, S2).
*/

export const LOGIN_WINDOW_MINUTES = 15;
export const MAX_FAILURES_PER_IP = 5;
/** Bezpiecznik ze wszystkich adresów: hasła rodziny (podgląd i edycja razem) i osobno administrator. */
export const MAX_FAILURES_GLOBAL = 50;
export const MAX_ADMIN_FAILURES = 10;
export const LOCKED_MESSAGE = `Za dużo nieudanych prób. Spróbuj ponownie za ${LOGIN_WINDOW_MINUTES} minut.`;

type Attempt = { ip: string; role: Role | null; userAgent: string | null; country: string | null };
export type Reservation = { allowed: true; id: number; failures: number } | { allowed: false };

export async function reserveLoginAttempt(database: Db, attempt: Attempt, reason: string): Promise<Reservation> {
  const values = { ip: attempt.ip, role: attempt.role, userAgent: attempt.userAgent, country: attempt.country, success: false };
  return database.transaction(async (tx) => {
    // Blokada tylko na czas policzenia i zapisu (bez liczenia argon2).
    await tx.execute(sql`select pg_advisory_xact_lock(7203942)`);
    const since = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000);
    const family = attempt.role !== "admin";
    const rows = await tx
      .select({ ip: loginAttempts.ip, role: loginAttempts.role, reason: loginAttempts.reason, at: loginAttempts.at })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.success, false), gt(loginAttempts.at, since)));
    const counted = rows.filter((r) => r.reason !== "limit");
    const failures = counted.filter((r) => r.ip === attempt.ip).length;
    const global = counted.filter((r) => (r.role !== "admin") === family).length;
    if (failures >= MAX_FAILURES_PER_IP || global >= (family ? MAX_FAILURES_GLOBAL : MAX_ADMIN_FAILURES)) {
      // W dzienniku najwyżej jeden wpis „limit” na minutę z adresu, żeby nie dało się go zasypać.
      const minuteAgo = Date.now() - 60_000;
      const noted = rows.some((r) => r.reason === "limit" && r.ip === attempt.ip && r.at.getTime() > minuteAgo);
      if (!noted) await tx.insert(loginAttempts).values({ ...values, reason: "limit" });
      return { allowed: false };
    }
    const [row] = await tx.insert(loginAttempts).values({ ...values, reason }).returning({ id: loginAttempts.id });
    return { allowed: true, id: row!.id, failures };
  });
}

/** Udane logowanie: próba przestaje się liczyć jako nieudana. */
export async function markLoginSuccess(database: Db, id: number, role: Role, reason: string | null = null): Promise<void> {
  await database.update(loginAttempts).set({ success: true, role, reason }).where(eq(loginAttempts.id, id));
}

/** Próba, która niczego nie zgadywała (np. dwa różne nowe hasła przy konfiguracji) — nie zostawia śladu. */
export async function releaseLoginAttempt(database: Db, id: number): Promise<void> {
  await database.delete(loginAttempts).where(eq(loginAttempts.id, id));
}

/** Narastające opóźnienie po nieudanych próbach (0,5 s za każdą, maks. 3 s). */
export function failureDelayMs(previousFailures: number): number {
  return Math.min(previousFailures * 500, 3000);
}
