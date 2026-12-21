import { screen, isFreshTrade } from "./signals.mjs";

export function normalize(raw) {
  const id = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^(\d[A-Z0-9]{5})\.K[SQ]$/, "$1");
  if (!/^(?:\d[A-Z0-9]{5}|[A-Z]{1,5}(?:\.[A-Z])?)$/.test(id))
    throw Error("종목 코드를 확인하세요.");
  return id;
}

// Only these fields may leave the local import boundary. No account balance.
export function positionsOf(input) {
  const state = input?.persisted?.state ?? input?.state ?? input;
  let rows;
  if (Array.isArray(state)) rows = state;
  else if (state?.quantities && typeof state.quantities === "object") {
    rows = Object.entries(state.quantities)
      .filter(([, q]) => Number(q) !== 0)
      .map(([id, shares]) => ({ id, shares, cost: state.averageCosts?.[id] }));
  } else throw Error("보유 파일 형식이 올바르지 않습니다.");
  const seen = new Set();
  return rows.map((v) => {
    const id = normalize(v.id);
    const shares = Number(v.shares),
      cost = Number(v.cost);
    if (seen.has(id)) throw Error("중복 종목: " + id);
    if (
      !Number.isInteger(shares) ||
      shares < 1 ||
      shares > 1e9 ||
      !(cost > 0 && cost <= 1e12) ||
      !Number.isSafeInteger(Math.ceil(cost * shares)) ||
      ![v.cost, v.shares].every(
        (k) =>
          typeof k === "number" ||
          (typeof k === "string" && /^\d+(\.\d+)?$/.test(k.trim())),
      )
    )
      throw Error(id + " 수량은 양의 정수, 평단은 양수로 입력하세요.");
    seen.add(id);
    return { id, shares, cost };
  });
}

export function readPositions(text) {
  const s = text.trim();
  if (/^[\[{]/.test(s)) return positionsOf(JSON.parse(s));
  const lines = s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (/^(id|symbol|종목코드)[,\t]/i.test(lines[0])) lines.shift();
  return positionsOf(
    lines.map((line) => {
      const fields = line.split(/[,\t]/).map((f) => f.trim());
      if (fields.length !== 3)
        throw Error(
          "코드,수량,평단 순서로 입력하세요. 숫자에 쉼표를 넣지 마세요.",
        );
      const [id, shares, cost] = fields;
      return { id, shares, cost };
    }),
  );
}

/** @param {{now?:number, virtual?:boolean, issue?:string|null, budget?:number|null}} [options] */
export function plan(bars, quote, holding, options = {}) {
  const {
    now = Date.now(),
    virtual = false,
    issue = null,
    budget = null,
  } = options;
  const scan = screen(bars, quote, now);
  const live =
    !virtual && isFreshTrade(quote, now) && Number.isFinite(quote.price);
  const blocked = virtual ? "모의 시세" : issue || scan.reason;
  const paused = (reason) => ({
    kind: "wait",
    label: "판단 보류",
    reason,
    live: false,
    levels: null,
  });
  if (blocked) return paused(blocked);
  const { x, liveHigh } = scan;
  if (!x || liveHigh == null) return paused("일봉 확인 필요");
  const { lastClose, sma20, sma50, sma150, atr14: atr, rsi14, volumeRatio } = x;
  if (
    !Number.isFinite(atr) ||
    atr <= 0 ||
    ![sma20, sma50, sma150, liveHigh].every(Number.isFinite)
  )
    return paused("변동폭·이동평균 확인 필요");
  const recent = bars.slice(-20);
  const floor = Math.min(...recent.map((b) => b.low));
  const peak = Math.max(...recent.map((b) => b.high));
  const trailing = peak - 3 * atr;
  const defend = Math.max(floor, Math.min(sma20, trailing));
  const entry = Math.max(sma20, sma150);
  const chase = entry + 1.5 * atr;
  const slope = sma20 - x.series.sma20.at(-6);
  const trend =
    sma20 > sma50 && sma50 > sma150 && slope > 0 && lastClose > sma150;
  const weakening = lastClose < sma50 && slope < 0;
  const price = live ? quote.price : lastClose;
  const gap = Math.abs(price - lastClose);
  const levels = { floor, peak, defend, entry, chase, liveHigh, atr };
  const why = [
    trend
      ? "20 > 50 > 150일선 · 20일선 상승"
      : weakening
        ? "50일선 하회 · 20일선 하락"
        : "이동평균 추세 혼재",
    "RSI " + rsi14.toFixed(1),
    volumeRatio == null
      ? "직전 거래량 비교 불가"
      : "직전 거래량 " + volumeRatio.toFixed(2) + "배",
  ];

  const result = (kind, label, reason) => ({
    kind,
    label,
    reason,
    levels,
    live,
    why,
    price,
    trend,
    costReturn: holding ? (price / holding.cost - 1) * 100 : null,
    pnl: holding ? (price - holding.cost) * holding.shares : null,
    risk: holding ? Math.max(0, price - defend) * holding.shares : null,
    gapATR: gap / atr,
  });
  if (!live)
    return result(
      "wait",
      "체결 대기",
      "완료 일봉 기준입니다. 90초 이내 비지연 실시간 체결이 필요합니다.",
    );
  if (gap > 4 * atr)
    return {
      ...result(
        "wait",
        "급변 확인",
        "직전 종가와 4 ATR 초과 차이입니다. 권리 변동·가격 기준과 체결을 확인하세요.",
      ),
      live: false,
    };
  if (price <= floor || (price <= defend && weakening)) {
    if (!holding)
      return result(
        "avoid",
        "진입 보류",
        "지지선 이탈 · 가격 안정 전까지 신규 진입을 보류합니다.",
      );
    return result(
      "exit",
      "매도 검토",
      price <= floor
        ? "최근 20일 최저가 이탈 · 보유 근거와 손실 허용 범위를 다시 확인하세요."
        : "중기 약세와 방어선 이탈이 겹쳤습니다.",
    );
  }
  if (price <= defend || (weakening && price < sma50)) {
    return result(
      holding ? "trim" : "avoid",
      holding ? "축소 검토" : "진입 보류",
      "방어선 또는 중기 추세가 약합니다. 50일선 회복 여부를 봅니다.",
    );
  }

  if (price > chase || rsi14 >= 75) {
    if (holding && price > holding.cost && rsi14 >= 75 && price > chase)
      return result(
        "trim",
        "차익 실현 검토",
        "평단 위에서 과열과 이격 확대가 겹칩니다. 추세를 유지할지 일부 실현할지 비교하세요.",
      );
    return result(
      "avoid",
      "추격 보류",
      "진입 구간 위로 벌어졌거나 RSI가 75 이상입니다. 눌림을 기다립니다.",
    );
  }
  const reclaim = lastClose <= sma20 && price > sma20;
  const breakout = price > liveHigh && volumeRatio >= 1;
  if (
    trend &&
    price >= entry &&
    (reclaim || breakout) &&
    rsi14 >= 40 &&
    rsi14 < 70
  ) {
    const decision = result(
      "buy",
      holding ? "추가 매수 검토" : "매수 검토",
      reclaim
        ? "정배열에서 20일선 재돌파 · 방어선 이탈 시 근거 소멸"
        : "55일 고가 돌파 · 직전 일봉 거래량은 20일 평균 이상",
    );
    if (budget > 0 && Number.isFinite(budget)) {
      const perShare = Math.max(price - defend, atr);
      decision.capacity = Math.max(
        0,
        Math.floor((budget - (decision.risk || 0)) / perShare),
      );
      if (!decision.capacity)
        return {
          ...decision,
          kind: "avoid",
          label: "위험 한도 도달",
          reason: "보유분 위험을 빼면 한 주의 하락 여유가 부족합니다.",
        };
    }
    return decision;
  }
  return result(
    "hold",
    holding ? "보유 관찰" : "관찰",
    !trend
      ? "정배열과 20일선 상승이 함께 확인되지 않았습니다."
      : "20일선 재돌파 또는 거래량을 동반한 55일 고가 돌파를 기다립니다.",
  );
}

// Same currency. A stress test, not a fill forecast or a maximum loss.
export function scenario(holding, plan, delta) {
  if (
    !plan?.live ||
    !plan.levels ||
    !Number.isSafeInteger(delta) ||
    delta < -(holding?.shares || 0) ||
    Math.abs(delta) > 1e9
  )
    return null;
  const {
    price,
    levels: { defend, atr },
  } = plan;
  const prev = holding?.shares || 0,
    shares = prev + delta;
  return {
    shares,
    cost:
      shares === 0
        ? null
        : delta > 0
          ? ((holding?.cost || 0) * prev + price * delta) / shares
          : holding?.cost,
    flow: delta * price,
    realized: delta < 0 ? -delta * (price - holding.cost) : 0,
    risk: shares * Math.max(0, price - defend),
    stress: shares * Math.min(price, 2 * atr),
  };
}

// Cost mix is computed separately in each currency, across all imported rows.
// Pair daily observations only when both the start and end dates match.
export function concentration(book, selected) {
  const row = book.find((z) => z.id === selected);
  if (!row) return null;
  const kr = /^\d/.test(selected);
  const same = book.filter((z) => /^\d/.test(z.id) === kr);
  const values = same.map((z) => z.cost * z.shares);
  const sum = values.reduce((a, b) => a + b, 0);
  const weights = values.map((v) => v / sum);
  return {
    count: same.length,
    weight: (row.cost * row.shares) / sum,
    largest: Math.max(...weights),
    effective: 1 / weights.reduce((a, x) => a + x * x, 0),
  };
}

const returnsCache = new WeakMap();
function returns(bars) {
  if (!returnsCache.has(bars)) {
    const out = new Map();
    for (let i = Math.max(1, bars.length - 60); i < bars.length; i++) {
      const a = bars[i - 1],
        b = bars[i];
      if (b.time <= a.time || !(a.close > 0 && b.close > 0)) continue;
      out.set(a.time + ":" + b.time, Math.log(b.close / a.close));
    }
    returnsCache.set(bars, out);
  }
  return returnsCache.get(bars);
}

export function related(a, b) {
  if (!a?.length || !b?.length) return null;
  const r = returns(a),
    s = returns(b);
  let n = 0,
    u = 0,
    v = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  for (const [k, x] of r) {
    const y = s.get(k);
    if (!Number.isFinite(y) || !Number.isFinite(x)) continue;
    n++;
    u += x;
    v += y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
  }
  const dx = n * xx - u * u,
    dy = n * yy - v * v;
  if (n < 30 || dx < 1e-12 || dy < 1e-12) return null;
  return {
    n,
    r: Math.max(-1, Math.min(1, (n * xy - u * v) / Math.sqrt(dx * dy))),
  };
}
