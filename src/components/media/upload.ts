"use client";

import type { ChangeInput } from "@/lib/changes";
import { apiPost, ApiError, type SaveResult } from "@/components/edit/api";
import type { PreparedFile } from "./process";

/*
  Wysyłka: 1) adresy wgrywania z serwera, 2) pliki prosto do magazynu (PUT, z postępem),
  3) zapis paczki zmian z plikami (`POST /api/pliki`) — serwer sprawdza pliki przed zapisem.
*/

type Prepared = { mediaId: string; main: { path: string; url: string }; thumb: { path: string; url: string } | null };

function put(url: string, body: Blob, type: string, onProgress: (loaded: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(`Nie udało się wysłać pliku (błąd ${xhr.status}).`, xhr.status)));
    xhr.onerror = () => reject(new ApiError("Brak połączenia — plik nie został wysłany. Spróbuj ponownie.", 0));
    xhr.send(body);
  });
}

export type UploadPlan = {
  files: PreparedFile[];
  /** Zmiany zapisywane razem z plikami; `mediaIds[i]` to id i-tego pliku (create media + oznaczenia, dowody…). */
  changes: (mediaIds: string[]) => ChangeInput[];
  label: string;
  onProgress?: (fraction: number) => void;
};

export async function uploadAndSave(plan: UploadPlan): Promise<SaveResult> {
  const { uploads } = await apiPost<{ uploads: Prepared[] }>("/api/pliki/wgrywanie", {
    files: plan.files.map((f) => ({ mime: f.mime, thumbMime: f.thumbMime })),
  });
  const total = plan.files.reduce((s, f) => s + f.blob.size + (f.thumb?.size ?? 0), 0) || 1;
  const done = new Map<string, number>();
  const report = (key: string, n: number) => {
    done.set(key, n);
    plan.onProgress?.(Math.min(1, [...done.values()].reduce((a, b) => a + b, 0) / total));
  };
  // Po kolei (słabe łącze w telefonie), miniatura razem z plikiem.
  for (const [i, f] of plan.files.entries()) {
    const u = uploads[i]!;
    await put(u.main.url, f.blob, f.mime, (n) => report(u.main.path, n));
    if (u.thumb && f.thumb && f.thumbMime) await put(u.thumb.url, f.thumb, f.thumbMime, (n) => report(u.thumb!.path, n));
  }
  const mediaIds = uploads.map((u) => u.mediaId);
  return apiPost<SaveResult>("/api/pliki", {
    uploads: plan.files.map((f, i) => ({
      mediaId: mediaIds[i],
      mime: f.mime,
      thumbMime: f.thumb ? f.thumbMime : null,
      width: f.width,
      height: f.height,
      pageCount: f.pageCount,
    })),
    changes: plan.changes(mediaIds),
    label: plan.label,
  });
}
