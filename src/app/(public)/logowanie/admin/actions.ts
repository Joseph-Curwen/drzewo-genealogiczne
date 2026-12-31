"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmAdminSetup, startAdminSetup, verifyAdminLogin } from "@/lib/auth/admin";
import { failureDelayMs, LOCKED_MESSAGE, markLoginSuccess, releaseLoginAttempt, reserveLoginAttempt } from "@/lib/auth/rate-limit";
import { logSecurity } from "@/lib/auth/security-log";
import { createSession, credentialVersion, requestMeta } from "@/lib/auth/session";
import { formatSecret, qrDataUrl, totpUri } from "@/lib/auth/totp";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sleep } from "../shared";

async function reserve(reason: string) {
  const meta = await requestMeta();
  const database = db();
  return { meta, database, attempt: await reserveLoginAttempt(database, { ...meta, ip: meta.ip ?? "nieznane", role: "admin" }, reason) };
}

function setupConfig() {
  const e = env();
  return { setupCode: e.ADMIN_SETUP_CODE, encryptionKey: e.APP_ENCRYPTION_KEY };
}

// ─────────────── logowanie ───────────────

export type AdminLoginState = { error?: string; locked?: boolean };

const loginSchema = z.object({
  password: z.string().min(1, "Wpisz hasło.").max(256),
  token: z.string().trim().min(1, "Wpisz 6-cyfrowy kod z aplikacji.").max(12),
});

export async function adminLoginAction(_prev: AdminLoginState, formData: FormData): Promise<AdminLoginState> {
  const parsed = loginSchema.safeParse({ password: formData.get("password"), token: formData.get("token") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };
  const { meta, database, attempt } = await reserve("złe hasło lub kod");
  if (!attempt.allowed) return { locked: true, error: LOCKED_MESSAGE };
  const version = await credentialVersion("admin");
  const ok = await verifyAdminLogin(database, env().APP_ENCRYPTION_KEY, parsed.data);
  if (!ok) {
    await sleep(failureDelayMs(attempt.failures));
    return { error: "Nieprawidłowe hasło lub kod z aplikacji." };
  }
  await markLoginSuccess(database, attempt.id, "admin");
  await logSecurity(database, { type: "logowanie", role: "admin", ...meta });
  await createSession("admin", meta, version);
  redirect("/admin");
}

// ─────────────── pierwsza konfiguracja ───────────────

export type AdminSetupState =
  | { step: "start"; error?: string; locked?: boolean }
  | { step: "qr"; code: string; qr: string; secret: string; error?: string };

const startSchema = z.object({
  code: z.string().trim().min(1, "Wpisz kod konfiguracji.").max(200),
  password: z.string().max(256),
  password2: z.string().max(256),
});

const confirmSchema = z.object({
  code: z.string().trim().min(1).max(200),
  token: z.string().trim().min(1, "Wpisz 6-cyfrowy kod z aplikacji.").max(12),
});

export async function adminSetupAction(prev: AdminSetupState, formData: FormData): Promise<AdminSetupState> {
  if (prev.step === "start") {
    const parsed = startSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { step: "start", error: parsed.error.issues[0]?.message };
    const { database, attempt } = await reserve("zły kod konfiguracji");
    if (!attempt.allowed) return { step: "start", locked: true, error: LOCKED_MESSAGE };
    const res = await startAdminSetup(database, setupConfig(), parsed.data);
    if (!res.ok) {
      if (res.badCode) await sleep(failureDelayMs(attempt.failures));
      else await releaseLoginAttempt(database, attempt.id);
      return { step: "start", error: res.error };
    }
    await releaseLoginAttempt(database, attempt.id);
    const uri = totpUri(res.secret);
    return { step: "qr", code: parsed.data.code, qr: await qrDataUrl(uri), secret: formatSecret(res.secret) };
  }

  const parsed = confirmSchema.safeParse({ code: prev.code, token: formData.get("token") });
  if (!parsed.success) return { ...prev, error: parsed.error.issues[0]?.message };
  const { meta, database, attempt } = await reserve("zły kod (konfiguracja)");
  if (!attempt.allowed) return { step: "start", locked: true, error: LOCKED_MESSAGE };
  const version = await credentialVersion("admin");
  const res = await confirmAdminSetup(database, setupConfig(), parsed.data);
  if (!res.ok) {
    await sleep(failureDelayMs(attempt.failures));
    return { ...prev, error: res.error };
  }
  await markLoginSuccess(database, attempt.id, "admin", "konfiguracja");
  await logSecurity(database, { type: "konfiguracja_2fa", role: "admin", ...meta });
  await createSession("admin", meta, version);
  redirect("/admin?skonfigurowano=1");
}
