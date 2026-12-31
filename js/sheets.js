/* Google Sheets เป็นที่เก็บข้อมูลออนไลน์ ผ่าน Apps Script ที่ผูกกับไฟล์ตารางของผู้ใช้เอง ไม่มีเซิร์ฟเวอร์กลาง
   - ชีต รายการ / สรุปรายเดือน / ยอดบัญชี: แอปเขียนใหม่ทุกครั้งที่บันทึก เฉพาะ รายการ แก้หรือเพิ่มแถวแล้วเข้าแอปได้ (js/inbox.js)
   - ชีตซ่อน _cashfull: ข้อมูลเต็มของแอป ใช้เปิดในเครื่องอื่นหรือกู้คืน, _cashfull_history: สำเนาเก่า */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const CF = root.CF || (node ? require('./engine.js') : null), IO = root.CFIO || (node ? require('./io.js') : null), BOX = root.CFInbox || (node ? require('./inbox.js') : null);
  const VERSION = 2; // เพิ่มเมื่อโค้ด Apps Script เปลี่ยนจนผู้ใช้ต้องวางใหม่
  const URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros(?:\/u\/\d+)?)\/s\/[\w-]+\/exec$/;

  // ชนิดคอลัมน์: d = วันที่, m = เดือน, n = จำนวนเงิน, s = ข้อความ
  function tabs(st) {
    const months = Array.from(new Set(CF.live(st).filter((t) => t.kind !== 'ob').map((t) => t.date.slice(0, 7)))).sort();
    const monthly = months.map((ym) => { const t = CF.periodTotals(st, ym + '-01', ym + '-31'); return [ym + '-01', t.inc / 100, t.exp / 100, t.net / 100]; });
    const bal = st.accounts.filter((a) => a.g <= 2).sort((a, b) => a.code.localeCompare(b.code))
      .map((a) => [a.g === 1 ? 'สินทรัพย์' : 'หนี้สิน', a.code, a.name, CF.balance(st, a.code, null, CF.today()) / 100]).filter((r) => r[3] !== 0);
    return [
      { name: 'รายการ', head: BOX.HEAD, types: 'dsssssnnnsss', rows: BOX.render(st), lists: lists(st) },
      { name: 'สรุปรายเดือน', head: ['เดือน', 'รายรับ', 'รายจ่าย', 'คงเหลือ'], types: 'mnnn', rows: monthly },
      { name: 'ยอดบัญชี', head: ['ประเภท', 'เลขที่', 'บัญชี', 'ยอดคงเหลือ'], types: 'sssn', rows: bal }
    ];
  }

  // ตัวเลือกในช่อง ประเภท หมวด บัญชี โอนไปบัญชี
  function lists(st) {
    const n = (p) => st.accounts.filter((a) => !a.hidden && !a.sys && p(a)).sort((a, b) => a.code.localeCompare(b.code)).map((a) => a.name).slice(0, 500), money = n((a) => a.g <= 2);
    return { 1: ['รายจ่าย', 'รายรับ', 'โอน'], 3: n((a) => a.g >= 4), 4: money, 5: money };
  }

  const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24))).map((b) => b.toString(16).padStart(2, '0')).join('');

  // ตัวสคริปต์ที่ผู้ใช้วางใน Apps Script (ต้องไม่อ้างตัวแปรภายนอกฟังก์ชันนี้ เพราะถูกแปลงเป็นข้อความ)
  /* eslint-disable no-undef */
  function doPost(e) {
    var lock = LockService.getScriptLock(), out;
    try {
      var q = JSON.parse(e.postData.contents);
      if (q.key !== KEY) out = { ok: false, error: 'key' };
      else { lock.waitLock(30000); out = handle(q); out.v = V; }
    } catch (err) { out = { ok: false, error: String(err) }; }
    try { lock.releaseLock(); } catch (err) {}
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  }
  function handle(q) {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), box = hidden(ss, '_cashfull');
    var raw = String(box.getRange(1, 1).getValue()), cur = raw ? JSON.parse(raw.slice(1)) : null;
    var read = function (o) { return box.getRange(1, o.slot, o.n, 1).getValues().map(function (r) { return String(r[0]).slice(1); }).join(''); };
    var write = function (s, slot) {
      var c = cut(s);
      if (box.getMaxRows() < c.length) box.insertRowsAfter(box.getMaxRows(), c.length - box.getMaxRows());
      box.getRange(1, slot, c.length, 1).setValues(c.map(function (x) { return [x]; }));
      SpreadsheetApp.flush();
      return { slot: slot, n: c.length };
    };
    var base = cur && cur.base, tab = ss.getSheetByName('รายการ'), had = base ? read(base) : '', now = base && tab ? snap(ss, tab) : null;
    if (q.op === 'head') return { ok: true, rev: cur && cur.rev, at: cur && cur.at, sheet: ss.getUrl(), edited: !!(base && !tab) || !!now && now !== 'head' && (now !== had || base.id !== cur.rev) };
    if (q.op === 'get') return { ok: true, rev: cur && cur.rev, at: cur && cur.at, data: cur ? read(cur) : null };
    if (q.op === 'keep') { history(ss, 'conflict', q.data, 20); return { ok: true }; }
    if (q.op !== 'put') return { ok: false, error: 'op' };
    // เขียนได้เมื่อเครื่องที่ส่งมาเห็นชุดล่าสุดแล้วเท่านั้น
    if ((cur ? cur.rev : '') !== (q.rev || '')) return { ok: true, conflict: true };
    // มีการแก้ในชีต รายการ ที่แอปยังไม่เห็น: ส่งให้แอปรับก่อน ยังไม่เขียนอะไรทับ
    if (now && now !== 'head' && now !== had) {
      label(tab); now = snap(ss, tab);
      if (digest(now) !== q.seen) return { ok: true, edited: true, baseId: base.id, base: JSON.parse(had), cur: JSON.parse(now), seen: digest(now) };
    }
    var at = new Date().toISOString();
    if (cur && cur.day !== at.slice(0, 10)) history(ss, 'auto', read(cur), 14);
    if (tab && !base && tab.getLastRow() > 1) history(ss, 'sheet', JSON.stringify(tab.getRange(1, 1, tab.getLastRow(), tab.getMaxColumns()).getDisplayValues()), 5);
    // เขียนชุดใหม่ลงอีกช่องให้เสร็จก่อน แล้วจึงสลับ ถ้าหยุดกลางทางชุดเดิมยังอยู่ครบ
    var s = write(q.data, cur && cur.slot === 2 ? 3 : 2), next = { rev: Utilities.getUuid(), at: at, day: at.slice(0, 10), slot: s.slot, n: s.n, base: base };
    var save = function () { box.getRange(1, 1).setValue('x' + JSON.stringify(next)); SpreadsheetApp.flush(); };
    save();
    var res = { ok: true, rev: next.rev, at: next.at };
    try {
      q.tabs.forEach(function (t) {
        if (t.name === 'รายการ') {
          if (now === 'head') { res.head = true; return; } // หัวคอลัมน์ถูกเปลี่ยน ไม่เขียนทับ
          tab = ss.getSheetByName(t.name);
          if (now && tab && snap(ss, tab) !== now) { res.late = true; return; } // มีคนแก้ระหว่างบันทึก
          show(ss, t);
          var w = write(JSON.stringify(t.rows), base && base.slot === 4 ? 5 : 4); w.id = next.rev; next.base = w; save();
        } else show(ss, t);
      });
    } catch (err) { res.warn = String(err); }
    return res;
  }
  // ข้อความแทนเนื้อหาชีต รายการ ใช้เทียบกับชุดที่แอปเขียนไว้ คืน 'head' ถ้าหัวคอลัมน์ไม่ตรง
  function snap(ss, sh) {
    var w = HEAD.length, n = sh.getLastRow(), tz = ss.getSpreadsheetTimeZone();
    if (!n || sh.getMaxColumns() < w) return 'head';
    var v = sh.getRange(1, 1, n, w).getValues();
    if (v[0].join('|') !== HEAD.join('|')) return 'head';
    return JSON.stringify(v.slice(1).filter(function (r) { return r.join('') !== ''; }).map(function (r) {
      return r.map(function (x) { return Object.prototype.toString.call(x) === '[object Date]' ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : x; });
    }));
  }
  function digest(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8)); }
  // ใส่รหัสให้แถวใหม่ และแถวที่คัดลอกมาทั้งแถว
  function label(sh) {
    var k = HEAD.length - 1, n = sh.getLastRow() - 1, used = {}; if (n < 1) return;
    sh.getRange(2, 1, n, HEAD.length).getValues().forEach(function (r, i) {
      var c = String(r[k - 1]);
      if (r.slice(0, k - 1).join('') === '' || (c && !used[c])) { if (c) used[c] = 1; return; }
      sh.getRange(i + 2, k).setValue('n' + Utilities.getUuid().replace(/-/g, '').slice(0, 14));
    });
    SpreadsheetApp.flush();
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
      if (!t.lists) sh.protect().setDescription('Cashfull เขียนทับชีตนี้ทุกครั้งที่บันทึก').setWarningOnly(true);
    }
    if (sh.getMaxRows() < n + 1) sh.insertRowsAfter(sh.getMaxRows(), n + 1 - sh.getMaxRows());
    if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
    sh.getRange(1, 1, 1, w).setValues([t.head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    var rowsMax = sh.getMaxRows() - 1;
    if (t.lists) {
      sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { if (p.getDescription().indexOf('Cashfull') === 0) p.remove(); });
      sh.hideColumns(w - 1);
      Object.keys(t.lists).forEach(function (i) {
        if (t.lists[i].length) sh.getRange(2, Number(i) + 1, rowsMax, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(t.lists[i], true).setAllowInvalid(true).build());
      });
    }
    t.types.split('').forEach(function (c, i) {
      if (c !== 's') sh.getRange(2, i + 1, rowsMax, 1).setNumberFormat(c === 'd' ? 'dd/mm/yyyy' : c === 'm' ? 'mm/yyyy' : '#,##0.00');
    });
    if (n) {
      sh.getRange(2, 1, n, w).setValues(t.rows.map(function (r) {
        return r.map(function (v, i) { return t.types.charAt(i) === 's' && v !== '' ? "'" + v : v; });
      }));
    }
    var rest = sh.getMaxRows() - n - 1;
    if (rest > 0) sh.getRange(n + 2, 1, rest, w).clearContent();
  }
  /* eslint-enable no-undef */
  const script = (key) => '// Cashfull: เก็บข้อมูลแอปในไฟล์ตารางนี้\n// รหัสลับ ใครมีรหัสนี้กับลิงก์จะอ่านและแก้ข้อมูลได้ อย่าส่งให้ผู้อื่น\nvar KEY = \'' + key + '\';\nvar V = ' + VERSION + ', HEAD = ' + JSON.stringify(BOX.HEAD) + ';\n\n'
    + [doPost, handle, snap, digest, label, hidden, cut, history, show].map((f) => f.toString().replace(/\n  /g, '\n')).join('\n') + '\n';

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
      cfg.v = j.v || 1;
      return j;
    }
    return {
      head: () => call('head'), get: () => call('get'), keep: (data) => call('keep', { data: data }),
      put: (data, rev, st, seen) => call('put', { data: data, rev: rev || '', tabs: tabs(st), seen: seen || '' })
    };
  }
  const api = { VERSION, tabs, newKey, script, code, parseCode, open };
  if (node) module.exports = api; else root.CFSheets = api;
})(typeof window !== 'undefined' ? window : globalThis);
