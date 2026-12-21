import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { localLogo } from "../web/emblems.mjs";
import { names } from "../web/fundamentals.mjs";
import { marks } from "../web/brands.mjs";

test("Stock catalog resolves local marks; unknown codes never create URLs", async () => {
  assert.equal(localLogo("000660"), "000660");
  assert.equal(localLogo("../../private"), undefined);
  let count = 0;
  for (const [symbol, [, key]] of Object.entries(names)) {
    const logo = localLogo(symbol);
    if (logo) {
      assert.match(logo, /^[A-Z0-9]{1,6}$/);
      const contents = await readFile(
        new URL("../web/logos/" + logo + ".png", import.meta.url),
      );
      assert.equal(contents.toString("hex", 0, 8), "89504e470d0a1a0a");
    }
    if (logo || marks[key]) count++;
  }
  assert.ok(count >= 280);
});
import { usWindow, mergeQuote, quoteLabel } from "../src/market.ts";

test("Pre-market uses New York wall time at the quote, including daylight saving", () => {
  for (const [utc, session] of [
    ["2026-01-12T08:59:59Z", "야간"],
    ["2026-01-12T09:00:00Z", "프리마켓"],
    ["2026-01-12T14:29:59Z", "프리마켓"],
    ["2026-01-12T14:30:00Z", "정규 시간대"],
    ["2026-07-10T08:00:00Z", "프리마켓"],
    ["2026-07-10T13:30:00Z", "정규 시간대"],
    ["2026-07-10T20:00:00Z", "애프터마켓"],
    ["2026-07-11T00:00:00Z", "야간"],
  ])
    assert.equal(usWindow(Date.parse(utc)), session);
});

test("A slow snapshot must not roll back live prices or lose the prior close", () => {
  const stream = {
    id: "AAPL",
    basis: "trade",
    price: 110,
    time: 50000,
    source: "Alpaca IEX",
    stream: true,
  };
  const snapshot = {
    ...stream,
    time: 48000,
    price: 108,
    previous: 100,
    stream: false,
  };
  const result = mergeQuote(stream, snapshot);
  assert.equal(result.price, 110);
  assert.equal(result.previous, 100);
  assert.equal(result.stream, true);
  assert.ok(Math.abs(result.change - 10) < 1e-8);
  assert.equal(
    mergeQuote(result, { id: "AAPL", price: null, issue: "LIMIT" }),
    result,
  );
  assert.equal(quoteLabel(result, 140000), "이전 체결");
  assert.equal(
    quoteLabel({ ...result, basis: "midpoint" }, 50500),
    "호가 중간값",
  );
  assert.equal(quoteLabel({ ...result, delayed: true }, 50500), "지연 체결");
});
