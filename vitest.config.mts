import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
    // Migracje bazy testowej raz; pliki po kolei, bo testy integracyjne czyszczą wspólną bazę.
    globalSetup: ["./tests/support/vitest-global-setup.ts"],
    fileParallelism: false,
  },
});
