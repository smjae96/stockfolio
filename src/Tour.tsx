import { useEffect, useRef, useState } from "react";
import { Icon, Seal, useDesk } from "./ui";

const key = "stockfolio:tour";
export function firstVisit() {
  try {
    return localStorage.getItem(key) !== "seen";
  } catch {
    // A browser that denies storage cannot reliably suppress future prompts.
    return false;
  }
}

export function Tour({ close }: { close: (saved: boolean) => void }) {
  const { provider } = useDesk();
  const [step, move] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const steps = [
    {
      area: "관심 목록",
      title: "어떤 종목부터 볼까요?",
      body: "시세 화면의 ‘종목 추가’에서 회사 이름이나 코드를 검색하세요. 같은 목록에 국내와 미국 주식을 합쳐 12개까지 담을 수 있어요.",
      preview: <><Seal id="000660" /> SK하이닉스 <small>000660</small><Icon name="plus" /></>,
    },
    {
      area: "시세 연결",
      title: "가격 옆의 시각을 확인하세요",
      body: provider.korea || provider.usa
        ? "‘구독 중’은 연결됐다는 뜻이에요. ‘실시간 체결’과 마지막 체결 시각을 함께 확인하세요. 호가 중간값은 거래된 가격이 아니에요."
        : "키가 없어도 관심 목록을 먼저 만들 수 있어요. 시세가 필요할 때 ‘연결 안내’를 열고 터미널에서 키움과 Alpaca 중 사용할 곳만 연결하세요.",
      preview: provider.korea || provider.usa
        ? <><span>구독 중</span><Icon name="right" /><strong>실시간 체결</strong></>
        : <><small>터미널</small><code>npm run connect</code></>,
    },
    {
      area: "내 포트폴리오",
      title: "보유 수량을 바꿔 비교해 보세요",
      body: (provider.localBook ? "연결된 보유 목록은 읽기 전용이에요. " : "‘보유 편집’에서 코드, 수량, 평단을 입력하세요. ") +
        "‘수량·금액 표시’를 누르면 추가 매수나 축소에 따른 변화를 미리 볼 수 있어요. 주문은 나가지 않아요.",
      preview: <><span>현재 보유</span><Icon name="right" /><span>변경 후 평단</span></>,
    },
    {
      area: "종목 스캔과 전략 검증",
      title: "후보를 찾고, 과거와 비교하세요",
      body: "‘종목 스캔’에서 조건에 맞는 관심 종목을 고르세요. ‘전략 검증’에서 비용을 정한 뒤 단순 보유와 수익률·최대 낙폭을 비교하세요.",
      preview: <><span>종가 신호</span><Icon name="right" /><span>다음 시가 모의 체결</span></>,
    },
  ];
  const current = steps[step];
  const last = step === steps.length - 1;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const sync = (e: StorageEvent) => {
      if (e.key === key && e.newValue === "seen") close(true);
    };
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("storage", sync);
      el.close();
    };
  }, [close]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    dialog.current?.scrollTo(0, 0);
  }, [step]);

  function finish() {
    try {
      localStorage.setItem(key, "seen");
    } catch {
      close(false);
      return;
    }
    close(true);
  }

  return (
    <dialog className="tour" ref={dialog} aria-labelledby="tour-title"
      aria-describedby="tour-detail" onCancel={finish}>
      <div className="flex">
        <img src="/mark.svg" width="36" alt="StockFolio" />
        <button className="link" onClick={finish}>{last ? "닫기" : "건너뛰기"}</button>
      </div>
      <div className="tour-meter" aria-hidden="true">
        {steps.map(({ area }, i) => <i key={area} className={i <= step ? "done" : ""} />)}
      </div>
      <h2 ref={heading} tabIndex={-1} id="tour-title" aria-describedby="tour-detail">
        <small>{step + 1} / {steps.length}　{current.area}</small>
        {current.title}
      </h2>
      <div className="tour-example" aria-hidden="true">{current.preview}</div>
      <p id="tour-detail">{current.body}</p>
      <div className="flex">
        {step ? <button className="btn" onClick={() => move(step - 1)}>이전</button>
          : <small>상단의 ? 에서 다시 보기</small>}
        <button className="btn primary" onClick={last ? finish : () => move(step + 1)}>
          {last ? "시작하기" : "다음"} <Icon name="right" size={16} />
        </button>
      </div>
    </dialog>
  );
}
