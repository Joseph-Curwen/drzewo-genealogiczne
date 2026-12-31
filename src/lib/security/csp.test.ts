import { describe, expect, it } from "vitest";
import { buildCsp, generateNonce, storageOrigin } from "./csp";

describe("CSP", () => {
  it("produkcja: nonce + strict-dynamic, bez unsafe-eval, frame-ancestors none", () => {
    const csp = buildCsp("abc123", false);
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("dev: dopuszcza unsafe-eval tylko dla skryptów", () => {
    const csp = buildCsp("n", true);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("nonce jest losowy i w base64", () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it("magazyn plików Supabase: tylko pochodzenie https w img-src i connect-src", () => {
    expect(storageOrigin("https://abcd.supabase.co/")).toBe("https://abcd.supabase.co");
    expect(storageOrigin("http://abcd.supabase.co")).toBeNull();
    expect(storageOrigin("nie-adres")).toBeNull();
    expect(storageOrigin(undefined)).toBeNull();
    const csp = buildCsp("n", false, "https://abcd.supabase.co");
    expect(csp).toContain("connect-src 'self' https://abcd.supabase.co");
    expect(csp).toMatch(/img-src [^;]*https:\/\/abcd\.supabase\.co/);
    expect(buildCsp("n", false)).toContain("connect-src 'self';");
    expect(csp).toContain("upgrade-insecure-requests");
    // Atrapa magazynu w testach e2e (http://127.0.0.1) — bez wymuszania https.
    expect(storageOrigin("http://127.0.0.1:54400")).toBe("http://127.0.0.1:54400");
    expect(buildCsp("n", false, "http://127.0.0.1:54400")).not.toContain("upgrade-insecure-requests");
  });
});
