import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createDb } from "../../src/lib/db";
import { loadText } from "../../src/lib/media/queries";
import { sampleMediaId } from "../../src/lib/seed/media";
import { EDITOR, login, resetWithMedia, VIEWER } from "./helpers";

/*
  E4 — zdjęcia i dokumenty: galeria i nakładka, zdjęcie na karcie, dowody przy faktach (skan, PDF na właściwej
  stronie), grób; wgrywanie zdjęcia z oznaczeniem drugiej osoby (widoczne w jej galerii), odrzucenie HEIC.
  Magazyn plików: katalog lokalny (playwright.config.ts). Przed i po każdym teście dane i pliki przykładowe od nowa.
*/

// Inne pliki testów wczytują dane od nowa bez plików — więc przed każdym testem też.
test.beforeEach(resetWithMedia);
test.afterEach(resetWithMedia);

async function selectPerson(page: Page, query: string) {
  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill(query);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("karta-osoby")).toBeVisible();
}

/** Obrazek w nakładce naprawdę się wczytał (plik przeszedł przez /api/pliki/…/plik). */
async function expectImageLoaded(page: Page) {
  const img = page.getByTestId("nakladka").locator("img").first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test("podgląd: zdjęcie na karcie, galeria z nakładką, dowody przy chrzcie i ślubie, nagrobek", async ({ page }) => {
  await login(page, VIEWER);
  await selectPerson(page, "antoni zolkiewski");
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByTestId("zdjecie-karty")).toBeVisible();

  // Dowód przy dacie chrztu → skan metryki w nakładce.
  await sheet.getByRole("button", { name: /Pokaż dowody/ }).first().click();
  const overlay = page.getByTestId("nakladka");
  await expect(overlay.getByTestId("nakladka-tytul")).toHaveText("akt chrztu nr 23/1852");
  await expectImageLoaded(page);
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();

  // Ślub (1. małżeństwo): link + PDF otwierany na stronie 2.
  const wedding = sheet.locator("div", { has: page.getByText("1. małżeństwo", { exact: true }) }).last();
  await wedding.getByRole("button", { name: /Pokaż dowody \(2 dowody\)/ }).click();
  await expect(overlay).toBeVisible();
  for (let i = 0; i < 2; i++) {
    if (await overlay.getByTestId("otworz-pdf").isVisible()) break;
    await page.keyboard.press("ArrowRight");
  }
  await expect(overlay.getByTestId("otworz-pdf")).toHaveAttribute("href", /\/api\/pliki\/[0-9a-f-]+\/plik#page=2$/);
  await expect(overlay.getByTestId("otworz-pdf")).toHaveText("Otwórz PDF na stronie 2");
  // PDF jest serwowany jako PDF.
  const href = (await overlay.getByTestId("otworz-pdf").getAttribute("href"))!;
  const res = await page.request.get(href.split("#")[0]!);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await overlay.getByRole("button", { name: "Zamknij" }).click();

  // Galeria: portret, zdjęcie rodzinne, nagrobek — nakładka ze zdjęciem i osobami.
  await sheet.getByRole("tab", { name: /Zdjęcia/ }).click();
  await expect(sheet.getByTestId("galeria").getByRole("listitem")).toHaveCount(3);
  await sheet.getByRole("button", { name: /Otwórz: Antoni i Rozalia z dziećmi/ }).click();
  await expectImageLoaded(page);
  await expect(overlay).toContainText("Na zdjęciu:");
  await overlay.getByRole("button", { name: "Pokaż twarze" }).click();
  // Podpisy twarzy nie nachodzą na siebie; na telefonie same imiona, na komputerze pełne.
  const labels = overlay.getByTestId("podpis-twarzy");
  await expect(labels).toHaveCount(4);
  await expect(labels.filter({ hasText: /^Zofia/ })).toHaveText(page.viewportSize()!.width < 640 ? "Zofia" : "Zofia Żółkiewska");
  const boxes = await labels.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  for (const [i, a] of boxes.entries()) {
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(a.right).toBeLessThanOrEqual(page.viewportSize()!.width);
    for (const b of boxes.slice(i + 1)) expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).toBe(false);
  }
  // Kliknięcie osoby na zdjęciu → jej karta (zdjęcie widoczne także w jej galerii).
  await overlay.getByRole("button", { name: "Zofia Żółkiewska" }).click();
  await expect(sheet.getByRole("heading", { name: /Zofia Żółkiewska/ })).toBeVisible();
  await sheet.getByRole("tab", { name: /Zdjęcia/ }).click();
  await expect(sheet.getByRole("button", { name: /Otwórz: Antoni i Rozalia z dziećmi/ })).toBeVisible();

  // Grób Antoniego: zdjęcie nagrobka.
  await selectPerson(page, "antoni zolkiewski");
  await sheet.getByRole("tab", { name: "Grób" }).click();
  await expect(sheet.getByTestId("nagrobki").getByRole("listitem")).toHaveCount(1);

  // Miniatury nie są dostępne bez logowania.
  const anon = await page.context().browser()!.newContext();
  const thumb = await sheet.getByTestId("nagrobki").locator("img").getAttribute("src");
  const r = await anon.request.get(new URL(thumb!, page.url()).toString(), { maxRedirects: 0 });
  expect([302, 307, 401]).toContain(r.status());
  await anon.close();
});

/** Prawidłowy PNG (64×48, jednolity kolor) — przeglądarka zamieni go na WebP przed wysłaniem. */
function makePng(w = 64, h = 48): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x9a)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const PNG = makePng();

test("edycja: wgranie zdjęcia z oznaczeniem drugiej osoby; HEIC odrzucony", async ({ page }) => {
  await login(page, EDITOR);
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const who = page.getByRole("dialog", { name: "Jak podpisać Twoje zmiany?" });
  await who.getByLabel("Twoje imię").fill("Anna");
  await who.getByRole("button", { name: "Zaczynam edycję" }).click();

  await selectPerson(page, "jan zolkiewski");
  await expect(page.getByTestId("karta-osoby").getByRole("heading", { name: /Jan Żółkiewski/ })).toBeVisible();
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("tab", { name: /Zdjęcia/ }).click();
  await sheet.getByRole("button", { name: "+ Dodaj zdjęcia" }).click();
  const form = sheet.getByTestId("formularz-wgrywania");
  await expect(form).toBeVisible();

  await form.getByTestId("wybierz-pliki").setInputFiles({ name: "IMG_0001.heic", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic") });
  await expect(form.getByRole("alert")).toContainText("HEIC");

  await form.getByTestId("wybierz-pliki").setInputFiles({ name: "warsztat.png", mimeType: "image/png", buffer: PNG });
  await expect(form.getByRole("list", { name: "Wybrane pliki" }).getByRole("listitem")).toHaveCount(1);
  await form.getByLabel("Podpis (opcjonalnie)").fill("W warsztacie stolarskim");
  await form.getByRole("button", { name: "+ Oznacz osobę" }).click();
  await form.getByLabel("Dodaj osobę").fill("zofia zolkiewska");
  await form.getByRole("option", { name: /Zofia Żółkiewska/ }).first().click();
  await expect(form).toContainText("Zofia Żółkiewska");
  await form.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(page.getByText("Zapisano plik")).toBeVisible({ timeout: 15000 });

  await sheet.getByRole("tab", { name: /Zdjęcia/ }).click();
  await expect(sheet.getByRole("button", { name: "Otwórz: W warsztacie stolarskim" })).toBeVisible();
  await sheet.getByRole("button", { name: "Otwórz: W warsztacie stolarskim" }).click();
  await expectImageLoaded(page);
  await page.keyboard.press("Escape");

  // Zdjęcie widoczne u oznaczonej osoby.
  await selectPerson(page, "zofia zolkiewska");
  await sheet.getByRole("tab", { name: /Zdjęcia/ }).click();
  await expect(sheet.getByRole("button", { name: "Otwórz: W warsztacie stolarskim" })).toBeVisible();

  // Cofnięcie wgrania (Ctrl+Z) — zdjęcie znika z galerii.
  await page.keyboard.press("Control+z");
  await expect(sheet.getByRole("button", { name: "Otwórz: W warsztacie stolarskim" })).toBeHidden({ timeout: 10000 });
});

test("edycja: poprawiona i dopisana treść dokumentu, cofnięcie", async ({ page }) => {
  await login(page, EDITOR);
  await selectPerson(page, "antoni zolkiewski");
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const who = page.getByRole("dialog");
  await who.getByLabel("Twoje imię").fill("Anna");
  await who.getByRole("button", { name: "Zaczynam" }).click();
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("tab", { name: "Edycja" }).click();
  await sheet.getByRole("button", { name: /Zmień: Metryka chrztu/ }).click();
  const form = page.getByTestId("edycja-pliku");
  const translation = form.getByLabel("Tłumaczenie na polski");
  await expect(translation).toHaveValue(/czternastego marca/);
  await translation.fill("Poprawione przez Annę");
  await form.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(form).toBeHidden();
  const text = async () => {
    const { db, sql } = createDb(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!);
    const t = await loadText(db, sampleMediaId("m_metryka"));
    await sql.end();
    return t;
  };
  // Niezmieniony oryginał zostaje nietknięty.
  expect(await text()).toEqual({ transcription: expect.stringContaining("Anno Domini 1852"), translation: "Poprawione przez Annę" });
  await page.getByRole("button", { name: "Cofnij", exact: true }).first().click();
  await expect.poll(async () => (await text())?.translation).toContain("czternastego marca");
});

test("telefon: opis pod zdjęciem da się ukryć, a długi nie ściska zdjęcia", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Na komputerze opis mieści się pod zdjęciem.");
  await login(page, VIEWER);
  await page.goto("/galeria");
  await page.getByRole("button", { name: /Otwórz: Metryka chrztu/ }).click();
  const overlay = page.getByTestId("nakladka");
  const about = overlay.getByTestId("nakladka-opis");
  const image = overlay.getByTestId("powiekszenie");
  const height = async () => (await image.boundingBox())!.height;
  await expect(about).toBeVisible();
  // Bardzo długi opis (źródło, wiele osób): zdjęcie zachowuje co najmniej połowę ekranu.
  await about.evaluate((el) => el.append(Object.assign(document.createElement("p"), { textContent: "Bardzo długi opis źródła. ".repeat(80) })));
  expect(await height()).toBeGreaterThan(page.viewportSize()!.height * 0.5);
  const before = await height();
  await overlay.getByRole("button", { name: "Ukryj opis" }).click();
  await expect(about).toBeHidden();
  expect(await height()).toBeGreaterThan(before + 100);
  await overlay.getByRole("button", { name: "Pokaż opis" }).click();
  await expect(about).toBeVisible();
});
