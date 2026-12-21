export type Page = "market" | "signals" | "portfolio" | "strategy";
export type DialogName = "setup" | "method" | "edit" | "book";
export type Status = {
  korea: boolean;
  usa: boolean;
  virtual: boolean;
  localBook: boolean;
  feed: string;
};
export type Position = {
  id: string;
  shares: number;
  cost: number;
  label?: string;
};
export type Book = {
  positions: Position[];
  asOf?: number | null;
  error?: boolean;
};
export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export type History = { bars?: Bar[]; source?: string; error?: string };
export type Quote = {
  id: string;
  price: number | null;
  time?: number;
  source?: string;
  previous?: number | null;
  change?: number | null;
  name?: string;
  issue?: string;
  stream?: boolean;
  delayed?: boolean;
  basis?: "snapshot" | "trade" | "midpoint";
};
export type FeedEvent = {
  market: "kr" | "us";
  state?: string;
  feed?: string;
  quote?: Quote;
};
export type Decision = {
  kind: string;
  label: string;
  reason: string;
  live: boolean;
  why?: string[];
  price?: number;
  risk?: number | null;
  capacity?: number;
  pnl?: number | null;
  costReturn?: number | null;
  levels: null | {
    defend: number;
    entry: number;
    chase: number;
    liveHigh: number;
    atr: number;
  };
};
export const kr = (id: string) => /^\d/.test(id);
export const valid = (id: unknown): id is string =>
  typeof id === "string" &&
  /^(?:\d[A-Z0-9]{5}|[A-Z]{1,5}(?:\.[A-Z])?)$/.test(id);
export const pageSize = 24;
export const pages = {
  market: "시세",
  portfolio: "내 포트폴리오",
  signals: "종목 스캔",
  strategy: "전략 검증",
};
export function currentPage(): Page {
  const key = location.hash.slice(1);
  return Object.hasOwn(pages, key) ? (key as Page) : "market";
}
const labels: Record<string, string> = {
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
export const label = (key?: string) => labels[key ?? ""] || "조회 불가";
export const clock = (t: number) =>
  new Date(t).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
const nyClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});
// Classify the timestamp, not the viewer's current time. This isn't a market calendar.
export function usWindow(time: number) {
  const local = nyClock.format(time);
  if (local < "04:00" || local >= "20:00") return "야간";
  if (local < "09:30") return "프리마켓";
  return local < "16:00" ? "정규 시간대" : "애프터마켓";
}
export function quoteLabel(q?: Quote, now = Date.now()) {
  if (!q?.price || !q.time) return q ? label(q.issue) : "조회 중";
  if (q.basis === "snapshot") return "현재가 조회";
  const age = now - q.time;
  if (age < 0) return "시각 확인 필요";
  if (q.basis === "midpoint")
    return age >= 90000 ? "이전 호가 중간값" : "호가 중간값";
  if (q.delayed) return "지연 체결";
  if (age >= 90000) return "이전 체결";
  return q.stream && q.basis === "trade" && !q.source?.includes("모의")
    ? "실시간 체결"
    : "최근 체결";
}
export function mergeQuote(prev: Quote | undefined, q: Quote): Quote {
  if (!q.price || !q.time) return prev?.price ? prev : q;
  const previous = q.previous ?? prev?.previous;
  const base =
    prev?.price &&
    prev.time &&
    (prev.time > q.time ||
      (prev.time === q.time && prev.stream) ||
      (q.basis === "snapshot" && prev.stream && Date.now() - prev.time < 90000))
      ? prev
      : q;
  return {
    ...base,
    previous,
    name: q.name || prev?.name,
    change:
      base.change ??
      (previous && base.price ? (base.price / previous - 1) * 100 : null),
  };
}
