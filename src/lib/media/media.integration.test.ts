/**
 * E4 na prawdziwym Postgresie (TEST_DATABASE_URL) z magazynem lokalnym w katalogu tymczasowym:
 * zapis wgranych plików (sprawdzanie typu i obecności), ochrona pól technicznych, cofanie, kosz 30 dni,
 * sprzątanie porzuconych wgrań, przykładowe pliki.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyChange, ChangeError, undoBatch, type ChangeContext } from "@/lib/changes";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { getPersonDetails } from "@/lib/persons/details";
import { sampleId, seedDatabase } from "@/lib/seed";
import { loadSampleMedia, SAMPLE_MEDIA_COUNT, sampleMediaId } from "@/lib/seed/media";
import { localStorageDriver, type FileStorage } from "@/lib/storage";
import { loadTree } from "@/lib/tree/queries";
import { mediaPaths } from "./files";
import { finalizeUploads } from "./finalize";
import { purgeTrash } from "./purge";
import { loadGallery, loadText, searchTexts } from "./queries";

const url = process.env.TEST_DATABASE_URL;
const anna: ChangeContext = { role: "editor", editorName: "Anna", sessionId: "sesja-anny" };

const WEBP = new Uint8Array([...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WEBPVP8 "), 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...Buffer.from("JFIF")]);
const PDF = new Uint8Array(Buffer.from("%PDF-1.7\n%âãÏÓ\n1 0 obj\n"));

describe.skipIf(!url)("E4: zdjęcia i dokumenty (baza + magazyn lokalny)", () => {
  let db: Db;
  let end: () => Promise<void>;
  let dir: string;
  let store: FileStorage;

  const dirs: string[] = [];
  beforeAll(() => {
    ({ db, end } = testDb());
  });
  beforeEach(async () => {
    await truncateGenealogy(db);
    // Każdy test z pustym magazynem.
    dir = await mkdtemp(path.join(tmpdir(), "drzewo-pliki-"));
    dirs.push(dir);
    store = localStorageDriver(dir);
  });
  afterAll(async () => {
    await end?.();
    for (const d of dirs) await rm(d, { recursive: true, force: true });
  });

  it("treść dokumentów: osobno od listy plików, szukanie bez polskich znaków, kosz", async () => {
    await seedDatabase(db);
    await loadSampleMedia(db, store);
    const id = sampleMediaId("m_metryka");
    expect((await loadGallery(db)).filter((m) => m.hasText).map((m) => m.id)).toEqual([id]);
    expect((await getPersonDetails(db, sampleId("p01")))!.sources.filter((s) => s.media?.hasText)).toHaveLength(1);
    expect((await loadText(db, id))?.translation).toContain("czternastego marca");
    // Jedno słowo w oryginale, drugie w tłumaczeniu; znaki specjalne SQL to zwykły tekst.
    const r = await searchTexts(db, "dziecie Adalbertus % nieznane");
    expect(r.hits).toEqual({ dziecie: [id], adalbertus: [id], "%": [], nieznane: [] });
    expect(r.fragments[id]).toContain("Adalbertus Żółkiewski");
    expect(await searchTexts(db, "  ")).toEqual({ terms: [], hits: {}, fragments: {} });
    await applyChange(db, anna, [{ op: "delete", entity: "media", id }]);
    expect(await loadText(db, id)).toBeNull();
    expect((await searchTexts(db, "dziecie")).hits.dziecie).toEqual([]);
  });

  async function addPerson(given: string) {
    const id = randomUUID();
    await applyChange(db, anna, [{ op: "create", entity: "person", id, data: { givenNames: [given], surname: "Kowalski", sex: "M" } }]);
    return id;
  }

  /** Symulacja przeglądarki: pliki w magazynie pod ścieżkami z id. */
  async function stage(bytes: Uint8Array, mime: "image/webp" | "image/jpeg" | "application/pdf", thumb: Uint8Array | null = WEBP) {
    const mediaId = randomUUID();
    const p = mediaPaths(mediaId, mime, thumb ? "image/webp" : null);
    await store.put(p.main, bytes, mime);
    if (thumb && p.thumb) await store.put(p.thumb, thumb, "image/webp");
    return { mediaId, paths: p };
  }

  const upload = (mediaId: string, mime: "image/webp" | "image/jpeg" | "application/pdf", thumb = true) => ({
    mediaId,
    mime,
    thumbMime: thumb ? ("image/webp" as const) : null,
    width: mime === "application/pdf" ? null : 800,
    height: mime === "application/pdf" ? null : 600,
    pageCount: mime === "application/pdf" ? 3 : null,
  });

  it("zapis zdjęcia: pola techniczne od serwera, osoba oznaczona z twarzą, widoczne w karcie i jako zdjęcie profilowe", async () => {
    const jan = await addPerson("Jan");
    const ewa = await addPerson("Ewa");
    const { mediaId, paths } = await stage(WEBP, "image/webp");
    const res = await finalizeUploads(db, store, anna, {
      uploads: [upload(mediaId, "image/webp")],
      changes: [
        { op: "create", entity: "media", id: mediaId, data: { kind: "rodzinne", caption: "Ślub", dateYear: 1950 } },
        { op: "create", entity: "mediaTag", id: randomUUID(), data: { mediaId, personId: jan, face: { x: 0.1, y: 0.1, w: 0.2, h: 0.3 } } },
        { op: "create", entity: "mediaTag", id: randomUUID(), data: { mediaId, personId: ewa } },
        { op: "update", entity: "person", id: jan, data: { profileMediaId: mediaId, profileCrop: { x: 0, y: 0, w: 0.5, h: 0.6 } } },
      ],
      label: "dodac|zdjęcie: Ślub",
    });
    expect(res.entries.map((e) => e.entity)).toEqual(["media", "mediaTag", "mediaTag", "person"]);
    const [row] = await db.execute<Record<string, unknown>>(sql`select * from media where id = ${mediaId}`);
    expect(row).toMatchObject({ storage_path: paths.main, thumb_path: paths.thumb, mime_type: "image/webp", uploaded_by: "Anna", width: 800, size_bytes: WEBP.length });

    const forEwa = await getPersonDetails(db, ewa);
    expect(forEwa!.media.map((m) => m.id)).toEqual([mediaId]);
    expect(forEwa!.media[0]!.tags.map((t) => t.name).sort()).toEqual(["Ewa Kowalski", "Jan Kowalski"]);
    const forJan = await getPersonDetails(db, jan);
    expect(forJan!.profile).toEqual({ mediaId, crop: { x: 0, y: 0, w: 0.5, h: 0.6 } });
    const tree = await loadTree(db);
    expect(tree.persons.find((p) => p.id === jan)!.photo?.mediaId).toBe(mediaId);
  });

  it("odrzuca plik innego typu niż zgłoszony (PDF udający zdjęcie) i usuwa go z magazynu", async () => {
    const { mediaId, paths } = await stage(PDF, "image/webp");
    await expect(
      finalizeUploads(db, store, anna, {
        uploads: [upload(mediaId, "image/webp")],
        changes: [{ op: "create", entity: "media", id: mediaId, data: { kind: "inne" } }],
      }),
    ).rejects.toThrow(/nie jest prawidłowym zdjęciem/);
    expect(await store.read(paths.main)).toBeNull();
    expect(await db.execute(sql`select 1 from media`)).toHaveLength(0);
  });

  it("odrzuca „PDF”, który nim nie jest, i brakujący plik", async () => {
    const fake = await stage(JPEG, "application/pdf", null);
    await expect(
      finalizeUploads(db, store, anna, {
        uploads: [upload(fake.mediaId, "application/pdf", false)],
        changes: [{ op: "create", entity: "media", id: fake.mediaId, data: { kind: "dokument" } }],
      }),
    ).rejects.toThrow("Plik nie jest prawidłowym dokumentem PDF.");
    const missing = randomUUID();
    await expect(
      finalizeUploads(db, store, anna, {
        uploads: [upload(missing, "image/jpeg")],
        changes: [{ op: "create", entity: "media", id: missing, data: { kind: "inne" } }],
      }),
    ).rejects.toThrow(/nie dotarł do magazynu/);
  });

  it("pliku nie da się dodać zwykłą paczką zmian ani podmienić jego ścieżki", async () => {
    const id = randomUUID();
    await expect(
      applyChange(db, anna, [{ op: "create", entity: "media", id, data: { kind: "inne", mimeType: "image/webp", storagePath: `m/${id}/plik.webp` } }]),
    ).rejects.toThrow(/Tego pola nie można zmienić/);
    await expect(applyChange(db, anna, [{ op: "create", entity: "media", id, data: { kind: "inne" } }])).rejects.toThrow(/tylko przez wgranie/);

    const { mediaId } = await stage(WEBP, "image/webp");
    await finalizeUploads(db, store, anna, { uploads: [upload(mediaId, "image/webp")], changes: [{ op: "create", entity: "media", id: mediaId, data: { kind: "inne" } }] });
    await expect(applyChange(db, anna, [{ op: "update", entity: "media", id: mediaId, data: { storagePath: `m/${randomUUID()}/plik.webp` } }])).rejects.toBeInstanceOf(
      ChangeError,
    );
    // Opis można zmieniać.
    await applyChange(db, anna, [{ op: "update", entity: "media", id: mediaId, data: { caption: "Nowy podpis", kind: "portret" } }]);
    const [row] = await db.execute<{ caption: string; storage_path: string }>(sql`select caption, storage_path from media where id = ${mediaId}`);
    expect(row).toEqual({ caption: "Nowy podpis", storage_path: `m/${mediaId}/plik.webp` });
  });

  it("dowód-plik przy dacie chrztu: licznik spinacza i dowód z numerem strony PDF w karcie", async () => {
    const jan = await addPerson("Jan");
    const eventId = randomUUID();
    await applyChange(db, anna, [{ op: "create", entity: "event", id: eventId, data: { personId: jan, type: "chrzest", dateYear: 1921 } }]);
    const { mediaId } = await stage(PDF, "application/pdf");
    await finalizeUploads(db, store, anna, {
      uploads: [upload(mediaId, "application/pdf")],
      changes: [
        { op: "create", entity: "media", id: mediaId, data: { kind: "dokument", caption: "Księga chrztów" } },
        { op: "create", entity: "citation", id: randomUUID(), data: { eventId, mediaId, page: 2, reference: "akt nr 45/1921" } },
      ],
    });
    const d = await getPersonDetails(db, jan);
    expect(d!.events.find((e) => e.id === eventId)!.citations).toBe(1);
    expect(d!.sources[0]).toMatchObject({ eventId, page: 2, reference: "akt nr 45/1921", media: { id: mediaId, mimeType: "application/pdf", pageCount: 3 } });
    expect(d!.media.map((m) => m.id)).toEqual([mediaId]);

    // Plik w koszu → dowód znika z karty (także z licznika).
    await applyChange(db, anna, [{ op: "delete", entity: "media", id: mediaId }]);
    const after = await getPersonDetails(db, jan);
    expect(after!.events.find((e) => e.id === eventId)!.citations).toBe(0);
    expect(after!.sources).toHaveLength(0);
  });

  it("cofnięcie wgrania usuwa wiersz (plik zostaje do ponowienia), ponowienie go przywraca", async () => {
    const jan = await addPerson("Jan");
    const { mediaId, paths } = await stage(WEBP, "image/webp");
    const res = await finalizeUploads(db, store, anna, {
      uploads: [upload(mediaId, "image/webp")],
      changes: [
        { op: "create", entity: "media", id: mediaId, data: { kind: "inne" } },
        { op: "create", entity: "mediaTag", id: randomUUID(), data: { mediaId, personId: jan } },
      ],
    });
    const undo = await undoBatch(db, anna, res.batchId);
    expect(undo.ok).toBe(true);
    expect(await db.execute(sql`select 1 from media`)).toHaveLength(0);
    expect(await store.read(paths.main)).not.toBeNull();
    const redo = await undoBatch(db, anna, undo.ok ? undo.batchId : "");
    expect(redo.ok).toBe(true);
    expect((await getPersonDetails(db, jan))!.media).toHaveLength(1);
  });

  it("kosz: po 30 dniach pliki znikają z magazynu, a cofnięcie usunięcia zgłasza, że nie da się przywrócić", async () => {
    const { mediaId, paths } = await stage(WEBP, "image/webp");
    await finalizeUploads(db, store, anna, { uploads: [upload(mediaId, "image/webp")], changes: [{ op: "create", entity: "media", id: mediaId, data: { kind: "inne" } }] });
    const del = await applyChange(db, anna, [{ op: "delete", entity: "media", id: mediaId }]);

    expect(await purgeTrash(db, store, new Date(Date.now() + 29 * 86400_000))).toEqual({ purged: 0, orphans: 0, skipped: 0 });
    expect(await store.read(paths.main)).not.toBeNull();

    expect(await purgeTrash(db, store, new Date(Date.now() + 31 * 86400_000))).toEqual({ purged: 1, orphans: 0, skipped: 0 });
    expect(await store.read(paths.main)).toBeNull();
    expect(await store.read(paths.thumb!)).toBeNull();
    await expect(undoBatch(db, anna, del.batchId, { force: true })).rejects.toThrow(/trwale usunięty/);
  });

  it("porzucone wgrania (bez zapisu) znikają po 7 dniach; pliki z historią zmian dopiero po 30 dniach", async () => {
    const orphan = await stage(WEBP, "image/webp");
    const old = new Date(Date.now() - 8 * 86400_000);
    for (const p of [orphan.paths.main, orphan.paths.thumb!]) await utimes(path.join(dir, p), old, old);
    const fresh = await stage(WEBP, "image/webp");

    // Dodane i cofnięte — w historii jest wpis, więc plik czeka 30 dni na ewentualne „Ponów”.
    const undone = await stage(WEBP, "image/webp");
    for (const p of [undone.paths.main, undone.paths.thumb!]) await utimes(path.join(dir, p), old, old);
    const res = await finalizeUploads(db, store, anna, {
      uploads: [upload(undone.mediaId, "image/webp")],
      changes: [{ op: "create", entity: "media", id: undone.mediaId, data: { kind: "inne" } }],
    });
    await undoBatch(db, anna, res.batchId);

    expect(await purgeTrash(db, store)).toEqual({ purged: 0, orphans: 1, skipped: 0 });
    expect(await store.read(orphan.paths.main)).toBeNull();
    expect(await store.read(fresh.paths.main)).not.toBeNull();
    expect(await store.read(undone.paths.main)).not.toBeNull();
    expect(await purgeTrash(db, store, new Date(Date.now() + 31 * 86400_000))).toEqual({ purged: 0, orphans: 2, skipped: 0 });
    expect(await store.read(undone.paths.main)).toBeNull();
  });

  it("galeria: wszystkie pliki od najstarszych, osoby z oznaczeń, zdarzeń i dowodów; bez kosza", async () => {
    await seedDatabase(db);
    await loadSampleMedia(db, store);
    const items = await loadGallery(db);
    expect(items.map((m) => m.date?.year ?? null)).toEqual([1852, 1875, 1895, 1900, 2019, null]);
    const people = (key: string) => items.find((m) => m.id === sampleMediaId(key))!.personIds.toSorted();
    const ids = (...keys: string[]) => keys.map(sampleId).toSorted();
    expect(people("m_rodzinne")).toEqual(ids("p01", "p03", "p07", "p08"));
    expect(people("m_nagrobek")).toEqual(ids("p01"));
    expect(people("m_metryka")).toEqual(ids("p01"));
    // Akt ślubu jest dowodem zdarzenia związku → oboje małżonkowie.
    expect(people("m_akt_slubu")).toEqual(ids("p01", "p02"));
    await applyChange(db, anna, [{ op: "delete", entity: "media", id: sampleMediaId("m_portret") }]);
    expect(await loadGallery(db)).toHaveLength(5);
  });

  it("przykładowe pliki: 6 plików, zdjęcie profilowe Antoniego, nagrobek przy pochówku, dowody przy chrzcie i ślubie (PDF s. 2)", async () => {
    await seedDatabase(db);
    expect(await loadSampleMedia(db, store)).toEqual({ files: SAMPLE_MEDIA_COUNT });
    expect(SAMPLE_MEDIA_COUNT).toBe(6);
    // Ponowne wczytanie nie dubluje.
    await loadSampleMedia(db, store);
    expect(await db.execute(sql`select 1 from media`)).toHaveLength(6);

    const antoni = await getPersonDetails(db, sampleId("p01"));
    expect(antoni!.profile?.mediaId).toBe(sampleMediaId("m_portret"));
    expect(antoni!.media.filter((m) => m.kind !== "dokument" && m.mimeType !== "application/pdf")).toHaveLength(3);
    const burial = antoni!.events.find((e) => e.type === "pochowek")!;
    expect(antoni!.media.find((m) => m.kind === "nagrobek")!.eventId).toBe(burial.id);
    const chrzest = antoni!.events.find((e) => e.type === "chrzest")!;
    expect(chrzest.citations).toBe(1);
    expect(antoni!.sources.find((s) => s.eventId === chrzest.id)!.media?.id).toBe(sampleMediaId("m_metryka"));
    const wedding = antoni!.sources.find((s) => s.media?.mimeType === "application/pdf");
    expect(wedding).toMatchObject({ page: 2, reference: "Księga małżeństw 1875, akt nr 14" });
    for (const m of antoni!.media) expect(await store.read(mediaPaths(m.id, m.mimeType as "image/webp", "image/webp").thumb!)).not.toBeNull();

    // Zdjęcie rodzinne widoczne w galerii każdej oznaczonej osoby.
    const zofia = await getPersonDetails(db, sampleId("p08"));
    expect(zofia!.media.map((m) => m.id)).toContain(sampleMediaId("m_rodzinne"));
  });

  it("walidacja: przycięcie i twarz w granicach zdjęcia", async () => {
    const jan = await addPerson("Jan");
    await expect(applyChange(db, anna, [{ op: "update", entity: "person", id: jan, data: { profileCrop: { x: 0.8, y: 0, w: 0.5, h: 0.5 } } }])).rejects.toThrow(
      /poza zdjęcie/,
    );
  });
});
