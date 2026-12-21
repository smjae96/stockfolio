import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  alpacaQuote,
  brokers,
  qualityBars,
  readTick,
  valid,
} from "../lib/brokers.mjs";
import { createStockServer } from "../lib/studio.mjs";
import { hub } from "../lib/live.mjs";
import { screen, isFreshTrade } from "../web/signals.mjs";

const now = Date.parse("2026-04-21T04:00:00Z");
const kBar = {
  dt: "20260420",
  open_pric: "-105",
  high_pric: "+110",
  low_pric: "90",
  cur_prc: "100",
  trde_qty: "350",
};
const trade = { S: "AAPL", T: "t", p: 123, t: new Date(now).toISOString() };
const tick = readTick(trade, { feed: "iex" }, now);

test("Stock symbols cannot select hosts, paths, crypto or credentials", () => {
  for (const id of ["AAPL", "BRK.B", "005930", "0048J0"]) assert.ok(valid(id));
  for (const id of [
    "AAPL?foo",
    "../../",
    "BTC/USD",
    "*",
    "005930.KS",
    "AAPL,SPY",
    "",
  ])
    assert.ok(!valid(id));
});
test("KRX trade time uses KST, rejects orders and unknown or missing prices", () => {
  const item = {
    item: "005930",
    type: "0B",
    values: { 20: "130000", 10: "-60000", 12: "+1.10" },
  };
  assert.equal(readTick(item, {}, now).time, now);
  assert.equal(readTick(item, {}, now).price, 60000);
  assert.equal(readTick({ ...item, type: "00" }, {}, now), null);
  assert.equal(readTick({ ...item, values: {} }, {}, now), null);
});
test("Only fresh, non-delayed, non-mock streamed trades count", () => {
  assert.equal(isFreshTrade(tick, now), true);
  for (const item of [
    { time: now - 90000 },
    { time: now + 1 },
    { delayed: true },
    { stream: false },
    { basis: "midpoint" },
    { source: "키움 모의 0B" },
  ])
    assert.equal(isFreshTrade({ ...tick, ...item }, now), false);
  assert.equal(
    isFreshTrade(readTick(trade, { feed: "delayed_sip" }, now), now),
    false,
  );
});
test("Overnight is explicitly a derived midpoint, never a trade", () => {
  const q = readTick(
    { ...trade, T: "q", bp: 101, ap: 102 },
    { feed: "overnight" },
    now,
  );
  assert.equal(q.price, 101.5);
  assert.equal(q.basis, "midpoint");
  assert.equal(isFreshTrade(q, now), false);
  assert.throws(
    () =>
      alpacaQuote(
        "AAPL",
        { latestQuote: { bp: 2, ap: 1, t: trade.t } },
        "overnight",
      ),
    /NO_DATA/,
  );
  assert.throws(
    () => alpacaQuote("AAPL", { dailyBar: { c: 123 } }, "iex"),
    /NO_DATA/,
  );
});
test("Daily inputs are chronological and exclude the current exchange day", () => {
  const data = qualityBars(
    "005930",
    [{ ...kBar, dt: "20260421" }, kBar, { ...kBar, dt: "20260417" }],
    now,
  );
  assert.equal(data.length, 2);
  assert.ok(data[0].time < data[1].time);
  assert.equal(data[0].open, 105);
  for (const bad of [
    { dt: "20260230" },
    { low_pric: "109" },
    { trde_qty: null },
    { open_pric: "" },
  ])
    assert.throws(
      () => qualityBars("005930", [{ ...kBar, ...bad }], now),
      /BAD_BAR/,
    );
  assert.throws(() => qualityBars("005930", [kBar, kBar], now), /BAD_BAR/);
  assert.throws(
    () => qualityBars("AAPL", [{ t: "2026-04-21T04:00:00Z" }], now),
    /NO_DATA/,
  );
});
test("Watchlist screen separates completed days, live breakout and gaps", () => {
  const bars = Array.from({ length: 160 }, (_, i) => ({
    time: now - (160 - i) * 86400000,
    open: 100,
    close: 99 + i / 100,
    high: 105,
    low: 98,
    volume: 400,
  }));
  assert.ok(screen(bars, tick, now).breakout);
  assert.ok(!screen(bars, { ...tick, price: 105 }, now).breakout);
  assert.ok(!screen(bars, tick, now + 90000).breakout);
  assert.ok(screen(bars.slice(100), tick, now).reason);
  assert.ok(screen(bars, tick, now + 86400000 * 8).reason);
});
test("One failed provider does not invent or suppress another quote", async () => {
  let attempts = 0;
  const api = brokers(
    { appKey: "test-only", appSecret: "test-only" },
    { keyId: "test-only", secretKey: "test-only" },
    async (url) => {
      if (url.includes("kiwoom")) {
        attempts++;
        throw Error("IP");
      }
      return { AAPL: { latestTrade: trade, other: "private-fixture" } };
    },
  );
  const out = await api.quotes(["005930", "000660", "AAPL", "MSFT"]);
  assert.equal(attempts, 1);
  assert.equal(out[0].issue, "IP");
  assert.equal(out[1].price, null);
  assert.equal(out[2].price, 123);
  assert.equal(out[3].price, null);
  assert.doesNotMatch(
    JSON.stringify([api.status(), out]),
    /test-only|private-fixture/,
  );
});
test("Kiwoom only requests the market quote and daily chart TRs", async () => {
  const tr = [];
  const api = brokers(
    { accessToken: "test-only" },
    {},
    async (url, options) => {
      tr.push(options.headers["api-id"]);
      assert.equal(JSON.parse(options.body).stk_cd, "005930");
      return {
        stk_cd: "005930",
        cur_prc: "+120",
        stk_dt_pole_chart_qry: [{ ...kBar, dt: "20210104" }],
      };
    },
  );
  const [quote] = await api.quotes(["005930"]);
  assert.equal(quote.basis, "snapshot");
  assert.equal(quote.price, 120);
  assert.equal((await api.history("005930")).bars.length, 1);
  assert.deepEqual(tr, ["ka10001", "ka10081"]);
});
test("Local HTTP allows only approved same-origin, read-only routes", async (t) => {
  const app = createStockServer(brokers());
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const url = "http://127.0.0.1:" + app.address().port;
  const headers = { "X-Foliotape": "stocks" };
  const run = (path, options = {}) =>
    fetch(url + path, { headers, ...options });
  for (const path of ["/stocks.mjs", "/signals.mjs", "/", "/market/status"])
    assert.equal((await run(path)).status, 200);
  for (const path of [
    "/server.mjs",
    "/lib/brokers.mjs",
    "/fixtures.mjs",
    "/market/order",
    "/api/holdings",
    "/.env",
  ])
    assert.equal((await run(path)).status, 404);
  assert.equal((await run("/market/status", { method: "POST" })).status, 405);
  assert.equal(
    (
      await run("/market/status", {
        headers: { ...headers, origin: "https://example.org" },
      })
    ).status,
    403,
  );
  assert.equal((await run("/market/status", { headers: {} })).status, 403);
  assert.equal((await run("/market/quotes?ids=*")).status, 400);
  assert.equal(
    (await (await run("/market/quotes?ids=AAPL")).json()).quotes[0].issue,
    "CONFIG",
  );
});
test("Two tabs share one socket; credentials and unrelated updates stay on the server", async () => {
  let socket,
    count = 0;
  class MockSocket {
    constructor() {
      socket = this;
      count++;
      this.readyState = 1;
    }
    send() {}
    close() {
      this.readyState = 3;
    }
    receive(msg) {
      this.onmessage({ data: JSON.stringify([msg]) });
    }
  }
  const connect = hub(
    brokers({}, { keyId: "test-only", secretKey: "test-only" }),
    MockSocket,
  );
  const seen = [];
  const a = connect(["AAPL"], (x) => seen.push(x));
  const b = connect(["AAPL"], (x) => seen.push(x));
  try {
    await new Promise((done) => setTimeout(done, 450));
    assert.equal(count, 1);
    socket.onopen();
    socket.receive({ T: "success", msg: "authenticated" });
    socket.receive({ T: "subscription", trades: ["AAPL"] });
    socket.receive({ ...trade, S: "MSFT" });
    socket.receive(trade);
    assert.equal(seen.filter((x) => x.quote).length, 2);
    assert.doesNotMatch(JSON.stringify(seen), /test-only|MSFT/);
  } finally {
    a();
    b();
  }
  assert.equal(socket.readyState, 3);
});
