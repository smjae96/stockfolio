import { buildIndicatorSnapshot } from "./indicators.mjs";

// Price ticks reuse the indicator snapshot for each immutable daily series.
const daily = new WeakMap();

export function isFreshTrade(q, now = Date.now()) {
  return !!(
    q?.stream &&
    q.basis === "trade" &&
    !q.delayed &&
    q.price > 0 &&
    now >= q.time &&
    now - q.time < 90000 &&
    !q.source.includes("모의")
  );
}

// Screen complete exchange-local days, never mix an intraday price into the close.
export function screen(bars, q, now = Date.now()) {
  if (!bars?.length) return { reason: "일봉 없음" };
  if (!daily.has(bars)) daily.set(bars, buildIndicatorSnapshot(bars));
  const x = daily.get(bars);
  if (x.observationCount < 150) return { reason: "150거래일 미만" };
  if (now - x.latestTime > 5 * 86400000 || x.latestTime > now)
    return { reason: "최종 일봉 날짜 확인 필요" };
  if (
    !(x.lastVolume > 0) ||
    ![x.sma20, x.sma150, x.high55, x.rsi14, x.atrPercent].every(Number.isFinite)
  )
    return { reason: "거래량 또는 지표 부족" };
  const rules = [
    [x.lastClose > x.sma150 && x.sma20 > x.sma150, "장기 상승 추세"],
    [x.lastClose > x.high55, "55일 고가 돌파"],
    [x.series.rsi14.at(-2) < 30 && x.rsi14 >= 30, "RSI 30 회복"],
  ];
  const matches = rules.filter(([yes]) => yes).map(([, name]) => name);
  const confirmed = isFreshTrade(q, now) && q.price >= x.lastClose;
  const liveHigh = Math.max(...bars.slice(-55).map((b) => b.high));
  const breakout = isFreshTrade(q, now) && q.price > liveHigh;
  return { x, matches, confirmed, breakout, liveHigh };
}
