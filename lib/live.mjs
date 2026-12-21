import { fault, isKR, readTick } from "./brokers.mjs";

// One upstream subscription per provider, shared by all local browser tabs.
export function hub(api, Socket = WebSocket) {
  const clients = new Set();
  function link(k) {
    let timer,
      stop,
      signature = "",
      state = "OFF",
      attempts = 0;
    const market = k ? "kr" : "us";
    const notify = (message) => {
      for (const c of clients)
        if (!message.quote || c.ids.includes(message.quote.id))
          c.send({ market, ...message });
    };
    const report = (value) => {
      state = value;
      notify({ state });
    };
    async function connect(ids) {
      let ws,
        watchdog,
        closed = false;
      stop = () => {
        closed = true;
        clearTimeout(watchdog);
        clearTimeout(timer);
        if (ws && ws.readyState < 2) ws.close();
      };
      const fail = (code) => {
        if (closed) return;
        stop();
        report(code);
        if (
          !["IP", "CONFIG", "AUTH", "FEED", "BUSY"].includes(code) &&
          clients.size
        )
          timer = setTimeout(
            () => connect(ids),
            Math.min(60000, 3000 * 2 ** Math.min(attempts++, 5)),
          );
      };
      report("CONNECTING");
      try {
        const channel = await api.channel(k);
        if (closed) return;
        ws = new Socket(channel.url);
        ws.binaryType = "arraybuffer";
        const send = (x) => ws.send(JSON.stringify(x));
        const subscribed = () => {
          clearTimeout(watchdog);
          attempts = 0;
          report("SUBSCRIBED");
        };
        watchdog = setTimeout(() => fail("TIMEOUT"), 15000);
        ws.onopen = () => {
          if (!closed) send(channel.login);
        };
        ws.onerror = ws.onclose = () => fail("OFFLINE");
        ws.onmessage = (e) => {
          if (closed) return;
          try {
            const msg = JSON.parse(
              typeof e.data === "string"
                ? e.data
                : new TextDecoder().decode(e.data),
            );
            if (k) {
              if (msg.trnm === "PING") return send(msg);
              if (msg.trnm === "LOGIN") {
                if (Number(msg.return_code) !== 0) return fail("AUTH");
                return send({
                  trnm: "REG",
                  grp_no: "1",
                  refresh: "0",
                  data: [{ item: ids, type: ["0B"] }],
                });
              }
              if (msg.trnm === "REG")
                return Number(msg.return_code) === 0
                  ? subscribed()
                  : fail("FEED");
              if (msg.trnm !== "REAL") return;
            }
            for (const item of k ? msg.data : msg) {
              if (!k) {
                const key = channel.feed === "overnight" ? "quotes" : "trades";
                if (item.T === "error")
                  return fail(
                    { 402: "AUTH", 406: "BUSY", 409: "FEED" }[item.code] ||
                      "FEED",
                  );
                if (item.T === "success" && item.msg === "authenticated")
                  send({ action: "subscribe", [key]: ids });
                if (item.T === "subscription") {
                  if (!ids.every((id) => item[key]?.includes(id)))
                    return fail("FEED");
                  subscribed();
                }
              }
              const quote = readTick(item, channel);
              if (quote && ids.includes(quote.id)) notify({ quote });
            }
          } catch {
            /* Never reflect raw broker responses into the browser. */
          }
        };
      } catch (e) {
        fail(fault(e));
      }
    }
    return () => {
      const p = api.status();
      const ids = [
        ...new Set(
          [...clients].flatMap((c) => c.ids).filter((id) => isKR(id) === k),
        ),
      ].sort();
      const sig = ids.join(",") + (k ? "" : p.feed);
      if (sig === signature) return report(state);
      signature = sig;
      stop?.();
      clearTimeout(timer);
      if (!ids.length) return report("OFF");
      if (!(k ? p.korea : p.usa)) return report("CONFIG");
      if (!(k ? p.krStream : p.usStream)) return report("DISABLED");
      timer = setTimeout(() => connect(ids), 350);
      report("CONNECTING");
    };
  }
  const kr = link(true),
    us = link(false);
  const sync = () => {
    kr();
    us();
  };
  let clock;
  return (ids, send) => {
    const c = { ids, send };
    clients.add(c);
    sync();
    if (clients.size === 1) clock = setInterval(sync, 60000);
    return () => {
      clients.delete(c);
      sync();
      if (!clients.size) clearInterval(clock);
    };
  };
}
