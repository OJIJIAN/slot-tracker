import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNumber, toProbability, fromProbability, todayISO, newId } from "../js/util.js";

test("parseNumber は全角・カンマ・空白を読む", () => {
  assert.equal(parseNumber("３２４０"), 3240);
  assert.equal(parseNumber(" 3,240 "), 3240);
  assert.equal(parseNumber("１．５"), 1.5);
  assert.equal(parseNumber("－５"), -5);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber("abc"), null);
  assert.equal(parseNumber("12abc"), null);
  assert.equal(parseNumber(null), null);
  assert.equal(parseNumber(undefined), null);
  assert.equal(parseNumber(12), 12);
  assert.equal(parseNumber(NaN), null);
});

test("toProbability", () => {
  assert.equal(toProbability("287.4", "denominator"), 1 / 287.4);
  assert.equal(toProbability("1/287.4", "denominator"), 1 / 287.4);
  assert.equal(toProbability("１／２８７．４", "denominator"), 1 / 287.4);
  assert.equal(toProbability("30", "percent"), 0.3);
  assert.equal(toProbability("30%", "percent"), 0.3);
  assert.equal(toProbability("0", "denominator"), null);
  assert.equal(toProbability("0.5", "denominator"), null);
  assert.equal(toProbability("120", "percent"), null);
  assert.equal(toProbability("0", "percent"), null);
  assert.equal(toProbability("", "percent"), null);
});

test("fromProbability", () => {
  assert.equal(fromProbability(1 / 287.4, "denominator"), "287.4");
  assert.equal(fromProbability(1 / 6.02, "denominator"), "6.02");
  assert.equal(fromProbability(0.3, "percent"), "30");
  assert.equal(fromProbability(0.125, "percent"), "12.5");
  assert.equal(fromProbability(null, "percent"), "");
});

test("todayISO と newId", () => {
  assert.equal(todayISO(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.match(todayISO(), /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(newId(), newId());
});
