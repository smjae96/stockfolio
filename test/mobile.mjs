// Browser-only regression fixtures. No credentials, network feeds or saved browser profile.
import { chromium } from "playwright-core";
import { once } from "node:events";
import assert from "node:assert/strict";
import { brokers } from "../lib/brokers.mjs";
import { createStockServer } from "../lib/studio.mjs";

const price = (id) => (/^\d/.test(id) ? 1234500 : 123.45);
const server = createStockServer(brokers(), null, (ids, send) => {
  for (const id of ids) {
    const market = /^\d/.test(id) ? "kr" : "us";
    send({ market, state: "SUBSCRIBED" });
    send({
      market,
      quote: {
        id,
        basis: "trade",
        source: "QA",
        time: Date.now(),
        price: price(id),
        previous: price(id) * 0.99,
        stream: true,
      },
    });
  }
  return () => {};
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const issues = new Set();
const sizes = [
  [320, 568],
  [360, 740],
  [390, 844],
  [430, 932],
  [568, 320],
  [844, 390],
  [768, 1024],
  [1280, 800],
];

async function fixture(route) {
  const { pathname, searchParams } = new URL(route.request().url());

  if (pathname.endsWith("/status"))
    return route.fulfill({
      json: { korea: true, usa: true, virtual: false, feed: "iex" },
    });
  if (pathname.endsWith("/history")) {
    const p = price(searchParams.get("id"));
    const bars = Array.from({ length: 520 }, (_, i) => {
      const close = p * (0.99 + Math.sin(i) / 100);
      return {
        time: Date.now() - (520 - i) * 86400000,
        open: close * 0.99,
        high: close * 1.02,
        low: close * 0.98,
        close,
        volume: 1234567,
      };
    });
    return route.fulfill({ json: { bars, source: "QA" } });
  }
  if (pathname.endsWith("/live")) return route.continue();
  return route.fulfill({ json: { quotes: [] } });
}

async function run(browser, connected) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => issues.add(e.message));
  page.on("request", (r) => assert.ok(r.url().startsWith(url + "/")));
  if (connected) await page.route("**/market/**", fixture);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tap = (name) => button(name).tap();
  const go = (name) =>
    page.locator("nav").getByRole("link", { name, exact: true }).tap();
  const el = (s) => page.locator(s);
  async function check(label, tour = false) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const failures = await page.evaluate(async (tour) => {
        await document.fonts.ready;
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        const errors = [];
        const cx = document.documentElement;
        if (
          cx.scrollWidth > innerWidth + 1 ||
          Math.abs(innerWidth - visualViewport.width) > 1
        )
          errors.push("page " + cx.scrollWidth + " " + visualViewport.width);
        for (const e of document.querySelectorAll(
          "dialog,nav,.filters,.stats,.levels,.positions td,.tour,.bookhead,.summary,.actionline,.heading,.chart-head,.choices,.instrument,.detail,.graph,.range, .mast, .positions tr, #scenario>div",
        )) {
          if (e.scrollWidth > e.clientWidth + 2)
            errors.push(
              (e.className || e.tagName) +
                " +" +
                (e.scrollWidth - e.clientWidth),
            );
        }
        if (tour) {
          const rect = (s) => document.querySelector(s).getBoundingClientRect();
          const a = rect(".tour-ring"),
            b = rect(".tour");
          const out = (r) =>
            r.left < -1 ||
            r.right > innerWidth + 1 ||
            r.top < -1 ||
            r.bottom > innerHeight + 1;
          if (out(a) || out(b) || !(a.bottom <= b.top || b.bottom <= a.top))
            errors.push(
              "tour overlap / clipping: " +
                [a.left, a.top, a.width, a.height, b.top, b.height].map(
                  Math.round,
                ),
            );
        }
        return errors;
      }, tour);
      for (const error of failures)
        issues.add(
          [connected ? "data" : "offline", label, width, error].join(" "),
        );
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.goto(url);
  await el(".tour").waitFor();
  await el("[data-tour=add]").tap();
  await el("#term").fill("TSM");
  await tap("닫기");
  for (let i = 1; i <= 6; i++) {
    await check("guide" + i, true);
    if (i === 2) {
      await tap("이전");
      await tap("다음");
    }
    await tap(i === 6 ? "시작하기" : "다음");
  }
  await page.reload();
  await el(".mast").waitFor();
  assert.equal(await el(".tour").count(), 0);
  await tap("사용법");
  await tap("건너뛰기");
  await page.reload();
  await el(".mast").waitFor();
  assert.equal(await el(".tour").count(), 0);
  await tap("연결 안내");
  await check("setup");
  await tap("닫기");
  await tap("화면 테마 전환");
  if (!connected) {
    await tap("더 보기");
    await tap("국내");
    await page.getByRole("searchbox").fill("하이닉스");
    await check("directory");
    await el(".directory-grid button").first().tap();
    await tap("미국");
    await page.getByRole("searchbox").fill("TSM");
    await el(".directory-grid button").first().tap();
  } else {
    await el("#tape svg").waitFor();
    await check("market");
    for (const range of ["1개월", "3개월", "6개월", "1년"]) await tap(range);
    await tap("종가 추이");
    await check("price");
    await tap("일봉 차트");
    await tap("1개월");
    const date = el(".quote-legend b").first();
    const before = await date.textContent();
    await el("#tape svg").tap({ position: { x: 42, y: 90 } });
    if ((await date.textContent()) === before) issues.add("touch date reset");
    await el("#decision .link").tap();
    await check("method");
    await tap("닫기");
    await el('.watch [data-stock="000660"]').tap();
    await check("korean");
  }
  await tap("종목 추가");
  await el("#term").fill("TSM");
  await check("editor");
  await tap("닫기");
  await go("내 포트폴리오");
  await check("empty");
  await tap("보유 편집");
  await el("#hold").fill("000660,3,100000\nAAPL,7,82\nNVDA,1,200");
  await check("import");
  await tap("이 브라우저에 저장");
  await el("#positions").waitFor();
  await check("private");
  await tap("수량·금액 표시");
  await el("#delta").fill("2");
  await el("#limit").fill("5000");
  await check("scenario");
  if (connected)
    assert.match(await el("#scenario").innerText(), /변경 후 수량/);
  await el("#delta").fill("-1");
  await el("#positions [data-stock=AAPL]").tap();
  await tap("금액 가리기");
  assert.equal(await el("#sandbox").count(), 0);
  await go("종목 스캔");
  await check("scan");
  await el("#rows .name").first().tap();
  await el("nav [href='#market'][aria-current]").waitFor();
  await go("전략 검증");
  await el("#controls").waitFor();
  await el("#controls select[name=days]").selectOption("126");
  await el("#controls select[name=strategy]").selectOption({ index: 1 });
  await el("#controls input").fill("12");
  if (connected) {
    await tap("적용");
    await el("#plot .graph").tap({ position: { x: 120, y: 50 } });
    assert.ok(await el(".graph output").isVisible());
    await check("plot");
  } else assert.ok(await button("적용").isDisabled());
  await check("strategy");

  await tap("새로고침");
  await el("#reload:enabled").waitFor();
  await go("내 포트폴리오");
  await tap("보유 편집");
  const upload = (name, text) =>
    el("#import").setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(text),
    });
  await upload("invalid.csv", "bad!,-2,0");
  await el("#err:not(:empty)").waitFor();
  assert.match(await el("#hold").inputValue(), /000660/);
  await upload(
    "book.json",
    JSON.stringify([{ id: "TSM", shares: 3, cost: 90 }]),
  );
  await page.getByText("불러온 종목 1개", { exact: false }).waitFor();
  await upload(
    "book.csv",
    [
      "AAPL",
      "NVDA",
      "MSFT",
      "GOOG",
      "META",
      "ABNB",
      "AMD",
      "KO",
      "SPY",
      "QQQ",
      "GME",
      "INTC",
      "MU",
      "AMZN",
      "NKE",
      "TSLA",
      "PLTR",
      "TSM",
      "DIS",
      "JPM",
      "VOO",
      "VTI",
      "XOM",
      "BRK.B",
      "000660",
    ]
      .map((id) => id + ",2,110")
      .join("\n"),
  );
  await page.getByText("불러온 종목 25개", { exact: false }).waitFor();
  await tap("이 브라우저에 저장");
  await tap("2쪽");
  assert.equal(await el("#positions tr").count(), 1);
  await tap("1쪽");
  assert.equal(await el("#positions tr").count(), 24);
  await tap("사용법");
  for (let i = 1; i < 5; i++) await tap("다음");
  await check("privacy-guide", true);
  await tap("건너뛰기");
  await el("#positions").waitFor();
  await el(".detail .instrument-title .link").tap();
  await el("nav [aria-current][href='#market']").waitFor();
  await tap("사용법");
  await page.keyboard.press("Escape");
  await el(".tour").waitFor({ state: "detached" });
  await context.close();
  console.log(connected ? "Connected UI fixture" : "No keys", "completed");
}
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  await Promise.all([run(browser, false), run(browser, true)]);
} finally {
  console.log([...issues].join("\n"));
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
assert.equal(issues.size, 0);
