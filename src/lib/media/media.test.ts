import { describe, expect, it } from "vitest";
import { diagnoseSupabaseConfig, localStorageDriver, verifyLocalUpload } from "@/lib/storage";
import { mediaPaths, sniff } from "./files";
import { cropStyle, fileUrl, isDocument } from "./model";
import { navigationLinks } from "./navigation";

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...Buffer.from(p)] : p)));

describe("rozpoznawanie typu pliku po pierwszych bajtach", () => {
  it("PDF, JPEG, WebP, PNG, HEIC; rozszerzenie nie ma znaczenia", () => {
    expect(sniff(bytes("%PDF-1.4\n"))).toBe("application/pdf");
    expect(sniff(bytes([0xff, 0xd8, 0xff, 0xe1]))).toBe("image/jpeg");
    expect(sniff(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(sniff(bytes([0x89], "PNG\r\n", [0x1a, 0x0a]))).toBe("image/png");
    expect(sniff(bytes([0, 0, 0, 24], "ftypheic", [0, 0]))).toBe("image/heic");
    expect(sniff(bytes("<html>"))).toBeNull();
    expect(sniff(bytes("RIFF", [0, 0, 0, 0], "WAVE"))).toBeNull();
  });
});

describe("ścieżki i adresy plików", () => {
  it("ścieżka wynika tylko z id i typu", () => {
    const id = "6f1c2b9e-1111-4222-8333-444455556666";
    expect(mediaPaths(id, "application/pdf", "image/webp")).toEqual({ main: `m/${id}/plik.pdf`, thumb: `m/${id}/miniatura.webp` });
    expect(mediaPaths(id, "image/jpeg", null)).toEqual({ main: `m/${id}/plik.jpg`, thumb: null });
  });
  it("PDF otwiera się na wskazanej stronie", () => {
    expect(fileUrl("x", 5)).toBe("/api/pliki/x/plik#page=5");
    expect(fileUrl("x")).toBe("/api/pliki/x/plik");
  });
  it("dokument = PDF albo rodzaj „dokument”", () => {
    expect(isDocument({ mimeType: "application/pdf", kind: "inne" })).toBe(true);
    expect(isDocument({ mimeType: "image/webp", kind: "dokument" })).toBe(true);
    expect(isDocument({ mimeType: "image/webp", kind: "portret" })).toBe(false);
  });
});

describe("przycięcie zdjęcia profilowego (tło CSS z miniatury)", () => {
  it("bez przycięcia — środek obrazu", () => {
    expect(cropStyle("a", null)).toMatchObject({ backgroundSize: "cover", backgroundPosition: "center" });
  });
  it("kwadrat w lewym górnym rogu połowy zdjęcia → 200% i pozycja 0%", () => {
    expect(cropStyle("a", { x: 0, y: 0, w: 0.5, h: 0.5 })).toMatchObject({ backgroundSize: "200.000% 200.000%", backgroundPosition: "0.000% 0.000%" });
  });
  it("prawy dolny róg → 100%; pełna szerokość → środek w poziomie", () => {
    expect(cropStyle("a", { x: 0.5, y: 0.75, w: 0.5, h: 0.25 }).backgroundPosition).toBe("100.000% 100.000%");
    expect(cropStyle("a", { x: 0, y: 0.2, w: 1, h: 0.6 }).backgroundPosition).toBe("50.000% 50.000%");
  });
});

describe("nawigacja do grobu", () => {
  it("iPhone → Apple Maps najpierw; Android/Windows → Google Maps", () => {
    const ios = navigationLinks(52.1, 21.2, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    expect(ios.primary.href).toBe("https://maps.apple.com/?daddr=52.1,21.2");
    const android = navigationLinks(52.1, 21.2, "Mozilla/5.0 (Linux; Android 15)");
    expect(android.primary.href).toBe("https://www.google.com/maps/dir/?api=1&destination=52.1,21.2");
    expect(android.secondary.label).toBe("Apple Maps");
  });
});

describe("magazyn lokalny: podpisany adres wgrywania", () => {
  it("podpis ważny tylko dla tej ścieżki i przed upływem czasu", async () => {
    const store = localStorageDriver("/tmp/nie-uzywany");
    const p = "m/6f1c2b9e-1111-4222-8333-444455556666/plik.webp";
    const url = new URL(await store.createUploadUrl(p), "http://x");
    const e = Number(url.searchParams.get("e"));
    const s = url.searchParams.get("s")!;
    expect(verifyLocalUpload(p, e, s)).toBe(true);
    expect(verifyLocalUpload(p.replace("plik.webp", "plik.pdf"), e, s)).toBe(false);
    expect(verifyLocalUpload(p, e + 1, s)).toBe(false);
    expect(verifyLocalUpload("../etc/passwd", e, s)).toBe(false);
    expect(verifyLocalUpload(p, Math.floor(Date.now() / 1000) - 10, s)).toBe(false);
  });
});

describe("sprawdzanie kluczy Supabase (komunikat dla właściciela)", () => {
  const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.podpis`;
  const url = "https://abcdefgh.supabase.co";
  it("dobre klucze: service_role z tego projektu albo sb_secret_", () => {
    expect(diagnoseSupabaseConfig(url, jwt({ role: "service_role", ref: "abcdefgh" }))).toBeNull();
    expect(diagnoseSupabaseConfig(url + "/rest/v1/", "sb_secret_xyz")).toBeNull();
  });
  it("typowe pomyłki", () => {
    expect(diagnoseSupabaseConfig(url, jwt({ role: "anon", ref: "abcdefgh" }))).toMatch(/klucz anon/);
    expect(diagnoseSupabaseConfig(url, jwt({ role: "service_role", ref: "innyproj" }))).toMatch(/innego projektu/);
    expect(diagnoseSupabaseConfig(url, "sb_publishable_abc")).toMatch(/Publishable/);
    expect(diagnoseSupabaseConfig(url, url)).toMatch(/adres zamiast klucza/);
    expect(diagnoseSupabaseConfig(url, "eyJhbGciOiJIUzI1")).toMatch(/niepełny/);
    expect(diagnoseSupabaseConfig("sb_secret_xyz", "sb_secret_xyz")).toMatch(/SUPABASE_URL ma zły format/);
  });
});
