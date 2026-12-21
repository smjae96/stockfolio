import { useEffect, useLayoutEffect, useRef } from "react";
import type { Page, Status } from "./market.ts";
import { Icon } from "./ui";
import { spotlight } from "./spotlight";

const key = "stockfolio:tour";
export function firstVisit() {
  try {
    return localStorage.getItem(key) !== "seen";
  } catch {
    // Help stays available even when the browser blocks persistent storage.
    return false;
  }
}

type Step = {
  page: Page;
  target: string;
  title: string;
  body: string;
};

export function tourSteps(provider: Status, hasPositions: boolean): Step[] {
  const connected = provider.usa || provider.korea;
  const steps: Step[] = [
    {
      page: "market",
      target: '[data-tour="add"]',
      title: "관심 종목을 추가하세요",
      body: "강조된 ‘종목 추가’를 눌러 회사명이나 종목 코드를 검색해 보세요. 국내와 미국 종목을 합쳐 12개까지 담을 수 있어요.",
    },
    {
      page: "market",
      target: "#connection",
      title: "시세 연결 상태를 확인하세요",
      body: connected
        ? "‘구독 중’은 시세를 받을 준비가 됐다는 뜻이에요. 증권사 이름을 누르면 연결 방법을 다시 확인할 수 있어요."
        : "키움은 국내 주식, Alpaca는 미국 주식을 담당해요. 증권사 이름을 눌러 연결 방법을 보거나 키 없이 계속 둘러보세요.",
    },
    connected
      ? {
          page: "market",
          target: "#quote",
          title: "가격과 체결 시각을 함께 보세요",
          body: "가격 아래에서 시세 출처와 시간을 확인하세요. ‘실시간 체결’과 달리 호가 중간값은 실제 거래된 가격이 아니에요.",
        }
      : {
          page: "market",
          target: ".finder label",
          title: "종목 이름으로 찾아보세요",
          body: "여기에 ‘하이닉스’나 ‘NVDA’를 입력하면 아래 목록이 좁혀져요. 안내를 마친 뒤 별을 눌러 관심 목록을 바꿀 수 있어요.",
        },
    {
      page: "portfolio",
      target: '[data-tour="book"]',
      title: provider.localBook
        ? "연동된 보유 목록을 확인하세요"
        : "보유 종목을 입력하세요",
      body: provider.localBook
        ? "‘보유 연동’에서 저장된 목록을 다시 읽을 수 있어요. 원본 수량과 평단은 수정하지 않아요."
        : "‘보유 편집’에서 코드, 수량, 평단을 직접 쓰거나 파일을 불러오세요. 저장하면 이 브라우저의 기존 목록 전체를 바꿔요.",
    },
  ];
  if (hasPositions) {
    steps.push({
      page: "portfolio",
      target: '[data-tour="privacy"]',
      title: "필요할 때만 금액을 표시하세요",
      body: "수량과 평단을 직접 표시하면 아래에서 추가 매수와 축소를 비교할 수 있어요. 다시 누르면 금액을 숨깁니다.",
    });
  }
  steps.push(
    {
      page: "signals",
      target: '[data-tour="scan"]',
      title: "어떤 종목이 조건에 맞았을까요?",
      body: "관심 종목 중 평가한 수와 조건에 맞은 수를 구분해요. 시세가 부족해 평가를 보류한 종목은 아래 표에서 이유를 확인하세요.",
    },
    {
      page: "strategy",
      target: "#controls",
      title: "단순 보유와 비교해 보세요",
      body: "전략과 기간, 편도 비용을 정한 뒤 ‘적용’을 누르세요. 완료된 일봉이 152개 이상이면 수익률과 최대 낙폭을 볼 수 있어요.",
    },
  );
  return steps;
}

interface Props {
  step: Step;
  index: number;
  count: number;
  paused: boolean;
  move: (n: number) => void;
  close: (saved: boolean) => void;
}

function markSeen() {
  try {
    localStorage.setItem(key, "seen");
    return true;
  } catch {
    return false;
  }
}

export function Tour({ step, index, count, paused, move, close }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = index === count - 1;
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === key && e.newValue === "seen") close(true);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [close]);

  useLayoutEffect(() => {
    if (paused) return;
    const target = document.querySelector<HTMLElement>(step.target);
    if (!target) {
      // Never strand the user behind a mask if a view isn't available.
      close(true);
      return;
    }
    const guide = layer.current!,
      note = panel.current!;
    note.scrollTop = 0;
    const release = spotlight(target, guide, note);
    heading.current?.focus({ preventScroll: true });
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close(markSeen());
      } else if (note.contains(e.target as Node)) {
        if (e.key === "ArrowRight" && !last) move(index + 1);
        if (e.key === "ArrowLeft" && index > 0) move(index - 1);
      }
    }
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      release();
    };
  }, [paused, step.target, index, last, close, move]);

  // The real watchlist / broker / portfolio dialog owns focus until it closes.
  if (paused) return null;
  const finish = () => close(markSeen());
  return (
    <div className="tour-layer" ref={layer}>
      <div className="tour-ring" aria-hidden="true" />
      <section className="tour" ref={panel} aria-label="StockFolio 사용법">
        <div className="flex">
          <div className="tour-step">
            <span>
              {index + 1} / {count}
            </span>
            <div className="tour-meter" aria-hidden="true">
              {Array.from({ length: count }, (_, i) => (
                <i key={i} className={i <= index ? "done" : ""} />
              ))}
            </div>
          </div>
          {!last && (
            <button className="link" onClick={finish}>
              건너뛰기
            </button>
          )}
        </div>
        <h2
          ref={heading}
          tabIndex={-1}
          aria-describedby="tour-detail"
          aria-label={`${index + 1} / ${count}. ${step.title}`}
        >
          {step.title}
        </h2>
        <p id="tour-detail">{step.body}</p>
        <div className="flex">
          {index > 0 ? (
            <button className="btn" onClick={() => move(index - 1)}>
              이전
            </button>
          ) : (
            <small>상단 ‘사용법’에서 다시 보기</small>
          )}
          <button
            className="btn primary"
            onClick={last ? finish : () => move(index + 1)}
          >
            {last ? "시작하기" : "다음"} <Icon name="right" size={16} />
          </button>
        </div>
      </section>
    </div>
  );
}
