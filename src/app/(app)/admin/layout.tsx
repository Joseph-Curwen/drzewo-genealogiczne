import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

/** Panel administratora: tylko sesja administratora (hasło + 2FA). */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const session = await getSession();
  if (session?.role !== "admin") redirect("/logowanie/admin");
  return <>{children}</>;
}
