import { icon, fmt, pct, color, date, esc, spark, plot } from "./visuals.mjs";
import { buildIndicatorSnapshot, STRATEGY_DEFINITIONS } from "./indicators.mjs";
import { simulate } from "./research.mjs";
import { screen, isFreshTrade } from "./signals.mjs";

const $ = (id) => document.getElementById(id);
const catalog = {
  AAPL: "애플",
  NVDA: "엔비디아",
  MSFT: "마이크로소프트",
  SPY: "SPDR S&P 500",
  QQQ: "인베스코 QQQ",
  TSLA: "테슬라",
  GOOG: "알파벳 C",
  AMZN: "아마존",
  META: "메타",
  AMD: "AMD",
  AVGO: "브로드컴",
  "005930": "삼성전자",
  "000660": "SK하이닉스",
  "069500": "KODEX 200",
  "035420": "NAVER",
  "005380": "현대차",
  "035720": "카카오",
  373220: "LG에너지솔루션",
  360750: "TIGER 미국S&P500",
};
const labels = {
  IP: "허용 IP 확인",
  CONFIG: "키 설정 필요",
  NO_DATA: "시세 없음",
  AUTH: "인증 확인 필요",
  TIMEOUT: "응답 시간 초과",
  OFFLINE: "연결 끊김",
  LIMIT: "조회 한도 초과",
  FEED: "피드 권한 확인",
  BAD_BAR: "일봉 검증 실패",
  BUSY: "다른 연결 사용 중",
  DISABLED: "스트림 꺼짐",
  OFF: "구독 없음",
  CONNECTING: "연결 중",
  SUBSCRIBED: "구독 중",
};
const label = (key) => labels[key] || "조회 불가";
const kr = (id) => /^\d/.test(id);
const valid = (id) =>
  typeof id === "string" &&
  /^(?:\d[A-Z0-9]{5}|[A-Z]{1,5}(?:\.[A-Z])?)$/.test(id);
const money = (id, v) =>
  v == null ? "—" : kr(id) ? fmt(v) + "원" : "$" + fmt(v, 2);
const clock = (t) =>
  new Date(t).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
const badge = (s, ok = false) =>
  `<span class="badge ${ok ? "ok" : ""}">${esc(s)}</span>`;
const change = (v) => (v == null ? "" : `<b class="${color(v)}">${pct(v)}</b>`);
const stats = (obj) =>
  `<div class="stats">${Object.entries(obj)
    .map(
      ([name, v]) => `<div><small>${name}</small><strong>${v}</strong></div>`,
    )
    .join("")}</div>`;
const empty = (s) => `<div class="empty">${esc(s)}</div>`;
let ids = [],
  selected,
  provider = {},
  feeds = {},
  quotes = new Map(),
  history = new Map(),
  loading = false;
let range = 63,
  strategy = "trendSma",
  days = 252,
  cost = 10,
  stream,
  generation = 0,
  toastTimer,
  retry,
  lastBeat;
const page = () =>
  ["strategy", "signals"].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "market";
const title = (id) => esc(quotes.get(id)?.name || catalog[id] || id);
function toast(s) {
  $("toast").textContent = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").textContent = ""), 3200);
}
function save() {
  try {
    localStorage.setItem("stock-list", JSON.stringify(ids));
    localStorage.setItem(
      "stock-night",
      document.body.classList.contains("dark") ? "yes" : "no",
    );
  } catch {
    toast("이 브라우저에서는 설정을 저장할 수 없습니다.");
  }
}
async function request(path, signal) {
  const r = await fetch("/market/" + path, {
    headers: { "X-Tickloom": "stocks" },
    signal: signal || AbortSignal.timeout(24000),
  });
  if (signal && r.ok) return r;
  const data = await r.json();
  if (!r.ok) throw Error(r.status === 429 ? "LIMIT" : data.error || "OFFLINE");
  return data;
}
function basis(q) {
  if (!q?.price) return q ? label(q.issue) : "조회 중";
  const old = Date.now() - q.time > 90000 || q.time > Date.now() + 30000;
  if (q.basis === "snapshot") return "현재가 조회";
  if (q.basis === "midpoint") return old ? "이전 호가 중간값" : "호가 중간값";
  if (q.delayed) return "지연 체결";
  if (old) return "이전 체결";
  return isFreshTrade(q) ? "실시간 체결" : "최근 체결";
}

function updateQuote(id, q) {
  const prev = quotes.get(id);
  if (prev?.stream && prev.time >= q.time && q.basis !== "snapshot") return;
  if (prev?.stream && !q.stream && (isFreshTrade(prev) || prev.time > q.time))
    return;
  const previous = q.previous || prev?.previous;
  const change =
    q.change ?? (previous && q.price ? (q.price / previous - 1) * 100 : null);
  quotes.set(id, { ...q, previous, name: q.name || prev?.name, change });
}
async function listen(version) {
  clearTimeout(retry);
  retry = null;
  stream?.abort();
  const controller = (stream = new AbortController());
  lastBeat = Date.now();
  try {
    const response = await request(
      "live?ids=" + ids.join(","),
      controller.signal,
    );
    let text = "";
    for await (const chunk of response.body.pipeThrough(
      new TextDecoderStream(),
    )) {
      if (version !== generation) return;
      const lines = (text + chunk).split("\n");
      text = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        lastBeat = Date.now();
        if (event.feed && provider.feed !== event.feed) {
          provider.feed = event.feed;
          refresh();
          return;
        }
        if (event.state) {
          feeds[event.market] = event.state;
          if (event.state !== "SUBSCRIBED") {
            for (const id of ids)
              if (kr(id) === (event.market === "kr") && quotes.has(id))
                quotes.get(id).stream = false;
          }
        }
        if (event.quote) updateQuote(event.quote.id, event.quote);
      }
      paintSoon();
    }
  } catch {}
  if (version === generation && stream === controller) {
    feeds = { us: "OFFLINE", kr: "OFFLINE" };
    for (const q of quotes.values()) q.stream = false;
    paintSoon();
    retry = setTimeout(() => listen(version), 7000);
  }
}
let pending;
function paintSoon() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    paint();
  }, 300);
}
async function refresh() {
  const version = ++generation;
  feeds = {};
  loading = true;
  quotes.clear();
  history.clear();
  render();
  listen(version);
  const quoteTask = request("quotes?ids=" + ids.join(","))
    .then((x) => {
      if (version === generation)
        for (const q of x.quotes) updateQuote(q.id, q);
    })
    .catch(() => {
      if (version === generation)
        for (const id of ids)
          if (!quotes.has(id)) quotes.set(id, { issue: "OFFLINE" });
    });
  quoteTask.then(() => {
    if (version === generation) paintSoon();
  });
  const tasks = [selected, ...ids.filter((id) => id !== selected)].map(
    async (id) => {
      let data;
      try {
        data = await request("history?id=" + id);
      } catch (e) {
        data = { error: e.message };
      }
      if (version !== generation) return;
      history.set(id, data);
      if (id === selected && page() !== "signals") draw();
      paintSoon();
    },
  );
  await Promise.all([...tasks, quoteTask]);
  if (version === generation) {
    loading = false;
    paint();
  }
}
function sourceStatus(market, name, active) {
  const state = active ? feeds[market] || "CONNECTING" : "CONFIG";
  return `<button data-action="setup"><i class="${state === "SUBSCRIBED" ? "connected" : ""}"></i>${name} · ${label(state)}</button>`;
}
function paint() {
  $("connection").innerHTML =
    sourceStatus(
      "kr",
      provider.virtual ? "키움 모의" : "키움 KRX",
      provider.korea,
    ) +
    sourceStatus(
      "us",
      "Alpaca " + (provider.feed || "").toUpperCase(),
      provider.usa,
    );
  $("reload").disabled = loading;
  $("reload").textContent = loading ? "불러오는 중" : "새로고침";
  if (page() === "signals") {
    signals();
    return;
  }
  const q = quotes.get(selected);
  if ($("quote"))
    $("quote").innerHTML =
      `<div class="balance">${money(selected, q?.price)} ${change(q?.change)}</div>
 <div class="subline">${badge(basis(q), isFreshTrade(q))} ${q?.price ? esc(q.source) + " · " + clock(q.time) + " KST" + (q.basis === "snapshot" ? " 조회" : "") : '<button class="link" data-action="setup">연결 방법 보기 →</button>'}</div>`;
  for (const id of ids) {
    const q = quotes.get(id),
      el = $("watch-" + id);
    if (!el) continue;
    const bars = history.get(id)?.bars;
    const text = `<span class="name"><b class="${kr(id) ? "kor" : "usd"}">${title(id).slice(0, 1)}</b><span>${title(id)}<small>${id}</small></span></span>
    ${bars?.length > 1 ? spark(bars.slice(-21).map((x) => x.close)) : ""}
    <span class="value">${money(id, q?.price)}<small>${(q?.change != null ? change(q.change) + " · " : "") + esc(basis(q))}</small></span>`;
    if (el._stamp !== text) {
      el._stamp = text;
      el.innerHTML = text;
    }
  }
}
function watch() {
  return `<section class="card panel watch"><div class="flex"><h2>관심 목록 <em>${ids.length}</em></h2><button class="link" data-action="edit">${icon("edit", 15)} 편집</button></div>
 ${ids.map((id) => `<button id="watch-${id}" class="ticker row" data-stock="${id}" aria-pressed="${id === selected}"></button>`).join("")}
 <p>차트는 최근 21거래일 일봉 기준</p></section>`;
}
function draw() {
  const h = history.get(selected),
    body = $("chart");
  if (!body) return;
  const missing = h?.error ? label(h.error) : "증권사 일봉을 불러오는 중…";
  if (!h?.bars || h.bars.length < 2) {
    body.innerHTML =
      empty(h?.bars ? "일봉이 두 개 이상 필요합니다." : missing) +
      (h?.error
        ? '<button class="btn" data-action="setup">연결 안내</button>'
        : "");
    return;
  }
  const bars = h.bars,
    source = `<p class="origin">${esc(h.source)} · ${date(bars.at(-1).time)} 기준 · 거래소 현지 당일 제외</p>`;
  if (page() === "strategy") {
    backtest(bars, source);
    return;
  }
  const x = buildIndicatorSnapshot(bars),
    recent = bars.slice(-range),
    v = x.series.sma20.slice(-range);
  const series = [{ name: "종가", values: recent.map((x) => x.close) }];
  if (v.every(Number.isFinite)) series.push({ name: "20일선", values: v });
  body.innerHTML = `<div class="flex chart-head"><div class="legend"><span><i></i>종가</span>${series[1] ? '<span><i class="dash"></i>20일선</span>' : ""}</div>
 <div class="range">${[
   [21, "1개월"],
   [63, "3개월"],
   [126, "6개월"],
   [252, "1년"],
 ]
   .map(
     ([n, s]) =>
       `<button data-range="${n}" class="${n === range ? "active" : ""}">${s}</button>`,
   )
   .join("")}</div></div>
 <div id="plot"></div>${source}
 ${stats({ "20일선": money(selected, x.sma20), "150일선": money(selected, x.sma150), "RSI (14)": fmt(x.rsi14, 1), "ATR (14)": x.atrPercent == null ? "—" : fmt(x.atrPercent, 2) + "%" })}`;
  plot(
    $("plot"),
    recent.map((b) => b.time),
    series,
    (n) => fmt(n, kr(selected) ? 0 : 2),
  );
}
function backtest(bars, source) {
  const body = $("chart");
  if (bars.length < 152) {
    body.innerHTML = empty("검증에는 완료된 일봉 152개 이상이 필요합니다.");
    return;
  }
  const rule = STRATEGY_DEFINITIONS[strategy];
  const selectedRun = simulate(bars, strategy, cost, days),
    base = simulate(bars, "buyHold", cost, days);
  const { returnPct, mdd, dates, curve, fills } = selectedRun;
  body.innerHTML = `<form id="controls" class="filters">
 <label>전략<select name="strategy">${Object.entries(STRATEGY_DEFINITIONS)
   .filter(([key]) => key !== "buyHold")
   .map(
     ([key, r]) =>
       `<option value="${key}" ${strategy === key ? "selected" : ""}>${r.name}</option>`,
   )
   .join("")}</select></label>
 <label>최대 거래일<select name="days">${[63, 126, 252, 504].map((n) => `<option ${days === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
 <label>편도 비용 (bp)<input name="cost" type="number" min="0" max="500" required value="${cost}"></label>
 <button class="btn primary">적용</button></form>
 <p>${rule.description}</p>
 ${stats({ "전략 수익률": change(returnPct), "단순 보유": change(base.returnPct), "최대 낙폭": change(mdd), "모의 체결": fills.length + "회" })}
 <div id="plot"></div><div class="legend"><span><i></i>전략</span><span><i class="dash"></i>단순 보유</span>${date(dates[1])} – ${date(dates.at(-1))}</div>${source}
 <p>전일 종가 신호 → 다음 시가 모의 체결 · 마지막 종가 청산 · 양쪽 동일 비용. 실제 수익이 아닙니다.</p>`;
  plot(
    $("plot"),
    dates,
    [
      { name: "전략", values: curve },
      { name: "단순 보유", values: base.curve },
    ],
    (n) => pct(n - 100),
  );
  $("controls").onsubmit = (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    strategy = form.get("strategy");
    days = Number(form.get("days"));
    cost = Number(form.get("cost"));
    draw();
  };
}
function signals() {
  const rows = ids
    .map((id) => {
      const h = history.get(id),
        q = quotes.get(id);
      const result = screen(h?.bars, q);
      if (!h || h.error) result.reason = h ? label(h.error) : "조회 중";
      if (kr(id) && provider.virtual) result.reason = "모의 서버 제외";
      if (result.breakout && !result.reason)
        result.matches.unshift("실시간 55일 돌파");
      return { id, q, ...result };
    })
    .sort(
      (a, b) =>
        (b.reason ? -1 : b.matches.length) - (a.reason ? -1 : a.matches.length),
    );
  const ready = rows.filter((x) => !x.reason),
    matches = ready.filter((x) => x.matches.length);
  $("count").textContent =
    `관심 ${ids.length} · 평가 ${ready.length} · 조건 일치 ${matches.length}`;
  $("rows").innerHTML = rows
    .map(
      ({ id, q, x, reason, matches, confirmed }) => `<tr>
 <td><button class="name" data-stock="${id}">${title(id)} ${icon("arrow", 14)}</button><small>${id} · ${x ? date(x.latestTime) : "—"}</small></td>
 <td>${money(id, q?.price)}<small>${basis(q)}</small></td>
 <td>${reason ? badge(reason) : matches.length ? matches.map((s) => badge(s, true)).join(" ") : "해당 없음"}</td>
 <td>${fmt(x?.rsi14, 1)}</td>
 <td>${x ? fmt(x.atrPercent, 2) + "%" : "—"}</td>
 <td>${reason ? "평가 보류" : confirmed ? "직전 종가 이상" : isFreshTrade(q) ? "직전 종가 미만" : "체결 미확인"}<small>${esc(history.get(id)?.source || "")}</small></td></tr>`,
    )
    .join("");
}
function render() {
  const current = page();
  for (const a of document.querySelectorAll("nav a")) {
    if (a.hash === "#" + current) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  $("tools").innerHTML =
    `<button class="link" data-action="setup">연결 안내</button>
 <button class="ib" aria-label="화면 테마 전환" data-action="night">${icon(document.body.classList.contains("dark") ? "sun" : "moon")}</button>`;
  $("top").innerHTML = `<div class="heading">
 <div><h1>${{ market: "관심 종목", signals: "조건 추천", strategy: "전략 검증" }[current]}</h1>
 <div id="connection"></div></div>
 <div class="row"><button class="btn" id="reload" data-action="refresh">새로고침</button><button class="btn primary" data-action="edit">${icon("plus")} 종목 추가</button></div></div>`;
  const connected = provider.usa || provider.korea;
  const intro = connected
    ? ""
    : `<section class="welcome card"><h2>먼저 내 증권사를 연결하세요</h2><p>터미널에서 실행을 중지한 뒤 <code>npm run connect</code>를 실행하세요. 사용하지 않는 증권사는 Enter로 건너뜁니다. 키를 저장하지 않습니다.</p><button class="btn primary" data-action="setup">처음부터 따라하기</button></section>`;
  $("workspace").innerHTML =
    intro +
    (current === "signals"
      ? `<section class="card panel"><div class="flex"><h2>관심 목록에서 찾은 후보</h2><span id="count"></span></div>
 <div class="scroll"><table><thead><tr><th>종목 · 일봉 기준일</th><th>최근 가격</th><th>일치한 조건</th><th>RSI 14</th><th>ATR 14</th><th>최근 90초 체결 · 일봉 출처</th></tr></thead>
 <tbody id="rows"></tbody></table></div></section>
 <section class="card guide"><h2>어떻게 선별하나요?</h2>
 <p>최근 5일 안의 완료 일봉이 있고 거래량이 양수인 종목에서, 아래 일봉 조건 또는 실시간 돌파가 맞으면 관심 후보로 제시합니다. 일치한 조건 수 순입니다. 증권사 추천이나 매수 지시가 아닙니다. 실시간 돌파는 최근 90초 이내의 비지연 스트림 체결가가 직전 55일 최고가를 넘을 때만 표시하며, 체결이 오래되면 해제합니다.</p>
 <div class="rules"><div><strong>장기 상승 추세</strong><p>종가와 20일선 모두 150일선을 넘었습니다.</p></div><div><strong>55일 고가 돌파</strong><p>종가가 그 전 55거래일 최고가를 넘었습니다.</p></div><div><strong>RSI 30 회복</strong><p>14일 RSI가 전일 30 미만에서 30 이상으로 올라왔습니다.</p></div></div></section>`
      : `<div class="layout"><section class="card instrument">
 <div class="flex"><h2>${title(selected)} <em>${selected}</em></h2>
 <a href="${current === "strategy" ? "#market" : "#strategy"}" class="link">${current === "strategy" ? "종목 보기" : "전략 검증"} ${icon("right", 15)}</a></div>
 <div id="quote"></div><div id="chart"></div>
 </section>${watch()}</div>`);
  draw();
  paint();
}
function dialog(name, html) {
  const el = $("modal");
  el.innerHTML = `<div class="flex"><h2 id="caption">${name}</h2><button class="ib" data-action="close" aria-label="닫기">${icon("close")}</button></div>${html}`;
  if (!el.open) el.showModal();
}
function setup() {
  dialog(
    "증권사 연결 안내",
    `<h3>1. 내 PC에서 실행</h3>
 <p>Node.js 24 이상에서 프로젝트 폴더를 열고 <code>npm run connect</code>를 실행하세요. 이미 실행 중이면 해당 터미널에서 Ctrl+C로 먼저 종료합니다. 키는 이번 실행에만 사용합니다.</p>
 <h3>2. 사용할 증권사만 입력</h3>
 <p><strong>키움 REST</strong> · App Key와 Secret Key, 접속 IP 등록을 확인하세요. IP 오류가 표시되면 키움에서 현재 네트워크의 허용 IP 설정을 확인한 뒤 1분 후 다시 조회하세요.</p>
 <p><strong>Alpaca</strong> · Key ID와 Secret Key가 필요합니다. 기본 IEX는 미국 전체 통합 시세가 아닙니다. SIP 등은 데이터 이용 권한을 확인하세요.</p>
 <h3>3. 연결 상태 확인</h3>
 <p>‘구독 중’은 연결 승인입니다. ‘실시간 체결’은 90초 이내 수신한 실시간 스트림의 체결에만 표시합니다. 호가 중간값·조회 시각은 체결가·체결 시각이 아닙니다. 가격 시각은 한국 시간입니다.</p>
 <p>이 화면은 주문과 계좌 조회를 지원하지 않습니다. 이 브라우저에 관심 종목과 테마만 저장합니다.</p>`,
  );
}
function edit() {
  dialog(
    "관심 목록 편집",
    `<form id="search"><label>국내 6자리 코드 또는 미국 티커
 <input id="term" maxlength="24" placeholder="삼성전자, 005930, AAPL" autocomplete="off"></label>
 <div id="results" class="choices"></div></form><h3>관심 목록 · ${ids.length} / 12</h3>
 <div class="choices">${ids.map((id) => `<button data-remove="${id}">${title(id)} ${icon("close", 13)}</button>`).join("")}</div>
 <p>종목명 검색은 주요 종목만 지원합니다. 나머지는 코드로 직접 추가하세요. 삭제는 이 브라우저의 관심 목록에만 적용됩니다.</p>`,
  );
  function results() {
    const key = $("term")
      .value.trim()
      .toUpperCase()
      .replace(/\.(KS|KQ)$/, "");
    const options = [
      ...new Set([
        ...(valid(key) ? [key] : []),
        ...Object.keys(catalog).filter(
          (id) => id.includes(key) || catalog[id].toUpperCase().includes(key),
        ),
      ]),
    ]
      .filter((id) => !ids.includes(id))
      .slice(0, 7);
    $("results").innerHTML =
      options
        .map(
          (id) =>
            `<button type="button" data-add="${id}">${esc(catalog[id] || "")} ${id} ${icon("plus", 14)}</button>`,
        )
        .join("") || "<p>이미 추가됐거나 코드 형식을 확인해야 합니다.</p>";
  }
  $("term").oninput = results;
  $("search").onsubmit = (e) => {
    e.preventDefault();
    $("results").querySelector("button")?.click();
  };
  $("term").focus();
  results();
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const { action, stock, range: n, add, remove } = btn.dataset;
  if (action === "refresh") refresh();
  if (action === "night") {
    document.body.classList.toggle("dark");
    save();
    render();
  }
  if (action === "edit") edit();
  if (action === "setup") setup();
  if (action === "close") $("modal").close();
  if (n) {
    range = Number(n);
    draw();
  }
  if (stock) {
    selected = stock;
    if (page() === "signals") location.hash = "market";
    else render();
    window.scrollTo(0, 0);
  }
  if (add || remove) {
    if ((add && ids.length >= 12) || (remove && ids.length === 1)) {
      $("results").textContent = "관심 종목은 1~12개까지 가능합니다.";
      return;
    }
    if (add) {
      ids.unshift(add);
      selected = add;
    }
    if (remove) {
      ids = ids.filter((id) => id !== remove);
      if (selected === remove) selected = ids[0];
    }
    save();
    $("modal").close();
    refresh();
  }
});
try {
  provider = await request("status");
  ids =
    provider.korea && !provider.usa
      ? ["005930", "000660", "069500"]
      : provider.usa && !provider.korea
        ? ["AAPL", "NVDA", "MSFT", "SPY", "QQQ"]
        : ["AAPL", "NVDA", "MSFT", "005930", "000660", "069500"];
  try {
    const list = JSON.parse(localStorage.getItem("stock-list"));
    if (
      Array.isArray(list) &&
      list.length &&
      list.length <= 12 &&
      list.every(valid)
    )
      ids = [...new Set(list)];
    document.body.classList.toggle(
      "dark",
      localStorage.getItem("stock-night") === "yes",
    );
  } catch {}
  selected = ids[0];
  window.addEventListener("hashchange", render);
  setInterval(() => {
    if (Date.now() - lastBeat > 45000 && !retry) stream?.abort();
    if (!document.hidden) paintSoon();
  }, 5000);
  refresh();
} catch {
  $("workspace").innerHTML = empty(
    "연결할 수 없습니다. 서버 실행 상태를 확인하고 새로고침하세요.",
  );
}
