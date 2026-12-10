// 収支の計算と集計

/** 回収枚数×交換単価 − 現金投資 − 貯メダル投資×交換単価（円、四捨五入） */
export function recordBalance(r) {
  const rate = r.rate || 0;
  return Math.round((r.medalOut || 0) * rate - (r.cashIn || 0) - (r.medalIn || 0) * rate);
}

export function monthRange(ym) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}

function groupRows(records, key) {
  const map = new Map();
  for (const r of records) {
    const name = r[key] || "（不明）";
    const row = map.get(name) || { name, total: 0, count: 0, wins: 0 };
    row.total += r.balance;
    row.count += 1;
    if (r.balance > 0) row.wins += 1;
    map.set(name, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function summarize(records, range = {}) {
  const inRange = records.filter((r) =>
    (!range.from || r.date >= range.from) && (!range.to || r.date <= range.to));
  const dayMap = new Map();
  for (const r of inRange) dayMap.set(r.date, (dayMap.get(r.date) || 0) + r.balance);
  const days = [...dayMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, total]) => ({ date, total }));
  return {
    total: inRange.reduce((a, r) => a + r.balance, 0),
    count: inRange.length,
    dayCount: days.length,
    dayWins: days.filter((d) => d.total > 0).length,
    days,
    byShop: groupRows(inRange, "shopName"),
    byMachine: groupRows(inRange, "machineName"),
  };
}
