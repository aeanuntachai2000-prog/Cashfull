/* Google Sheets เป็นที่เก็บข้อมูลออนไลน์ ผ่าน Apps Script ที่ผูกกับไฟล์ตารางของผู้ใช้เอง ไม่มีเซิร์ฟเวอร์กลาง
   - ชีต รายการ / สรุปรายเดือน / ยอดบัญชี: ไว้อ่าน แอปเขียนทับทุกครั้งที่บันทึก
   - ชีตซ่อน _cashfull: ข้อมูลเต็มของแอป ใช้เปิดในเครื่องอื่นหรือกู้คืน, _cashfull_history: สำเนาเก่า */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const CF = root.CF || (node ? require('./engine.js') : null), IO = root.CFIO || (node ? require('./io.js') : null);
  const URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros(?:\/u\/\d+)?)\/s\/[\w-]+\/exec$/;

  // ชนิดคอลัมน์: d = วันที่, m = เดือน, n = จำนวนเงิน, s = ข้อความ
  function tabs(st) {
    const entries = IO.txnsToRows(st, '0000-01-01', '9999-12-31').map((r) => { const x = r.slice(); x[0] = r[0].date; x[9] = String(r[9]); return x; });
    const months = Array.from(new Set(CF.live(st).filter((t) => t.kind !== 'ob').map((t) => t.date.slice(0, 7)))).sort();
    const monthly = months.map((ym) => { const t = CF.periodTotals(st, ym + '-01', ym + '-31'); return [ym + '-01', t.inc / 100, t.exp / 100, t.net / 100]; });
    const bal = st.accounts.filter((a) => a.g <= 2).sort((a, b) => a.code.localeCompare(b.code))
      .map((a) => [a.g === 1 ? 'สินทรัพย์' : 'หนี้สิน', a.code, a.name, CF.balance(st, a.code, null, CF.today()) / 100]).filter((r) => r[3] !== 0);
    return [
      { name: 'รายการ', head: IO.HEAD, types: 'dsssssnnns', rows: entries },
      { name: 'สรุปรายเดือน', head: ['เดือน', 'รายรับ', 'รายจ่าย', 'คงเหลือ'], types: 'mnnn', rows: monthly },
      { name: 'ยอดบัญชี', head: ['ประเภท', 'เลขที่', 'บัญชี', 'ยอดคงเหลือ'], types: 'sssn', rows: bal }
    ];
  }

  const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24))).map((b) => b.toString(16).padStart(2, '0')).join('');

  // ตัวสคริปต์ที่ผู้ใช้วางใน Apps Script (ต้องไม่อ้างตัวแปรภายนอกฟังก์ชันนี้ เพราะถูกแปลงเป็นข้อความ)
  /* eslint-disable no-undef */
  function doPost(e) {
    var lock = LockService.getScriptLock(), out;
    try {
      var q = JSON.parse(e.postData.contents);
      if (q.key !== KEY) out = { ok: false, error: 'key' };
      else { lock.waitLock(30000); out = handle(q); }
    } catch (err) { out = { ok: false, error: String(err) }; }
    try { lock.releaseLock(); } catch (err) {}
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  }
  function handle(q) {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), box = hidden(ss, '_cashfull');
    var raw = String(box.getRange(1, 1).getValue()), cur = raw ? JSON.parse(raw.slice(1)) : null;
    var read = function () { return box.getRange(1, cur.slot, cur.n, 1).getValues().map(function (r) { return String(r[0]).slice(1); }).join(''); };
    if (q.op === 'head') return { ok: true, rev: cur && cur.rev, at: cur && cur.at, sheet: ss.getUrl() };
    if (q.op === 'get') return { ok: true, rev: cur && cur.rev, at: cur && cur.at, data: cur ? read() : null };
    if (q.op === 'keep') { history(ss, 'conflict', q.data, 20); return { ok: true }; }
    if (q.op !== 'put') return { ok: false, error: 'op' };
    // เขียนได้เมื่อเครื่องที่ส่งมาเห็นชุดล่าสุดแล้วเท่านั้น
    if ((cur ? cur.rev : '') !== (q.rev || '')) return { ok: true, conflict: true };
    var now = new Date().toISOString();
    if (cur && cur.day !== now.slice(0, 10)) history(ss, 'auto', read(), 14);
    // เขียนชุดใหม่ลงอีกช่องให้เสร็จก่อน แล้วจึงสลับ ถ้าหยุดกลางทางชุดเดิมยังอยู่ครบ
    var c = cut(q.data), slot = cur && cur.slot === 2 ? 3 : 2;
    if (box.getMaxRows() < c.length) box.insertRowsAfter(box.getMaxRows(), c.length - box.getMaxRows());
    box.getRange(1, slot, c.length, 1).setValues(c.map(function (x) { return [x]; }));
    SpreadsheetApp.flush();
    var next = { rev: Utilities.getUuid(), at: now, day: now.slice(0, 10), slot: slot, n: c.length };
    box.getRange(1, 1).setValue('x' + JSON.stringify(next));
    SpreadsheetApp.flush();
    var res = { ok: true, rev: next.rev, at: next.at };
    try { q.tabs.forEach(function (t) { show(ss, t); }); } catch (err) { res.warn = String(err); }
    return res;
  }
  function hidden(ss, name) {
    var sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name, ss.getSheets().length); sh.hideSheet(); }
    return sh;
  }
  // หนึ่งช่องเก็บได้ไม่เกิน 50,000 ตัวอักษร นำหน้าด้วย x เพื่อไม่ให้ตารางตีความเป็นสูตรหรือตัวเลข
  function cut(s) {
    var a = [], i = 0;
    while (i < s.length) {
      var j = Math.min(i + 40000, s.length), k = s.charCodeAt(j - 1);
      if (j < s.length && k >= 0xD800 && k <= 0xDBFF) j--;
      a.push('x' + s.slice(i, j)); i = j;
    }
    return a;
  }
  function history(ss, why, data, max) {
    var sh = hidden(ss, '_cashfull_history');
    sh.appendRow([new Date().toISOString(), why].concat(cut(data)));
    var v = sh.getRange(1, 2, sh.getLastRow(), 1).getValues(), rows = [];
    v.forEach(function (r, i) { if (r[0] === why) rows.push(i + 1); });
    rows.slice(0, Math.max(0, rows.length - max)).reverse().forEach(function (r) { sh.deleteRow(r); });
  }
  function show(ss, t) {
    var sh = ss.getSheetByName(t.name), n = t.rows.length, w = t.head.length;
    if (!sh) {
      sh = ss.insertSheet(t.name);
      sh.protect().setDescription('Cashfull เขียนทับชีตนี้ทุกครั้งที่บันทึก').setWarningOnly(true);
    }
    if (sh.getMaxRows() < n + 1) sh.insertRowsAfter(sh.getMaxRows(), n + 1 - sh.getMaxRows());
    if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
    sh.getRange(1, 1, 1, w).setValues([t.head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (n) {
      t.types.split('').forEach(function (c, i) {
        if (c !== 's') sh.getRange(2, i + 1, n, 1).setNumberFormat(c === 'd' ? 'dd/mm/yyyy' : c === 'm' ? 'mm/yyyy' : '#,##0.00');
      });
      sh.getRange(2, 1, n, w).setValues(t.rows.map(function (r) {
        return r.map(function (v, i) { return t.types.charAt(i) === 's' && v !== '' ? "'" + v : v; });
      }));
    }
    var rest = sh.getMaxRows() - n - 1;
    if (rest > 0) sh.getRange(n + 2, 1, rest, w).clearContent();
  }
  /* eslint-enable no-undef */
  const script = (key) => '// Cashfull: เก็บข้อมูลแอปในไฟล์ตารางนี้\n// รหัสลับ ใครมีรหัสนี้กับลิงก์จะอ่านและแก้ข้อมูลได้ อย่าส่งให้ผู้อื่น\nvar KEY = \'' + key + '\';\n\n'
    + [doPost, handle, hidden, cut, history, show].map((f) => f.toString().replace(/\n  /g, '\n')).join('\n') + '\n';

  // รหัสเชื่อมต่อสำหรับเครื่องที่สอง: ลิงก์และรหัสลับรวมกัน
  const code = (c) => c.url + '#' + c.key;
  function parseCode(s, key) {
    const p = String(s || '').trim().split('#'), k = p[1] || key || '';
    if (!URL_RE.test(p[0])) throw new Error('ลิงก์ไม่ถูกต้อง ต้องขึ้นต้นด้วย https://script.google.com และลงท้ายด้วย /exec');
    if (!/^[0-9a-f]{48}$/.test(k)) throw new Error('ไม่พบรหัสลับในรหัสเชื่อมต่อ');
    return { url: p[0], key: k };
  }

  function open(cfg) {
    async function call(op, more) {
      let r, j;
      // text/plain ไม่ต้องมี CORS preflight ซึ่ง Apps Script ไม่รองรับ
      try { r = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: cfg.key, op: op }, more)) }); }
      catch (e) { const x = new Error('ต่อตารางไม่ได้ ตรวจอินเทอร์เน็ต และดูว่าตั้ง Who has access เป็น Anyone แล้ว'); x.net = true; throw x; }
      try { j = await r.json(); } catch (_) { throw new Error('ตารางตอบกลับไม่ถูกต้อง ตรวจว่า Deploy เป็น Web app แบบ Anyone แล้ว'); }
      if (!j.ok) throw new Error(j.error === 'key' ? 'รหัสลับไม่ตรงกับโค้ดในตาราง คัดลอกโค้ดไปวางใหม่แล้ว Deploy อีกครั้ง' : 'ตารางแจ้งว่า ' + j.error);
      return j;
    }
    return {
      head: () => call('head'), get: () => call('get'), keep: (data) => call('keep', { data: data }),
      put: (data, rev, st) => call('put', { data: data, rev: rev || '', tabs: tabs(st) })
    };
  }
  const api = { tabs, newKey, script, code, parseCode, open };
  if (node) module.exports = api; else root.CFSheets = api;
})(typeof window !== 'undefined' ? window : globalThis);
