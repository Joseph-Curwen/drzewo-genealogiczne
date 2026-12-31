# Dane przykładowe — fikcyjna rodzina Żółkiewskich i Łęckich

Wszystkie osoby, daty i zdarzenia są **zmyślone**. Źródło: `tests/fixtures/sample-family.json` (to samo dla `pnpm seed`,
`pnpm reset`, testów i pliku `docs/sql/dane-przykladowe.sql`). Po zmianie pliku JSON: `pnpm seed:sql`.

37 osób, 16 związków, 6 pokoleń (1832–1985), 10 miejsc, 5 linków, 5 dowodów, 1 opieka. Ustawienie `me_person_id` („Ja”) = **Piotr Łęcki** (ur. 1974) — zapisane w danych, ale interfejs go nie pokazuje.

## Pokolenia (skrót)

```
Tomasz Łęcki (ok. 1832–1895) ═ Ewa z d. Mazur (1838 – po 1900)
├─ Wojciech Łęcki (1862–1898) ═ Agnieszka z d. Nowicka (1868–1940)            ← 1. małżeństwo Agnieszki
│  └─ Stanisław Łęcki (1890–1944) ═ Bronisława z d. Kamińska (1895–1960)
│     ├─ Kazimierz „Kazik” (1921–1999) ═══╗  kuzyni 2. stopnia
│     ├─ Irena (1925–2004) ─ [ojciec nieznany] → Jerzy (1946), wychowywany przez babcię Bronisławę
│     ├─ Danuta (1925–2011) ═ Henryk Sowa → Krystyna (1952, adoptowana)       ← bliźnięta Irena i Danuta
│     └─ N.N. (zm. 1927) — dziecko bez imienia i daty urodzenia
└─ Teofila Łęcka (1865–1931) ═ Michał Brzeski (1860/1862–1925)
   └─ Leokadia Brzeska (1893–1970) ═ Franciszek Żółkiewski (1886–1952)
      └─ Maria Żółkiewska (1922–2008) ═══╝ ═ Kazimierz Łęcki (ślub 1946)
         ├─ Andrzej Łęcki (1948) ═ Ewa z d. Malinowska (1950)  — rozwód 1980
         │  ├─ Piotr (1974) „Ja” ═ Anna z d. Kowalska (2000)
         │  └─ Magdalena (1977) — adoptowana przez ojczyma
         └─ Barbara Łęcka (1951) ─ związek nieformalny ─ Ryszard Zając → Karolina Zając (1979)

Ewa (z d. Malinowska) ═ Tadeusz Wróbel (1983): Magdalena (adopcja, rodzina główna), Tomasz Wróbel (1985)
                                                Piotr — pasierb Tadeusza, bez adopcji

Antoni Józef Żółkiewski (1852–1921), wdowiec, trzy małżeństwa:
  1. Marianna z d. Kowalczyk (ok. 1855–1884): Jan (1876–1939) ═ Weronika Lis → Władysław (1905–1944); Katarzyna (brak dat)
  2. Rozalia z d. Wiśniewska (1860–1899): Franciszek (1886–1952); Zofia „Zosia” (1889 – po 1950, emigracja do Chicago)
  3. Agnieszka — wdowa po Wojciechu Łęckim (jej 2. małżeństwo): Helena (1903–1985), nauczycielka
```

## Przypadki wymagane w specyfikacji

| Przypadek | Gdzie |
|---|---|
| Dwa (tu: trzy) małżeństwa wdowca, dzieci z każdego | Antoni Żółkiewski — 3 związki, `order_a` 1/2/3 |
| Wdowa z powtórnym ślubem | Agnieszka: Wojciech Łęcki (1.) → Antoni Żółkiewski (2.) |
| Rodzeństwo przyrodnie (wyliczane) | Helena ↔ Stanisław (ta sama matka), Helena ↔ Jan/Franciszek (ten sam ojciec) |
| Rozwód | Andrzej i Ewa (zdarzenie „rozwód” 1980, `end_reason = rozwod`) |
| Związek nieformalny | Barbara Łęcka i Ryszard Zając |
| Nieznany ojciec | Irena Łęcka → Jerzy (związek z jednym partnerem, typ „nieznany”) |
| Adopcja | Krystyna Sowa (tylko rodzina adopcyjna) |
| Dziecko z poprzedniego małżeństwa — z adopcją i bez | Magdalena (adoptowana przez ojczyma, 2 związki, rodzina główna = adopcyjna) i Piotr (pasierb bez adopcji) |
| Bliźnięta | Irena i Danuta, 5 maja 1925 |
| Małżeństwo kuzynów 2. stopnia (pedigree collapse) | Kazimierz Łęcki i Maria Żółkiewska — wspólni pradziadkowie Tomasz i Ewa |
| Opieka bez adopcji („wychowywany przez”) | Jerzy ← babcia Bronisława |
| Daty niepewne | „ok. 1832”, „przed 1882”, „po 1900”, „1860/1862” (między), „marzec 1976”, sam rok |
| Brak dat | Katarzyna Żółkiewska; N.N. Łęcki ma tylko rok śmierci |
| Osoba bez imienia | N.N. Łęcki (zm. 1927) |
| Grób z GPS | Antoni: Cmentarz parafialny w Brzeźnie, kwatera A, rząd 3, nr 12, współrzędne |
| Zdarzenie „inne” | Tomasz: „Udział w powstaniu styczniowym” |
| Emigracja, przeprowadzka, edukacja, służba wojskowa | Zofia (Chicago), Jan (Łódź), Helena (seminarium), Władysław (1939) |
| Przydomek, inne nazwiska | „Kazik”, „Zosia”; Agnieszka i Ewa mają `other_surnames` |
| Dowody (do zdarzenia, osoby i związku) | akt ślubu 1875 (strona 7), grób, Wikipedia, nekrolog, zapowiedzi 1946 |
| Linki wszystkich rodzajów | Wikipedia, nekrolog, baza, grób, artykuł |

**Zdjęcia i dokumenty (E4)** — 6 zastępczych plików (rysunki z napisem „przykładowe”, żadnych zdjęć prawdziwych osób),
`src/lib/seed/pliki/`, generowane przez `scripts/gen-sample-media.mjs`, opis w sekcji `media`/`mediaCitations` pliku
`tests/fixtures/sample-family.json`:

| Plik | Przypadek |
|---|---|
| Portret Antoniego | zdjęcie profilowe z przycięciem, twarz zaznaczona |
| Zdjęcie rodzinne (ok. 1895) | 4 osoby z ramkami twarzy: Antoni, Rozalia, Franciszek, Zofia — widoczne w galerii każdej z nich |
| Nagrobek Antoniego | rodzaj „nagrobek”, przypięty do pochówku (grób z GPS) — Antoni ma więc 3 zdjęcia |
| Skan metryki chrztu | dokument-obraz, dowód przy chrzcie Antoniego („akt chrztu nr 23/1852”) |
| Zrzut ekranu z bazy | dokument-obraz, dowód przy urodzeniu Jana (1876) |
| Księga małżeństw (PDF, 3 strony) | dowód przy ślubie Antoniego i Marianny — strona 2 |

Pliki nie są w `docs/sql/dane-przykladowe.sql` (muszą trafić do magazynu): lokalnie wgrywa je `pnpm reset`, w testach e2e
globalny setup, na produkcji przycisk w panelu administratora.
