import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get as request } from "node:http";
import { createApp } from "../server.mjs";
import { scenario } from "../web/fixtures.mjs";

async function server(t) {
  const app = createApp(
    ":memory:",
    async () => scenario("wide"),
    async () => {
      throw Error("private detail");
    },
  );
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + app.address().port;
  const get = (route, opts) => fetch(base + route, opts);
  get.navigate = (route) =>
    new Promise((resolve, reject) => {
      const headers = {
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      };
      request(base + route, { headers }, (res) => {
        res.resume();
        resolve(res.statusCode);
      }).on("error", reject);
    });
  return get;
}

test("public files only, no mutation routes, DB files or credential endpoints", async (t) => {
  const get = await server(t);
  for (const path of [
    "/server.mjs",
    "/samples.sqlite",
    "/.git/config",
    "/api/state",
    "/api/credentials",
    "/lib/feed.mjs",
  ])
    assert.equal((await get(path)).status, 404);
  assert.equal((await get("/api/snapshot", { method: "POST" })).status, 405);
  assert.match(
    (await get("/")).headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
});
test("cross-origin API calls rejected; external link to landing document allowed", async (t) => {
  const get = await server(t);
  const headers = {
    Origin: "https://example.org",
    "Sec-Fetch-Dest": "document",
  };
  assert.equal((await get("/api/snapshot", { headers })).status, 403);
  assert.equal((await get("/api/replay", { headers })).status, 403);
  assert.equal(await get.navigate("/"), 200);
  assert.equal(await get.navigate("/api/snapshot"), 403);
});
test("SQLite replay stores each underlying snapshot once, not each reader", async (t) => {
  const get = await server(t);
  assert.deepEqual(await (await get("/api/replay")).json(), []);
  await Promise.all([get("/api/snapshot"), get("/api/snapshot")]);
  assert.deepEqual(await (await get("/api/replay")).json(), [scenario("wide")]);
});
test("failed daily candles never impersonate successful synthetic results", async (t) => {
  const get = await server(t);
  const res = await get("/api/candles");
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "UNAVAILABLE" });
});
