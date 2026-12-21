import { icon, fmt, pct, color, date, esc, spark, plot } from "./visuals.mjs";
import { buildIndicatorSnapshot, STRATEGY_DEFINITIONS } from "./indicators.mjs";
import { simulate } from "./research.mjs";
import { screen, isFreshTrade } from "./signals.mjs";

const $ = (id) => document.getElementById(id);

import {
  plan,
  scenario,
  positionsOf,
  readPositions,
  concentration,
  related,
} from "./positions.mjs";
import { marks } from "./brands.mjs";
import { names } from "./fundamentals.mjs";
import { tapeChart } from "./tape.mjs";
const catalog = Object.fromEntries(
  Object.entries(names).map(([id, [name]]) => [id, name]),
);
const pageSize = 24;
const privateNames = new Map();
let book = [],
  pageNum = 0,
  visible = false,
  style = "candle",
  localAt = null,
  localError = false;
let limits = { kr: null, us: null },
  preview = 0;
const position = (id) => book.find((v) => v.id === id);
const block = () => book.slice(pageNum * pageSize, (pageNum + 1) * pageSize);
const universe = () =>
  page() === "portfolio"
    ? block().map((z) => z.id)
    : focusId && !ids.includes(focusId)
      ? [focusId, ...ids]
      : ids;
function emblem(id) {
  const alias = (privateNames.get(id) || quotes.get(id)?.name || "").split(
    " ",
  )[0];
  const key =
      names[id]?.[1] ||
      {
        KODEX: "KX",
        TIGER: "TG",
        ACE: "ACE",
        TIME: "TM",
        KoAct: "KA",
        RISE: "RS",
      }[alias],
    m = marks[key];
  if (!m)
    return `<span class="seal type">${esc((key || id).slice(0, 4))}</span>`;
  const [hex, d] = m;
  const light =
    parseInt(hex.slice(0, 2), 16) * 0.3 +
      parseInt(hex.slice(2, 4), 16) * 0.59 +
      parseInt(hex.slice(4), 16) * 0.11 >
    182;
  return `<span class="seal" style="${light ? "background:#22252a;" : ""}color:#${hex}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg></span>`;
}
function model(id) {
  let h = history.get(id),
    q = quotes.get(id);
  return plan(h?.bars, q, position(id), {
    budget: limits[kr(id) ? "kr" : "us"],
    virtual: kr(id) && provider.virtual,
    issue: h?.error
      ? label(h.error)
      : q?.issue
        ? label(q.issue)
        : !h
          ? "일봉 조회 중"
          : null,
  });
}
function persistBook() {
  if (provider.localBook) return;
  try {
    localStorage.setItem("foliotape-book", JSON.stringify(book));
  } catch {
    toast("이 탭에서만 보유 목록을 사용합니다.");
  }
}
async function readBook() {
  if (!provider.localBook) return;
  try {
    const data = await request("local-book");
    book = positionsOf(data.positions);
    privateNames.clear();
    for (const p of data.positions)
      if (p.label) privateNames.set(p.id, p.label);
    localAt = data.asOf;
    localError = false;
  } catch {
    book = [];
    localAt = null;
    localError = true;
  }
  pageNum = Math.min(
    pageNum,
    Math.max(0, Math.ceil(book.length / pageSize) - 1),
  );
}
function bookEditor() {
  if (provider.localBook) {
    dialog(
      "연결된 보유 목록",
      `<p>원앱의 수량·평단을 읽기만 합니다. 원앱에서 수정한 뒤 여기서 다시 읽어 주세요. 원본 시각과 현재 보유가 맞는지 확인하세요.</p><button class="btn primary" data-action="resync">보유 목록 다시 읽기</button>`,
    );
    return;
  }
  dialog(
    "보유 종목 편집",
    `<form id="bookForm"><label>종목 코드, 수량, 평단 (원 또는 달러)<textarea spellcheck="false" id="hold" rows="8" placeholder="코드,수량,평단 순으로 한 줄에 한 종목">${book.map((x) => x.id + "," + x.shares + "," + x.cost).join("\n")}</textarea></label>
 <label>CSV · JSON 불러오기<input type="file" id="import" accept=".csv,.json,.txt"></label><p>정수 수량만 지원합니다. 쉼표나 탭으로 구분하세요. 파일은 브라우저 안에서 처리하며 저장 시 이 기기의 기존 목록을 교체합니다. 시세 조회에는 종목 코드만 사용합니다.</p>
 <p id="err" role="alert"></p><button type="submit" class="btn primary">이 브라우저에 저장</button></form>`,
  );
  $("import").onchange = async (e) => {
    let f = e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 2000000) throw Error();
      let rows = readPositions(await f.text());
      $("hold").value = rows
        .map((x) => [x.id, x.shares, x.cost].join(","))
        .join("\n");
      $("err").textContent =
        "불러온 종목 " + rows.length + "개 · 저장 전 확인하세요.";
    } catch {
      $("err").textContent =
        "파일 형식·크기(2MB 이하)와 수량·평단을 확인하세요.";
    }
  };
  $("bookForm").onsubmit = (e) => {
    e.preventDefault();
    try {
      const rows = readPositions($("hold").value);
      if (
        !rows.length &&
        book.length &&
        !confirm("이 브라우저에 저장된 보유 목록을 비울까요?")
      )
        return;
      book = rows;
      persistBook();
      pageNum = 0;
      visible = false;
      preview = 0;
      $("modal").close();
      refresh();
    } catch (err) {
      $("err").textContent =
        err instanceof SyntaxError ? "JSON 형식을 확인하세요." : err.message;
    }
  };
}

function holdings() {
  return `<section class="book">
<div class="bookhead flex"><span>${localError ? "원앱을 읽지 못했습니다" : provider.localBook ? "원앱 저장본 · " + (localAt ? clock(localAt) + " KST" : "시점 미확인") : "이 브라우저에만 저장"}　<b>${book.length}종목</b></span><div class="row"><button class="link" data-action="mask">${icon(visible ? "hide" : "eye", 16)} ${visible ? "금액 가리기" : "수량·금액 표시"}</button><button data-action="book" class="btn">${provider.localBook ? "보유 연동" : "보유 편집"}</button></div></div>
 ${
   !book.length
     ? `<div class="empty"><h2>${localError ? "보유 목록 확인 필요" : "아직 보유 종목이 없습니다"}</h2><p>${provider.localBook ? "기존 앱에서 수량과 평단을 확인해 주세요." : "직접 입력하거나 CSV를 선택하세요. 증권계좌를 조회하지 않습니다."}</p><button class="btn primary" data-action="book">${provider.localBook ? "연동 확인" : "보유 종목 입력"}</button></div>`
     : `<div class="flex summary" id="coverage"></div><div class="portfolio"><section><div class="scroll"><table class="positions"><thead><tr><th>종목</th><th>수량 · 평단</th><th>기준가</th><th>평가손익</th><th>전략 판단</th></tr></thead><tbody id="positions"></tbody></table></div>
 ${book.length > pageSize ? `<div class="pages">${Array.from({ length: Math.ceil(book.length / pageSize) }, (_, i) => `<button class="btn" aria-pressed="${i === pageNum}" data-page="${i}">${i + 1}쪽</button>`).join("")} <small>한 번에 ${pageSize}종목씩 조회합니다.</small></div>` : ""}
 </section><aside class="detail"><div class="instrument-title">${emblem(selected)}<div><h2>${title(selected)}</h2><small>${selected}</small></div><button class="link" data-action="openChart">차트 ↗</button></div><div id="mix"></div><div id="decision"></div>
 <form id="sandbox"><label>수량 변화 (매도 − / 매수 +)<input id="delta" type="number" min="-1000000000" max="1000000000" step="1" value="${preview}" required></label>
 <label>종목당 하락 위험 한도 (${kr(selected) ? "원" : "USD"})<input id="limit" type="number" min="0" step="any" placeholder="선택 입력" value="${limits[kr(selected) ? "kr" : "us"] ?? ""}"></label>
 <div id="scenario" aria-live="polite"></div></form></aside></div>`
 }
</section>`;
}

function rationale(id, a) {
  const l = a.levels;
  return `<div class="actionline"><strong class="call ${a.kind}">${esc(a.label)}</strong><small>${a.live ? "실시간 체결" : "실시간 미확인"}</small></div><p class="why">${esc(a.reason)}</p>${
    l
      ? `<div class="levels"><div><small>방어선</small><b>${money(id, l.defend)}</b></div><div><small>관찰 기준</small><b>${money(id, l.entry)}</b></div><div><small>추격 경계</small><b>${money(id, l.chase)}</b></div></div>
 <p class="reason">${a.why.map(esc).join(" · ")}<br>55일 고가 ${money(id, l.liveHigh)} · ATR ${money(id, l.atr)}</p>`
      : ""
  }
 <button class="link" data-action="method">계산 기준 보기 ${icon("arrow", 13)}</button>`;
}
function setContent(id, s) {
  const el = $(id);
  if (el && el._stamp !== s) {
    const prev = el.contains(document.activeElement)
      ? document.activeElement?.closest("[data-stock]")?.dataset.stock
      : null;
    el.innerHTML = s;
    el._stamp = s;
    if (prev)
      el.querySelector('[data-stock="' + prev + '"]')?.focus({
        preventScroll: true,
      });
  }
}
function positionsView() {
  if (!$("positions")) return;
  const results = block().map((h) => ({ ...h, a: model(h.id) }));
  let n = results.filter((r) => r.a.live).length;
  setContent(
    "coverage",
    `<span>이 페이지 ${results.length}종목　/　실시간 평가 ${n}　/　판단 대기 ${results.length - n}</span><small>${visible ? "기준가 : 실시간 체결 또는 직전 종가" : "수량·손익 숨김"} · 자동주문 없음</small>`,
  );
  setContent(
    "positions",
    results
      .map(
        ({
          id,
          shares,
          cost,
          a,
        }) => `<tr class="${id === selected ? "selected" : ""}" data-select="${id}"><td><button class="name" aria-pressed="${id === selected}" data-stock="${id}">${emblem(id)}<span>${title(id)}<small>${id}</small></span></button></td>
 <td>${visible ? fmt(shares) + "주" : "•••"}<small>${visible ? money(id, cost) : "—"}</small></td>
 <td>${money(id, a.price)}<small>${a.live ? "실시간" : a.price ? "직전 종가" : "미확인"}</small></td>
 <td>${visible && a.pnl != null ? `<b class="${color(a.pnl)}">${money(id, a.pnl)}</b><small>${change(a.costReturn)}</small>` : visible ? "—" : "•••"}</td>
 <td><span class="call ${a.kind}">${a.label}</span><small>${!a.levels ? esc(a.reason) : basis(quotes.get(id))}</small></td></tr>`,
      )
      .join(""),
  );
  const row = results.find((x) => x.id === selected);
  if (!row) return;

  const { a } = row,
    q = quotes.get(selected);
  const mix = concentration(book, selected);
  const paired = results
    .flatMap((other) => {
      if (
        other.id === selected ||
        kr(other.id) !== kr(selected) ||
        !a.levels ||
        !other.a.levels
      )
        return [];
      const p = related(
        history.get(selected)?.bars,
        history.get(other.id)?.bars,
      );
      return p ? [{ ...p, id: other.id }] : [];
    })
    .sort((x, y) => y.r - x.r);
  const best = paired[0];
  setContent(
    "mix",
    `<div class="mixbar">${visible ? `<b>${kr(selected) ? "원화" : "달러"} 매입원가 비중　${fmt(100 * mix.weight, 1)}%</b><div><i style="width:${mix.weight * 100}%"></i></div><small>동일 통화 ${mix.count}종 · 유효 종목 수 ${fmt(mix.effective, 1)}</small>` : ""}
 <small>${best ? `가장 높은 상관 · ${best.id} ${fmt(best.r, 2)} (${best.n}일) · ${paired.length}종 비교` : "같은 통화의 공통 일봉 30쌍 이상에서 상관 비교"}</small></div>`,
  );

  setContent(
    "decision",
    `<div class="detail-price">${money(selected, q?.price)} ${change(q?.change)}</div><small>${q?.price ? esc(q.source) + " · " + basis(q) + " · " + clock(q.time) + " KST" : label(q?.issue)} </small><small>일봉 ${history.get(selected)?.bars?.length ? date(history.get(selected).bars.at(-1).time) : "—"}</small>` +
      rationale(selected, a),
  );
  const form = $("sandbox");
  form.hidden = !visible;
  if (!visible) return;
  let delta = $("delta").valueAsNumber,
    sim = scenario(row, a, delta);
  setContent(
    "scenario",
    !a.live
      ? "실시간 체결을 확인한 뒤 수량을 비교합니다."
      : !sim
        ? "보유 수량 이내의 정수만 입력하세요."
        : `<small>모의 변경 · 실제 매매 아님</small>
 ${Object.entries({
   "변경 후 수량": fmt(sim.shares) + "주",
   "변경 후 평단": money(selected, sim.cost),
   "매매 금액 (매수 +)": money(selected, sim.flow),
   "매도분 손익": money(selected, sim.realized),
   "방어선까지 노출":
     money(selected, a.risk) + " → " + money(selected, sim.risk),
   "2 ATR 하락 가정": money(selected, -sim.stress),
   ...(a.capacity != null
     ? { "위험 한도 내 추가": fmt(a.capacity) + "주" }
     : {}),
 })
   .map(([k, v]) => `<div class="flex"><span>${k}</span><b>${v}</b></div>`)
   .join("")}
 <p>수수료·세금·환전·갭 제외. 최대 손실이나 체결 보장이 아닙니다.</p>`,
  );
}

function method() {
  dialog(
    "전략 판단 기준",
    `<p>키움·Alpaca의 의견이 아닌 이 앱의 조건식입니다. 주문하거나 계좌를 조회하지 않습니다.</p>
<h3>1. 데이터 확인</h3><p>완료 일봉 150개 이상·최근 5일 이내·직전 거래량 양수와 90초 이내 비지연 체결이 필요합니다. 모의·야간 중간값·시세 조회만 있는 경우에는 방향을 내지 않습니다. 4 ATR 초과 급변은 권리 변동부터 확인합니다.</p>
<h3>2. 위험부터 확인</h3><p>20일 최저가와 ‘20일선, 20일 고점−3 ATR 중 낮은 값’ 중 높은 값이 방어선입니다. 20일 최저가 이탈 또는 50일선 아래에서 20일선이 꺾이고 방어선까지 깨지면 매도를 검토합니다. 이 중 약한 경고에는 축소를 검토합니다.</p>
<h3>3. 집중도와 동행</h3><p>유효 종목 수는 동일 통화 전체 매입원가 비중 제곱합의 역수입니다. 상관은 현재 페이지 같은 통화 중 최근 최대 60거래일의 날짜가 양쪽 모두 일치하는 로그수익률을 비교합니다. 같은 기업에 투자하는 비중이나 미래 예측이 아닙니다.</p><h3>4. 진입과 과열</h3><p>20·50·150일 정배열과 상승 중인 20일선, 직전 종가가 150일선 위, RSI 40 이상 70 미만에서 20일선 재돌파 또는 직전 거래량이 평균 이상인 55일 고가 돌파를 봅니다. 20·150일선 중 높은 값에서 1.5 ATR 초과 또는 RSI 75 이상은 추격 보류입니다. 두 조건과 평단 초과가 겹치면 차익 실현을 검토합니다.</p><p>하락 한도는 통화별로 적용됩니다. 기존 보유분의 방어선까지 위험을 뺀 뒤 1 ATR과 방어선 거리 중 큰 값으로 나눕니다. 잔고·수수료·세금·환율·갭은 반영하지 않습니다. 모의 계산은 정수 주식 기준입니다.</p>`,
  );
}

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
let focusId = null;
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
  ["strategy", "signals", "portfolio"].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "market";
const title = (id) =>
  esc(quotes.get(id)?.name || privateNames.get(id) || catalog[id] || id || "");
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
    headers: { "X-Foliotape": "stocks" },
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
async function listen(version, ids) {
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
    retry = setTimeout(() => listen(version, ids), 7000);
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
  const ids = universe();
  if (!ids.includes(selected)) {
    selected = ids[0];
    preview = 0;
  }
  const version = ++generation;
  feeds = {};
  loading = true;
  quotes.clear();
  history.clear();
  render();
  if (!ids.length) {
    stream?.abort();
    clearTimeout(retry);
    loading = false;
    paint();
    return;
  }
  listen(version, ids);
  const quoteTask = Promise.all(
    [ids.slice(0, 12), ids.slice(12)]
      .filter((g) => g.length)
      .map(async (g) => {
        try {
          const data = await request("quotes?ids=" + g.join(","));
          if (version === generation)
            for (const q of data.quotes) updateQuote(q.id, q);
        } catch {
          if (version === generation)
            for (const id of g)
              if (!quotes.has(id)) quotes.set(id, { issue: "OFFLINE" });
        }
        if (version === generation) paintSoon();
      }),
  );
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
  if (!$("connection")) return;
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

  setContent(
    "strip",
    `<div class="wrap rail">${universe()
      .map((id) => {
        const q = quotes.get(id);
        return `<button data-stock="${id}">${id} <span>${money(id, q?.price)}</span> ${change(q?.change)}</button>`;
      })
      .join("")}</div>`,
  );
  if (page() === "portfolio") {
    positionsView();
    return;
  }
  if (!selected) return;
  if ($("identity"))
    setContent(
      "identity",
      emblem(selected) +
        `<div><h2>${title(selected)}</h2><small>${selected} · ${kr(selected) ? "KRW" : "USD"}</small></div>`,
    );
  if ($("decision"))
    setContent("decision", rationale(selected, model(selected)));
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
    const text = `<span class="name">${emblem(id)}<span>${title(id)}<small>${id}</small></span></span>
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

  body.innerHTML = `<div class="flex chart-head"><div class="range"><button data-style="candle" class="${style === "candle" ? "active" : ""}">캔들</button><button data-style="line" class="${style === "line" ? "active" : ""}">선</button></div>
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
 <div id="tape"></div>${source}
 ${stats({ "20일선": money(selected, x.sma20), "150일선": money(selected, x.sma150), "RSI 14": fmt(x.rsi14, 1), "ATR 14": money(selected, x.atr14) })}`;
  tapeChart($("tape"), recent, v, {
    precision: kr(selected) ? 0 : 2,
    kind: style,
    cost: visible ? position(selected)?.cost : null,
    defend: model(selected).levels?.defend,
  });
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
 <td><button class="name" data-stock="${id}">${emblem(id)}${title(id)} ${icon("arrow", 14)}</button><small>${id} · ${x ? date(x.latestTime) : "—"}</small></td>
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
 <div class="area"><h1>${{ market: "시장", signals: "종목 스캔", strategy: "전략 검증", portfolio: "내 포트폴리오" }[current]}</h1>
 <div id="connection"></div></div>
 <div class="row"><button class="btn" id="reload" data-action="refresh">새로고침</button>${current === "portfolio" ? "" : `<button class="btn primary" data-action="edit">${icon("plus")} 종목 추가</button>`}</div></div>`;
  const connected = provider.usa || provider.korea;
  const intro = connected
    ? ""
    : `<section class="welcome card"><h2>먼저 내 증권사를 연결하세요</h2><p>터미널에서 실행을 중지한 뒤 <code>npm run connect</code>를 실행하세요. 사용하지 않는 증권사는 Enter로 건너뜁니다. 키를 저장하지 않습니다.</p><button class="btn primary" data-action="setup">처음부터 따라하기</button></section>`;
  $("workspace").innerHTML =
    intro +
    (current === "portfolio"
      ? holdings()
      : current === "signals"
        ? `<section class="card panel"><div class="flex"><h2>관심 목록에서 찾은 후보</h2><span id="count"></span></div>
 <div class="scroll"><table><thead><tr><th>종목 · 일봉 기준일</th><th>최근 가격</th><th>일치한 조건</th><th>RSI 14</th><th>ATR 14</th><th>최근 90초 체결 · 일봉 출처</th></tr></thead>
 <tbody id="rows"></tbody></table></div></section>
 <section class="card guide"><h2>어떻게 선별하나요?</h2>
 <p>최근 5일 안의 완료 일봉이 있고 거래량이 양수인 종목에서, 아래 일봉 조건 또는 실시간 돌파가 맞으면 관심 후보로 제시합니다. 일치한 조건 수 순입니다. 증권사 추천이나 매수 지시가 아닙니다. 실시간 돌파는 최근 90초 이내의 비지연 스트림 체결가가 직전 55일 최고가를 넘을 때만 표시하며, 체결이 오래되면 해제합니다.</p>
 <div class="rules"><div><strong>장기 상승 추세</strong><p>종가와 20일선 모두 150일선을 넘었습니다.</p></div><div><strong>55일 고가 돌파</strong><p>종가가 그 전 55거래일 최고가를 넘었습니다.</p></div><div><strong>RSI 30 회복</strong><p>14일 RSI가 전일 30 미만에서 30 이상으로 올라왔습니다.</p></div></div></section>`
        : `<div class="layout"><section class="card instrument">
 <div class="flex"><div class="instrument-title" id="identity"></div>
 <a href="${current === "strategy" ? "#market" : "#strategy"}" class="link">${current === "strategy" ? "종목 보기" : "전략 검증"} ${icon("right", 15)}</a></div>
 <div id="quote"></div><div id="chart"></div>${current === "market" ? '<div id="decision"></div>' : ""}
 </section>${watch()}</div>`);
  if ($("sandbox")) {
    $("sandbox").onsubmit = (e) => e.preventDefault();
    $("sandbox").oninput = () => {
      preview = $("delta").valueAsNumber;
      limits[kr(selected) ? "kr" : "us"] =
        $("limit").valueAsNumber > 0 ? $("limit").valueAsNumber : null;
      positionsView();
    };
  }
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
 <p>이 화면은 주문과 계좌 조회를 지원하지 않습니다. 이 브라우저에 관심 종목과 테마를 저장합니다. 직접 입력한 보유 목록은 이 브라우저에만 남습니다.</p>`,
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
            `<button type="button" data-add="${id}">${emblem(id)}${esc(catalog[id] || "")} ${id} ${icon("plus", 14)}</button>`,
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
  const btn =
    e.target.closest("button") ||
    e.target.closest("[data-select]")?.querySelector("[data-stock]");
  if (!btn) return;
  const { action, stock, range: n, add, remove } = btn.dataset;
  if (action === "refresh") {
    if (page() === "portfolio") readBook().then(refresh);
    else refresh();
  }
  if (action === "mask") {
    visible = !visible;
    render();
  }
  if (action === "method") method();
  if (action === "book") bookEditor();
  if (action === "resync") {
    $("modal").close();
    readBook().then(refresh);
  }
  if (btn.dataset.style) {
    style = btn.dataset.style;
    draw();
  }
  if (btn.dataset.page != null) {
    pageNum = Number(btn.dataset.page);
    preview = 0;
    refresh();
  }
  if (action === "openChart") {
    focusId = selected;
    location.hash = "market";
  }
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
    preview = 0;
    if (page() === "portfolio") {
      render();
      if (innerWidth < 960)
        document.querySelector(".detail")?.scrollIntoView({ block: "start" });
      return;
    }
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
      focusId = null;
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
  if (provider.localBook) await readBook();
  else
    try {
      book = positionsOf(
        JSON.parse(localStorage.getItem("foliotape-book") || "[]"),
      );
    } catch {
      toast("저장한 보유 목록 확인 필요");
    }
  let lastPage = page();
  window.addEventListener("hashchange", () => {
    let prev = lastPage;
    lastPage = page();
    if (prev === "portfolio" || page() === "portfolio") {
      if (page() === "portfolio") focusId = null;
      preview = 0;
      refresh();
    } else render();
  });
  let timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (page() === "market") draw();
    }, 120);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) paintSoon();
  });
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
