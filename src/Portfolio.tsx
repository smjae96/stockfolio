import { useState } from "react";
import { color, date, fmt } from "../web/visuals.mjs";
import { scenario, concentration, related } from "../web/positions.mjs";
import { clock, kr, pageSize, quoteLabel } from "./market.ts";
import type { Position, Decision } from "./market.ts";
import {
  useDesk,
  money,
  DecisionPanel,
  Change,
  Icon,
  QuoteInfo,
  Seal,
} from "./ui";

interface Props {
  rows: Position[];
  index: number;
  toggle: () => void;
  paginate: (n: number) => void;
  openChart: () => void;
  limit: string;
  changeLimit: (s: string) => void;
}
function Scenario({
  row,
  a,
  limit,
  changeLimit,
}: Pick<Props, "limit" | "changeLimit"> & { row: Position; a: Decision }) {
  const [value, set] = useState("0");
  const { id } = row;
  const sim = scenario(row, a, value === "" ? NaN : Number(value));
  return (
    <form id="sandbox" onSubmit={(e) => e.preventDefault()}>
      <label>
        수량 변화 (매도 − / 매수 +)
        <input
          id="delta"
          type="number"
          min={-row.shares}
          max="1000000000"
          step="1"
          value={value}
          required
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <label>
        종목당 하락 위험 한도 ({kr(id) ? "원" : "USD"})
        <input
          id="limit"
          type="number"
          min="0"
          step="any"
          placeholder="선택 입력"
          value={limit}
          onChange={(e) => changeLimit(e.target.value)}
        />
      </label>
      <div id="scenario" aria-live="polite">
        {!a.live ? (
          "실시간 체결을 확인한 뒤 수량을 비교합니다."
        ) : !sim ? (
          "보유 수량 이내의 정수만 입력하세요."
        ) : (
          <>
            <small>모의 변경 · 실제 매매 아님</small>
            {Object.entries({
              "변경 후 수량": fmt(sim.shares) + "주",
              "변경 후 평단": money(id, sim.cost),
              "매매 금액 (매수 +)": money(id, sim.flow),
              "매도분 손익": money(id, sim.realized),
              "방어선까지 노출":
                money(id, a.risk) + " → " + money(id, sim.risk),
              "2 ATR 하락 가정": money(id, -sim.stress),
              ...(a.capacity != null
                ? { "위험 한도 내 추가": fmt(a.capacity) + "주" }
                : {}),
            }).map(([k, v]) => (
              <div key={k} className="flex">
                <span>{k}</span>
                <b>{v}</b>
              </div>
            ))}
            <p>수수료·세금·환전·갭 제외. 최대 손실이나 체결 보장이 아닙니다.</p>
          </>
        )}
      </div>
    </form>
  );
}

export function Portfolio({
  rows,
  index,
  paginate,
  toggle,
  openChart,
  limit,
  changeLimit,
}: Props) {
  const {
    book,
    quotes,
    selected,
    history,
    provider,
    visible,
    modal,
    title,
    select,
    model,
  } = useDesk();
  const results = rows.map((row) => ({ ...row, a: model(row.id) }));
  const row = results.find((r) => r.id === selected);
  const n = results.filter((r) => r.a.live).length;
  const local = provider.localBook,
    size = book.positions.length;
  const mix = row && concentration(book.positions, selected);
  const bars = history[selected]?.bars;
  const pairs = results
    .flatMap((other) => {
      if (
        !bars ||
        !row?.a.levels ||
        !other.a.levels ||
        other.id === selected ||
        kr(other.id) !== kr(selected)
      )
        return [];
      const series = history[other.id]?.bars;
      const pair = series && related(bars, series);
      return pair ? [{ ...pair, id: other.id }] : [];
    })
    .sort((x, y) => y.r - x.r);
  const best = pairs[0],
    quote = quotes[selected];
  return (
    <section className="book">
      <div className="bookhead flex">
        <span>
          {book.error
            ? "보유 목록 읽기 실패"
            : local
              ? "원앱 저장본 · " +
                (book.asOf ? clock(book.asOf) + " KST" : "시점 미확인")
              : "이 브라우저에만 저장"}
          {" · "}
          <b>{size}종목</b>
        </span>
        <div className="row">
          <button
            data-tour="privacy"
            className="link"
            onClick={toggle}
            aria-pressed={visible}
          >
            <Icon name={visible ? "hide" : "eye"} size={16} />{" "}
            {visible ? "금액 가리기" : "수량·금액 표시"}
          </button>
          <button
            data-tour="book"
            onClick={() => modal("book")}
            className="btn"
          >
            {local ? "보유 연동" : "보유 편집"}
          </button>
        </div>
      </div>
      {!row ? (
        <div className="empty">
          <h2>
            {book.error ? "보유 목록 확인 필요" : "아직 보유 종목이 없습니다"}
          </h2>
          <p>
            {local
              ? "기존 앱에서 수량과 평단을 확인해 주세요."
              : "직접 입력하거나 CSV를 선택하세요. 증권계좌를 조회하지 않습니다."}
          </p>
          <button className="btn primary" onClick={() => modal("book")}>
            {local ? "연동 확인" : "보유 종목 입력"}
          </button>
        </div>
      ) : (
        <>
          <div className="flex summary" id="coverage">
            <span>
              현재 {rows.length}종목 · 실시간 평가 {n} · 판단 대기{" "}
              {rows.length - n}
            </span>
            <small>
              {visible
                ? "기준가 : 실시간 체결 또는 직전 종가"
                : "수량·손익 숨김"}{" "}
              · 자동주문 없음
            </small>
          </div>
          <div className="portfolio">
            <section>
              <div className="scroll">
                <table className="positions">
                  <thead>
                    <tr>
                      <th>종목</th>
                      <th>수량 · 평단</th>
                      <th>기준가</th>
                      <th>평가손익</th>
                      <th>전략 판단</th>
                    </tr>
                  </thead>
                  <tbody id="positions">
                    {results.map(({ id, shares, cost, a }) => (
                      <tr
                        key={id}
                        className={id === selected ? "selected" : ""}
                        data-select={id}
                        onClick={() => select(id)}
                      >
                        <td>
                          <button
                            className="name"
                            aria-pressed={id === selected}
                            data-stock={id}
                          >
                            <Seal id={id} name={title(id)} />
                            <span>
                              {title(id)}
                              <small>{id}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          {visible ? fmt(shares) + "주" : "•••"}
                          <small>{visible ? money(id, cost) : "—"}</small>
                        </td>
                        <td>
                          {money(id, a.price)}
                          <small>
                            {a.live
                              ? "실시간"
                              : a.price
                                ? a.label === "급변 확인"
                                  ? "급변 확인"
                                  : "직전 종가"
                                : "미확인"}
                          </small>
                        </td>
                        <td>
                          {visible && a.pnl != null ? (
                            <>
                              <b className={color(a.pnl)}>{money(id, a.pnl)}</b>
                              <small>
                                <Change value={a.costReturn} />
                              </small>
                            </>
                          ) : visible ? (
                            "—"
                          ) : (
                            "•••"
                          )}
                        </td>
                        <td>
                          <span className={"call " + a.kind}>{a.label}</span>
                          <small>
                            {!a.levels ? a.reason : quoteLabel(quotes[id])}
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {size > pageSize && (
                <div className="pages">
                  {Array.from(
                    { length: Math.ceil(size / pageSize) },
                    (_, i) => (
                      <button
                        className="btn"
                        key={i}
                        onClick={() => paginate(i)}
                        aria-pressed={i === index}
                      >
                        {i + 1}쪽
                      </button>
                    ),
                  )}
                  <small>한 번에 {pageSize}종목씩 조회합니다.</small>
                </div>
              )}
            </section>

            <aside className="detail">
              <div className="instrument-title">
                <Seal id={selected} name={title(selected)} />
                <div>
                  <h2>{title(selected)}</h2>
                  <small>{selected}</small>
                </div>
                <button className="link" onClick={openChart}>
                  차트 ↗
                </button>
              </div>
              <div className="mixbar">
                {visible && mix && (
                  <>
                    <b>
                      {kr(selected) ? "원화" : "달러"} 매입원가 비중　
                      {fmt(100 * mix.weight, 1)}%
                    </b>
                    <div>
                      <i style={{ width: mix.weight * 100 + "%" }} />
                    </div>
                    <small>
                      동일 통화 {mix.count}종 · 유효 종목 수{" "}
                      {fmt(mix.effective, 1)}
                    </small>
                  </>
                )}
                <small>
                  {best
                    ? "가장 높은 상관 · " +
                      best.id +
                      " " +
                      fmt(best.r, 2) +
                      " (" +
                      best.n +
                      "일) · " +
                      pairs.length +
                      "종 비교"
                    : "같은 통화의 공통 일봉 30쌍 이상에서 상관 비교"}
                </small>
              </div>
              <div id="decision">
                <div className="detail-price">
                  {money(selected, quote?.price)}{" "}
                  <Change value={quote?.change} />
                </div>
                <QuoteInfo quote={quote} />
                <small>
                  일봉 {bars?.length ? date(bars.at(-1)!.time) : "—"}
                </small>
                <DecisionPanel id={selected} model={row.a} />
              </div>
              {visible && (
                <Scenario
                  key={selected}
                  row={row}
                  a={row.a}
                  limit={limit}
                  changeLimit={changeLimit}
                />
              )}
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
