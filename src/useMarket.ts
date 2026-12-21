import { useEffect, useState } from "react";
import { kr, mergeQuote } from "./market.ts";
import type { Quote, Status, History, FeedEvent } from "./market.ts";

export async function request<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(24000);
  const res = await fetch("/market/" + path, {
    headers: marketHeaders,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(res.status === 429 ? "LIMIT" : data.error || "OFFLINE");
  return data;
}
// Existing desktop bridge protocol, including installations running before the rename.
const marketHeaders = { "X-Foliotape": "stocks" };
type Market = {
  quotes: Record<string, Quote>;
  history: Record<string, History>;
  states: Partial<Record<"us" | "kr", string>>;
  loading: boolean;
};
const blank = (): Market => ({
  quotes: {},
  history: {},
  states: {},
  loading: true,
});
export function useMarket(
  symbols: string[],
  version: number,
  provider: Status,
  changeFeed: (feed: string) => void,
) {
  const key = symbols.join(",");
  const [market, setMarket] = useState(blank);
  useEffect(() => {
    const data = blank();
    const list = (key ? key.split(",") : []).filter((id) => {
      if (kr(id) ? provider.korea : provider.usa) return true;
      data.quotes[id] = { id, price: null, issue: "CONFIG" };
      data.history[id] = { error: "CONFIG" };
      return false;
    });
    const life = new AbortController();
    const { signal } = life;
    let stream: AbortController | undefined;
    let lastBeat = Date.now(),
      retry: number | undefined,
      paint: number | undefined;
    function publish() {
      if (signal.aborted || paint !== undefined) return;
      // Batch ticks in one browser frame without waiting for historical responses.
      paint = requestAnimationFrame(() => {
        paint = undefined;
        setMarket({
          quotes: { ...data.quotes },
          history: { ...data.history },
          states: { ...data.states },
          loading: data.loading,
        });
      });
    }
    function merge(q: Quote) {
      if (list.includes(q.id))
        data.quotes[q.id] = mergeQuote(data.quotes[q.id], q);
    }
    function state(market: "us" | "kr", value: string) {
      data.states[market] = value;
      if (value !== "SUBSCRIBED") {
        for (const id of list) {
          if (kr(id) === (market === "kr") && data.quotes[id]?.stream)
            data.quotes[id] = { ...data.quotes[id], stream: false };
        }
      }
    }
    async function listen() {
      retry = undefined;
      stream = new AbortController();
      lastBeat = Date.now();
      try {
        const res = await fetch("/market/live?ids=" + list.join(","), {
          headers: marketHeaders,
          signal: stream.signal,
        });
        if (!res.ok || !res.body) throw Error("OFFLINE");
        const reader = res.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let rest = "";
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          const lines = (rest + value).split("\n");
          rest = lines.pop() ?? "";
          for (const line of lines) {
            const event: FeedEvent = JSON.parse(line);
            lastBeat = Date.now();
            if (event.feed && event.feed !== provider.feed) {
              changeFeed(event.feed);
              return;
            }
            if (event.state) state(event.market, event.state);
            if (event.quote) merge(event.quote);
          }
          publish();
        }
      } catch {
        /* The read-only stream can resume without resending the holdings. */
      }
      if (!signal.aborted) {
        stream.abort();
        state("us", "OFFLINE");
        state("kr", "OFFLINE");
        publish();
        retry = window.setTimeout(listen, 7000);
      }
    }
    setMarket({
      ...data,
      history: { ...data.history },
      quotes: { ...data.quotes },
      states: {},
      loading: list.length > 0,
    });
    if (!list.length) return;
    void listen();
    const watchdog = window.setInterval(() => {
      if (Date.now() - lastBeat > 45000) stream?.abort();
      publish(); // stale labels must age even if no more trades arrive
    }, 5000);
    const tasks = [list.slice(0, 12), list.slice(12)]
      .filter((g) => g.length)
      .map(async (group) => {
        try {
          const batch = await request<{ quotes: Quote[] }>(
            "quotes?ids=" + group.join(","),
            signal,
          );
          batch.quotes.forEach(merge);
        } catch {
          for (const id of group) merge({ id, price: null, issue: "OFFLINE" });
        }
        publish();
      });
    for (const id of list) {
      tasks.push(
        request<History>("history?id=" + id, signal)
          .then((h) => {
            data.history[id] = h;
          })
          .catch((e) => {
            data.history[id] = { error: e.message };
          })
          .finally(publish),
      );
    }
    void Promise.all(tasks).then(() => {
      data.loading = false;
      publish();
    });
    return () => {
      life.abort();
      stream?.abort();
      clearTimeout(retry);
      clearInterval(watchdog);
      if (paint !== undefined) cancelAnimationFrame(paint);
    };
  }, [key, version, provider.feed, provider.korea, provider.usa, changeFeed]);
  return market;
}
