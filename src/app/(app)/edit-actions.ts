"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { failureDelayMs, LOCKED_MESSAGE, markLoginSuccess, reserveLoginAttempt } from "@/lib/auth/rate-limit";
import { logSecurity } from "@/lib/auth/security-log";
import { createSession, destroySession, getSession, hasRole, requestMeta } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { credentials, sessions } from "@/lib/db/schema";
import { EDITOR_COOKIE } from "@/lib/app";
import { isProduction } from "@/lib/env";
import { sleep } from "../(public)/logowanie/shared";

export type ActionResult = { ok: true } | { ok: false; error: string };

/**
 * „Edytuj” w sesji podglądu: wpisanie hasła edycji zamienia sesję na sesję edycji
 * (te same limity prób co przy logowaniu, wpis w dzienniku logowań). Imię edytującego podawane w tym samym oknie.
 */
export async function elevateToEditorAction(password: string, name: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesja wygasła. Zaloguj się ponownie." };
  const parsedName = nameSchema.safeParse(name);
  if (!parsedName.success) return { ok: false, error: parsedName.error.issues[0]?.message ?? "Nieprawidłowe imię." };
  if (hasRole(session, "editor")) {
    await saveEditorName(session.id, parsedName.data);
    return { ok: true };
  }
  const parsed = z.string().min(1).max(256).safeParse(password);
  if (!parsed.success) return { ok: false, error: "Wpisz hasło edycji." };
  const meta = await requestMeta();
  const ip = meta.ip ?? "nieznane";
  const database = db();
  const attempt = await reserveLoginAttempt(database, { ...meta, ip, role: "editor" }, "złe hasło edycji");
  if (!attempt.allowed) return { ok: false, error: LOCKED_MESSAGE };
  const [row] = await database.select({ hash: credentials.passwordHash, version: credentials.sessionVersion }).from(credentials).where(eq(credentials.role, "editor"));
  if (!(await verifyPassword(row?.hash, parsed.data)) || !row) {
    await sleep(failureDelayMs(attempt.failures));
    return { ok: false, error: "Nieprawidłowe hasło edycji." };
  }
  await markLoginSuccess(database, attempt.id, "editor");
  await logSecurity(database, { type: "logowanie", role: "editor", ...meta, details: { z: "podgląd" } });
  await destroySession();
  const id = await createSession("editor", meta, row.version);
  await saveEditorName(id, parsedName.data);
  return { ok: true };
}

const nameSchema = z
  .string()
  .trim()
  .min(2, "Wpisz imię (co najmniej 2 litery).")
  .max(40, "Imię może mieć najwyżej 40 znaków.")
  .regex(/^[\p{L}][\p{L} .'-]*$/u, "Imię może zawierać tylko litery, spacje, kropki i myślniki.");

/** Imię edytującego: zapisane w sesji (trafia do historii zmian) i w ciasteczku (podpowiedź przy kolejnej sesji). */
export async function setEditorNameAction(name: string): Promise<ActionResult> {
  const session = await getSession();
  if (!hasRole(session, "editor")) return { ok: false, error: "Brak uprawnień do edycji." };
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Nieprawidłowe imię." };
  await saveEditorName(session.id, parsed.data);
  return { ok: true };
}

async function saveEditorName(sessionId: string, name: string) {
  await db().update(sessions).set({ editorName: name }).where(eq(sessions.id, sessionId));
  (await cookies()).set(EDITOR_COOKIE, encodeURIComponent(name), {
    httpOnly: true,
    secure: isProduction() && process.env.E2E_INSECURE_COOKIE !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: 365 * 24 * 3600,
  });
}
