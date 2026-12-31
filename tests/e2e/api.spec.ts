import { expect, test } from "@playwright/test";
import { EDITOR, login, VIEWER } from "./helpers";

test("API bez sesji → 401", async ({ request }) => {
  expect((await request.get("/api/osoby")).status()).toBe(401);
  expect((await request.post("/api/zmiany", { data: {} })).status()).toBe(401);
});

test("podgląd: odczyt tak, zapis nie", async ({ page, baseURL }) => {
  await login(page, VIEWER);
  const res = await page.request.get("/api/osoby?q=zolkiewski");
  expect(res.status()).toBe(200);
  const { persons } = await res.json();
  expect(persons.length).toBeGreaterThan(3);
  expect(persons.every((p: { surname: string }) => /Żółkiewsk/.test(p.surname))).toBe(true);
  const csrf = await page.locator('meta[name="csrf-token"]').getAttribute("content");
  const write = await page.request.post("/api/zmiany", {
    headers: { origin: baseURL!, "x-csrf-token": csrf! },
    data: { changes: [{ op: "create", entity: "person", data: { surname: "Test" } }] },
  });
  expect(write.status()).toBe(403);
});

test("edycja: zapis przez applyChange wymaga Origin i tokenu CSRF; cofnij i ponów", async ({ page, baseURL }) => {
  await login(page, EDITOR);
  const csrf = (await page.locator('meta[name="csrf-token"]').getAttribute("content"))!;
  const body = {
    label: "Test e2e",
    changes: [{ op: "create", entity: "person", data: { givenNames: ["Testowa"], surname: "Łączyńska", sex: "K" } }],
  };

  expect((await page.request.post("/api/zmiany", { headers: { origin: baseURL! }, data: body })).status()).toBe(403);
  expect(
    (await page.request.post("/api/zmiany", { headers: { origin: "https://zly.example", "x-csrf-token": csrf }, data: body })).status(),
  ).toBe(403);

  const headers = { origin: baseURL!, "x-csrf-token": csrf };
  const bad = await page.request.post("/api/zmiany", { headers, data: { changes: [{ op: "create", entity: "person", data: {} }] } });
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error).toBe("Podaj przynajmniej imię albo nazwisko.");

  const created = await page.request.post("/api/zmiany", { headers, data: body });
  expect(created.status()).toBe(200);
  const { batchId } = await created.json();
  const find = async () => (await (await page.request.get("/api/osoby?q=laczynska")).json()).persons.length;
  expect(await find()).toBe(1);

  const undo = await page.request.post("/api/zmiany/cofnij", { headers, data: { batchId } });
  expect(undo.status()).toBe(200);
  expect(await find()).toBe(0);

  const redo = await page.request.post("/api/zmiany/cofnij", { headers, data: { batchId: (await undo.json()).batchId } });
  expect(redo.status()).toBe(200);
  expect(await find()).toBe(1);

  // Sprzątanie: cofnij ponowienie, żeby inne testy widziały 37 osób.
  const cleanup = await page.request.post("/api/zmiany/cofnij", { headers, data: { batchId: (await redo.json()).batchId } });
  expect(cleanup.status()).toBe(200);
  expect(await find()).toBe(0);
});
