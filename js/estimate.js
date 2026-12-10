// 設定推測：事前確率均等の二項尤度。項目は独立とみなし、対数で計算する。

/** 自分が回したゲーム数（開始時の台データとの差）。現在値が未入力なら null。 */
export function ownGames(play) {
  if (play.currentGames === null || play.currentGames === undefined) return null;
  return play.currentGames - (play.startGames ?? 0);
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** 項目の試行回数 n と出現回数 k */
export function itemTrials(machine, item, play) {
  const counts = play.counts || {};
  const startCounts = play.startCounts || {};
  const own = counts[item.id] ?? 0;
  if (item.base && item.base !== "games") {
    return { n: counts[item.base] ?? 0, k: own };
  }
  if (item.fromCounter && isNum(play.startGames) && isNum(startCounts[item.id])) {
    return { n: play.currentGames ?? 0, k: startCounts[item.id] + own };
  }
  return { n: ownGames(play) ?? 0, k: own };
}

/**
 * @returns {{status:"ok", probs:number[]} | {status:"no-games"} | {status:"all-excluded"}}
 */
export function estimate(machine, play) {
  const g = ownGames(play);
  if (g === null || g <= 0) return { status: "no-games" };
  const size = machine.settings.length;
  const ll = new Array(size).fill(0);
  const counts = play.counts || {};

  for (const item of machine.items) {
    if (item.kind === "confirm") {
      if ((counts[item.id] ?? 0) > 0) {
        for (let i = 0; i < size; i++) if (item.allowed?.[i] !== true) ll[i] = -Infinity;
      }
      continue;
    }
    const { n, k } = itemTrials(machine, item, play);
    if (n <= 0 || k < 0 || k > n) continue;
    const vals = item.values || [];
    if (vals.length < size || vals.slice(0, size).some((p) => !isNum(p) || p <= 0 || p > 1)) continue;
    for (let i = 0; i < size; i++) {
      const p = vals[i];
      const miss = n - k;
      const lMiss = p === 1 ? (miss > 0 ? -Infinity : 0) : miss * Math.log1p(-p);
      ll[i] += k * Math.log(p) + lMiss;
    }
  }

  const max = Math.max(...ll);
  if (max === -Infinity) return { status: "all-excluded" };
  const e = ll.map((l) => Math.exp(l - max));
  const sum = e.reduce((a, b) => a + b, 0);
  return { status: "ok", probs: e.map((x) => x / sum) };
}
