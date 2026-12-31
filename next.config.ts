import type { NextConfig } from "next";

/**
 * Nagłówki bezpieczeństwa wspólne dla wszystkich odpowiedzi.
 * CSP (z nonce per żądanie) ustawia `src/proxy.ts`, bo wymaga wartości losowej.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), interest-cohort=()",
  },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, nosnippet, noimageindex" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Cała aplikacja jest prywatna i dynamiczna (sesja w ciasteczku), więc Cache Components nic nie daje.
  cacheComponents: false,
  // Pakiety natywne / z własnym połączeniem sieciowym zostają poza bundlem serwera.
  serverExternalPackages: ["@node-rs/argon2", "postgres"],
  // Przykładowe pliki (E4) czytane z dysku przez akcję w panelu administratora — muszą trafić do funkcji Vercel.
  outputFileTracingIncludes: { "/admin": ["./src/lib/seed/pliki/**"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
