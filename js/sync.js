// Google スプレッドシート（Apps Script ウェブアプリ）との送受信

export const BATCH_SIZE = 50;

const isOnline = () => globalThis.navigator?.onLine ?? true;

// ブラウザでは、公開設定の誤り（ログイン画面へのリダイレクト、/dev の URL、スクリプト内のエラー）も
// CORS で読めないため fetch の失敗になる。電波があるのに失敗したときは UNREACHABLE として区別する。
async function call(fetchFn, url, init, online) {
  let res;
  try {
    res = await fetchFn(url, init);
  } catch {
    return { ok: false, error: online ? "UNREACHABLE" : "NETWORK" };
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

/** 送信待ちを BATCH_SIZE 件ずつ送る。成功した分だけ取り除き、失敗したらそこで止める。 */
export async function flush(state, fetchFn = globalThis.fetch, online = isOnline()) {
  const { gasUrl, token } = state.settings;
  if (!gasUrl || !token) return { ok: false, error: "NOT_CONFIGURED" };
  const ops = state.outbox.slice();
  let sent = 0;
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    const chunk = ops.slice(i, i + BATCH_SIZE);
    const r = await call(fetchFn, gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token, ops: chunk }),
    }, online);
    if (!r.ok) {
      state.settings.lastSyncError = r.error;
      return { ok: false, error: r.error };
    }
    const done = new Set(chunk);
    state.outbox = state.outbox.filter((o) => !done.has(o));
    state.settings.lastSyncAt = new Date().toISOString();
    state.settings.lastSyncError = null;
    sent += chunk.length;
  }
  return { ok: true, sent };
}

/** 接続と合言葉を確かめる（送信待ちが空のときの「今すぐ送信」用） */
export async function ping(state, fetchFn = globalThis.fetch, online = isOnline()) {
  const { gasUrl, token } = state.settings;
  if (!gasUrl || !token) return { ok: false, error: "NOT_CONFIGURED" };
  const r = await call(fetchFn, `${gasUrl}?action=ping&token=${encodeURIComponent(token)}`, { method: "GET" }, online);
  return r.ok ? { ok: true } : r;
}

/** スプレッドシートの全データを取得する */
export async function fetchDump(state, fetchFn = globalThis.fetch, online = isOnline()) {
  const { gasUrl, token } = state.settings;
  if (!gasUrl) return { ok: false, error: "NOT_CONFIGURED" };
  const r = await call(fetchFn, `${gasUrl}?action=dump&token=${encodeURIComponent(token)}`, { method: "GET" }, online);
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
  UNREACHABLE: "送信できませんでした。電波が弱いか、Apps Script の公開設定が違う可能性があります（アクセスできるユーザー：全員、URL が /exec で終わる）",
  BAD_RESPONSE: "スプレッドシートの公開設定を確認してください",
  BAD_TOKEN: "合言葉が一致しません",
};

export function syncErrorMessage(code) {
  return MESSAGES[code] || `送信に失敗しました（${code}）`;
}
