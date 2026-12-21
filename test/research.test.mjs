import test from "node:test";
import assert from "node:assert/strict";
import { simulate, drawdown, parseCsv, sizeByLoss } from "../web/research.mjs";
import { assets } from "../web/fixtures.mjs";
import { wilderRsiSeries } from "../web/indicators.mjs";

const flat = () =>
  assets[0].bars
    .slice(0, 153)
    .map(({ time }) => ({
      time,
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 1,
    }));
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " vs " + y);

test("a breakout cannot capture its own bar or the following opening gap", () => {
  const bars = flat();
  bars[150].high = bars[150].close = 120;
  Object.assign(bars[151], { open: 150, low: 150, high: 165, close: 165 });
  Object.assign(bars[152], { open: 165, low: 165, high: 165, close: 165 });
  const result = simulate(bars, "breakout55", 0);
  assert.equal(result.fills[0].time, bars[151].time);
  assert.equal(result.fills[0].price, 150);
  near(result.returnPct, 10);
  assert.equal(result.curve.length, result.dates.length);
});
test("sale receives the overnight move, not a recovery after the exit", () => {
  const bars = flat();
  bars[149].high = bars[149].close = 110;
  Object.assign(bars[150], { open: 110, high: 110, low: 90, close: 90 });
  Object.assign(bars[151], { open: 80, high: 100, low: 80, close: 100 });
  const r = simulate(bars, "breakout55", 0);
  near(r.returnPct, (80 / 110 - 1) * 100);
  assert.equal(r.fills.at(-1).price, 80);
});
test("terminal liquidation charges both sides without an extra time step", () => {
  const result = simulate(flat(), "buyHold", 10);
  near(result.returnPct, (0.999 ** 2 - 1) * 100);
  assert.equal(result.fills.length, 2);
  assert.equal(result.curve.length, 4);
});
test("flat input has neutral RSI and no breakout", () => {
  assert.equal(wilderRsiSeries(flat().map((b) => b.close)).at(-1), 50);
  assert.equal(simulate(flat(), "breakout55").fills.length, 0);
});
test("drawdown keeps the largest peak-to-trough loss after recovery", () => {
  near(drawdown([100, 120, 90, 130]).at(-1).mdd, -25);
});
test("risk is rounded down to whole units", () => {
  assert.deepEqual(sizeByLoss(100, 3, 2, 20), {
    units: 3,
    invalid: 94,
    risk: 18,
  });
  assert.throws(() => sizeByLoss(5, 5, 2, 20));
});
test("CSV rejects duplicate dates, missing prices and inverted OHLC", () => {
  const rows = flat().map(
    (b) => new Date(b.time).toISOString().slice(0, 10) + ",100,101,99,100,10",
  );
  const csv = "date,open,high,low,close,volume\n" + rows.join("\n");
  assert.equal(parseCsv(csv).length, 153);
  assert.throws(() => parseCsv(csv + "\n" + rows.at(-1)));
  assert.throws(() => parseCsv(csv.replace(",101,", ",,")));
  assert.throws(() => parseCsv(csv.replace(",101,", ",88,")));
  assert.throws(() => parseCsv(csv.replace(",101,", ",=1+1,")));
});
test("fixed comparison window across all rules", () => {
  for (const key of ["trendSma", "rsiRebound", "buyHold", "breakout55"]) {
    const r = simulate(assets[0].bars, key, 10, 126);
    assert.equal(r.dates.length, 127);
    assert.ok(r.fills.length % 2 === 0);
    assert.ok(r.curve.every(Number.isFinite));
  }
});
