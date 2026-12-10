// 共通ユーティリティ：数値の読み取り、確率の入出力、ID、日付

/** 全角・カンマ・空白混じりの入力を数値にする。読めなければ null。 */
export function parseNumber(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  const s = String(input).normalize("NFKC").replace(/[,\s]/g, "").replace(/[−－ー]/g, "-");
  if (s === "" || !/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 入力欄の文字列を発生確率 p（0<p≤1）にする。不正なら null。 */
export function toProbability(input, mode) {
  let s = String(input ?? "").normalize("NFKC").trim();
  if (mode === "percent") {
    s = s.replace(/%$/, "");
    const v = parseNumber(s);
    if (v === null || v <= 0 || v > 100) return null;
    return v / 100;
  }
  s = s.replace(/^1\s*\//, "");
  const d = parseNumber(s);
  if (d === null || d < 1) return null;
  return 1 / d;
}

/** 発生確率を入力欄に戻す文字列にする。 */
export function fromProbability(p, mode) {
  if (p === null || p === undefined || !(p > 0)) return "";
  const v = mode === "percent" ? p * 100 : 1 / p;
  return String(Number(v.toFixed(2)));
}

export function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** 端末の現地時刻で YYYY-MM-DD */
export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
