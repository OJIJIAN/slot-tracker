// アイコン PNG を作る：node scripts/make-icons.cjs
const { chromium } = require("playwright");
const path = require("node:path");

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#14161c"/>
  <rect x="14" y="20" width="72" height="60" rx="10" fill="#1e2129" stroke="#f5b83d" stroke-width="3"/>
  <text x="50" y="68" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="46"
    text-anchor="middle" fill="#f5b83d">7</text>
</svg>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0">${svg(size)}</body></html>`);
    await page.locator("svg").screenshot({ path: path.join(__dirname, "..", "icons", file) });
  }
  await browser.close();
})();
