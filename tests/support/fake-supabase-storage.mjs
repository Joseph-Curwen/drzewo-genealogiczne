// Atrapa Supabase Storage do testów e2e: te same adresy HTTP, których używa @supabase/supabase-js
// (bucket, podpisane wgrywanie i pobieranie, Range, lista, usuwanie). Pliki na dysku w układzie jak magazyn lokalny
// (<katalog>/<ścieżka>), więc global-setup może je wypełnić przez localStorageDriver.
// Uruchamia ją Playwright (playwright.config.ts → webServer). Tylko do testów — bez sprawdzania kluczy.
import { createServer } from "node:http";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.FAKE_STORAGE_PORT ?? 54400);
const ROOT = path.resolve(process.env.FAKE_STORAGE_DIR ?? ".data/pliki-e2e");
const buckets = new Map();

const send = (res, status, body, headers = {}) => {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(data);
};
const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
const file = (p) => {
  const f = path.resolve(ROOT, decodeURIComponent(p));
  if (!f.startsWith(ROOT + path.sep)) throw new Error("zła ścieżka");
  return f;
};
const exists = (f) => stat(f).then(() => true, () => false);

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const p = url.pathname;
    if (req.method === "OPTIONS") {
      return send(res, 204, "", {
        "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
        "access-control-allow-headers": "*",
      });
    }
    if (p === "/health") return send(res, 200, { ok: true });
    let m;
    if ((m = /^\/storage\/v1\/bucket\/([^/]+)$/.exec(p))) {
      if (req.method === "GET") return buckets.has(m[1]) ? send(res, 200, buckets.get(m[1])) : send(res, 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
      if (req.method === "PUT") return send(res, 200, { message: "Successfully updated" });
    }
    if (p === "/storage/v1/bucket" && req.method === "POST") {
      const b = JSON.parse((await readBody(req)).toString());
      buckets.set(b.id, { ...b, public: !!b.public });
      return send(res, 200, { name: b.id });
    }
    // Podpisany adres wgrywania.
    if ((m = /^\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/.exec(p))) {
      if (req.method === "POST") return send(res, 200, { url: `/object/upload/sign/${m[1]}/${m[2]}?token=t` });
      if (req.method === "PUT") {
        const f = file(m[2]);
        if (await exists(f)) return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
        await mkdir(path.dirname(f), { recursive: true });
        await writeFile(f, await readBody(req));
        return send(res, 200, { Key: `${m[1]}/${m[2]}` });
      }
    }
    // Podpisany adres pobierania (z Range).
    if ((m = /^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(p))) {
      if (req.method === "POST") {
        if (!(await exists(file(m[2])))) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
        return send(res, 200, { signedURL: `/object/sign/${m[1]}/${m[2]}?token=t` });
      }
      if (req.method === "GET") {
        const f = file(m[2]);
        if (!(await exists(f))) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
        const data = await readFile(f);
        const type = f.endsWith(".pdf") ? "application/pdf" : f.endsWith(".jpg") ? "image/jpeg" : "image/webp";
        const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
        if (range) {
          const a = Number(range[1]);
          const b = Math.min(Number(range[2]), data.length - 1);
          return send(res, 206, data.subarray(a, b + 1), { "content-type": type, "content-range": `bytes ${a}-${b}/${data.length}` });
        }
        return send(res, 200, data, { "content-type": type });
      }
    }
    if ((m = /^\/storage\/v1\/object\/list\/([^/]+)$/.exec(p)) && req.method === "POST") {
      const { prefix } = JSON.parse((await readBody(req)).toString());
      const names = await readdir(path.join(ROOT, prefix)).catch(() => []);
      return send(res, 200, names.map((name) => ({ name, id: null, created_at: new Date().toISOString() })));
    }
    if ((m = /^\/storage\/v1\/object\/([^/]+)$/.exec(p)) && req.method === "DELETE") {
      const { prefixes } = JSON.parse((await readBody(req)).toString());
      for (const x of prefixes) await rm(file(x), { force: true });
      return send(res, 200, prefixes.map((name) => ({ name })));
    }
    if ((m = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(p))) {
      const f = file(m[2]);
      if (req.method === "GET") return (await exists(f)) ? send(res, 200, await readFile(f), { "content-type": "application/octet-stream" }) : send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
      if (req.method === "POST" || req.method === "PUT") {
        await mkdir(path.dirname(f), { recursive: true });
        await writeFile(f, await readBody(req));
        return send(res, 200, { Key: `${m[1]}/${m[2]}`, Id: m[2] });
      }
    }
    send(res, 404, { statusCode: "404", error: "not_found", message: `Atrapa: brak ${req.method} ${p}` });
  } catch (e) {
    send(res, 500, { statusCode: "500", error: "internal", message: String(e) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Atrapa Supabase Storage: http://127.0.0.1:${PORT} → ${ROOT}`));
