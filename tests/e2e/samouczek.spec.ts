import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { adminSession, e2eSql, login, openMainMenu, resetWithMedia, VIEWER } from "./helpers";

/*
  Zachęta dla nowych osób (24.12.2026): samouczek „Co tu można zobaczyć?”, żarówki na drzewie, przyciski
  „Przodkowie / Dzieci / Potomkowie / Rodzina”, które zostawiają na drzewie tylko te osoby. Dane fikcyjne.
*/

const card = (page: Page, name: string) => page.locator(`[data-testid="karta"][aria-label^="${name}"]`);
const cards = (page: Page) => page.getByTestId("karta");

async function addCuriosities() {
  const sql = e2eSql();
  const list = [
    ["C1", "Kowal i trzy żony. Antoni żenił się trzykrotnie, za każdym razem w tym samym kościele.", 3, ["p01"]],
    ["C2", "Podpis krzyżykiem. W akcie z 1880 roku zamiast podpisu widnieją trzy krzyżyki.", 5, ["p01"]],
    ["C3", "List z Chicago. Koperta wróciła do Brzeźna po dwunastu latach.", 4, ["p10"]],
  ] as const;
  for (const [i, [number, body, interest, persons]] of list.entries()) {
    const id = `00000000-0000-4000-8000-0000000001${i}0`;
    await sql`insert into curiosities (id, number, body, interest, certainty) values (${id}, ${number}, ${body}, ${interest}, 'prawdopodobne')`;
    for (const p of persons) await sql`insert into curiosity_persons (curiosity_id, person_id) values (${id}, ${sampleId(p)})`;
  }
  await sql.end();
}

test.beforeAll(async () => {
  await resetWithMedia();
  await addCuriosities();
});
test.afterAll(resetWithMedia);

test("pierwsza wizyta: samouczek sam, dopóki ktoś z niego nie wyjdzie; potem od razu drzewo", async ({ page, context }) => {
  await login(page, VIEWER, { tour: true });
  await expect(page.getByRole("heading", { name: "Co tu można zobaczyć?" })).toBeVisible();
  await expect(page.locator('[data-testid^="kafel-"]')).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Zamknięcie strony bez wyboru niczego — następnym razem samouczek otworzy się znowu.
  await page.goto("/drzewo");
  await expect(page).toHaveURL(/\/co-tu-mozna$/);
  // Link do konkretnej osoby nie jest przejmowany.
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  await expect(page.getByTestId("karta-osoby")).toBeVisible();

  await page.goto("/");
  await expect(page).toHaveURL(/\/co-tu-mozna$/);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/samouczek"));
  await page.getByRole("link", { name: "Przejdź do drzewa" }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL(/\/drzewo$/);
  await expect(cards(page).first()).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/drzewo$/);
  // Znacznik na długo, nie na 7 dni (tyle Safari trzyma ciasteczka z przeglądarki).
  const cookie = (await context.cookies()).find((c) => c.name === "samouczek")!;
  expect(cookie.expires).toBeGreaterThan(Date.now() / 1000 + 300 * 24 * 3600);
});

test("wyjście z samouczka przez menu też działa", async ({ page }) => {
  await login(page, VIEWER, { tour: true });
  await openMainMenu(page);
  await page.getByRole("navigation", { name: "Główne" }).getByRole("link", { name: "Drzewo" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/drzewo$/);
  await expect(cards(page).first()).toBeVisible();
});

test("„Pokaż” i „Następna” przechodzą przez pięć możliwości z włączoną funkcją", async ({ page }) => {
  await login(page, VIEWER, { tour: true });
  const bar = page.getByTestId("pasek-samouczka");
  await page.getByTestId("kafel-czlowiek").click();
  await expect(page).toHaveURL(/pokaz=czlowiek/);
  await expect(page.getByTestId("karta-osoby").getByRole("heading", { level: 2 })).toBeVisible();
  await expect(page).toHaveURL(/osoba=/);
  await expect(bar).toContainText("Poznaj człowieka");

  await bar.getByRole("link", { name: /Następna/ }).click();
  await expect(page).toHaveURL(/\/wachlarz\?pokaz=przodkowie/);
  await expect(page.getByTestId("wachlarz")).toBeVisible();

  await bar.getByRole("link", { name: /Następna/ }).click();
  await expect(page.getByTestId("pasek-skupienia")).toContainText("Potomkowie:");
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId("karta-osoby")).toHaveCount(0);

  await bar.getByRole("link", { name: /Następna/ }).click();
  await expect(page).toHaveURL(/pokaz=rodzina/);
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  // Przykład nie zostaje zapisany jako widok tego urządzenia.
  expect(await page.evaluate(() => localStorage.getItem("drzewo:pokaz-tylko"))).toBeNull();
  await page.getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(page.getByTestId("pasek-widoku")).toHaveCount(0);

  await bar.getByRole("link", { name: /Następna/ }).click();
  await expect(page.getByTestId("lista-ciekawostek").locator("li").first()).toContainText("Podpis krzyżykiem");
  await expect(bar.getByRole("link", { name: /Przejdź do drzewa/ })).toBeVisible();
  await bar.getByRole("button", { name: "Zamknij podpowiedź" }).click();
  await expect(bar).toHaveCount(0);
});

test("„Co tu można?” jest zawsze pod ręką", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  if (isMobile) {
    await page.getByRole("link", { name: "Co tu można?" }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/co-tu-mozna$/);
    await page.goto("/osoby");
    await openMainMenu(page);
  }
  await page.getByRole("link", { name: "Co tu można?" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/co-tu-mozna$/);
});

test("żarówka: tylko przy osobach z ciekawostką, otwiera profil przewinięty do ciekawostek", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByTestId("ciekawostki-osoby")).toBeAttached();
  await sheet.getByRole("button", { name: "Zamknij kartę" }).click();
  await expect(page.locator(`.react-flow__node[data-id="${sampleId("p02")}"]`).getByTestId("zarowka")).toHaveCount(0);
  const bulb = page.locator(`.react-flow__node[data-id="${sampleId("p01")}"]`).getByTestId("zarowka");
  if (isMobile) await bulb.tap();
  else await bulb.click();
  const box = sheet.getByTestId("ciekawostki-osoby");
  await expect(box).toBeInViewport();
  // Najciekawsza pierwsza i od razu rozwinięta.
  await expect(box.locator("details").first()).toHaveAttribute("open", "");
  await expect(box.locator("details").first()).toContainText("trzy krzyżyki");
  // Zwykłe kliknięcie karty: profil od góry.
  await sheet.getByRole("button", { name: "Zamknij kartę" }).click();
  if (isMobile) await card(page, "Antoni").first().tap();
  else await card(page, "Antoni").first().click();
  await expect(sheet.getByRole("tabpanel")).toHaveJSProperty("scrollTop", 0);
});

test("„Dzieci”: tylko dzieci, plakietka odsłania kolejne pokolenie, liczby na przyciskach", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  const buttons = sheet.getByRole("group", { name: "Pokaż na drzewie tylko" });
  await expect(buttons.getByRole("button", { name: /Pokaż przodków/ })).toHaveCount(0); // nie ma przodków
  const children = buttons.getByRole("button", { name: /Pokaż dzieci \(\d+\)/ });
  const n = Number((await children.getAttribute("aria-label"))!.match(/\d+/)![0]);
  await children.click();
  await expect(page.getByTestId("pasek-skupienia")).toContainText("Dzieci:");
  // Antoni, trzy żony i dzieci (w DOM są tylko karty widoczne na ekranie — na telefonie nie wszystkie).
  if (!isMobile) await expect(cards(page)).toHaveCount(n + 4);
  const before = await cards(page).count();
  await card(page, "Franciszek").first().getByTestId("rozwin-galaz").click();
  await expect.poll(() => cards(page).count()).toBeGreaterThan(before);

  // Osoba spoza tego widoku (wyszukiwarka) przywraca całe drzewo.
  if (!isMobile) await page.keyboard.press("Control+f");
  else await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await page.keyboard.type("piotr lecki");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("pasek-skupienia")).toHaveCount(0);
  await expect(card(page, "Piotr Łęcki")).toBeInViewport();
});

test("Esc kończy „Potomkowie” i wraca zapisany widok okna „Widok”", async ({ page, isMobile }) => {
  test.skip(isMobile, "klawiatura");
  await login(page, VIEWER);
  await page.evaluate(() => localStorage.setItem("drzewo:pokaz-tylko", JSON.stringify({ kind: "nazwisko", key: "zolkiewski" })));
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  await page.getByRole("button", { name: /Pokaż potomków/ }).click();
  await expect(page.getByTestId("pasek-skupienia")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
});

test("administrator wybiera rodzinę pokazywaną w samouczku", async ({ page, context, baseURL }) => {
  const sql = e2eSql();
  try {
    await adminSession(context, baseURL!);
    await page.goto("/admin");
    const form = page.getByTestId("rodzina-w-samouczku");
    for (const key of ["lecki", "zolkiewski"]) {
      await form.getByLabel("Nazwisko").selectOption(key);
      await form.getByRole("button", { name: "Zapisz" }).click();
      await expect(form.getByText("Samouczek pokazuje teraz tę rodzinę")).toBeVisible();
      await page.goto("/co-tu-mozna/rodzina");
      await expect(page).toHaveURL(new RegExp(`nazwisko=${key}`));
      await expect(page.getByTestId("pasek-widoku")).toBeVisible();
      await page.goto("/admin");
      await expect(form.getByLabel("Nazwisko")).toHaveValue(key);
    }
  } finally {
    await sql`delete from settings where key = 'tour_surname'`;
    await sql.end();
  }
});
