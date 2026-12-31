import { describe, expect, it } from "vitest";
import {
  ConfigError,
  currentTotp,
  decryptSecret,
  encryptionKeyFrom,
  encryptSecret,
  formatSecret,
  newTotpSecret,
  qrDataUrl,
  safeEqual,
  totpUri,
  verifyTotp,
} from "./totp";

describe("TOTP (2FA administratora)", () => {
  const secret = newTotpSecret();
  const now = Date.UTC(2026, 10, 7, 12, 0, 10);

  it("bieżący kod przechodzi, kod sprzed 30 s też (tolerancja zegara), sprzed 90 s już nie", () => {
    expect(verifyTotp(secret, currentTotp(secret, now), null, now).ok).toBe(true);
    expect(verifyTotp(secret, currentTotp(secret, now - 30_000), null, now).ok).toBe(true);
    expect(verifyTotp(secret, currentTotp(secret, now - 90_000), null, now).ok).toBe(false);
  });

  it("ten sam kod nie zadziała drugi raz", () => {
    const code = currentTotp(secret, now);
    const first = verifyTotp(secret, code, null, now);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(verifyTotp(secret, code, first.step, now).ok).toBe(false);
  });

  it("odrzuca śmieci i akceptuje kod ze spacją", () => {
    expect(verifyTotp(secret, "abc123", null, now).ok).toBe(false);
    const code = currentTotp(secret, now);
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, null, now).ok).toBe(true);
  });

  it("sekret jest szyfrowany (AES-256-GCM) i nie da się go odczytać innym kluczem", () => {
    const key = encryptionKeyFrom("x".repeat(40));
    const enc = encryptSecret(secret, key);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc, key)).toBe(secret);
    expect(() => decryptSecret(enc, encryptionKeyFrom("y".repeat(40)))).toThrow();
    expect(() => encryptionKeyFrom("za krótki")).toThrow(ConfigError);
  });

  it("adres otpauth:// i kod QR", async () => {
    expect(totpUri(secret)).toMatch(/^otpauth:\/\/totp\/.+secret=/);
    expect(await qrDataUrl(totpUri(secret))).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(formatSecret("ABCDEFGH")).toBe("ABCD EFGH");
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "b")).toBe(false);
  });
});
