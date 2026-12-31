# Drzewo genealogiczne — prywatna strona rodzinna

Strona internetowa, na której rodzina ogląda i wspólnie uzupełnia swoje drzewo genealogiczne. Jest chroniona hasłem,
działa na telefonie i komputerze, a cały interfejs jest po polsku.

Założenia: dane rodziny leżą we własnej bazie, a nie w zewnętrznym serwisie; nikt nie zakłada konta — rodzina
dostaje jedno hasło do oglądania i drugie do edycji; drzewo liczące 150–500 osób mieści się na jednym płótnie.

![Drzewo rodziny na jednym płótnie](docs/zrzuty/drzewo.png)

> Na zrzutach i w repozytorium są wyłącznie dane przykładowe: fikcyjna rodzina Żółkiewskich i Łęckich
> oraz wygenerowane rysunki zamiast zdjęć.

## Co potrafi

- **Drzewo na jednym płótnie** — własny algorytm układu: pokolenia w wierszach, kilka małżeństw, adopcje,
  rodzeństwo przyrodnie; zwijanie gałęzi, widok jednej gałęzi lub jednego nazwiska, kolory gałęzi dziadków.
- **Karta osoby** — daty (także niepewne: „ok. 1890”, „przed 1900”), oś czasu życia, zdjęcia, dokumenty, grób
  z nawigacją.
- **Wachlarz przodków i wykres potomków.**
- **Oś czasu rodziny** z tłem historycznym, kalendarz rocznic, kronika i opowieści.
- **Mapa miejsc** (OpenStreetMap): urodzenia, śluby, groby, przemieszczanie się rodziny w czasie.
- **„Kim dla mnie jest?”** — polskie nazwy pokrewieństwa i powinowactwa (stryj, bratowa, pasierb…) ze ścieżką na drzewie.
- **Galeria i dokumenty** — skany z przepisaną treścią i tłumaczeniem, szukanie w treści, podpisy twarzy.
- **Edycja dla rodziny** — dodawanie krewnych prosto z drzewa, cofnij/ponów, pełna historia zmian, przywracanie
  stanu z wybranego dnia.
- **Import i eksport** — GEDCOM (m.in. z MyHeritage) i JSON, z podglądem zmian i rozpoznawaniem osób już obecnych w drzewie.
- **Dla starszych i na telefon** — większe litery, motyw dzienny i nocny, samouczek, działanie bez zasięgu.

| Karta osoby | Wachlarz przodków |
|---|---|
| ![Karta osoby](docs/zrzuty/karta-osoby.png) | ![Wachlarz przodków](docs/zrzuty/wachlarz.png) |

![Oś czasu rodziny z tłem historycznym](docs/zrzuty/os-czasu.png)

## Dostęp i bezpieczeństwo

- Trzy role: **podgląd**, **edycja** i **administrator** (hasło + kod jednorazowy TOTP). Bez kont i rejestracji.
- Strona nie jest indeksowana przez wyszukiwarki; bez hasła nie widać żadnych danych.
- Baza jest dostępna tylko z serwera; zdjęcia leżą w prywatnym magazynie i są podawane przez krótkotrwałe adresy.

Szczegóły techniczne: sekcja „Bezpieczeństwo w skrócie” niżej.

## Technologia

Next.js 16 (App Router) · TypeScript · Tailwind 4 · Supabase Postgres (Drizzle ORM) i Supabase Storage ·
React Flow · Leaflet + OpenStreetMap · Vitest i Playwright · wdrożenie na Vercel.

Dokumentacja: dane przykładowe — `docs/sample-family.md`, format importu JSON — `docs/import-format.md`,
projekty wyglądu — `docs/design/`.

## Uruchomienie lokalne

Wymagania: Node.js 22, pnpm 10, dostęp do bazy Postgres (Supabase albo lokalna).

```bash
pnpm install
```

Utwórz `.env.local` na podstawie `.env.example` (wpisz `DATABASE_URL`), potem:

```bash
pnpm db:migrate
```

```bash
pnpm set-password viewer
```

```bash
pnpm seed
```

```bash
pnpm dev
```

Strona działa pod http://localhost:3000. Zaloguj się hasłem, które ustawiłeś.

## Polecenia

| Polecenie | Co robi |
|---|---|
| `pnpm dev` | serwer deweloperski |
| `pnpm build` / `pnpm start` | build produkcyjny i jego uruchomienie |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm test` | testy jednostkowe (Vitest); z `TEST_DATABASE_URL` także integracyjne na prawdziwej bazie |
| `pnpm e2e` | Playwright (telefon 390×844 i komputer 1440×900); wymaga zbudowanej aplikacji (`pnpm build`) i bazy z hasłami testowymi |
| `pnpm db:generate` | generuje migrację SQL ze zmian w `src/lib/db/schema.ts` |
| `pnpm db:migrate` | wykonuje migracje z katalogu `drizzle/` |
| `pnpm set-password <viewer\|editor\|admin>` | ustawia hasło roli i unieważnia jej sesje |
| `pnpm seed` / `pnpm reset` | wczytuje dane przykładowe do pustej bazy / czyści dane i historię i wczytuje je od nowa |
| `pnpm seed:sql` | regeneruje `docs/sql/dane-przykladowe.sql` (do wklejenia w Supabase SQL Editor) |
| `pnpm gen:large` / `pnpm gen:large sql` | wczytuje duże drzewo testowe (500 fikcyjnych osób, zawsze takie samo) / regeneruje `docs/sql/duze-drzewo-500.sql` |

Testy integracyjne i e2e **czyszczą tabele** w bazie, na którą wskazują — nigdy nie kieruj ich na bazę produkcyjną.
Lokalnie użyj dwóch osobnych baz, np. `drzewo_test` (Vitest) i `drzewo_e2e` (Playwright).

## Jak zmienić hasło roli

1. Z panelu administratora: **Administracja → Hasła** (logowanie: `/logowanie/admin`, hasło + kod z aplikacji).
2. Z terminala: `pnpm set-password viewer` (albo `editor`) z ustawionym `DATABASE_URL` produkcji.

Pierwsza konfiguracja administratora i reset 2FA: sekcja „Wdrożenie” niżej.

Zmiana hasła wylogowuje wszystkie urządzenia zalogowane tą rolą (rośnie `session_version`).

## Jak przywrócić dane z kopii

- **Supabase (plan Pro)**: Project Settings → Database → Backups → wybierz dzień → **Restore**. Przywraca całą bazę
  do stanu z danego dnia.
- **Kopia JSON z e-maila** (E7, przycisk **Administracja → Wyślij kopię na e-mail**): nowa baza + migracje z `drizzle/`,
  potem **Administracja → Importuj plik…** → plik `drzewo-RRRR-MM-DD.json` (podgląd przed zapisem, te same identyfikatory).
  Zdjęć i skanów nie ma w kopii.
- **Pomyłka w drzewie**: **Historia → Cofnij tę zmianę** albo **Przywróć stan z dnia…** (bez kopii).

## Bezpieczeństwo w skrócie

Hasła wyłącznie jako hashe argon2id w tabeli `credentials`; sesje w bazie (ciasteczko zawiera losowy token, baza
tylko jego SHA-256); limit 5 nieudanych prób / 15 min na IP; ścisły CSP z nonce, HSTS, `frame-ancestors 'none'`,
`noindex`; RLS włączone na każdej tabeli bez polityk dla `anon`.

Bezpieczeństwo strony nie zależy od tajności kodu, tylko od haseł i kluczy w zmiennych środowiskowych. Ustaw długie,
losowe hasła dla każdej roli (także edycji) i nigdy nie zapisuj prawdziwych wartości w repozytorium.

## Wdrożenie (Vercel + Supabase)

1. Supabase: nowy projekt, a potem po kolei pliki z katalogu `drizzle/` w SQL Editor (albo `pnpm db:migrate`
   z `DATABASE_URL` projektu).
2. Vercel: import repozytorium i zmienne środowiskowe z `.env.example` (`DATABASE_URL`, `APP_ENCRYPTION_KEY`,
   `ADMIN_SETUP_CODE`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`; opcjonalnie `ADMIN_EMAIL`,
   `RESEND_API_KEY`).
3. Hasła podglądu i edycji: `pnpm set-password viewer`, `pnpm set-password editor`.
4. Administrator: `/logowanie/admin` — pierwsza konfiguracja wymaga `ADMIN_SETUP_CODE` i aplikacji z kodami (TOTP).
   Po konfiguracji usuń tę zmienną.
5. Dane przykładowe: `docs/sql/dane-przykladowe.sql` w SQL Editor albo `pnpm seed`. Przed wczytaniem własnych danych:
   `docs/sql/wyczysc-przed-prawdziwymi-danymi.sql`.
6. Program `public/drzewo-wyslij.py` (wysyłanie z folderu na komputerze): wpisz w nim adres własnej strony albo
   podawaj `--strona`.

## Polecane narzędzia

Do samych badań genealogicznych (poza tą stroną) polecam skill dla Claude
[genealogy-research](https://github.com/sliday/genealogy-research) autorstwa sliday: pomaga szukać w księgach
parafialnych i aktach USC, odczytywać stare pismo, pisać do archiwów oraz porządkować wyniki (cytowanie źródeł,
pliki GEDCOM i CSV). To osobny projekt innego autora; ta strona działa bez niego.

## Licencja

Kod jest dostępny na licencji MIT — zobacz plik `LICENSE`.
