import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, upsertShop, upsertMachine } from "../js/state.js";
import { exportJSON, importJSON } from "../js/backup.js";

test("書き出し→読み込みで同じデータ、全件が送信待ちに入る", () => {
  const a = emptyState();
  upsertShop(a, { name: "A", rate: 20 });
  upsertMachine(a, { name: "M", settings: ["1"], items: [] });
  a.records.push({ id: "r1", balance: 100 });
  const text = exportJSON(a);
  const parsed = JSON.parse(text);
  assert.equal(parsed.app, "slot-tracker");
  assert.equal(parsed.version, 1);
  assert.equal(typeof parsed.exportedAt, "string");

  const b = emptyState();
  importJSON(b, text);
  assert.deepEqual(b.shops, a.shops);
  assert.deepEqual(b.machines, a.machines);
  assert.deepEqual(b.records, a.records);
  assert.equal(b.outbox.length, 3);
  assert.ok(b.outbox.every((o) => o.op === "upsert"));
});

test("別アプリのファイルや壊れたファイルは BAD_FILE", () => {
  const s = emptyState();
  assert.throws(() => importJSON(s, "{bad"), /BAD_FILE/);
  assert.throws(() => importJSON(s, JSON.stringify({ app: "other", version: 1 })), /BAD_FILE/);
  assert.throws(() => importJSON(s, JSON.stringify({ app: "slot-tracker", version: 2 })), /BAD_FILE/);
});
