// 通しテスト：iPhone サイズで実際に操作して確認する。
// BASE_URL があればそこを開き、なければローカルにサーバーを立てる。
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");
const net = require("node:net");
const assert = require("node:assert/strict");

const ROOT = path.resolve(__dirname, "../..");

function freePort() {
  return new Promise((res) => {
    const s = net.createServer();
    s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
async function startServer() {
  const port = await freePort();
  const proc = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${port}/`); return { proc, url: `http://127.0.0.1:${port}/` }; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("server did not start");
}

const steps = [];
const step = (name, fn) => steps.push({ name, fn });
const tid = (id) => `[data-testid="${id}"]`;

// ---------- Task 7: 設定画面 ----------
step("店を登録する", async (page) => {
  await page.click(tid("tab-settings"));
  await page.click(tid("shop-new"));
  await page.fill(tid("shop-name"), "テスト店");
  await page.fill(tid("shop-rate"), "20");
  await page.click(tid("shop-save"));
  await page.locator(tid("shop-item"), { hasText: "テスト店" }).waitFor();
});

step("機種を登録する", async (page) => {
  await page.click(tid("machine-new"));
  await page.fill(tid("machine-name"), "テスト機");
  await page.fill(tid("machine-settings"), "1,6");
  await page.locator(tid("machine-settings")).blur();
  // BIG
  await page.click(tid("item-add"));
  let row = page.locator(tid("item-row")).nth(0);
  await row.locator('[data-f="name"]').fill("BIG");
  await row.locator('[data-f="fromCounter"]').check();
  await row.locator('[data-f="value-0"]').fill("300");
  await row.locator('[data-f="value-1"]').fill("250");
  // BIG中スイカ（基準 BIG、%）
  await page.click(tid("item-add"));
  row = page.locator(tid("item-row")).nth(1);
  await row.locator('[data-f="name"]').fill("BIG中スイカ");
  await row.locator('[data-f="name"]').blur();
  await row.locator('[data-f="base"]').selectOption({ label: "BIG" });
  row = page.locator(tid("item-row")).nth(1);
  await row.locator('[data-f="inputMode"]').selectOption("percent");
  row = page.locator(tid("item-row")).nth(1);
  await row.locator('[data-f="value-0"]').fill("10");
  await row.locator('[data-f="value-1"]').fill("30");
  // 6確定
  await page.click(tid("item-add"));
  row = page.locator(tid("item-row")).nth(2);
  await row.locator('[data-f="name"]').fill("6確定");
  await row.locator('[data-f="kind"]').selectOption("confirm");
  row = page.locator(tid("item-row")).nth(2);
  await row.locator('[data-f="allowed-1"]').check();
  await page.click(tid("machine-save"));
  await page.locator(tid("machine-item"), { hasText: "テスト機" }).waitFor();
});

step("再読み込みしても店と機種が残る", async (page) => {
  await page.reload();
  await page.click(tid("tab-settings"));
  await page.locator(tid("shop-item"), { hasText: "テスト店" }).waitFor();
  await page.locator(tid("machine-item"), { hasText: "テスト機" }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("slot-tracker-v1")));
  const m = saved.machines[0];
  assert.equal(m.items.length, 3);
  assert.equal(m.items[1].base, m.items[0].id);
  assert.ok(Math.abs(m.items[0].values[1] - 1 / 250) < 1e-12);
  assert.deepEqual(m.items[1].values, [0.1, 0.3]);
  assert.equal(m.items[2].kind, "confirm");
  assert.deepEqual(m.items[2].allowed, [false, true]);
});

step("店の名前を変える", async (page) => {
  await page.locator(tid("shop-item"), { hasText: "テスト店" }).click();
  await page.fill(tid("shop-name"), "テスト店2");
  await page.click(tid("shop-save"));
  await page.locator(tid("shop-item"), { hasText: "テスト店2" }).waitFor();
});

// ---------- Task 8: カウント画面 ----------
const pct = async (page, label) => Number((await page.textContent(tid(`prob-${label}`))).replace("%", ""));

step("台データ付きでカウントを始める", async (page) => {
  await page.click(tid("tab-counter"));
  await page.selectOption(tid("start-machine"), { label: "テスト機" });
  await page.selectOption(tid("start-shop"), { label: "テスト店2" });
  await page.fill(tid("start-games"), "1000");
  await page.fill(tid("start-count-0"), "4");
  await page.click(tid("start"));
  await page.locator(tid("games")).waitFor();
});

step("全角でゲーム数を入れると自分のゲーム数が出る", async (page) => {
  await page.fill(tid("games"), "１５００");
  assert.match(await page.textContent(tid("own-games")), /500G/);
});

step("+1 と −1", async (page) => {
  await page.click(tid("plus-0"));
  await page.click(tid("plus-0"));
  await page.click(tid("plus-1"));
  await page.click(tid("minus-1"));
  await page.click(tid("minus-1"));
  assert.equal((await page.textContent(tid("count-0"))).trim(), "2");
  assert.equal((await page.textContent(tid("count-1"))).trim(), "0");
});

step("推測の % の合計は 100 前後", async (page) => {
  const sum = (await pct(page, "1")) + (await pct(page, "6"));
  assert.ok(sum >= 99 && sum <= 101, `sum=${sum}`);
});

step("投資を足す", async (page) => {
  for (let i = 0; i < 3; i++) await page.click(tid("cash-plus"));
  assert.equal(await page.inputValue(tid("cash-in")), "3000");
});

step("再読み込みしてもカウントが残る", async (page) => {
  await page.reload();
  await page.locator(tid("games")).waitFor();
  assert.equal(await page.inputValue(tid("games")), "1500");
  assert.equal((await page.textContent(tid("count-0"))).trim(), "2");
  assert.equal(await page.inputValue(tid("cash-in")), "3000");
});

step("確定演出で設定1が 0%", async (page) => {
  await page.click(tid("plus-2"));
  assert.equal(await pct(page, "1"), 0);
  assert.equal(await pct(page, "6"), 100);
});

step("ゲーム数が開始時より小さいと推測を出さない", async (page) => {
  await page.fill(tid("games"), "900");
  assert.match(await page.textContent(tid("estimate-msg")), /ゲーム数を入力してください/);
  await page.fill(tid("games"), "1500");
  await page.locator(tid("prob-6")).waitFor();
});

step("終了して記録", async (page) => {
  await page.click(tid("finish"));
  await page.fill(tid("medal-out"), "800");
  assert.equal((await page.textContent(tid("finish-balance"))).trim(), "+13,000円");
  await page.click(tid("finish-save"));
  await page.locator('[data-testid="tab-stats"].active').waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("slot-tracker-v1")));
  assert.equal(saved.session, null);
  assert.equal(saved.records.length, 1);
  assert.equal(saved.records[0].balance, 13000);
  assert.equal(saved.records[0].shopName, "テスト店2");
});

// ---------- Task 9: 収支画面と記録一覧 ----------
step("収支タブに記録が出る", async (page) => {
  assert.equal((await page.textContent(tid("total"))).trim(), "+13,000円");
  assert.match(await page.textContent(tid("by-machine")), /テスト機/);
  assert.match(await page.textContent(tid("winrate")), /100%/);
});

step("記録を編集すると収支が変わる", async (page) => {
  await page.click(tid("tab-records"));
  await page.locator(tid("record-item")).first().click();
  await page.fill(tid("rec-medal-out"), "500");
  await page.click(tid("rec-save"));
  await page.click(tid("tab-stats"));
  assert.equal((await page.textContent(tid("total"))).trim(), "+7,000円");
});

step("前月は 0 円", async (page) => {
  await page.click(tid("month-prev"));
  assert.equal((await page.textContent(tid("total"))).trim(), "0円");
  assert.match(await page.textContent(tid("count")), /0件/);
  await page.click(tid("period-all"));
  assert.equal((await page.textContent(tid("total"))).trim(), "+7,000円");
});

step("記録を削除する", async (page) => {
  await page.click(tid("tab-records"));
  await page.locator(tid("record-item")).first().click();
  await page.click(tid("rec-delete"));
  await page.locator(tid("records-empty")).waitFor();
  assert.equal(await page.locator(tid("record-item")).count(), 0);
});

// ---------- Task 10: ホーム画面アプリ化とオフライン ----------
step("ホーム画面への追加を案内し、閉じられる", async (page) => {
  await page.reload();
  await page.locator(tid("install-banner")).waitFor();
  await page.click(tid("install-banner-close"));
  await page.locator(tid("install-banner")).waitFor({ state: "detached" });
  await page.reload();
  await page.locator(tid("tab-counter")).waitFor();
  assert.equal(await page.locator(tid("install-banner")).count(), 0);
});

step("manifest とアイコンが取得できる", async (page) => {
  const r = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const m = await (await fetch(link.href)).json();
    const icon = await fetch(new URL(m.icons[0].src, link.href));
    const touch = await fetch(document.querySelector('link[rel="apple-touch-icon"]').href);
    return { name: m.name, display: m.display, icon: icon.status, touch: touch.status };
  });
  assert.deepEqual(r, { name: "スロット記録", display: "standalone", icon: 200, touch: 200 });
});

step("オフラインでも開ける", async (page, context) => {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  try {
    await page.reload();
    await page.click(tid("tab-settings"));
    await page.locator(tid("machine-item"), { hasText: "テスト機" }).waitFor();
  } finally {
    await context.setOffline(false);
  }
});



// ---------- 最終レビューの修正 ----------
const GAS = "https://script.google.com/macros/s/test/exec";
const posts = [];
let gasMode = "ok";
async function routeGas(context) {
  await context.route("https://script.google.com/**", async (route) => {
    if (gasMode === "down") return route.abort("failed");
    if (route.request().method() === "POST") posts.push(JSON.parse(route.request().postData()));
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: '{"ok":true}' });
  });
}

step("入力欄は 16px 以上、ボタンはダブルタップで拡大しない", async (page) => {
  await page.click(tid("tab-settings"));
  await page.click(tid("machine-new"));
  const r = await page.evaluate(() => {
    const fs = (el) => parseFloat(getComputedStyle(el).fontSize);
    return {
      name: fs(document.querySelector('[data-testid="machine-name"]')),
      touch: getComputedStyle(document.querySelector('[data-testid="item-add"]')).touchAction,
    };
  });
  assert.ok(r.name >= 16, `font=${r.name}`);
  assert.equal(r.touch, "manipulation");
  await page.click(tid("item-add"));
  const v = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-f="value-0"]')).fontSize));
  assert.ok(v >= 16, `value font=${v}`);
});

step("設定の並びを変えた直後のタップが消えない", async (page) => {
  await page.fill(tid("machine-settings"), "1,2,3");
  await page.click(tid("item-add"));
  assert.equal(await page.locator(tid("item-row")).count(), 2);
  assert.equal(await page.locator(tid("item-row")).nth(0).locator('[data-f="value-2"]').count(), 1);
  await page.locator(tid("item-row")).nth(0).locator('[data-f="name"]').fill("A");
  await page.locator(tid("item-row")).nth(1).locator('[data-f="name"]').fill("B");
  await page.fill(tid("machine-name"), "タップ確認機");
  await page.fill(tid("machine-settings"), "1,2");
  await page.click(tid("machine-save"));
  await page.locator(tid("machine-item"), { hasText: "タップ確認機" }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("slot-tracker-v1")));
  assert.deepEqual(saved.machines.find((m) => m.name === "タップ確認機").settings, ["1", "2"]);
});

step("スプレッドシートに自動で送られる", async (page, context) => {
  await routeGas(context);
  await page.fill(tid("gas-url"), GAS);
  await page.fill(tid("gas-token"), "secret");
  await page.locator(tid("gas-token")).blur();
  await page.locator(tid("sync-status"), { hasText: "送信待ち 0件" }).waitFor();
  assert.ok(posts.length >= 1);
  assert.ok(posts.every((p) => p.token === "secret"));
});

step("届かないときは理由が出て、送信待ちが残る", async (page) => {
  gasMode = "down";
  await page.click(tid("shop-new"));
  await page.fill(tid("shop-name"), "圏外店");
  await page.click(tid("shop-save"));
  await page.locator(tid("sync-status"), { hasText: "送信待ち 1件" }).waitFor();
  await page.locator(tid("sync-error"), { hasText: "公開設定" }).waitFor();
});

step("アプリに戻ったときに送る", async (page) => {
  gasMode = "ok";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.locator(tid("sync-status"), { hasText: "送信待ち 0件" }).waitFor();
  assert.equal(await page.textContent(tid("sync-error")), "");
});

step("送信待ちがなくても「今すぐ送信」で接続を確かめる", async (page) => {
  await page.click(tid("sync-now"));
  await page.locator(tid("sync-message"), { hasText: "接続を確認しました" }).waitFor();
  gasMode = "down";
  await page.click(tid("sync-now"));
  await page.locator(tid("sync-error"), { hasText: "公開設定" }).waitFor();
  gasMode = "ok";
});

step("書き出しは共有シートで渡し、読み込みで戻せる", async (page) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => { window.__shared = await files[0].text(); window.__sharedName = files[0].name; };
  });
  await page.reload();
  await page.click(tid("tab-settings"));
  await page.click(tid("export"));
  await page.waitForFunction(() => !!window.__shared);
  const { text, name } = await page.evaluate(() => ({ text: window.__shared, name: window.__sharedName }));
  assert.match(name, /^slot-tracker-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(text);
  assert.equal(data.app, "slot-tracker");
  data.shops.push({ id: "imp", name: "インポート店", rate: 20, updatedAt: "t" });
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await page.locator(tid("shop-item"), { hasText: "インポート店" }).waitFor();
  // 同じファイルをもう一度選んでも反応する
  assert.equal(await input.inputValue(), "");
});

step("Safari のデータは引き継がれないことを案内する", async (page) => {
  await page.evaluate(() => localStorage.removeItem("slot-tracker-banner-closed"));
  await page.reload();
  assert.match(await page.textContent(tid("install-banner")), /引き継がれません/);
});

async function main() {
  let server = null;
  let base = process.env.BASE_URL;
  if (!base) { server = await startServer(); base = server.url; }
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    // 「届かないとき」の確認で意図的に切った Apps Script への通信は除く
    if (m.type() === "error" && !String(m.location()?.url || "").startsWith("https://script.google.com/")) errors.push(m.text());
  });
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(5000);
  let failed = 0;
  try {
    await page.goto(base);
    for (const s of steps) {
      try {
        await s.fn(page, context);
        console.log(`ok - ${s.name}`);
      } catch (e) {
        failed++;
        console.log(`not ok - ${s.name}\n  ${String(e.message).split("\n").slice(0, 6).join("\n  ")}`);
        await page.screenshot({ path: path.join(ROOT, "test-results", "failure.png") }).catch(() => {});
        break;
      }
    }
    if (!failed) {
      try { assert.deepEqual(errors, []); console.log("ok - コンソールエラーなし"); } catch (e) { failed++; console.log(`not ok - コンソールエラー: ${errors.join(" | ")}`); }
    }
  } finally {
    await browser.close();
    if (server) server.proc.kill();
  }
  console.log(failed ? `# FAIL` : `# PASS (${steps.length} steps)`);
  process.exit(failed ? 1 : 0);
}
main();
