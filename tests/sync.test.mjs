import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, enqueue, upsertShop, startSession, upsertMachine } from "../js/state.js";
import { flush, fetchDump, restore, syncErrorMessage, ping, BATCH_SIZE } from "../js/sync.js";

const URL_ = "https://script.google.com/macros/s/xyz/exec";
function configured() {
  const s = emptyState();
  s.settings.gasUrl = URL_;
  s.settings.token = "あいことば";
  upsertShop(s, { name: "A", rate: 20 });
  return s;
}
function fakeFetch(respond) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = await respond(url, init);
    return { ok: r.status ? r.status < 400 : true, status: r.status || 200, text: async () => r.body };
  };
  fn.calls = calls;
  return fn;
}

test("未設定なら送らない", async () => {
  const s = emptyState();
  upsertShop(s, { name: "A", rate: 20 });
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  assert.deepEqual(await flush(s, f), { ok: false, error: "NOT_CONFIGURED" });
  assert.equal(f.calls.length, 0);
});

test("送信待ちが空なら通信しない", async () => {
  const s = configured();
  s.outbox = [];
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  assert.deepEqual(await flush(s, f), { ok: true, sent: 0 });
  assert.equal(f.calls.length, 0);
});

test("成功で送信待ちが空になり最終送信日時が入る", async () => {
  const s = configured();
  s.settings.lastSyncError = "NETWORK";
  const f = fakeFetch(() => ({ body: '{"ok":true,"applied":1}' }));
  assert.deepEqual(await flush(s, f), { ok: true, sent: 1 });
  assert.deepEqual(s.outbox, []);
  assert.equal(typeof s.settings.lastSyncAt, "string");
  assert.equal(s.settings.lastSyncError, null);
});

test("送信本文は合言葉と ops、text/plain の POST", async () => {
  const s = configured();
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  await flush(s, f);
  const { url, init } = f.calls[0];
  assert.equal(url, URL_);
  assert.equal(init.method, "POST");
  assert.match(init.headers["Content-Type"], /^text\/plain/);
  const body = JSON.parse(init.body);
  assert.equal(body.token, "あいことば");
  assert.equal(body.ops.length, 1);
  assert.equal(body.ops[0].kind, "shop");
});

test("圏外では送信待ちが残る", async () => {
  const s = configured();
  const f = fakeFetch(() => { throw new TypeError("Load failed"); });
  assert.deepEqual(await flush(s, f, false), { ok: false, error: "NETWORK" });
  assert.equal(s.outbox.length, 1);
  assert.equal(s.settings.lastSyncError, "NETWORK");
});

test("HTML が返ったら BAD_RESPONSE", async () => {
  const s = configured();
  const f = fakeFetch(() => ({ body: "<html><body>ログイン</body></html>" }));
  assert.deepEqual(await flush(s, f), { ok: false, error: "BAD_RESPONSE" });
  assert.equal(s.outbox.length, 1);
});

test("合言葉違い", async () => {
  const s = configured();
  const f = fakeFetch(() => ({ body: '{"ok":false,"error":"BAD_TOKEN"}' }));
  assert.deepEqual(await flush(s, f), { ok: false, error: "BAD_TOKEN" });
  assert.equal(s.outbox.length, 1);
  assert.equal(s.settings.lastSyncError, "BAD_TOKEN");
});

test("送信中に積まれた op は残る", async () => {
  const s = configured();
  const f = fakeFetch(() => {
    enqueue(s, { op: "upsert", kind: "record", id: "new", data: {} });
    return { body: '{"ok":true}' };
  });
  await flush(s, f);
  assert.deepEqual(s.outbox.map((o) => o.id), ["new"]);
});

test("送信中に同じ対象が更新されたら新しい方は残る", async () => {
  const s = configured();
  const shop = s.shops[0];
  const f = fakeFetch(() => {
    upsertShop(s, { ...shop, name: "A2" });
    return { body: '{"ok":true}' };
  });
  await flush(s, f);
  assert.equal(s.outbox.length, 1);
  assert.equal(s.outbox[0].data.name, "A2");
});

test("fetchDump は合言葉付き GET", async () => {
  const s = configured();
  const f = fakeFetch(() => ({ body: '{"ok":true,"records":[],"machines":[],"shops":[{"id":"x"}]}' }));
  const r = await fetchDump(s, f);
  assert.deepEqual(r, { ok: true, data: { records: [], machines: [], shops: [{ id: "x" }] } });
  assert.equal(f.calls[0].url, `${URL_}?action=dump&token=${encodeURIComponent("あいことば")}`);
});

test("fetchDump の失敗分類", async () => {
  const s = configured();
  assert.deepEqual(await fetchDump(s, fakeFetch(() => { throw new Error("x"); }), false), { ok: false, error: "NETWORK" });
  assert.deepEqual(await fetchDump(s, fakeFetch(() => ({ body: "<html>" }))), { ok: false, error: "BAD_RESPONSE" });
  s.settings.gasUrl = "";
  assert.deepEqual(await fetchDump(s, fakeFetch(() => ({ body: "{}" }))), { ok: false, error: "NOT_CONFIGURED" });
});

test("送信待ちがあると復元を止める", () => {
  const s = configured();
  assert.throws(() => restore(s, { records: [], machines: [], shops: [] }, { discardOutbox: false }), /OUTBOX_NOT_EMPTY/);
  assert.equal(s.shops.length, 1);
});

test("復元は記録を置き換え、カウント中と設定は保つ", () => {
  const s = configured();
  const m = upsertMachine(s, { name: "M", settings: ["1"], items: [] });
  startSession(s, { machineId: m.id, shopId: s.shops[0].id, startGames: null, startCounts: {} });
  const data = { records: [{ id: "r1", balance: 5 }], machines: [{ id: "m2" }], shops: [] };
  restore(s, data, { discardOutbox: true });
  assert.deepEqual(s.records, [{ id: "r1", balance: 5 }]);
  assert.deepEqual(s.machines, [{ id: "m2" }]);
  assert.deepEqual(s.shops, []);
  assert.deepEqual(s.outbox, []);
  assert.ok(s.session);
  assert.equal(s.settings.token, "あいことば");
});

test("エラーの日本語表示", () => {
  assert.equal(syncErrorMessage("NETWORK"), "通信できませんでした（圏外の可能性）");
  assert.equal(syncErrorMessage("BAD_TOKEN"), "合言葉が一致しません");
  assert.equal(syncErrorMessage("NOT_CONFIGURED"), "連携が設定されていません");
  assert.equal(syncErrorMessage("BAD_RESPONSE"), "スプレッドシートの公開設定を確認してください");
  assert.equal(syncErrorMessage("XYZ"), "送信に失敗しました（XYZ）");
});

test("電波があるのに届かないときは UNREACHABLE（公開設定の誤りもここに入る）", async () => {
  const s = configured();
  const f = fakeFetch(() => { throw new TypeError("Load failed"); });
  assert.deepEqual(await flush(s, f, true), { ok: false, error: "UNREACHABLE" });
  assert.equal(s.outbox.length, 1);
  assert.equal(s.settings.lastSyncError, "UNREACHABLE");
  assert.match(syncErrorMessage("UNREACHABLE"), /アクセスできるユーザー：全員/);
  assert.match(syncErrorMessage("UNREACHABLE"), /\/exec/);
});

test(`送信待ちは ${50} 件ずつ分けて送る`, async () => {
  assert.equal(BATCH_SIZE, 50);
  const s = configured();
  for (let i = 0; i < 119; i++) enqueue(s, { op: "upsert", kind: "record", id: `r${i}`, data: {} });
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  assert.deepEqual(await flush(s, f), { ok: true, sent: 120 });
  assert.deepEqual(f.calls.map((c) => JSON.parse(c.init.body).ops.length), [50, 50, 20]);
  assert.deepEqual(s.outbox, []);
});

test("途中で失敗したら、送れた分だけ消えて残りは残る", async () => {
  const s = configured();
  for (let i = 0; i < 99; i++) enqueue(s, { op: "upsert", kind: "record", id: `r${i}`, data: {} });
  let n = 0;
  const f = fakeFetch(() => (++n === 1 ? { body: '{"ok":true}' } : { body: '{"ok":false,"error":"BAD_TOKEN"}' }));
  assert.deepEqual(await flush(s, f), { ok: false, error: "BAD_TOKEN" });
  assert.equal(s.outbox.length, 50);
  assert.equal(s.outbox[0].id, "r49");
  assert.equal(typeof s.settings.lastSyncAt, "string");
});

test("ping は合言葉付き GET で接続を確かめる", async () => {
  const s = configured();
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  assert.deepEqual(await ping(s, f), { ok: true });
  assert.equal(f.calls[0].url, `${URL_}?action=ping&token=${encodeURIComponent("あいことば")}`);
  assert.deepEqual(await ping(s, fakeFetch(() => ({ body: '{"ok":false,"error":"BAD_TOKEN"}' }))), { ok: false, error: "BAD_TOKEN" });
  assert.deepEqual(await ping(s, fakeFetch(() => { throw new Error("x"); }), false), { ok: false, error: "NETWORK" });
  s.settings.gasUrl = "";
  assert.deepEqual(await ping(s, f), { ok: false, error: "NOT_CONFIGURED" });
});

test("合言葉が空なら送らない", async () => {
  const s = configured();
  s.settings.token = "";
  const f = fakeFetch(() => ({ body: '{"ok":true}' }));
  assert.deepEqual(await flush(s, f), { ok: false, error: "NOT_CONFIGURED" });
  assert.deepEqual(await ping(s, f), { ok: false, error: "NOT_CONFIGURED" });
  assert.equal(f.calls.length, 0);
});
