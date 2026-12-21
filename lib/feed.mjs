import { decode } from "../web/books.mjs";
import { validateBars } from "../web/research.mjs";
const okx = "https://www.okx.com/api/v5/market/";
const endpoints = {
  OKX: okx + "books?instId=BTC-USDT&sz=20",
  Bybit:
    "https://api.bybit.com/v5/market/orderbook?category=spot&symbol=BTCUSDT&limit=20",
};

async function read(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(3800),
    redirect: "error",
  });
  if (!res.ok) throw Error("HTTP " + res.status);
  return res.json();
}

export async function collect(fetchJson = read) {
  const start = Date.now();
  const responses = await Promise.all(
    Object.entries(endpoints).map(async ([name, url]) => {
      try {
        const book = decode(name, await fetchJson(url));
        return { book, ms: Date.now() - start };
      } catch {
        return { missing: name, ms: Date.now() - start };
      }
    }),
  );
  return {
    at: Date.now(),
    books: responses.filter((x) => x.book).map((x) => x.book),
    missing: responses.filter((x) => x.missing).map((x) => x.missing),
    ms: Math.max(...responses.map((x) => x.ms)),
  };
}

export async function candles(fetchJson = read) {
  const result = await fetchJson(
    okx + "candles?instId=BTC-USDT&bar=1Dutc&limit=300",
  );
  if (result.code !== "0") throw Error("API");
  const rows = result.data
    .filter((row) => row[8] === "1")
    .reverse()
    .map((row) => {
      const [time, open, high, low, close, volume] = row
        .slice(0, 6)
        .map(Number);
      return { time, open, high, low, close, volume, adjusted: false };
    });
  validateBars(rows);
  const day = 86400000;
  if (
    rows.some(
      (r, i) => r.time % day !== 0 || (i && r.time - rows[i - 1].time !== day),
    ) ||
    rows.at(-1).time + day > Date.now() ||
    Date.now() - rows.at(-1).time > day * 2 + 60000
  )
    throw Error("CANDLE_GAP");
  return rows;
}

// Coalesce concurrent readers. No background polling when the dashboard is closed.
export function coalesce(loader, ttl) {
  let pending,
    expires = 0;
  return () => {
    if (!pending || Date.now() > expires) {
      expires = Infinity;
      pending = Promise.resolve()
        .then(loader)
        .finally(() => {
          expires = Date.now() + ttl;
        });
    }
    return pending;
  };
}
