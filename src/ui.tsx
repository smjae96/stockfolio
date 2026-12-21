import { createContext, useContext, memo } from "react";
import { fmt, pct, color, paths } from "../web/visuals.mjs";
import { marks } from "../web/brands.mjs";
import { names } from "../web/fundamentals.mjs";
import { isFreshTrade } from "../web/signals.mjs";
import { clock, kr, quoteLabel, usWindow, label } from "./market.ts";
import type {
  Decision,
  Position,
  Book,
  DialogName,
  Status,
  Quote,
  History,
} from "./market.ts";

export interface Desk {
  provider: Status;
  book: Book;
  visible: boolean;
  watch: string[];
  selected: string;
  title: (id: string) => string;
  select: (id: string) => void;
  modal: (dialog: DialogName | null) => void;
  history: Record<string, History>;
  quotes: Record<string, Quote>;
  model: (id: string) => Decision;
  saveWatch: (ids: string[]) => void;
  saveBook: (items: Position[]) => void;
  reload: () => void;
}
export const Context = createContext<Desk | null>(null);
export function useDesk() {
  const desk = useContext(Context);
  if (!desk) throw Error("Missing desk");
  return desk;
}
export const catalog: Record<string, string[]> = names;
const logos: Record<string, (string | number)[]> = marks;
import { localLogo } from "../web/emblems.mjs";
const aliases: Record<string, string> = {
  KODEX: "KX",
  TIGER: "TG",
  ACE: "ACE",
  TIME: "TM",
  KoAct: "KA",
  RISE: "RS",
};
export function Icon({
  name,
  size = 18,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
export const Seal = memo(function Seal({
  id,
  name = "",
}: {
  id: string;
  name?: string;
}) {
  const asset = localLogo(id);
  if (asset)
    return (
      <span className="seal" aria-hidden>
        <img src={"/logos/" + asset + ".png"} alt="" />
      </span>
    );
  const key = catalog[id]?.[1] || aliases[name.split(" ")[0]],
    m = logos[key];
  if (!m)
    return (
      <span className="seal type" aria-hidden>
        {(key || id).slice(0, 4)}
      </span>
    );
  const [hex, d] = m.map(String);
  const light =
    parseInt(hex.slice(0, 2), 16) * 0.3 +
      parseInt(hex.slice(2, 4), 16) * 0.59 +
      parseInt(hex.slice(4), 16) * 0.11 >
    182;
  return (
    <span
      className="seal"
      style={{ background: light ? "#22252a" : undefined, color: "#" + hex }}
      aria-hidden
    >
      <svg viewBox="0 0 24 24">
        <path fill="currentColor" d={d} />
      </svg>
    </span>
  );
});
export function money(id: string, n?: number | null) {
  return n == null ? "—" : kr(id) ? fmt(n) + "원" : "$" + fmt(n, 2);
}
export function Change({ value }: { value?: number | null }) {
  return value == null ? null : <b className={color(value)}>{pct(value)}</b>;
}
export function QuoteInfo({ quote: q }: { quote?: Quote }) {
  const { modal } = useDesk();
  return (
    <div className="subline">
      <span className={"badge" + (isFreshTrade(q) ? " ok" : "")}>
        {quoteLabel(q)}
      </span>
      {q?.price && q.time ? (
        <span>
          {q.source} · {!kr(q.id) && usWindow(q.time) + " · "}
          {clock(q.time)} KST {q.basis === "snapshot" ? "조회" : ""}
        </span>
      ) : (
        <button className="link" onClick={() => modal("setup")}>
          연결 방법 보기 →
        </button>
      )}
    </div>
  );
}
export function DecisionPanel({
  id,
  model: a,
}: {
  id: string;
  model: Decision;
}) {
  const { modal } = useDesk(),
    l = a.levels;
  return (
    <>
      <div className="actionline">
        <strong className={"call " + a.kind}>{a.label}</strong>
        <small>{a.live ? "실시간 체결" : "실시간 미확인"}</small>
      </div>
      <p className="why">{a.reason}</p>
      {l && (
        <>
          <div className="levels">
            {Object.entries({
              방어선: l.defend,
              "관찰 기준": l.entry,
              "추격 경계": l.chase,
            }).map(([k, n]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{money(id, n)}</b>
              </div>
            ))}
          </div>
          <p className="reason">
            {a.why?.join(" · ")}
            <br />
            55일 고가 {money(id, l.liveHigh)} · ATR {money(id, l.atr)}
          </p>
        </>
      )}
      <button className="link" onClick={() => modal("method")}>
        계산 기준 보기 <Icon name="arrow" size={13} />
      </button>
    </>
  );
}
export function Missing({ data }: { data?: History }) {
  const { modal } = useDesk();
  return (
    <div className="empty" role="status">
      {data?.error
        ? label(data.error)
        : data?.bars
          ? "일봉이 두 개 이상 필요합니다."
          : "증권사 일봉을 불러오는 중…"}
      {data?.error && (
        <button className="btn" onClick={() => modal("setup")}>
          연결 안내
        </button>
      )}
    </div>
  );
}
