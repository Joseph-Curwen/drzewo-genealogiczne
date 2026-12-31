import "server-only";
import { NextResponse } from "next/server";
import type { Role } from "@/lib/db/schema";
import { csrfToken, getSession, hasRole, type SessionInfo } from "./session";

/*
  Ochrona Route Handlers: sesja z bazy + rola; dla zapisów dodatkowo zgodny nagłówek Origin
  i token CSRF (nagłówek x-csrf-token, wartość z <meta name="csrf-token"> na stronie).
*/

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

function expectedOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export async function requireApi(
  req: Request,
  role: Role,
  options: { write?: boolean } = {},
): Promise<{ session: SessionInfo } | { response: NextResponse }> {
  const session = await getSession();
  if (!session) return { response: jsonError(401, "Sesja wygasła. Zaloguj się ponownie.") };
  if (!hasRole(session, role)) return { response: jsonError(403, "Brak uprawnień.") };
  if (options.write) {
    const origin = req.headers.get("origin");
    if (!origin || origin !== expectedOrigin(req)) return { response: jsonError(403, "Nieprawidłowe pochodzenie żądania.") };
    if (req.headers.get("x-csrf-token") !== csrfToken(session)) {
      return { response: jsonError(403, "Nieprawidłowy token bezpieczeństwa. Odśwież stronę.") };
    }
  }
  return { session };
}
