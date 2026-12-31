import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { STORED_MIME, THUMB_MIME, LIMITS } from "@/lib/media/files";

/*
  Magazyn plików (E4). Na produkcji: prywatny bucket Supabase Storage „pliki” — przeglądarka wysyła plik
  prosto do Supabase pod jednorazowy podpisany adres (Vercel nie przepuszcza przez funkcję plików > 4,5 MB),
  a pobiera przez krótkotrwały podpisany adres (10 min). Klucz serwisowy jest tylko na serwerze.
  W testach e2e i lokalnie bez Supabase: katalog na dysku (STORAGE_DRIVER=local), te same operacje.
*/

export const BUCKET = "pliki";
/** Ważność adresu do pobrania pliku (sekcja 3 specyfikacji: signed URL 10 min). */
export const SIGNED_URL_SECONDS = 600;

export type StoredHead = { size: number; head: Uint8Array };

export interface FileStorage {
  readonly kind: "supabase" | "local";
  /** Adres, pod który przeglądarka wysyła plik metodą PUT (nagłówek content-type = typ pliku). */
  createUploadUrl(objectPath: string): Promise<string>;
  /** Rozmiar i pierwsze bajty zapisanego pliku; null — pliku nie ma. */
  inspect(objectPath: string): Promise<StoredHead | null>;
  /** Krótkotrwały adres do pobrania; null — magazyn lokalny (plik serwuje aplikacja). */
  signedUrl(objectPath: string): Promise<string | null>;
  read(objectPath: string): Promise<Uint8Array | null>;
  put(objectPath: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
  /** Foldery `m/<id>` (identyfikatory plików) — do sprzątania porzuconych wgrań. */
  listMediaFolders(): Promise<string[]>;
  /** Data najstarszego pliku w folderze (osobne zapytanie — pytamy tylko o foldery, których nie ma w bazie). */
  folderDate(id: string): Promise<Date | null>;
}

export class StorageNotConfigured extends Error {
  constructor() {
    super("Magazyn plików nie jest jeszcze skonfigurowany (zmienne SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY, opis w README.md).");
  }
}

let cached: FileStorage | null | undefined;

/** Wybrany magazyn albo null, gdy na produkcji brakuje kluczy Supabase. */
export function getStorage(): FileStorage | null {
  if (cached !== undefined) return cached;
  const e = env();
  if (e.STORAGE_DRIVER === "local" || (!e.SUPABASE_URL && e.NODE_ENV !== "production" && e.STORAGE_DRIVER !== "supabase")) {
    cached = localStorageDriver(e.STORAGE_LOCAL_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data", "pliki"));
  } else if (e.SUPABASE_URL && e.SUPABASE_SERVICE_ROLE_KEY) {
    cached = supabaseDriver(e.SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY);
  } else {
    cached = null;
  }
  return cached;
}

export function requireStorage(): FileStorage {
  const s = getStorage();
  if (!s) throw new StorageNotConfigured();
  return s;
}

/** Tylko testy: inny katalog magazynu lokalnego. */
export function setStorageForTests(s: FileStorage | null) {
  cached = s;
}

// ───────────────────────────── Supabase ─────────────────────────────

/** Adres projektu bez ścieżki (np. ktoś wkleił …supabase.co/rest/v1/). */
export function normalizeSupabaseUrl(url: string): string {
  const t = url.trim().replace(/^["']|["']$/g, "");
  try {
    return new URL(t).origin;
  } catch {
    return t;
  }
}

/**
 * Po polsku: co jest nie tak z kluczami Supabase w Vercel (najczęstsze pomyłki przy kopiowaniu); null — wygląda dobrze.
 * Klucz nie jest nigdzie wypisywany, tylko jego rodzaj.
 */
export function diagnoseSupabaseConfig(url: string, key: string): string | null {
  const origin = normalizeSupabaseUrl(url);
  // Atrapa Supabase Storage w testach e2e (tests/support/fake-supabase-storage.mjs).
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return null;
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(origin)?.[1] ?? null;
  if (!ref) return "SUPABASE_URL ma zły format — powinien wyglądać jak https://abcdefgh.supabase.co (adres projektu, nie klucz).";
  const k = key.trim().replace(/^["']|["']$/g, "");
  if (/^https?:\/\//i.test(k)) return "W SUPABASE_SERVICE_ROLE_KEY jest adres zamiast klucza — wklej tam klucz service_role (eyJ…) albo Secret (sb_secret_…).";
  if (k.startsWith("sb_publishable_")) return "W SUPABASE_SERVICE_ROLE_KEY jest klucz Publishable (publiczny) — potrzebny jest klucz Secret (sb_secret_…).";
  if (k.startsWith("sb_secret_")) return null;
  if (k.startsWith("eyJ")) {
    try {
      const payload = JSON.parse(Buffer.from(k.split(".")[1] ?? "", "base64url").toString("utf8")) as { role?: string; ref?: string };
      if (payload.role === "anon") return "W SUPABASE_SERVICE_ROLE_KEY jest klucz anon — potrzebny jest klucz z wiersza service_role.";
      if (payload.ref && payload.ref !== ref) return "Klucz SUPABASE_SERVICE_ROLE_KEY jest z innego projektu Supabase niż adres w SUPABASE_URL.";
      if (payload.role === "service_role") return null;
    } catch {
      /* niepełny klucz — komunikat niżej */
    }
  }
  return "Klucz SUPABASE_SERVICE_ROLE_KEY wygląda na niepełny albo błędny — skopiuj go jeszcze raz w całości (przyciskiem kopiowania).";
}

/** Limit czasu każdego zapytania do magazynu — zawieszone połączenie kończy się komunikatem, a nie wiecznym „Wczytywanie…”. */
const STORAGE_TIMEOUT_MS = 30_000;

function timedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(STORAGE_TIMEOUT_MS)]) : AbortSignal.timeout(STORAGE_TIMEOUT_MS);
  return fetch(input, { cache: "no-store", ...init, signal }).catch((e: unknown) => {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error("Magazyn plików (Supabase) nie odpowiada — spróbuj ponownie za chwilę.");
    }
    throw e;
  });
}

function supabaseDriver(url: string, key: string): FileStorage {
  const problem = diagnoseSupabaseConfig(url, key);
  const client = createClient(normalizeSupabaseUrl(url), key.trim().replace(/^["']|["']$/g, ""), {
    global: { fetch: timedFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const bucket = () => client.storage.from(BUCKET);
  let ready: Promise<void> | null = null;

  /** Bucket zakłada aplikacja przy pierwszym użyciu: prywatny, z limitem rozmiaru i listą typów (druga linia obrony). */
  const ensureBucket = () =>
    (ready ??= (async () => {
      const options = {
        public: false,
        fileSizeLimit: LIMITS.pdfBytes + 1024 * 1024,
        allowedMimeTypes: [...new Set<string>([...STORED_MIME, ...THUMB_MIME])],
      };
      if (problem) throw new Error(problem);
      const { data, error: getError } = await client.storage.getBucket(BUCKET);
      if (getError && /invalid api key|jwt|signature|unauthori[sz]ed/i.test(getError.message)) {
        throw new Error("Supabase nie przyjął klucza SUPABASE_SERVICE_ROLE_KEY (Invalid API key). Skopiuj klucz jeszcze raz i sprawdź, czy jest z projektu „drzewo”.");
      }
      if (data) {
        // Bucket założony wcześniej z mniejszym limitem (26 MB) — podnosimy do obecnego.
        if (data.public || (data.file_size_limit ?? Infinity) < options.fileSizeLimit) await client.storage.updateBucket(BUCKET, options);
        return;
      }
      const { error } = await client.storage.createBucket(BUCKET, options);
      if (error && !/already exists/i.test(error.message)) throw new Error(`Nie udało się utworzyć magazynu plików: ${error.message}`);
    })().catch((e) => {
      ready = null;
      throw e;
    }));

  const signed = async (objectPath: string, seconds: number) => {
    const { data, error } = await bucket().createSignedUrl(objectPath, seconds);
    if (error || !data) return null;
    return data.signedUrl;
  };

  return {
    kind: "supabase",
    async createUploadUrl(objectPath) {
      await ensureBucket();
      const { data, error } = await bucket().createSignedUploadUrl(objectPath);
      if (error || !data) throw new Error(`Magazyn plików odmówił przyjęcia pliku: ${error?.message ?? "brak odpowiedzi"}`);
      return data.signedUrl;
    },
    async inspect(objectPath) {
      const url = await signed(objectPath, 60);
      if (!url) return null;
      // Tylko pierwsze 32 bajty (Range) i całe ciało naraz. NIE czytamy strumieniem z cancel(): w Next.js odpowiedź fetch
      // bywa rozgałęziona (tee), a cancel() jednej gałęzi czeka na drugą — akcja wisiała w nieskończoność na Vercel.
      const res = await timedFetch(url, { headers: { range: "bytes=0-31" }, cache: "no-store" });
      if (res.status === 400 || res.status === 404) {
        await res.arrayBuffer().catch(() => null);
        return null;
      }
      if (!res.ok) throw new Error(`Magazyn plików: błąd ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      const total = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1];
      return { size: total ? Number(total) : body.byteLength, head: body.slice(0, 32) };
    },
    signedUrl: (objectPath) => signed(objectPath, SIGNED_URL_SECONDS),
    async read(objectPath) {
      const { data, error } = await bucket().download(objectPath);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async put(objectPath, bytes, contentType) {
      await ensureBucket();
      const { error } = await bucket().upload(objectPath, bytes, { contentType, upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(`Nie udało się zapisać pliku ${objectPath}: ${error.message}`);
    },
    async remove(paths) {
      if (!paths.length) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`Nie udało się usunąć plików: ${error.message}`);
    },
    async listMediaFolders() {
      await ensureBucket();
      const out: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await bucket().list("m", { limit: 1000, offset });
        if (error) throw new Error(`Nie udało się odczytać listy plików: ${error.message}`);
        for (const f of data ?? []) out.push(f.name);
        if (!data || data.length < 1000) break;
      }
      return out;
    },
    async folderDate(id) {
      // Foldery w Supabase nie mają własnej daty.
      const { data } = await bucket().list(`m/${id}`, { limit: 10 });
      const dates = (data ?? []).map((x) => (x.created_at ? new Date(x.created_at).getTime() : NaN)).filter((n) => !Number.isNaN(n));
      return dates.length ? new Date(Math.min(...dates)) : null;
    },
  };
}

// ───────────────────────────── lokalny katalog (testy, praca lokalna) ─────────────────────────────

const LOCAL_UPLOAD_SECONDS = 2 * 60 * 60;

function localKey(): string {
  return `drzewo-magazyn-lokalny:${process.env.APP_ENCRYPTION_KEY ?? "dev"}`;
}

function sign(objectPath: string, exp: number): string {
  return createHmac("sha256", localKey()).update(`${objectPath}\n${exp}`).digest("base64url");
}

/** Sprawdza podpis adresu wgrywania do magazynu lokalnego (`PUT /api/pliki/lokalne`). */
export function verifyLocalUpload(objectPath: string, exp: number, sig: string): boolean {
  if (!/^m\/[0-9a-f-]{36}\/(plik|miniatura)\.(webp|jpg|pdf)$/.test(objectPath)) return false;
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(objectPath, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function localStorageDriver(root: string): FileStorage {
  const full = (p: string) => {
    const resolved = path.resolve(root, p);
    if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error("Nieprawidłowa ścieżka pliku.");
    return resolved;
  };
  const read = async (objectPath: string) => {
    try {
      return new Uint8Array(await readFile(full(objectPath)));
    } catch {
      return null;
    }
  };
  return {
    kind: "local",
    async createUploadUrl(objectPath) {
      const exp = Math.floor(Date.now() / 1000) + LOCAL_UPLOAD_SECONDS;
      const q = new URLSearchParams({ p: objectPath, e: String(exp), s: sign(objectPath, exp) });
      return `/api/pliki/lokalne?${q}`;
    },
    async inspect(objectPath) {
      const data = await read(objectPath);
      return data ? { size: data.byteLength, head: data.slice(0, 32) } : null;
    },
    signedUrl: async () => null,
    read,
    async put(objectPath, bytes) {
      const f = full(objectPath);
      await mkdir(path.dirname(f), { recursive: true });
      await writeFile(f, bytes);
    },
    async remove(paths) {
      for (const p of paths) await rm(full(p), { force: true });
      // Puste foldery po usunięciu plików.
      for (const dir of new Set(paths.map((p) => path.dirname(full(p))))) {
        const left = await readdir(dir).catch(() => null);
        if (left && left.length === 0) await rm(dir, { recursive: true, force: true });
      }
    },
    listMediaFolders: () => readdir(path.join(root, "m")).catch(() => [] as string[]),
    async folderDate(id) {
      const dir = path.join(root, "m", id);
      const files = await readdir(dir).catch(() => [] as string[]);
      const times = await Promise.all(files.map((f) => stat(path.join(dir, f)).then((s) => s.mtimeMs)));
      return times.length ? new Date(Math.min(...times)) : null;
    },
  };
}
