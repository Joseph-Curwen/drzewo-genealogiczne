import { describe, expect, it } from "vitest";
import { MailError, sendMail, type Mail } from "./resend";

const mail: Mail = {
  from: "Drzewo genealogiczne <onboarding@resend.dev>",
  to: "prowadzacy@example.com",
  subject: "Kopia",
  text: "tekst",
  html: "<p>tekst</p>",
  attachments: [{ filename: "drzewo.json", content: Buffer.from('{"ż":1}', "utf8") }],
};

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit }[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

describe("Resend — wysyłka kopii", () => {
  it("wysyła JSON z załącznikami w base64 i kluczem w nagłówku", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    const res = await sendMail(mail, { apiKey: "re_test", apiUrl: "http://atrapa/", fetchImpl: fakeFetch(200, { id: "abc" }, seen) });
    expect(res).toEqual({ id: "abc" });
    expect(seen[0]!.url).toBe("http://atrapa/emails");
    expect((seen[0]!.init!.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    const body = JSON.parse(String(seen[0]!.init!.body));
    expect(body.to).toEqual(["prowadzacy@example.com"]);
    expect(body.attachments[0].filename).toBe("drzewo.json");
    expect(Buffer.from(body.attachments[0].content, "base64").toString("utf8")).toBe('{"ż":1}');
  });

  it("darmowe konto bez domeny: zrozumiały komunikat o adresie konta Resend", async () => {
    const err = await sendMail(mail, {
      apiKey: "re_test",
      fetchImpl: fakeFetch(403, {
        statusCode: 403,
        name: "validation_error",
        message: "You can only send testing emails to your own email address (ktos@example.com). To send emails to other recipients, please verify a domain.",
      }),
    }).catch((e) => e);
    expect(err).toBeInstanceOf(MailError);
    expect(err.message).toContain("ADMIN_EMAIL");
    expect(err.code).toBe("validation_error");
  });

  it("zły klucz, limit, brak połączenia, za duży załącznik", async () => {
    const bad = await sendMail(mail, { apiKey: "x", fetchImpl: fakeFetch(403, { name: "invalid_api_key", message: "API key is invalid" }) }).catch((e) => e);
    expect(bad.message).toContain("RESEND_API_KEY");
    const limit = await sendMail(mail, { apiKey: "x", fetchImpl: fakeFetch(429, { name: "rate_limit_exceeded", message: "Too many requests" }) }).catch((e) => e);
    expect(limit.message).toContain("limit");
    const offline = await sendMail(mail, {
      apiKey: "x",
      fetchImpl: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    }).catch((e) => e);
    expect(offline.code).toBe("network");
    const huge = await sendMail(
      { ...mail, attachments: [{ filename: "duzy.json", content: Buffer.alloc(30 * 1024 * 1024) }] },
      { apiKey: "x", fetchImpl: fakeFetch(200, { id: "nie" }) },
    ).catch((e) => e);
    expect(huge.code).toBe("too_large");
  });
});
