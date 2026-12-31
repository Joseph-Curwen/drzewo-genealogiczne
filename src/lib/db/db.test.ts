import { describe, expect, it } from "vitest";
import { DB_OPTIONS } from "./index";

describe("połączenie z bazą (pooler Supabase)", () => {
  it("bez pipeliningu i z limitem czasu zapytania — Supavisor zawiesza zapytania wysłane gęsiego", () => {
    expect(DB_OPTIONS.prepare).toBe(false);
    expect(DB_OPTIONS.max_pipeline).toBe(1);
    expect(DB_OPTIONS.query_timeout).toBeGreaterThan(0);
  });
});
