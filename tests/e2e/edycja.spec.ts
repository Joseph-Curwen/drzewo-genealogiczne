import { expect, test, type Locator, type Page } from "@playwright/test";
import { resetStatement, seedStatements } from "../../src/lib/seed";
import { e2eSql, EDITOR, login, openMainMenu, VIEWER } from "./helpers";

/*
  E3 — tryb edycji na płótnie: dodanie pary i dziecka, cofnij/ponów (także po odświeżeniu), historia zmian,
  usunięcie osoby i przywrócenie z historii. Baza e2e jest wspólna dla wszystkich plików testów, więc po każdym
  teście wczytujemy od nowa dane przykładowe (nawet gdy test przerwał się w połowie).
*/

test.afterEach(async () => {
  const sql = e2eSql();
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  await sql.end();
});

async function openSearch(page: Page, query: string) {
  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill(query);
}

async function selectPerson(page: Page, query: string) {
  await openSearch(page, query);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("karta-osoby")).toBeVisible();
}

/** Liczba wyników wyszukiwarki dla zapytania (zamyka okno). */
async function searchCount(page: Page, query: string) {
  await openSearch(page, query);
  const dialog = page.getByRole("dialog", { name: "Szukaj osoby" });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(150);
  const n = await dialog.getByRole("option").count();
  await page.keyboard.press("Escape");
  return n;
}

async function expectInViewport(page: Page, el: Locator) {
  await expect(el).toBeVisible();
  // Okna wjeżdżają miękką animacją (≤ 220 ms) — mierzymy położenie końcowe.
  await el.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
  const box = (await el.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
}

async function enterEditMode(page: Page, name = "Anna") {
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Jak podpisać Twoje zmiany?" });
  await expectInViewport(page, dialog);
  await dialog.getByLabel("Twoje imię").fill(name);
  await dialog.getByRole("button", { name: "Zaczynam edycję" }).click();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
}

async function fillNewPerson(page: Page, given: string, surname: string, birthYear: string, sex?: "mężczyzna" | "kobieta") {
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByLabel("Imiona").fill(given);
  if (sex) await sheet.getByText(sex, { exact: true }).click();
  await sheet.getByLabel("Nazwisko", { exact: true }).fill(surname);
  await sheet.getByRole("group", { name: "Data urodzenia" }).getByLabel("Rok").fill(birthYear);
}

async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByTestId("toast")).toContainText(text);
}

test("edycja: samouczek przy pierwszym wejściu w edycję, plusy opisane, ponowne otwarcie przyciskiem „?”", async ({ page }) => {
  await login(page, EDITOR, { tutorial: true });
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const name = page.getByRole("dialog", { name: "Jak podpisać Twoje zmiany?" });
  await name.getByLabel("Twoje imię").fill("Anna");
  await name.getByRole("button", { name: "Zaczynam edycję" }).click();

  const tour = page.getByRole("dialog", { name: "Jak edytować drzewo" });
  await expectInViewport(page, tour);
  await tour.getByRole("button", { name: "Dalej" }).click();
  await expect(page.getByRole("dialog", { name: "1. Wybierz osobę" })).toBeVisible();
  await page.getByRole("button", { name: "Dalej" }).click();
  const plusy = page.getByRole("dialog", { name: "2. Plusy wokół karty" });
  await expect(plusy).toContainText("+ u góry — rodzic");
  await expect(plusy).toContainText("+ z lewej — brat lub siostra");
  await expectInViewport(page, plusy);
  await page.getByRole("button", { name: "Dalej" }).click();
  await page.getByRole("button", { name: "Dalej" }).click();
  await page.getByRole("button", { name: "Zaczynamy" }).click();
  await expect(page.getByTestId("samouczek")).toHaveCount(0);

  // Po odświeżeniu już się nie narzuca; „?” obok Cofnij/Ponów otwiera go znowu.
  await page.reload();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await expect(page.getByTestId("samouczek")).toHaveCount(0);
  await page.getByTestId("samouczek-otworz").click();
  await expect(page.getByRole("dialog", { name: "Jak edytować drzewo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("samouczek")).toHaveCount(0);
});

test("dodawanie: błąd przy polu, podpowiedź nazwiska, ostrzeżenie o duplikacie, „Zapisz i dodaj kolejne”", async ({ page }) => {
  await login(page, EDITOR);
  await enterEditMode(page, "Anna");
  await selectPerson(page, "piotr lecki");
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("button", { name: "+ dziecko" }).click();

  // Krótki formularz: rzadziej potrzebne pola są pod „Więcej szczegółów”; nazwisko ojca podpowiedziane.
  await expect(sheet.getByLabel("Nazwisko", { exact: true })).toHaveValue("Łęcki");
  await expect(sheet.getByLabel("Rodzaj pokrewieństwa")).toHaveCount(0);
  await sheet.getByTestId("wiecej-szczegolow").click();
  await expect(sheet.getByLabel("Rodzaj pokrewieństwa")).toBeVisible();

  // Pusty zapis: komunikat przy polu „Imiona”, widoczny na ekranie (wcześniej chował się pod paskiem przycisków).
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  const problem = sheet.getByRole("alert").filter({ hasText: "Podaj przynajmniej imię albo nazwisko." });
  await expectInViewport(page, problem);
  await expect(sheet.getByLabel("Imiona")).toBeFocused();

  // Płeć zmienia końcówkę podpowiedzianego nazwiska.
  await sheet.getByText("kobieta", { exact: true }).click();
  await expect(sheet.getByLabel("Nazwisko", { exact: true })).toHaveValue("Łęcka");

  // Ktoś o tym imieniu i nazwisku już jest w drzewie → podpowiedź z przyciskiem „Użyj tej osoby”.
  await sheet.getByLabel("Imiona").fill("Barbara");
  await expect(sheet.getByTestId("podobne-osoby")).toContainText("Barbara Łęcka");
  await expect(sheet.getByTestId("podobne-osoby").getByRole("button", { name: "Użyj tej osoby" })).toBeVisible();

  // „Zapisz i dodaj kolejne”: zapis, formularz zostaje otwarty i pusty, z kursorem w „Imiona”.
  await sheet.getByLabel("Imiona").fill("Zuzanna");
  await sheet.getByRole("button", { name: "Zapisz i dodaj kolejne" }).click();
  await expectToast(page, "Zapisano");
  await expect(sheet.getByRole("heading", { name: "Dodaj dziecko" })).toBeVisible();
  await expect(sheet.getByLabel("Imiona")).toHaveValue("");
  await expect(sheet.getByLabel("Imiona")).toBeFocused();
  // Komunikat „Zapisano” nie zasłania przycisków formularza.
  const toast = (await page.getByTestId("toast").boundingBox())!;
  const save = (await sheet.getByRole("button", { name: "Zapisz", exact: true }).boundingBox())!;
  expect(toast.y + toast.height <= save.y || save.y + save.height <= toast.y || toast.x + toast.width <= save.x || save.x + save.width <= toast.x).toBe(true);
  await sheet.getByRole("button", { name: "Anuluj" }).click();
  expect(await searchCount(page, "zuzanna lecka")).toBe(1);
});

test("edycja w widoku jednego nazwiska: dodany krewny o innym nazwisku przywraca całe drzewo", async ({ page }) => {
  await login(page, EDITOR);
  await page.getByTestId("otworz-widok").click();
  await page.getByRole("dialog", { name: "Widok drzewa" }).getByRole("button", { name: /Żółkiewski \/ Żółkiewska/ }).click();
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  await enterEditMode(page, "Anna");
  await selectPerson(page, "kazimierz lecki"); // mąż Marii z d. Żółkiewskiej — widoczny w tym widoku
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("button", { name: "+ dziecko" }).click();
  await fillNewPerson(page, "Celina", "Łęcka", "1955", "kobieta");
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expectToast(page, "Zapisano");
  await expect(page.getByTestId("pasek-widoku")).toHaveCount(0);
  await selectPerson(page, "celina lecka");
  await expect(page.locator('[data-testid="karta"][aria-label^="Celina Łęcka"]')).toBeVisible();
});

test("edycja: para i dziecko na płótnie, cofnij/ponów po odświeżeniu, historia po polsku", async ({ page }) => {
  await login(page, EDITOR);
  await enterEditMode(page, "Anna");
  await selectPerson(page, "magdalena wrobel");
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("tab", { name: "Edycja" })).toHaveAttribute("aria-selected", "true");

  // Para: nowa osoba jako partner.
  await sheet.getByRole("button", { name: "+ partnera" }).click();
  await fillNewPerson(page, "Oskar", "Testowy", "1991", "mężczyzna");
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expectToast(page, "Zapisano");
  expect(await searchCount(page, "oskar testowy")).toBe(1);

  // Dziecko z tego (najnowszego) związku — uchwyt „+” pod wybraną kartą.
  await selectPerson(page, "magdalena wrobel");
  await page.getByTestId("uchwyt-child").click();
  await expect(sheet.getByRole("heading", { name: "Dodaj dziecko" })).toBeVisible();
  await expect(sheet.getByLabel("Z którego związku?")).toContainText("Oskar Testowy");
  await fillNewPerson(page, "Ida", "Testowa", "2021", "kobieta");
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expectToast(page, "Zapisano");
  expect(await searchCount(page, "ida testowa")).toBe(1);

  // Odświeżenie: tryb edycji i stos cofania zostają (stan z serwera).
  await page.reload();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await expect(page.getByTitle("Cofnij (Ctrl+Z)")).toBeEnabled();
  await page.getByTitle("Cofnij (Ctrl+Z)").click();
  await expectToast(page, "Cofnięto zmianę");
  expect(await searchCount(page, "ida testowa")).toBe(0);
  await expect(page.getByTitle("Ponów (Ctrl+Shift+Z)")).toBeEnabled();
  await page.getByTitle("Ponów (Ctrl+Shift+Z)").click();
  await expectToast(page, "Ponowiono zmianę");
  expect(await searchCount(page, "ida testowa")).toBe(1);

  // Historia zmian: zdania po polsku z imieniem edytującej.
  await page.goto("/historia");
  const list = page.getByTestId("historia");
  await expect(list).toHaveCount(1); // w trakcie wczytywania strony React trzyma przez chwilę dwie kopie treści
  await expect(list).toContainText("Anna ponowiła zmianę: „dodano córkę: Ida Testowa (rodzic: Magdalena Wróbel z d. Łęcka)”");
  await expect(list).toContainText("Anna dodała córkę: Ida Testowa (rodzic: Magdalena Wróbel z d. Łęcka)");
  await expect(list).toContainText("Anna dodała partnera: Oskar Testowy (dla: Magdalena Wróbel z d. Łęcka)");
  await page.getByLabel("Kto zmieniał").selectOption("Anna");
  await expect(list.locator("li").first()).toContainText("Anna");

  // Sprzątanie: cofnij dziecko (ponowione) i partnera — w drzewie znów 37 osób.
  await page.goto("/drzewo");
  await expect(page.getByTitle("Cofnij (Ctrl+Z)")).toBeEnabled();
  await page.route("**/api/zmiany/stos", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.getByTitle("Cofnij (Ctrl+Z)").click();
  await expectToast(page, "Cofnięto zmianę");
  // Szybkie drugie kliknięcie, zanim odświeży się lista zmian: ma cofnąć WCZEŚNIEJSZĄ zmianę, nie tę samą drugi raz.
  const second = page.waitForResponse((r) => r.url().endsWith("/api/zmiany/cofnij"));
  await page.getByTitle("Cofnij (Ctrl+Z)").click();
  expect((await second).status()).toBe(200);
  await expectToast(page, "Cofnięto zmianę");
  await page.unroute("**/api/zmiany/stos");
  expect(await searchCount(page, "testow")).toBe(0);
});

test("edycja: data niepewna z ostrzeżeniem, usunięcie osoby z potwierdzeniem i przywrócenie z historii", async ({ page }) => {
  await login(page, EDITOR);
  await enterEditMode(page, "Piotr");
  await selectPerson(page, "magdalena wrobel");
  const sheet = page.getByTestId("karta-osoby");

  // Dziecko z datą „ok. 1900” — rodzic młodszy niż 12 lat → ostrzeżenie nieblokujące, zapis i tak się udaje.
  await sheet.getByRole("button", { name: "+ dziecko" }).click();
  await fillNewPerson(page, "Stefan", "Próbny", "1900");
  await sheet.getByRole("group", { name: "Data urodzenia" }).getByLabel("Dokładność").selectOption("ok");
  await expect(sheet.getByRole("group", { name: "Data urodzenia" })).toContainText("Zapiszemy: ok. 1900");
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expectToast(page, "Zapisano");
  await expect(page.getByTestId("ostrzezenia")).toContainText("mniej niż 12 lat");
  await page.getByRole("button", { name: "Zamknij powiadomienie" }).click();

  // Usunięcie: potwierdzenie z listą powiązań.
  await selectPerson(page, "stefan probny");
  await expect(sheet.getByRole("heading", { name: /Stefan Próbny/ })).toBeVisible();
  await sheet.getByRole("button", { name: "Usuń osobę…" }).click();
  await expect(sheet.getByTestId("usuwanie-powiazania")).toContainText("powiązanie z rodzicami (1)");
  await sheet.getByRole("button", { name: "Usuń osobę", exact: true }).click();
  await expectToast(page, "Usunięto: Stefan Próbny");
  await expect(page.getByTestId("karta-osoby")).toHaveCount(0);
  expect(await searchCount(page, "stefan probny")).toBe(0);

  // Przywrócenie z ekranu historii („Cofnij tę zmianę”).
  await page.goto("/historia");
  const first = page.getByTestId("historia").locator("li").first();
  await expect(first).toContainText("Piotr usunął osobę: Stefan Próbny");
  await first.getByRole("button", { name: "Cofnij tę zmianę" }).click();
  await expect(page.getByTestId("historia").locator("li").first()).toContainText("Piotr cofnął zmianę: „usunięto osobę: Stefan Próbny”");

  // Cofnięcie z historii działa jak „Cofnij” — Ctrl+Z cofa teraz wcześniejszą zmianę sesji: dodanie dziecka.
  await page.goto("/drzewo");
  await expect(page.getByTitle("Cofnij (Ctrl+Z)")).toBeEnabled();
  await page.getByTitle("Cofnij (Ctrl+Z)").click();
  await expectToast(page, "Cofnięto zmianę");
  await expect(page.getByTitle("Cofnij (Ctrl+Z)")).toBeDisabled();
  await expect(page.getByTitle("Ponów (Ctrl+Shift+Z)")).toBeEnabled();
  expect(await searchCount(page, "stefan probny")).toBe(0);
});

test("podgląd: „Edytuj” prosi o hasło edycji; bez niego nie ma historii zmian", async ({ page }) => {
  await login(page, VIEWER);
  await openMainMenu(page);
  await expect(page.getByRole("link", { name: "Mapa" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Historia" })).toHaveCount(0);
  await page.goto("/historia");
  await expect(page).toHaveURL(/\/drzewo/);
  expect((await page.request.get("/api/historia")).status()).toBe(403);
  expect((await page.request.get("/api/zmiany/stos")).status()).toBe(403);

  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  // Jedno okno: hasło edycji + imię. Okno w całości na ekranie (wcześniej było ucięte do wysokości górnego paska).
  const dialog = page.getByRole("dialog", { name: "Wejście w edycję" });
  await expectInViewport(page, dialog);
  // Kto nie ma hasła edycji — kontakt do prowadzącego drzewo (adres z env ADMIN_EMAIL).
  await expect(dialog.getByTestId("kontakt-edycja").getByRole("link", { name: "prowadzacy@example.com" })).toHaveAttribute(
    "href",
    /^mailto:prowadzacy@example\.com\?subject=/,
  );
  // (Błędne hasło liczy się do limitu prób z IP — sprawdza to test logowania, tu go nie zużywamy.)
  await dialog.getByLabel("Hasło edycji").fill(EDITOR);
  await dialog.getByLabel("Twoje imię").fill("Ewa");
  await expectInViewport(page, dialog.getByRole("button", { name: "Zaczynam edycję" }));
  await dialog.getByRole("button", { name: "Zaczynam edycję" }).click();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await expect(page.getByText("edycja", { exact: true })).toBeVisible();
  // Po odświeżeniu: dalej sesja edycji i tryb edycji — bez ponownego pytania o hasło.
  await page.reload();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await page.getByRole("button", { name: "Zakończ edycję" }).click();
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await openMainMenu(page);
  await expect(page.getByRole("link", { name: "Historia" })).toBeVisible();
});

test("edycja: przeciągnięcie od osoby do osoby → wybór relacji → związek z istniejącą osobą", async ({ page }, info) => {
  test.skip(info.project.name === "telefon", "Przeciąganie myszą — na telefonie te same formularze otwierają przyciski „+”.");
  await login(page, EDITOR);
  await enterEditMode(page, "Anna");
  await selectPerson(page, "helena zolkiewska");
  await page.waitForTimeout(600); // płynny przelot kamery do osoby (350 ms)
  const handle = page.getByTestId("uchwyt-polacz");
  const target = page.locator('[data-testid="karta"][aria-label^="Franciszek Żółkiewski"]');
  await expect(target).toBeVisible();
  const a = (await handle.boundingBox())!;
  const b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();

  const chooser = page.getByRole("dialog", { name: "Jak połączyć te osoby?" });
  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: /para \(związek\)/ }).click();
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: "Dodaj partnera" })).toBeVisible();
  await expect(sheet).toContainText("Franciszek Żółkiewski");
  await sheet.getByLabel("Rodzaj związku").selectOption("nieformalny");
  await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expectToast(page, "Zapisano");

  await page.goto("/historia");
  await expect(page.getByTestId("historia").locator("li").first()).toContainText("Anna połączyła w parę: Helena Żółkiewska i Franciszek Żółkiewski");
});

test("wolny serwer: karta od razu z nazwiskiem, „+” otwiera formularz, błąd → „Spróbuj ponownie”", async ({ page }) => {
  await login(page, EDITOR);
  await enterEditMode(page, "Anna");
  // Szczegóły osoby nie przychodzą (zawieszony serwer) — pierwsze dwa żądania wiszą, potem błąd 500, potem normalnie.
  let calls = 0;
  await page.route(/\/api\/osoby\/[0-9a-f-]{36}(\/edycja)?$/, async (route) => {
    calls++;
    if (calls <= 2) return; // bez odpowiedzi
    if (calls === 3) return route.fulfill({ status: 500, json: { error: "Błąd serwera (test)." } });
    return route.continue();
  });
  await selectPerson(page, "helena zolkiewska");
  const sheet = page.getByTestId("karta-osoby");
  // Nagłówek z danych drzewa, bez czekania na serwer.
  await expect(sheet.getByRole("heading", { name: /Helena Żółkiewska/ })).toBeVisible();
  // „+ dziecko” na płótnie otwiera formularz, choć szczegóły jeszcze się nie wczytały.
  await page.waitForTimeout(600);
  await page.getByTestId("uchwyt-child").click();
  await expect(sheet.getByRole("heading", { name: "Dodaj dziecko" })).toBeVisible();
  await expect(sheet.getByLabel("Imiona")).toBeVisible();
  await sheet.getByRole("button", { name: "Anuluj" }).click();
  // Zakładka Informacje: po błędzie serwera komunikat i „Spróbuj ponownie”.
  await page.unroute(/\/api\/osoby\//);
  await page.route(/\/api\/osoby\/[0-9a-f-]{36}$/, (route) => route.fulfill({ status: 500, json: { error: "Błąd serwera (test)." } }), { times: 1 });
  await page.getByRole("button", { name: "Zamknij kartę" }).click();
  await selectPerson(page, "franciszek");
  await sheet.getByRole("tab", { name: "Informacje" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Błąd serwera (test).");
  await sheet.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(sheet).toContainText("Urodzony");
});
