# スロット記録ツール 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** iPhone のホーム画面から使う、オフライン動作のパチスロ記録ツール（実戦カウント・設定推測・収支記録・Google スプレッドシートへのバックアップ）を作り、GitHub Pages で公開する。

**Architecture:** ビルド工程なしの静的サイト。ロジック（推測・収支・状態・同期）は DOM に触れない ES モジュールに分け、Node の標準テストランナーで検証する。画面は素の DOM 操作で、Playwright の通しテストで確認する。データは localStorage に保存し、変更は「送信待ち」に積んで Apps Script のウェブアプリへ送る。

**Tech Stack:** HTML / CSS / JavaScript（ES modules、外部ライブラリなし）、Service Worker、Google Apps Script、テストは `node --test` と Playwright（環境にインストール済み。`playwright install` はしない）。

**Spec:** `docs/superpowers/specs/2026-12-10-slot-tracker-design.md`

## Global Constraints

- 画面の文言はすべて日本語。
- 外部ライブラリ・CDN・ビルド工程を使わない（オフラインで全ファイルが揃うこと）。
- カウント中の状態はタップ・入力のたびに保存する。ボタン操作で通信を待たない。
- 収支 ＝ 回収枚数 × 交換単価 − 現金投資 − 貯メダル投資枚数 × 交換単価（円、四捨五入で整数）。
- 設定推測は事前確率均等の二項尤度、項目間は独立、対数で計算。
- 記録は 1 台 1 件。日別グラフと勝率は日付ごとの合計、店別・機種別の表は記録 1 件ごと。
- 記録には機種名・店名・交換単価・項目名を確定時点の値で写して持つ（あとで機種や店を編集・削除しても過去の記録は変わらない）。
- ボタンは片手で押せる大きさ（+1 ボタンは高さ 64px 以上）、暗い配色（背景は暗色）。
- 公開されるのはプログラムのみ。リポジトリに個人データを置かない。

## Review Focus

1. **アプリを閉じた・落ちた直後の再開**：カウント中にページを再読み込みしても、ゲーム数・各回数・投資がそのまま残る（Task 8 の通しテスト）。
2. **iPhone の日本語キーボードからの数字**：「３２４０」「3,240」「 1/287.4 」のような全角・カンマ・空白混じりの入力も数値として読む。数字でないものは無視して前の値を保つ（Task 1 のテスト）。
3. **送信の失敗**：圏外、Apps Script の公開設定ミスで JSON ではなく HTML が返る、合言葉違い。いずれも送信待ちは消えず、設定画面に理由が出る（Task 5 のテスト）。
4. **機種・店をあとから編集・削除**：過去の記録の名前・単価・収支は変わらない。カウント中の機種・店は削除できない（Task 4 のテスト）。
5. **ゲーム数の逆転や欠け**：現在の総ゲーム数が開始時より小さい・未入力のときは推測を出さず「ゲーム数を入力してください」と表示し、例外で画面が止まらない（Task 2 のテストと Task 8）。

---

## ファイル構成

```
slot-tracker/
  index.html                 画面の骨組み（タブ）、js/app.js を読み込む
  manifest.webmanifest       ホーム画面用
  sw.js                      オフライン用 Service Worker
  icons/                     icon-192.png, icon-512.png, apple-touch-icon.png
  css/app.css
  js/util.js                 数値の読み取り、ID、日付
  js/estimate.js             設定推測（純粋関数）
  js/money.js                収支計算と集計（純粋関数）
  js/state.js                状態の形、保存、操作（送信待ちへの積み込み含む）
  js/sync.js                 Apps Script との送受信、復元
  js/backup.js               ファイルへの書き出し・読み込み
  js/app.js                  起動、タブ切り替え、共通の保存処理
  js/ui/counter.js           カウント画面
  js/ui/stats.js             収支画面
  js/ui/records.js           記録一覧・編集
  js/ui/settings.js          設定（機種登録・店登録・連携・バックアップ）
  gas/Code.gs                Apps Script（本人がシートに貼る）
  docs/setup-guide.md        PC 向け設定手順書
  scripts/make-icons.cjs     アイコン生成（Playwright で SVG を PNG に）
  tests/*.test.mjs           node --test のテスト
  tests/e2e/smoke.cjs        Playwright の通しテスト
  package.json               {"type":"module", scripts: test, e2e}
```

## データの形（全タスク共通）

```js
// 機種
Machine = { id, name, settings: string[],            // 例 ["1","2","3","4","5","6"]
  items: Item[], updatedAt: string }
Item = { id, name,
  kind: "rate" | "confirm",
  base: "games" | <別の Item の id>,                  // kind:"rate" のみ意味を持つ
  fromCounter: boolean,                               // 台データから入力可（base:"games" のときのみ）
  inputMode: "denominator" | "percent",               // 入力欄の表示形式
  values: (number|null)[],                            // 設定ごとの発生確率 p（0<p≤1）。settings と同じ長さ
  allowed: boolean[] }                                // kind:"confirm" のみ。true の設定が残る
// 店
Shop = { id, name, rate: number, updatedAt }          // rate: 円/枚
// カウント中
Session = { id, machineId, shopId, date: "YYYY-MM-DD",
  startGames: number|null, startCounts: {[itemId]: number},
  currentGames: number|null, counts: {[itemId]: number},
  cashIn: number, medalIn: number }
// 記録
GameRecord = { id, date, machineId, machineName, shopId, shopName, rate,
  items: {id, name}[], startGames, endGames, startCounts, counts,
  cashIn, medalIn, medalOut, memo, balance, createdAt, updatedAt }
// 送信待ち
Op = { op: "upsert" | "delete", kind: "record" | "machine" | "shop", id, data?: object }
// 全体
State = { version: 1, machines: Machine[], shops: Shop[], records: GameRecord[],
  session: Session|null, outbox: Op[],
  settings: { gasUrl: string, token: string, lastSyncAt: string|null, lastSyncError: string|null } }
```

---

### Task 1: 下準備と共通ユーティリティ

**Files:**
- Create: `package.json`, `.gitignore`, `js/util.js`
- Test: `tests/util.test.mjs`

**Interfaces:**
- Produces:
  - `parseNumber(input: string|number|null|undefined): number|null`
  - `toProbability(input: string|number, mode: "denominator"|"percent"): number|null`
  - `fromProbability(p: number|null, mode): string`（入力欄に戻す表示用。分母は小数 2 桁まで、末尾の 0 は削る）
  - `newId(): string`
  - `todayISO(date?: Date): string`（端末の現地時刻で "YYYY-MM-DD"）

- [ ] **Step 1: リポジトリを用意する**

`/home/user/slot-tracker` で `git init -b main`。`package.json` は `{"name":"slot-tracker","private":true,"type":"module","scripts":{"test":"node --test tests/","e2e":"node tests/e2e/smoke.cjs"}}`。`.gitignore` は `node_modules/`, `test-results/`, `*.log`。設計書と計画書もこのコミットに含める。

- [ ] **Step 2: 失敗するテストを書く**

```js
import { test } from "node:test"; import assert from "node:assert/strict";
import { parseNumber, toProbability, fromProbability, todayISO, newId } from "../js/util.js";
test("parseNumber は全角・カンマ・空白を読む", () => {
  assert.equal(parseNumber("３２４０"), 3240);
  assert.equal(parseNumber(" 3,240 "), 3240);
  assert.equal(parseNumber("１．５"), 1.5);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber("abc"), null);
  assert.equal(parseNumber(null), null);
  assert.equal(parseNumber(12), 12);
});
test("toProbability", () => {
  assert.equal(toProbability("287.4", "denominator"), 1 / 287.4);
  assert.equal(toProbability("1/287.4", "denominator"), 1 / 287.4);
  assert.equal(toProbability("30", "percent"), 0.3);
  assert.equal(toProbability("0", "denominator"), null);
  assert.equal(toProbability("0.5", "denominator"), null);   // 分母が 1 未満は不正
  assert.equal(toProbability("120", "percent"), null);
  assert.equal(toProbability("", "percent"), null);
});
test("fromProbability", () => {
  assert.equal(fromProbability(1 / 287.4, "denominator"), "287.4");
  assert.equal(fromProbability(0.3, "percent"), "30");
  assert.equal(fromProbability(null, "percent"), "");
});
test("todayISO と newId", () => {
  assert.equal(todayISO(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.notEqual(newId(), newId());
});
```

- [ ] **Step 3: 失敗を確認** — Run: `npm test` / Expected: FAIL（モジュールがない）

- [ ] **Step 4: `js/util.js` を実装** — 全角→半角は `String.prototype.normalize("NFKC")`。`newId` は `crypto.randomUUID()`（ない環境では時刻＋乱数）。

- [ ] **Step 5: 成功を確認** — Run: `npm test` / Expected: PASS

- [ ] **Step 6: Commit** — `git add -A && git commit -m "chore: scaffold project and add number/id utilities"`

---

### Task 2: 設定推測

**Files:**
- Create: `js/estimate.js`
- Test: `tests/estimate.test.mjs`

**Interfaces:**
- Consumes: データの形 `Machine`, `Session`
- Produces:
  - `ownGames(play: Session): number|null` — `currentGames - (startGames ?? 0)`。`currentGames` が null なら null。
  - `itemTrials(machine: Machine, item: Item, play: Session): {n: number, k: number}`
  - `estimate(machine: Machine, play: Session): {status:"ok", probs: number[]} | {status:"no-games"} | {status:"all-excluded"}`

試行回数の決め方（仕様どおり）：
- `base:"games"` かつ `fromCounter` かつ `startGames` が数値かつ `startCounts[item.id]` が数値 → `n = currentGames`, `k = startCounts[id] + (counts[id] ?? 0)`
- `base:"games"` その他 → `n = ownGames`, `k = counts[id] ?? 0`
- `base:<itemId>` → `n = counts[base] ?? 0`（自分の分のみ）, `k = counts[id] ?? 0`

推測：
- `ownGames` が null または 0 以下 → `no-games`
- `kind:"rate"` の項目のうち、`n === 0`、`k > n`、`values` に null がある項目は飛ばす
- 対数尤度 `k·ln p + (n−k)·ln(1−p)`。`p === 1` で `n−k > 0` なら −∞
- `kind:"confirm"` で `counts[id] > 0` の項目は、`allowed[i] === false` の設定を −∞ にする
- 全設定が −∞ → `all-excluded`。それ以外は最大値を引いて exp し、合計 1 に正規化

- [ ] **Step 1: 失敗するテストを書く**

```js
const M = { id:"m", name:"テスト", settings:["1","6"], items:[
  { id:"big", name:"BIG", kind:"rate", base:"games", fromCounter:true, inputMode:"denominator", values:[1/300, 1/250], allowed:[] },
  { id:"suika", name:"BIG中スイカ", kind:"rate", base:"big", fromCounter:false, inputMode:"percent", values:[0.1, 0.3], allowed:[] },
  { id:"kakutei", name:"6確定", kind:"confirm", base:"games", fromCounter:false, inputMode:"percent", values:[], allowed:[false, true] },
]};
const play = (o) => ({ startGames:null, startCounts:{}, currentGames:null, counts:{}, cashIn:0, medalIn:0, ...o });

test("ゲーム数なし・逆転は no-games", () => {
  assert.deepEqual(estimate(M, play({})), { status:"no-games" });
  assert.deepEqual(estimate(M, play({ startGames:1000, currentGames:900 })), { status:"no-games" });
});
test("台データありの BIG は総ゲーム数と開始回数を含める", () => {
  assert.deepEqual(itemTrials(M, M.items[0], play({ startGames:1000, startCounts:{big:4}, currentGames:1500, counts:{big:2} })), { n:1500, k:6 });
});
test("台データの回数が空なら自分の分だけ", () => {
  assert.deepEqual(itemTrials(M, M.items[0], play({ startGames:1000, currentGames:1500, counts:{big:2} })), { n:500, k:2 });
});
test("基準が別項目なら、その項目の自分の回数が試行回数", () => {
  assert.deepEqual(itemTrials(M, M.items[1], play({ startGames:1000, startCounts:{big:4}, currentGames:1500, counts:{big:5, suika:2} })), { n:5, k:2 });
});
test("BIG が多いほど設定6寄り、確率の合計は 1", () => {
  const r = estimate(M, play({ currentGames:3000, counts:{big:15} }));
  assert.equal(r.status, "ok");
  assert.ok(r.probs[1] > r.probs[0]);
  assert.ok(Math.abs(r.probs[0] + r.probs[1] - 1) < 1e-9);
});
test("手計算と一致", () => {
  const r = estimate(M, play({ currentGames:300, counts:{big:1} }));
  const l1 = Math.log(1/300) + 299*Math.log(1-1/300), l6 = Math.log(1/250) + 299*Math.log(1-1/250);
  const e6 = Math.exp(l6 - Math.max(l1,l6)), e1 = Math.exp(l1 - Math.max(l1,l6));
  assert.ok(Math.abs(r.probs[1] - e6/(e1+e6)) < 1e-9);
});
test("確定演出で設定1が 0%", () => {
  const r = estimate(M, play({ currentGames:100, counts:{kakutei:1} }));
  assert.deepEqual(r.probs, [0, 1]);
});
test("全設定が外れたら all-excluded", () => {
  const M2 = { ...M, items:[{ ...M.items[2], allowed:[false,false] }] };
  assert.deepEqual(estimate(M2, play({ currentGames:100, counts:{kakutei:1} })), { status:"all-excluded" });
});
test("数値が欠けた項目は無視（均等のまま）", () => {
  const M3 = { ...M, items:[{ ...M.items[0], values:[1/300, null] }] };
  assert.deepEqual(estimate(M3, play({ currentGames:3000, counts:{big:15} })).probs, [0.5, 0.5]);
});
```

- [ ] **Step 2: 失敗を確認** — Run: `node --test tests/estimate.test.mjs` / Expected: FAIL
- [ ] **Step 3: `js/estimate.js` を実装**
- [ ] **Step 4: 成功を確認** — Run: `node --test tests/estimate.test.mjs` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -am "feat: add setting estimation"`（新規ファイルは `git add` してから）

---

### Task 3: 収支計算と集計

**Files:**
- Create: `js/money.js`
- Test: `tests/money.test.mjs`

**Interfaces:**
- Produces:
  - `recordBalance(r: {rate, cashIn, medalIn, medalOut}): number` — `Math.round(medalOut*rate - cashIn - medalIn*rate)`。欠けた値は 0 扱い。
  - `monthRange(ym: "YYYY-MM"): {from, to}`
  - `summarize(records: GameRecord[], range?: {from?: string, to?: string}): Summary`
  - `Summary = { total, count, dayCount, dayWins, days: {date, total}[] /* 日付昇順 */, byShop: Row[], byMachine: Row[] }`、`Row = { name, total, count, wins }`（total 降順。名前は記録に写した `shopName`/`machineName` でまとめる）

- [ ] **Step 1: 失敗するテストを書く**

```js
const rec = (date, shopName, machineName, balance) => ({ date, shopName, machineName, balance });
test("recordBalance", () => {
  assert.equal(recordBalance({ rate:20, cashIn:10000, medalIn:0, medalOut:1500 }), 20000);
  assert.equal(recordBalance({ rate:17.86, cashIn:5000, medalIn:100, medalOut:0 }), -6786);
});
test("monthRange", () => {
  assert.deepEqual(monthRange("2026-02"), { from:"2026-02-01", to:"2026-02-28" });
  assert.deepEqual(monthRange("2028-02"), { from:"2028-02-01", to:"2028-02-29" });
});
test("日別は合計、勝率は日単位、店別・機種別は記録単位", () => {
  const rs = [ rec("2026-12-01","A","ハナ",5000), rec("2026-12-01","A","沖",-8000),
               rec("2026-12-02","B","ハナ",3000), rec("2026-11-30","A","ハナ",999) ];
  const s = summarize(rs, monthRange("2026-12"));
  assert.equal(s.total, 0); assert.equal(s.count, 3);
  assert.deepEqual(s.days, [{date:"2026-12-01",total:-3000},{date:"2026-12-02",total:3000}]);
  assert.equal(s.dayCount, 2); assert.equal(s.dayWins, 1);
  assert.deepEqual(s.byMachine, [{name:"ハナ",total:8000,count:2,wins:2},{name:"沖",total:-8000,count:1,wins:0}]);
  assert.deepEqual(s.byShop.map(r=>r.name), ["B","A"]);
});
test("記録なし", () => {
  assert.deepEqual(summarize([]), { total:0, count:0, dayCount:0, dayWins:0, days:[], byShop:[], byMachine:[] });
});
```

- [ ] **Step 2: 失敗を確認** — Run: `node --test tests/money.test.mjs` / Expected: FAIL
- [ ] **Step 3: `js/money.js` を実装**（収支 0 の日・記録は勝ちに数えない）
- [ ] **Step 4: 成功を確認** — Expected: PASS
- [ ] **Step 5: Commit** — `feat: add balance calculation and summaries`

---

### Task 4: 状態と保存

**Files:**
- Create: `js/state.js`
- Test: `tests/state.test.mjs`

**Interfaces:**
- Consumes: `newId`, `todayISO`（Task 1）、`recordBalance`（Task 3）
- Produces（すべて `state` を直接書き換える。保存は呼び出し側が `saveState` で行う）:
  - `STORAGE_KEY = "slot-tracker-v1"`
  - `emptyState(): State`
  - `loadState(storage: Storage): State` — 未保存なら `emptyState()`。JSON が壊れていたら元の文字列を `slot-tracker-v1-corrupt-<Date.now()>` に退避して `emptyState()`。
  - `saveState(storage: Storage, state: State): void`
  - `enqueue(state, op: Op): void` — 同じ `kind`+`id` の既存 op は取り除いてから末尾に追加。
  - `upsertMachine(state, m: Machine): Machine` / `upsertShop(state, s: Shop): Shop` — id がなければ振る。`updatedAt` を更新。upsert を enqueue。
  - `deleteMachine(state, id)` / `deleteShop(state, id)` — カウント中の機種・店なら `Error("IN_USE")`。delete を enqueue。
  - `startSession(state, {machineId, shopId, startGames, startCounts}): Session` — 進行中があれば `Error("SESSION_EXISTS")`。`date` は `todayISO()`、`currentGames` は `startGames`。
  - `updateSession(state, patch: Partial<Session>): void`
  - `addCount(state, itemId, delta: 1|-1): void` — 0 未満にしない。
  - `addCash(state, yen: number): void`（0 未満にしない）
  - `finishSession(state, {medalOut, memo}): GameRecord` — 機種名・店名・単価・項目 `{id,name}` を写し、`endGames = currentGames`、`balance` を計算、`records` に追加、upsert を enqueue、`session = null`。
  - `cancelSession(state): void`（記録せず破棄。UI で確認を挟む）
  - `upsertRecord(state, r: GameRecord): GameRecord` — `balance` を再計算し `updatedAt` 更新、enqueue。
  - `deleteRecord(state, id): void`

- [ ] **Step 1: 失敗するテストを書く**（`storage` は `Map` を包んだ `getItem/setItem` の偽物）

```js
test("保存して読み戻すと同じ", ...)            // saveState → loadState で deepEqual
test("壊れた保存データは退避して空で始める", ...) // setItem(STORAGE_KEY,"{bad") → loadState が emptyState、退避キーに "{bad"
test("終了して記録で名前・単価を写す", () => {
  // shop {name:"A店", rate:20}, machine {name:"ハナ", items:[BIG]} を登録 → startSession → updateSession({currentGames:500})
  // addCount("big",1) → addCash(10000) → finishSession({medalOut:800, memo:"x"})
  // 記録: machineName "ハナ", shopName "A店", rate 20, balance 6000, endGames 500, counts {big:1}, session null
  // その後 upsertShop で名前を "B店"、rate 5 に変えても records[0].shopName === "A店", balance === 6000
});
test("回数は 0 未満にならない", ...)           // addCount(-1) を 0 から → 0
test("カウント中の機種・店は削除できない", ...)  // assert.throws(() => deleteMachine(s, id), /IN_USE/)
test("同じ対象の送信待ちはまとめる", ...)       // upsertShop を 2 回 → outbox.length === 1、deleteShop 後は op "delete" 1 件
test("進行中があると新しく始められない", ...)   // SESSION_EXISTS
```

- [ ] **Step 2: 失敗を確認** — Run: `node --test tests/state.test.mjs` / Expected: FAIL
- [ ] **Step 3: `js/state.js` を実装**
- [ ] **Step 4: 成功を確認** — Expected: PASS
- [ ] **Step 5: Commit** — `feat: add app state, persistence and actions`

---

### Task 5: スプレッドシート同期とファイルバックアップ

**Files:**
- Create: `js/sync.js`, `js/backup.js`
- Test: `tests/sync.test.mjs`, `tests/backup.test.mjs`

**Interfaces:**
- Consumes: `State`, `enqueue`（Task 4）
- Produces:
  - `flush(state, fetchFn = fetch): Promise<{ok:true, sent:number} | {ok:false, error:string}>`
    - `gasUrl` が空 → `{ok:false, error:"NOT_CONFIGURED"}`。outbox が空 → `{ok:true, sent:0}`（通信しない）。
    - `POST gasUrl`、`headers: {"Content-Type":"text/plain;charset=utf-8"}`（プリフライト回避）、body `JSON.stringify({token, ops})`。
    - 通信例外 → `"NETWORK"`、JSON でない応答 → `"BAD_RESPONSE"`、`{ok:false,error}` → その `error`（例 `"BAD_TOKEN"`）。
    - 成功時は**送った op だけ**を outbox から除く（送信中に積まれた op は残す）。`lastSyncAt` を ISO 時刻に、`lastSyncError` を null に。失敗時は `lastSyncError` にエラーコード。
  - `fetchDump(state, fetchFn = fetch): Promise<{ok:true, data:{records, machines, shops}} | {ok:false, error}>` — `GET ${gasUrl}?action=dump&token=${encodeURIComponent(token)}`。エラー分類は flush と同じ。
  - `restore(state, data, {discardOutbox}: {discardOutbox: boolean}): void` — outbox が空でなく `discardOutbox` が false なら `Error("OUTBOX_NOT_EMPTY")`。records / machines / shops を置き換え、outbox を空にする。session と settings はそのまま。
  - `exportJSON(state): string` — `{app:"slot-tracker", version:1, exportedAt, machines, shops, records}`
  - `importJSON(state, text): void` — 不正 JSON や `app`/`version` 不一致は `Error("BAD_FILE")`。置き換えたあと全件の upsert を enqueue。
  - エラーコードの日本語表示用 `syncErrorMessage(code): string`（NOT_CONFIGURED「連携が設定されていません」、NETWORK「通信できませんでした（圏外の可能性）」、BAD_RESPONSE「スプレッドシートの公開設定を確認してください」、BAD_TOKEN「合言葉が一致しません」、それ以外「送信に失敗しました（コード）」）。`js/sync.js` に置く。

- [ ] **Step 1: 失敗するテストを書く**（`fetchFn` は呼び出し内容を記録して決めた応答を返す偽物）

```js
test("未設定なら送らない", ...)                   // error "NOT_CONFIGURED"、fetch 呼び出し 0 回
test("成功で送信待ちが空になり最終送信日時が入る", ...) // 応答 {ok:true} → outbox [], lastSyncAt が文字列
test("送信本文は合言葉と ops、text/plain", ...)    // 記録した body を JSON.parse して token と ops.length を確認
test("圏外では送信待ちが残る", ...)               // fetch が throw → error "NETWORK"、outbox 長さ不変、lastSyncError "NETWORK"
test("HTML が返ったら BAD_RESPONSE", ...)         // text() が "<html>..." → outbox 不変
test("合言葉違い", ...)                          // {ok:false, error:"BAD_TOKEN"} → outbox 不変
test("送信中に積まれた op は残る", ...)           // fetch の中で enqueue → 成功後 outbox にその 1 件だけ残る
test("送信待ちがあると復元を止める", ...)          // assert.throws(restore(..., {discardOutbox:false}), /OUTBOX_NOT_EMPTY/)
test("復元は記録を置き換え、カウント中は保つ", ...)
test("書き出し→読み込みで同じデータ、全件が送信待ちに入る", ...)
test("別アプリのファイルは BAD_FILE", ...)
```

- [ ] **Step 2: 失敗を確認** — Run: `node --test tests/sync.test.mjs tests/backup.test.mjs` / Expected: FAIL
- [ ] **Step 3: `js/sync.js` と `js/backup.js` を実装**
- [ ] **Step 4: 成功を確認** — Expected: PASS
- [ ] **Step 5: Commit** — `feat: add spreadsheet sync and file backup`

---

### Task 6: Apps Script

**Files:**
- Create: `gas/Code.gs`
- Test: `tests/gas.test.mjs`

**Interfaces:**
- Consumes: Task 5 の送受信の形（POST `{token, ops}` → `{ok:true, applied:n}` / `{ok:false, error}`、GET `action=dump&token=` → `{ok:true, records, machines, shops}`）
- Produces: `doPost(e)`, `doGet(e)`。先頭に `const TOKEN = "ここに合言葉を入れる";`。

シート（なければ見出し行付きで作る。1 列目が id、最終列が json）：
- `記録`: id, 日付, 店, 機種, 開始G, 終了G, 自分G, 項目, 現金投資, 貯メダル投資, 回収枚数, 収支, メモ, 更新日時, json（「項目」は `BIG:13, REG:9` 形式。`自分G = 終了G − (開始G ?? 0)`）
- `機種`: id, 機種名, 更新日時, json
- `店`: id, 店名, 交換単価, 更新日時, json

upsert は id の行を上書き、なければ末尾に追加。delete は該当行を削除。`LockService.getScriptLock()` で排他。dump は各シートの json 列を `JSON.parse` して返す。TOKEN 不一致は `{ok:false, error:"BAD_TOKEN"}`。応答は `ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON)`。

- [ ] **Step 1: 失敗するテストを書く** — `node:vm` で `gas/Code.gs` を読み込み、`SpreadsheetApp` / `ContentService` / `LockService` の偽物（シートは二次元配列）を渡す。

```js
test("合言葉違いは拒否", ...)              // doPost body {token:"x"} → {ok:false,error:"BAD_TOKEN"}
test("初回でシートと見出しを作る", ...)       // 記録シート 1 行目が上の見出しと一致
test("同じ id は上書き、行は増えない", ...)
test("記録シートは人が読める列で並ぶ", ...)   // 項目 "BIG:13, REG:9"、自分G 1240、収支
test("delete で行が消える", ...)
test("dump で json 列から全件が戻る", ...)
```

- [ ] **Step 2: 失敗を確認** — Run: `node --test tests/gas.test.mjs` / Expected: FAIL
- [ ] **Step 3: `gas/Code.gs` を実装**（Apps Script で動く書き方のみ。`import`/`export` は使わない）
- [ ] **Step 4: 成功を確認** — Expected: PASS
- [ ] **Step 5: Commit** — `feat: add Apps Script backend`

---

### Task 7: 画面の骨組みと設定画面（機種・店・連携・バックアップ）

**Files:**
- Create: `index.html`, `css/app.css`, `js/app.js`, `js/ui/settings.js`, `tests/e2e/smoke.cjs`
- Create（空の描画だけ）: `js/ui/counter.js`, `js/ui/stats.js`, `js/ui/records.js`

**Interfaces:**
- Consumes: Task 1〜5 の全関数
- Produces:
  - 各画面モジュールは `export function render(root: HTMLElement, ctx: Ctx): void`
  - `Ctx = { state: State, save(): void /* saveState して必要なら flush を試みる */, rerender(): void, go(tab: "counter"|"stats"|"records"|"settings"): void }`
  - `ctx.save()` は保存を同期で行い、`flush` は待たずに裏で呼ぶ（ボタンが通信を待たない）。`flush` は起動時と `online` イベントでも呼ぶ。
  - 下部タブ：「カウント」「収支」「記録」「設定」。`data-testid="tab-<name>"`。
- 設定画面の内容：
  - 店一覧と編集（店名、交換単価 円/枚。保存・削除。削除は `confirm`）
  - 機種一覧と編集：機種名、設定の並び（カンマ区切りで入力、既定 `1,2,3,4,5,6`）、項目の追加・並べ替え（上下ボタン）・削除。各項目：名前、種類（確率／確定）、基準（ゲーム数／他の項目）、台データから入力（基準がゲーム数のときのみ表示）、入力形式（1/◯◯ ／ %）、設定ごとの値。確定は設定ごとの「残る」チェック。「コピーして新規」ボタン。
  - 値の入力欄は `inputmode="decimal"`、読み取りは `parseNumber`/`toProbability`。
  - スプレッドシート連携：URL と合言葉の入力欄、「今すぐ送信」、送信待ち件数、最終送信日時、最後のエラー（`syncErrorMessage`）、「スプレッドシートから復元」（送信待ちがあれば「未送信 N 件が消えます」と確認して `discardOutbox:true`）、手順書へのリンク（`docs/setup-guide.md` の GitHub 上の URL。Task 11 で確定するまで相対パス）。
  - ファイルバックアップ：「書き出し」（`Blob` を `a[download]` で保存。ファイル名 `slot-tracker-YYYY-MM-DD.json`）、「読み込み」（`input[type=file]`、確認を挟む）。
  - 削除が `IN_USE` で失敗したら「カウント中のため削除できません」と表示。

- [ ] **Step 1: 失敗する通しテストを書く** — `tests/e2e/smoke.cjs`：環境変数 `BASE_URL` があればそこを開き、なければ `python3 -m http.server` をランダムポートで起動して開く。毎回新しいブラウザコンテキスト（空の保存領域）で始め、`require('playwright').chromium` で iPhone サイズ（390×844）を開く。この時点のシナリオ：
  - 設定タブで店「テスト店」交換単価 20 を登録
  - 機種「テスト機」設定 `1,6`、項目 BIG（確率・ゲーム数・台データ可・分母 300 / 250）、BIG中スイカ（確率・基準 BIG・% 10 / 30）、6確定（確定・6 だけ残る）を登録
  - 再読み込みしても両方の一覧に残っている
  - 店をもう一度開いて名前を変えると一覧に反映される
  - ページのコンソールエラーが 0 件
- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e` / Expected: FAIL
- [ ] **Step 3: 実装** — 見た目は暗い背景、文字 16px 以上、タップ領域 44px 以上。
- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `feat: add app shell and settings screens`

---

### Task 8: カウント画面

**Files:**
- Modify: `js/ui/counter.js`, `css/app.css`, `tests/e2e/smoke.cjs`

**Interfaces:**
- Consumes: `startSession`, `updateSession`, `addCount`, `addCash`, `finishSession`, `cancelSession`, `estimate`, `itemTrials`, `ownGames`, `parseNumber`
- 画面：
  - 進行中なし：機種・店の選択（どちらも未登録なら設定タブへの案内）、開始時の台データ（総ゲーム数、`fromCounter` の項目の回数、すべて任意）、「開始」。
  - 進行中：見出しに機種名／店名。総ゲーム数の入力欄（`inputmode="numeric"`、入力のたびに `updateSession` → 保存。読めない入力は無視して前の値を保つ）と「自分 ◯G」。投資「+1000円」ボタンと現金投資・貯メダル投資の直接入力。項目ごとに大きな「+1」（`data-testid="plus-<itemId>"`）、小さな「−1」、回数、現在の確率（基準がゲーム数なら `1/◯◯.◯`、それ以外は `◯%`。n=0 なら「—」）。確定項目は「出た」ボタンと回数。
  - 設定推測：設定ごとに横棒と %（小数 0 桁、`data-testid="prob-<settingLabel>"`）。`no-games` は「ゲーム数を入力してください」、`all-excluded` は「すべての設定が外れました。機種の登録を確認してください」。
  - 「終了して記録」：回収枚数（必須、0 可）とメモを入力して確定 → 収支を表示して収支タブへ。「破棄」：確認後に `cancelSession`。
  - +1 で画面全体を作り直さない（回数・確率・推測の部分だけ更新）。

- [ ] **Step 1: 通しテストを足す**
  - 開始時の総ゲーム数 1000、BIG 4 で開始 → 総ゲーム数に「１５００」（全角）を入力 → 「自分 500G」
  - BIG +1 を 2 回、スイカ +1 を 1 回、−1 を 1 回押すとスイカは 0
  - 推測の % の合計が 99〜101
  - **再読み込みしても** 総ゲーム数 1500・BIG 2・投資の値が残る
  - 6確定の「出た」を押すと `prob-1` が `0%`
  - 総ゲーム数を 900 にすると「ゲーム数を入力してください」
  - 「+1000円」を 3 回、回収 800 枚で終了 → 収支 +13,000 円が表示される
- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e` / Expected: FAIL
- [ ] **Step 3: 実装**
- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `feat: add in-play counter screen`

---

### Task 9: 収支画面と記録一覧

**Files:**
- Modify: `js/ui/stats.js`, `js/ui/records.js`, `css/app.css`, `tests/e2e/smoke.cjs`

**Interfaces:**
- Consumes: `summarize`, `monthRange`, `upsertRecord`, `deleteRecord`
- 収支画面：期間切り替え「月」（前月・翌月ボタン、既定は今月）「今年」「全期間」。合計収支（`data-testid="total"`、`+12,345円` / `−8,000円`、プラスとマイナスで色を変える）、記録数、勝率（`dayWins/dayCount`、日数 0 なら「—」）。日別の棒グラフ（SVG、0 の線を基準に上下）と累計の折れ線を重ねる。店別・機種別の表（名前、収支、回数、勝ち）。
- 記録画面：新しい順の一覧（日付、店、機種、収支）。開くと編集フォーム（日付、現金投資、貯メダル投資、回収枚数、終了ゲーム数、メモ。各回数は表示のみ）。保存で `upsertRecord`、削除は確認後 `deleteRecord`。

- [ ] **Step 1: 通しテストを足す**
  - Task 8 で作った記録が収支タブで `+13,000円`
  - 記録を開いて回収を 500 枚に変えて保存 → 収支タブで `+7,000円`
  - 前月に切り替えると `0円`、記録 0 件
  - 記録を削除すると一覧が空
- [ ] **Step 2: 失敗を確認** — Expected: FAIL
- [ ] **Step 3: 実装**
- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `feat: add stats and records screens`

---

### Task 10: ホーム画面アプリ化とオフライン

**Files:**
- Create: `manifest.webmanifest`, `sw.js`, `scripts/make-icons.cjs`, `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png`
- Modify: `index.html`, `js/app.js`, `tests/e2e/smoke.cjs`

**Interfaces:**
- `manifest.webmanifest`：`name:"スロット記録"`, `short_name:"スロット記録"`, `start_url:"./"`, `scope:"./"`, `display:"standalone"`, 背景色・テーマ色は app.css の背景色、アイコン 192/512。
- `index.html`：`<link rel="manifest">`, `<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`（180×180）, `<meta name="apple-mobile-web-app-capable" content="yes">`, `viewport-fit=cover`。パスはすべて相対（GitHub Pages のサブパス `/slot-tracker/` で動くように）。
- `sw.js`：`const CACHE = "slot-tracker-v1"`。install で全アプリファイルを事前キャッシュ（`APP_FILES` 配列にファイルを列挙）、同一オリジンの GET はキャッシュを先に返しつつ裏で取り直して更新（次に開いたとき新しい版）。他オリジン（Apps Script）は触らない。
- `js/app.js`：起動時に `navigator.serviceWorker.register("sw.js")`、`navigator.storage?.persist?.()`。ホーム画面から開かれていない（`navigator.standalone !== true` かつ `display-mode: standalone` でない）ときは上部に案内「Safari の共有ボタン →『ホーム画面に追加』から追加して使ってください。追加しないと、しばらく開かなかったときにデータが消えることがあります。」を出す（閉じるボタン付き、閉じた状態は保存）。
- アイコン：`scripts/make-icons.cjs` が Playwright で SVG（暗い背景に「7」）を描いて 3 サイズの PNG を書き出す。

- [ ] **Step 1: 通しテストを足す** — SW の登録完了を待ってから `context.setOffline(true)` で再読み込みしてもタブが表示され、登録済みの機種が見える。manifest が 200 で取得できる。
- [ ] **Step 2: 失敗を確認** — Expected: FAIL
- [ ] **Step 3: 実装** — `node scripts/make-icons.cjs` でアイコンを作る
- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `feat: make app installable and offline-capable`

---

### Task 11: 手順書と README

**Files:**
- Create: `docs/setup-guide.md`, `README.md`
- Modify: `js/ui/settings.js`（手順書リンクを確定 URL に）

**内容：**
- `docs/setup-guide.md`（PC 向け、ボタン名を正確に、画像なし）：
  1. iPhone でツールを開いてホーム画面に追加する
  2. PC で Google スプレッドシートを新規作成 → 拡張機能 → Apps Script → `gas/Code.gs` の中身を貼る（リポジトリ上の Raw 表示のリンクを載せる）→ `TOKEN` に自分で決めた合言葉を書く → 保存
  3. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」→ 実行ユーザー「自分」、アクセスできるユーザー「全員」→ デプロイ → アクセスを承認 →「このアプリは Google で確認されていません」で「詳細」→「（安全ではないページ）に移動」→ 許可
  4. ウェブアプリの URL（`https://script.google.com/macros/s/.../exec`）をツールの設定に貼り、合言葉も入れて「今すぐ送信」→ シートに行が増えることを確認
  5. スクリプトを直したら「デプロイを管理」→ 編集 →「新バージョン」で更新する（URL は変わらない）
  6. URL と合言葉は人に見せない
- `README.md`：何のツールか、URL、手順書へのリンク、開発者向け（`npm test`, `npm run e2e`）。

- [ ] **Step 1: 書く**
- [ ] **Step 2: 手順書の内容を `gas/Code.gs` の TOKEN 行・シート名と照らして確認** — Run: `grep -n "TOKEN" gas/Code.gs docs/setup-guide.md`
- [ ] **Step 3: Commit** — `docs: add setup guide and README`

---

### Task 12: GitHub Pages で公開（本人の作業あり）

**本人にやってもらうこと（PC）：**
1. GitHub アカウントを作る。
2. 空の公開リポジトリ `slot-tracker` を作る（README なし）。
3. Claude から GitHub に書き込めるように接続する（その時点で `read_documentation` の `github.access` を読み、手順を案内する）。

**Claude の作業：**
- [ ] **Step 1:** `add_repo`（`access:"push"`）でリポジトリを追加し、`git remote add origin` → `git push -u origin main`
- [ ] **Step 2:** GitHub Pages を main ブランチのルートから公開（`gh api -X POST repos/<owner>/slot-tracker/pages -f "source[branch]=main" -f "source[path]=/"`。権限で失敗したら、本人に Settings → Pages の操作を案内）
- [ ] **Step 3:** 公開 URL を README・手順書・設定画面のリンクに反映して push
- [ ] **Step 4:** 公開 URL に対して通しテストを実行 — Run: `BASE_URL=https://<owner>.github.io/slot-tracker/ npm run e2e`（`smoke.cjs` は `BASE_URL` があればローカルサーバーを立てない）/ Expected: PASS
- [ ] **Step 5:** 本人に URL を伝え、手順書の 1〜4 を案内する
