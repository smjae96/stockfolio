export const paths = {
  search: "M16 16l5 5 M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0",
  eye: "M2 12Q12 -4 22 12Q12 28 2 12 M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
  hide: "M3 3l18 18 M5 6Q3 8 2 12q6 9 14 6 M9 5q7-2 13 7l-3 4 M10 10a3 3 0 0 0 4 4",
  plus: "M5 12h14M12 5v14",
  close: "M6 6l12 12M18 6 6 18",
  bell: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20q2 2 4 0 M12 2v1",
  right: "M5 12h14 M13 6l6 6-6 6",
  arrow: "M9 6l6 6-6 6",
  download: "M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5",
  info: "M12 10v6 M12 7v.1 M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0",
  star: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  clock: "M12 7v5l3 2 M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0",
  moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11z",
  sun: "M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  edit: "M4 16 16 4l4 4-12 12H4z M14 6l4 4",
  sort: "M8 19V5L4 9M16 5v14l4-4",
};
export const icon = (k, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
export const fmt = (n, places = 0) =>
  n == null
    ? "—"
    : (Math.abs(n) < 0.5 * 10 ** -places ? 0 : n).toLocaleString("ko-KR", {
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      });
export const sign = (n) => (n > 0 ? "+" : "");
export const pct = (n) => sign(n) + fmt(n, 2) + "%";
export const color = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
export const date = (t) => new Date(t).toISOString().slice(0, 10);
export const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function spark(data) {
  const low = Math.min(...data),
    height = Math.max(...data) - low || 1;
  const d = data
    .map(
      (n, i) =>
        (i ? "L" : "M") +
        ((i * 96) / (data.length - 1)).toFixed(1) +
        " " +
        (27 - (24 * (n - low)) / height).toFixed(1),
    )
    .join("");
  return `<svg class="spark ${color(data.at(-1) - data[0])}" viewBox="0 0 96 30" aria-hidden="true">
    <path d="${d}V30H0Z" opacity=".08" fill="currentColor"/>
    <path d="${d}" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" fill="none"/></svg>`;
}

export function plot(el, dates, lines, format = pct) {
  const last = dates.length - 1;
  if (!last) return;
  const numbers = lines.flatMap((l) => l.values),
    low = Math.min(...numbers),
    high = Math.max(...numbers);
  const step = (high - low || 1) / 4;
  const x = (i) => (i * 990) / last + 4,
    y = (v) => 199 - ((v - low) * 45) / step;
  const path = (values) =>
    values
      .map((v, i) => (i ? "L" : "M") + x(i).toFixed(2) + " " + y(v).toFixed(2))
      .join("");
  const [first, second] = lines;
  el.innerHTML = `<div class="graph" tabindex="0" role="slider" aria-label="일자별 비교, 좌우 화살표로 이동" aria-valuemin="0" aria-valuemax="${last}" aria-valuenow="${last}">
    ${[0, 1, 2, 3, 4].map((i) => `<div class="gridline" style="top:${y(low + step * i) / 2.12}%"><span>${format(low + step * i)}</span></div>`).join("")}
    <svg viewBox="0 0 1000 212" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#04b995" stop-opacity=".23"/><stop offset="1" stop-color="#04b995" stop-opacity=".01"/></linearGradient></defs>
      <path d="${path(first.values)}V212H4Z" fill="url(#shade)"/>
      ${second ? `<path d="${path(second.values)}" fill="none" stroke="var(--compare)" stroke-dasharray="4 5" stroke-width="1.6"/>` : ""}
      <path d="${path(first.values)}" fill="none" stroke="var(--green)" stroke-width="2.4" stroke-linejoin="round"/>
    </svg>
    <b class="end" style="top:${y(first.values[last]) / 2.12}%"></b>
    <div class="axis">${[0, 0.25, 0.5, 0.75, 1]
      .map(
        (f) =>
          `<span>${date(dates[Math.round(f * last)])
            .slice(5)
            .replace("-", ".")}</span>`,
      )
      .join("")}</div>
    <i hidden></i><output hidden></output></div>`;
  const graph = el.firstChild,
    tip = graph.querySelector("output"),
    line = graph.querySelector("i");
  let i = last;
  function show(index) {
    i = Math.max(0, Math.min(last, index));
    line.hidden = tip.hidden = false;
    line.style.left = x(i) / 10 + "%";
    tip.style.left =
      Math.min(
        graph.clientWidth - 155,
        Math.max(
          0,
          (x(i) * graph.clientWidth) / 1000 + (i > last / 2 ? -158 : 9),
        ),
      ) + "px";
    tip.innerHTML =
      date(dates[i]) +
      lines
        .map((l) => `<span>${l.name} <b>${format(l.values[i])}</b></span>`)
        .join("");
    graph.setAttribute("aria-valuenow", i);
    graph.setAttribute("aria-valuetext", tip.innerText);
  }
  graph.onpointermove = (e) =>
    show(
      Math.round(
        ((e.clientX - graph.getBoundingClientRect().left) * last) /
          graph.clientWidth,
      ),
    );
  graph.onpointerdown = graph.onpointermove;
  graph.onblur = () => (line.hidden = tip.hidden = true);
  graph.onpointerleave = (event) => {
    if (event.pointerType === "mouse") line.hidden = tip.hidden = true;
  };
  graph.onfocus = () => show(i);
  graph.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      show({ ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }[e.key]);
    }
  };
}

export function ring(segments, label, caption) {
  let start = 0;
  return `<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true">${segments
    .map(({ weight, color }) => {
      const arc = `<circle cx="60" cy="60" r="49" pathLength="100" fill="none" stroke="${color}" stroke-width="15" stroke-dasharray="${Math.max(0.01, weight - 0.7)} 100" stroke-dashoffset="${-start}"/>`;
      start += weight;
      return arc;
    })
    .join(
      "",
    )}</svg><div><small>${caption}</small><strong>${label}</strong></div></div>`;
}
