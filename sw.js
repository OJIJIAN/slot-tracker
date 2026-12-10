// オフライン用 Service Worker
// 版（VERSION）ごとのキャッシュに全ファイルをまとめて入れ、その版のキャッシュだけから返す。
// 1 ファイルずつ取り直すと、更新が途中で途切れたときに新旧のファイルが混ざって開けなくなるため。
// アプリのファイルを変えたら `npm run bump` で VERSION を更新する（テストで確認している）。
const VERSION = "1af3dc81b855";
const CACHE = `slot-tracker-${VERSION}`;
const APP_FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "js/app.js",
  "js/util.js",
  "js/estimate.js",
  "js/money.js",
  "js/state.js",
  "js/sync.js",
  "js/backup.js",
  "js/ui/dom.js",
  "js/ui/counter.js",
  "js/ui/stats.js",
  "js/ui/records.js",
  "js/ui/settings.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(APP_FILES.map((f) => new Request(f, { cache: "no-cache" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("slot-tracker-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      return await fetch(req);
    } catch {
      return new Response("オフラインです", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  }));
});
