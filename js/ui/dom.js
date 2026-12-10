// 小さな DOM ヘルパー
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else if (k === "testid") el.dataset.testid = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function yen(n) {
  const s = Math.abs(Math.round(n)).toLocaleString("ja-JP");
  if (n > 0) return `+${s}円`;
  if (n < 0) return `−${s}円`;
  return "0円";
}

export const signClass = (n) => (n > 0 ? "plus" : n < 0 ? "minus" : "");
