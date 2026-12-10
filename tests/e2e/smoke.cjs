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

// （Task 8 以降の手順はここに追加）

async function main() {
  let server = null;
  let base = process.env.BASE_URL;
  if (!base) { server = await startServer(); base = server.url; }
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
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
