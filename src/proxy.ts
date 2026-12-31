import { NextResponse, type NextRequest } from "next/server";
import { TOUR_COOKIE, TOUR_URL } from "@/lib/app";
import { buildCsp, generateNonce, storageOrigin } from "@/lib/security/csp";

const SESSION_COOKIE = "drzewo_sesja";
const PUBLIC_PATHS = ["/logowanie", "/robots.txt"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/**
 * 1. Ścisły CSP z nonce dla każdej odpowiedzi HTML.
 * 2. Optymistyczne przekierowanie na ekran hasła, gdy brak ciasteczka sesji
 *    (właściwa weryfikacja sesji odbywa się po stronie serwera w layoucie).
 * 3. Pierwsza wizyta na tym urządzeniu: samouczek zamiast drzewa. Tylko przy otwarciu strony w przeglądarce — przejścia
 *    z menu (i ich wczytywanie na zapas) idą zawsze do drzewa, bo zapamiętane przekierowanie zawracałoby z powrotem.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const nonce = generateNonce();
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development", storageOrigin(process.env.SUPABASE_URL));

  if (!isPublic(pathname) && !request.cookies.has(SESSION_COOKIE)) {
    const url = request.nextUrl.clone();
    url.pathname = "/logowanie";
    url.search = "";
    const target = pathname + search;
    if (target !== "/") url.searchParams.set("dalej", target);
    const redirect = NextResponse.redirect(url);
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }

  const opened = request.headers.get("sec-fetch-dest") === "document";
  if (opened && (pathname === "/" || pathname === "/drzewo") && !search && !isPublic(pathname) && !request.cookies.has(TOUR_COOKIE)) {
    const url = request.nextUrl.clone();
    url.pathname = TOUR_URL;
    const redirect = NextResponse.redirect(url);
    redirect.headers.set("Content-Security-Policy", csp);
    redirect.headers.set("Cache-Control", "no-store");
    return redirect;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Bez wyjątku dla żądań „prefetch”: taki nagłówek może wysłać każdy.
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|manifest.webmanifest|ikona.svg|ikona-180.png|ikona-192.png|ikona-512.png|sw.js).*)",
  ],
};
