function normalize(rows, order) {
  if (!Array.isArray(rows) || rows.length < 1) throw Error("EMPTY");
  let last;
  return rows.slice(0, 20).map(([p, q]) => {
    const price = Number(p),
      size = Number(q);
    if (
      !(price > 0 && size > 0 && price < 1e10 && size < 1e10) ||
      (last !== undefined && (price - last) * order <= 0)
    )
      throw Error("BAD_LEVEL");
    last = price;
    return [price, size];
  });
}

export function decode(venue, payload) {
  const ok = venue === "OKX";
  if (ok ? payload.code !== "0" : venue !== "Bybit" || payload.retCode !== 0)
    throw Error("API");
  const raw = ok ? payload.data[0] : payload.result;
  const asks = normalize(ok ? raw.asks : raw.a, 1);
  const bids = normalize(ok ? raw.bids : raw.b, -1);
  const ts = Number(raw.ts);
  if (!Number.isSafeInteger(ts) || ts <= 0 || bids[0][0] >= asks[0][0])
    throw Error("CROSSED_OR_TIME");
  return { venue, asks, bids, ts };
}

function walk(levels, qty) {
  let left = qty,
    total = 0;
  for (const [price, size] of levels) {
    const take = Math.min(left, size);
    total += take * price;
    left -= take;
    if (left < 1e-12) return total;
  }
  return null;
}

export function compare(books, now, qty = 0.2, fee = 5, buffer = 2) {
  if (
    ![now, qty, fee, buffer].every(Number.isFinite) ||
    qty < 0.00001 ||
    qty > 100 ||
    fee < 0 ||
    buffer < 0 ||
    fee > 200 ||
    buffer > 200
  )
    return { status: "INPUT" };
  if (books.length !== 2 || books[0].venue === books[1].venue)
    return { status: "OFFLINE" };
  if (books.some((x) => x.ts > now + 500 || now - x.ts > 5000))
    return { status: "STALE" };
  if (Math.abs(books[0].ts - books[1].ts) > 1500) return { status: "SKEW" };
  const paths = books.flatMap((a, i) => {
    const b = books[1 - i],
      cost = walk(a.asks, qty),
      proceeds = walk(b.bids, qty);
    if (cost === null || proceeds === null) return [];
    const top = (b.bids[0][0] / a.asks[0][0] - 1) * 10000;
    const gross = (proceeds / cost - 1) * 10000;
    const fees = fee * (1 + proceeds / cost);
    const net = gross - fees - buffer;
    return [
      {
        from: a.venue,
        to: b.venue,
        ask: cost / qty,
        bid: proceeds / qty,
        top,
        gross,
        fees,
        impact: top - gross,
        net,
        pnl: (cost * net) / 10000,
      },
    ];
  });
  const best = paths.sort((a, b) => b.net - a.net)[0];
  return best
    ? { ...best, status: best.net > 0 ? "POSITIVE" : "COST" }
    : { status: "DEPTH" };
}
