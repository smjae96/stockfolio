import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { color, date, fmt, pct, plot } from "../web/visuals.mjs";
import { STRATEGY_DEFINITIONS } from "../web/indicators.mjs";
import { simulate } from "../web/research.mjs";
import { isFreshTrade, screen } from "../web/signals.mjs";
import { quoteLabel, kr, label } from "./market.ts";
import type { Bar, History } from "./market.ts";
import {
  useDesk,
  Change,
  DecisionPanel,
  Seal,
  Icon,
  money,
  Missing,
  QuoteInfo,
} from "./ui";
import { Chart } from "./Chart";

const Spark = memo(function Spark({ bars }: { bars: Bar[] }) {
  const data = bars.slice(-21).map((b) => b.close);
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
  return (
    <svg
      className={"spark " + color(data.at(-1)! - data[0])}
      viewBox="0 0 96 30"
      aria-hidden
    >
      <path d={d + "V30H0Z"} opacity=".08" fill="currentColor" />
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
});
function Watch() {
  const { watch, quotes, history, selected, modal, title, select } = useDesk();
  return (
    <section className="card panel watch">
      <div className="flex">
        <h2>
          관심 목록 <em>{watch.length}</em>
        </h2>
        <button className="link" onClick={() => modal("edit")}>
          <Icon name="edit" size={15} /> 편집
        </button>
      </div>
      {watch.map((id) => {
        const q = quotes[id],
          bars = history[id]?.bars;
        return (
          <button
            key={id}
            className="ticker row"
            data-stock={id}
            aria-pressed={id === selected}
            onClick={() => select(id)}
          >
            <span className="name">
              <Seal id={id} name={title(id)} />
              <span>
                {title(id)}
                <small>{id}</small>
              </span>
            </span>
            {bars && bars.length > 1 && <Spark bars={bars} />}
            <span className="value">
              {money(id, q?.price)}
              <small>
                {q?.change != null && (
                  <>
                    <Change value={q.change} /> ·{" "}
                  </>
                )}
                {quoteLabel(q)}
              </small>
            </span>
          </button>
        );
      })}
      <p>차트는 최근 21거래일 일봉 기준</p>
    </section>
  );
}
export function Market({ test }: { test: boolean }) {
  const {
    selected: id,
    title,
    history,
    book,
    model,
    quotes,
    visible,
  } = useDesk();
  const h = history[id],
    q = quotes[id],
    a = model(id);
  return (
    <div className="layout">
      <section className="card instrument">
        <div className="flex">
          <div className="instrument-title" id="identity">
            <Seal id={id} name={title(id)} />
            <div>
              <h2>{title(id)}</h2>
              <small>
                {id} · {kr(id) ? "KRW" : "USD"}
              </small>
            </div>
          </div>
          <a href={test ? "#market" : "#strategy"} className="link">
            {test ? "종목 보기" : "전략 검증"} <Icon name="right" size={15} />
          </a>
        </div>
        <div id="quote">
          <div className="balance">
            {money(id, q?.price)} <Change value={q?.change} />
          </div>
          <QuoteInfo quote={q} />
        </div>
        <div id="chart">
          {test ? (
            <Backtest key={id} data={h} />
          ) : !h?.bars || h.bars.length < 2 ? (
            <Missing data={h} />
          ) : (
            <Chart
              id={id}
              bars={h.bars}
              source={h.source}
              cost={
                visible
                  ? book.positions.find((x) => x.id === id)?.cost
                  : undefined
              }
              defend={a.levels?.defend}
            />
          )}
        </div>
        {!test && (
          <div id="decision">
            <DecisionPanel id={id} model={a} />
          </div>
        )}
      </section>
      <Watch />
    </div>
  );
}
const Backtest = memo(function Backtest({ data }: { data?: History }) {
  const bars = data?.bars;
  const [rule, setRule] = useState({ key: "trendSma", days: 252, cost: 10 });
  const node = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    if (!bars || bars.length < 152) return null;
    return {
      active: simulate(bars, rule.key, rule.cost, rule.days),
      base: simulate(bars, "buyHold", rule.cost, rule.days),
    };
  }, [bars, rule]);
  useLayoutEffect(() => {
    if (node.current && results)
      plot(
        node.current,
        results.active.dates,
        [
          { name: "전략", values: results.active.curve },
          { name: "단순 보유", values: results.base.curve },
        ],
        (n: number) => pct(n - 100),
      );
  }, [results]);
  return (
    <>
      <form
        id="controls"
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (!results) return;
          const f = new FormData(e.currentTarget);
          setRule({
            key: String(f.get("strategy")),
            cost: Number(f.get("cost")),
            days: Number(f.get("days")),
          });
        }}
      >
        <label>
          전략
          <select name="strategy" defaultValue={rule.key}>
            {Object.entries(STRATEGY_DEFINITIONS)
              .filter(([key]) => key !== "buyHold")
              .map(([key, r]) => (
                <option key={key} value={key}>
                  {r.name}
                </option>
              ))}
          </select>
        </label>

        <label>
          최대 거래일
          <select name="days" defaultValue={rule.days}>
            {[63, 126, 252, 504].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          편도 비용 (bp)
          <input
            name="cost"
            type="number"
            min="0"
            max="500"
            required
            defaultValue={rule.cost}
          />
        </label>
        <button className="btn primary" disabled={!results}>
          적용
        </button>
      </form>
      <p>
        {
          STRATEGY_DEFINITIONS[rule.key as keyof typeof STRATEGY_DEFINITIONS]
            .description
        }
      </p>
      {!bars ? (
        <Missing data={data} />
      ) : !results ? (
        <div className="empty">
          검증에는 완료된 일봉 152개 이상이 필요합니다.
        </div>
      ) : (
        <>
          <div className="stats">
            {Object.entries({
              "전략 수익률": results.active.returnPct,
              "단순 보유": results.base.returnPct,
              "최대 낙폭": results.active.mdd,
            }).map(([name, n]) => (
              <div key={name}>
                <small>{name}</small>
                <strong>
                  <Change value={n} />
                </strong>
              </div>
            ))}
            <div>
              <small>모의 체결</small>
              <strong>{results.active.fills.length}회</strong>
            </div>
          </div>
          <div id="plot" ref={node} />
          <div className="legend">
            <span>
              <i />
              전략
            </span>
            <span>
              <i className="dash" />
              단순 보유
            </span>
            {date(results.active.dates[1])} –{" "}
            {date(results.active.dates.at(-1))}
          </div>
          <p className="origin">
            {data.source} · {date(bars.at(-1)!.time)} 기준 · 거래소 현지 당일
            제외
          </p>
          <p>
            전일 종가 신호 → 다음 시가 모의 체결 · 마지막 종가 청산 · 양쪽 동일
            비용. 실제 수익이 아닙니다.
          </p>
        </>
      )}
    </>
  );
});
export function Scanner() {
  const { watch, history, quotes, provider, title, select } = useDesk();
  const rows = watch
    .map((id) => {
      const h = history[id],
        q = quotes[id],
        result = screen(h?.bars, q);
      const reason =
        kr(id) && provider.virtual
          ? "모의 서버 제외"
          : !h
            ? "조회 중"
            : h.error
              ? label(h.error)
              : result.reason;
      const matches = reason
        ? []
        : [
            ...(result.breakout ? ["실시간 55일 돌파"] : []),
            ...(result.matches ?? []),
          ];
      return {
        id,
        q,
        reason,
        matches,
        x: result.x,
        confirmed: result.confirmed,
        score: reason ? -1 : matches.length,
      };
    })
    .sort((a, b) => b.score - a.score);
  return (
    <>
      <section className="card panel">
        <div className="flex" data-tour="scan">
          <h2>관심 목록에서 찾은 후보</h2>
          <span id="count">
            관심 {watch.length} · 평가 {rows.filter((r) => r.score >= 0).length}{" "}
            · 조건 일치 {rows.filter((r) => r.score > 0).length}
          </span>
        </div>
        <div className="scroll">
          <table className="scan-table">
            <thead>
              <tr>
                <th>종목 · 일봉 기준일</th>
                <th>최근 가격</th>
                <th>일치한 조건</th>
                <th>RSI 14</th>
                <th>ATR 14</th>
                <th>최근 90초 체결 · 일봉 출처</th>
              </tr>
            </thead>
            <tbody id="rows">
              {rows.map(({ id, q, x, reason, matches, confirmed }) => (
                <tr key={id}>
                  <td>
                    <button className="name" onClick={() => select(id)}>
                      <Seal id={id} name={title(id)} />
                      {title(id)} <Icon name="arrow" size={14} />
                    </button>
                    <small>
                      {id} · {x ? date(x.latestTime) : "—"}
                    </small>
                  </td>
                  <td>
                    {money(id, q?.price)}
                    <small>{quoteLabel(q)}</small>
                  </td>
                  <td data-label="일치 조건">
                    {reason ||
                      (matches.length
                        ? matches.map((m) => (
                            <span key={String(m)} className="badge ok">
                              {m}
                            </span>
                          ))
                        : "해당 없음")}
                  </td>
                  <td data-label="RSI 14">{fmt(x?.rsi14, 1)}</td>
                  <td data-label="ATR 14">
                    {x ? fmt(x.atrPercent, 2) + "%" : "—"}
                  </td>
                  <td data-label="최근 체결">
                    {reason
                      ? "평가 보류"
                      : confirmed
                        ? "직전 종가 이상"
                        : isFreshTrade(q)
                          ? "직전 종가 미만"
                          : "체결 미확인"}
                    <small>{history[id]?.source}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card guide">
        <h2>어떻게 선별하나요?</h2>
        <p>
          최근 5일 안의 완료 일봉이 있고 거래량이 양수인 종목에서, 아래 일봉
          조건 또는 실시간 돌파가 맞으면 관심 후보로 제시합니다. 일치한 조건 수
          순입니다. 증권사 추천이나 매수 지시가 아닙니다. 실시간 돌파는 최근
          90초 이내의 비지연 스트림 체결가가 직전 55일 최고가를 넘을 때만
          표시하며, 체결이 오래되면 해제합니다.
        </p>
        <div className="rules">
          <div>
            <strong>장기 상승 추세</strong>
            <p>종가와 20일선 모두 150일선을 넘었습니다.</p>
          </div>
          <div>
            <strong>55일 고가 돌파</strong>
            <p>종가가 그 전 55거래일 최고가를 넘었습니다.</p>
          </div>
          <div>
            <strong>RSI 30 회복</strong>
            <p>14일 RSI가 전일 30 미만에서 30 이상으로 올라왔습니다.</p>
          </div>
        </div>
      </section>
    </>
  );
}
