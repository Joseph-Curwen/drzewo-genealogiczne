"use client";

import { ErrorScreen } from "@/components/ui/error-screen";
import "./globals.css";

/** Błąd w głównym layoucie — własny <html>, bo layout się nie wyrenderował. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pl">
      <body className="flex min-h-full flex-col">
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
