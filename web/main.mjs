import { assets, benchmark, scenario } from "./fixtures.mjs";
import {
  icon,
  fmt,
  pct,
  color,
  date,
  sign,
  esc,
  spark,
  plot,
  ring,
} from "./visuals.mjs";
import {
  STRATEGY_DEFINITIONS as rules,
  buildIndicatorSnapshot,
} from "./indicators.mjs";
import { compare } from "./books.mjs";
import { simulate, parseCsv, drawdown, sizeByLoss } from "./research.mjs";

const $ = (selector) => document.querySelector(selector);
const main = $("main"),
  modal = $("dialog");
const defaultState = () => ({
  holdings: Object.fromEntries(assets.map((a) => [a.id, [a.qty, a.cost]])),
  stars: ["TECH", "ECO", "REIT", "GOLD"],
  dark: false,
  mask: false,
  alerts: [],
  notes: {},
});
let state = defaultState();
try {
  const old = JSON.parse(localStorage.getItem("tickloom.v1"));
  if (old && assets.every((a) => old.holdings[a.id].every(Number.isFinite)))
    state = old;
} catch {
  /* Browser storage is optional. */
}
let timer;
function toast(text) {
  clearTimeout(timer);
  $("#toast").textContent = text;
  timer = setTimeout(() => ($("#toast").textContent = ""), 2900);
}
function save() {
  try {
    localStorage.setItem("tickloom.v1", JSON.stringify(state));
  } catch {
    toast("저장 공간을 사용할 수 없어 이번 화면에만 반영됩니다.");
  }
}
const btn = (action, label, value = "", style = "btn", title = "") =>
  `<button type="button" class="${style}" data-do="${action}" data-id="${value}" ${title ? 'aria-label="' + title + '" title="' + title + '"' : ""}>${label}</button>`;
const ib = (action, k, title, id = "") => btn(action, icon(k), id, "ib", title);
const badge = (label, good = false) =>
  `<span class="badge ${good ? "ok" : ""}">${label}</span>`;
const amount = (n) => (state.mask ? "••••••" : fmt(n));
const stat = (label, value, style = "") =>
  `<div><small>${label}</small><strong class="${style}">${value}</strong></div>`;
const title = (text, subtitle, actions = "") =>
  `<div class="heading"><div><h1>${text}</h1><p>${subtitle}</p></div><div class="row">${actions}</div></div>`;
const asset = (id) => assets.find((a) => a.id === id);
const delta = (a) => 100 * (a.price / a.bars.at(-2).close - 1);
const meta = (a) =>
  `<span class="name"><b style="background:${a.color}">${a.id.slice(0, 1)}</b><span>${a.name}<small>${a.id} · ${a.group}</small></span></span>`;
const metric = (value) => `<span class="${color(value)}">${pct(value)}</span>`;
const mini = (a) => spark(a.bars.slice(-30).map((b) => b.close));
const field = (label, key, value, min = 0, max = 1e9, step = 1) =>
  `<label>${label}<input type="number" name="${key}" required value="${value}" min="${min}" max="${max}" step="${step}"></label>`;
const select = (key, label, items, selected) =>
  `<label>${label}<select name="${key}">${Object.entries(items)
    .map(
      ([k, v]) =>
        `<option value="${k}" ${selected === k ? "selected" : ""}>${v}</option>`,
    )
    .join("")}</select></label>`;
const options = Object.fromEntries(assets.map((a) => [a.id, a.name]));
let range = 126,
  sortKey = "value",
  ascending = false,
  search = "",
  onlyFav = false;
let page,
  labKey = "CORE",
  strategy = "trendSma",
  bps = 10,
  period = 252,
  imported,
  remote,
  draw = false;
const triggers = () =>
  state.alerts.filter((r) =>
    r.over ? asset(r.id).price >= r.at : asset(r.id).price <= r.at,
  );

function positions() {
  return assets
    .map((a) => {
      const [qty, cost] = state.holdings[a.id],
        value = a.price * qty;
      return {
        ...a,
        qty,
        cost,
        value,
        gain: value - cost * qty,
        ret: cost ? (a.price / cost - 1) * 100 : 0,
      };
    })
    .filter((a) => a.qty > 0);
}
function home() {
  const rows = positions(),
    total = rows.reduce((s, a) => s + a.value, 0);
  const gain = rows.reduce((s, a) => s + a.gain, 0);
  const values = benchmark
    .slice(-range - 1)
    .map((_, i) =>
      rows.reduce((s, a) => s + a.bars.at(i - range - 1).close * a.qty, 0),
    );
  const oneDay = total - values.at(-2);
  const index = (v) => v.map((x) => 100 * (x / v[0] - 1));
  const hold = index(values),
    bench = index(benchmark.slice(-range - 1).map((x) => x.close));
  const dd = drawdown(values).at(-1).mdd;
  const groups = [...new Set(rows.map((a) => a.group))]
    .map((group) => {
      const matches = rows.filter((a) => a.group === group);
      return {
        group,
        color: matches[0].color,
        weight: (matches.reduce((s, a) => s + a.value, 0) * 100) / total,
      };
    })
    .sort((a, b) => b.weight - a.weight);
  const pick = state.stars.map(asset);
  const ranges = [21, 63, 126, 252, 539];
  main.innerHTML =
    title(
      "포트폴리오",
      `<span class="stamp">${icon("clock", 14)} 2025.12.30 기준</span> · 합성 일봉`,
      ib(
        "mask",
        state.mask ? "hide" : "eye",
        state.mask ? "금액 표시" : "금액 가리기",
      ) + btn("edit", icon("plus", 17) + " 종목 추가", "", "btn primary"),
    ) +
    `<div class="layout">
    <section class="card performance">
      <div class="flex"><h2>총 평가금액</h2><div class="range">${ranges.map((n, i) => btn("range", ["1개월", "3개월", "6개월", "1년", "전체"][i], n, range === n ? "active" : "")).join("")}</div></div>
      ${
        !rows.length
          ? '<p class="empty">보유 종목을 추가하면 성과를 계산합니다.</p>'
          : `
      <div class="balance">${amount(total)}<span>원</span></div>
      <div class="subline">평가손익 <b class="${color(gain)}">${state.mask ? "•••" : sign(gain) + amount(gain) + "원"} (${pct((gain * 100) / (total - gain))})</b>
      <span>전일 대비 ${metric((100 * oneDay) / values.at(-2))}</span></div>
      <div id="chart"></div>
      <div class="legend"><span><i></i>현재 구성 <b>${pct(hold.at(-1))}</b></span><span><i class="dash"></i>비교 지수 <b>${pct(bench.at(-1))}</b></span>
      ${btn("about", "계산 기준 " + icon("info", 14), "", "link")}</div>`
      }
    </section>
    <section class="card allocation">
      <div class="flex"><h2>자산 배분</h2>${btn("rebalance", "비중 조정 " + icon("arrow", 14), "", "link")}</div>
      ${
        total
          ? `<div class="donut">${ring(groups, rows.length + "종목", "보유 자산")}
      <div class="keys">${groups.map((g) => `<div><i style="background:${g.color}"></i>${g.group}<b>${fmt(g.weight, 1)}%</b></div>`).join("")}</div></div>
      <div class="bars">
      <div>매입금액 <strong>${amount(total - gain)}원</strong></div>
      <div>기간 최대 낙폭 <strong class="down">${pct(dd)}</strong></div>
      <div>지수 대비 <strong class="${color(hold.at(-1) - bench.at(-1))}">${sign(hold.at(-1) - bench.at(-1))}${fmt(hold.at(-1) - bench.at(-1), 2)}%p</strong></div></div>`
          : '<p class="empty">보유 자산 없음</p>'
      }
    </section>
    <section class="card panel">
      <div class="flex"><h2>보유 종목 <em>${rows.length}</em></h2>${btn("download", "내보내기 " + icon("download", 16), "", "link")}</div>
      <div class="scroll"><table><thead><tr>
      <th>종목명</th><th>현재가 / 수량</th>
      ${[
        ["value", "평가금액"],
        ["ret", "수익률"],
      ]
        .map(
          ([k, name]) =>
            `<th>${btn("sort", name + (sortKey === k ? (ascending ? " ↑" : " ↓") : ""), k, "link")}</th>`,
        )
        .join("")}
      <th>비중</th><th></th></tr></thead>
      <tbody>${rows
        .sort((a, b) => (ascending ? 1 : -1) * (a[sortKey] - b[sortKey]))
        .map(
          (a) => `<tr>
      <td>${btn("detail", meta(a), a.id, "link")}</td><td>${fmt(a.price)}<small>${amount(a.qty)}주</small></td>
      <td>${amount(a.value)}<small>${amount(a.cost)}원 / 주</small></td><td>${metric(a.ret)}<small class="${color(a.gain)}">${state.mask ? "•••" : sign(a.gain) + fmt(a.gain)}</small></td>
      <td>${fmt((a.value / total) * 100, 1)}%<div class="track"><i style="width:${(a.value / total) * 100}%;background:${a.color}"></i></div></td>
      <td>${ib("edit", "edit", a.name + " 수정", a.id)}</td></tr>`,
        )
        .join("")}</tbody></table></div>
    </section>
    <section class="card panel watch">
      <div class="flex"><h2>관심 종목 <em>${pick.length}</em></h2><a href="#markets" class="link">전체 보기 ${icon("right", 15)}</a></div>
      ${pick.map((a) => btn("detail", meta(a) + mini(a) + `<span>${fmt(a.price)}<small>${metric(delta(a))}</small></span>`, a.id, "ticker")).join("") || '<p class="empty">종목 탐색에서 별표를 눌러 추가하세요.</p>'}
    </section></div>
    <p class="footnote">차트는 현재 수량 고정 가정입니다. 비교 지수도 합성 데이터이며 실제 투자 성과가 아닙니다.</p>`;
  if (total)
    plot(
      $("#chart"),
      benchmark.slice(-range - 1).map((b) => b.time),
      [
        { values: hold, name: "현재 구성" },
        { values: bench, name: "비교 지수" },
      ],
    );
}

function marketRows() {
  const rows = assets.filter(
    (a) =>
      (!onlyFav || state.stars.includes(a.id)) &&
      (a.name + a.id + a.group)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  $("#market-rows").innerHTML =
    rows
      .map((a) => {
        const s = buildIndicatorSnapshot(a.bars),
          active = state.stars.includes(a.id);
        return `<tr><td>${btn("star", icon("star"), a.id, "ib " + (active ? "gold" : ""), a.name + (active ? " 관심 해제" : " 관심 등록"))}</td>
      <td>${btn("detail", meta(a), a.id, "link")}</td><td>${mini(a)}</td><td>${fmt(a.price)}원</td><td>${metric(delta(a))}</td>
      <td>${fmt(s.rsi14, 1)}</td><td>${fmt(s.atrPercent, 2)}%</td><td>${metric(s.distanceToSma20)}</td>
      <td>${btn("lab", "검증 " + icon("right", 15), a.id, "link")}</td></tr>`;
      })
      .join("") ||
    '<tr><td class="empty" colspan="9">조건에 맞는 종목이 없습니다.</td></tr>';
}
function markets() {
  main.innerHTML =
    title(
      "종목 탐색",
      "가상 종목 8개 · 2025.12.30 · 미니 차트는 최근 30개 관측치",
      btn("alerts", icon("bell") + " 조건 알림"),
    ) +
    `<section class="card panel"><div class="flex"><input aria-label="종목 검색" id="search" value="${esc(search)}" placeholder="종목명, 코드, 자산군 검색">
    ${btn("fav", icon("star", 16) + " 관심만 보기", "", "btn " + (onlyFav ? "primary" : ""))}</div><div class="scroll"><table><thead><tr>
    <th>관심</th><th>종목명</th><th>가격 추이</th><th>현재가</th><th>등락률</th><th>RSI 14</th><th>ATR 14</th><th>20일선 대비</th><th>전략</th>
    </tr></thead><tbody id="market-rows"></tbody></table></div></section>
    <p class="footnote">RSI는 최근 상승·하락 강도, ATR은 현재가 대비 평균 변동폭입니다. 별표를 누르면 관심 목록이 바뀝니다.</p>`;
  marketRows();
  $("#search").oninput = (e) => {
    search = e.target.value;
    marketRows();
  };
}

function sheet(title, html) {
  modal.innerHTML =
    `<div class="flex"><h2 id="dialog-title">${title}</h2>${ib("close", "close", "닫기")}</div>` +
    html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function detail(id) {
  const a = asset(id),
    s = buildIndicatorSnapshot(a.bars);
  sheet(
    a.name,
    `<div class="flex"><div class="balance">${fmt(a.price)}<span>원</span></div>${metric(delta(a))}</div>
    <p>${a.group} · 합성 일봉 · 3개월</p><div id="detail-plot"></div>
    <div class="stats">${stat("RSI 14", fmt(s.rsi14, 1))}${stat("20일선", fmt(s.sma20))}${stat("55일 고가", fmt(s.high55))}</div>
    <form id="note"><label>리서치 메모 · 이 브라우저에만 저장<textarea name="text" maxlength="500">${esc(state.notes[id] || "")}</textarea></label>
    <div class="row"><button class="btn">메모 저장</button>${btn("edit", "보유 수정", id)}${btn("lab", "전략 검증", id, "btn primary")}</div></form>`,
  );
  const bars = a.bars.slice(-63);
  plot(
    $("#detail-plot"),
    bars.map((b) => b.time),
    [{ values: bars.map((b) => b.close), name: "종가" }],
    (n) => fmt(n),
  );
  $("#note").onsubmit = (e) => {
    e.preventDefault();
    state.notes[id] = e.target.text.value;
    modal.close();
    save();
  };
}

function edit(id) {
  id = id || assets.find((a) => !state.holdings[a.id][0])?.id || "CORE";
  const [qty, cost] = state.holdings[id];
  sheet(
    "모의 보유 편집",
    `<p>합성 가격에 적용할 수량과 평균단가입니다. 수량 0은 해당 종목을 제외합니다.</p>
    <form id="edit">${select("asset", "종목", options, id)}${field("보유 수량 (주)", "qty", qty, 0, 1000000)}
    ${field("평균단가 (원)", "cost", cost || asset(id).price, 1, 100000000)}
    <button class="btn primary">변경 저장</button></form>`,
  );
  $("#edit select").onchange = (e) => edit(e.target.value);
  $("#edit").onsubmit = (e) => {
    e.preventDefault();
    state.holdings[id] = [+e.target.qty.value, +e.target.cost.value];
    modal.close();
    save();
    render();
  };
}

function rebalance() {
  const rows = positions(),
    total = rows.reduce((s, a) => s + a.value, 0);
  if (!rows.length) return toast("먼저 보유 종목을 추가하세요.");
  sheet(
    "비중 조정 시뮬레이션",
    `<p>목표 비중 합계를 100%로 맞추세요. 매수·매도 없이 정수 주식 수와 잔액만 계산합니다.</p>
  <form id="weights">${rows.map((a, i) => field(a.name + " (%)", a.id, Math.floor(100 / rows.length) + (i === 0 ? 100 % rows.length : 0), 0, 100, 0.01)).join("")}
  <output></output></form>`,
  );
  const calculate = () => {
    const data = new FormData($("#weights")),
      out = $("#weights output");
    if (
      !$("#weights").checkValidity() ||
      Math.abs([...data.values()].reduce((s, n) => s + Number(n), 0) - 100) >
        1e-6
    ) {
      out.innerText = "비중 합계 또는 입력 범위를 확인하세요.";
      return;
    }
    let left = total;
    out.innerHTML =
      rows
        .map((a) => {
          const target = Math.floor(
            (total * Number(data.get(a.id))) / 100 / a.price,
          );
          left -= target * a.price;
          const diff = target - a.qty;
          return `<div class="flex">${a.id}<b>${sign(diff)}${diff}주</b></div>`;
        })
        .join("") +
      "잔액 " +
      fmt(left) +
      "원 · 수수료 제외";
  };
  $("#weights").oninput = calculate;
  calculate();
}
function alerts() {
  const matches = triggers();
  sheet(
    "조건 알림",
    `<p>고정된 합성 일봉에 대한 조건 점검입니다. 실시간 알림이나 푸시를 보내지 않습니다.</p>
    ${state.alerts.map((r, i) => `<div class="flex">${r.id} · ${fmt(r.at)}원 ${r.over ? "이상" : "이하"} ${badge(matches.includes(r) ? "충족" : "대기", matches.includes(r))}${ib("remove", "close", "조건 삭제", i)}</div>`).join("")}
    <form id="alert">${select("asset", "종목", options, "CORE")}${select("op", "방향", { gte: "이상", lte: "이하" }, "gte")}
    ${field("기준 가격 (원)", "at", 24000, 1)}<button class="btn primary">조건 추가</button></form>`,
  );
  $("#alert").onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    state.alerts.push({
      id: f.asset.value,
      over: f.op.value === "gte",
      at: +f.at.value,
    });
    save();
    alerts();
    tools();
  };
}

const ruleNames = Object.fromEntries(
  Object.entries(rules).map(([k, v]) => [k, v.name]),
);
const formatPrice = (n) => fmt(n, n < 1 ? 6 : 2);
function lab() {
  const bars =
    labKey === "file"
      ? imported
      : labKey === "btc"
        ? remote
        : asset(labKey).bars;
  const source =
    labKey === "file"
      ? "CSV · 조정 및 결측 여부 확인 필요"
      : labKey === "btc"
        ? "OKX · BTC/USDT · UTC 완료 일봉"
        : "합성 일봉 · 원화";
  const choices = {
    ...options,
    ...(imported ? { file: "내 CSV" } : {}),
    ...(remote ? { btc: "BTC/USDT" } : {}),
  };
  const results = Object.fromEntries(
    Object.keys(rules).map((k) => [k, simulate(bars, k, bps, period)]),
  );
  const s = results[strategy],
    ref = results.buyHold;
  const prices = buildIndicatorSnapshot(bars);
  main.innerHTML =
    title(
      "전략 검증",
      source,
      btn("csv", "CSV 불러오기") +
        btn("btc", "OKX 일봉 조회", "", "btn primary"),
    ) +
    `<form id="params" class="card filters">
    ${select("asset", "분석 종목", choices, labKey)}
    ${select("rule", "전략", ruleNames, strategy)}
    ${select("period", "검증 구간", { 63: "최근 63봉", 126: "최근 126봉", 252: "최근 252봉", 5000: "전체 가용" }, String(period))}
    ${field("편도 비용 (bp)", "fee", bps, 0, 500, 0.1)}<button class="btn primary">적용</button></form>
    <div class="layout">
    <section class="card result">
      <div class="flex"><h2>${ruleNames[strategy]}</h2>${btn("mode", draw ? "수익률 보기" : "낙폭 보기", "", "btn")}</div>
      <p>${rules[strategy].description}</p>
      <div class="stats">${stat("누적 수익률", pct(s.returnPct), color(s.returnPct))}${stat("최대 낙폭", pct(s.mdd), "down")}
      ${stat("시장 노출", fmt(s.exposure, 1) + "%")}${stat("매매 횟수", s.fills.length / 2 + "회")}</div>
      <div id="chart"></div>
      <div class="legend"><span><i></i>전략</span><span><i class="dash"></i>단순 보유</span>
      <span>${date(s.dates[0])} ~ ${date(s.dates.at(-1))} · ${s.curve.length - 1}봉</span></div>
    </section>
    <section class="card">
      <h2>변동성 플래너</h2>
      <p>최근 종가 ${formatPrice(prices.lastClose)} · ATR 14 기준<br>가격과 같은 단위의 가상 허용 손실을 입력하세요.</p>
      <form id="risk">${field("허용 손실", "budget", Math.max(1, Math.round(prices.lastClose * 0.8)), 0.000001, 1e12, "any")}
      ${field("ATR 배수", "multiple", 2, 0.1, 10, 0.1)}<output class="bars"></output></form>
      <p>손실 한도만 반영한 가정입니다. 갭과 거래비용에 따라 실제 손실은 더 클 수 있습니다.</p>
    </section>
    <section class="card panel">
    <div class="flex"><h2>동일 기간 비교</h2>${badge(bps + " bp / 편도")}</div>
    <div class="scroll"><table><thead><tr><th>전략</th><th>수익률</th><th>최대 낙폭</th><th>단순 보유 대비</th></tr></thead>
    <tbody>${Object.entries(results)
      .map(
        ([
          key,
          x,
        ]) => `<tr class="${key === strategy ? "selected" : ""}"><td>${btn("rule", ruleNames[key], key, "link")}</td>
    <td>${metric(x.returnPct)}</td><td>${pct(x.mdd)}</td><td>${fmt(x.returnPct - ref.returnPct, 2)}%p</td></tr>`,
      )
      .join("")}</tbody></table></div></section>
    <section class="card"><h2>모의 체결 내역</h2>
    <div class="log">${
      s.fills
        .slice()
        .reverse()
        .map(
          (f, i) =>
            `<div class="flex"><span>${date(f.time)}</span><b class="${f.buy ? "up" : "down"}">${f.buy ? "진입" : i === 0 && f.time === s.dates.at(-1) ? "청산" : "이탈"}</b>${formatPrice(f.price)}</div>`,
        )
        .join("") || "<p>이 구간에서 진입 신호가 없습니다.</p>"
    }</div></section>
    </div><p class="footnote">앞 150봉은 지표 준비용입니다. 구간 직전 종가의 목표 상태를 다음 시가에 반영하며 마지막 종가에 청산합니다. 편도 비용은 매매마다 차감합니다. 배당·세금 별도 반영 없음.</p>`;
  const values = (r) =>
    draw ? r.downside.map((x) => x.dd) : r.curve.map((n) => n - 100);
  plot($("#chart"), s.dates, [
    { name: "전략", values: values(s) },
    { name: "단순 보유", values: values(ref) },
  ]);
  $("#params").onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    labKey = data.get("asset");
    strategy = data.get("rule");
    period = +data.get("period");
    bps = +data.get("fee");
    lab();
  };
  const risk = $("#risk");
  risk.onsubmit = (e) => e.preventDefault();
  risk.oninput = () => {
    const out = risk.querySelector("output");
    try {
      if (!risk.checkValidity()) throw Error("입력 범위를 확인하세요.");
      const plan = sizeByLoss(
        prices.lastClose,
        prices.atr14,
        +risk.multiple.value,
        +risk.budget.value,
      );
      out.innerHTML = `<div>모의 단위 <strong>${fmt(plan.units)}개</strong></div>
       <div>무효화 가격 <strong>${formatPrice(plan.invalid)}</strong></div>
       <div>계획 손실 <strong>${formatPrice(plan.risk)}</strong></div>`;
    } catch (e) {
      out.textContent = e.message;
    }
  };
  risk.oninput();
}
function importFile() {
  sheet(
    "일봉 CSV 불러오기",
    `<p>date,open,high,low,close,volume<br>날짜는 YYYY-MM-DD, 과거부터 152~5,000개입니다. 이 파일은 전송하거나 저장하지 않습니다.</p>
    <input aria-label="일봉 CSV" id="csv" type="file" accept=".csv"><p role="alert" id="issue"></p>`,
  );
  $("#csv").onchange = async (e) => {
    const file = e.target.files[0],
      issue = $("#issue");
    if (!file) return;
    try {
      if (file.size > 1024000) throw Error("1MB 이하 파일을 사용하세요.");
      const data = parseCsv(await file.text());
      if (!issue.isConnected || !modal.open) return;
      imported = data;
      labKey = "file";
      modal.close();
      lab();
    } catch (err) {
      issue.textContent = err.message;
    }
  };
}

const statuses = {
  POSITIVE: "비용 초과",
  COST: "비용 미달",
  STALE: "시각 오류 · 오래된 호가",
  SKEW: "거래소 시차 초과",
  DEPTH: "잔량 부족",
  INPUT: "입력 범위 확인",
  OFFLINE: "수신 실패",
};
const time = (t) =>
  new Date(t).toLocaleTimeString("ko-KR", {
    hour12: false,
    timeZone: "Asia/Seoul",
  });
let live = false,
  sequence = 0,
  job,
  expire,
  mode = "cost",
  sample = scenario(mode),
  log = [],
  qty = 0.2,
  fee = 5,
  buffer = 2;
async function api(route) {
  const res = await fetch("/api/" + route, {
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw Error("응답을 받을 수 없습니다.");
  return res.json();
}
function stop() {
  sequence++;
  live = false;
  clearTimeout(job);
  clearInterval(expire);
}
function spread() {
  main.innerHTML =
    title(
      "거래소 비교",
      "현물 BTC/USDT · OKX ↔ Bybit",
      btn("replay", icon("clock") + " 수신 기록") +
        btn("live", live ? "조회 중지" : "공개 호가 연결", "", "btn primary"),
    ) +
    `<div class="card filters" id="book-form">
    ${select("scene", "합성 시나리오", { cost: "비용 미달", wide: "가격 차이 확대", stale: "오래된 호가", depth: "잔량 부족" }, mode)}
    ${field("비교 수량 (BTC)", "qty", qty, 0.00001, 100, 0.00001)}
    ${field("각 거래소 수수료 (bp)", "fee", fee, 0, 200, 0.1)}
    ${field("추가 비용 (bp)", "buffer", buffer, 0, 200, 0.1)}</div>
    <div id="quote" aria-live="polite"></div>
    <p class="footnote">두 거래소에 자산이 분산된 상황을 가정합니다. 최상단 최대 20개 호가를 소진해 두 방향 중 높은 값을 표시합니다. 체결 지연·재고 이전·출금 비용은 별도입니다. 시세는 실행 가능성을 보장하지 않습니다.</p>`;
  $("#book-form select").onchange = (e) => {
    stop();
    mode = e.target.value;
    sample = scenario(mode);
    qty = mode === "depth" ? 5 : 0.2;
    spread();
  };
  $("#book-form").oninput = (e) => {
    if (e.target.tagName !== "INPUT") return;
    [qty, fee, buffer] = [...$("#book-form input")].map((el) =>
      el.validity.valid ? +el.value : NaN,
    );
    showBooks();
  };
  if (["live", "replay", "stopped"].includes(mode)) {
    const current = new Option(
      { live: "공개 조회", replay: "기록 재생", stopped: "연결 중지" }[mode],
      mode,
      true,
      true,
    );
    current.disabled = true;
    $("#book-form select").prepend(current);
    $("#book-form select").value = mode;
  }
  showBooks();
}
function showBooks() {
  if (!$("#quote")) return;
  if (!sample) {
    $("#quote").innerHTML = live
      ? "<p>공개 호가 요청 중…</p>"
      : "<p>조회 중지</p>";
    return;
  }
  const replay = mode === "replay",
    recording = live || mode === "stopped";
  const at = recording ? Date.now() : sample.at;
  const c = compare(sample.books, at, qty, fee, buffer);
  const label = live
    ? "공개 조회 · 3초 간격"
    : replay
      ? "저장된 호가 재생"
      : recording
        ? "조회 중지 · 마지막 응답"
        : "합성 시나리오";
  const age = at - Math.min(...sample.books.map((x) => x.ts));
  $("#quote").innerHTML = `<section class="card summary">
    <div class="flex"><h2>${label}</h2>${badge(statuses[c.status], c.status === "POSITIVE")}</div>
    <p>${date(sample.at + 32400000)} ${time(sample.at)} KST · 응답 ${sample.ms}ms · ${sample.books.length}/2 수신
    ${Number.isFinite(age) ? " · 최대 지연 " + age + "ms" : ""} ${sample.missing.join(" / ")}</p>
    ${
      c.from
        ? `<div class="stats">${
            stat("호가 차이", fmt(c.top, 2) + " bp") +
            stat("잔량 영향", fmt(-c.impact, 2) + " bp") +
            stat("수수료 및 여유분", fmt(-c.fees - buffer, 2) + " bp") +
            stat("비용 차감 후", fmt(c.net, 2) + " bp", color(c.net))
          }</div>
      <p>${c.from} 매수 평균 ${fmt(c.ask, 2)} → ${c.to} 매도 평균 ${fmt(c.bid, 2)} · 모의 차액 <b>${fmt(c.pnl, 3)} USDT</b></p>`
        : "<p>계산 보류 · 양쪽에 충분한 잔량, 5초 이내 호가, 거래소 시차 1.5초 이하가 필요합니다.</p>"
    }
    </section>
    <div class="pair">${sample.books
      .map(
        (
          b,
        ) => `<section class="card panel"><div class="flex"><h2>${b.venue}</h2>
    ${time(b.ts)} KST · ${at - b.ts}ms</div><div class="scroll">
    <table><thead><tr><th>매수 잔량</th><th>매수호가</th><th>매도호가</th><th>매도 잔량</th></tr></thead>
    <tbody>${b.asks
      .slice(0, 6)
      .map(
        ([price, size], i) => `<tr>
    <td>${fmt(b.bids[i]?.[1], 5)}</td><td class="up">${fmt(b.bids[i]?.[0], 2)}</td>
    <td class="down">${fmt(price, 2)}</td><td>${fmt(size, 5)}</td></tr>`,
      )
      .join("")}</tbody></table></div></section>`,
      )
      .join("")}</div>`;
}

async function update(seq) {
  let data;
  try {
    data = await api("snapshot");
  } catch {
    data = { at: Date.now(), ms: 0, books: [], missing: ["연결 실패"] };
  }
  if (seq !== sequence || !live) return;
  sample = data;
  showBooks();
  job = setTimeout(() => update(seq), 3000);
}
function connect() {
  stop();
  live = true;
  sample = null;
  mode = "live";
  spread();
  update(sequence);
  expire = setInterval(showBooks, 1000);
}
async function replay() {
  if (live) {
    stop();
    mode = "stopped";
    spread();
  }
  sheet("공개 호가 기록", "<p>최근 기록을 확인하고 있습니다.</p>");
  try {
    log = await api("replay");
    if (!modal.open || page !== "spread") return;
    sheet(
      "공개 호가 기록",
      `<p>최근 30건 · 저장 시각 기준, 현재 비용으로 다시 계산합니다.</p>` +
        (log
          .map((x, i) =>
            btn(
              "sample",
              date(x.at + 32400000) +
                " " +
                time(x.at) +
                " · " +
                x.books.length +
                "/2 · " +
                x.ms +
                "ms",
              i,
              "ticker",
            ),
          )
          .join("") || "<p>저장된 수신 기록이 없습니다.</p>"),
    );
  } catch {
    toast("기록 조회 실패");
    modal.close();
  }
}

function download() {
  const data = [
    "symbol,quantity,average,price,value",
    ...positions().map((a) =>
      [a.id, a.qty, a.cost, a.price, a.value].join(","),
    ),
  ];
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(
    new Blob([data.join("\n")], { type: "text/csv" }),
  );
  anchor.download = "stockfolio-simulation.csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function tools() {
  document.body.classList.toggle("dark", state.dark);
  $("#tools").innerHTML =
    btn("about", "<i></i>분석 전용", "", "demo") +
    ib("search", "search", "종목 검색") +
    ib("alerts", "bell", "조건 알림 " + triggers().length + "개 충족") +
    ib("theme", state.dark ? "sun" : "moon", "테마 전환");
  $('#tools [data-do="alerts"]').classList.toggle("dot", !!triggers().length);
}
function render() {
  page = location.hash.slice(1);
  if (!["home", "lab", "spread", "markets"].includes(page)) page = "home";
  tools();
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === "#" + page) {
      a.setAttribute("aria-current", "page");
      document.title = a.textContent + " · StockFolio";
    } else a.removeAttribute("aria-current");
  });
  ({ home, lab, markets, spread })[page]();
}
function go(to) {
  if (modal.open) modal.close();
  if (page === to) render();
  else location.hash = to;
}
window.onhashchange = () => {
  if (modal.open) modal.close();
  if (live) {
    stop();
    mode = "stopped";
  }
  render();
  main.focus();
  window.scrollTo(0, 0);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && live) {
    stop();
    mode = "stopped";
    spread();
  }
});
document.addEventListener("click", async (e) => {
  const button = e.target.closest("button[data-do]");
  if (!button) return;
  const { do: action, id } = button.dataset;
  switch (action) {
    case "close":
      modal.close();
      break;
    case "mask":
      state.mask = !state.mask;
      save();
      home();
      break;
    case "theme":
      state.dark = !state.dark;
      save();
      tools();
      break;
    case "range":
      range = +id;
      home();
      break;
    case "edit":
      edit(id);
      break;
    case "download":
      if (state.mask) toast("금액 가리기를 해제하고 다시 시도하세요.");
      else download();
      break;
    case "rebalance":
      if (state.mask) toast("금액 가리기를 먼저 해제하세요.");
      else rebalance();
      break;
    case "alerts":
      alerts();
      break;
    case "remove":
      state.alerts.splice(+id, 1);
      save();
      alerts();
      tools();
      break;
    case "sort":
      ascending = sortKey === id ? !ascending : false;
      sortKey = id;
      home();
      break;
    case "detail":
      detail(id);
      break;
    case "search":
      onlyFav = false;
      search = "";
      go("markets");
      requestAnimationFrame(() => $("#search")?.focus());
      break;
    case "star":
      state.stars = state.stars.includes(id)
        ? state.stars.filter((x) => x !== id)
        : [...state.stars, id];
      save();
      marketRows();
      break;
    case "fav":
      onlyFav = !onlyFav;
      markets();
      break;
    case "lab":
      labKey = id;
      go("lab");
      break;
    case "mode":
      draw = !draw;
      lab();
      break;
    case "rule":
      strategy = id;
      lab();
      break;
    case "csv":
      importFile();
      break;
    case "btc":
      button.disabled = true;
      button.textContent = "조회 중…";
      try {
        const data = await api("candles");
        if (button.isConnected) {
          remote = data;
          labKey = "btc";
          lab();
        }
      } catch {
        button.disabled = false;
        button.textContent = "OKX 일봉 조회";
        toast("완료 일봉을 검증하지 못했습니다. 기존 데이터를 유지합니다.");
      }
      break;
    case "live":
      if (live) {
        stop();
        mode = "stopped";
        spread();
      } else connect();
      break;
    case "replay":
      replay();
      break;
    case "sample":
      mode = "replay";
      sample = log[+id];
      modal.close();
      spread();
      break;
    case "about":
      sheet(
        "데이터와 계산 기준",
        `<h3>포트폴리오 · 종목 탐색</h3>
      <p>종목과 가격, 지수 모두 예시입니다. 손익은 입력한 평균단가 대비이며 차트는 현재 수량을 고정한 가격 수익률입니다. 세금과 분배금은 제외합니다. 1개월은 21봉, 1년은 252봉 기준입니다.</p>
      <h3>전략 검증 · 거래소 비교</h3>
      <p>OKX 일봉 조회와 공개 호가 연결을 선택해야 외부 요청이 시작됩니다. 호가는 화면을 떠나면 조회를 멈추며 최근 300건이 로컬 서버에 남습니다. 1bp는 0.01%p입니다.</p>
      <h3>개인정보</h3>
      <p>모의 수량·평단·관심 종목·알림·메모는 이 브라우저에 저장됩니다. 금액 숨기기는 화면 표시용입니다. 실제 계좌 정보나 인증키를 입력하지 마세요.</p>
      ${btn("reset", "모의 설정 초기화")}`,
      );
      break;
    case "reset":
      sheet(
        "모의 설정 초기화",
        "<p>브라우저의 메모와 조건, 입력한 모의 보유 수량·평단을 초기값으로 되돌립니다. 이 작업은 취소할 수 없습니다.</p>" +
          btn("yes", "초기화 확인") +
          btn("close", "취소"),
      );
      break;
    case "yes":
      state = defaultState();
      save();
      modal.close();
      render();
      break;
  }
});
render();
