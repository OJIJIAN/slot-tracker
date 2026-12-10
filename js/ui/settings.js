// 設定画面：店登録・機種登録・スプレッドシート連携・ファイルバックアップ
import { h } from "./dom.js";
import { parseNumber, toProbability, fromProbability, newId } from "../util.js";
import { upsertMachine, upsertShop, deleteMachine, deleteShop } from "../state.js";
import { fetchDump, restore, syncErrorMessage, ping } from "../sync.js";
import { exportJSON, importJSON } from "../backup.js";
import { todayISO } from "../util.js";

const GUIDE_URL = "https://github.com/OJIJIAN/slot-tracker/blob/main/docs/setup-guide.md";
let view = { mode: "list" };
let syncListener = null;

export function render(root, ctx) {
  if (view.mode === "shop") return renderShopEditor(root, ctx);
  if (view.mode === "machine") return renderMachineEditor(root, ctx);
  renderList(root, ctx);
}

// ---------------- 一覧 ----------------
function renderList(root, ctx) {
  const { state } = ctx;
  root.append(h("h1", {}, "設定"));

  root.append(h("h2", {}, "店"));
  root.append(h("div", { class: "list" },
    state.shops.map((s) => h("button", { testid: "shop-item", onclick: () => openShop(ctx, s) },
      h("span", {}, s.name), h("span", { class: "muted" }, `${s.rate}円/枚`))),
    state.shops.length ? null : h("p", { class: "muted" }, "まだ店がありません")));
  root.append(h("div", { class: "actions" }, h("button", { testid: "shop-new", onclick: () => openShop(ctx, null) }, "＋ 店を追加")));

  root.append(h("h2", {}, "機種"));
  root.append(h("div", { class: "list" },
    state.machines.map((m) => h("button", { testid: "machine-item", onclick: () => openMachine(ctx, m) },
      h("span", {}, m.name), h("span", { class: "muted" }, `${m.items.length}項目`))),
    state.machines.length ? null : h("p", { class: "muted" }, "まだ機種がありません")));
  root.append(h("div", { class: "actions" }, h("button", { testid: "machine-new", onclick: () => openMachine(ctx, null) }, "＋ 機種を追加")));

  renderSync(root, ctx);
  renderBackup(root, ctx);
}

// ---------------- 店 ----------------
function openShop(ctx, shop) {
  view = { mode: "shop", draft: shop ? { ...shop, rateText: String(shop.rate) } : { name: "", rateText: "20" }, error: "" };
  ctx.rerender();
}

function renderShopEditor(root, ctx) {
  const d = view.draft;
  root.append(h("h1", {}, d.id ? "店を編集" : "店を追加"));
  root.append(h("label", { class: "field" }, "店名",
    h("input", { testid: "shop-name", value: d.name, oninput: (e) => { d.name = e.target.value; } })));
  root.append(h("label", { class: "field" }, "交換単価（円/枚）　等価=20、5.6枚交換=17.86",
    h("input", { testid: "shop-rate", inputmode: "decimal", value: d.rateText, oninput: (e) => { d.rateText = e.target.value; } })));
  if (view.error) root.append(h("p", { class: "error" }, view.error));
  root.append(h("div", { class: "actions" },
    h("button", { onclick: () => { view = { mode: "list" }; ctx.rerender(); } }, "戻る"),
    d.id ? h("button", { class: "danger", onclick: () => removeShop(ctx, d.id) }, "削除") : null,
    h("button", { class: "primary", testid: "shop-save", onclick: () => saveShop(ctx) }, "保存")));
}

function saveShop(ctx) {
  const d = view.draft;
  const rate = parseNumber(d.rateText);
  if (!d.name.trim()) { view.error = "店名を入れてください"; return ctx.rerender(); }
  if (rate === null || rate <= 0) { view.error = "交換単価を数字で入れてください"; return ctx.rerender(); }
  const shop = { name: d.name.trim(), rate };
  if (d.id) shop.id = d.id;
  upsertShop(ctx.state, shop);
  ctx.save();
  view = { mode: "list" };
  ctx.rerender();
}

function removeShop(ctx, id) {
  if (!confirm("この店を削除しますか？（過去の記録は残ります）")) return;
  try {
    deleteShop(ctx.state, id);
  } catch (e) {
    if (e.message === "IN_USE") { view.error = "カウント中のため削除できません"; return ctx.rerender(); }
    throw e;
  }
  ctx.save();
  view = { mode: "list" };
  ctx.rerender();
}

// ---------------- 機種 ----------------
function parseSettings(text) {
  return String(text).normalize("NFKC").split(/[,、\s]+/).map((s) => s.trim()).filter(Boolean);
}

function toDraftItem(it, size) {
  const mode = it.inputMode || "denominator";
  return {
    id: it.id, name: it.name, kind: it.kind || "rate", base: it.base || "games",
    fromCounter: !!it.fromCounter, inputMode: mode,
    valueText: Array.from({ length: size }, (_, i) => fromProbability(it.values?.[i] ?? null, mode)),
    allowed: Array.from({ length: size }, (_, i) => !!it.allowed?.[i]),
  };
}

function openMachine(ctx, m, { copy = false } = {}) {
  const settings = m ? m.settings.slice() : ["1", "2", "3", "4", "5", "6"];
  let items = m ? m.items.map((it) => toDraftItem(it, settings.length)) : [];
  if (copy) {
    const idMap = new Map(items.map((it) => [it.id, newId()]));
    items = items.map((it) => ({ ...it, id: idMap.get(it.id), base: idMap.get(it.base) || "games" }));
  }
  view = {
    mode: "machine",
    error: "",
    draft: {
      id: m && !copy ? m.id : undefined,
      name: m ? (copy ? `${m.name}（コピー）` : m.name) : "",
      settings,
      settingsText: settings.join(","),
      items,
    },
    source: m && !copy ? m : null,
  };
  ctx.rerender();
}

/** 設定の並びの入力を下書きに反映する。変わったら true。 */
function applySettings(d) {
  const s = parseSettings(d.settingsText);
  if (!s.length || s.join(",") === d.settings.join(",")) return false;
  d.settings = s;
  for (const it of d.items) {
    it.valueText = grow(it.valueText, s.length, "");
    it.allowed = grow(it.allowed, s.length, false);
  }
  return true;
}

/** 入力途中で設定が一時的に減っても値を失わないよう、配列は伸ばすだけにする（保存時に切り詰める） */
function grow(arr, n, fill) {
  return arr.length >= n ? arr : resize(arr, n, fill);
}

function resize(arr, n, fill) {
  return Array.from({ length: n }, (_, i) => (i < arr.length ? arr[i] : fill));
}

function renderMachineEditor(root, ctx) {
  const d = view.draft;
  const rerender = () => ctx.rerender();
  root.append(h("h1", {}, d.id ? "機種を編集" : "機種を追加"));
  root.append(h("label", { class: "field" }, "機種名",
    h("input", { testid: "machine-name", value: d.name, oninput: (e) => { d.name = e.target.value; } })));
  // 設定の並びは入力中にその場で項目欄だけを描き直す。
  // 入力欄から離れたとき（blur）に描き直すと、ボタンの位置がずれて直後のタップが消えるため。
  const itemsBox = h("div", {});
  const drawItems = () => itemsBox.replaceChildren(...d.items.map((it, idx) => renderItem(d, it, idx, rerender)));
  root.append(h("label", { class: "field" }, "設定の並び（カンマ区切り）",
    h("input", {
      testid: "machine-settings", value: d.settingsText,
      oninput: (e) => { d.settingsText = e.target.value; if (applySettings(d)) drawItems(); },
    })));

  root.append(h("h2", {}, "数える項目"));
  drawItems();
  root.append(itemsBox);
  root.append(h("div", { class: "actions" }, h("button", {
    testid: "item-add",
    onclick: () => {
      d.items.push({ id: newId(), name: "", kind: "rate", base: "games", fromCounter: false, inputMode: "denominator",
        valueText: d.settings.map(() => ""), allowed: d.settings.map(() => false) });
      rerender();
    },
  }, "＋ 項目を追加")));

  if (view.error) root.append(h("p", { class: "error" }, view.error));
  root.append(h("div", { class: "actions" },
    h("button", { onclick: () => { view = { mode: "list" }; rerender(); } }, "戻る"),
    view.source ? h("button", { onclick: () => openMachine(ctx, view.source, { copy: true }) }, "コピーして新規") : null,
    d.id ? h("button", { class: "danger", onclick: () => removeMachine(ctx, d.id) }, "削除") : null,
    h("button", { class: "primary", testid: "machine-save", onclick: () => saveMachine(ctx) }, "保存")));
}

function renderItem(d, it, idx, rerender) {
  const rateItems = d.items.filter((x) => x.kind === "rate" && x.id !== it.id);
  const label = (x) => x.name || "（名前なし）";
  const card = h("div", { class: "card", testid: "item-row" });
  card.append(h("div", { class: "row" },
    h("input", {
      "data-f": "name", placeholder: "項目名（例：BIG）", value: it.name,
      oninput: (e) => {
        it.name = e.target.value;
        for (const o of document.querySelectorAll(`option[value="${it.id}"]`)) o.textContent = label(it);
      },
    }),
    h("button", { class: "small shrink", disabled: idx === 0, onclick: () => { d.items.splice(idx - 1, 0, d.items.splice(idx, 1)[0]); rerender(); } }, "↑"),
    h("button", { class: "small shrink", disabled: idx === d.items.length - 1, onclick: () => { d.items.splice(idx + 1, 0, d.items.splice(idx, 1)[0]); rerender(); } }, "↓"),
    h("button", { class: "small shrink danger", onclick: () => {
      if (!confirm(`「${label(it)}」を削除しますか？`)) return;
      d.items.splice(idx, 1);
      for (const x of d.items) if (x.base === it.id) x.base = "games";
      rerender();
    } }, "削除")));

  card.append(h("div", { class: "row" },
    h("label", { class: "field" }, "種類",
      h("select", { "data-f": "kind", onchange: (e) => { it.kind = e.target.value; rerender(); } },
        h("option", { value: "rate", selected: it.kind === "rate" }, "確率"),
        h("option", { value: "confirm", selected: it.kind === "confirm" }, "確定演出"))),
    it.kind === "rate" ? h("label", { class: "field" }, "数える基準",
      h("select", { "data-f": "base", onchange: (e) => { it.base = e.target.value; rerender(); } },
        h("option", { value: "games", selected: it.base === "games" }, "ゲーム数"),
        rateItems.map((x) => h("option", { value: x.id, selected: it.base === x.id }, label(x))))) : null));

  if (it.kind === "rate") {
    card.append(h("div", { class: "row" },
      h("label", { class: "field" }, "入力形式",
        h("select", {
          "data-f": "inputMode",
          onchange: (e) => {
            const next = e.target.value;
            it.valueText = it.valueText.map((t) => fromProbability(toProbability(t, it.inputMode), next));
            it.inputMode = next;
            rerender();
          },
        },
        h("option", { value: "denominator", selected: it.inputMode === "denominator" }, "1/◯◯"),
        h("option", { value: "percent", selected: it.inputMode === "percent" }, "％")))));
    if (it.base === "games") {
      card.append(h("label", { class: "check" },
        h("input", { type: "checkbox", "data-f": "fromCounter", checked: it.fromCounter, onchange: (e) => { it.fromCounter = e.target.checked; } }),
        "台のデータカウンターから回数を入力できる"));
    }
    const unit = it.inputMode === "percent" ? "％" : "1/";
    card.append(h("div", { class: "muted" }, `設定ごとの値（${unit === "1/" ? "1/◯◯ の◯◯" : "％"}）`));
    card.append(h("div", { class: "grid-values" }, d.settings.map((s, i) => h("label", {}, `設定${s}`,
      h("input", { "data-f": `value-${i}`, inputmode: "decimal", value: it.valueText[i] ?? "",
        oninput: (e) => { it.valueText[i] = e.target.value; } })))));
  } else {
    card.append(h("div", { class: "muted" }, "出たときに残る設定に印を付けてください"));
    card.append(h("div", { class: "grid-values" }, d.settings.map((s, i) => h("label", { class: "check" },
      h("input", { type: "checkbox", "data-f": `allowed-${i}`, checked: it.allowed[i], onchange: (e) => { it.allowed[i] = e.target.checked; } }),
      `設定${s}`))));
  }
  return card;
}

function saveMachine(ctx) {
  const d = view.draft;
  applySettings(d);
  if (!d.name.trim()) { view.error = "機種名を入れてください"; return ctx.rerender(); }
  if (!d.settings.length) { view.error = "設定の並びを入れてください"; return ctx.rerender(); }
  if (d.items.some((it) => !it.name.trim())) { view.error = "名前のない項目があります"; return ctx.rerender(); }
  const rateIds = new Set(d.items.filter((x) => x.kind === "rate").map((x) => x.id));
  const items = d.items.map((it) => {
    const base = it.kind === "rate" && rateIds.has(it.base) && it.base !== it.id ? it.base : "games";
    return {
      id: it.id, name: it.name.trim(), kind: it.kind, base,
      fromCounter: it.kind === "rate" && base === "games" && it.fromCounter,
      inputMode: it.inputMode,
      values: it.kind === "rate" ? d.settings.map((_, i) => toProbability(it.valueText[i] ?? "", it.inputMode)) : [],
      allowed: it.kind === "confirm" ? d.settings.map((_, i) => !!it.allowed[i]) : [],
    };
  });
  const m = { name: d.name.trim(), settings: d.settings.slice(), items };
  if (d.id) m.id = d.id;
  upsertMachine(ctx.state, m);
  ctx.save();
  view = { mode: "list" };
  ctx.rerender();
}

function removeMachine(ctx, id) {
  if (!confirm("この機種を削除しますか？（過去の記録は残ります）")) return;
  try {
    deleteMachine(ctx.state, id);
  } catch (e) {
    if (e.message === "IN_USE") { view.error = "カウント中のため削除できません"; return ctx.rerender(); }
    throw e;
  }
  ctx.save();
  view = { mode: "list" };
  ctx.rerender();
}

// ---------------- スプレッドシート連携 ----------------
function syncStatusText(state) {
  const s = state.settings;
  const parts = [`送信待ち ${state.outbox.length}件`];
  parts.push(s.lastSyncAt ? `最終送信 ${new Date(s.lastSyncAt).toLocaleString("ja-JP")}` : "まだ送信していません");
  return parts.join("　");
}

function renderSync(root, ctx) {
  const { state } = ctx;
  const s = state.settings;
  root.append(h("h2", {}, "スプレッドシート連携"));
  const status = h("p", { class: "muted", testid: "sync-status" }, syncStatusText(state));
  const err = h("p", { class: "error", testid: "sync-error" }, s.lastSyncError ? syncErrorMessage(s.lastSyncError) : "");
  const msg = h("p", { class: "plus", testid: "sync-message" });
  const refresh = () => {
    status.textContent = syncStatusText(state);
    err.textContent = state.settings.lastSyncError ? syncErrorMessage(state.settings.lastSyncError) : "";
  };
  if (syncListener) window.removeEventListener("sync-updated", syncListener);
  syncListener = refresh;
  window.addEventListener("sync-updated", refresh);
  root.append(h("div", { class: "card" },
    h("p", { class: "muted" }, "はじめての設定は PC で行います。",
      h("a", { href: GUIDE_URL, target: "_blank", style: "color: var(--accent)" }, "設定手順を見る")),
    h("label", { class: "field" }, "ウェブアプリの URL",
      h("input", { testid: "gas-url", value: s.gasUrl, placeholder: "https://script.google.com/macros/s/.../exec",
        onchange: (e) => { s.gasUrl = e.target.value.trim(); ctx.save(); } })),
    h("label", { class: "field" }, "合言葉",
      h("input", { testid: "gas-token", value: s.token, onchange: (e) => { s.token = e.target.value.trim(); ctx.save(); } })),
    status, err, msg,
    h("div", { class: "actions" },
      h("button", { testid: "sync-now", onclick: async () => {
        msg.textContent = "";
        if (!state.settings.gasUrl || !state.settings.token) { state.settings.lastSyncError = "NOT_CONFIGURED"; refresh(); return; }
        if (state.outbox.length) {
          await ctx.sync();
          if (!state.settings.lastSyncError) msg.textContent = "送信しました";
        } else {
          const r = await ping(state);
          state.settings.lastSyncError = r.ok ? null : r.error;
          ctx.save();
          if (r.ok) msg.textContent = "接続を確認しました";
        }
        refresh();
      } }, "今すぐ送信"),
      h("button", { testid: "sync-restore", onclick: () => restoreFromSheet(ctx, err) }, "スプレッドシートから復元"))));
}

async function restoreFromSheet(ctx, errEl) {
  const { state } = ctx;
  const r = await fetchDump(state);
  if (!r.ok) { errEl.textContent = syncErrorMessage(r.error); return; }
  const { records, machines, shops } = r.data;
  const summary = `記録${records.length}件・機種${machines.length}件・店${shops.length}件`;
  const msg = state.outbox.length
    ? `未送信の変更が${state.outbox.length}件あり、復元すると消えます。スプレッドシートの内容（${summary}）で置き換えますか？`
    : `端末のデータをスプレッドシートの内容（${summary}）で置き換えますか？`;
  if (!confirm(msg)) return;
  restore(state, r.data, { discardOutbox: true });
  ctx.save();
  ctx.rerender();
}

// ---------------- ファイルバックアップ ----------------
function renderBackup(root, ctx) {
  const { state } = ctx;
  root.append(h("h2", {}, "ファイルにバックアップ"));
  const file = h("input", { type: "file", accept: "application/json,.json", style: "display:none",
    onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = ""; // 同じファイルをもう一度選んでも反応するように
      if (!f) return;
      if (!confirm("端末のデータをこのファイルの内容で置き換えますか？")) return;
      try {
        importJSON(state, await f.text());
      } catch {
        alert("このツールのバックアップファイルではありません");
        return;
      }
      ctx.save();
      ctx.rerender();
    } });
  root.append(h("div", { class: "card" },
    h("p", { class: "muted" }, "スプレッドシート連携が使えないときの予備です。"),
    h("div", { class: "actions" },
      h("button", { testid: "export", onclick: () => exportFile(state) }, "書き出し"),
      h("button", { testid: "import", onclick: () => file.click() }, "読み込み")),
    file));
}

// iPhone のホーム画面アプリではダウンロードリンクが不安定なので、使えるときは共有シートで渡す
async function exportFile(state) {
  const name = `slot-tracker-${todayISO()}.json`;
  const text = exportJSON(state);
  const file = new File([text], name, { type: "application/json" });
  if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  const a = h("a", { href: URL.createObjectURL(file), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
