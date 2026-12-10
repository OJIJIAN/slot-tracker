import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STORAGE_KEY, emptyState, loadState, saveState, enqueue, upsertMachine, upsertShop,
  deleteMachine, deleteShop, startSession, updateSession, addCount, addCash,
  finishSession, cancelSession, upsertRecord, deleteRecord,
} from "../js/state.js";

function fakeStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const machine = () => ({ name: "ハナ", settings: ["1", "6"], items: [
  { id: "big", name: "BIG", kind: "rate", base: "games", fromCounter: true, inputMode: "denominator", values: [1 / 300, 1 / 250], allowed: [] },
] });
function setup() {
  const s = emptyState();
  const shop = upsertShop(s, { name: "A店", rate: 20 });
  const m = upsertMachine(s, machine());
  return { s, shop, m };
}

test("保存して読み戻すと同じ", () => {
  const st = fakeStorage();
  const { s } = setup();
  saveState(st, s);
  assert.deepEqual(loadState(st), s);
});

test("未保存なら空の状態", () => {
  assert.deepEqual(loadState(fakeStorage()), emptyState());
});

test("壊れた保存データは退避して空で始める", () => {
  const st = fakeStorage();
  st.setItem(STORAGE_KEY, "{bad");
  assert.deepEqual(loadState(st), emptyState());
  const backup = [...st.m.keys()].find((k) => k.startsWith(STORAGE_KEY + "-corrupt-"));
  assert.ok(backup);
  assert.equal(st.getItem(backup), "{bad");
});

test("upsert で id と更新日時が付く", () => {
  const { shop, m } = setup();
  assert.ok(shop.id && shop.updatedAt);
  assert.ok(m.id && m.updatedAt);
});

test("終了して記録で名前・単価を写し、あとの編集で変わらない", () => {
  const { s, shop, m } = setup();
  startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} });
  updateSession(s, { currentGames: 500 });
  addCount(s, "big", 1);
  addCash(s, 10000);
  const r = finishSession(s, { medalOut: 800, memo: "x" });
  assert.equal(r.machineName, "ハナ");
  assert.equal(r.shopName, "A店");
  assert.equal(r.rate, 20);
  assert.equal(r.balance, 6000);
  assert.equal(r.endGames, 500);
  assert.deepEqual(r.counts, { big: 1 });
  assert.deepEqual(r.items, [{ id: "big", name: "BIG" }]);
  assert.equal(r.memo, "x");
  assert.equal(s.session, null);
  assert.equal(s.records.length, 1);
  upsertShop(s, { ...shop, name: "B店", rate: 5 });
  deleteMachine(s, m.id);
  assert.equal(s.records[0].shopName, "A店");
  assert.equal(s.records[0].machineName, "ハナ");
  assert.equal(s.records[0].balance, 6000);
});

test("開始時は今日の日付、現在ゲーム数は開始時の値", () => {
  const { s, shop, m } = setup();
  const se = startSession(s, { machineId: m.id, shopId: shop.id, startGames: 1000, startCounts: { big: 4 } });
  assert.match(se.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(se.currentGames, 1000);
  assert.deepEqual(se.counts, {});
  assert.equal(se.cashIn, 0);
  assert.equal(se.medalIn, 0);
});

test("回数・投資は 0 未満にならない", () => {
  const { s, shop, m } = setup();
  startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} });
  addCount(s, "big", -1);
  assert.equal(s.session.counts.big, 0);
  addCash(s, -1000);
  assert.equal(s.session.cashIn, 0);
});

test("カウント中の機種・店は削除できない", () => {
  const { s, shop, m } = setup();
  startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} });
  assert.throws(() => deleteMachine(s, m.id), /IN_USE/);
  assert.throws(() => deleteShop(s, shop.id), /IN_USE/);
  cancelSession(s);
  assert.equal(s.session, null);
  assert.equal(s.records.length, 0);
  deleteShop(s, shop.id);
  assert.equal(s.shops.length, 0);
});

test("進行中があると新しく始められない", () => {
  const { s, shop, m } = setup();
  startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} });
  assert.throws(() => startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} }), /SESSION_EXISTS/);
});

test("同じ対象の送信待ちはまとめる", () => {
  const s = emptyState();
  const shop = upsertShop(s, { name: "A", rate: 20 });
  upsertShop(s, { ...shop, name: "A2" });
  assert.equal(s.outbox.length, 1);
  assert.equal(s.outbox[0].data.name, "A2");
  deleteShop(s, shop.id);
  assert.deepEqual(s.outbox, [{ op: "delete", kind: "shop", id: shop.id }]);
});

test("enqueue は同じ kind+id の古い op を除いて末尾へ", () => {
  const s = emptyState();
  enqueue(s, { op: "upsert", kind: "record", id: "a", data: {} });
  enqueue(s, { op: "upsert", kind: "shop", id: "a", data: {} });
  enqueue(s, { op: "delete", kind: "record", id: "a" });
  assert.deepEqual(s.outbox.map((o) => o.kind + o.op), ["shopupsert", "recorddelete"]);
});

test("記録の編集で収支を再計算、削除で消える", () => {
  const { s, shop, m } = setup();
  startSession(s, { machineId: m.id, shopId: shop.id, startGames: null, startCounts: {} });
  addCash(s, 1000);
  const r = finishSession(s, { medalOut: 0, memo: "" });
  const r2 = upsertRecord(s, { ...r, medalOut: 100 });
  assert.equal(r2.balance, 1000);
  assert.equal(s.records[0].balance, 1000);
  deleteRecord(s, r.id);
  assert.equal(s.records.length, 0);
  assert.deepEqual(s.outbox.at(-1), { op: "delete", kind: "record", id: r.id });
});
