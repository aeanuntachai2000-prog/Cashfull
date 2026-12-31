/* รันโค้ด Apps Script จริงกับตารางจำลอง แล้วทดสอบการซิงก์สองเครื่อง: node tests/sheets.test.js */
'use strict';
const vm = require('vm'), assert = require('assert');
const C = require('../js/engine.js'), Sheets = require('../js/sheets.js'), Sync = require('../js/sync.js');
global.document = { addEventListener() {}, removeEventListener() {} }; global.addEventListener = global.removeEventListener = () => {};

function fakeGoogle(key) {
  const sheets = [];
  const mk = (name) => {
    const g = []; let R = 1000, W = 26, hiddenF = false;
    const sh = {
      name, g, warn: false, isHidden: () => hiddenF, hideSheet() { hiddenF = true; }, protect() { return { setDescription() { return this; }, setWarningOnly() { sh.warn = true; return this; } }; },
      getMaxRows: () => R, getMaxColumns: () => W, insertRowsAfter(_, n) { R += n; }, insertColumnsAfter(_, n) { W += n; }, setFrozenRows() {}, getLastRow: () => g.length,
      appendRow(r) { g.push(r.slice()); W = Math.max(W, r.length); }, deleteRow(i) { g.splice(i - 1, 1); },
      getRange(r, c, n = 1, w = 1) {
        assert(r + n - 1 <= R && c + w - 1 <= W, 'range outside sheet');
        const o = {
          setValues(v) { assert(v.length === n && v.every((x) => x.length === w)); v.forEach((row, i) => { g[r - 1 + i] = g[r - 1 + i] || []; row.forEach((x, j) => { if (typeof x === 'string') { assert(x.length <= 50000); if (x[0] === "'") x = x.slice(1); else assert(!/^[=+]/.test(x), 'formula'); } g[r - 1 + i][c - 1 + j] = x; }); }); return o; },
          setValue: (v) => o.setValues([[v]]), getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: w }, (_, j) => { const x = (g[r - 1 + i] || [])[c - 1 + j]; return x === undefined ? '' : x; })),
          getValue: () => o.getValues()[0][0], setFontWeight: () => o, setNumberFormat: () => o, clearContent() { for (let i = r - 1; i < g.length; i++) if (g[i]) g[i] = []; while (g.length && g[g.length - 1].length === 0) g.pop(); }
        }; return o;
      }
    }; sheets.push(sh); return sh;
  };
  const ss = { getSheetByName: (n) => sheets.find((s) => s.name === n) || null, insertSheet: mk, getSheets: () => sheets, getUrl: () => 'https://docs.google.com/spreadsheets/d/x/edit' };
  const ctx = vm.createContext({
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} }, Utilities: { getUuid: () => require('crypto').randomUUID() },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) }
  });
  vm.runInContext(Sheets.script(key), ctx);
  return { sheets, sheet: (n) => sheets.find((s) => s.name === n), post: (body) => ctx.doPost({ postData: { contents: body } }) };
}
module.exports = { fakeGoogle };
if (require.main !== module) return;

(async () => {
  const key = Sheets.newKey(), url = 'https://script.google.com/macros/s/AKfy-c_1/exec', G = fakeGoogle(key);
  let net = 'ok', posts = 0;
  global.fetch = async (u, o) => { assert.equal(u, url); posts++; if (net === 'down') throw new TypeError('x'); const t = G.post(o.body); if (net === 'lost') throw new TypeError('reply lost'); return { json: async () => JSON.parse(t) }; };
  const device = (st, pick) => {
    const d = { st, status: '', asks: 0, pick };
    d.sync = Sync.create({ remote: Sheets.open({ url, key }), mark: null, state: () => d.st, blank: (s) => !s.txns.length, parse: (t) => C.importData(t), use: async (s) => { d.st = s; }, note: async () => {}, ask: async () => { d.asks++; return d.pick || ''; }, status: (t) => { d.status = t; } });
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
  assert.equal(G.sheet('รายการ').g[2][2], '=1+1 ☕️'); assert(G.sheet('รายการ').warn && G.sheet('_cashfull').isHidden());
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
  console.log('ผ่านทั้งหมด'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
