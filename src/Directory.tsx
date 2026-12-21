import { useState } from "react";
import { catalog, useDesk, Icon, Seal } from "./ui";
import { kr, valid } from "./market.ts";
// Stable editorial order; never rank unconnected stocks by invented activity.
const leads =
  "005930 000660 NVDA AAPL MSFT TSM 005380 035420 TSLA MU AMZN 035720 000270 066570 068270 105560 051910 003490 017670 ASML GOOGL META AVGO AMD".split(
    " ",
  );
const symbols = [
  ...new Set([...leads.filter((id) => catalog[id]), ...Object.keys(catalog)]),
];
const filters = ["전체", "국내", "미국", "관심 목록"] as const;
export function Directory() {
  const { title, watch, saveWatch, modal } = useDesk();
  const [query, setQuery] = useState("");
  const [filter, apply] = useState<string>("전체");
  const [count, show] = useState(16);
  const key = query
    .trim()
    .toUpperCase()
    .replace(/\.(KS|KQ)$/, "");
  const list = Array.from(
    new Set([...(valid(key) ? [key] : []), ...symbols, ...watch]),
  ).filter((id) => {
    if (
      (filter === "국내" && !kr(id)) ||
      (filter === "미국" && kr(id)) ||
      (filter === "관심 목록" && !watch.includes(id))
    )
      return false;
    return id.includes(key) || title(id).toUpperCase().includes(key);
  });
  return (
    <section className="directory">
      <div className="dir-intro">
        <div>
          <h2>관심 종목부터 골라보세요.</h2>
          <p>가격과 차트는 증권사를 연결하면 표시됩니다.</p>
        </div>
        <button className="btn primary" onClick={() => modal("setup")}>
          시세 연결 방법 <Icon name="right" size={16} />
        </button>
      </div>

      <div className="finder">
        <div className="range">
          {filters.map((s) => (
            <button
              key={s}
              className={s === filter ? "active" : ""}
              aria-pressed={s === filter}
              onClick={() => {
                apply(s);
                show(16);
              }}
            >
              {s}
              {s === "관심 목록" && " " + watch.length + "/12"}
            </button>
          ))}
        </div>
        <label>
          <Icon name="search" />
          <input
            type="search"
            aria-label="종목 검색"
            placeholder="회사명 또는 종목 코드 검색"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              show(16);
            }}
          />
        </label>
      </div>
      <div className="directory-grid">
        {list.slice(0, count).map((id) => {
          const on = watch.includes(id);
          return (
            <button
              key={id}
              aria-pressed={on}
              disabled={on ? watch.length === 1 : watch.length >= 12}
              onClick={() =>
                saveWatch(on ? watch.filter((v) => v !== id) : [id, ...watch])
              }
            >
              <Seal id={id} name={title(id)} />
              <span>
                {title(id)}
                <small>
                  {id} · {kr(id) ? "KRW" : "USD"}
                </small>
              </span>
              <Icon name="star" />
            </button>
          );
        })}
      </div>
      <div className="flex dir-more">
        <small role="status">
          {watch.length === 12
            ? "관심 종목이 가득 찼습니다. 별을 눌러 해제하세요."
            : list.length
              ? "별을 눌러 관심 목록에 추가하거나 해제하세요."
              : "이름 또는 종목 코드를 확인하세요."}
        </small>
        {list.length > count && (
          <button className="link" onClick={() => show(count + 24)}>
            더 보기 <Icon name="plus" size={15} />
          </button>
        )}
      </div>
    </section>
  );
}
