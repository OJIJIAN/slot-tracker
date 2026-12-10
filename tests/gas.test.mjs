import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const CODE = readFileSync(new URL("../gas/Code.gs", import.meta.url), "utf8")
  .replace(/const TOKEN = ".*?";/, 'const TOKEN = "secret";');

function fakeSheet(name) {
  const rows = [];
  return {
    name, rows,
    reads: 0, writes: 0,
    getDataRange() { this.reads++; return { getValues: () => rows.map((r) => r.slice()) }; },
    getLastRow: () => rows.length,
    appendRow: (r) => { rows.push([...r]); },
    getRange(row, col, nr, nc) {
      const sheet = this;
      return {
        setValues: (vals) => {
          sheet.writes++;
          assert.equal(vals.length, nr);
          for (let i = 0; i < nr; i++) {
            rows[row - 1 + i] = rows[row - 1 + i] || [];
            for (let j = 0; j < nc; j++) rows[row - 1 + i][col - 1 + j] = vals[i][j];
          }
        },
      };
    },
    deleteRow: (row) => { rows.splice(row - 1, 1); },
  };
}
function load() {
  const sheets = new Map();
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = fakeSheet(n); sheets.set(n, s); return s; },
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    JSON,
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return { ctx, sheets };
}
const post = (ctx, body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
const get = (ctx, params) => JSON.parse(ctx.doGet({ parameter: params }).text);

const record = (o = {}) => ({
  id: "r1", date: "2026-12-01", shopName: "A店", machineName: "ハナ", startGames: 2000, endGames: 3240,
  items: [{ id: "big", name: "BIG" }, { id: "reg", name: "REG" }], counts: { big: 13, reg: 9 }, startCounts: {},
  cashIn: 10000, medalIn: 0, medalOut: 1500, balance: 20000, memo: "良台", updatedAt: "2026-12-01T10:00:00Z", ...o,
});

test("合言葉違いは拒否", () => {
  const { ctx } = load();
  assert.deepEqual(post(ctx, { token: "x", ops: [] }), { ok: false, error: "BAD_TOKEN" });
  assert.deepEqual(get(ctx, { action: "dump", token: "x" }), { ok: false, error: "BAD_TOKEN" });
});

test("初回でシートと見出しを作る", () => {
  const { ctx, sheets } = load();
  assert.equal(post(ctx, { token: "secret", ops: [] }).ok, true);
  assert.deepEqual(sheets.get("記録").rows[0], ["id", "日付", "店", "機種", "開始G", "終了G", "自分G", "項目", "現金投資", "貯メダル投資", "回収枚数", "収支", "メモ", "更新日時", "json"]);
  assert.deepEqual(sheets.get("機種").rows[0], ["id", "機種名", "更新日時", "json"]);
  assert.deepEqual(sheets.get("店").rows[0], ["id", "店名", "交換単価", "更新日時", "json"]);
});

test("記録シートは人が読める列で並ぶ", () => {
  const { ctx, sheets } = load();
  assert.deepEqual(post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "record", id: "r1", data: record() }] }), { ok: true, applied: 1 });
  const row = sheets.get("記録").rows[1];
  assert.deepEqual(row.slice(0, 14), ["r1", "2026-12-01", "A店", "ハナ", 2000, 3240, 1240, "BIG:13, REG:9", 10000, 0, 1500, 20000, "良台", "2026-12-01T10:00:00Z"]);
  assert.deepEqual(JSON.parse(row[14]), record());
});

test("開始G が空なら自分G は終了G", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "record", id: "r1", data: record({ startGames: null }) }] });
  assert.equal(sheets.get("記録").rows[1][6], 3240);
});

test("同じ id は上書き、行は増えない", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "shop", id: "s1", data: { id: "s1", name: "A", rate: 20, updatedAt: "t1" } }] });
  post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "shop", id: "s1", data: { id: "s1", name: "B", rate: 5, updatedAt: "t2" } }] });
  const rows = sheets.get("店").rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].slice(0, 4), ["s1", "B", 5, "t2"]);
});

test("数式として解釈される文字は無害化", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "record", id: "r1", data: record({ memo: "=1+1", shopName: "+店" }) }] });
  const row = sheets.get("記録").rows[1];
  assert.equal(row[12], "'=1+1");
  assert.equal(row[2], "'+店");
});

test("delete で行が消える", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [
    { op: "upsert", kind: "machine", id: "m1", data: { id: "m1", name: "ハナ", updatedAt: "t" } },
    { op: "upsert", kind: "machine", id: "m2", data: { id: "m2", name: "沖", updatedAt: "t" } },
    { op: "delete", kind: "machine", id: "m1" },
    { op: "delete", kind: "machine", id: "nai" },
  ] });
  assert.deepEqual(sheets.get("機種").rows.map((r) => r[0]), ["id", "m2"]);
});

test("dump で json 列から全件が戻る", () => {
  const { ctx } = load();
  post(ctx, { token: "secret", ops: [
    { op: "upsert", kind: "record", id: "r1", data: record() },
    { op: "upsert", kind: "shop", id: "s1", data: { id: "s1", name: "A", rate: 20, updatedAt: "t" } },
  ] });
  assert.deepEqual(get(ctx, { action: "dump", token: "secret" }), {
    ok: true, records: [record()], machines: [], shops: [{ id: "s1", name: "A", rate: 20, updatedAt: "t" }],
  });
});

test("不正な本文", () => {
  const { ctx } = load();
  assert.deepEqual(JSON.parse(ctx.doPost({ postData: { contents: "{bad" } }).text), { ok: false, error: "BAD_REQUEST" });
});

test("ping", () => {
  const { ctx } = load();
  assert.deepEqual(get(ctx, { action: "ping", token: "secret" }), { ok: true });
});

test("たくさんの op でもシートの読み込みは 1 回、新しい行はまとめて書く", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [{ op: "upsert", kind: "record", id: "r0", data: record({ id: "r0" }) }] });
  const sh = sheets.get("記録");
  sh.reads = 0; sh.writes = 0;
  const ops = [];
  for (let i = 0; i < 300; i++) ops.push({ op: "upsert", kind: "record", id: `r${i}`, data: record({ id: `r${i}`, balance: i }) });
  assert.deepEqual(post(ctx, { token: "secret", ops }), { ok: true, applied: 300 });
  assert.equal(sh.reads, 1);
  assert.ok(sh.writes <= 2, `writes=${sh.writes}`);
  assert.equal(sh.rows.length, 301);
  assert.equal(JSON.parse(sh.rows[1][14]).balance, 0);
  assert.equal(JSON.parse(sh.rows[300][14]).balance, 299);
});

test("同じリクエスト内で追加してから削除・更新しても正しい", () => {
  const { ctx, sheets } = load();
  post(ctx, { token: "secret", ops: [
    { op: "upsert", kind: "shop", id: "a", data: { id: "a", name: "A", rate: 20, updatedAt: "t" } },
    { op: "upsert", kind: "shop", id: "b", data: { id: "b", name: "B", rate: 20, updatedAt: "t" } },
    { op: "upsert", kind: "shop", id: "a", data: { id: "a", name: "A2", rate: 20, updatedAt: "t" } },
    { op: "delete", kind: "shop", id: "b" },
    { op: "upsert", kind: "shop", id: "c", data: { id: "c", name: "C", rate: 20, updatedAt: "t" } },
  ] });
  assert.deepEqual(sheets.get("店").rows.map((r) => r.slice(0, 2)), [["id", "店名"], ["a", "A2"], ["c", "C"]]);
});
