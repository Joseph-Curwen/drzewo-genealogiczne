"use server";

import { inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { TOUR_COOKIE, TOUR_URL } from "@/lib/app";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { failureDelayMs, LOCKED_MESSAGE, markLoginSuccess, reserveLoginAttempt } from "@/lib/auth/rate-limit";
import { logSecurity } from "@/lib/auth/security-log";
import { createSession, requestMeta } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { credentials, type Role } from "@/lib/db/schema";
import { safeNext, sleep } from "./shared";

export type LoginState = { error?: string; locked?: boolean };

const formSchema = z.object({
  password: z.string().min(1, "Wpisz hasło.").max(256, "Hasło jest za długie."),
  dalej: z.string().optional(),
});

/**
 * Jedno pole „Hasło”: serwer sprawdza hasło podglądu i hasło edycji.
 * Administrator loguje się osobną ścieżką `/logowanie/admin` (hasło + kod 2FA).
 */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = formSchema.safeParse({
    password: formData.get("password"),
    dalej: formData.get("dalej") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };

  const meta = await requestMeta();
  const ip = meta.ip ?? "nieznane";
  const database = db();

  const attempt = await reserveLoginAttempt(database, { ...meta, ip, role: null }, "złe hasło");
  if (!attempt.allowed) return { locked: true, error: LOCKED_MESSAGE };

  const rows = await database
    .select({ role: credentials.role, hash: credentials.passwordHash, version: credentials.sessionVersion })
    .from(credentials)
    .where(inArray(credentials.role, ["viewer", "editor"]));
  const byRole = new Map(rows.map((r) => [r.role, r]));

  // Zawsze sprawdzamy obie role, żeby czas odpowiedzi nie zdradzał, która istnieje.
  const [isEditor, isViewer] = await Promise.all([
    verifyPassword(byRole.get("editor")?.hash, parsed.data.password),
    verifyPassword(byRole.get("viewer")?.hash, parsed.data.password),
  ]);
  const role: Role | null = isEditor ? "editor" : isViewer ? "viewer" : null;

  if (!role) {
    await sleep(failureDelayMs(attempt.failures));
    return { error: "Nieprawidłowe hasło." };
  }

  await markLoginSuccess(database, attempt.id, role);
  await logSecurity(database, { type: "logowanie", role, ...meta });
  await createSession(role, meta, byRole.get(role)!.version);
  // Pierwsza wizyta na tym urządzeniu: samouczek (tak samo robi proxy.ts przy otwarciu strony). Linki do osób — bez zmian.
  const next = safeNext(parsed.data.dalej);
  redirect((next === "/" || next === "/drzewo") && !(await cookies()).has(TOUR_COOKIE) ? TOUR_URL : next);
}
