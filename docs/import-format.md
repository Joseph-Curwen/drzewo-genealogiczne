# Format importu JSON

Plik JSON wczytywany w **Administracja → Import i eksport danych → Importuj plik…**. Ten sam format ma:

- **eksport JSON** („Pobierz kopię JSON”) — pełna kopia danych, każdy obiekt z `id`;
- dane przykładowe (`tests/fixtures/sample-family.json`);
- wynik odczytu pliku GEDCOM (import GEDCOM idzie tą samą drogą).

Przed zapisem zawsze jest **podgląd** (liczby, osoby rozpoznane w drzewie, błędy, ostrzeżenia). Cały import to **jedna
zmiana w historii** — cofa się ją jednym kliknięciem („Cofnij import” albo Historia zmian).

## Zasady

- Każdy obiekt ma `key` (dowolny tekst, np. `"jan-1890"`) albo `id` (UUID). Odwołania (`a`, `b`, `child`, `place`,
  `persons`, `event`, `link`…) podają `key` **albo** `id`.
- **Osoby z drzewa** można wskazać wprost ich `id` (np. skopiowanym z adresu `/drzewo?osoba=<id>`) — nie trzeba ich
  wtedy wypisywać w `persons`.
- Osoba z pliku bez `id` jest **dopasowywana** do drzewa: to samo imię i nazwisko (bez względu na polskie znaki), zgodna
  płeć, zgodne lata urodzenia i śmierci (±2 lata), dopasowani krewni. Pewne dopasowania dzieją się same, niepewne
  czekają na decyzję na podglądzie.
- **Nic nie jest nadpisywane.** U dopasowanej osoby import uzupełnia tylko puste pola i dodaje nowe zdarzenia; różnice
  (np. inna data śmierci) pokazuje podgląd. Urodzenie, chrzest, bierzmowanie, śmierć i pochówek — najwyżej jedno na osobę.
- Pola puste można pominąć. Nieznane pole = błąd (literówka nie przepada po cichu).
- Pliki (zdjęcia, skany) **nie** są częścią importu — wgrywa się je w karcie osoby. Sekcja `media` z eksportu (opisy, przepisana treść) jest pomijana.

## Daty

`"1852-03-12"` · `"1852-03"` · `"1852"` · `"ok 1852"` (też `"ok. 1852"`) · `"przed 1900"` · `"po 1900-05"` · `"1890..1895"`

## Struktura

```json
{
  "places": [
    { "key": "brzezno", "name": "Brzeźno", "kind": "miejscowosc", "details": "pow. sokołowski", "lat": 52.214, "lng": 22.038 }
  ],
  "persons": [
    {
      "key": "jan",
      "givenNames": ["Jan", "Józef"],
      "surname": "Kowalski",
      "birthSurname": null,
      "otherSurnames": [],
      "nickname": "Jasiek",
      "sex": "M",
      "living": false,
      "occupation": "kowal",
      "bio": "Notatka (akapity, **pogrubienie**, *kursywa*).",
      "events": [
        { "key": "jan-ur", "type": "urodzenie", "date": "ok 1890", "place": "brzezno" },
        { "type": "pochowek", "date": "1950-03-02", "place": "brzezno", "cemeterySection": "A", "graveRow": "3", "graveNumber": "12",
          "graveLat": 52.2161, "graveLng": 22.0425 },
        { "type": "inne", "customLabel": "Udział w powstaniu", "date": "1920", "description": "…" }
      ]
    },
    { "key": "anna", "givenNames": ["Anna"], "surname": "Kowalska", "birthSurname": "Nowak", "sex": "K" }
  ],
  "unions": [
    {
      "key": "jan+anna",
      "a": "jan",
      "b": "anna",
      "type": "malzenstwo",
      "orderA": 1,
      "orderB": 1,
      "end": "smierc",
      "notes": "…",
      "events": [{ "type": "slub_koscielny", "date": "1912-05", "place": "brzezno" }],
      "children": [
        { "child": "3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e", "relation": "biologiczne", "birthOrder": 1 },
        { "child": "piotr", "relation": "adoptowane", "primary": true }
      ]
    }
  ],
  "guardianships": [{ "child": "piotr", "guardian": "anna", "note": "Wychowywany przez ciotkę." }],
  "links": [
    { "key": "nekrolog", "url": "https://example.org/nekrolog", "title": "Nekrolog", "kind": "nekrolog", "persons": ["jan"] }
  ],
  "citations": [{ "event": "jan-ur", "link": "nekrolog", "page": 7, "reference": "akt nr 14/1890", "note": "…" }]
}
```

## Wartości

| Pole | Wartości |
|---|---|
| `sex` | `M`, `K`, `N` (nieznana) |
| `living` | `true` / `false` — ręczne „żyje / nie żyje”; brak = liczone z dat |
| `places[].kind` | `miejscowosc`, `parafia`, `cmentarz`, `inne` |
| `events[].type` (osoba) | `urodzenie`, `chrzest`, `bierzmowanie`, `smierc`, `pochowek`, `edukacja`, `praca`, `sluzba_wojskowa`, `przeprowadzka`, `emigracja`, `odznaczenie`, `inne` (wymaga `customLabel`) |
| `events[].type` (związek) | `zareczyny`, `slub`, `slub_cywilny`, `slub_koscielny`, `rozwod`, `separacja`, `inne` |
| `unions[].type` | `malzenstwo`, `nieformalny`, `nieznany` |
| `unions[].end` | `smierc`, `rozwod`, `separacja`, `brak` (trwa) |
| `unions[].a`, `b` | osoba albo `null` (drugi rodzic nieznany) |
| `orderA`, `orderB` | który to związek tej osoby (1., 2., …) — przy osobie z drzewa liczony sam; na stronie rozstrzygają daty, numer tylko bez dat |
| `children[].relation` | `biologiczne`, `adoptowane`, `przysposobione`, `wychowanek` |
| `children[].primary` | `false` = rodzina dodatkowa (linia przerywana, np. biologiczna przy adopcji); dziecko, które ma już rodzinę główną, dostaje dodatkową automatycznie |
| `links[].kind` | `wikipedia`, `artykul`, `nekrolog`, `baza`, `grob`, `inne` |
| `citations[]` | dokładnie jedno z `event` / `person` / `union` i jedno z `link` / `media` (`media` = `id` pliku już wgranego) |

## Przykład: dopisanie notatek do istniejącego drzewa

```json
{
  "persons": [
    { "key": "feliks", "givenNames": ["Feliks"], "surname": "Żółkiewski", "sex": "M",
      "events": [{ "type": "urodzenie", "date": "ok 1878" }, { "type": "emigracja", "date": "1905", "description": "Do Chicago." }] }
  ],
  "unions": [
    { "key": "rodzice", "a": "<id ojca z drzewa>", "b": "<id matki z drzewa>", "children": [{ "child": "feliks" }] }
  ]
}
```

Związek tej samej pary, który już jest w drzewie, zostanie rozpoznany — Feliks dołączy jako kolejne dziecko.

## GEDCOM

Import czyta GEDCOM 5.5/5.5.1 w UTF-8 (z BOM i bez), ANSEL, Windows-1250 i UTF-16, z tagami MyHeritage (`_UID`,
`_MARNM`, `_FREL`/`_MREL`, wiele `FAMS`), daty `ABT`/`EST`/`CAL`/`BEF`/`AFT`/`BET … AND …`/`FROM … TO …`. Zdjęcia
z adresem internetowym (`OBJE`/`FILE https://…`) stają się linkami przy osobie; źródła z adresem — dowodami; źródła bez
adresu — tekstem w opisie zdarzenia. Niezrozumiałe daty trafiają do opisu zdarzenia, a podgląd o nich ostrzega.

Eksport GEDCOM (UTF-8 z BOM) używa tagów standardowych, a to, czego GEDCOM nie zna, zapisuje rozszerzeniami z „_”
(`_EVTYPE`, `_GRAV`, `_TYPE`, `_END`, `_ORD`, `_REL`, `_PRIMARY`, `_LIVING`, `_PAGE`) — inne programy je pomijają, a ponowny
import do Drzewa jest bez strat (te same identyfikatory osób i związków przez `_UID`).
