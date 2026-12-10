import { test } from "node:test";
import assert from "node:assert/strict";
import { recordBalance, monthRange, summarize } from "../js/money.js";

const rec = (date, shopName, machineName, balance) => ({ date, shopName, machineName, balance });

test("recordBalance", () => {
  assert.equal(recordBalance({ rate: 20, cashIn: 10000, medalIn: 0, medalOut: 1500 }), 20000);
  assert.equal(recordBalance({ rate: 17.86, cashIn: 5000, medalIn: 100, medalOut: 0 }), -6786);
  assert.equal(recordBalance({ rate: 20, cashIn: 1000 }), -1000);
});

test("monthRange", () => {
  assert.deepEqual(monthRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
});

test("日別は合計、勝率は日単位、店別・機種別は記録単位", () => {
  const rs = [rec("2026-12-01", "A", "ハナ", 5000), rec("2026-12-01", "A", "沖", -8000),
    rec("2026-12-02", "B", "ハナ", 3000), rec("2026-11-30", "A", "ハナ", 999)];
  const s = summarize(rs, monthRange("2026-12"));
  assert.equal(s.total, 0);
  assert.equal(s.count, 3);
  assert.deepEqual(s.days, [{ date: "2026-12-01", total: -3000 }, { date: "2026-12-02", total: 3000 }]);
  assert.equal(s.dayCount, 2);
  assert.equal(s.dayWins, 1);
  assert.deepEqual(s.byMachine, [{ name: "ハナ", total: 8000, count: 2, wins: 2 }, { name: "沖", total: -8000, count: 1, wins: 0 }]);
  assert.deepEqual(s.byShop.map((r) => r.name), ["B", "A"]);
});

test("収支 0 は勝ちに数えない、範囲なしは全期間", () => {
  const s = summarize([rec("2026-12-01", "A", "ハナ", 0), rec("2025-01-01", "A", "ハナ", 100)]);
  assert.equal(s.count, 2);
  assert.equal(s.dayWins, 1);
  assert.equal(s.byShop[0].wins, 1);
});

test("記録なし", () => {
  assert.deepEqual(summarize([]), { total: 0, count: 0, dayCount: 0, dayWins: 0, days: [], byShop: [], byMachine: [] });
});
