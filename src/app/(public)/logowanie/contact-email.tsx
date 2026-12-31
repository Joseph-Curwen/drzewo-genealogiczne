"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Adres kontaktowy na ekranie logowania (widocznym bez hasła) — ukryty przed botami zbierającymi adresy:
 * serwer wysyła go zakodowanego (`encodeContact`), w kodzie strony nie ma ani adresu, ani „mailto:”.
 * Dopiero przeglądarka składa go po uruchomieniu skryptów; bez JavaScriptu zostaje sam napis.
 */
export function ContactEmail({ code }: { code: string }) {
  const email = useSyncExternalStore(
    subscribe,
    () => decodeContact(code),
    () => null,
  );
  if (!email) return <span>napisz do osoby prowadzącej drzewo.</span>;
  return (
    <a href={`mailto:${email}`} className="font-medium [overflow-wrap:anywhere] text-accent underline underline-offset-2">
      {email}
    </a>
  );
}

function decodeContact(code: string): string | null {
  try {
    return atob(code.split("").reverse().join(""));
  } catch {
    return null;
  }
}
