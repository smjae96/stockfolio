import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildIndicatorSnapshot } from "../web/indicators.mjs";
import { tapeChart } from "../web/tape.mjs";
import { date, fmt } from "../web/visuals.mjs";
import type { Bar } from "./market.ts";
import { kr } from "./market.ts";
import { money } from "./ui";

const styles = [
  {
    id: "candle",
    name: "일봉 차트",
    hint: "하루의 시가·고가·저가·종가를 봉 하나로 표시",
    path: "M5 4v4m0 9v3M3 8h4v9H3zM12 2v3m0 8v4M10 5h4v8h-4zM19 8v3m0 7v4m-2-11h4v7h-4z",
  },
  {
    id: "line",
    name: "종가 추이",
    hint: "거래일마다 마지막 가격인 종가를 선으로 연결",
    path: "M2 18l6-8 5 4 9-10",
  },
] as const;
const periods = [
  [21, "1개월"],
  [63, "3개월"],
  [126, "6개월"],
  [252, "1년"],
] as const;
type Style = (typeof styles)[number]["id"];
interface Props {
  id: string;
  bars: Bar[];
  source?: string;
  cost?: number;
  defend?: number;
}
export const Chart = memo(function Chart({
  id,
  bars,
  source,
  cost,
  defend,
}: Props) {
  const [kind, setKind] = useState<Style>("candle");
  const [range, setRange] = useState<number>(63);
  const node = useRef<HTMLDivElement>(null);
  const stats = useMemo(() => buildIndicatorSnapshot(bars), [bars]);
  useLayoutEffect(() => {
    const el = node.current!;
    let width = -1;
    function draw() {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      if (!stats) return;
      tapeChart(el, bars.slice(-range), stats.series.sma20.slice(-range), {
        precision: kr(id) ? 0 : 2,
        kind,
        cost,
        defend,
      });
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [id, bars, stats, range, kind, cost, defend]);
  if (!stats) return <div className="empty">일봉 검증이 필요합니다.</div>;
  return (
    <>
      <div className="flex chart-head">
        <div className="range modes" role="group" aria-label="차트 종류">
          {styles.map((s) => (
            <button
              type="button"
              key={s.id}
              data-style={s.id}
              aria-pressed={s.id === kind}
              title={s.hint}
              onClick={() => setKind(s.id)}
            >
              <svg
                viewBox="0 0 24 24"
                width="17"
                height="17"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                aria-hidden
              >
                <path d={s.path} />
              </svg>
              {s.name}
            </button>
          ))}
        </div>
        <div className="range" role="group" aria-label="조회 기간">
          {periods.map(([n, name]) => (
            <button
              key={n}
              data-range={n}
              className={n === range ? "active" : ""}
              aria-pressed={n === range}
              onClick={() => setRange(n)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div ref={node} id="tape" />
      <p className="origin">
        {source} · {date(bars.at(-1)!.time)} 기준 · 거래소 현지 당일 제외
      </p>
      <div className="stats">
        {Object.entries({
          "20일선": money(id, stats.sma20),
          "150일선": money(id, stats.sma150),
          "RSI 14": fmt(stats.rsi14, 1),
          "ATR 14": money(id, stats.atr14),
        }).map(([name, n]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
    </>
  );
});
