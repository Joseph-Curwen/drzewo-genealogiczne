/** Kopia zapasowa e-mailem (E7) na prawdziwym Postgresie: pliki = eksport JSON + GEDCOM, zabezpieczenie przed podwójnym kliknięciem. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { securityLog } from "@/lib/db/schema";
import { testDb } from "@/lib/db/test-utils";
import { exportJsonText, exportPackage } from "@/lib/export/package";
import { seedDatabase } from "@/lib/seed";
import { backupMail, buildBackup, sendBackup, sessionTag, type BackupConfig } from ".";

const url = process.env.TEST_DATABASE_URL;
const config: BackupConfig = { apiKey: "re_test", to: "prowadzacy@example.com", from: "Drzewo <onboarding@resend.dev>", apiUrl: "http://atrapa" };

describe.skipIf(!url)("kopia zapasowa na e-mail (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;
  beforeAll(async () => {
    ({ db, end } = testDb());
    await seedDatabase(db);
  });
  afterAll(async () => {
    await end?.();
  });

  it("załączniki: ten sam JSON co eksport i GEDCOM z BOM; treść bez danych osób", async () => {
    const now = new Date("2026-11-10T21:05:00Z");
    const content = await buildBackup(db, now);
    expect(content.persons).toBe(37);
    expect(content.attachments.map((a) => a.filename)).toEqual(["drzewo-2026-11-10.json", "drzewo-2026-11-10.ged"]);
    expect(content.attachments[0]!.content.toString("utf8")).toBe(exportJsonText(await exportPackage(db, now)));
    const ged = content.attachments[1]!.content;
    expect([...ged.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(ged.toString("utf8")).toContain("1 NAME Antoni Józef /Żółkiewski/");
    const mail = backupMail(content, now, config);
    expect(mail.subject).toContain("10 listopada 2026, 22:05");
    expect(mail.text).toContain("37 osób");
    expect(mail.text).not.toContain("Żółkiewski");
  });

  it("wysyła przez Resend, a drugą kopię w ciągu minuty po udanej odrzuca", async () => {
    const now = new Date(Date.now() + 30 * 86400_000);
    const sent: unknown[] = [];
    const fetchImpl = (async (_u: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init!.body)));
      return new Response(JSON.stringify({ id: "wiadomosc-1" }), { status: 200 });
    }) as typeof fetch;
    const sessionId = "a".repeat(64);
    const res = await sendBackup(db, { now, config, fetchImpl, sessionId });
    expect(res).toMatchObject({ ok: true, to: "prowadzacy@example.com", persons: 37, id: "wiadomosc-1" });
    expect(sent).toHaveLength(1);
    // Wpis robi akcja serwera — tu wstawiamy go sami z tą samą chwilą.
    await db.insert(securityLog).values({ type: "kopia", role: "admin", at: now, details: { ok: true, sesja: sessionTag(sessionId) } });
    const again = await sendBackup(db, { now: new Date(now.getTime() + 20_000), config, fetchImpl, sessionId });
    expect(again).toMatchObject({ ok: false, code: "cooldown" });
    // Inna sesja (inne urządzenie) — wolno; ta sama po minucie — też.
    const otherSession = await sendBackup(db, { now: new Date(now.getTime() + 20_000), config, fetchImpl, sessionId: "b".repeat(64) });
    expect(otherSession.ok).toBe(true);
    const later = await sendBackup(db, { now: new Date(now.getTime() + 120_000), config, fetchImpl, sessionId });
    expect(later.ok).toBe(true);
    expect(sent).toHaveLength(3);
  });

  it("bez konfiguracji: lista brakujących zmiennych", async () => {
    const saved = { key: process.env.RESEND_API_KEY, mail: process.env.ADMIN_EMAIL };
    delete process.env.RESEND_API_KEY;
    process.env.ADMIN_EMAIL = "prowadzacy@example.com";
    try {
      const res = await sendBackup(db);
      expect(res).toMatchObject({ ok: false, code: "config" });
      expect(!res.ok && res.error).toContain("RESEND_API_KEY");
      expect(!res.ok && res.error).not.toContain("ADMIN_EMAIL");
    } finally {
      if (saved.key === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = saved.key;
      if (saved.mail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = saved.mail;
    }
  });
});
