// counter 画面
import { h } from "./dom.js";

export function render(root, ctx) {
  root.append(h("p", { class: "muted" }, "準備中"));
}
