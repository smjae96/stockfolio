import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { positionsOf, plan } from "../web/positions.mjs";
import { request, useMarket } from "./useMarket";
import { kr, label, pages, currentPage, pageSize, valid } from "./market.ts";
import type {
  Status,
  Position,
  Book,
  DialogName,
  Decision,
  Page,
} from "./market.ts";
import { Context, money, Change, Icon, catalog } from "./ui";
import { Dialog } from "./Dialogs";
import { Market, Scanner } from "./Views";
import { Portfolio } from "./Portfolio";
import { Directory } from "./Directory";
import { Tour, firstVisit, tourSteps } from "./Tour";

const bookKey = "foliotape-book"; // preserve local data from v3
function loadWatch(p: Status): string[] {
  try {
    const list = JSON.parse(localStorage.getItem("stock-list") ?? "null");
    if (
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 12 &&
      list.every(valid)
    )
      return [...new Set(list)];
  } catch {}
  const us = ["AAPL", "NVDA", "MSFT"],
    korea = ["005930", "000660", "069500"];
  return !p.usa && p.korea
    ? korea
    : p.usa && !p.korea
      ? [...us, "SPY", "QQQ"]
      : [...us, ...korea];
}
async function loadBook(p: Status): Promise<Book> {
  try {
    if (!p.localBook)
      return {
        positions: positionsOf(
          JSON.parse(localStorage.getItem(bookKey) ?? "[]"),
        ),
      };
    const result = await request<Book>("local-book");
    const positions: Position[] = positionsOf(result.positions);
    return {
      asOf: result.asOf,
      positions: positions.map((row, i) => ({
        ...row,
        label: result.positions[i].label,
      })),
    };
  } catch {
    return { positions: [], error: true };
  }
}
function App({ initial, original }: { initial: Status; original: Book }) {
  const [provider, setProvider] = useState(initial);
  const changeFeed = useCallback(
    (feed: string) => setProvider((old) => ({ ...old, feed })),
    [],
  );
  const [route, navigate] = useState(currentPage);
  const [watch, setWatch] = useState(() => loadWatch(initial));
  const [book, setBook] = useState(original);
  const [index, paginate] = useState(0),
    [visible, show] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [selectedId, pick] = useState(watch[0]);
  const [dialog, modal] = useState<DialogName | null>(null);
  const [revision, refresh] = useState(0),
    [toast, report] = useState("");
  const [tour, guide] = useState<number | null>(() =>
    firstVisit() ? 0 : null,
  );
  const steps = tourSteps(provider, book.positions.length > 0);
  const step = tour === null ? null : steps[tour];
  // Preview real pages without adding tour steps to browser history.
  const page = step?.page ?? route;
  const returnTo = useRef<{ top: number; control: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    if (tour !== null || !returnTo.current) return;
    const { top, control } = returnTo.current;
    returnTo.current = null;
    window.scrollTo(0, top);
    control.focus({ preventScroll: true });
  }, [tour]);
  const endTour = useCallback((saved: boolean) => {
    guide(null);
    if (!returnTo.current) window.scrollTo(0, 0);
    if (!saved)
      report(
        "브라우저 저장이 차단되어 다음 실행 때 안내가 다시 표시될 수 있습니다.",
      );
  }, []);
  const [limits, setLimits] = useState({ kr: "", us: "" });
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("stock-night") === "yes";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.body.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => {
    const changed = () => {
      const p = currentPage();
      navigate(p);
      if (p === "portfolio") setFocus(null);
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => report(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const rows = book.positions.slice(index * pageSize, (index + 1) * pageSize);
  const symbols =
    page === "portfolio"
      ? rows.map((p) => p.id)
      : focus && !watch.includes(focus)
        ? [focus, ...watch]
        : watch;
  const selected = symbols.includes(selectedId)
    ? selectedId
    : (symbols[0] ?? "");
  const { states, quotes, history, loading } = useMarket(
    symbols,
    revision,
    provider,
    changeFeed,
  );
  const currency = kr(selected) ? "kr" : "us";
  const positions = new Map(book.positions.map((row) => [row.id, row]));
  function title(id: string) {
    return (
      quotes[id]?.name || positions.get(id)?.label || catalog[id]?.[0] || id
    );
  }
  function model(id: string): Decision {
    const h = history[id],
      q = quotes[id],
      issue = h?.error || q?.issue;
    return plan(h?.bars, q, positions.get(id), {
      virtual: kr(id) && provider.virtual,
      budget: Number(limits[kr(id) ? "kr" : "us"]) || null,
      issue: issue ? label(issue) : !h ? "일봉 조회 중" : null,
    });
  }
  function save(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      report("이 탭을 닫으면 변경한 내용이 사라집니다.");
    }
  }
  function saveWatch(ids: string[]) {
    if (!ids.length || ids.length > 12 || !ids.every(valid)) return;
    if (!watch.includes(ids[0]) || !ids.includes(selected)) pick(ids[0]);
    setFocus(null);
    setWatch(ids);
    save("stock-list", JSON.stringify(ids));
    modal(null);
  }
  function saveBook(positions: Position[]) {
    if (provider.localBook) return;
    save(bookKey, JSON.stringify(positions));
    setBook({ positions });
    pick(positions[0]?.id ?? "");
    paginate(0);
    show(false);
    modal(null);
  }
  const sync = useRef(0);
  async function reload() {
    if (page === "portfolio" && provider.localBook) {
      const seq = ++sync.current,
        next = await loadBook(provider);
      if (seq !== sync.current) return;
      setBook(next);
      paginate((i) =>
        Math.min(
          i,
          Math.max(0, Math.ceil(next.positions.length / pageSize) - 1),
        ),
      );
    }
    refresh((n) => n + 1);
  }
  function select(id: string) {
    pick(id);
    if (page === "portfolio") {
      if (innerWidth <= 1080)
        document.querySelector(".detail")?.scrollIntoView({ block: "start" });
      return;
    }
    if (page === "signals") location.hash = "market";
    window.scrollTo(0, 0);
  }
  function openChart() {
    setFocus(selected);
    pick(selected);
    location.hash = "market";
    window.scrollTo(0, 0);
  }
  const link = (key: "kr" | "us", name: string, enabled: boolean) => {
    const state = enabled ? states[key] || "CONNECTING" : "CONFIG";
    return (
      <button onClick={() => modal("setup")}>
        <i className={state === "SUBSCRIBED" ? "connected" : ""} />
        {name} · {label(state)}
      </button>
    );
  };
  return (
    <Context.Provider
      value={{
        book,
        watch,
        selected,
        provider,
        quotes,
        history,
        title,
        modal,
        select,
        visible,
        model,
        reload,
        saveBook,
        saveWatch,
      }}
    >
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("content")?.focus();
        }}
      >
        본문으로 이동
      </a>
      <header>
        <div className="wrap mast">
          <a className="brand" href="#market">
            <img src="/mark.svg" width="42" height="30" alt="" />
            StockFolio
          </a>
          <nav aria-label="주 메뉴">
            {(Object.keys(pages) as Page[]).map((p) => (
              <a
                key={p}
                href={"#" + p}
                aria-current={page === p ? "page" : undefined}
              >
                {pages[p]}
              </a>
            ))}
          </nav>
          <div id="tools" className="row">
            <button className="link" onClick={() => modal("setup")}>
              연결 안내
            </button>
            <button
              className="link tour-help"
              title="사용법 다시 보기"
              onClick={(e) => {
                returnTo.current = {
                  top: window.scrollY,
                  control: e.currentTarget,
                };
                guide(0);
              }}
            >
              사용법
            </button>
            <button
              className="ib"
              aria-label="화면 테마 전환"
              onClick={() => {
                save("stock-night", dark ? "no" : "yes");
                setDark(!dark);
              }}
            >
              <Icon name={dark ? "sun" : "moon"} />
            </button>
          </div>
        </div>
      </header>
      <div id="strip" aria-label="관심 시세">
        <div className="wrap rail">
          {symbols.map((id) => (
            <button key={id} onClick={() => select(id)}>
              {id} <span>{money(id, quotes[id]?.price)}</span>{" "}
              <Change value={quotes[id]?.change} />
            </button>
          ))}
        </div>
      </div>
      <main className="wrap" tabIndex={-1} id="content">
        <div className="heading">
          <div className="area">
            <h1>{pages[page]}</h1>
            <div id="connection">
              {link(
                "kr",
                provider.virtual ? "키움 모의" : "키움 KRX",
                provider.korea,
              )}
              {link(
                "us",
                "Alpaca " + provider.feed.toUpperCase(),
                provider.usa,
              )}
            </div>
          </div>
          <div className="row">
            <button
              className="btn"
              id="reload"
              disabled={loading}
              onClick={reload}
            >
              {loading ? "불러오는 중" : "새로고침"}
            </button>
            {page !== "portfolio" && (
              <button
                data-tour="add"
                className="btn primary"
                onClick={() => modal("edit")}
              >
                <Icon name="plus" />
                종목 추가
              </button>
            )}
          </div>
        </div>

        <div id="workspace">
          {!provider.korea && !provider.usa && page !== "market" && (
            <section className="welcome card">
              <h2>먼저 내 증권사를 연결하세요</h2>
              <p>
                터미널에서 실행을 중지한 뒤 <code>npm run connect</code>를
                실행하세요. 사용하지 않는 증권사는 Enter로 건너뜁니다. 키를
                저장하지 않습니다.
              </p>
              <button className="btn primary" onClick={() => modal("setup")}>
                연결 방법 보기
              </button>
            </section>
          )}
          {page === "portfolio" ? (
            <Portfolio
              rows={rows}
              index={index}
              paginate={(i) => {
                paginate(i);
                pick(book.positions[i * pageSize].id);
              }}
              toggle={() => show(!visible)}
              openChart={openChart}
              limit={limits[currency]}
              changeLimit={(s) =>
                setLimits((old) => ({ ...old, [currency]: s }))
              }
            />
          ) : page === "signals" ? (
            <Scanner />
          ) : page === "market" && !provider.korea && !provider.usa ? (
            <Directory />
          ) : (
            <Market test={page === "strategy"} />
          )}
        </div>
      </main>
      {dialog && <Dialog name={dialog} />}
      {step && tour !== null && (
        <Tour
          step={step}
          index={tour}
          count={steps.length}
          move={guide}
          paused={!!dialog}
          close={endTour}
        />
      )}
      <aside id="toast" role="status">
        {toast}
      </aside>
      <footer className="wrap">
        <span>StockFolio　/　Equity Research</span>
        <span>시세 조회 전용 · 주문 및 계좌 접근 없음</span>
      </footer>
    </Context.Provider>
  );
}
const root = createRoot(document.getElementById("app")!);
async function start() {
  try {
    const provider = await request<Status>("status");
    root.render(<App initial={provider} original={await loadBook(provider)} />);
  } catch {
    root.render(
      <main className="empty" role="alert">
        연결할 수 없습니다. 서버 실행 상태를 확인하세요.{" "}
        <button className="btn" onClick={start}>
          다시 시도
        </button>
      </main>,
    );
  }
}
void start();
