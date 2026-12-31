"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { changeRolePassword } from "@/lib/auth/admin";
import { logSecurity } from "@/lib/auth/security-log";
import { getSession, requestMeta, ROLE_LABEL } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { persons, roleEnum } from "@/lib/db/schema";
import { loadSampleMedia } from "@/lib/seed/media";
import { sendBackup, sessionTag, type BackupResult } from "@/lib/backup";
import { clearSetting, getSettings, setSetting } from "@/lib/settings";
import { getStorage } from "@/lib/storage";
import { loadTree } from "@/lib/tree/queries";
import { surnameMembers } from "@/lib/tree/view";
import { createSyncKey, disableSyncKey } from "@/lib/sync/key";

export type PasswordState = { error?: string; success?: string };

const schema = z.object({
  role: z.enum(roleEnum.enumValues),
  password: z.string().max(256),
  password2: z.string().max(256),
});

export async function changePasswordAction(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Nieprawidłowe dane." };
  const { role, password, password2 } = parsed.data;
  const database = db();
  const res = await changeRolePassword(database, role, { password, password2 });
  if (!res.ok) return { error: res.error };
  await logSecurity(database, { type: "zmiana_hasla", role: "admin", ...(await requestMeta()), details: { rola: role } });
  // Zmiana hasła administratora unieważnia także bieżącą sesję — trzeba zalogować się nowym hasłem.
  if (role === "admin") redirect("/logowanie/admin");
  return {
    success: `Hasło „${ROLE_LABEL[role]}” zmienione. Wszystkie urządzenia zalogowane starym hasłem zostały wylogowane.`,
  };
}

export type SampleMediaState = { error?: string; success?: string };

/** Wgrywa przykładowe zdjęcia i dokumenty (E4) — tylko gdy w bazie są dane przykładowe. */
export async function loadSampleMediaAction(): Promise<SampleMediaState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const database = db();
  const { sample_data } = await getSettings(database, ["sample_data"]);
  if (sample_data !== true) return { error: "Przykładowe pliki można wczytać tylko do danych przykładowych (fikcyjnej rodziny)." };
  const store = getStorage();
  if (!store) return { error: "Magazyn plików nie jest skonfigurowany — dodaj SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY w Vercel." };
  try {
    const { files } = await loadSampleMedia(database, store);
    return { success: `Wczytano przykładowe pliki: ${files}. Zobacz np. kartę Antoniego Żółkiewskiego.` };
  } catch (e) {
    console.error("Przykładowe pliki:", e);
    return { error: e instanceof Error ? e.message : "Nie udało się wczytać plików." };
  }
}

export type AdminActionState = { error?: string; success?: string };

/** Tryb tylko do odczytu (E7): blokuje edycję roli „edycja” (administrator może dalej zmieniać). */
export async function setReadOnlyAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const on = formData.get("wlacz") === "1";
  const database = db();
  await setSetting(database, "read_only_mode", on);
  await logSecurity(database, { type: "tryb_odczytu", role: "admin", ...(await requestMeta()), details: { wlaczony: on } });
  revalidatePath("/", "layout");
  return {
    success: on
      ? "Tryb tylko do odczytu włączony. Osoby z hasłem edycji mogą tylko oglądać; Ty możesz dalej zmieniać drzewo."
      : "Tryb tylko do odczytu wyłączony. Edycja znów działa dla wszystkich z hasłem edycji.",
  };
}

/** Osoba na środku drzewa u wszystkich, którzy nie wybrali u siebie „Zacznij ode mnie”; puste pole = bez wyboru. */
export async function setStartPersonAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const parsed = z.union([z.literal(""), z.guid()]).safeParse(formData.get("osoba"));
  if (!parsed.success) return { error: "Nieprawidłowe dane." };
  const database = db();
  if (parsed.data) {
    const [person] = await database
      .select({ id: persons.id })
      .from(persons)
      .where(and(eq(persons.id, parsed.data), isNull(persons.deletedAt)));
    if (!person) return { error: "Tej osoby nie ma już w drzewie. Odśwież stronę i wybierz ponownie." };
    await setSetting(database, "start_person_id", person.id);
  } else await clearSetting(database, "start_person_id");
  revalidatePath("/", "layout");
  return { success: parsed.data ? "Zapisane. Drzewo zaczyna się teraz od tej osoby." : "Usunięte. Drzewo zaczyna się od najmłodszego pokolenia." };
}

/** Rodzina pokazywana w samouczku „Co tu można zobaczyć?”; puste pole = dobierana z drzewa. */
export async function setTourSurnameAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const parsed = z.string().max(200).safeParse(formData.get("nazwisko"));
  if (!parsed.success) return { error: "Nieprawidłowe dane." };
  const database = db();
  if (parsed.data) {
    if (!surnameMembers(await loadTree(database), parsed.data).size) return { error: "Tego nazwiska nie ma już w drzewie. Odśwież stronę i wybierz ponownie." };
    await setSetting(database, "tour_surname", parsed.data);
  } else await clearSetting(database, "tour_surname");
  revalidatePath("/", "layout");
  return { success: parsed.data ? "Zapisane. Samouczek pokazuje teraz tę rodzinę." : "Zapisane. Samouczek sam dobiera rodzinę z drzewa." };
}

/** Kopia zapasowa na żądanie (E7): JSON + GEDCOM e-mailem na ADMIN_EMAIL (Resend). */
export async function sendBackupAction(): Promise<AdminActionState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const database = db();
  const meta = await requestMeta();
  let res: BackupResult;
  try {
    res = await sendBackup(database, { sessionId: session.id });
  } catch (e) {
    console.error("Kopia zapasowa:", e);
    res = { ok: false, code: "wyjatek", error: "Nie udało się przygotować kopii. Spróbuj ponownie; jeśli błąd się powtarza, pobierz pliki przyciskami eksportu." };
  }
  if (res.ok) {
    await logSecurity(database, {
      type: "kopia",
      role: "admin",
      ...meta,
      details: { ok: true, osoby: res.persons, zwiazki: res.unions, rozmiar: res.bytes, wiadomosc: res.id, sesja: sessionTag(session.id) },
    });
    return { success: `Wysłano kopię na ${res.to} (osoby: ${res.persons}, ${Math.max(1, Math.round(res.bytes / 1024))} KB). Sprawdź skrzynkę — także folder „Spam”.` };
  }
  if (res.code !== "cooldown") await logSecurity(database, { type: "kopia", role: "admin", ...meta, details: { ok: false, kod: res.code } });
  return { error: res.error };
}

export type SyncKeyState = { error?: string; success?: string; key?: string };

/** Klucz do wysyłania z folderu badań: nowy (poprzedni przestaje działać) albo wyłączenie. Klucz widać tylko raz. */
export async function syncKeyAction(_prev: SyncKeyState, formData: FormData): Promise<SyncKeyState> {
  const session = await getSession();
  if (session?.role !== "admin") return { error: "Sesja administratora wygasła. Zaloguj się ponownie." };
  const off = formData.get("akcja") === "wylacz";
  const database = db();
  const key = off ? null : await createSyncKey(database);
  if (off) await disableSyncKey(database);
  await logSecurity(database, { type: "wysylanie", role: "admin", ...(await requestMeta()), details: { klucz: off ? "wylaczony" : "utworzony" } });
  revalidatePath("/admin");
  return key
    ? { key, success: "Klucz utworzony. Pobierz plik teraz — po odświeżeniu strony nie da się go już zobaczyć." }
    : { success: "Klucz wyłączony. Program na komputerze nie ma już dostępu do strony." };
}
