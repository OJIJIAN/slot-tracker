// アプリ全体の状態、保存、操作。操作は state を直接書き換え、保存は呼び出し側が行う。
import { newId, todayISO } from "./util.js";
import { recordBalance } from "./money.js";

export const STORAGE_KEY = "slot-tracker-v1";

export function emptyState() {
  return {
    version: 1,
    machines: [],
    shops: [],
    records: [],
    session: null,
    outbox: [],
    settings: { gasUrl: "", token: "", lastSyncAt: null, lastSyncError: null },
  };
}

export function loadState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null || raw === undefined) return emptyState();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") throw new Error("bad");
    const base = emptyState();
    return { ...base, ...parsed, settings: { ...base.settings, ...(parsed.settings || {}) } };
  } catch {
    storage.setItem(`${STORAGE_KEY}-corrupt-${Date.now()}`, raw);
    return emptyState();
  }
}

export function saveState(storage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function enqueue(state, op) {
  state.outbox = state.outbox.filter((o) => !(o.kind === op.kind && o.id === op.id));
  state.outbox.push(op);
}

const now = () => new Date().toISOString();

function upsertIn(state, listKey, kind, obj) {
  const item = { ...obj, id: obj.id || newId(), updatedAt: now() };
  const list = state[listKey];
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
  enqueue(state, { op: "upsert", kind, id: item.id, data: item });
  return item;
}

function deleteIn(state, listKey, kind, id) {
  state[listKey] = state[listKey].filter((x) => x.id !== id);
  enqueue(state, { op: "delete", kind, id });
}

export const upsertMachine = (state, m) => upsertIn(state, "machines", "machine", m);
export const upsertShop = (state, s) => upsertIn(state, "shops", "shop", s);

export function deleteMachine(state, id) {
  if (state.session && state.session.machineId === id) throw new Error("IN_USE");
  deleteIn(state, "machines", "machine", id);
}

export function deleteShop(state, id) {
  if (state.session && state.session.shopId === id) throw new Error("IN_USE");
  deleteIn(state, "shops", "shop", id);
}

export function startSession(state, { machineId, shopId, startGames, startCounts }) {
  if (state.session) throw new Error("SESSION_EXISTS");
  state.session = {
    id: newId(),
    machineId,
    shopId,
    date: todayISO(),
    startGames: startGames ?? null,
    startCounts: { ...(startCounts || {}) },
    currentGames: startGames ?? null,
    counts: {},
    cashIn: 0,
    medalIn: 0,
  };
  return state.session;
}

export function updateSession(state, patch) {
  if (!state.session) return;
  Object.assign(state.session, patch);
}

export function addCount(state, itemId, delta) {
  if (!state.session) return;
  const c = state.session.counts;
  c[itemId] = Math.max(0, (c[itemId] ?? 0) + delta);
}

export function addCash(state, yen) {
  if (!state.session) return;
  state.session.cashIn = Math.max(0, (state.session.cashIn || 0) + yen);
}

export function finishSession(state, { medalOut, memo }) {
  const se = state.session;
  if (!se) throw new Error("NO_SESSION");
  const m = state.machines.find((x) => x.id === se.machineId);
  const sh = state.shops.find((x) => x.id === se.shopId);
  const t = now();
  const record = {
    id: se.id,
    date: se.date,
    machineId: se.machineId,
    machineName: m ? m.name : "",
    shopId: se.shopId,
    shopName: sh ? sh.name : "",
    rate: sh ? sh.rate : 0,
    items: m ? m.items.map((it) => ({ id: it.id, name: it.name })) : [],
    startGames: se.startGames,
    endGames: se.currentGames,
    startCounts: { ...se.startCounts },
    counts: { ...se.counts },
    cashIn: se.cashIn || 0,
    medalIn: se.medalIn || 0,
    medalOut: medalOut || 0,
    memo: memo || "",
    createdAt: t,
    updatedAt: t,
  };
  record.balance = recordBalance(record);
  state.records.push(record);
  enqueue(state, { op: "upsert", kind: "record", id: record.id, data: record });
  state.session = null;
  return record;
}

export function cancelSession(state) {
  state.session = null;
}

export function upsertRecord(state, r) {
  const rec = { ...r, updatedAt: now() };
  rec.balance = recordBalance(rec);
  const i = state.records.findIndex((x) => x.id === rec.id);
  if (i >= 0) state.records[i] = rec; else state.records.push(rec);
  enqueue(state, { op: "upsert", kind: "record", id: rec.id, data: rec });
  return rec;
}

export function deleteRecord(state, id) {
  deleteIn(state, "records", "record", id);
}
