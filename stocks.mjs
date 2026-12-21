import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { brokers } from "./lib/brokers.mjs";
import { createStockServer } from "./lib/studio.mjs";

export function start(kr, us, readLocal = null) {
  const server = createStockServer(brokers(kr, us), readLocal);
  server.on("error", (e) => {
    console.error(
      e.code === "EADDRINUSE"
        ? "이미 실행 중입니다. http://127.0.0.1:4318 에서 확인하세요."
        : "로컬 서버를 열지 못했습니다.",
    );
    process.exitCode = 1;
  });
  server.listen(4318, "127.0.0.1", () =>
    console.log("Foliotape Stocks  →  http://127.0.0.1:4318  · 종료 Ctrl+C"),
  );
  return server;
}

async function promptKeys(kr, us) {
  if (!process.stdin.isTTY) throw Error("대화형 터미널에서 실행하세요.");
  const silent = new Writable({
    write(_chunk, _enc, done) {
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: silent,
    terminal: true,
    historySize: 0,
  });
  async function ask(label) {
    process.stdout.write(label + " : ");
    const text = (await rl.question("")).trim();
    console.log();
    return text;
  }
  try {
    console.log(
      "이번 실행에만 사용합니다. 입력 문자는 표시되지 않습니다. 미사용 증권사는 Enter로 건너뛰세요.",
    );
    const appKey = await ask("키움 REST App Key");
    if (appKey)
      Object.assign(kr, { appKey, appSecret: await ask("키움 Secret Key") });
    const keyId = await ask("Alpaca Key ID");
    if (keyId)
      Object.assign(us, { keyId, secretKey: await ask("Alpaca Secret Key") });
  } finally {
    rl.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const env = process.env;
  const kr = { appKey: env.KIWOOM_APP_KEY, appSecret: env.KIWOOM_APP_SECRET };
  const us = {
    keyId: env.APCA_API_KEY_ID || env.ALPACA_API_KEY_ID,
    secretKey: env.APCA_API_SECRET_KEY || env.ALPACA_API_SECRET_KEY,
    regularFeed: env.ALPACA_DATA_FEED,
    feed: env.ALPACA_DATA_FEED,
  };
  if (process.argv.includes("--connect")) await promptKeys(kr, us);
  start(kr, us);
}
