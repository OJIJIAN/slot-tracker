// スロット記録ツール用 Apps Script
// 使い方は docs/setup-guide.md を見てください。
// ↓ 自分で決めた合言葉に書き換えて保存してください（ツールの設定画面にも同じものを入れます）。
const TOKEN = "ここに合言葉を入れる";

const SHEETS = {
  record: {
    name: "記録",
    header: ["id", "日付", "店", "機種", "開始G", "終了G", "自分G", "項目", "現金投資", "貯メダル投資", "回収枚数", "収支", "メモ", "更新日時", "json"],
    row: function (r) {
      var own = (r.endGames === null || r.endGames === undefined) ? "" : r.endGames - (r.startGames || 0);
      var counts = r.counts || {};
      var items = (r.items || []).map(function (it) { return it.name + ":" + (counts[it.id] || 0); }).join(", ");
      return [r.id, r.date, r.shopName, r.machineName, nz(r.startGames), nz(r.endGames), own, items,
        r.cashIn || 0, r.medalIn || 0, r.medalOut || 0, r.balance || 0, r.memo || "", r.updatedAt || ""];
    },
  },
  machine: {
    name: "機種",
    header: ["id", "機種名", "更新日時", "json"],
    row: function (m) { return [m.id, m.name, m.updatedAt || ""]; },
  },
  shop: {
    name: "店",
    header: ["id", "店名", "交換単価", "更新日時", "json"],
    row: function (s) { return [s.id, s.name, s.rate, s.updatedAt || ""]; },
  },
};

function nz(v) { return (v === null || v === undefined) ? "" : v; }

// = + - @ で始まる文字列は数式として解釈されるので先頭に ' を付ける
function safe(v) {
  if (typeof v === "string" && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheetFor(kind) {
  var def = SHEETS[kind];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.appendRow(def.header);
  }
  return sh;
}

function findRow(sh, id) {
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) return i + 1;
  }
  return -1;
}

function apply(op) {
  var def = SHEETS[op.kind];
  if (!def) return false;
  var sh = sheetFor(op.kind);
  var rowNo = findRow(sh, op.id);
  if (op.op === "delete") {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return true;
  }
  if (op.op !== "upsert" || !op.data) return false;
  var row = def.row(op.data).map(safe).concat([JSON.stringify(op.data)]);
  if (rowNo > 0) sh.getRange(rowNo, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return true;
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return out({ ok: false, error: "BAD_REQUEST" });
  }
  if (!body || body.token !== TOKEN) return out({ ok: false, error: "BAD_TOKEN" });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    Object.keys(SHEETS).forEach(sheetFor);
    var applied = 0;
    (body.ops || []).forEach(function (op) { if (apply(op)) applied++; });
    return out({ ok: true, applied: applied });
  } finally {
    lock.releaseLock();
  }
}

function readAll(kind) {
  var values = sheetFor(kind).getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var json = values[i][values[i].length - 1];
    try { list.push(JSON.parse(json)); } catch (err) { /* 壊れた行は飛ばす */ }
  }
  return list;
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.token !== TOKEN) return out({ ok: false, error: "BAD_TOKEN" });
  if (p.action === "dump") {
    return out({ ok: true, records: readAll("record"), machines: readAll("machine"), shops: readAll("shop") });
  }
  return out({ ok: false, error: "BAD_REQUEST" });
}
