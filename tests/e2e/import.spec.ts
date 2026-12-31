import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { resetStatement, sampleId, seedStatements } from "../../src/lib/seed";
import { adminSession, e2eSql } from "./helpers";

/*
  E5 — import i eksport w panelu administratora: pobranie kopii JSON i GEDCOM (wpis w dzienniku bezpieczeństwa),
  podgląd importu GEDCOM w stylu MyHeritage z dopasowaniem do osób z drzewa i zmianą decyzji, import JSON jako jedna
  zmiana i jej cofnięcie. Logowanie administratora (hasło + 2FA) sprawdza admin.spec — tu sesja administratora
  jest zakładana wprost w bazie.
*/

test.afterEach(async () => {
  const sql = e2eSql();
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  await sql.end();
});


test("eksport JSON i GEDCOM z panelu administratora", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Import i eksport danych" })).toBeVisible();

  const [json] = await Promise.all([page.waitForEvent("download"), page.getByTestId("eksport-json").click()]);
  expect(json.suggestedFilename()).toMatch(/^drzewo-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await readFile((await json.path())!, "utf8"));
  expect(data.format).toBe("drzewo-genealogiczne");
  expect(data.persons).toHaveLength(37);
  expect(data.persons.find((p: { id: string }) => p.id === sampleId("p01")).surname).toBe("Żółkiewski");

  const [ged] = await Promise.all([page.waitForEvent("download"), page.getByTestId("eksport-gedcom").click()]);
  expect(ged.suggestedFilename()).toMatch(/\.ged$/);
  const bytes = await readFile((await ged.path())!);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.toString("utf8");
  expect(text).toContain("1 CHAR UTF-8");
  expect(text).toContain("1 NAME Antoni Józef /Żółkiewski/");

  const sql = e2eSql();
  const log = await sql<{ format: string }[]>`select details->>'format' as format from security_log where type = 'eksport' order by id desc limit 2`;
  await sql.end();
  expect(log.map((l) => l.format).sort()).toEqual(["gedcom", "json"]);

  // Podgląd i edycja nie mają dostępu do eksportu.
  const anon = await page.context().browser()!.newContext();
  const res = await anon.request.get(`${baseURL}/api/eksport/json`);
  expect(res.status()).toBe(401);
  await anon.close();
});

test("podgląd importu GEDCOM: osoby już w drzewie rozpoznane, zmiana decyzji przelicza podgląd", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin/import");
  await page.getByLabel(/Plik GEDCOM/).setInputFiles(path.resolve("tests/fixtures/przyklad-myheritage.ged"));
  await expect(page.getByRole("heading", { name: "Podgląd importu" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/GEDCOM 5\.5\.1 · kodowanie UTF-8 · MyHeritage Family Tree Builder/)).toBeVisible();
  const summary = page.getByTestId("podsumowanie");
  const newCount = async () => Number(await summary.locator("div", { hasText: "Nowe osoby" }).locator("dd").first().textContent());
  // Fikcyjna rodzina jest już w bazie — większość osób rozpoznana (imię, nazwisko, lata, krewni).
  expect(await newCount()).toBeLessThan(5);
  await page.getByText(/^Rozpoznane — już są w drzewie/).click();
  const rows = page.getByTestId("dopasowanie");
  expect(await rows.count()).toBeGreaterThan(30);
  const antoni = rows.filter({ hasText: "Antoni Józef Żółkiewski" }).first();
  await expect(antoni).toContainText("prawdopodobne");
  const before = await newCount();
  await antoni.getByRole("combobox").selectOption("");
  await expect.poll(newCount, { timeout: 20_000 }).toBe(before + 1);
  await expect(rows.filter({ hasText: "Antoni Józef Żółkiewski" }).first()).toContainText("wybrano: nowa osoba");
  await expect(page.getByTestId("ostrzezenia-importu")).toContainText("Możliwy duplikat: Antoni Józef Żółkiewski");
  // Anuluj — nic nie zapisano.
  await page.getByRole("button", { name: "Anuluj" }).click();
  await expect(page.getByRole("heading", { name: "Podgląd importu" })).toHaveCount(0);
  const sql = e2eSql();
  const [n] = await sql<{ n: number }[]>`select count(*)::int as n from persons`;
  await sql.end();
  expect(n!.n).toBe(37);
});

test("import JSON (nowe dziecko istniejącej pary) i cofnięcie importu", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin/import");
  const file = {
    persons: [{ key: "feliks", givenNames: ["Feliks"], surname: "Żółkiewski", sex: "M", events: [{ type: "urodzenie", date: "ok 1878" }] }],
    unions: [{ key: "u", a: sampleId("p01"), b: sampleId("p02"), children: [{ child: "feliks" }] }],
  };
  await page.getByLabel(/Plik GEDCOM/).setInputFiles({ name: "notatki.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.getByRole("heading", { name: "Podgląd importu" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("podsumowanie")).toContainText("Nowe osoby1");
  await page.getByRole("button", { name: "Importuj" }).click();
  const result = page.getByTestId("wynik-importu");
  await expect(result).toContainText("Zaimportowano: 1 nową osobę, 0 związków");

  const sql = e2eSql();
  const count = async () => (await sql<{ n: number }[]>`select count(*)::int as n from persons where 'Feliks' = any(given_names)`)[0]!.n;
  expect(await count()).toBe(1);
  await result.getByRole("button", { name: "Cofnij import" }).click();
  await expect(result).toContainText("Import cofnięty");
  expect(await count()).toBe(0);
  await sql.end();

  // Błędny plik: komunikat zamiast podglądu.
  await page.getByLabel(/Plik GEDCOM/).setInputFiles({ name: "zly.json", mimeType: "application/json", buffer: Buffer.from('{"persons":[{"key":"x","imie":"Jan"}]}') });
  await expect(page.getByTestId("bledy-importu")).toContainText("nieznane pole: imie");
  await expect(page.getByRole("button", { name: "Importuj" })).toBeDisabled();
});
