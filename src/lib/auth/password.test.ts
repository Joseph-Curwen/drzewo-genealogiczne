import { describe, expect, it } from "vitest";
import { hashPassword, validateNewPassword, verifyPassword } from "./password";

describe("hasła (argon2id)", () => {
  it("hash jest w formacie argon2id i weryfikuje się poprawnie", async () => {
    const h = await hashPassword("zielona łąka nad rzeką 1923");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "zielona łąka nad rzeką 1923")).toBe(true);
    expect(await verifyPassword(h, "zielona łąka nad rzeką 1924")).toBe(false);
  });

  it("brak hasha (rola bez hasła) zawsze daje false, bez wyjątku", async () => {
    expect(await verifyPassword(null, "cokolwiek")).toBe(false);
    expect(await verifyPassword("to nie jest hash", "cokolwiek")).toBe(false);
  });

  it("podgląd i administrator: min. 8 znaków; edycja: bez wymagań", () => {
    expect(validateNewPassword("krótkie", "viewer")).toMatch(/8 znaków/);
    expect(validateNewPassword("osiem888", "viewer")).toBeNull();
    expect(validateNewPassword("1234567", "admin")).toMatch(/8 znaków/);
    expect(validateNewPassword("a", "editor")).toBeNull();
    expect(validateNewPassword("", "editor")).toMatch(/Wpisz hasło/);
  });
});
