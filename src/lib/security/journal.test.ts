import { describe, expect, it } from "vitest";
import { countryName, describeEvent, describeLogin, describeUserAgent, journalTime, parseLoginFilter, parsePage } from "./journal";

describe("dziennik logowań — opisy", () => {
  it("urządzenie z nagłówka User-Agent", () => {
    expect(
      describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"),
    ).toBe("iPhone · Safari");
    expect(
      describeUserAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"),
    ).toBe("Android · Chrome");
    expect(
      describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0"),
    ).toBe("Windows · Edge");
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:132.0) Gecko/20100101 Firefox/132.0")).toBe("Mac · Firefox");
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0 Mobile/15E148 Safari/604.1")).toBe(
      "iPhone · Chrome",
    );
    expect(describeUserAgent("curl/8.5.0")).toBe("program automatyczny");
    expect(describeUserAgent(null)).toBe("nieznane urządzenie");
  });

  it("kraj po polsku", () => {
    expect(countryName("PL")).toBe("Polska");
    expect(countryName("de")).toBe("Niemcy");
    expect(countryName(null)).toBeNull();
    expect(countryName("XYZ")).toBeNull();
  });

  it("czas polski", () => {
    // 10 listopada 2026, 21:05 UTC = 22:05 w Warszawie (czas zimowy).
    expect(journalTime(new Date("2026-11-10T21:05:00Z"))).toMatch(/^10 lis 2026.*22:05$/);
  });

  it("próby logowania", () => {
    expect(describeLogin({ success: true, role: "viewer", reason: null })).toEqual({ title: "Podgląd", detail: null });
    expect(describeLogin({ success: true, role: "admin", reason: "konfiguracja" })).toEqual({ title: "Administrator", detail: "pierwsza konfiguracja 2FA" });
    expect(describeLogin({ success: false, role: null, reason: "złe hasło" })).toEqual({ title: "Nieudane", detail: "złe hasło" });
    expect(describeLogin({ success: false, role: "admin", reason: "limit" })).toEqual({
      title: "Zablokowane",
      detail: "za dużo nieudanych prób (administrator)",
    });
  });

  it("zdarzenia z dziennika bezpieczeństwa", () => {
    expect(describeEvent({ type: "zmiana_hasla", role: "admin", details: { rola: "editor" } })).toBe("Zmiana hasła: Edycja");
    expect(describeEvent({ type: "eksport", role: "admin", details: { format: "gedcom", osoby: 37 } })).toBe("Pobranie kopii GEDCOM (osoby: 37)");
    expect(describeEvent({ type: "kopia", role: "admin", details: { ok: true, osoby: 37 } })).toBe("Kopia zapasowa wysłana e-mailem (osoby: 37)");
    expect(describeEvent({ type: "kopia", role: "admin", details: { ok: false, kod: "invalid_api_key" } })).toBe(
      "Nieudana wysyłka kopii zapasowej (invalid_api_key)",
    );
    expect(describeEvent({ type: "tryb_odczytu", role: "admin", details: { wlaczony: true } })).toBe("Włączono tryb tylko do odczytu");
    expect(describeEvent({ type: "tryb_odczytu", role: "admin", details: { wlaczony: false } })).toBe("Wyłączono tryb tylko do odczytu");
    expect(describeEvent({ type: "wylogowanie", role: "viewer", details: null })).toBe("Wylogowanie: Podgląd");
  });

  it("parametry adresu", () => {
    expect(parseLoginFilter("nieudane")).toBe("nieudane");
    expect(parseLoginFilter("cokolwiek")).toBe("wszystkie");
    expect(parsePage("3")).toBe(3);
    expect(parsePage("-1")).toBe(1);
    expect(parsePage(undefined)).toBe(1);
  });
});
