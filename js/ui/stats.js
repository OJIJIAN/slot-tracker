// 収支画面：期間ごとの合計、日別グラフ、店別・機種別の表
import { h, yen, signClass } from "./dom.js";
import { summarize, monthRange } from "../money.js";
import { todayISO } from "../util.js";

let period = "month";
let ym = todayISO().slice(0, 7);
let year = todayISO().slice(0, 4);

function shiftMonth(v, d) {
  const [y, m] = v.split("-").map(Number);
  const dt = new Date(y, m - 1 + d, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

export function render(root, ctx) {
  const range = period === "month" ? monthRange(ym)
    : period === "year" ? { from: `${year}-01-01`, to: `${year}-12-31` } : {};
  const s = summarize(ctx.state.records, range);

  root.append(h("h1", {}, "収支"));
  const pb = (key, label) => h("button", { class: "small" + (period === key ? " primary" : ""), testid: `period-${key}`,
    onclick: () => { period = key; ctx.rerender(); } }, label);
  root.append(h("div", { class: "row" }, pb("month", "月"), pb("year", "年"), pb("all", "全期間")));

  if (period !== "all") {
    const label = period === "month" ? `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月` : `${year}年`;
    root.append(h("div", { class: "row", style: "margin-top: 8px" },
      h("button", { class: "small shrink", testid: "month-prev", "aria-label": "前へ", onclick: () => {
        if (period === "month") ym = shiftMonth(ym, -1); else year = String(Number(year) - 1);
        ctx.rerender();
      } }, "◀"),
      h("div", { style: "text-align:center; font-weight:700" }, label),
      h("button", { class: "small shrink", testid: "month-next", "aria-label": "次へ", onclick: () => {
        if (period === "month") ym = shiftMonth(ym, 1); else year = String(Number(year) + 1);
        ctx.rerender();
      } }, "▶")));
  }

  root.append(h("div", { class: "card summary" },
    h("div", { class: "big-total " + signClass(s.total), testid: "total" }, yen(s.total)),
    h("div", { class: "row muted" },
      h("span", { testid: "count" }, `${s.count}件`),
      h("span", { testid: "winrate" }, `勝率 ${s.dayCount ? Math.round((s.dayWins / s.dayCount) * 100) + "%" : "—"}`),
      h("span", {}, `${s.dayWins}勝${s.dayCount - s.dayWins}敗（日）`))));

  if (s.days.length) root.append(h("div", { class: "card" }, chart(s.days)));

  root.append(h("h2", {}, "機種別"), table(s.byMachine, "by-machine"));
  root.append(h("h2", {}, "店別"), table(s.byShop, "by-shop"));
}

function table(rows, testid) {
  if (!rows.length) return h("p", { class: "muted", testid }, "記録がありません");
  return h("table", { class: "table", testid },
    h("thead", {}, h("tr", {}, h("th", {}, "名前"), h("th", {}, "収支"), h("th", {}, "回数"), h("th", {}, "勝ち"))),
    h("tbody", {}, rows.map((r) => h("tr", {},
      h("td", {}, r.name),
      h("td", { class: signClass(r.total) }, yen(r.total)),
      h("td", {}, String(r.count)),
      h("td", {}, String(r.wins))))));
}

const SVG = "http://www.w3.org/2000/svg";
function s(tag, attrs) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** 日別の棒（0 を基準に上下）と累計の折れ線 */
function chart(days) {
  const W = 360, H = 180, padX = 8, padY = 14;
  let cum = 0;
  const cums = days.map((d) => (cum += d.total));
  const max = Math.max(1, ...days.map((d) => Math.abs(d.total)), ...cums.map(Math.abs));
  const y = (v) => H / 2 - (v / max) * (H / 2 - padY);
  const step = (W - padX * 2) / days.length;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "日別の収支と累計" });
  svg.append(s("line", { x1: 0, x2: W, y1: y(0), y2: y(0), stroke: "#4a5060", "stroke-width": 1 }));
  days.forEach((d, i) => {
    const x = padX + i * step + step * 0.15;
    const top = Math.min(y(0), y(d.total));
    const rect = s("rect", { x, y: top, width: Math.max(1, step * 0.7), height: Math.max(1, Math.abs(y(d.total) - y(0))),
      fill: d.total >= 0 ? "#4cc38a" : "#ef5b5b", rx: 2 });
    const t = document.createElementNS(SVG, "title");
    t.textContent = `${d.date} ${yen(d.total)}`;
    rect.append(t);
    svg.append(rect);
  });
  const pts = cums.map((v, i) => `${padX + i * step + step / 2},${y(v)}`).join(" ");
  svg.append(s("polyline", { points: pts, fill: "none", stroke: "#f5b83d", "stroke-width": 2 }));
  const wrap = h("div", {});
  wrap.append(svg, h("div", { class: "row muted chart-legend" },
    h("span", {}, days[0].date.slice(5).replace("-", "/")),
    h("span", { style: "text-align:center" }, "棒：日別　線：累計"),
    h("span", { style: "text-align:right" }, days[days.length - 1].date.slice(5).replace("-", "/"))));
  return wrap;
}
