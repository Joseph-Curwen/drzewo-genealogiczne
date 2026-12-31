#!/usr/bin/env python3
"""Wysyłanie folderu badań na stronę „Drzewo genealogiczne” i pobieranie tego, co rodzina dodała na stronie.

Wymaga tylko Pythona 3.9+ (bez instalowania czegokolwiek). Polecenia:

  python3 drzewo-wyslij.py sprawdz --folder "/ścieżka/do/folderu"
      Porównuje folder ze stroną. NICZEGO nie zapisuje. Na końcu podaje KOD potrzebny do wysłania.

  python3 drzewo-wyslij.py wyslij --folder "…" --kod KOD
      Wysyła dokładnie to, co pokazało „sprawdz” (z tymi samymi opcjami). Bez kodu nie działa.

  python3 drzewo-wyslij.py pobierz --folder "…"
      Zapisuje w podfolderze „ze-strony” kopię drzewa oraz to, co rodzina dodała, zmieniła lub usunęła.

Opcje dla „sprawdz” i „wyslij”:
  --konflikt KODKONFLIKTU=folder    zostaje wersja z folderu (można podać wiele razy)
  --konflikt KODKONFLIKTU=strona    zostaje wersja ze strony
  --pozostale-konflikty folder|strona   jedna decyzja dla wszystkich pozostałych konfliktów
  --usun "zrodla/…/plik.jpg"  albo  --usun C12   usuwa ze strony plik/ciekawostkę/opowieść, których nie ma już w folderze

Przepisane dokumenty (nieobowiązkowe): plik „tresci.csv” obok „pliki.csv”, UTF-8, średniki, nagłówki:
  nazwa pliku;treść;tłumaczenie
  „nazwa pliku” dokładnie jak w pliki.csv; „treść” = tekst w języku oryginału, „tłumaczenie” = po polsku. Tekst w cudzysłowie
  może mieć wiele linii (cudzysłów w środku podwojony: ""). Jedno z pól może być puste. Brak wiersza niczego nie usuwa;
  wiersz z pustymi polami usuwa treść ze strony.

Fragmenty skanów (nieobowiązkowe): „fragmenty.csv” — na stronie stuknięcie w nazwę przybliża to miejsce na skanie. Nagłówki:
  nazwa pliku;nazwa fragmentu;x;y;szerokość;wysokość
  Liczby w procentach obrazu (0–100): x i y to lewy górny róg, np. 12,5;40;30;6. Tylko obrazy, nie PDF. Kolejność wierszy =
  kolejność na stronie. Wiersz, którego już nie ma, usuwa fragment ze strony (gdy nikt go tam nie zmienił).

Opowieści i rozdziały kroniki (nieobowiązkowe): „opowiesci.csv”. Nagłówki:
  stały numer;rodzaj;data;tytuł;treść;_UID osób;pliki;źródło;pewność
  rodzaj: opowieść (na osi czasu) albo rozdział (w Kronice; kolejność wg numeru, np. R1, R2). Data jak w pliki.csv, może być
  pusta. „pliki” = nazwy z pliki.csv rozdzielone znakiem |. W treści: pusta linia = nowy akapit, ## Śródtytuł, **mocno**,
  *kursywa*, [plik 2] w osobnej linii = obraz drugiego pliku z tej listy, [[treść]] = przypis. Numerów nie zmieniać.

Ocena ciekawostek (nieobowiązkowa): ostatnia, szósta kolumna „ciekawość” w ciekawostki.csv, od 1 do 5 (5 = najciekawsza dla
  rodziny). Strona pokazuje ciekawostki od najciekawszych, nieocenione na końcu. „sprawdz” wymienia te bez oceny.

Klikalne źródła: w kolumnach „źródło” i „treść” (ciekawostki, opowieści) oraz w notatkach o osobach linkiem staje się nazwa pliku
  dokładnie jak w pliki.csv (na stronie widać jego opis), numer (C72, O5, R1), adres www, a także opis lub źródło z pliki.csv
  powtórzone słowo w słowo. Kilka źródeł rozdziela średnik. Własny podpis: [opis](plik, numer albo adres). Źródła, z których
  nie da się zrobić linku, wymienia „sprawdz”.

Klucz: plik „drzewo-klucz.txt” z panelu administratora, w folderze domowym albo w Pobranych (Downloads).
Klucza nie wolno wklejać do czatu, wypisywać na ekran ani trzymać w folderze badań.
"""
import argparse
import concurrent.futures
import csv
import gzip
import hashlib
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SITE = "https://twoja-strona.example"  # adres własnej strony: wpisz tutaj albo podaj --strona / zmienną DRZEWO_STRONA
DIRECT_MAX = 4 * 1000 * 1000  # większe pliki idą wprost do magazynu
PDF_MAX = 45 * 1024 * 1024
MIME = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf"}
TABLES = ("pliki.csv", "ciekawostki.csv", "wycofane.csv")
OPTIONAL = ("tresci.csv", "fragmenty.csv", "opowiesci.csv")  # nieobowiązkowe
NAMES = {
    "person": "osoby", "union": "rodziny", "event": "daty i wydarzenia", "place": "miejsca", "unionChild": "powiązania rodzic–dziecko",
    "guardianship": "opieka", "link": "adresy źródeł", "linkPerson": "linki przy osobach", "citation": "dowody przy faktach",
    "media": "pliki", "mediaTag": "osoby na plikach", "curiosity": "ciekawostki", "curiosityPerson": "osoby przy ciekawostkach",
    "mediaRegion": "fragmenty skanów", "story": "opowieści i rozdziały", "storyPerson": "osoby w opowieściach", "storyMedia": "pliki w opowieściach",
}


class Problem(Exception):
    """Błąd z komunikatem dla człowieka."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # klucz nie może powędrować pod inny adres
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def nfc(text):
    return unicodedata.normalize("NFC", text)


def find_key():
    env = os.environ.get("DRZEWO_KLUCZ_PLIK")
    home = Path.home()
    places = [Path(env)] if env else [home / "drzewo-klucz.txt", *(home / d / "drzewo-klucz.txt" for d in ("Downloads", "Pobrane"))]
    for p in places:
        if p.is_file():
            m = re.search(r"drzewo_[A-Za-z0-9_-]{43}", p.read_text("utf-8", "ignore"))
            if m:
                return m.group(0)
            raise Problem(f"Plik {p} nie zawiera klucza. Utwórz nowy klucz na stronie: Administracja → Wysyłanie z folderu badań.")
    raise Problem(
        "Nie ma pliku drzewo-klucz.txt. Zaloguj się na stronie jako administrator → Administracja → „Wysyłanie z folderu badań” → "
        "„Utwórz klucz”, a pobrany plik zostaw w Pobranych albo przenieś do folderu domowego."
    )


class Site:
    def __init__(self, base, key):
        host = urllib.parse.urlsplit(base)
        if host.scheme != "https" and host.hostname not in ("127.0.0.1", "localhost"):
            raise Problem("Adres strony musi zaczynać się od https://")
        self.base, self.key = base.rstrip("/"), key

    def call(self, method, path, body=None, headers=None, timeout=310, tries=3):
        url = urllib.parse.urljoin(self.base + "/", path)
        ours = url.startswith(self.base + "/")
        last = "brak odpowiedzi"
        for n in range(tries):
            if n:
                time.sleep(2 * n)
            req = urllib.request.Request(url, data=body, method=method, headers=dict(headers or {}))
            req.add_header("User-Agent", "drzewo-wyslij")
            if body is not None and not req.has_header("Content-type"):
                # Bez tego Python podaje typ formularza, a Vercel odrzuca wtedy duże zapytanie błędem 400.
                req.add_header("Content-Type", "application/octet-stream")
            if ours:
                req.add_header("Authorization", "Bearer " + self.key)
            try:
                with OPENER.open(req, timeout=timeout) as r:
                    return r.read()
            except urllib.error.HTTPError as e:
                text = e.read()
                try:
                    data = json.loads(text)
                except ValueError:
                    data = {}
                if e.code == 409 and "report" in data:
                    return text
                message = data.get("error") or data.get("message") or f"błąd {e.code}"
                if e.code < 500 and e.code != 429:
                    raise Problem(message)
                last = message
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                reason = getattr(e, "reason", e)
                last = str(reason)
                if "CERTIFICATE_VERIFY_FAILED" in last:
                    raise Problem("Python nie ma certyfikatów. Na Macu uruchom raz „Install Certificates.command” z folderu Python w Programach.")
        raise Problem(f"Strona nie odpowiada ({last}). Spróbuj za kilka minut.")

    def json(self, method, path, data=None, **kw):
        body = None if data is None else json.dumps(data, ensure_ascii=False).encode("utf-8")
        return json.loads(self.call(method, path, body, {"Content-Type": "application/json"}, **kw))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return h.hexdigest()


def read_text(path):
    if not path.is_file():
        raise Problem(f"Nie ma pliku {path.name} w folderze {path.parent}.")
    try:
        return path.read_bytes().decode("utf-8")
    except UnicodeDecodeError:
        raise Problem(f"{path.name} nie jest zapisany w UTF-8.")


def table(text):
    return csv.reader(io.StringIO(text.lstrip("\ufeff"), newline=""), delimiter=";")


def read_folder(root):
    texts = {name: read_text(root / name) for name in ("rodzina.ged", *TABLES)}
    # Mac zapisuje nazwy z polskimi znakami inaczej niż Windows — porównujemy w jednej postaci.
    on_disk = {}
    for d, _dirs, names in os.walk(root / "zrodla"):
        for n in names:
            p = Path(d) / n
            on_disk[nfc(p.relative_to(root).as_posix())] = p
    texts["pliki.csv"] = nfc(texts["pliki.csv"])
    for name in OPTIONAL:
        texts[name] = nfc(read_text(root / name)) if (root / name).is_file() else None
    rows = table(texts["pliki.csv"])
    next(rows, None)
    listed = [r[0].strip() for r in rows if r and r[0].strip()]
    for p in listed:
        if p.startswith("/") or ":" in p.split("/")[0] or "\\" in p or ".." in p.split("/"):
            raise Problem(f"pliki.csv: „{p}” nie jest ścieżką wewnątrz folderu.")
    found = {p: on_disk.get(p) or (root / p if (root / p).is_file() else None) for p in listed}
    paths = [(p, f) for p, f in found.items() if f]
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        shas = list(pool.map(lambda x: sha256(x[1]), paths))
    files = [{"path": p, "sha": s, "size": f.stat().st_size} for (p, f), s in zip(paths, shas)]
    unlisted = sorted(p for p in on_disk if p not in found and Path(p).suffix.lower() in MIME)
    return texts, files, dict(paths), unlisted


def request_body(texts, files, args, code=None):
    conflicts = {}
    for c in args.konflikt:
        m = re.fullmatch(r"([0-9a-f]{8})=(folder|strona)", c)
        if not m:
            raise Problem(f"Nieprawidłowa opcja --konflikt {c} (wzór: --konflikt a1b2c3d4=folder).")
        conflicts[m.group(1)] = m.group(2)
    decisions = {"conflicts": conflicts, "remove": [nfc(u) for u in args.usun]}
    if args.pozostale_konflikty:
        decisions["otherConflicts"] = args.pozostale_konflikty
    body = {"gedcom": texts["rodzina.ged"], **{n[:-4]: texts[n] for n in (*TABLES, *OPTIONAL)}, "files": files, "decisions": decisions}
    if code:
        body["odcisk"] = code
    return gzip.compress(json.dumps(body, ensure_ascii=False).encode("utf-8"))


def section(title, lines, limit=40):
    if not lines:
        return
    print(f"\n{title} ({len(lines)}):")
    for line in lines[:limit]:
        print("  - " + line)
    if len(lines) > limit:
        print(f"  … i {len(lines) - limit} więcej (cała lista: ze-strony/ostatnie-sprawdzenie.json)")


def show(report, unlisted):
    c = report["counts"]
    print(f"W folderze: osoby {c['osoby']}, rodziny {c['rodziny']}, pliki {c['pliki']}, ciekawostki {c['ciekawostki']}, przepisane dokumenty {c.get('tresci', 0)}, "
          f"fragmenty skanów {c.get('fragmenty', 0)}, opowieści i rozdziały {c.get('opowiesci', 0)}.")
    section("BŁĘDY — trzeba poprawić w folderze", report["errors"])
    if report["errors"]:
        return
    print("\nCo się zmieni na stronie:")
    if not report["zmian"]:
        print("  nic — strona jest zgodna z folderem.")
    for entity, name in NAMES.items():
        t = report["tally"].get(entity)
        if t and any(t.values()):
            print(f"  {name}: nowe {t['nowe']}, zmienione {t['zmienione']}, usunięte {t['usuniete']}")
    if report["wycofane"]:
        print(f"  wycofane _UID (przeniesione na następcę albo usunięte): {report['wycofane']}")
    if report["doWgrania"]:
        print(f"  do wgrania plików: {len(report['doWgrania'])}")
    section(
        "KONFLIKTY — zmienione i w folderze, i na stronie; o każdym decyduje właściciel",
        [f"[{x['code']}] {x['what']}, {x['field']}: na stronie „{x['site']}”, w folderze „{x['folder']}”" for x in report["conflicts"]],
    )
    section(
        "Rozstrzygnięte konflikty (druga wersja przepada)",
        [f"{x['what']}, {x['field']}: zostaje wersja {'z folderu' if x['decision'] == 'folder' else 'ze strony'}; na stronie „{x['site']}”, w folderze „{x['folder']}”" for x in report.get("resolved", [])],
    )
    section("Znikną ze strony, bo nie ma ich już w folderze (nikt ich na stronie nie zmieniał)", report["removals"])
    section(
        "Nie ma ich w folderze, ale ZOSTAJĄ na stronie",
        [x["what"] + (f"  (usunięcie: --usun \"{x['key']}\")" if x["removable"] else "  (usunięcie: wpis w wycofane.csv)") for x in report["vanished"]],
    )
    section("Uwagi", report["warnings"])
    section("Pliki w folderze „zrodla”, których nie ma w pliki.csv (nie zostaną wysłane)", unlisted, 20)


def save_report(root, report):
    out = root / "ze-strony"
    out.mkdir(exist_ok=True)
    (out / "ostatnie-sprawdzenie.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf-8")


def upload(site, item, path, kind):
    mime = MIME.get(path.suffix.lower())
    size = path.stat().st_size
    if not mime:
        raise Problem("nieobsługiwany rodzaj pliku (dozwolone: JPG, PNG, WebP, PDF).")
    if mime == "application/pdf" and size > PDF_MAX:
        raise Problem("PDF może mieć najwyżej 45 MB — podziel go na części.")
    data = path.read_bytes()
    if mime != "application/pdf" and size <= DIRECT_MAX:
        site.call("PUT", f"/api/wysylanie/plik?id={item['id']}&rodzaj={kind}", data, {"Content-Type": mime}, timeout=90)
        return
    if mime == "image/png":
        raise Problem("PNG większy niż 4 MB — zapisz go jako JPG.")
    ask = {"id": item["id"], "mime": mime, "rodzaj": kind}
    url = site.json("POST", "/api/wysylanie/adres", ask, timeout=90)["url"]
    site.call("PUT", url, data, {"Content-Type": mime}, timeout=600, tries=1)
    site.json("POST", "/api/wysylanie/adres", {**ask, "gotowe": True}, timeout=90)


def upload_all(site, items, paths, texts):
    rows = table(texts["pliki.csv"])
    kinds = {r[0].strip(): "zdjecie" if len(r) > 2 and r[2].strip().lower() == "zdjęcie" else "dokument" for r in rows if r}
    failed, done = [], 0
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        jobs = {}
        for i in items:
            def job(i=i):
                try:
                    upload(site, i, paths[i["path"]], kinds.get(i["path"], "dokument"))
                except Problem:
                    # Jedna powtórka od początku (np. zerwane połączenie w połowie dużego PDF-a).
                    time.sleep(3)
                    upload(site, i, paths[i["path"]], kinds.get(i["path"], "dokument"))
            jobs[pool.submit(job)] = i
        for f in concurrent.futures.as_completed(jobs):
            done += 1
            if f.exception():
                failed.append(f"{jobs[f]['path']}: {f.exception()}")
            if done % 25 == 0 or done == len(items):
                print(f"  pliki: {done} z {len(items)}", flush=True)
    if failed:
        section("Nie udało się wgrać", failed)
        raise Problem("Nic nie zapisano w drzewie. Wgrane pliki czekają na serwerze 7 dni — uruchom to samo polecenie jeszcze raz.")


def cmd_check(site, root, args):
    texts, files, _paths, unlisted = read_folder(root)
    report = json.loads(site.call("POST", "/api/wysylanie/sprawdz", request_body(texts, files, args)))
    save_report(root, report)
    show(report, unlisted)
    if report["errors"]:
        raise Problem("Folder ma błędy. Nic nie zostało zapisane.")
    if report["conflicts"]:
        print("\nNajpierw zapytaj właściciela o konflikty i uruchom „sprawdz” ponownie z jego decyzjami (--konflikt …). Nic nie zostało zapisane.")
    elif report["zmian"] or report["zapamietac"]:
        if not report["zmian"]:
            print("  (trzeba tylko zapamiętać stan folderu, np. decyzję o konflikcie)")
        print(f"\nNic jeszcze nie zapisano. Po zgodzie właściciela: wyslij --kod {report['odcisk']} (z tymi samymi opcjami).")


def cmd_send(site, root, args):
    if not args.kod:
        raise Problem("Najpierw „sprawdz”, pokaż wynik właścicielowi, a po jego zgodzie: wyslij --kod KOD.")
    texts, files, paths, _ = read_folder(root)
    report = json.loads(site.call("POST", "/api/wysylanie/sprawdz", request_body(texts, files, args)))
    if report["errors"]:
        show(report, [])
        raise Problem("Folder ma błędy. Nic nie zostało zapisane.")
    if report["odcisk"] != args.kod:
        raise Problem("Folder albo strona zmieniły się od czasu sprawdzenia (albo podano inne opcje). Uruchom „sprawdz” jeszcze raz. Nic nie zapisano.")
    if report["doWgrania"]:
        print(f"Wgrywam pliki ({len(report['doWgrania'])})…", flush=True)
        upload_all(site, report["doWgrania"], paths, texts)
    print("Zapisuję…", flush=True)
    # Bez powtórek: po zerwanym połączeniu zapis mógł się udać — powie to ponowne „sprawdz”.
    res = json.loads(site.call("POST", "/api/wysylanie/zapisz", request_body(texts, files, args, args.kod), tries=1))
    if not res["ok"]:
        raise Problem(res["error"])
    n = res["naStronie"]
    print(f"Gotowe. Na stronie jest teraz: osoby {n['osoby']}, rodziny {n['rodziny']}, pliki {n['pliki']}, ciekawostki {n['ciekawostki']}, przepisane dokumenty {n.get('tresci', 0)}, "
          f"fragmenty skanów {n.get('fragmenty', 0)}, opowieści i rozdziały {n.get('opowiesci', 0)} (razem z dodanymi przez rodzinę).")
    print("Całe wysłanie można cofnąć na stronie: Historia → „Wysłano dane z folderu badań…” → Cofnij.")


def cell(value):
    """Tekst zaczynający się jak formuła Excel by wykonał — apostrof zostawia go zwykłym tekstem."""
    text = str(value or "")
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def cmd_fetch(site, root, args):
    copy = json.loads(gzip.decompress(site.call("GET", "/api/wysylanie/ze-strony")))
    out = root / "ze-strony"
    (out / "pliki").mkdir(parents=True, exist_ok=True)

    def write(name, text):
        tmp = out / (name + ".tmp")
        tmp.write_bytes(text.encode("utf-8"))
        tmp.replace(out / name)

    write("drzewo.json", copy["json"])
    write("drzewo.ged", copy["gedcom"])
    changes = copy["zmianyRodziny"]
    tmp = out / "zmiany-rodziny.csv.tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_ALL)
        w.writerow(["rodzaj", "co", "pole", "w folderze", "na stronie", "_UID"])
        for z in changes:
            w.writerow([cell(x) for x in (z["rodzaj"], z["co"], z.get("pole"), z.get("wFolderze"), z.get("naStronie"), z["uid"].replace("-", "").upper())])
    tmp.replace(out / "zmiany-rodziny.csv")
    with open(out / "pliki-rodziny.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_ALL)
        w.writerow(["nazwa pliku", "opis", "osoby", "treść", "tłumaczenie"])
        for p in copy["pliki"]:
            w.writerow([cell(x) for x in ("ze-strony/pliki/" + p["nazwa"], p["opis"], ", ".join(p["osoby"]), p.get("tresc"), p.get("tlumaczenie"))])
    new = 0
    for p in copy["pliki"]:
        target = out / "pliki" / Path(p["nazwa"]).name
        if target.exists():
            continue
        url = site.json("GET", f"/api/wysylanie/pobierz/{p['id']}")["url"]
        part = target.with_name(target.name + ".tmp")
        part.write_bytes(site.call("GET", url, timeout=300))
        part.replace(target)
        new += 1
    print(f"Zapisano w {out}: pełną kopię drzewa (drzewo.json, drzewo.ged), zmiany rodziny: {len(changes)} (zmiany-rodziny.csv), "
          f"nowe pliki rodziny: {new} (wszystkich: {len(copy['pliki'])}).")


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")  # polskie znaki w konsoli Windows
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("polecenie", choices=["sprawdz", "wyslij", "pobierz"])
    parser.add_argument("--folder", default=".", help="główny folder badań (z plikiem rodzina.ged)")
    parser.add_argument("--kod", help="kod z „sprawdz”")
    parser.add_argument("--konflikt", action="append", default=[])
    parser.add_argument("--pozostale-konflikty", choices=["folder", "strona"])
    parser.add_argument("--usun", action="append", default=[])
    parser.add_argument("--strona", default=os.environ.get("DRZEWO_STRONA", SITE))
    args = parser.parse_args()
    try:
        root = Path(args.folder).expanduser().resolve()
        if not (root / "rodzina.ged").is_file():
            raise Problem(f"W folderze {root} nie ma pliku rodzina.ged — podaj właściwy folder opcją --folder.")
        site = Site(args.strona, find_key())
        {"sprawdz": cmd_check, "wyslij": cmd_send, "pobierz": cmd_fetch}[args.polecenie](site, root, args)
    except Problem as e:
        print(f"\nSTOP: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
