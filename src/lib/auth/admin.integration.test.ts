/** Administrator + 2FA i zmiana haseł na prawdziwym Postgresie (TEST_DATABASE_URL). */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { credentials } from "@/lib/db/schema";
import { testDb } from "@/lib/db/test-utils";
import { adminState, changeRolePassword, confirmAdminSetup, setupProblems, startAdminSetup, verifyAdminLogin } from "./admin";
import { hashPassword, verifyPassword } from "./password";
import { currentTotp } from "./totp";

const url = process.env.TEST_DATABASE_URL;
const config = { setupCode: "kod-konfiguracji-testowy-1234", encryptionKey: "k".repeat(40) };
const ADMIN_PW = "zielony parasol nad starym młynem";

describe.skipIf(!url)("administrator i 2FA (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;
  beforeAll(() => {
    ({ db, end } = testDb());
  });
  beforeEach(async () => {
    await db.delete(credentials);
  });
  afterAll(async () => {
    await end?.();
  });

  async function setupAdmin(now: number) {
    const start = await startAdminSetup(db, config, { code: config.setupCode, password: ADMIN_PW, password2: ADMIN_PW });
    if (!start.ok) throw new Error(start.error);
    const confirm = await confirmAdminSetup(db, config, { code: config.setupCode, token: currentTotp(start.secret, now) }, now);
    expect(confirm.ok).toBe(true);
    return start.secret;
  }

  it("konfiguracja: zły kod konfiguracji jest odrzucany, dobry → hasło + 2FA", async () => {
    expect(await adminState(db)).toBe("brak");
    const bad = await startAdminSetup(db, config, { code: "zły", password: ADMIN_PW, password2: ADMIN_PW });
    expect(bad).toMatchObject({ ok: false, badCode: true });
    const now = Date.now();
    await setupAdmin(now);
    expect(await adminState(db)).toBe("gotowy");
    // Po skonfigurowaniu kod konfiguracji już nic nie daje.
    const again = await startAdminSetup(db, config, { code: config.setupCode, password: ADMIN_PW, password2: ADMIN_PW });
    expect(again).toMatchObject({ ok: false, error: "Administrator jest już skonfigurowany." });
  });

  it("komunikat mówi, której zmiennej brakuje, a która jest za krótka (bez wartości)", () => {
    const p = setupProblems({ setupCode: undefined, encryptionKey: "krótki-klucz" });
    expect(p[0]).toMatch(/APP_ENCRYPTION_KEY: za krótka — ma 12 znaków/);
    expect(p[1]).toMatch(/ADMIN_SETUP_CODE: strona jej nie widzi/);
    expect(p.join(" ")).not.toContain("krótki-klucz");
    expect(setupProblems(config)).toEqual([]);
  });

  it("bez ADMIN_SETUP_CODE konfiguracja jest niedostępna", async () => {
    const res = await startAdminSetup(
      db,
      { setupCode: undefined, encryptionKey: config.encryptionKey },
      { code: "", password: ADMIN_PW, password2: ADMIN_PW },
    );
    expect(res.ok).toBe(false);
  });

  it("logowanie wymaga hasła i bieżącego kodu; ten sam kod nie zadziała drugi raz", async () => {
    const t0 = Date.now() - 120_000;
    const secret = await setupAdmin(t0);
    const now = Date.now();
    const code = currentTotp(secret, now);
    expect(await verifyAdminLogin(db, config.encryptionKey, { password: "złe hasło", token: code }, now)).toBe(false);
    expect(await verifyAdminLogin(db, config.encryptionKey, { password: ADMIN_PW, token: "000000" }, now)).toBe(false);
    expect(await verifyAdminLogin(db, config.encryptionKey, { password: ADMIN_PW, token: code }, now)).toBe(true);
    expect(await verifyAdminLogin(db, config.encryptionKey, { password: ADMIN_PW, token: code }, now)).toBe(false);
  });

  it("niedokończona konfiguracja (bez potwierdzenia kodu) nie pozwala się zalogować", async () => {
    const start = await startAdminSetup(db, config, { code: config.setupCode, password: ADMIN_PW, password2: ADMIN_PW });
    expect(start.ok).toBe(true);
    expect(await adminState(db)).toBe("niedokonczony");
    if (!start.ok) return;
    expect(await verifyAdminLogin(db, config.encryptionKey, { password: ADMIN_PW, token: currentTotp(start.secret) })).toBe(false);
  });

  it("zmiana hasła roli: nowe działa, stare nie, sesje unieważnione; to samo hasło dla dwóch ról odrzucone", async () => {
    await db.insert(credentials).values([
      { role: "viewer", passwordHash: await hashPassword("stare hasło podglądu rodziny") },
      { role: "editor", passwordHash: await hashPassword("hasło edycji dla rodziny 2026") },
    ]);
    const NEW = "wiosenny deszcz nad Wisłą o świcie";
    const res = await changeRolePassword(db, "viewer", { password: NEW, password2: NEW });
    expect(res.ok).toBe(true);
    const [v] = await db.select().from(credentials).where(eq(credentials.role, "viewer"));
    expect(v!.sessionVersion).toBe(2);
    expect(await verifyPassword(v!.passwordHash, NEW)).toBe(true);
    expect(await verifyPassword(v!.passwordHash, "stare hasło podglądu rodziny")).toBe(false);

    const dup = await changeRolePassword(db, "editor", { password: NEW, password2: NEW });
    expect(dup).toMatchObject({ ok: false });
    const short = await changeRolePassword(db, "viewer", { password: "krótkie", password2: "krótkie" });
    expect(short).toMatchObject({ ok: false, error: "Hasło musi mieć co najmniej 8 znaków." });
    // Hasło edycji nie ma wymagań co do długości.
    expect(await changeRolePassword(db, "editor", { password: "abc", password2: "abc" })).toMatchObject({ ok: true });
  });
});
