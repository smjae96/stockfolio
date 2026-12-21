// Deterministic, fictional KRW instruments. Never inferred from a user account.
const day = 86400000;
export const end = Date.UTC(2025, 11, 30);
function random(seed) {
  return () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
const dates = [];
for (let time = end; dates.length < 540; time -= day) {
  if (![0, 6].includes(new Date(time).getUTCDay())) dates.unshift(time);
}
function series(price, seed, vol) {
  const r = random(seed),
    common = random(802);
  let prev = 100;
  const bars = dates.map((time, i) => {
    const open = prev * (1 + (r() - 0.5) * vol * 0.3);
    const factor =
      (common() - 0.485) * 0.021 +
      Math.sin(i / 11) * 0.0013 +
      (seed === 129 ? -0.00045 : i > 470 ? 0.0016 : 0);
    const close = prev * (1 + factor + (r() - 0.47) * vol);
    prev = close;
    return {
      time,
      open,
      close,
      high: Math.max(close, open) * (1 + r() * 0.008),
      low: Math.min(close, open) * (1 - r() * 0.008),
      volume: Math.floor(5e5 + r() * 2e6),
    };
  });
  for (const b of bars)
    for (const k of ["open", "high", "low", "close"])
      b[k] = Math.round((b[k] * price) / prev);
  return bars;
}
export const assets = [
  ["CORE", "코어 미국 500", "미국 주식", "#175fdb", 24680, 382, 21880, 0.024],
  [
    "K200",
    "인덱스 코리아 200",
    "국내 주식",
    "#0c9c85",
    43850,
    124,
    41920,
    0.029,
  ],
  ["BOND", "단기 국채 플러스", "채권", "#7861cc", 102480, 43, 100080, 0.005],
  ["GOLD", "금 현물", "원자재", "#e6a02b", 21380, 140, 18810, 0.018],
  ["CHIP", "글로벌 반도체", "미국 주식", "#ed6542", 32150, 76, 33840, 0.043],
  ["TECH", "테크 100", "미국 주식", "#243354", 18490, 0, 0, 0.031],
  ["ECO", "그린 에너지", "국내 주식", "#699f33", 12930, 0, 0, 0.039],
  ["REIT", "리츠 인컴", "부동산", "#bd5280", 8320, 0, 0, 0.019],
].map(([id, name, group, color, price, qty, cost, vol], i) => ({
  id,
  name,
  group,
  color,
  price,
  qty,
  cost,
  bars: series(price, 17 + i * 13, vol),
}));
export const benchmark = series(3025, 129, 0.013);

export function scenario(mode) {
  function make(venue, mid, ts) {
    const side = (sign) =>
      Array.from({ length: 12 }, (_, i) => [
        mid + sign * (2 + 3 * i),
        0.05 + i * 0.01,
      ]);
    return { venue, ts, bids: side(-1), asks: side(1) };
  }
  return {
    at: end,
    ms: 83,
    missing: [],
    books: [
      make("OKX", 80000, end - 117),
      make(
        "Bybit",
        mode === "cost" ? 80030 : 80186,
        end - (mode === "stale" ? 8500 : 48),
      ),
    ],
  };
}
