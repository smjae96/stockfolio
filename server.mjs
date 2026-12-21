import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { collect, candles, coalesce } from "./lib/feed.mjs";

const root = new URL("./web/", import.meta.url);
const allowed = new Set([
  "index.html",
  "mark.svg",
  "theme.css",
  "main.mjs",
  "visuals.mjs",
  "books.mjs",
  "indicators.mjs",
  "research.mjs",
  "fixtures.mjs",
]);
const types = {
  html: "text/html",
  css: "text/css",
  mjs: "text/javascript",
  svg: "image/svg+xml",
};

export function createApp(
  file = ":memory:",
  load = collect,
  history = candles,
) {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, received INTEGER NOT NULL, payload TEXT NOT NULL) STRICT",
  );
  const put = db.prepare("INSERT INTO samples(received,payload) VALUES (?,?)");
  const trim = db.prepare(
    "DELETE FROM samples WHERE id <= (SELECT MAX(id)-300 FROM samples)",
  );
  const list = db.prepare(
    "SELECT payload FROM samples ORDER BY id DESC LIMIT 30",
  );
  const tick = coalesce(async () => {
    const data = await load();
    put.run(data.at, JSON.stringify(data));
    trim.run();
    return data;
  }, 1500);
  const daily = coalesce(history, 30000);
  const app = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    function send(status, body, type = "application/json") {
      res.writeHead(status, { "Content-Type": type + "; charset=utf-8" });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    }
    const host = req.headers.host;
    const port = app.address()?.port;
    const landing =
      req.headers["sec-fetch-mode"] === "navigate" &&
      req.headers["sec-fetch-dest"] === "document" &&
      ["/", "/index.html"].includes(req.url.split("?")[0]);
    if (
      !["127.0.0.1:" + port, "localhost:" + port].includes(host) ||
      (!landing &&
        ((req.headers.origin && req.headers.origin !== "http://" + host) ||
          ["cross-site", "same-site"].includes(req.headers["sec-fetch-site"])))
    )
      return send(403, { error: "ORIGIN" });
    if (req.method !== "GET") return send(405, { error: "READ_ONLY" });
    const path = req.url.split("?")[0];
    try {
      if (path === "/api/snapshot") return send(200, await tick());
      if (path === "/api/replay")
        return send(
          200,
          list.all().map((x) => JSON.parse(x.payload)),
        );
      if (path === "/api/candles") return send(200, await daily());
      if (path === "/api/health") return send(200, { ready: true });
      const name = path === "/" ? "index.html" : path.slice(1);
      if (!allowed.has(name)) return send(404, { error: "NOT_FOUND" });
      send(
        200,
        await readFile(new URL(name, root)),
        types[name.split(".").pop()],
      );
    } catch {
      send(503, { error: "UNAVAILABLE" });
    }
  });
  app.once("close", () => db.close());
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp(fileURLToPath(new URL("./samples.sqlite", import.meta.url))).listen(
    4317,
    "127.0.0.1",
    () => console.log("StockFolio → http://127.0.0.1:4317"),
  );
}
