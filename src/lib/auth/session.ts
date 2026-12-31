import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { credentials, sessions, type Role } from "@/lib/db/schema";
import { isProduction } from "@/lib/env";

export const SESSION_COOKIE = "drzewo_sesja";

/** Czas życia sesji wg roli (sekundy). */
export const SESSION_TTL_SECONDS: Record<Role, number> = {
  viewer: 90 * 24 * 3600,
  editor: 90 * 24 * 3600,
  admin: 12 * 3600,
};

export const ROLE_LABEL: Record<Role, string> = {
  viewer: "podgląd",
  editor: "edycja",
  admin: "administrator",
};

export type SessionInfo = {
  id: string;
  role: Role;
  editorName: string | null;
  expiresAt: Date;
};

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(maxAge: number) {
  const insecure = process.env.E2E_INSECURE_COOKIE === "1";
  return {
    httpOnly: true,
    secure: isProduction() && !insecure,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export type RequestMeta = { ip: string | null; userAgent: string | null; country: string | null };

export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = h.get("x-real-ip") ?? (forwarded ? forwarded.split(",")[0]!.trim() : null);
  return {
    ip,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    country: h.get("x-vercel-ip-country") ?? null,
  };
}

/** Wersja sesji roli — czytana PRZED sprawdzeniem hasła, żeby logowanie starym hasłem nie przetrwało zmiany hasła w tej samej chwili. */
export async function credentialVersion(role: Role): Promise<number> {
  const [cred] = await db().select({ v: credentials.sessionVersion }).from(credentials).where(eq(credentials.role, role));
  return cred?.v ?? 0;
}

/** Tworzy sesję w bazie i ustawia ciasteczko (surowy token tylko w ciasteczku). Zwraca identyfikator sesji (hash tokenu). */
export async function createSession(role: Role, meta: RequestMeta, sessionVersion: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const ttl = SESSION_TTL_SECONDS[role];
  const expiresAt = new Date(Date.now() + ttl * 1000);
  await db().insert(sessions).values({
    id: hashToken(token),
    role,
    sessionVersion,
    expiresAt,
    ip: meta.ip,
    userAgent: meta.userAgent,
    country: meta.country,
  });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(ttl));
  return hashToken(token);
}

/** Sprawdza sesję z ciasteczka. Wynik jest buforowany w obrębie jednego żądania. */
export const getSession = cache(async (): Promise<SessionInfo | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length < 20) return null;
  const id = hashToken(token);
  const now = new Date();
  const rows = await db()
    .select({
      id: sessions.id,
      role: sessions.role,
      editorName: sessions.editorName,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      sessionVersion: sessions.sessionVersion,
      currentVersion: credentials.sessionVersion,
    })
    .from(sessions)
    .innerJoin(credentials, eq(credentials.role, sessions.role))
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)));
  const row = rows[0];
  if (!row || row.sessionVersion !== row.currentVersion) return null;
  // Odświeżaj „ostatnio widziano” najwyżej raz na 5 minut, żeby nie pisać przy każdym żądaniu.
  if (now.getTime() - row.lastSeenAt.getTime() > 5 * 60_000) {
    void db().update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id)).catch(() => {});
  }
  return { id: row.id, role: row.role, editorName: row.editorName, expiresAt: row.expiresAt };
});

/** Unieważnia bieżącą sesję i usuwa ciasteczko. */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await db().update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, hashToken(token)));
  }
  store.set(SESSION_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
}

/** Unieważnia wszystkie sesje roli (np. po zmianie hasła). */
export async function revokeRoleSessions(role: Role): Promise<void> {
  await db()
    .update(credentials)
    .set({ sessionVersion: sql`${credentials.sessionVersion} + 1`, updatedAt: new Date() })
    .where(eq(credentials.role, role));
}

export const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };

export function hasRole(session: SessionInfo | null, required: Role): session is SessionInfo {
  return !!session && ROLE_RANK[session.role] >= ROLE_RANK[required];
}

/**
 * Pierwsza linia KAŻDEJ strony w `(app)`, przed jakimkolwiek zapytaniem o dane. Sprawdzenie w samym layoucie nie chroni:
 * Next.js renderuje stronę niezależnie od layoutu, więc dane trafiały do odpowiedzi mimo przekierowania (audyt E8, W1).
 */
export async function requirePage(role: Role): Promise<SessionInfo> {
  const session = await getSession();
  if (hasRole(session, role)) return session;
  redirect(role === "admin" ? "/logowanie/admin" : session ? "/drzewo" : "/logowanie");
}

/**
 * Token CSRF powiązany z sesją (wysyłany w nagłówku `x-csrf-token` przy zapisach przez API).
 * Liczony z identyfikatora sesji, więc nie wymaga osobnego sekretu ani przechowywania.
 */
export function csrfToken(session: Pick<SessionInfo, "id">): string {
  return createHash("sha256").update(`csrf:${session.id}`).digest("base64url").slice(0, 32);
}
