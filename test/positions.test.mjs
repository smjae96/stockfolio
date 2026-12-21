import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  positionsOf,
  readPositions,
  plan,
  scenario,
  related,
  concentration,
} from "../web/positions.mjs";
import { marks } from "../web/brands.mjs";
import { names } from "../web/fundamentals.mjs";
import { createStockServer } from "../lib/studio.mjs";
import { brokers } from "../lib/brokers.mjs";

const now = Date.UTC(2026, 3, 24, 10);
const bars = Array.from({ length: 190 }, (_, i) => {
  const close = 90 + i * 0.1 + Math.sin(i * 1.3) * 1.2;
  return {
    time: now - (190 - i) * 86400000,
    open: close,
    high: close + 2,
    low: close - 2,
    close,
    volume: 5000,
  };
});
const q = {
  price: 109,
  time: now - 500,
  source: "Alpaca IEX",
  basis: "trade",
  stream: true,
};
const pos = { id: "AAPL", shares: 4, cost: 100 };

test("Import whitelists fields; duplicate or invalid quantities never replace a valid list", () => {
  assert.deepEqual(
    positionsOf({
      state: {
        quantities: { "005930.KS": 2, AAPL: 0 },
        averageCosts: { "005930.KS": 9 },
        unrelated: "secret",
      },
    }),
    [{ id: "005930", shares: 2, cost: 9 }],
  );
  assert.deepEqual(readPositions("id,shares,cost\naapl,4,100"), [pos]);
  for (const text of [
    "AAPL,1.5,1",
    "MSFT,3,",
    "AAPL,-2,4",
    "aapl,1,2\nAAPL,1,3",
    "../x,2,4",
    "__proto__,1,1",
    "005930,1,1,500",
  ])
    assert.throws(() => readPositions(text));
});
test("Offline or unconfirmed prices cannot initiate transactions or scenario calculation", () => {
  for (const other of [
    { stream: false },
    { delayed: true },
    { time: now - 90000 },
    { time: now + 1 },
    { basis: "midpoint" },
    { basis: "snapshot" },
    { source: "키움 모의 0B" },
    { price: 600 },
  ]) {
    const v = plan(bars, { ...q, ...other }, pos, { now });
    assert.equal(v.kind, "wait");
    assert.equal(scenario(pos, v, 1), null);
  }
  assert.equal(plan(bars.slice(-149), q, pos, { now }).kind, "wait");
  assert.equal(plan(bars, q, pos, { now: now + 6 * 86400000 }).kind, "wait");
  assert.equal(plan(bars, q, pos, { now, virtual: true }).kind, "wait");
});

test("A 55-day breakout needs trend, volume and room below the chase ceiling", () => {
  const tick = { ...q, price: 113 };
  const a = plan(bars, tick, pos, { now });
  assert.equal(a.kind, "buy", a.reason);
  assert.equal(plan(bars, tick, pos, { now, budget: 1 }).capacity, 0);
  assert.equal(plan(bars, { ...q, price: 117 }, pos, { now }).kind, "avoid");
  assert.equal(plan(bars, { ...q, price: 103 }, pos, { now }).kind, "exit");
  assert.equal(plan(bars, { ...q, price: 103 }, null, { now }).kind, "avoid");
});
test("Partial exits realize only sold shares; a round trip leaves no residual cost", () => {
  const a = plan(bars, q, pos, { now });
  assert.equal(scenario(pos, a, -1).realized, 9);
  assert.equal(scenario(pos, a, -4).cost, null);
  assert.equal(scenario(pos, a, -5), null);
  assert.equal(scenario(pos, a, 1).cost, 101.8);
  assert.equal(scenario(pos, a, 0).stress, 32);
  assert.equal(pos.shares, 4);
});
test("Currency mix does not combine USD with KRW. A missing day cannot bridge returns", () => {
  const b = [
    pos,
    { id: "MSFT", shares: 1, cost: 400 },
    { id: "005930", shares: 1, cost: 90000 },
  ];
  assert.equal(concentration(b, "AAPL").effective, 2);
  assert.equal(concentration(b, "005930").weight, 1);
  const pair = related(
    bars,
    bars.filter((_, i) => i !== 175),
  );
  assert.equal(pair.n, 58);
  assert.ok(pair.r > 0.999);
  assert.equal(related(bars, bars.slice(-30)), null);
  assert.equal(
    related(
      bars,
      bars.map((x) => ({ ...x, close: 123 })),
    ),
    null,
  );
});

test("Catalog is local-only and contains no markup embedded in paths or labels", () => {
  assert.ok(Object.keys(marks).length >= 100);
  for (const [hex, path] of Object.values(marks)) {
    assert.match(hex, /^[a-fA-F0-9]{6}$/);
    assert.doesNotMatch(path, /["<>&]/);
  }
  assert.ok(Object.keys(names).length >= 230);
});
test("A private book is opt-in, projected, never cached and never available cross-origin", async (t) => {
  for (const bridge of [
    null,
    async () => ({
      savedAt: 101,
      quantities: { AAPL: 4 },
      averageCosts: { AAPL: 100 },
      names: { AAPL: "Apple", OTHER: "unrelated" },
      extra: "private",
    }),
  ]) {
    const app = createStockServer(brokers(), bridge);
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    t.after(() => app.close());
    const url = "http://127.0.0.1:" + app.address().port + "/market/local-book";
    const headers = { "X-Foliotape": "stocks" };
    assert.equal((await fetch(url)).status, 403);
    assert.equal(
      (
        await fetch(url, {
          headers: { ...headers, origin: "https://example.org" },
        })
      ).status,
      403,
    );
    const response = await fetch(url, { headers });
    assert.equal(response.status, bridge ? 200 : 404);
    if (bridge) {
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), {
        asOf: 101,
        positions: [{ ...pos, label: "Apple" }],
      });
    }
  }
});
