// Atrapa API Resend do testów e2e: POST /emails (jak https://api.resend.com/emails) zapamiętuje wiadomość,
// GET /__ostatnia zwraca ostatnią (test sprawdza załączniki). Uruchamia ją Playwright (playwright.config.ts → webServer).
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_RESEND_PORT ?? 54401);
let last = null;
let count = 0;

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && url.pathname === "/__ostatnia") return send(res, last ? 200 : 404, last ? { ...last, count } : { count });
    if (req.method === "POST" && url.pathname === "/emails") {
      if (req.headers.authorization !== "Bearer re_klucz_testowy_atrapy") {
        return send(res, 403, { statusCode: 403, name: "invalid_api_key", message: "API key is invalid" });
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(res, 422, { statusCode: 422, name: "validation_error", message: "Invalid JSON" });
      }
      count += 1;
      last = body;
      return send(res, 200, { id: `atrapa-${count}` });
    }
    send(res, 404, { name: "not_found", message: "Not found" });
  });
}).listen(PORT, "127.0.0.1");
