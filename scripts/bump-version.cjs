// sw.js の VERSION を、アプリファイルの内容から作ったハッシュに更新する：npm run bump
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const swPath = path.join(root, "sw.js");
const sw = fs.readFileSync(swPath, "utf8");
const list = sw.match(/const APP_FILES = (\[[\s\S]*?\]);/)[1];
const files = JSON.parse(list.replace(/,\s*\]/, "]")).filter((f) => f !== "./");
const hash = crypto.createHash("sha256");
for (const f of files) hash.update(f).update("\0").update(fs.readFileSync(path.join(root, f))).update("\0");
const version = hash.digest("hex").slice(0, 12);
fs.writeFileSync(swPath, sw.replace(/const VERSION = ".*?";/, `const VERSION = "${version}";`));
console.log(`VERSION = ${version}`);
