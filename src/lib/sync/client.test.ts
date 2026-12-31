import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";

/** W Windowsie Python nie ma polecenia `python3`. */
const PYTHON = process.platform === "win32" ? "python" : "python3";

/** Domyślny typ Pythona (application/x-www-form-urlencoded) sprawia, że Vercel odrzuca duży folder błędem 400. */
it("program wysyła folder jako application/octet-stream", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "drzewo-program-"));
  await writeFile(path.join(dir, "tresci.csv"), "nazwa pliku;treść;tłumaczenie\n");
  await writeFile(path.join(dir, "opowiesci.csv"), "\ufeffstały numer;rodzaj\nO1;opowieść\n");
  const seen: { url?: string; type?: string; body: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => {
      seen.push({ url: req.url, type: req.headers["content-type"], body: JSON.parse(gunzipSync(Buffer.concat(parts)).toString("utf8")) as Record<string, unknown> });
      const report = { errors: [], warnings: [], conflicts: [], resolved: [], removals: [], vanished: [], tally: {}, counts: { osoby: 0, rodziny: 0, pliki: 0, ciekawostki: 0 }, wycofane: 0, zmian: 1, doWgrania: [], odcisk: "0123456789abcdef", zapamietac: false };
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(req.url?.endsWith("/zapisz") ? { ok: true, naStronie: report.counts } : report));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    for (const f of ["rodzina.ged", "pliki.csv", "ciekawostki.csv", "wycofane.csv"]) await writeFile(path.join(dir, f), "");
    await writeFile(path.join(dir, "klucz.txt"), `drzewo_${"a".repeat(43)}`);
    const env = { ...process.env, DRZEWO_STRONA: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, DRZEWO_KLUCZ_PLIK: path.join(dir, "klucz.txt"), PYTHONDONTWRITEBYTECODE: "1" };
    await new Promise<void>((resolve, reject) =>
      execFile(PYTHON, ["public/drzewo-wyslij.py", "wyslij", "--folder", dir, "--kod", "0123456789abcdef"], { env }, (e, _out, err) => (e ? reject(new Error(err || e.message)) : resolve())),
    );
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
  expect(seen.map((r) => [r.url, r.type])).toEqual([
    ["/api/wysylanie/sprawdz", "application/octet-stream"],
    ["/api/wysylanie/zapisz", "application/octet-stream"],
  ]);
  expect(seen[1]!.body.odcisk).toBe("0123456789abcdef");
  expect(seen[1]!.body.tresci).toContain("tłumaczenie");
  expect(seen[1]!.body.fragmenty).toBeNull(); // pliki nieobowiązkowe
  expect(seen[1]!.body.opowiesci).toContain("opowieść");
});
