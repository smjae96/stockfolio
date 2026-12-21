import {
  buildIndicatorSeries,
  deriveStrategyPositions,
  STRATEGY_DEFINITIONS,
} from "./indicators.mjs";

export function validateBars(rows) {
  if (rows.length < 152 || rows.length > 5000)
    throw Error("일봉 152~5,000개가 필요합니다.");
  let last = 0;
  for (const { time, open, high, low, close, volume } of rows) {
    if (
      ![time, open, high, low, close, volume].every(Number.isFinite) ||
      time <= last ||
      time > Date.now() ||
      low <= 0 ||
      low > Math.min(open, close) ||
      high < Math.max(open, close) ||
      volume < 0 ||
      high > 1e12
    )
      throw Error("날짜 순서·중복·미래 날짜 또는 OHLCV 범위를 확인하세요.");
    last = time;
  }
  return rows;
}

export function parseCsv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (header.trim().toLowerCase() !== "date,open,high,low,close,volume")
    throw Error("첫 행: date,open,high,low,close,volume");
  return validateBars(
    lines.map((line, i) => {
      const [date, ...cells] = line.trim().split(",");
      const time = Date.parse(date + "T00:00:00Z");
      if (
        !Number.isFinite(time) ||
        new Date(time).toISOString().slice(0, 10) !== date ||
        cells.length !== 5 ||
        cells.some((x) => !/^\d+(\.\d+)?$/.test(x))
      )
        throw Error(
          i + 2 + "행: 날짜(YYYY-MM-DD)와 양수 형식 숫자를 확인하세요.",
        );
      const [open, high, low, close, volume] = cells.map(Number);
      return { time, open, high, low, close, volume, adjusted: false };
    }),
  );
}

export function drawdown(values) {
  let peak = 0,
    mdd = 0;
  return values.map((value) => {
    peak = Math.max(peak, value);
    const dd = 100 * (value / peak - 1);
    mdd = Math.min(mdd, dd);
    return { dd, mdd };
  });
}

// The signal at close[t-1] cannot earn the gap to open[t] on a new entry.
// Fixed warmup for all strategies. No fractional lending or shorting.
export function simulate(bars, key, bps = 10, window = 252) {
  validateBars(bars);
  if (
    !Object.hasOwn(STRATEGY_DEFINITIONS, key) ||
    !Number.isFinite(bps) ||
    bps < 0 ||
    bps > 500 ||
    !Number.isInteger(window) ||
    window < 1
  )
    throw Error("전략 또는 비용 범위 오류");
  const signals = deriveStrategyPositions(key, buildIndicatorSeries(bars));
  const start = Math.max(150, bars.length - window),
    fee = bps / 10000;
  const curve = [100],
    fills = [];
  let value = 100,
    held = false,
    invested = 0;
  function fill(bar, buy, price) {
    const cost = value * fee;
    value -= cost;
    held = buy;
    fills.push({ time: bar.time, buy, price, cost, value });
  }
  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    if (held) value *= b.open / bars[i - 1].close;
    if (held !== Boolean(signals[i - 1])) fill(b, !held, b.open);
    if (held) {
      invested++;
      value *= b.close / b.open;
      if (i === bars.length - 1) fill(b, false, b.close);
    }
    curve.push(value);
  }
  const downside = drawdown(curve);
  return {
    curve,
    fills,
    downside,
    returnPct: value - 100,
    mdd: downside.at(-1).mdd,
    exposure: (invested * 100) / (curve.length - 1),
    dates: bars.slice(start - 1).map((x) => x.time),
  };
}

export function sizeByLoss(price, atr, multiple, limit) {
  const gap = atr * multiple;
  if (
    ![price, atr, multiple, limit].every((n) => Number.isFinite(n) && n > 0) ||
    gap >= price
  )
    throw Error("변동폭과 허용 손실을 확인하세요.");
  const units = Math.floor(limit / gap);
  return { units, invalid: price - gap, risk: units * gap };
}
