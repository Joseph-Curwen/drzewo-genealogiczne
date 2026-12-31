import { describe, expect, it } from "vitest";
import { reportMail } from "./index";

const cfg = { from: "Drzewo <a@example.com>", to: "prowadzacy@example.com" };
const now = new Date("2026-12-29T11:05:00Z");

describe("zgłoszenie błędu lub uzupełnienia", () => {
  it("wiadomość: osoba, link, treść i podpis", () => {
    const mail = reportMail({ personName: "Jan Żółkiewski", personUrl: "https://x.example/drzewo?osoba=1", text: "  Urodził się w 1877, nie 1876.\r\nMam metrykę. ", reporter: "Ania", role: "viewer" }, now, cfg);
    expect(mail.to).toBe("prowadzacy@example.com");
    expect(mail.subject).toBe("Drzewo genealogiczne: uwaga do osoby — Jan Żółkiewski");
    expect(mail.text).toContain("Urodził się w 1877, nie 1876.\nMam metrykę.");
    expect(mail.text).toContain("https://x.example/drzewo?osoba=1");
    expect(mail.text).toContain("Zgłasza: Ania · hasło: podgląd · 29 grudnia 2026, 12:05");
    expect(mail.attachments).toEqual([]);
  });

  it("tekst od użytkownika nigdy nie staje się kodem HTML ani nagłówkiem", () => {
    const mail = reportMail({ personName: "Jan\r\nBcc: x@example.com", personUrl: "https://x.example/drzewo?osoba=1", text: '<img src=x onerror="alert(1)"> & reszta', reporter: "<b>Ktoś</b>\nDrugi wiersz", role: "editor" }, now, cfg);
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain("<img");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; reszta");
    expect(mail.text).toContain("Zgłasza: <b>Ktoś</b> Drugi wiersz · hasło: edycja");
  });

  it("bez podpisu i za długi tekst", () => {
    const mail = reportMail({ personName: "N.N.", personUrl: "u", text: "a".repeat(5000), reporter: null, role: "admin" }, now, cfg);
    expect(mail.text).toContain("Ktoś z rodziny (bez podpisu) · hasło: administrator");
    expect(mail.text.length).toBeLessThan(2400);
  });
});
