import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const list = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? list(`${dir}${d.name}/`) : [`${dir}${d.name}`]));

test("Service Worker がアプリの全ファイルを事前キャッシュする", () => {
  const sw = readFileSync(new URL("sw.js", root), "utf8");
  const files = [...list("js/"), ...list("css/"), ...list("icons/"), "index.html", "manifest.webmanifest"];
  const missing = files.filter((f) => !sw.includes(`"${f}"`));
  assert.deepEqual(missing, []);
});
