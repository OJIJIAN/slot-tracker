// 記録一覧と編集
import { h, yen, signClass } from "./dom.js";
import { parseNumber } from "../util.js";
import { recordBalance } from "../money.js";
import { upsertRecord, deleteRecord } from "../state.js";

let editing = null; // { record, texts }

export function render(root, ctx) {
  if (editing && ctx.state.records.some((r) => r.id === editing.record.id)) return renderEdit(root, ctx);
  editing = null;
  const recs = ctx.state.records.slice().sort((a, b) =>
    (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
  root.append(h("h1", {}, "記録"));
  if (!recs.length) {
    root.append(h("p", { class: "muted", testid: "records-empty" }, "まだ記録がありません"));
    return;
  }
  root.append(h("div", { class: "list" }, recs.map((r) => h("button", { testid: "record-item", onclick: () => open(ctx, r) },
    h("span", {}, h("span", { class: "muted" }, r.date.slice(5).replace("-", "/") + " "), `${r.machineName}`,
      h("span", { class: "muted" }, ` ${r.shopName}`)),
    h("span", { class: signClass(r.balance) }, yen(r.balance))))));
}

function open(ctx, r) {
  editing = {
    record: r,
    texts: {
      date: r.date, cashIn: String(r.cashIn ?? 0), medalIn: String(r.medalIn ?? 0),
      medalOut: String(r.medalOut ?? 0), endGames: r.endGames ?? "", memo: r.memo || "",
    },
    error: "",
  };
  ctx.rerender();
}

function renderEdit(root, ctx) {
  const { record: r, texts: t } = editing;
  const balanceEl = h("strong", {});
  const update = () => {
    const b = recordBalance({ rate: r.rate, cashIn: parseNumber(t.cashIn) ?? 0, medalIn: parseNumber(t.medalIn) ?? 0, medalOut: parseNumber(t.medalOut) ?? 0 });
    balanceEl.textContent = yen(b);
    balanceEl.className = signClass(b);
  };
  const field = (label, key, testid, attrs = {}) => h("label", { class: "field" }, label,
    h("input", { testid, value: t[key], ...attrs, oninput: (e) => { t[key] = e.target.value; update(); } }));
  const counts = (r.items || []).map((it) => `${it.name} ${r.counts?.[it.id] ?? 0}`).join("　");

  root.append(h("h1", {}, "記録を編集"));
  root.append(h("p", {}, `${r.machineName}`, h("span", { class: "muted" }, ` ／ ${r.shopName}（${r.rate}円/枚）`)));
  root.append(h("div", { class: "card" },
    field("日付", "date", "rec-date", { type: "date" }),
    field("現金投資（円）", "cashIn", "rec-cash-in", { inputmode: "numeric" }),
    field("貯メダル投資（枚）", "medalIn", "rec-medal-in", { inputmode: "numeric" }),
    field("回収枚数", "medalOut", "rec-medal-out", { inputmode: "numeric" }),
    field("終了時の総ゲーム数", "endGames", "rec-end-games", { inputmode: "numeric" }),
    h("label", { class: "field" }, "メモ", h("textarea", { testid: "rec-memo", oninput: (e) => { t.memo = e.target.value; } }, t.memo)),
    counts ? h("p", { class: "muted" }, counts) : null,
    h("p", {}, "収支 ", balanceEl),
    editing.error ? h("p", { class: "error" }, editing.error) : null,
    h("div", { class: "actions" },
      h("button", { onclick: () => { editing = null; ctx.rerender(); } }, "戻る"),
      h("button", { class: "danger", testid: "rec-delete", onclick: () => {
        if (!confirm("この記録を削除しますか？")) return;
        deleteRecord(ctx.state, r.id);
        editing = null;
        ctx.save();
        ctx.rerender();
      } }, "削除"),
      h("button", { class: "primary", testid: "rec-save", onclick: () => save(ctx) }, "保存"))));
  update();
}

function save(ctx) {
  const { record: r, texts: t } = editing;
  const num = (v) => parseNumber(v);
  const vals = { cashIn: num(t.cashIn), medalIn: num(t.medalIn), medalOut: num(t.medalOut) };
  if (Object.values(vals).some((v) => v === null || v < 0)) { editing.error = "投資・回収は 0 以上の数字で入れてください"; return ctx.rerender(); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) { editing.error = "日付を入れてください"; return ctx.rerender(); }
  const endGames = String(t.endGames).trim() === "" ? null : num(t.endGames);
  upsertRecord(ctx.state, { ...r, ...vals, date: t.date, endGames: endGames ?? r.endGames, memo: t.memo });
  editing = null;
  ctx.save();
  ctx.rerender();
}
