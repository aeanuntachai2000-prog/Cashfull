/* Cashfull import/export: spreadsheet rows <-> journal transactions. Depends on engine (CF). */
(function (root) {
  'use strict';
  const CF = root.CF || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const HEAD = ['วันที่', 'ประเภท', 'ชื่อรายการ', 'หมวด', 'บัญชี', 'โอนไปบัญชี', 'จำนวนเงิน', 'ภาษีหัก ณ ที่จ่าย', 'ประกันสังคม', 'กลุ่มบิล'];
  const KEYS = ['date', 'type', 'name', 'cat', 'acc', 'to', 'amount', 'wht', 'ss', 'group'];
  const TYPES = { 'รายจ่าย': 'exp', 'รายรับ': 'inc', 'โอน': 'tr', exp: 'exp', inc: 'inc', tr: 'tr', expense: 'exp', income: 'inc', transfer: 'tr' };
  const TYPE_TH = { exp: 'รายจ่าย', inc: 'รายรับ', tr: 'โอน' };
  const TAX_TH = (t) => (t === 'none' ? 'ไม่นับเป็นเงินได้' : t);

  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  const pad = (n) => String(n).padStart(2, '0');

  // Excel serial, Date, 'YYYY-MM-DD', 'DD/MM/YYYY' (BE years accepted) -> 'YYYY-MM-DD'
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && isFinite(v)) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    if (v instanceof Date) return v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/), y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    else return null;
    if (y > 2400) y -= 543;
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return y + '-' + pad(mo) + '-' + pad(d);
  }
  function parseNum(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return v;
    const n = Number(String(v).replace(/[,\s฿]/g, ''));
    return isFinite(n) ? n : NaN;
  }

  // rows: array of arrays incl. header row. Returns {ok, errors, txns:[{kind,form}], stats}
  function rowsToTxns(st, rows) {
    const errors = [];
    if (!rows.length) return { errors: [{ row: 0, msg: 'ไฟล์ว่าง' }], items: [], stats: {} };
    // locate header row (first 5 rows) and map columns by header text
    let hi = rows.slice(0, 5).findIndex((r) => r && r.some((c) => norm(c) === norm('วันที่')) && r.some((c) => norm(c) === norm('จำนวนเงิน')));
    if (hi < 0) return { errors: [{ row: 0, msg: 'ไม่พบหัวตาราง (ต้องมีคอลัมน์ วันที่ และ จำนวนเงิน) ใช้ชีต รายการ ในแม่แบบ' }], items: [], stats: {} };
    const idx = {}; rows[hi].forEach((c, i) => { const k = HEAD.findIndex((h) => norm(h) === norm(c)); if (k >= 0) idx[KEYS[k]] = i; });
    const byName = {};
    st.accounts.forEach((a) => { byName[norm(a.name)] = a; byName[norm(a.code)] = a; });
    const findAcc = (n) => byName[norm(n)] || null;

    const raw = [];
    for (let r = hi + 1; r < rows.length; r++) {
      const row = rows[r] || []; const g = (k) => (idx[k] == null ? null : row[idx[k]]);
      const date = parseDate(g('date')), amount = parseNum(g('amount'));
      const blank = KEYS.every((k) => { const v = g(k); return v == null || String(v).trim() === ''; });
      if (blank) continue;
      const rowNo = r + 1, bad = (msg) => { errors.push({ row: rowNo, msg: msg }); };
      if (!date) { bad('วันที่ไม่ถูกต้อง'); continue; }
      const kind = TYPES[norm(g('type'))] || TYPES[String(g('type') || '').trim()];
      if (!kind) { bad('ประเภทต้องเป็น รายจ่าย / รายรับ / โอน'); continue; }
      if (!(amount > 0)) { bad('จำนวนเงินต้องมากกว่า 0'); continue; }
      const name = String(g('name') == null ? '' : g('name')).trim();
      const acc = findAcc(g('acc'));
      if (kind === 'tr') {
        const to = findAcc(g('to'));
        if (!acc || !to) { bad(`ไม่พบบัญชี "${!acc ? g('acc') || '' : g('to') || ''}" ในผังบัญชี`); continue; }
        if (![1, 2].includes(acc.g) || ![1, 2].includes(to.g) || acc.sys || to.sys) { bad('โอนได้เฉพาะบัญชีเงิน (สินทรัพย์/หนี้สิน)'); continue; }
        if (acc.code === to.code) { bad('บัญชีโอนจากและโอนไปต้องต่างกัน'); continue; }
        raw.push({ rowNo, kind, date, name, from: acc.code, to: to.code, amount: CF.toSatang(amount) });
        continue;
      }
      const cat = findAcc(g('cat'));
      if (!cat) { bad(`ไม่พบหมวด "${g('cat') || ''}" ในผังบัญชี`); continue; }
      if (!acc) { bad(`ไม่พบบัญชี "${g('acc') || ''}" ในผังบัญชี`); continue; }
      if (kind === 'exp') {
        if (cat.g !== 5 && !(cat.g === 2 && cat.debt)) { bad(`"${cat.name}" ไม่ใช่หมวดรายจ่าย`); continue; }
        if (![1, 2].includes(acc.g) || acc.sys) { bad(`"${acc.name}" ใช้จ่ายเงินไม่ได้`); continue; }
        raw.push({ rowNo, kind, date, name, cat: cat.code, acc: acc.code, amount: CF.toSatang(amount), group: g('group') == null ? '' : String(g('group')).trim() });
      } else {
        if (cat.g !== 4) { bad(`"${cat.name}" ไม่ใช่หมวดรายรับ`); continue; }
        if (acc.g !== 1 || acc.sys) { bad(`"${acc.name}" รับเงินเข้าไม่ได้`); continue; }
        const wht = parseNum(g('wht')), ss = parseNum(g('ss'));
        if (isNaN(wht) || isNaN(ss) || wht < 0 || ss < 0) { bad('ภาษีหักหรือประกันสังคมไม่ถูกต้อง'); continue; }
        if ((wht || ss) && cat.tax !== '40(1)') { bad('ภาษีหักและประกันสังคมใส่ได้เฉพาะรายรับ 40(1)'); continue; }
        if (wht + ss > amount) { bad('ภาษีหักและประกันสังคมมากกว่ายอดรายรับ'); continue; }
        raw.push({ rowNo, kind, date, name, cat: cat.code, acc: acc.code, amount: CF.toSatang(amount), wht: CF.toSatang(wht), ss: CF.toSatang(ss) });
      }
    }
    // group split bills: same group + date + account -> one voucher
    const items = []; const groups = {};
    raw.forEach((x) => {
      if (x.kind === 'exp' && x.group) {
        const k = x.group + '|' + x.date + '|' + x.acc;
        if (!groups[k]) { groups[k] = { rowNo: x.rowNo, rows: [x.rowNo], kind: 'exp', form: { date: x.date, name: x.name, acc: x.acc, amount: 0, splits: [] } }; items.push(groups[k]); }
        else groups[k].rows.push(x.rowNo);
        const gr = groups[k]; gr.form.amount += x.amount;
        const same = gr.form.splits.find((s) => s.cat === x.cat);
        if (same) same.amount += x.amount; else gr.form.splits.push({ cat: x.cat, amount: x.amount });
        if (!gr.form.name && x.name) gr.form.name = x.name;
        return;
      }
      const f = Object.assign({}, x); delete f.rowNo; delete f.kind; delete f.group;
      items.push({ rowNo: x.rowNo, rows: [x.rowNo], kind: x.kind, form: f });
    });
    items.forEach((it) => { if (it.form.splits && it.form.splits.length === 1) { it.form.cat = it.form.splits[0].cat; delete it.form.splits; } });
    items.sort((a, b) => (a.form.date < b.form.date ? -1 : a.form.date > b.form.date ? 1 : a.rowNo - b.rowNo));
    // duplicates vs existing data (same kind, date, name, total, account)
    const live = CF.live(st);
    const sig = (kind, f) => [kind, f.date, norm(f.name), f.amount, f.acc || f.from, f.to || ''].join('|');
    const have = new Set(live.filter((t) => t.form).map((t) => sig(t.kind, Object.assign({ name: t.name }, t.form, { amount: t.kind === 'inc' ? t.form.amount : CF.txnTotal(t) }))));
    items.forEach((it) => { it.dup = have.has(sig(it.kind, it.form)); });
    const stats = { inc: 0, exp: 0, tr: 0, incSum: 0, expSum: 0, from: null, to: null, dups: items.filter((i) => i.dup).length };
    items.forEach((it) => {
      stats[it.kind]++;
      if (it.kind === 'inc') stats.incSum += it.form.amount; if (it.kind === 'exp') stats.expSum += it.form.amount;
      if (!stats.from || it.form.date < stats.from) stats.from = it.form.date;
      if (!stats.to || it.form.date > stats.to) stats.to = it.form.date;
    });
    return { errors, items, stats };
  }

  // Apply all-or-nothing. Returns new state (clone) or throws.
  function applyImport(st, items, opts) {
    opts = opts || {};
    const next = CF.clone(st); let n = 0;
    items.forEach((it) => {
      if (opts.skipDups && it.dup) return;
      try { CF.saveTxn(next, it.kind, CF.clone(it.form)); n++; }
      catch (e) { throw new Error('แถว ' + it.rows.join(', ') + ': ' + e.message); }
    });
    return { state: next, count: n };
  }

  // Transactions -> template rows (A..J). withId adds a row code as column K: txn id, or id/n for each line of a split bill
  function txnsToRows(st, from, to, withId) {
    const name = (c) => CF.accName(st, c); let g = 0; const rows = [];
    CF.live(st).filter((t) => t.kind !== 'ob' && t.date >= from && t.date <= to)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ts - b.ts))
      .forEach((t) => {
        const f = t.form || {}, d = { date: t.date }, amt = (s) => (s ? s / 100 : ''), i0 = rows.length;
        if (t.kind === 'exp') {
          if (f.splits && f.splits.length) { g++; f.splits.forEach((s) => rows.push([d, 'รายจ่าย', t.name, name(s.cat), name(f.acc), '', amt(s.amount), '', '', g])); }
          else rows.push([d, 'รายจ่าย', t.name, name(f.cat), name(f.acc), '', amt(f.amount), '', '', '']);
        } else if (t.kind === 'inc') rows.push([d, 'รายรับ', t.name, name(f.cat), name(f.acc), '', amt(f.amount), amt(f.wht), amt(f.ss), '']);
        else if (t.kind === 'tr') rows.push([d, 'โอน', t.name, '', name(f.from), name(f.to), amt(f.amount), '', '', '']);
        if (withId) for (let i = i0; i < rows.length; i++) rows[i].push(rows.length - i0 > 1 || (f.splits && f.splits.length) ? t.id + '/' + (i - i0) : t.id);
      });
    return rows;
  }
  // Chart-of-accounts sheet columns A (expense), C/D (income + tax), F (money accounts), from row 5
  function coaRows(st, n) {
    const vis = (p) => st.accounts.filter((a) => !a.hidden && p(a)).sort((a, b) => a.code.localeCompare(b.code));
    const ex = vis((a) => a.g === 5 && a.sys !== 'pit'), inc = vis((a) => a.g === 4), mon = vis((a) => (a.g === 1 && !a.sys) || a.g === 2);
    const rows = []; const len = Math.max(n || 30, ex.length, inc.length, mon.length);
    for (let i = 0; i < len; i++) rows.push([ex[i] ? ex[i].name : '', inc[i] ? inc[i].name : '', inc[i] ? TAX_TH(inc[i].tax) : '', mon[i] ? mon[i].name : '']);
    return rows;
  }

  const api = { HEAD, parseDate, parseNum, rowsToTxns, applyImport, txnsToRows, coaRows, TYPE_TH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CFIO = api;
})(typeof window !== 'undefined' ? window : globalThis);
