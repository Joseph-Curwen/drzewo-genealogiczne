/**
 * Testy integracyjne na prawdziwym Postgresie (TEST_DATABASE_URL).
 * Lokalnie: TEST_DATABASE_URL=postgresql://postgres@localhost:54329/drzewo_test pnpm test
 * Gdy zmiennej brak — testy są pomijane.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/lib/db";
import { credentials, loginAttempts, sessions } from "@/lib/db/schema";
import { hashPassword } from "./password";
import { MAX_ADMIN_FAILURES, MAX_FAILURES_PER_IP, markLoginSuccess, releaseLoginAttempt, reserveLoginAttempt } from "./rate-limit";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("baza: hasła, sesje, limity", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(async () => {
    const created = createDb(url!);
    db = created.db;
    end = () => created.sql.end();
  });

  beforeEach(async () => {
    await db.delete(sessions);
    await db.delete(loginAttempts);
    await db.delete(credentials);
  });

  afterAll(async () => {
    await end?.();
  });

  it("RLS jest włączone na wszystkich tabelach", async () => {
    const rows = await db.execute<{ relname: string; relrowsecurity: boolean }>(
      sql`select relname, relrowsecurity from pg_class where relname in ('credentials','sessions','login_attempts')`,
    );
    expect(rows.length).toBe(3);
    for (const r of rows) expect(r.relrowsecurity).toBe(true);
  });

  it("zmiana hasła podnosi session_version, więc stare sesje przestają pasować", async () => {
    await db.insert(credentials).values({ role: "viewer", passwordHash: await hashPassword("pierwsze hasło rodziny") });
    const [before] = await db.select().from(credentials).where(eq(credentials.role, "viewer"));
    await db.insert(sessions).values({
      id: "a".repeat(64),
      role: "viewer",
      sessionVersion: before!.sessionVersion,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await db
      .update(credentials)
      .set({ sessionVersion: sql`${credentials.sessionVersion} + 1` })
      .where(eq(credentials.role, "viewer"));
    const [after] = await db.select().from(credentials).where(eq(credentials.role, "viewer"));
    const [s] = await db.select().from(sessions);
    expect(after!.sessionVersion).toBe(before!.sessionVersion + 1);
    expect(s!.sessionVersion).not.toBe(after!.sessionVersion);
  });

  describe("limit prób logowania", () => {
    beforeEach(async () => {
      await db.delete(loginAttempts);
    });
    const attempt = (ip: string, role: "admin" | null = null) => reserveLoginAttempt(db, { ip, role, userAgent: null, country: null }, "złe hasło");

    it("100 równoczesnych prób z jednego adresu: sprawdzone zostanie najwyżej 5", async () => {
      const all = await Promise.all(Array.from({ length: 100 }, () => attempt("203.0.113.7")));
      expect(all.filter((r) => r.allowed)).toHaveLength(MAX_FAILURES_PER_IP);
      expect((await db.select().from(loginAttempts)).filter((r) => r.reason === "limit")).toHaveLength(1);
    });

    it("jeden adres nie zablokuje rodziny ani administratora", async () => {
      for (let i = 0; i < 80; i++) await attempt("203.0.113.7", i % 2 ? "admin" : null);
      expect((await attempt("198.51.100.1")).allowed).toBe(true);
      expect((await attempt("198.51.100.1", "admin")).allowed).toBe(true);
    });

    it("bezpiecznik administratora liczy próby ze wszystkich adresów", async () => {
      for (let i = 0; i < MAX_ADMIN_FAILURES; i++) expect((await attempt(`198.51.100.${i}`, "admin")).allowed).toBe(true);
      expect((await attempt("198.51.100.99", "admin")).allowed).toBe(false);
      expect((await attempt("198.51.100.99")).allowed).toBe(true);
    });

    it("udane i wycofane próby się nie liczą", async () => {
      for (let i = 0; i < 12; i++) {
        const r = await attempt("203.0.113.8");
        if (!r.allowed) throw new Error("zablokowane");
        await (i % 2 ? markLoginSuccess(db, r.id, "viewer") : releaseLoginAttempt(db, r.id));
      }
    });
  });
});
