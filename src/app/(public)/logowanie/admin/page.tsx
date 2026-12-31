import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { AuthCard } from "@/components/ui/form";
import { adminState, setupProblems } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AdminLoginForm, AdminSetupForm } from "./forms";

export const metadata: Metadata = { title: "Logowanie administratora" };
export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const session = await getSession();
  if (session?.role === "admin") redirect("/admin");
  const state = await adminState(db());
  const e = env();
  const problems = setupProblems({ setupCode: e.ADMIN_SETUP_CODE, encryptionKey: e.APP_ENCRYPTION_KEY });
  const canSetup = problems.length === 0;

  return (
    <AuthCard>
      <div className="mb-7 flex flex-col items-center gap-4 text-center">
        <BrandMark size={64} />
        <div className="anim-wejscie-2">
          <h1 className="text-xl font-semibold leading-tight tracking-tight">
            {state === "gotowy" ? "Administrator" : "Konfiguracja administratora"}
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            {state === "gotowy" ? "Hasło i kod z aplikacji w telefonie." : "Jednorazowo: hasło i weryfikacja dwuetapowa."}
          </p>
        </div>
      </div>
      {state === "gotowy" ? (
        <AdminLoginForm />
      ) : canSetup ? (
        <AdminSetupForm />
      ) : (
        <div className="rounded-[var(--radius-card)] bg-accent-soft px-3 py-3 text-sm">
          <p>Administrator nie jest jeszcze skonfigurowany. Do konfiguracji brakuje:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5" data-testid="setup-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p className="mt-2">
            Po poprawce w Vercel: <strong>Deployments → ⋯ → Redeploy</strong>, a potem odśwież tę stronę. Instrukcja:{" "}
            <code>README.md</code>.
          </p>
        </div>
      )}
      <p className="mt-6 text-center text-xs text-muted">
        <Link href="/logowanie" className="underline-offset-2 hover:underline">
          ← Zwykłe logowanie
        </Link>
      </p>
    </AuthCard>
  );
}
