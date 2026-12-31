import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/app";

/**
 * Manifest aplikacji: „Dodaj do ekranu głównego” na telefonie daje ikonę i widok bez paska przeglądarki.
 * Plik jest publiczny (przeglądarka pobiera go bez ciasteczek) — zawiera tylko nazwę i ikony, żadnych danych rodziny.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: "Drzewo",
    description: "Prywatne drzewo genealogiczne rodziny.",
    lang: "pl",
    start_url: "/drzewo",
    display: "standalone",
    background_color: "#f7f2ea",
    theme_color: "#a05f06",
    icons: [
      { src: "/ikona-192.png", sizes: "192x192", type: "image/png" },
      { src: "/ikona-512.png", sizes: "512x512", type: "image/png" },
      { src: "/ikona.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
