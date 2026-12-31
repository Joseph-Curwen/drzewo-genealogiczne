"use client";

import type { ChangeInput } from "@/lib/changes";

/*
  Wywołania API edycji z przeglądarki: token CSRF z <meta name="csrf-token"> (layout `(app)`), JSON, polskie błędy.
*/

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function csrf(): string {
  return document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? "";
}

/** GET z limitem czasu — zawieszony serwer kończy się komunikatem, a nie wiecznym „Wczytywanie…”. */
export async function apiGet<T>(url: string, signal?: AbortSignal, timeoutMs = 20000): Promise<T> {
  // Ręcznie zamiast AbortSignal.any/timeout — starsze iPhone'y (iOS < 17.4) ich nie mają.
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: ctrl.signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(timedOut ? "Serwer nie odpowiada. Spróbuj ponownie za chwilę." : "Brak połączenia z serwerem.", 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError((body.error as string) ?? "Nie udało się wczytać danych.", res.status, body);
  return body as T;
}

export async function apiPost<T>(url: string, data: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "x-csrf-token": csrf() },
      body: JSON.stringify(data),
    });
  } catch {
    throw new ApiError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.", 0);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError((body.error as string) ?? "Nie udało się zapisać.", res.status, body);
  return body as T;
}

export type SaveResult = { batchId: string; entries: { entity: string; entityId: string; action: string }[]; warnings: string[] };

export function postChanges(changes: ChangeInput[], label: string): Promise<SaveResult> {
  return apiPost<SaveResult>("/api/zmiany", { changes, label });
}

export function newId(): string {
  return crypto.randomUUID();
}
