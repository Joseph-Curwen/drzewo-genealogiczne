import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { cookies } from "next/headers";
import { APP_NAME } from "@/lib/app";
import "./globals.css";

// latin-ext jest konieczny dla ą ę ł ż ź ć ń ó ś.
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "Prywatne drzewo genealogiczne rodziny.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  icons: { icon: "/ikona.svg", apple: "/ikona-180.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f2ea" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1814" },
  ],
};

/** Motyw z ciasteczka „motyw” (jasny / ciemny); brak = jak w systemie. */
async function themeAttr(): Promise<"light" | "dark" | undefined> {
  const value = (await cookies()).get("motyw")?.value;
  return value === "jasny" ? "light" : value === "ciemny" ? "dark" : undefined;
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" data-theme={await themeAttr()} data-litery={(await cookies()).get("litery")?.value === "duze" ? "duze" : undefined} className={`${figtree.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
