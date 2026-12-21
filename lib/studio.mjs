import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

import { valid, fault } from "./brokers.mjs";
import { positionsOf } from "../web/positions.mjs";
import { hub } from "./live.mjs";
const files = new Map(
  [
    "theme.css",
    "positions.mjs",
    "brands.mjs",
    "fundamentals.mjs",
    "PretendardVariable.woff2",
    "visuals.mjs",
    "mark.svg",
    "research.mjs",
    "indicators.mjs",
    "stocks.css",
    "stocks.mjs",
    "signals.mjs",
    "stocks.html",
  ].map((f) => ["/" + f, new URL("../web/" + f, import.meta.url)]),
);
const ext = {
  woff2: "font/woff2",
  html: "text/html",
  mjs: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
};
function cached(read, ttl, max = 48) {
  const map = new Map();
  return (key) => {
    if (map.get(key)?.until > Date.now()) return map.get(key).value;
    if (map.size >= max) map.delete(map.keys().next().value);
    const value = Promise.resolve()
      .then(() => read(key))
      .catch((err) => {
        map.delete(key);
        throw err;
      });
    map.set(key, { value, until: Date.now() + ttl });
    return value;
  };
}

export function createStockServer(api, readLocal = null) {
  const live = hub(api);
  const quotes = cached((key) => api.quotes(key.split(",")), 10000);
  const bars = cached((id) => api.history(id), 300000);
  let connections = 0;
  let count = 0,
    start = 0;
  const app = createServer(async (req, res) => {
    function send(status, data, type = "application/json") {
      res.writeHead(status, {
        "Content-Type": type + "; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(type === "application/json" ? JSON.stringify(data) : data);
    }
    const host = req.headers.host,
      port = app.address()?.port;
    if (!["127.0.0.1:" + port, "localhost:" + port].includes(host))
      return send(403, {});
    if (req.method !== "GET") return send(405, {});
    if (req.url.length > 700) return send(400, {});
    const [path, query] = req.url.split("?");
    const params = new URLSearchParams(query);
    try {
      if (/^\/logos\/[A-Z0-9]{1,6}(?:\.[A-Z])?\.png$/.test(path)) {
        const png = await readFile(new URL("../web" + path, import.meta.url)).catch(() => null);
        if (!png) return send(404, {});
        return send(200, png, "image/png");
      }
      const file = files.get(path === "/" ? "/stocks.html" : path);
      if (file)
        return send(
          200,
          await readFile(file),
          ext[file.pathname.split(".").pop()],
        );
      if (
        req.headers["x-foliotape"] !== "stocks" ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        (req.headers["sec-fetch-site"] &&
          req.headers["sec-fetch-site"] !== "same-origin")
      )
        return send(403, {});
      if (Date.now() - start > 60000) {
        start = Date.now();
        count = 0;
      }
      if (++count > 80) return send(429, {});
      if (path === "/market/status")
        return send(200, { ...api.status(), localBook: !!readLocal });
      if (path === "/market/local-book" && readLocal) {
        const book = await readLocal();
        return send(200, {
          asOf: Number.isFinite(book?.savedAt) ? book.savedAt : null,
          positions: positionsOf(book).map((row) => {
            const label =
              book?.names?.[row.id + ".KS"] ??
              book?.names?.[row.id + ".KQ"] ??
              book?.names?.[row.id];
            return typeof label === "string"
              ? { ...row, label: label.slice(0, 64) }
              : row;
          }),
        });
      }
      if (path === "/market/quotes" || path === "/market/live") {
        const ids = [...new Set((params.get("ids") || "").split(","))];
        if (
          ids.length > (path === "/market/live" ? 24 : 12) ||
          !ids.every(valid)
        )
          return send(400, {});
        if (path === "/market/quotes")
          return send(200, {
            quotes: await quotes(ids.join(",")),
            at: Date.now(),
          });
        if (connections >= 8) return send(429, {});
        connections++;
        res.writeHead(200, {
          "Content-Type": "application/x-ndjson",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        const write = (data) => {
          if (!res.destroyed && !res.write(JSON.stringify(data) + "\n"))
            res.destroy();
        };
        const detach = live(ids, write);
        const heartbeat = setInterval(
          () => write({ beat: Date.now(), feed: api.status().feed }),
          15000,
        );
        res.on("close", () => {
          detach();
          clearInterval(heartbeat);
          connections--;
        });
        return;
      }
      if (path === "/market/history") {
        const id = params.get("id");
        if (!valid(id)) return send(400, {});
        return send(200, await bars(id));
      }
      send(404, {});
    } catch (e) {
      send(503, { error: fault(e) });
    }
  });
  return app;
}
