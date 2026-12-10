// 起動、タブ切り替え、保存と同期
import { loadState, saveState } from "./state.js";
import { flush } from "./sync.js";
import * as counter from "./ui/counter.js";
import * as stats from "./ui/stats.js";
import * as records from "./ui/records.js";
import * as settings from "./ui/settings.js";

const SCREENS = { counter, stats, records, settings };
const storage = window.localStorage;
const state = loadState(storage);
let tab = "counter";
let syncing = false;
let syncAgain = false;

async function trySync() {
  if (!state.settings.gasUrl || !state.settings.token || state.outbox.length === 0) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    await flush(state);
    saveState(storage, state);
    window.dispatchEvent(new CustomEvent("sync-updated"));
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; trySync(); }
  }
}

const ctx = {
  state,
  save() {
    saveState(storage, state);
    trySync();
  },
  sync: trySync,
  rerender: render,
  go(t) { tab = t; render(); },
};

function render() {
  const root = document.getElementById("view");
  root.replaceChildren();
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("active", b.dataset.tab === tab);
  SCREENS[tab].render(root, ctx);
}

document.getElementById("tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) ctx.go(b.dataset.tab);
});
window.addEventListener("online", trySync);
// iPhone のホーム画面アプリは再読み込みされず裏から戻ることが多いので、表示されたときにも送る
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") trySync();
});

// ホーム画面から開かれていなければ追加方法を案内する
const BANNER_KEY = "slot-tracker-banner-closed";
function showInstallBanner() {
  const standalone = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const el = document.getElementById("banner");
  if (standalone || storage.getItem(BANNER_KEY) === "1") return;
  el.dataset.testid = "install-banner";
  el.replaceChildren();
  const p = document.createElement("p");
  p.textContent = "Safari の共有ボタン →「ホーム画面に追加」から追加して使ってください。追加しないと、しばらく開かなかったときにデータが消えることがあります。なお、Safari で入力したデータはホーム画面のアプリには引き継がれません。先に追加してから使い始めてください。";
  const close = document.createElement("button");
  close.className = "small";
  close.dataset.testid = "install-banner-close";
  close.textContent = "閉じる";
  close.addEventListener("click", () => {
    storage.setItem(BANNER_KEY, "1");
    el.replaceChildren();
    delete el.dataset.testid;
  });
  el.append(p, close);
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});

showInstallBanner();
render();
trySync();
