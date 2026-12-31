/* รันโค้ด Apps Script จริงกับตารางจำลอง แล้วทดสอบการซิงก์สองเครื่อง: node tests/sheets.test.js */
'use strict';
const vm = require('vm'), assert = require('assert');
const C = require('../js/engine.js'), Sheets = require('../js/sheets.js'), Sync = require('../js/sync.js'), Box = require('../js/inbox.js');
global.document = { addEventListener() {}, removeEventListener() {} }; global.addEventListener = global.removeEventListener = () => {};

function fakeGoogle(key, code) {
  const sheets = [], hooks = {};
  const mk = (name) => {
    const g = []; let R = 1000, W = 26, hiddenF = false;
    const sh = {
      name, g, warn: false, isHidden: () => hiddenF, hideSheet() { hiddenF = true; }, protect() { return { setDescription() { return this; }, setWarningOnly() { sh.warn = true; return this; } }; },
      getMaxRows: () => R, getMaxColumns: () => W, insertRowsAfter(_, n) { R += n; }, insertColumnsAfter(_, n) { W += n; }, setFrozenRows() {}, getLastRow: () => { let n = g.length; while (n && (g[n - 1] || []).every((x) => x === '' || x === undefined)) n--; return n; }, getProtections: () => [], hideColumns() {},
      appendRow(r) { g.push(r.slice()); W = Math.max(W, r.length); }, deleteRow(i) { g.splice(i - 1, 1); },
      getRange(r, c, n = 1, w = 1) {
        assert(r + n - 1 <= R && c + w - 1 <= W, 'range outside sheet');
        const o = {
          setValues(v) { assert(v.length === n && v.every((x) => x.length === w)); v.forEach((row, i) => { g[r - 1 + i] = g[r - 1 + i] || []; row.forEach((x, j) => { if (typeof x === 'string') { assert(x.length <= 50000); if (x[0] === "'") x = x.slice(1); else assert(!/^[=+]/.test(x), 'formula'); } g[r - 1 + i][c - 1 + j] = x; }); }); return o; },
          setValue: (v) => o.setValues([[v]]), getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: w }, (_, j) => { const x = (g[r - 1 + i] || [])[c - 1 + j]; return x === undefined ? '' : x; })),
          getValue: () => o.getValues()[0][0], setFontWeight: () => o, setNumberFormat: () => o, setDataValidation: () => o, getDisplayValues: () => o.getValues().map((r) => r.map(String)), clearContent() { for (let i = r - 1; i < g.length; i++) if (g[i]) g[i] = []; while (g.length && g[g.length - 1].length === 0) g.pop(); }
        }; return o;
      }
    }; sheets.push(sh); return sh;
  };
  const ss = { getSpreadsheetTimeZone: () => 'Asia/Bangkok', getSheetByName: (n) => sheets.find((s) => s.name === n) || null, insertSheet: mk, getSheets: () => sheets, getUrl: () => 'https://docs.google.com/spreadsheets/d/x/edit' };
  const make = () => vm.createContext({
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() { if (hooks.flush) hooks.flush(); }, ProtectionType: { SHEET: 1 }, newDataValidation: () => ({ requireValueInList() { return this; }, setAllowInvalid() { return this; }, build() {} }) }, Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (_, t) => t, base64Encode: (t) => require('crypto').createHash('md5').update(t).digest('hex'), formatDate: (d) => new Date(d.getTime() + 7 * 36e5).toISOString().slice(0, 10), getUuid: () => require('crypto').randomUUID() },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) }
  });
  let ctx; const use = (c) => { ctx = make(); vm.runInContext(c, ctx); }; use(code || Sheets.script(key));
  return { use, hooks, sheets, sheet: (n) => sheets.find((s) => s.name === n), post: (body) => ctx.doPost({ postData: { contents: body } }) };
}
module.exports = { fakeGoogle };
if (require.main !== module) return;

(async () => {
  const key = Sheets.newKey(), url = 'https://script.google.com/macros/s/AKfy-c_1/exec', G = fakeGoogle(key);
  let net = 'ok', posts = 0;
  global.fetch = async (u, o) => { assert.equal(u, url); posts++; if (net === 'down') throw new TypeError('x'); const t = G.post(o.body); if (net === 'lost') throw new TypeError('reply lost'); return { json: async () => JSON.parse(t) }; };
  const device = (st, pick) => {
    const d = { st, status: '', asks: 0, pick, got: { add: 0, edit: 0 } };
    d.sync = Sync.create({ remote: Sheets.open({ url, key }), mark: null, state: () => d.st, blank: (s) => !s.txns.length, parse: (t) => C.importData(t), use: async (s) => { d.st = s; }, note: async () => {}, merge: async (b, c) => { Box.ingest(d.st, b, c); const n = Box.settle(d.st); d.got.add += n.add; d.got.edit += n.edit; }, settle: () => Box.settle(d.st), ask: async () => { d.asks++; return d.pick || ''; }, status: (t) => { d.status = t; } });
    return d;
  };
  const spend = (d, name, baht, date) => C.saveTxn(d.st, 'exp', { date: date || '2026-12-30', name, acc: '1101', cat: '5101', amount: baht * 100 });
  const names = (d) => C.live(d.st).map((t) => t.name);

  // รหัสและลิงก์
  assert.deepEqual(Sheets.parseCode(Sheets.code({ url, key })), { url, key });
  for (const bad of ['http://script.google.com/macros/s/a/exec', 'https://evil.com/macros/s/a/exec#' + key, url]) assert.throws(() => Sheets.parseCode(bad));
  assert.match((await Sheets.open({ url, key: 'x' }).head().catch((e) => e)).message, /รหัสลับ/);

  // ข้อมูลเดิมในเครื่องขึ้นตาราง อักขระพิเศษไม่กลายเป็นสูตร
  const A = device(C.newState()); A.st.settings.pinHash = 'secret';
  spend(A, '=1+1 ☕️', 65); spend(A, '7-11', 40.25, '2026-11-02');
  assert(await A.sync.sync());
  assert.deepEqual(Array.from(G.sheet('รายการ').g[1]).slice(0, 7), ['2026-11-02', 'รายจ่าย', '7-11', C.accName(A.st, '5101'), C.accName(A.st, '1101'), '', 40.25]);
  assert.equal(G.sheet('รายการ').g[2][2], '=1+1 ☕️'); assert(G.sheet('สรุปรายเดือน').warn && !G.sheet('รายการ').warn && G.sheet('_cashfull').isHidden());
  assert.deepEqual(G.sheet('สรุปรายเดือน').g.slice(1).map((r) => Array.from(r)), [['2026-11-01', 0, 40.25, -40.25], ['2026-12-01', 0, 65, -65]]);
  assert(!JSON.stringify(G.sheets.map((s) => s.g)).includes('secret'), 'PIN must stay on device');

  // เครื่องใหม่ได้ข้อมูลครบ PIN ของเครื่องตัวเองคงเดิม
  const B = device(C.newState()); B.st.settings.pinHash = 'b';
  assert(await B.sync.sync()); assert.deepEqual(names(B), names(A)); assert.equal(B.st.settings.pinHash, 'b');
  spend(B, 'จากเครื่อง B', 10); assert(await B.sync.sync()); assert(await A.sync.sync()); assert.deepEqual(names(A), names(B)); assert.equal(A.asks + B.asks, 0);

  // ไม่มีอะไรเปลี่ยน ไม่เขียนซ้ำ
  posts = 0; await A.sync.sync(); assert.equal(posts, 1);

  // แก้ทั้งสองเครื่อง: ไม่ทับ รอให้เลือก แล้วชุดที่ไม่เลือกอยู่ในประวัติ
  spend(A, 'เฉพาะ A', 1); spend(B, 'เฉพาะ B', 2);
  assert(await A.sync.sync()); assert.equal(await B.sync.sync(), false); assert(names(B).includes('เฉพาะ B') && /ไม่ตรงกัน/.test(B.status));
  B.pick = 'cloud'; assert(await B.sync.recheck()); assert.deepEqual(names(B), names(A));
  assert(JSON.stringify(G.sheet('_cashfull_history').g).includes('เฉพาะ B'));
  spend(A, 'A2', 1); spend(B, 'B2', 2); await A.sync.sync(); B.pick = 'local'; await B.sync.recheck();
  assert(names(B).includes('B2') && !names(B).includes('A2') && JSON.stringify(G.sheet('_cashfull_history').g).includes('A2'));
  await A.sync.sync(); assert.deepEqual(names(A), names(B));

  // เน็ตหลุด แล้วคำตอบหาย: ไม่ถามผิด ๆ และไม่มีรายการหาย
  net = 'down'; spend(A, 'ออฟไลน์', 3); assert.equal(await A.sync.sync(), false); net = 'lost'; await A.sync.sync(); net = 'ok';
  spend(A, 'หลังคำตอบหาย', 4); const asks = A.asks; assert(await A.sync.sync()); assert.equal(A.asks, asks);
  await B.sync.sync(); assert(names(B).includes('ออฟไลน์') && names(B).includes('หลังคำตอบหาย'));

  // ข้อมูลใหญ่กว่าหนึ่งช่อง และรายการลดลงแล้วแถวเก่าต้องหาย
  for (let i = 0; i < 1500; i++) spend(A, 'รายการ 🛸 ' + i, 1); assert(await A.sync.sync()); await B.sync.sync(); assert.equal(Sync.text(A.st), Sync.text(B.st));
  const many = G.sheet('รายการ').g.length; C.voidTxn(A.st, C.live(A.st)[0].id); await A.sync.sync(); assert.equal(G.sheet('รายการ').g.length, many - 1);

  // ---------- แก้จากตาราง ----------
  {
    const key = Sheets.newKey(), G2 = fakeGoogle(key), post = G.post; G.post = G2.post; global.fetch = async (u, o) => { if (net === 'down') throw new TypeError('x'); const t = G2.post(o.body); if (net === 'lost') throw new TypeError('lost'); return { json: async () => JSON.parse(t) }; };
    const mk = (st) => { const d = { st, status: '', asks: 0, pick: '', got: { add: 0, edit: 0 } };
      d.sync = Sync.create({ remote: Sheets.open({ url, key }), mark: null, state: () => d.st, blank: (s) => !s.txns.length, parse: (t) => C.importData(t), use: async (s) => { d.st = s; }, note: async () => {},
        merge: async (b, c) => { Box.ingest(d.st, b, c); const n = Box.settle(d.st); d.got.add += n.add; d.got.edit += n.edit; }, settle: () => Box.settle(d.st), ask: async () => { d.asks++; return d.pick; }, status: (t) => { d.status = t; } }); return d; };
    const X = mk(C.newState()), g = () => G2.sheet('รายการ').g, row = (n) => g().find((r) => r[2] === n), food = C.accName(X.st, '5101'), cash = C.accName(X.st, '1101'), fuel = C.accName(X.st, '5102');
    const get = (n, d = X) => C.live(d.st).find((t) => t.name === n), add = (...r) => { g().push(r); };
    spend(X, 'กาแฟ', 50); spend(X, 'ข้าว', 60); spend(X, 'น้ำ', 10);
    C.saveTxn(X.st, 'exp', { date: '2026-12-29', name: 'ห้าง', acc: '1101', amount: 30000, splits: [{ cat: '5101', amount: 10000 }, { cat: '5102', amount: 20000 }] });
    assert(await X.sync.sync());

    // แก้ เพิ่ม (วันที่จริง และ พ.ศ.) และเพิ่มบิลแยกหมวด
    row('กาแฟ')[6] = 55; row('กาแฟ')[0] = new Date('2026-12-27T17:00:00Z');
    add('31/12/2569', 'รายจ่าย', 'จากตาราง', food, cash, '', '1,250.50'); add('2026-12-31', 'รายจ่าย', 'บิลใหม่', food, cash, '', 10, '', '', 'a'); add('2026-12-31', 'รายจ่าย', 'บิลใหม่', fuel, cash, '', 20, '', '', 'a');
    assert(await X.sync.sync()); assert.deepEqual(X.got, { add: 2, edit: 1 }); assert.equal(get('กาแฟ').date, '2026-12-28'); assert.equal(get('กาแฟ').form.amount, 5500);
    assert.equal(get('จากตาราง').form.amount, 125050); assert.equal(get('จากตาราง').date, '2026-12-31'); assert.equal(get('บิลใหม่').form.splits.length, 2);
    await X.sync.sync(); assert.deepEqual(X.got, { add: 2, edit: 1 }, 'ไม่รับซ้ำ');

    // แถวผิดค้างไว้ครบถ้วน แก้แล้วรับเข้า
    add('2026-12-31', 'รายจ่าย', 'ผิดหมวด', 'ไม่มีหมวดนี้', cash, '', 9); await X.sync.sync();
    assert.equal(Box.waiting(X.st), 1); assert.equal(row('ผิดหมวด')[3], 'ไม่มีหมวดนี้'); assert.match(row('ผิดหมวด')[11], /ไม่พบหมวด/);
    spend(X, 'คั่น', 1); await X.sync.sync(); assert(row('ผิดหมวด')); row('ผิดหมวด')[3] = food; await X.sync.sync(); assert(get('ผิดหมวด') && !X.st.inbox); assert.equal(row('ผิดหมวด')[11], '');

    // ลบในตาราง: รอยืนยัน แถวกลับมาพร้อมสถานะ
    const drop = (n) => g().splice(g().findIndex((r) => r && r[2] === n), 1);
    drop('ข้าว'); await X.sync.sync(); assert(get('ข้าว') && X.st.inbox.del.length === 1); assert.match(row('ข้าว')[11], /รอยืนยัน/);
    Box.decideDel(X.st, true); await X.sync.sync(); assert(!get('ข้าว') && !row('ข้าว') && !X.st.inbox);
    drop('ห้าง'); await X.sync.sync(); assert.equal(X.st.inbox.edits.length, 1); assert.equal(get('ห้าง').form.amount, 30000); assert.equal(g().filter((r) => r[2] === 'ห้าง').length, 2);
    Box.decide(X.st, X.st.inbox.edits[0].id, false); await X.sync.sync(); assert(!X.st.inbox);

    // แก้แถวเดียวกันทั้งสองที่: ไม่ทับ ให้เลือก
    row('น้ำ')[6] = 12; const w = get('น้ำ'); C.saveTxn(X.st, 'exp', Object.assign({}, w.form, { amount: 1100 }), w.id); await X.sync.sync();
    assert.equal(get('น้ำ').form.amount, 1100); assert.equal(row('น้ำ')[6], 12); assert.equal(X.st.inbox.edits[0].clash, 'both'); Box.decide(X.st, w.id, true); await X.sync.sync(); assert.equal(get('น้ำ').form.amount, 1200);

    // คัดลอกทั้งแถว เรียงใหม่ ลบรหัส
    add(...row('น้ำ')); g().splice(1, 0, g().pop()); await X.sync.sync(); assert.equal(C.live(X.st).filter((t) => t.name === 'น้ำ').length, 2);
    row('กาแฟ')[10] = ''; const cnt = C.live(X.st).length; await X.sync.sync(); assert.equal(C.live(X.st).length, cnt); assert(!X.st.inbox);

    // คำตอบหายระหว่างรับจากตาราง แล้วแก้ต่อ: ไม่ซ้ำ ไม่หาย
    add('2026-12-31', 'รายจ่าย', 'ตอนเน็ตหลุด', food, cash, '', 5); let k = 0; const f1 = global.fetch;
    global.fetch = async (u, o) => { const r = await f1(u, o); if (JSON.parse(o.body).op === 'put' && ++k === 2) throw new TypeError('lost'); return r; };
    await X.sync.sync(); global.fetch = f1; spend(X, 'ต่อ', 1); await X.sync.sync(); assert.equal(C.live(X.st).filter((t) => t.name === 'ตอนเน็ตหลุด').length, 1); assert.equal(X.asks, 0);

    // แก้ระหว่างที่แอปกำลังเขียน: ไม่ถูกทับ
    spend(X, 'ก่อนเขียน', 1); let once = true; G2.hooks.flush = () => { if (once) { once = false; add('2026-12-31', 'รายจ่าย', 'แทรกกลางทาง', food, cash, '', 7); } };
    await X.sync.sync(); G2.hooks.flush = null; await X.sync.sync(); assert(get('แทรกกลางทาง') && row('แทรกกลางทาง') && row('ก่อนเขียน')); assert.equal(C.live(X.st).filter((t) => t.name === 'แทรกกลางทาง').length, 1);

    // อีกเครื่องรับการแก้ได้ และหัวคอลัมน์เปลี่ยนแล้วไม่เขียนทับ
    const Y = mk(C.newState()); await Y.sync.sync(); row('ต่อ')[6] = 99; await Y.sync.sync(); await X.sync.sync(); assert.equal(get('ต่อ').form.amount, 9900); assert.equal(Sync.text(X.st), Sync.text(Y.st)); assert.equal(X.asks + Y.asks, 0);
    g()[0][2] = 'ชื่อ'; const len = g().length; spend(X, 'หัวเปลี่ยน', 1); await X.sync.sync(); assert.equal(g().length, len); assert.match(X.status, /หัวคอลัมน์/); g()[0][2] = 'ชื่อรายการ'; await X.sync.sync(); assert(row('หัวเปลี่ยน')); assert.equal(X.status, '');

    // รายการทรัพย์สินหรือหนี้แก้จากตารางไม่ได้
    const a = get('ต่อ'); a.form.debt = '2101'; await X.sync.sync(); row('ต่อ')[6] = 1; await X.sync.sync(); assert.equal(get('ต่อ').form.amount, 9900); assert.match(X.st.inbox.edits[0].msg, /ในแอปเท่านั้น/);
  }
  console.log('ผ่านทั้งหมด'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
