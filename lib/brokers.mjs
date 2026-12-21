// Public market data only. No trading/account paths or configurable remote URLs.
const day = (at, kr) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: kr ? "Asia/Seoul" : "America/New_York",
  }).format(at);
export const isKR = (id) => /^[0-9][0-9A-Z]{5}$/.test(id);
export const valid = (id) =>
  typeof id === "string" && (isKR(id) || /^[A-Z]{1,5}(?:\.[A-Z])?$/.test(id));
const num = (n) =>
  typeof n === "number" && Number.isFinite(n)
    ? n
    : typeof n === "string" && /^[+-]?\d+(\.\d+)?$/.test(n.trim())
      ? Number(n)
      : null;
const abs = (n) => (num(n) === null ? null : Math.abs(num(n)));
const pos = (n) => (num(n) > 0 ? num(n) : null);
const short = (s) => String(s ?? "").slice(0, 60);
export const fault = (e) =>
  [
    "IP",
    "AUTH",
    "LIMIT",
    "NO_DATA",
    "BAD_BAR",
    "FEED",
    "CONFIG",
    "OLD",
    "BUSY",
    "TIMEOUT",
  ].includes(e?.message)
    ? e.message
    : "OFFLINE";
const err = (msg) => {
  throw Error(msg);
};
async function get(url, options) {
  const r = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const x = await r.json().catch(() => null);
  if (!r.ok || !x || Number(x.return_code ?? 0) !== 0) {
    if (/\bIP\b|아이피|허용IP|접속IP|미등록IP/i.test(x?.return_msg || ""))
      err("IP");
    if (r.status === 429 || /초과/.test(x?.return_msg || "")) err("LIMIT");
    if (
      [401, 403].includes(r.status) ||
      /인증|키가|토큰|승인/.test(x?.return_msg || "")
    )
      err("AUTH");
    if (r.status === 400 || r.status === 404) err("NO_DATA");
    err("OFFLINE");
  }
  return x;
}
export function qualityBars(id, rows, now = Date.now()) {
  const kr = isKR(id),
    today = day(now, kr);
  if (!Array.isArray(rows)) err("NO_DATA");
  const bars = [];
  for (const r of rows) {
    const dt = kr
      ? String(r.dt).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3")
      : day(Date.parse(r.t), false);
    const time = Date.parse(dt + "T00:00:00Z");
    if (
      !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== dt
    )
      err("BAD_BAR");
    if (dt >= today) continue;
    const [open, high, low, close, volume] = kr
      ? [r.open_pric, r.high_pric, r.low_pric, r.cur_prc, r.trde_qty].map(abs)
      : [r.o, r.h, r.l, r.c, r.v].map(num);
    if (
      ![open, high, low, close, volume].every(Number.isFinite) ||
      volume < 0 ||
      low <= 0 ||
      low > Math.min(open, close) ||
      high < Math.max(open, close)
    )
      err("BAD_BAR");
    bars.push({ open, high, low, close, volume, time, adjusted: true });
  }
  bars.sort((a, b) => a.time - b.time);
  if (!bars.length) err("NO_DATA");
  if (bars.some((b, i) => i && b.time === bars[i - 1].time)) err("BAD_BAR");
  return bars;
}
export function alpacaQuote(id, q, feed) {
  const night = feed === "overnight";
  const item = night ? q?.latestQuote : q?.latestTrade;
  const price = night
    ? pos(item?.bp) && pos(item?.ap) && item.ap >= item.bp
      ? (item.bp + item.ap) / 2
      : null
    : pos(item?.p);
  const time = Date.parse(item?.t),
    prev = pos(q?.prevDailyBar?.c);
  if (!price || !Number.isFinite(time)) err("NO_DATA");
  return {
    id,
    price,
    time,
    basis: night ? "midpoint" : "trade",
    source: "Alpaca " + feed.toUpperCase(),
    delayed: feed === "delayed_sip",
    previous: prev,
    change: prev ? (price / prev - 1) * 100 : null,
  };
}

export function brokers(kr = {}, us = {}, request = get) {
  const host = kr.mock
    ? "https://mockapi.kiwoom.com"
    : "https://api.kiwoom.com";
  const korea = Boolean(kr.accessToken || (kr.appKey && kr.appSecret)),
    usa = Boolean(us.keyId && us.secretKey);
  const regular = ["iex", "sip", "delayed_sip"].includes(us.regularFeed)
    ? us.regularFeed
    : "iex";
  const current = () =>
    typeof us.sessionFeed === "function"
      ? us.sessionFeed()
      : us.feed || regular;
  const feed = () =>
    ["overnight", "boats"].includes(current()) ? current() : regular;
  const status = () => ({
    korea,
    usa,
    virtual: Boolean(kr.mock),
    feed: feed(),
    regular,
    krStream: kr.realtimeEnabled !== false,
    usStream: us.realtimeEnabled !== false,
  });
  let next = 0,
    token = null,
    expires = 0,
    waiting = null,
    blocked;
  async function access() {
    if (!korea) err("CONFIG");
    if (kr.accessToken) return kr.accessToken;
    if (blocked?.until > Date.now()) err(blocked.code);
    if (token && expires > Date.now()) return token;
    if (!waiting)
      waiting = (async () => {
        const x = await request(host + "/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/json;charset=UTF-8" },
          body: JSON.stringify({
            grant_type: "client_credentials",
            appkey: kr.appKey,
            secretkey: kr.appSecret,
          }),
        });
        if (!x.token) err("AUTH");
        const dt = String(x.expires_dt).replace(
          /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/,
          "$1-$2-$3T$4:$5:$6+09:00",
        );
        expires = (Date.parse(dt) || Date.now() + 3600000) - 60000;
        return (token = x.token);
      })()
        .catch((e) => {
          blocked = { until: Date.now() + 60000, code: fault(e) };
          throw e;
        })
        .finally(() => {
          waiting = null;
        });
    return waiting;
  }
  const korean = async (id, history = false) => {
    const auth = await access();
    const due = Math.max(next, Date.now());
    next = due + 380;
    await new Promise((done) => setTimeout(done, due - Date.now()));
    const x = await request(
      host + "/api/dostk/" + (history ? "chart" : "stkinfo"),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json;charset=UTF-8",
          "api-id": history ? "ka10081" : "ka10001",
          Authorization: "Bearer " + auth,
        },
        body: JSON.stringify(
          history
            ? {
                stk_cd: id,
                base_dt: day(Date.now(), true).replaceAll("-", ""),
                upd_stkpc_tp: "1",
              }
            : { stk_cd: id },
        ),
      },
    ).catch((e) => {
      if (fault(e) === "AUTH") token = null;
      throw e;
    });
    if (x.stk_cd !== id) err("NO_DATA");
    if (history) return x.stk_dt_pole_chart_qry;
    const price = abs(x.cur_prc);
    if (!price) err("NO_DATA");
    return {
      id,
      name: short(x.stk_nm),
      price,
      time: Date.now(),
      change: num(x.flu_rt),
      previous: abs(x.base_pric),
      source: kr.mock ? "키움 모의 REST" : "키움 REST",
      basis: "snapshot",
    };
  };
  const american = (path, args) => {
    if (!usa) err("CONFIG");
    return request(
      "https://data.alpaca.markets/v2/stocks/" +
        path +
        "?" +
        new URLSearchParams(args),
      {
        headers: {
          "APCA-API-KEY-ID": us.keyId,
          "APCA-API-SECRET-KEY": us.secretKey,
        },
      },
    );
  };
  async function quotes(ids) {
    const list = ids.filter((id) => !isKR(id)),
      f = feed();
    const batch = list.length
      ? Promise.resolve().then(() =>
          american("snapshots", { symbols: list.join(","), feed: f }),
        )
      : null;
    return Promise.all(
      ids.map(async (id) => {
        try {
          return isKR(id)
            ? await korean(id)
            : alpacaQuote(id, (await batch)[id], f);
        } catch (e) {
          return { id, price: null, issue: fault(e) };
        }
      }),
    );
  }
  async function history(id) {
    const k = isKR(id),
      f = regular === "delayed_sip" ? "sip" : regular,
      now = Date.now();
    const rows = k
      ? await korean(id, true)
      : (
          await american("bars", {
            symbols: id,
            timeframe: "1Day",
            start: day(now - 1095 * 86400000, false),
            end: new Date(now - 1200000).toISOString(),
            feed: f,
            adjustment: "all",
            limit: "1000",
            sort: "desc",
          })
        ).bars?.[id];
    return {
      id,
      bars: qualityBars(id, rows, now),
      at: Date.now(),
      source: k
        ? (kr.mock ? "키움 모의" : "키움") + " ka10081 · 수정주가"
        : "Alpaca " + f.toUpperCase() + " · 조정 일봉",
    };
  }
  async function channel(k) {
    const f = feed();
    if (k)
      return {
        url: host.replace("https", "wss") + ":10000/api/dostk/websocket",
        login: { trnm: "LOGIN", token: await access() },
        mock: !!kr.mock,
      };
    if (!usa) err("CONFIG");
    return {
      url:
        "wss://stream.data.alpaca.markets/" +
        (["boats", "overnight"].includes(f) ? "v1beta1/" : "v2/") +
        f,
      login: { action: "auth", key: us.keyId, secret: us.secretKey },
      feed: f,
    };
  }
  return { status, quotes, history, channel };
}

export function readTick(item, channel, now = Date.now()) {
  if (channel.feed) {
    const night = channel.feed === "overnight";
    if (item.T !== (night ? "q" : "t") || !valid(item.S) || isKR(item.S))
      return null;
    const q = alpacaQuote(
      item.S,
      night ? { latestQuote: item } : { latestTrade: item },
      channel.feed,
    );
    return { ...q, stream: true };
  }
  const v = item.values;
  if (
    item.type !== "0B" ||
    !isKR(item.item) ||
    !/^\d{6}$/.test(v?.["20"]) ||
    !abs(v["10"])
  )
    return null;
  const clock = v["20"].replace(/^(..)(..)(..)$/, "$1:$2:$3");
  const time = Date.parse(day(now, true) + "T" + clock + "+09:00");
  if (!Number.isFinite(time) || time > now + 30000) return null;
  return {
    id: item.item,
    price: abs(v["10"]),
    time,
    change: num(v["12"]),
    basis: "trade",
    stream: true,
    source: channel.mock ? "키움 모의 0B" : "키움 KRX 0B",
  };
}
