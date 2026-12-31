import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { OfflineClear } from "@/components/offline/offline-clear";
import { AuthCard } from "@/components/ui/form";
import { LOGIN_NAME } from "@/lib/app";
import { getSession } from "@/lib/auth/session";
import { adminEmail } from "@/lib/env";
import { ContactEmail } from "./contact-email";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: { absolute: LOGIN_NAME } };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/logowanie">) {
  const session = await getSession();
  if (session) redirect("/");
  const params = await searchParams;
  // Adres z env ADMIN_EMAIL (nie z repo); bez zmiennej sam napis „Strona prywatna.”. Do przeglądarki idzie zakodowany
  // (base64 od tyłu) — w kodzie strony nie ma adresu, więc boty zbierające adresy go nie znajdą (contact-email.tsx).
  const email = adminEmail();
  const contact = email ? Buffer.from(email, "utf8").toString("base64").split("").reverse().join("") : null;
  const dalej = typeof params.dalej === "string" ? params.dalej : undefined;

  return (
    <AuthCard>
      <OfflineClear />
      <div className="mb-7 flex flex-col items-center gap-4 text-center">
        <BrandMark size={64} />
        <div className="anim-wejscie-2">
          <h1 className="text-xl font-semibold leading-tight tracking-tight">{LOGIN_NAME}</h1>
          <p className="mt-1.5 text-sm text-muted">
            Strona prywatna.
            {contact ? (
              <>
                {" "}
                Nie masz hasła? Skontaktuj się: <ContactEmail code={contact} />
              </>
            ) : null}
          </p>
        </div>
      </div>
      <LoginForm dalej={dalej} />
      <p className="mt-6 text-center text-xs text-muted">
        <Link href="/logowanie/admin" className="underline-offset-2 hover:underline">
          Logowanie administratora
        </Link>
      </p>
    </AuthCard>
  );
}
