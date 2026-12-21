import { useEffect, useRef, useState } from "react";
import { readPositions } from "../web/positions.mjs";
import type { DialogName, Position } from "./market.ts";
import { valid } from "./market.ts";
import { useDesk, catalog, Icon, Seal } from "./ui";
const titles = {
  setup: "증권사 연결 안내",
  method: "전략 판단 기준",
  book: "보유 종목 편집",
  edit: "관심 목록 편집",
};
export function Dialog({ name }: { name: DialogName }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { modal, provider, reload } = useDesk();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      "input,textarea",
    )?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      id="modal"
      ref={ref}
      aria-labelledby="caption"
      onCancel={() => modal(null)}
    >
      <div className="flex">
        <h2 id="caption">
          {name === "book" && provider.localBook
            ? "연결된 보유 목록"
            : titles[name]}
        </h2>
        <button className="ib" onClick={() => modal(null)} aria-label="닫기">
          <Icon name="close" />
        </button>
      </div>
      {name === "setup" && (
        <>
          <h3>1. 내 PC에서 실행</h3>
          <p>
            Node.js 24 이상에서 프로젝트 폴더에서 처음 한 번 <code>npm ci</code>
            를 실행하고 <code>npm run connect</code>를 실행하세요. 이미 실행
            중이면 해당 터미널에서 Ctrl+C로 먼저 종료합니다. 키는 이번 실행에만
            사용합니다.
          </p>
          <h3>2. 사용할 증권사만 입력</h3>
          <p>
            <strong>키움 REST</strong> · App Key와 Secret Key, 접속 IP 등록을
            확인하세요. IP 오류가 표시되면 키움에서 현재 네트워크의 허용 IP
            설정을 확인한 뒤 1분 후 다시 조회하세요.
          </p>
          <p>
            <strong>Alpaca</strong> · Key ID와 Secret Key가 필요합니다. 기본
            IEX는 미국 전체 통합 시세가 아닙니다. 미국 프리마켓은 뉴욕
            04:00~09:30 구간입니다. 거래가 없으면 이전 체결이 남을 수 있습니다.
            야간 호가는 참고용이며 SIP 등은 데이터 이용 권한을 확인하세요.
          </p>
          <h3>3. 연결 상태 확인</h3>
          <p>
            ‘구독 중’은 연결 승인입니다. ‘실시간 체결’은 90초 이내 수신한 실시간
            스트림의 체결에만 표시합니다. 호가 중간값·조회 시각은 체결가·체결
            시각이 아닙니다. 가격 시각은 한국 시간입니다.
          </p>
          <p>
            이 화면은 주문과 계좌 조회를 지원하지 않습니다. 이 브라우저에 관심
            종목과 테마를 저장합니다. 직접 입력한 보유 목록은 이 브라우저에만
            남습니다.
          </p>
        </>
      )}
      {name === "method" && (
        <>
          <p>
            키움·Alpaca의 의견이 아닌 이 앱의 조건식입니다. 주문하거나 계좌를
            조회하지 않습니다.
          </p>
          <h3>1. 데이터 확인</h3>
          <p>
            완료 일봉 150개 이상·최근 5일 이내·직전 거래량 양수와 90초 이내
            비지연 체결이 필요합니다. 모의·야간 중간값·시세 조회만 있는 경우에는
            방향을 내지 않습니다. 4 ATR 초과 급변은 권리 변동부터 확인합니다.
          </p>
          <h3>2. 위험부터 확인</h3>
          <p>
            20일 최저가와 ‘20일선, 20일 고점−3 ATR 중 낮은 값’ 중 높은 값이
            방어선입니다. 20일 최저가 이탈 또는 50일선 아래에서 20일선이 꺾이고
            방어선까지 깨지면 매도를 검토합니다. 이 중 약한 경고에는 축소를
            검토합니다.
          </p>
          <h3>3. 집중도와 동행</h3>
          <p>
            유효 종목 수는 동일 통화 전체 매입원가 비중 제곱합의 역수입니다.
            상관은 현재 페이지 같은 통화 중 최근 최대 60거래일의 날짜가 양쪽
            모두 일치하는 로그수익률을 비교합니다. 같은 기업에 투자하는 비중이나
            미래 예측이 아닙니다.
          </p>
          <h3>4. 진입과 과열</h3>
          <p>
            20·50·150일 정배열과 상승 중인 20일선, 직전 종가가 150일선 위, RSI
            40 이상 70 미만에서 20일선 재돌파 또는 직전 거래량이 평균 이상인
            55일 고가 돌파를 봅니다. 20·150일선 중 높은 값에서 1.5 ATR 초과 또는
            RSI 75 이상은 추격 보류입니다. 두 조건과 평단 초과가 겹치면 차익
            실현을 검토합니다.
          </p>
          <p>
            하락 한도는 통화별로 적용됩니다. 기존 보유분의 방어선까지 위험을 뺀
            뒤 1 ATR과 방어선 거리 중 큰 값으로 나눕니다.
            잔고·수수료·세금·환율·갭은 반영하지 않습니다. 모의 계산은 정수 주식
            기준입니다.
          </p>
        </>
      )}
      {name === "book" &&
        (provider.localBook ? (
          <>
            <p>
              원앱에 저장된 수량과 평단을 읽기만 합니다. 원본 시각과 현재 보유가
              맞는지 확인하세요.
            </p>
            <button
              className="btn primary"
              onClick={() => {
                modal(null);
                reload();
              }}
            >
              보유 목록 다시 읽기
            </button>
          </>
        ) : (
          <Editor />
        ))}
      {name === "edit" && <WatchEditor />}
    </dialog>
  );
}
const serialize = (positions: Position[]) =>
  positions.map((p) => [p.id, p.shares, p.cost].join(",")).join("\n");
function Editor() {
  const { book, saveBook } = useDesk();
  const [text, setText] = useState(() => serialize(book.positions)),
    [message, report] = useState("");
  const pending = useRef(0);
  return (
    <form
      id="bookForm"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const next = readPositions(text);
          if (
            !next.length &&
            book.positions.length &&
            !confirm("이 브라우저에 저장된 보유 목록을 비울까요?")
          )
            return;
          saveBook(next);
        } catch (e) {
          report(
            e instanceof Error && !(e instanceof SyntaxError)
              ? e.message
              : "파일 형식을 확인하세요.",
          );
        }
      }}
    >
      <label>
        종목 코드, 수량, 평단 (원 또는 달러)
        <textarea
          spellCheck={false}
          id="hold"
          rows={8}
          placeholder="코드,수량,평단 순으로 한 줄에 한 종목"
          value={text}
          onChange={(e) => {
            pending.current++;
            setText(e.target.value);
            report("");
          }}
        />
      </label>
      <label>
        CSV · JSON 불러오기
        <input
          type="file"
          id="import"
          accept=".csv,.json,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0],
              rev = ++pending.current;
            if (!f) return;
            try {
              if (f.size > 2000000) throw Error();
              const rows = readPositions(await f.text());
              if (rev !== pending.current) return;
              setText(serialize(rows));
              report("불러온 종목 " + rows.length + "개 · 저장 전 확인하세요.");
            } catch {
              if (rev === pending.current)
                report("파일 형식·크기(2MB 이하)와 수량·평단을 확인하세요.");
            }
          }}
        />
      </label>
      <p>
        정수 수량만 지원합니다. 쉼표나 탭으로 구분하세요. 파일은 브라우저 안에서
        처리하며 저장 시 이 기기의 기존 목록을 교체합니다. 시세 조회에는 종목
        코드만 사용합니다.
      </p>
      <p id="err" role="alert">
        {message}
      </p>
      <button type="submit" className="btn primary">
        이 브라우저에 저장
      </button>
    </form>
  );
}
function WatchEditor() {
  const { watch, saveWatch, title } = useDesk();
  const [text, setText] = useState("");
  const key = text
    .trim()
    .toUpperCase()
    .replace(/\.(KS|KQ)$/, "");
  const choices = Array.from(
    new Set([
      ...(valid(key) ? [key] : []),
      ...Object.keys(catalog).filter(
        (id) => id.includes(key) || catalog[id][0].toUpperCase().includes(key),
      ),
    ]),
  )
    .filter((id) => !watch.includes(id))
    .slice(0, 7);
  return (
    <>
      <form
        id="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (choices[0] && watch.length < 12)
            saveWatch([choices[0], ...watch]);
        }}
      >
        <label>
          국내 6자리 코드 또는 미국 티커
          <input
            id="term"
            maxLength={24}
            placeholder="삼성전자, 005930, AAPL"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <div id="results" className="choices">
          {watch.length >= 12 ? (
            <p>최대 12개입니다. 먼저 한 종목을 빼세요.</p>
          ) : choices.length ? (
            choices.map((id) => (
              <button
                type="button"
                key={id}
                onClick={() => saveWatch([id, ...watch])}
              >
                <Seal id={id} />
                {title(id)} {id}
                <Icon name="plus" size={14} />
              </button>
            ))
          ) : (
            <p>이미 추가됐거나 코드 형식을 확인해야 합니다.</p>
          )}
        </div>
      </form>
      <h3>관심 목록 · {watch.length} / 12</h3>
      <div className="choices">
        {watch.map((id) => (
          <button
            key={id}
            disabled={watch.length === 1}
            aria-label={title(id) + " 삭제"}
            onClick={() => saveWatch(watch.filter((s) => s !== id))}
          >
            <Seal id={id} />
            {title(id)} <Icon name="close" size={13} />
          </button>
        ))}
      </div>
      <p>
        관심 목록은 1~12개입니다. 이름으로 찾을 수 없는 종목은 코드로
        추가하세요.
      </p>
    </>
  );
}
