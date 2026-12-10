import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const list = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? list(`${dir}${d.name}/`) : [`${dir}${d.name}`]));
const SW = readFileSync(new URL("sw.js", root), "utf8");

function loadSW() {
  const listeners = {};
  const store = new Map(); // cacheName -> Map(url -> response)
  const fetched = [];
  const self = {
    location: { origin: "https://example.github.io" },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const caches = {
    open: async (name) => {
      if (!store.has(name)) store.set(name, new Map());
      const c = store.get(name);
      return {
        addAll: async (reqs) => { for (const r of reqs) { const res = await self.fetchImpl(r); c.set(typeof r === "string" ? r : r.url, res); } },
        match: async (req) => c.get(typeof req === "string" ? req : req.url) ?? undefined,
        put: async (req, res) => { c.set(req.url, res); },
      };
    },
    keys: async () => [...store.keys()],
    delete: async (name) => store.delete(name),
    match: async (req) => {
      for (const c of store.values()) { const r = c.get(req.url); if (r) return r; }
      return undefined;
    },
  };
  class Request { constructor(url, init = {}) { this.url = url; this.cache = init.cache; this.method = "GET"; } }
  self.fetchImpl = async (r) => { fetched.push(r); return { ok: true, url: typeof r === "string" ? r : r.url, clone() { return this; } }; };
  const ctx = { self, caches, Request, URL, Response: class { constructor(b, i) { this.body = b; this.status = i?.status; } },
    fetch: (r, i) => self.fetchImpl(r, i), Promise, console };
  vm.createContext(ctx);
  vm.runInContext(SW, ctx);
  return { ctx, listeners, store, fetched };
}
const event = () => { const ev = { waits: [], responded: null, waitUntil(p) { this.waits.push(p); }, respondWith(p) { this.responded = p; } }; return ev; };

test("Service Worker がアプリの全ファイルを事前キャッシュする", () => {
  const files = [...list("js/"), ...list("css/"), ...list("icons/"), "index.html", "manifest.webmanifest"];
  const missing = files.filter((f) => !SW.includes(`"${f}"`));
  assert.deepEqual(missing, []);
});

test("VERSION はアプリファイルの内容から作ったもの（npm run bump で更新）", () => {
  const { ctx } = loadSW();
  const files = vm.runInContext("APP_FILES", ctx).filter((f) => f !== "./");
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update("\0").update(readFileSync(new URL(f, root))).update("\0");
  assert.equal(vm.runInContext("VERSION", ctx), hash.digest("hex").slice(0, 12));
});

test("install で版ごとのキャッシュに全ファイルを HTTP キャッシュを使わずに入れる", async () => {
  const { ctx, listeners, store, fetched } = loadSW();
  const ev = event();
  listeners.install(ev);
  await Promise.all(ev.waits);
  const name = `slot-tracker-${vm.runInContext("VERSION", ctx)}`;
  assert.deepEqual([...store.keys()], [name]);
  assert.equal(store.get(name).size, vm.runInContext("APP_FILES", ctx).length);
  assert.ok(fetched.every((r) => r.cache === "no-cache"));
});

test("activate で古い版のキャッシュを消す", async () => {
  const { ctx, listeners, store } = loadSW();
  store.set("slot-tracker-old", new Map());
  store.set(`slot-tracker-${vm.runInContext("VERSION", ctx)}`, new Map());
  const ev = event();
  listeners.activate(ev);
  await Promise.all(ev.waits);
  assert.deepEqual([...store.keys()], [`slot-tracker-${vm.runInContext("VERSION", ctx)}`]);
});

test("キャッシュにあればそれだけを返し、裏で取り直さない", async () => {
  const { ctx, listeners, store, fetched } = loadSW();
  const name = `slot-tracker-${vm.runInContext("VERSION", ctx)}`;
  const cached = { tag: "cached" };
  store.set(name, new Map([["https://example.github.io/slot-tracker/js/app.js", cached]]));
  const ev = event();
  ev.request = { url: "https://example.github.io/slot-tracker/js/app.js", method: "GET" };
  listeners.fetch(ev);
  assert.equal(await ev.responded, cached);
  await Promise.all(ev.waits);
  assert.equal(fetched.length, 0);
});

test("別のサイト（Apps Script）への通信には触らない", () => {
  const { listeners } = loadSW();
  const ev = event();
  ev.request = { url: "https://script.google.com/macros/s/x/exec", method: "POST" };
  listeners.fetch(ev);
  assert.equal(ev.responded, null);
});
