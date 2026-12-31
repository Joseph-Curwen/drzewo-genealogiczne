import { describe, expect, it } from "vitest";
import { resolveStack, type StackBatch } from "./history";

const b = (batchId: string, kind: StackBatch["kind"], undoOf: string | null, undone = false): StackBatch => ({ batchId, kind, undoOf, undone });

describe("stos cofnij/ponów", () => {
  it("dwie zmiany → cofnij ostatnią, nic do ponowienia", () => {
    expect(resolveStack([b("O2", "do", null), b("O1", "do", null)])).toEqual({ undo: "O2", redo: null });
  });

  it("po cofnięciu: cofnij poprzednią, ponów cofniętą", () => {
    expect(resolveStack([b("U2", "undo", "O2"), b("O2", "do", null, true), b("O1", "do", null)])).toEqual({ undo: "O1", redo: "U2" });
  });

  it("dwa cofnięcia, jedno ponowienie → można dalej ponawiać i cofać ponowione", () => {
    const list = [b("R1", "redo", "U1"), b("U1", "undo", "O1", true), b("U2", "undo", "O2"), b("O2", "do", null, true), b("O1", "do", null, true)];
    expect(resolveStack(list)).toEqual({ undo: "R1", redo: "U2" });
  });

  it("nowa zmiana po cofnięciu czyści możliwość ponowienia", () => {
    expect(resolveStack([b("N", "do", null), b("U2", "undo", "O2"), b("O2", "do", null, true)])).toEqual({ undo: "N", redo: null });
  });

  it("pusta sesja", () => {
    expect(resolveStack([])).toEqual({ undo: null, redo: null });
  });
});
