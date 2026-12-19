/**
 * ReceiptGPT HK — Code.gs (Google Apps Script Web App)
 * 部署：部署 > 新增部署 > 網頁應用程式 > 執行身分「我」、存取權「所有人」
 * 先到「專案設定 > 指令碼屬性」新增：GEMINI_API_KEY、SECRET_TOKEN
 * 然後手動執行一次 setupSheets()（會要求授權 Sheets / Drive / 外部連線）
 *
 * 注意：Apps Script 讀唔到自訂 HTTP Header，所以 Token 放喺 JSON body 嘅 "token"（POST）
 * 或網址參數 ?token=（GET）。Web App 用 Content-Type: text/plain 以避開 CORS preflight。
 */
const CFG = {
  MODEL: 'gemini-2.5-flash',
  FOLDER: 'ReceiptGPT_HK_Receipts',
  TZ: 'Asia/Hong_Kong',
  CATEGORIES: ['餐飲', '交通', '購物', '娛樂', '生活', '醫療', '住屋', '薪金', '轉帳', '未記錄調整', '其他']
};
const TX_HEAD = ['id', 'timestamp', 'date', 'type', 'amount', 'currency', 'merchant', 'category', 'wallet', 'toWallet', 'note', 'receiptUrl', 'source'];
const WALLET_HEAD = ['id', 'name', 'type', 'initialBalance', 'balance', 'threshold', 'icon'];
const SC_HEAD = ['id', 'label', 'type', 'amount', 'category', 'wallet', 'merchant'];

/* ========== 初始化 ========== */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  [['Transactions', TX_HEAD], ['Wallets', WALLET_HEAD], ['Shortcuts', SC_HEAD]].forEach(function (p) {
    let sh = ss.getSheetByName(p[0]) || ss.insertSheet(p[0]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, p[1].length).setValues([p[1]]).setFontWeight('bold').setBackground('#f1ece0');
      sh.setFrozenRows(1);
    }
  });
  const tx = ss.getSheetByName('Transactions');
  tx.getRange('B:C').setNumberFormat('@'); // 日期以純文字存放
  const w = ss.getSheetByName('Wallets');
  if (w.getLastRow() < 2) {
    w.getRange(2, 1, 4, 7).setValues([
      ['cash', '現金', 'cash', 0, 0, '', '💴'],
      ['octopus', '實體八達通', 'octopus', 0, 0, 50, '🐙'],
      ['bank', '銀行戶口', 'bank', 0, 0, '', '🏦'],
      ['ewallet', '電子支付', 'ewallet', 0, 0, '', '📱']
    ]);
  }
  const s = ss.getSheetByName('Shortcuts');
  if (s.getLastRow() < 2) {
    s.getRange(2, 1, 4, 7).setValues([
      ['sc1', '茶記早餐', 'expense', 35, '餐飲', 'cash', '茶記'],
      ['sc2', '巴士 $6.5', 'expense', 6.5, '交通', 'octopus', '巴士'],
      ['sc3', '港鐵 $12', 'expense', 12, '交通', 'octopus', '港鐵'],
      ['sc4', '咖啡 $38', 'expense', 38, '餐飲', 'ewallet', '咖啡店']
    ]);
  }
  folder_();
  recalc_();
  return 'OK';
}

/* ========== 入口 ========== */
function doGet(e) {
  try {
    if (!auth_((e.parameter || {}).token)) return out_({ ok: false, message: 'Token 錯誤' });
    return out_({ ok: true, snapshot: snapshot_() });
  } catch (err) { return out_({ ok: false, message: String(err) }); }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const b = JSON.parse(e.postData.contents || '{}');
    if (!auth_(b.token)) return out_({ ok: false, message: 'Token 錯誤' });
    lock.waitLock(20000);
    let r;
    switch (b.mode) {
      case 'text': r = modeText_(b); break;
      case 'image': r = modeImage_(b); break;
      case 'manual': r = modeManual_(b); break;
      case 'transfer': r = modeTransfer_(b); break;
      case 'reconcile': r = modeReconcile_(b); break;
      case 'delete': r = modeDelete_(b); break;
      case 'update': r = modeUpdate_(b); break;
      case 'wallet': r = modeWallet_(b); break;
      case 'shortcut': r = modeShortcut_(b); break;
      case 'ask': r = modeAsk_(b); break;
      default: return out_({ ok: false, message: '未知 mode：' + b.mode });
    }
    r.ok = true;
    if (!b.dryRun) r.snapshot = snapshot_();
    return out_(r);
  } catch (err) {
    return out_({ ok: false, message: '出錯：' + err });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}

// CORS：Apps Script 的 ContentService 回應瀏覽器可直接讀取；POST 用 text/plain 無需 preflight
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function auth_(t) {
  const s = prop_('SECRET_TOKEN');
  return !!s && t === s;
}
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

/* ========== 5+ 種模式 ========== */
function modeText_(b) {
  const p = geminiParse_([{ text: '用戶輸入：' + b.text }]);
  return commitParsed_(p, 'text', '');
}

function modeImage_(b) {
  const mime = b.mimeType || 'image/jpeg';
  const p = geminiParse_([
    { text: '以下係收據相片或電子支付截圖，請識別。' },
    { inline_data: { mime_type: mime, data: b.imageBase64 } }
  ]);
  if (b.dryRun) return { parsed: p, message: '已識別：' + (p.merchant || '') + ' $' + p.amount };
  const url = saveImage_(b.imageBase64, mime);
  return commitParsed_(p, 'image', url);
}

function modeManual_(b) {
  let url = b.receiptUrl || '';
  if (b.imageBase64) url = saveImage_(b.imageBase64, b.mimeType || 'image/jpeg');
  const t = addTx_({
    type: b.type || 'expense', amount: b.amount, merchant: b.merchant, category: b.category,
    wallet: b.wallet, note: b.note, date: b.date, receiptUrl: url, source: b.source || 'manual', currency: b.currency
  });
  return { message: msg_(t), tx: t };
}

function modeTransfer_(b) {
  const t = addTx_({
    type: 'transfer', amount: b.amount, wallet: b.from || b.wallet, toWallet: b.to || b.toWallet,
    category: '轉帳', merchant: b.note || '轉帳', note: b.note, date: b.date, source: 'transfer'
  });
  return { message: msg_(t), tx: t };
}

function modeReconcile_(b) {
  recalc_();
  const w = findWallet_(b.wallet);
  const actual = Number(b.actualBalance);
  if (isNaN(actual)) throw new Error('請輸入實際餘額');
  const diff = round_(actual - Number(w.balance));
  if (diff === 0) return { message: '對數完成：' + w.name + ' 帳面同實際一致，餘額 $' + actual };
  const t = addTx_({
    type: diff < 0 ? 'expense' : 'income', amount: Math.abs(diff), merchant: diff < 0 ? '未記錄小額支出' : '未記錄收入調整',
    category: '未記錄調整', wallet: w.id, note: '一鍵對數：帳面 ' + w.balance + ' → 實際 ' + actual, source: 'reconcile'
  });
  return { message: '對數完成：' + w.name + (diff < 0 ? ' 補記支出 -$' : ' 補記收入 +$') + Math.abs(diff) + '，餘額 $' + actual, tx: t };
}

function modeDelete_(b) {
  const sh = sheet_('Transactions');
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(b.id)) {
      sh.deleteRow(i + 1);
      recalc_();
      return { message: '已刪除記錄，錢包餘額已重算' };
    }
  }
  throw new Error('搵唔到該記錄');
}

function modeUpdate_(b) {
  const sh = sheet_('Transactions');
  const rows = sh.getDataRange().getValues();
  const f = b.fields || {};
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(b.id)) {
      TX_HEAD.forEach(function (h, c) {
        if (h === 'id' || h === 'timestamp' || !(h in f)) return;
        let v = f[h];
        if (h === 'amount') v = Math.abs(Number(v));
        if (h === 'wallet' || h === 'toWallet') v = v ? findWallet_(v).id : '';
        sh.getRange(i + 1, c + 1).setValue(v);
      });
      recalc_();
      return { message: '已更新記錄，錢包餘額已重算' };
    }
  }
  throw new Error('搵唔到該記錄');
}

function modeWallet_(b) {
  const sh = sheet_('Wallets');
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] === b.id) {
      ['name', 'initialBalance', 'threshold'].forEach(function (k) {
        if (k in b) sh.getRange(i + 1, WALLET_HEAD.indexOf(k) + 1).setValue(b[k]);
      });
      recalc_();
      return { message: '錢包已更新' };
    }
  }
  throw new Error('搵唔到錢包');
}

function modeShortcut_(b) {
  const sh = sheet_('Shortcuts');
  if (b.action === 'delete') {
    const rows = sh.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) if (rows[i][0] === b.id) { sh.deleteRow(i + 1); break; }
    return { message: '已刪除捷徑' };
  }
  const s = b.shortcut;
  sh.appendRow([id_(), s.label, s.type || 'expense', Number(s.amount), s.category, s.wallet, s.merchant || '']);
  return { message: '已新增捷徑' };
}

function modeAsk_(b) {
  const tx = readAll_('Transactions').slice(-400).map(function (t) {
    return [t.date, t.type, t.amount, t.merchant, t.category, t.wallet, t.toWallet].join('|');
  }).join('\n');
  const w = readAll_('Wallets').map(function (x) { return x.name + ':' + x.balance; }).join(', ');
  const prompt = '你係香港個人記帳助手，用簡短廣東話回答。今日係 ' + today_() + '。transfer 類唔計入開支。' +
    '\n錢包餘額：' + w + '\n帳目(date|type|amount|merchant|category|wallet|toWallet)：\n' + tx + '\n\n問題：' + b.question;
  return { message: gemini_([{ text: prompt }], false) };
}

/* ========== 核心帳務 ========== */
function commitParsed_(p, source, url) {
  if (!p || !(Number(p.amount) > 0)) throw new Error('未能識別金額');
  if (p.type === 'transfer') {
    const t = addTx_({ type: 'transfer', amount: p.amount, wallet: p.wallet, toWallet: p.toWallet, category: '轉帳', merchant: p.merchant || '轉帳', note: p.note, date: p.date, source: source, receiptUrl: url });
    return { message: msg_(t), tx: t };
  }
  const t = addTx_({ type: p.type === 'income' ? 'income' : 'expense', amount: p.amount, merchant: p.merchant, category: p.category, wallet: p.wallet, note: p.note, date: p.date, currency: p.currency, source: source, receiptUrl: url });
  return { message: msg_(t), tx: t };
}

function addTx_(o) {
  const amt = round_(Math.abs(Number(o.amount)));
  if (!(amt > 0)) throw new Error('金額無效');
  const w = findWallet_(o.wallet);
  const t = {
    id: id_(), timestamp: Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd'T'HH:mm:ss"),
    date: o.date || today_(), type: o.type || 'expense', amount: amt, currency: o.currency || 'HKD',
    merchant: o.merchant || '', category: o.category || (o.type === 'income' ? '薪金' : '其他'),
    wallet: w.id, toWallet: '', note: o.note || '', receiptUrl: o.receiptUrl || '', source: o.source || ''
  };
  if (t.type === 'transfer') {
    const to = findWallet_(o.toWallet);
    if (to.id === w.id) throw new Error('轉出同轉入錢包相同');
    t.toWallet = to.id; t.category = '轉帳';
  }
  sheet_('Transactions').appendRow(TX_HEAD.map(function (h) { return t[h]; }));
  recalc_();
  t._wallet = findWallet_(t.wallet);
  return t;
}

function msg_(t) {
  const w = findWallet_(t.wallet);
  if (t.type === 'transfer') {
    const to = findWallet_(t.toWallet);
    return '已轉帳：' + w.name + ' → ' + to.name + ' $' + t.amount + '（不計開支），' + w.name + '餘額 $' + w.balance + '，' + to.name + '餘額 $' + to.balance;
  }
  return '已記帳：' + w.name + (t.type === 'income' ? ' +$' : ' -$') + t.amount + '（' + (t.merchant || t.category) + '），餘額 $' + w.balance;
}

// 由 initialBalance + 全部交易重新計算每個錢包餘額（刪除／修改後亦準確）
function recalc_() {
  const sh = sheet_('Wallets');
  const ws = readAll_('Wallets');
  const bal = {};
  ws.forEach(function (w) { bal[w.id] = Number(w.initialBalance) || 0; });
  readAll_('Transactions').forEach(function (t) {
    const a = Number(t.amount) || 0;
    if (t.type === 'expense') bal[t.wallet] -= a;
    else if (t.type === 'income') bal[t.wallet] += a;
    else if (t.type === 'transfer') { bal[t.wallet] -= a; if (t.toWallet in bal) bal[t.toWallet] += a; }
  });
  if (ws.length) {
    const col = WALLET_HEAD.indexOf('balance') + 1;
    sh.getRange(2, col, ws.length, 1).setValues(ws.map(function (w) { return [round_(bal[w.id])]; }));
  }
}

function findWallet_(v) {
  const ws = readAll_('Wallets');
  if (!ws.length) throw new Error('請先執行 setupSheets()');
  const s = String(v || '').trim().toLowerCase();
  let w = ws.filter(function (x) { return String(x.id).toLowerCase() === s || String(x.name).toLowerCase() === s; })[0];
  if (!w && s) w = ws.filter(function (x) { return String(x.name).toLowerCase().indexOf(s) >= 0 || s.indexOf(String(x.name).toLowerCase()) >= 0; })[0];
  return w || ws[0];
}

/* ========== Sheet / Drive 工具 ========== */
function sheet_(n) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(n);
  if (!sh) { setupSheets(); sh = ss.getSheetByName(n); }
  return sh;
}
function readAll_(n) {
  const v = sheet_(n).getDataRange().getValues();
  const h = v[0];
  return v.slice(1).filter(function (r) { return r[0] !== ''; }).map(function (r) {
    const o = {};
    h.forEach(function (k, i) {
      let x = r[i];
      if (x instanceof Date) x = Utilities.formatDate(x, CFG.TZ, k === 'timestamp' ? "yyyy-MM-dd'T'HH:mm:ss" : 'yyyy-MM-dd');
      o[k] = x;
    });
    return o;
  });
}
function snapshot_() {
  return { wallets: readAll_('Wallets'), transactions: readAll_('Transactions'), shortcuts: readAll_('Shortcuts') };
}
function folder_() {
  const it = DriveApp.getFoldersByName(CFG.FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CFG.FOLDER);
}
function saveImage_(b64, mime) {
  const ext = mime.indexOf('png') >= 0 ? 'png' : 'jpg';
  const name = 'receipt_' + Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMdd_HHmmss') + '.' + ext;
  const f = folder_().createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, name));
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getUrl();
}
function today_() { return Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd'); }
function id_() { return Utilities.getUuid().slice(0, 8); }
function round_(n) { return Math.round(n * 100) / 100; }

/* ========== Gemini ========== */
function geminiParse_(parts) {
  const ws = readAll_('Wallets').map(function (w) { return w.id + '=' + w.name; }).join('、');
  const sys = '你係香港記帳解析器。今日日期 ' + today_() + '（香港）。錢包(id=名稱)：' + ws + '。分類只可選：' + CFG.CATEGORIES.join('、') +
    '。規則：「八達通」=octopus，「現金/cash」=cash，PayMe/支付寶/Apple Pay/信用卡/FPS 等=ewallet 或 bank；未講明付款方式預設 cash（收據可由內容判斷）。' +
    '提款/增值/轉數/轉帳視為 type=transfer（wallet=轉出, toWallet=轉入）；薪金/收款為 income；其餘 expense。' +
    'amount 為正數港幣；外幣請按約略匯率換算成 HKD 並於 note 註明原額。只輸出 JSON：' +
    '{"type":"expense|income|transfer","amount":number,"merchant":string,"category":string,"wallet":string,"toWallet":string,"currency":"HKD","date":"yyyy-MM-dd","note":string}';
  const txt = gemini_([{ text: sys }].concat(parts), true);
  const m = txt.replace(/```json|```/g, '').trim();
  const p = JSON.parse(m);
  return Array.isArray(p) ? p[0] : p;
}
function gemini_(parts, json) {
  const key = prop_('GEMINI_API_KEY');
  if (!key) throw new Error('未設定 GEMINI_API_KEY');
  const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + CFG.MODEL + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
    payload: JSON.stringify({ contents: [{ parts: parts }], generationConfig: { temperature: 0.1, responseMimeType: json ? 'application/json' : 'text/plain' } })
  });
  const j = JSON.parse(res.getContentText());
  if (res.getResponseCode() !== 200) throw new Error('Gemini 錯誤：' + ((j.error || {}).message || res.getResponseCode()));
  return j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
}
