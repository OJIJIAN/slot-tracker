// Google スプレッドシート（Apps Script ウェブアプリ）との送受信

async function call(fetchFn, url, init) {
  let res;
  try {
    res = await fetchFn(url, init);
  } catch {
    return { ok: false, error: "NETWORK" };
  }
  let body;
  try {
    body = JSON.parse(await res.text());
  } catch {
    return { ok: false, error: "BAD_RESPONSE" };
  }
  if (!body || typeof body !== "object") return { ok: false, error: "BAD_RESPONSE" };
  if (body.ok !== true) return { ok: false, error: String(body.error || "UNKNOWN") };
  return { ok: true, body };
}

/** 送信待ちをまとめて送る。成功したら送った分だけ取り除く。 */
export async function flush(state, fetchFn = globalThis.fetch) {
  const { gasUrl, token } = state.settings;
  if (!gasUrl) return { ok: false, error: "NOT_CONFIGURED" };
  const ops = state.outbox.slice();
  if (ops.length === 0) return { ok: true, sent: 0 };
  const r = await call(fetchFn, gasUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ token, ops }),
  });
  if (!r.ok) {
    state.settings.lastSyncError = r.error;
    return { ok: false, error: r.error };
  }
  const sent = new Set(ops);
  state.outbox = state.outbox.filter((o) => !sent.has(o));
  state.settings.lastSyncAt = new Date().toISOString();
  state.settings.lastSyncError = null;
  return { ok: true, sent: ops.length };
}

/** スプレッドシートの全データを取得する */
export async function fetchDump(state, fetchFn = globalThis.fetch) {
  const { gasUrl, token } = state.settings;
  if (!gasUrl) return { ok: false, error: "NOT_CONFIGURED" };
  const r = await call(fetchFn, `${gasUrl}?action=dump&token=${encodeURIComponent(token)}`, { method: "GET" });
  if (!r.ok) return r;
  const { records = [], machines = [], shops = [] } = r.body;
  return { ok: true, data: { records, machines, shops } };
}

/** 取得したデータで端末のデータを置き換える。未送信があれば discardOutbox が必要。 */
export function restore(state, data, { discardOutbox }) {
  if (state.outbox.length > 0 && !discardOutbox) throw new Error("OUTBOX_NOT_EMPTY");
  state.records = data.records || [];
  state.machines = data.machines || [];
  state.shops = data.shops || [];
  state.outbox = [];
}

const MESSAGES = {
  NOT_CONFIGURED: "連携が設定されていません",
  NETWORK: "通信できませんでした（圏外の可能性）",
  BAD_RESPONSE: "スプレッドシートの公開設定を確認してください",
  BAD_TOKEN: "合言葉が一致しません",
};

export function syncErrorMessage(code) {
  return MESSAGES[code] || `送信に失敗しました（${code}）`;
}
