const TRADING_DAYS_PER_YEAR = 252;

export const QUANT_ENGINE_VERSION = "1.0.0";

export const STRATEGY_DEFINITIONS = Object.freeze({
  trendSma: {
    key: "trendSma",
    name: "20/150 추세 필터",
    family: "trend",
    warmupDays: 150,
    description:
      "종가와 20일선이 모두 150일선 위에 있을 때만 보유하고, 둘 중 하나가 무너지면 현금으로 전환합니다.",
  },
  rsiRebound: {
    key: "rsiRebound",
    name: "RSI 확인 반등",
    family: "mean-reversion",
    warmupDays: 20,
    description:
      "RSI가 30 아래에서 다시 30을 상향 돌파할 때 진입하고, RSI 65 이상에서 청산합니다.",
  },
  breakout55: {
    key: "breakout55",
    name: "55일 고가 돌파",
    family: "breakout",
    warmupDays: 56,
    description:
      "종가가 직전 55거래일의 고가를 돌파하면 진입하고, 종가가 50일선 아래로 내려가면 청산합니다.",
  },
  buyHold: {
    key: "buyHold",
    name: "단순 보유",
    family: "benchmark",
    warmupDays: 1,
    description: "분석 시작일에 매수해 종료일까지 보유하는 비교 기준입니다.",
  },
});

function finite(value) {
  return Number.isFinite(value) ? Number(value) : null;
}

function average(values) {
  const items = values.filter(Number.isFinite);
  return items.length
    ? items.reduce((sum, value) => sum + value, 0) / items.length
    : null;
}

function standardDeviation(values, sample = true) {
  const items = values.filter(Number.isFinite);
  const divisor = items.length - (sample ? 1 : 0);
  if (divisor <= 0) return null;
  const mean = average(items);
  return Math.sqrt(
    items.reduce((sum, value) => sum + (value - mean) ** 2, 0) / divisor,
  );
}

export function sanitizeHistoryPoints(inputPoints) {
  return (Array.isArray(inputPoints) ? inputPoints : [])
    .flatMap((point) => {
      const time = finite(point?.time);
      const close = finite(point?.close);
      if (!Number.isFinite(time) || !Number.isFinite(close) || close <= 0)
        return [];
      return [
        {
          time,
          open: finite(point.open) ?? close,
          high: finite(point.high) ?? close,
          low: finite(point.low) ?? close,
          close,
          volume: finite(point.volume),
          adjusted: point.adjusted !== false,
        },
      ];
    })
    .sort((left, right) => left.time - right.time)
    .filter(
      (point, index, points) =>
        index === 0 || point.time > points[index - 1].time,
    );
}

export function smaSeries(values, period) {
  const output = Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return output;
  let sum = 0;
  let finiteCount = 0;

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (Number.isFinite(value)) {
      sum += value;
      finiteCount += 1;
    }
    if (index >= period) {
      const outgoing = values[index - period];
      if (Number.isFinite(outgoing)) {
        sum -= outgoing;
        finiteCount -= 1;
      }
    }
    if (index + 1 >= period && finiteCount === period)
      output[index] = sum / period;
  }
  return output;
}

export function wilderRsiSeries(values, period = 14) {
  const output = Array(values.length).fill(null);
  if (values.length <= period || period <= 0) return output;

  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) return output;
    if (change > 0) gains += change;
    else losses -= change;
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;
  output[period] =
    averageLoss === 0
      ? averageGain === 0
        ? 50
        : 100
      : 100 - 100 / (1 + averageGain / averageLoss);

  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) continue;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    averageGain = (averageGain * (period - 1) + gain) / period;
    averageLoss = (averageLoss * (period - 1) + loss) / period;
    output[index] =
      averageLoss === 0
        ? averageGain === 0
          ? 50
          : 100
        : 100 - 100 / (1 + averageGain / averageLoss);
  }
  return output;
}

export function atrSeries(points, period = 14) {
  const output = Array(points.length).fill(null);
  if (points.length <= period || period <= 0) return output;
  const trueRanges = points.map((point, index) => {
    if (!Number.isFinite(point.high) || !Number.isFinite(point.low))
      return null;
    if (index === 0 || !Number.isFinite(points[index - 1]?.close))
      return point.high - point.low;
    const previousClose = points[index - 1].close;
    return Math.max(
      point.high - point.low,
      Math.abs(point.high - previousClose),
      Math.abs(point.low - previousClose),
    );
  });

  const seed = average(trueRanges.slice(1, period + 1));
  if (!Number.isFinite(seed)) return output;
  output[period] = seed;
  for (let index = period + 1; index < points.length; index += 1) {
    if (!Number.isFinite(trueRanges[index])) continue;
    output[index] =
      (output[index - 1] * (period - 1) + trueRanges[index]) / period;
  }
  return output;
}

function rollingExtremeSeries(
  values,
  period,
  direction,
  excludeCurrent = false,
) {
  const output = Array(values.length).fill(null);
  for (let index = 0; index < values.length; index += 1) {
    const end = excludeCurrent ? index : index + 1;
    const start = end - period;
    if (start < 0) continue;
    const window = values.slice(start, end);
    if (window.length !== period || !window.every(Number.isFinite)) continue;
    output[index] =
      direction === "high" ? Math.max(...window) : Math.min(...window);
  }
  return output;
}

function annualizedVolatilitySeries(closes, period = 20) {
  const logReturns = closes.map((close, index) =>
    index > 0 && close > 0 && closes[index - 1] > 0
      ? Math.log(close / closes[index - 1])
      : null,
  );
  return closes.map((_, index) => {
    if (index < period) return null;
    const deviation = standardDeviation(
      logReturns.slice(index + 1 - period, index + 1),
    );
    return Number.isFinite(deviation)
      ? deviation * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100
      : null;
  });
}

function percentileRank(values, current) {
  const items = values.filter(Number.isFinite);
  if (!items.length || !Number.isFinite(current)) return null;
  const below = items.filter((value) => value < current).length;
  const equal = items.filter((value) => value === current).length;
  return ((below + equal * 0.5) / items.length) * 100;
}

export function buildIndicatorSeries(inputPoints) {
  const points = sanitizeHistoryPoints(inputPoints);
  const closes = points.map((point) => point.close);
  const highs = points.map((point) => point.high);
  const lows = points.map((point) => point.low);
  const volumes = points.map((point) => point.volume);
  const sma20 = smaSeries(closes, 20);
  const sma50 = smaSeries(closes, 50);
  const sma150 = smaSeries(closes, 150);
  const rsi14 = wilderRsiSeries(closes, 14);
  const atr14 = atrSeries(points, 14);
  const high55Previous = rollingExtremeSeries(highs, 55, "high", true);
  const low20Previous = rollingExtremeSeries(lows, 20, "low", true);
  const volatility20 = annualizedVolatilitySeries(closes, 20);

  return {
    points,
    closes,
    highs,
    lows,
    volumes,
    sma20,
    sma50,
    sma150,
    rsi14,
    atr14,
    high55Previous,
    low20Previous,
    volatility20,
  };
}

export function buildIndicatorSnapshot(inputPoints) {
  const series = buildIndicatorSeries(inputPoints);
  const index = series.points.length - 1;
  if (index < 0) return null;
  const close = series.closes[index];
  const atr14 = series.atr14[index];
  const currentVolume = series.volumes[index];
  const previousVolumes = series.volumes.slice(Math.max(0, index - 20), index);
  const averageVolume20 = average(previousVolumes);
  const volatility20 = series.volatility20[index];
  const volatilityHistory = series.volatility20.slice(
    Math.max(0, index - 252),
    index + 1,
  );

  return {
    lastClose: close,
    sma20: series.sma20[index],
    sma50: series.sma50[index],
    sma150: series.sma150[index],
    rsi14: series.rsi14[index],
    atr14,
    atrPercent: Number.isFinite(atr14) && close ? (atr14 / close) * 100 : null,
    realizedVolatility20: volatility20,
    volatilityPercentile252: percentileRank(volatilityHistory, volatility20),
    high55: series.high55Previous[index],
    low20: series.low20Previous[index],
    lastVolume: currentVolume,
    avgVolume20: averageVolume20,
    volumeRatio:
      Number.isFinite(currentVolume) &&
      Number.isFinite(averageVolume20) &&
      averageVolume20 > 0
        ? currentVolume / averageVolume20
        : null,
    distanceToSma20:
      Number.isFinite(series.sma20[index]) && series.sma20[index]
        ? (close / series.sma20[index] - 1) * 100
        : null,
    distanceToSma150:
      Number.isFinite(series.sma150[index]) && series.sma150[index]
        ? (close / series.sma150[index] - 1) * 100
        : null,
    observationCount: series.points.length,
    latestTime: series.points[index].time,
    series,
  };
}

function getDesiredPosition(strategy, index, series, previousPosition) {
  if (strategy === "buyHold") return 1;
  if (index < 0) return 0;

  if (strategy === "trendSma") {
    const close = series.closes[index];
    const sma20 = series.sma20[index];
    const sma150 = series.sma150[index];
    return Number.isFinite(close) &&
      Number.isFinite(sma20) &&
      Number.isFinite(sma150) &&
      close > sma150 &&
      sma20 > sma150
      ? 1
      : 0;
  }

  if (strategy === "rsiRebound") {
    const rsi = series.rsi14[index];
    const previousRsi = series.rsi14[index - 1];
    if (
      previousPosition === 0 &&
      Number.isFinite(previousRsi) &&
      Number.isFinite(rsi) &&
      previousRsi <= 30 &&
      rsi > 30
    ) {
      return 1;
    }
    if (previousPosition === 1 && Number.isFinite(rsi) && rsi >= 65) return 0;
    return previousPosition;
  }

  if (strategy === "breakout55") {
    const close = series.closes[index];
    const priorHigh = series.high55Previous[index];
    const sma50 = series.sma50[index];
    if (
      previousPosition === 0 &&
      Number.isFinite(close) &&
      Number.isFinite(priorHigh) &&
      close > priorHigh
    )
      return 1;
    if (
      previousPosition === 1 &&
      Number.isFinite(close) &&
      Number.isFinite(sma50) &&
      close < sma50
    )
      return 0;
    return previousPosition;
  }

  return 0;
}

export function deriveStrategyPositions(strategy, series) {
  const positions = Array(series.points.length).fill(0);
  let previousPosition = 0;
  for (let index = 0; index < series.points.length; index += 1) {
    previousPosition = getDesiredPosition(
      strategy,
      index,
      series,
      previousPosition,
    );
    positions[index] = previousPosition;
  }
  return positions;
}
