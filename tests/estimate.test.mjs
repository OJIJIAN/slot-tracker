import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, itemTrials, ownGames } from "../js/estimate.js";

const M = { id: "m", name: "テスト", settings: ["1", "6"], items: [
  { id: "big", name: "BIG", kind: "rate", base: "games", fromCounter: true, inputMode: "denominator", values: [1 / 300, 1 / 250], allowed: [] },
  { id: "suika", name: "BIG中スイカ", kind: "rate", base: "big", fromCounter: false, inputMode: "percent", values: [0.1, 0.3], allowed: [] },
  { id: "kakutei", name: "6確定", kind: "confirm", base: "games", fromCounter: false, inputMode: "percent", values: [], allowed: [false, true] },
] };
// BIG だけの機種（スイカ未カウントの影響を除いて検証する）
const MB = { ...M, items: [M.items[0]] };
const play = (o) => ({ startGames: null, startCounts: {}, currentGames: null, counts: {}, cashIn: 0, medalIn: 0, ...o });

test("ownGames", () => {
  assert.equal(ownGames(play({})), null);
  assert.equal(ownGames(play({ currentGames: 500 })), 500);
  assert.equal(ownGames(play({ startGames: 1000, currentGames: 1500 })), 500);
});

test("ゲーム数なし・逆転は no-games", () => {
  assert.deepEqual(estimate(M, play({})), { status: "no-games" });
  assert.deepEqual(estimate(M, play({ startGames: 1000, currentGames: 900 })), { status: "no-games" });
  assert.deepEqual(estimate(M, play({ startGames: 1000, currentGames: 1000 })), { status: "no-games" });
});

test("台データありの BIG は総ゲーム数と開始回数を含める", () => {
  assert.deepEqual(itemTrials(M, M.items[0], play({ startGames: 1000, startCounts: { big: 4 }, currentGames: 1500, counts: { big: 2 } })), { n: 1500, k: 6 });
});

test("台データの回数が空なら自分の分だけ", () => {
  assert.deepEqual(itemTrials(M, M.items[0], play({ startGames: 1000, currentGames: 1500, counts: { big: 2 } })), { n: 500, k: 2 });
});

test("基準が別項目なら、その項目の自分の回数が試行回数", () => {
  assert.deepEqual(itemTrials(M, M.items[1], play({ startGames: 1000, startCounts: { big: 4 }, currentGames: 1500, counts: { big: 5, suika: 2 } })), { n: 5, k: 2 });
});

test("BIG が多いほど設定6寄り、確率の合計は 1", () => {
  const r = estimate(MB, play({ currentGames: 3000, counts: { big: 15 } }));
  assert.equal(r.status, "ok");
  assert.ok(r.probs[1] > r.probs[0]);
  assert.ok(Math.abs(r.probs[0] + r.probs[1] - 1) < 1e-9);
});

test("手計算と一致", () => {
  const r = estimate(MB, play({ currentGames: 300, counts: { big: 1 } }));
  const l1 = Math.log(1 / 300) + 299 * Math.log(1 - 1 / 300);
  const l6 = Math.log(1 / 250) + 299 * Math.log(1 - 1 / 250);
  const mx = Math.max(l1, l6), e1 = Math.exp(l1 - mx), e6 = Math.exp(l6 - mx);
  assert.ok(Math.abs(r.probs[1] - e6 / (e1 + e6)) < 1e-9);
});

test("確定演出で設定1が 0%", () => {
  const r = estimate(M, play({ currentGames: 100, counts: { kakutei: 1 } }));
  assert.deepEqual(r.probs, [0, 1]);
});

test("全設定が外れたら all-excluded", () => {
  const M2 = { ...M, items: [{ ...M.items[2], allowed: [false, false] }] };
  assert.deepEqual(estimate(M2, play({ currentGames: 100, counts: { kakutei: 1 } })), { status: "all-excluded" });
});

test("数値が欠けた項目は無視（均等のまま）", () => {
  const M3 = { ...M, items: [{ ...M.items[0], values: [1 / 300, null] }] };
  assert.deepEqual(estimate(M3, play({ currentGames: 3000, counts: { big: 15 } })).probs, [0.5, 0.5]);
});

test("回数が試行回数を超える項目は無視", () => {
  const r = estimate(M, play({ currentGames: 100, counts: { big: 1, suika: 3 } }));
  const r2 = estimate(MB, play({ currentGames: 100, counts: { big: 1 } }));
  assert.deepEqual(r.probs, r2.probs);
});

test("大量のゲーム数でもあふれない", () => {
  const r = estimate(M, play({ currentGames: 80000, counts: { big: 300 } }));
  assert.equal(r.status, "ok");
  assert.ok(r.probs.every(Number.isFinite));
});

test("基準が別項目の項目も尤度に入る（BIG 中スイカが多いと設定6寄り）", () => {
  const r = estimate(M, play({ currentGames: 300, counts: { big: 1 } }));
  const r2 = estimate(M, play({ currentGames: 300, counts: { big: 1, suika: 1 } }));
  assert.ok(r2.probs[1] > r.probs[1]);
});
