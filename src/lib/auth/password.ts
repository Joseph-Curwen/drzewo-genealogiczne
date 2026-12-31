import { hash, verify, type Algorithm } from "@node-rs/argon2";

/** Parametry argon2id (OWASP 2024: 64 MiB, 3 iteracje, 1 wątek). */
const ARGON2_OPTIONS = {
  // 2 = Argon2id (const enum pakietu; wartość liczbowa, bo isolatedModules nie pozwala czytać const enum)
  algorithm: 2 as Algorithm,
  memoryCost: 64 * 1024,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
};

/** Minimalna długość hasła podglądu i administratora. Hasło edycji nie ma wymagań. */
export const MIN_PASSWORD_LENGTH = 8;

/** Stały hash używany, gdy rola nie ma hasła — wyrównuje czas odpowiedzi. */
let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hash("drzewo-dummy-password-for-timing", ARGON2_OPTIONS);
  return dummyHashPromise;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Weryfikacja odporna na pomiar czasu: zawsze liczy argon2, nawet gdy brak hasha. */
export async function verifyPassword(storedHash: string | null | undefined, password: string): Promise<boolean> {
  const target = storedHash ?? (await dummyHash());
  try {
    const ok = await verify(target, password, ARGON2_OPTIONS);
    return ok && storedHash != null;
  } catch {
    return false;
  }
}

/** Wymagania dla nowego hasła: podgląd i administrator — min. 8 znaków; edycja — dowolne (byle niepuste). */
export function validateNewPassword(password: string, role: "viewer" | "editor" | "admin"): string | null {
  if (password.length === 0) return "Wpisz hasło.";
  if (role === "editor") return null;
  if (password.length < MIN_PASSWORD_LENGTH) return `Hasło musi mieć co najmniej ${MIN_PASSWORD_LENGTH} znaków.`;
  return null;
}
