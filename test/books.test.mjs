import test from "node:test";
import assert from "node:assert/strict";
import { decode, compare } from "../web/books.mjs";
import { scenario, end } from "../web/fixtures.mjs";
import { collect, coalesce, candles } from "../lib/feed.mjs";

const ok = {
  code: "0",
  data: [{ ts: "100", asks: [["3", "1"]], bids: [["2", "1"]] }],
};
const by = {
  retCode: 0,
  result: { ts: 100, a: [["3", "1"]], b: [["2", "1"]] },
};
const { books } = scenario("wide");

test("both venue formats become the same price and size arrays", () => {
  assert.deepEqual(decode("OKX", ok).asks, decode("Bybit", by).asks);
});
test("crossed books, non-positive prices and misordered levels are refused", () => {
  for (const a of [
    [[1, 1]],
    [[0, 1]],
    [
      [5, 1],
      [4, 1],
    ],
    [[4, 0]],
    [],
  ]) {
    assert.throws(() =>
      decode("Bybit", { ...by, result: { ...by.result, a } }),
    );
  }
});
test("correct directional path and volume-weighted fills across multiple levels", () => {
  const r = compare(books, end, 0.1, 0, 0);
  assert.equal(r.ask, 80003.5);
  assert.equal(r.from, "OKX");
  assert.ok(r.net < r.top);
  assert.equal(r.status, "POSITIVE");
  assert.equal(compare([...books].reverse(), end, 0.1, 0, 0).from, "OKX");
});
test("positive top-of-book spread can be negative after costs", () => {
  const result = compare(scenario("cost").books, end);
  assert.ok(result.top > 0 && result.pnl < 0);
  assert.equal(result.status, "COST");
});
test("missing, stale, future, skewed and insufficient books never produce net P&L", () => {
  for (const [status, r] of [
    ["OFFLINE", compare(books.slice(1), end)],
    ["STALE", compare(books, end + 5000)],
    ["STALE", compare(books, end - 2000)],
    ["SKEW", compare([books[0], { ...books[1], ts: end - 2200 }], end)],
    ["DEPTH", compare(books, end, 5)],
    ["INPUT", compare(books, end, -1)],
  ]) {
    assert.equal(r.status, status);
    assert.equal(r.pnl, undefined);
  }
});
test("upstream errors preserve good data without leaking error bodies", async () => {
  const result = await collect(async (url) => {
    if (url.includes("okx")) return ok;
    throw Error("internal detail");
  });
  assert.deepEqual(result.missing, ["Bybit"]);
  assert.equal(result.books.length, 1);
  assert.ok(!JSON.stringify(result).includes("internal detail"));
});
test("concurrent consumers share a pending read", async () => {
  let count = 0;
  const load = coalesce(async () => ++count, 1000);
  assert.deepEqual(await Promise.all([load(), load(), load()]), [1, 1, 1]);
});
test("unconfirmed candles excluded; a missing UTC day fails the feed", async () => {
  const day = 86400000;
  const data = Array.from({ length: 180 }, (_, i) => [
    (Math.floor(Date.now() / day) - i) * day,
    1,
    1,
    1,
    1,
    0,
    0,
    0,
    i ? "1" : "0",
  ]);
  const load = async () => ({ code: "0", data });
  assert.equal((await candles(load)).length, 179);
  data.splice(80, 1);
  await assert.rejects(candles(load));
});
