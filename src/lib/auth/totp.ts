import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";

/*
  2FA administratora: TOTP (Google Authenticator, Authy, Microsoft Authenticator…), 6 cyfr, 30 s.
  Sekret w bazie wyłącznie zaszyfrowany AES-256-GCM kluczem wyliczonym z APP_ENCRYPTION_KEY.
*/

export const TOTP_ISSUER = "Drzewo genealogiczne";
const PERIOD = 30;

export class ConfigError extends Error {}

export function encryptionKeyFrom(raw: string | undefined): Buffer {
  if (!raw || raw.length < 32) {
    throw new ConfigError(
      "Brak zmiennej APP_ENCRYPTION_KEY (min. 32 znaki) w ustawieniach Vercel — opis w README.md.",
    );
  }
  return createHash("sha256").update(raw, "utf8").digest();
}

/** Format: v1.<iv>.<tag>.<szyfrogram> (base64url). */
export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, key: Buffer): string {
  const [v, iv, tag, enc] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !enc) throw new Error("Nieznany format zaszyfrowanego sekretu");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(enc, "base64url")), decipher.final()]).toString("utf8");
}

export function newTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

function totp(secretBase32: string): TOTP {
  return new TOTP({
    issuer: TOTP_ISSUER,
    label: "administrator",
    algorithm: "SHA1",
    digits: 6,
    period: PERIOD,
    secret: Secret.fromBase32(secretBase32),
  });
}

export function totpUri(secretBase32: string): string {
  return totp(secretBase32).toString();
}

export function currentTotp(secretBase32: string, at = Date.now()): string {
  return totp(secretBase32).generate({ timestamp: at });
}

/** Sekret pogrupowany po 4 znaki — do ręcznego wpisania w aplikacji. */
export function formatSecret(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, "$1 ").trim();
}

/**
 * Sprawdza kod (tolerancja ±1 okno, czyli ±30 s). Odrzuca kod z kroku ≤ ostatnio użytego (ochrona przed powtórzeniem).
 * Zwraca numer kroku do zapisania jako `totp_last_step`.
 */
export function verifyTotp(
  secretBase32: string,
  token: string,
  lastStep: number | null,
  at = Date.now(),
): { ok: true; step: number } | { ok: false } {
  const clean = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return { ok: false };
  const delta = totp(secretBase32).validate({ token: clean, timestamp: at, window: 1 });
  if (delta === null) return { ok: false };
  const step = Math.floor(at / 1000 / PERIOD) + delta;
  if (lastStep !== null && step <= lastStep) return { ok: false };
  return { ok: true, step };
}

export async function qrDataUrl(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Porównanie w stałym czasie (np. kodu konfiguracji). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}
