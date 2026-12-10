// 全データのファイル書き出し・読み込み（スプレッドシート連携の保険）
import { enqueue } from "./state.js";

export function exportJSON(state) {
  return JSON.stringify({
    app: "slot-tracker",
    version: 1,
    exportedAt: new Date().toISOString(),
    machines: state.machines,
    shops: state.shops,
    records: state.records,
  }, null, 1);
}

export function importJSON(state, text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("BAD_FILE");
  }
  if (!data || data.app !== "slot-tracker" || data.version !== 1) throw new Error("BAD_FILE");
  state.machines = Array.isArray(data.machines) ? data.machines : [];
  state.shops = Array.isArray(data.shops) ? data.shops : [];
  state.records = Array.isArray(data.records) ? data.records : [];
  for (const [kind, list] of [["machine", state.machines], ["shop", state.shops], ["record", state.records]]) {
    for (const x of list) enqueue(state, { op: "upsert", kind, id: x.id, data: x });
  }
}
