// カウント画面：打っている最中のカウントと設定推測
import { h, yen, signClass } from "./dom.js";
import { parseNumber } from "../util.js";
import { estimate, itemTrials, ownGames } from "../estimate.js";
import { recordBalance } from "../money.js";
import { startSession, updateSession, addCount, addCash, finishSession, cancelSession } from "../state.js";

let finishing = null; // 終了フォームの入力中の値 { medalOutText, memo }
let startDraft = null;

export function render(root, ctx) {
  if (ctx.state.session) renderSession(root, ctx);
  else renderStart(root, ctx);
}

// ---------------- 開始 ----------------
function renderStart(root, ctx) {
  const { state } = ctx;
  root.append(h("h1", {}, "カウント"));
  if (!state.machines.length || !state.shops.length) {
    root.append(h("div", { class: "card" },
      h("p", {}, "はじめに、設定タブで店と機種を登録してください。"),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: () => ctx.go("settings") }, "設定を開く"))));
    return;
  }
  const last = state.records[state.records.length - 1];
  if (!startDraft) {
    const has = (list, id) => list.some((x) => x.id === id);
    startDraft = {
      machineId: last && has(state.machines, last.machineId) ? last.machineId : state.machines[0].id,
      shopId: last && has(state.shops, last.shopId) ? last.shopId : state.shops[0].id,
      gamesText: "",
      countTexts: {},
    };
  }
  const d = startDraft;
  if (!state.machines.some((m) => m.id === d.machineId)) d.machineId = state.machines[0].id;
  if (!state.shops.some((s) => s.id === d.shopId)) d.shopId = state.shops[0].id;
  const machine = state.machines.find((m) => m.id === d.machineId);
  const counterItems = machine.items.filter((it) => it.kind === "rate" && it.base === "games" && it.fromCounter);

  root.append(h("div", { class: "card" },
    h("label", { class: "field" }, "機種",
      h("select", { testid: "start-machine", onchange: (e) => { d.machineId = e.target.value; d.countTexts = {}; ctx.rerender(); } },
        state.machines.map((m) => h("option", { value: m.id, selected: m.id === d.machineId }, m.name)))),
    h("label", { class: "field" }, "店",
      h("select", { testid: "start-shop", onchange: (e) => { d.shopId = e.target.value; } },
        state.shops.map((s) => h("option", { value: s.id, selected: s.id === d.shopId }, s.name)))),
    h("h2", {}, "開始時の台データ（途中から座ったとき・空欄でも可）"),
    h("label", { class: "field" }, "総ゲーム数",
      h("input", { testid: "start-games", inputmode: "numeric", value: d.gamesText, oninput: (e) => { d.gamesText = e.target.value; } })),
    h("div", { class: "grid-values" }, machine.items.map((it, idx) =>
      counterItems.includes(it) ? h("label", {}, it.name,
        h("input", { testid: `start-count-${idx}`, inputmode: "numeric", value: d.countTexts[it.id] ?? "",
          oninput: (e) => { d.countTexts[it.id] = e.target.value; } })) : null)),
    h("div", { class: "actions" }, h("button", { class: "primary", testid: "start", onclick: () => {
      const startCounts = {};
      for (const it of counterItems) {
        const v = parseNumber(d.countTexts[it.id]);
        if (v !== null && v >= 0) startCounts[it.id] = v;
      }
      const g = parseNumber(d.gamesText);
      startSession(state, { machineId: d.machineId, shopId: d.shopId, startGames: g !== null && g >= 0 ? g : null, startCounts });
      startDraft = null;
      ctx.save();
      ctx.rerender();
    } }, "開始"))));
}

// ---------------- カウント中 ----------------
function rateText(machine, item, se) {
  const { n, k } = itemTrials(machine, item, se);
  if (item.base === "games") return n > 0 && k > 0 ? `1/${(n / k).toFixed(1)}` : "—";
  return n > 0 ? `${((k / n) * 100).toFixed(1)}%` : "—";
}

function renderSession(root, ctx) {
  const { state } = ctx;
  const se = state.session;
  const machine = state.machines.find((m) => m.id === se.machineId);
  const shop = state.shops.find((s) => s.id === se.shopId);
  se.excluded = se.excluded || [];

  root.append(h("h1", {}, `${machine ? machine.name : "（削除された機種）"}`,
    h("span", { class: "muted" }, ` ／ ${shop ? shop.name : "（削除された店）"}`)));

  if (finishing) return renderFinish(root, ctx);

  const refs = { counts: [], rates: [] };
  const refresh = () => {
    const g = ownGames(se);
    refs.own.textContent = g === null ? "" : `自分 ${g.toLocaleString("ja-JP")}G`;
    if (machine) {
      machine.items.forEach((it, idx) => {
        refs.counts[idx].textContent = String(se.counts[it.id] ?? 0);
        if (refs.rates[idx]) refs.rates[idx].textContent = rateText(machine, it, se);
      });
      renderEstimate(refs.estimate, machine, se);
    }
    refs.cash.value = String(se.cashIn || 0);
  };
  const change = (fn) => { fn(); ctx.save(); refresh(); };

  // ゲーム数
  refs.own = h("span", { class: "muted", testid: "own-games" });
  root.append(h("div", { class: "card" },
    h("label", { class: "field" }, "総ゲーム数（台の表示）",
      h("input", { testid: "games", inputmode: "numeric", value: se.currentGames ?? "",
        oninput: (e) => {
          const v = parseNumber(e.target.value);
          if (v === null || v < 0) return;
          change(() => updateSession(state, { currentGames: v }));
        } })),
    refs.own));

  // 投資
  refs.cash = h("input", { testid: "cash-in", inputmode: "numeric", value: String(se.cashIn || 0),
    oninput: (e) => { const v = parseNumber(e.target.value); if (v !== null && v >= 0) { updateSession(state, { cashIn: v }); ctx.save(); } } });
  root.append(h("div", { class: "card" },
    h("div", { class: "row" },
      h("label", { class: "field" }, "現金投資（円）", refs.cash),
      h("button", { class: "shrink primary", testid: "cash-plus", style: "margin-top: 18px", onclick: () => change(() => addCash(state, 1000)) }, "+1000円")),
    h("label", { class: "field" }, "貯メダル投資（枚）",
      h("input", { testid: "medal-in", inputmode: "numeric", value: String(se.medalIn || 0),
        oninput: (e) => { const v = parseNumber(e.target.value); if (v !== null && v >= 0) { updateSession(state, { medalIn: v }); ctx.save(); } } }))));

  // 項目
  if (machine) {
    const list = h("div", { class: "counter-list" });
    machine.items.forEach((it, idx) => {
      refs.counts[idx] = h("span", { class: "count", testid: `count-${idx}` });
      if (it.kind === "rate") refs.rates[idx] = h("span", { class: "rate" });
      const startNote = it.kind === "rate" && it.base === "games" && it.fromCounter && typeof se.startCounts[it.id] === "number"
        ? h("span", { class: "muted" }, ` 台+${se.startCounts[it.id]}`) : null;
      list.append(h("div", { class: "counter-item" + (it.kind === "confirm" ? " confirm" : "") },
        h("div", { class: "counter-info" },
          h("div", { class: "counter-name" }, it.name, startNote),
          h("div", {}, refs.counts[idx], refs.rates[idx] ? " " : null, refs.rates[idx] || null),
          it.kind === "rate" ? h("label", { class: "use" },
            h("input", { type: "checkbox", checked: !se.excluded.includes(it.id), onchange: (e) => change(() => {
              se.excluded = e.target.checked ? se.excluded.filter((x) => x !== it.id) : [...se.excluded, it.id];
            }) }), "推測に使う") : null),
        h("button", { class: "minus-btn", testid: `minus-${idx}`, "aria-label": `${it.name} を1減らす`, onclick: () => change(() => addCount(state, it.id, -1)) }, "−1"),
        h("button", { class: "plus-btn", testid: `plus-${idx}`, onclick: () => change(() => addCount(state, it.id, 1)) }, it.kind === "confirm" ? "出た" : "+1")));
    });
    root.append(list);
    refs.estimate = h("div", { class: "card estimate" });
    root.append(h("h2", {}, "設定推測"), refs.estimate);
  } else {
    root.append(h("p", { class: "warn" }, "この機種は削除されています。終了して記録するか、破棄してください。"));
  }

  root.append(h("div", { class: "actions" },
    h("button", { class: "danger", testid: "discard", onclick: () => {
      if (!confirm("このカウントを記録せずに破棄しますか？")) return;
      cancelSession(state);
      ctx.save();
      ctx.rerender();
    } }, "破棄"),
    h("button", { class: "primary", testid: "finish", onclick: () => { finishing = { medalOutText: "", memo: "" }; ctx.rerender(); } }, "終了して記録")));

  refresh();
}

function renderEstimate(el, machine, se) {
  const used = { ...machine, items: machine.items.filter((it) => !(se.excluded || []).includes(it.id)) };
  const r = estimate(used, se);
  el.replaceChildren();
  if (r.status === "no-games") {
    el.append(h("p", { class: "muted", testid: "estimate-msg" }, "ゲーム数を入力してください"));
    return;
  }
  if (r.status === "all-excluded") {
    el.append(h("p", { class: "warn", testid: "estimate-msg" }, "すべての設定が外れました。機種の登録を確認してください"));
    return;
  }
  const best = Math.max(...r.probs);
  machine.settings.forEach((label, i) => {
    const p = r.probs[i];
    el.append(h("div", { class: "bar-row" },
      h("span", { class: "bar-label" }, `設定${label}`),
      h("span", { class: "bar" }, h("span", { class: "bar-fill" + (p === best ? " best" : ""), style: `width:${(p * 100).toFixed(1)}%` })),
      h("span", { class: "bar-value", testid: `prob-${label}` }, `${Math.round(p * 100)}%`)));
  });
}

// ---------------- 終了 ----------------
function renderFinish(root, ctx) {
  const { state } = ctx;
  const se = state.session;
  const shop = state.shops.find((s) => s.id === se.shopId);
  const rate = shop ? shop.rate : 0;
  const balanceEl = h("strong", { testid: "finish-balance" });
  const update = () => {
    const out = parseNumber(finishing.medalOutText) ?? 0;
    const b = recordBalance({ rate, cashIn: se.cashIn, medalIn: se.medalIn, medalOut: out });
    balanceEl.textContent = yen(b);
    balanceEl.className = signClass(b);
  };
  root.append(h("div", { class: "card" },
    h("h2", {}, "終了して記録"),
    h("p", { class: "muted" }, `投資 ${(se.cashIn || 0).toLocaleString("ja-JP")}円` + (se.medalIn ? ` ＋ 貯メダル ${se.medalIn}枚` : "") + `　交換単価 ${rate}円/枚`),
    h("label", { class: "field" }, "回収枚数",
      h("input", { testid: "medal-out", inputmode: "numeric", value: finishing.medalOutText,
        oninput: (e) => { finishing.medalOutText = e.target.value; update(); } })),
    h("label", { class: "field" }, "メモ",
      h("textarea", { testid: "memo", oninput: (e) => { finishing.memo = e.target.value; } }, finishing.memo)),
    h("p", {}, "収支 ", balanceEl),
    h("div", { class: "actions" },
      h("button", { onclick: () => { finishing = null; ctx.rerender(); } }, "戻る"),
      h("button", { class: "primary", testid: "finish-save", onclick: () => {
        const out = parseNumber(finishing.medalOutText);
        if (out === null || out < 0) { alert("回収枚数を数字で入れてください（0 でも可）"); return; }
        finishSession(state, { medalOut: out, memo: finishing.memo });
        finishing = null;
        ctx.save();
        ctx.go("stats");
      } }, "記録する"))));
  update();
}
