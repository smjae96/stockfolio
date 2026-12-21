import { fmt, date } from "./visuals.mjs";

// The last candle always represents a completed session. Quotes never mutate OHLCV.
export function tapeChart(host, bars, sma, { cost, defend, precision, kind }) {
  const w = Math.max(host.clientWidth, 280),
    h = w < 530 ? 258 : 322,
    label = precision ? 72 : 70,
    rw = w - label,
    top = 18,
    bottom = h - 65;
  const count = bars.length,
    pitch = rw / count,
    x = (i) => pitch * (i + 0.5);
  const prices = bars
    .flatMap((b) => [b.high, b.low])
    .concat(sma.filter(Number.isFinite));
  let max = Math.max(...prices),
    min = Math.min(...prices);
  const spread = Math.max(max - min, max * 0.015, 0.01);
  let lines = [
    [cost, "평단", "var(--ink)"],
    [defend, "방어", "var(--alert)"],
  ].filter(([v]) => Number.isFinite(v));
  const inRange = lines.filter(
    ([v]) => v >= min - spread * 0.32 && v <= max + spread * 0.32,
  );
  min = Math.min(min, ...inRange.map((a) => a[0])) - spread * 0.08;
  max = Math.max(max, ...inRange.map((a) => a[0])) + spread * 0.08;
  const y = (v) => top + ((max - v) / (max - min)) * (bottom - top);
  const maxVol = Math.max(1, ...bars.map((b) => b.volume));
  const path = (values) =>
    values
      .map((v, i) =>
        !Number.isFinite(v)
          ? ""
          : (i && Number.isFinite(values[i - 1]) ? "L" : "M") +
            x(i).toFixed(2) +
            "," +
            y(v).toFixed(2),
      )
      .join(" ");
  let svg = "";
  for (let i = 0; i < 5; i++) {
    const val = max - ((max - min) * i) / 4;
    svg += `<path d="M0 ${y(val)}H${rw}" stroke="var(--line)" stroke-dasharray="2 3"/><text x="${w - 1}" y="${y(val) + 4}" text-anchor="end">${fmt(val, precision)}</text>`;
  }
  let stride = Math.ceil(count / (w > 540 ? 6 : 3));
  for (let i = 0; i < count; i++) {
    const b = bars[i],
      col = b.close >= b.open ? "var(--up)" : "var(--down)";
    const width = Math.max(0.8, pitch * 0.64),
      left = x(i) - width / 2;
    if (i % stride === 0 && x(i) < rw - 44)
      svg += `<text x="${x(i)}" y="${h - 2}">${date(b.time).slice(2).replaceAll("-", ".")}</text>`;
    svg += `<rect x="${left}" width="${width}" y="${h - 24 - (b.volume / maxVol) * 32}" height="${(b.volume / maxVol) * 32}" fill="${col}" opacity=".32"/>`;
    if (kind !== "line")
      svg += `<path d="M${x(i)} ${y(b.high)}V${y(b.low)}" stroke="${col}" stroke-width="${Math.min(1.2, width)}"/><rect x="${left}" y="${y(Math.max(b.open, b.close))}" width="${width}" height="${Math.max(1, Math.abs(y(b.close) - y(b.open)))}" fill="${col}"/>`;
  }
  if (kind === "line")
    svg += `<path d="${path(bars.map((b) => b.close))}" stroke="var(--ink)" stroke-width="2" fill="none" />`;
  svg += `<path d="${path(sma)}" stroke="var(--ma)" stroke-width="1.6" fill="none"/>`;
  for (const [v, , col] of inRange)
    svg += `<path d="M0 ${y(v)}H${rw}" stroke="${col}" stroke-width="1.3" stroke-dasharray="5 3"/>`;

  host.innerHTML = `<div class="quote-legend"></div><svg viewBox="0 0 ${w} ${h}" class="chart-svg" tabindex="0" role="img" aria-label="${kind === "line" ? "종가 추이" : "일봉 차트"}와 거래량. 좌우 화살표로 날짜 이동">${svg}<path class="cursor" stroke="var(--muted)" stroke-dasharray="3 2" d="M0 0V${h - 20}"/></svg><div class="legend"><span>거래량</span><span class="ma">20일선</span>${lines.map(([v, t, c]) => `<span style="color:${c}">┄ ${t} ${fmt(v, precision)}${inRange.some((a) => a[0] === v) ? "" : " (범위 밖)"}</span>`).join("")}</div>`;
  let idx = count - 1;
  const move = (i) => {
    idx = Math.max(0, Math.min(count - 1, i));
    const b = bars[idx];
    host
      .querySelector(".cursor")
      .setAttribute("transform", `translate(${x(idx)} 0)`);
    host.firstChild.innerHTML = `<b>${date(b.time)}</b>${Object.entries(
      kind === "line"
        ? { 종가: b.close }
        : { 시가: b.open, 고가: b.high, 저가: b.low, 종가: b.close },
    )
      .map(([k, n]) => `<span>${k} <b>${fmt(n, precision)}</b></span>`)
      .join("")}<span>거래량 <b>${fmt(b.volume)}</b></span>`;
  };
  move(idx);
  const el = host.querySelector("svg");
  el.onpointermove = (e) =>
    move(
      Math.floor(
        (((e.clientX - el.getBoundingClientRect().left) /
          el.getBoundingClientRect().width) *
          w) /
          pitch,
      ),
    );
  el.onpointerdown = el.onpointermove;
  el.onpointerleave = (event) => {
    if (event.pointerType === "mouse") move(count - 1);
  }
  el.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      move(idx + (e.key === "ArrowLeft" ? -1 : 1));
    }
  };
}
