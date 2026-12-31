"use server";

import { redirect } from "next/navigation";
import { logSecurity } from "@/lib/auth/security-log";
import { destroySession, getSession, requestMeta } from "@/lib/auth/session";
import { db } from "@/lib/db";

export async function logoutAction(): Promise<void> {
  const session = await getSession();
  await destroySession();
  if (session) await logSecurity(db(), { type: "wylogowanie", role: session.role, ...(await requestMeta()) });
  redirect("/logowanie");
}
