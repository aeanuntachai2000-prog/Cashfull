/* Cashfull engine: data model, double-entry accounting, reports, Thai PIT.
   Amounts are integers in satang (1 baht = 100). Dates are 'YYYY-MM-DD' strings. */
(function (root) {
  'use strict';

  // ---------- money / dates ----------
  const toSatang = (v) => {
    if (typeof v === 'number') return Math.round(v * 100);
    const s = String(v || '').replace(/[^0-9.\-]/g, '');
    if (!s || s === '.' || s === '-') return 0;
    return Math.round(parseFloat(s) * 100);
  };
  const fmt = (sat, opts) => {
    opts = opts || {};
    const n = (sat || 0) / 100;
    const d = opts.dec == null ? (Math.round(n) === n ? 0 : 2) : opts.dec;
    return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const monthStart = (ym) => ym + '-01';
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(y, m, 0)); };
  const shiftMonth = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const TH_MF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const thDate = (s, long) => { if (!s) return '-'; const [y, m, d] = s.split('-').map(Number); return d + ' ' + TH_M[m - 1] + (long ? ' ' + (y + 543) : ''); };
  const thMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return TH_MF[m - 1] + ' ' + (y + 543); };

  // ---------- chart of accounts ----------
  const GROUPS = [
    { g: 1, name: 'สินทรัพย์' }, { g: 2, name: 'หนี้สิน' }, { g: 3, name: 'ส่วนของเจ้าของ' },
    { g: 4, name: 'รายได้' }, { g: 5, name: 'ค่าใช้จ่าย' }
  ];
  // tax: for group 4 -> '40(1)'..'40(8)' or 'none'. sys: cannot hide/delete.
  const DEFAULT_ACCOUNTS = [
    { code: '1101', name: 'เงินสด', g: 1 },
    { code: '1102', name: 'ธนาคาร', g: 1 },
    { code: '1103', name: 'e-Wallet', g: 1 },
    { code: '1150', name: 'เงินประกันการทำงาน', g: 1, hold: true },
    { code: '1190', name: 'ภาษีหัก ณ ที่จ่าย', g: 1, sys: 'wht' },
    { code: '2101', name: 'บัตรเครดิต', g: 2 },
    { code: '3101', name: 'ทุน (ยอดยกมา)', g: 3, sys: 'equity' },
    { code: '4101', name: 'เงินเดือน', g: 4, tax: '40(1)' },
    { code: '4102', name: 'โบนัส', g: 4, tax: '40(1)' },
    { code: '4103', name: 'ค่าล่วงเวลา (OT)', g: 4, tax: '40(1)', kw: 'โอที|ot|ล่วงเวลา' },
    { code: '4201', name: 'ดอกเบี้ย/เงินปันผล', g: 4, tax: '40(4)' },
    { code: '4901', name: 'รายรับอื่น', g: 4, tax: 'none' },
    { code: '5101', name: 'อาหาร', g: 5, kw: 'ข้าว|กาแฟ|ก๋วยเตี๋ยว|ชา|ขนม|อาหาร|ตลาด|7-11|เซเว่น|ร้าน|น้ำดื่ม|บุฟเฟ่ต์|ส้มตำ' },
    { code: '5102', name: 'เดินทาง', g: 5, kw: 'รถ|bts|mrt|grab|bolt|แท็กซี่|taxi|น้ำมัน|ทางด่วน|วิน|เรือ|ตั๋ว' },
    { code: '5103', name: 'ที่พัก', g: 5, kw: 'เช่า|ห้อง|คอนโด|ส่วนกลาง' },
    { code: '5104', name: 'ค่าโทรศัพท์/อินเทอร์เน็ต', g: 5, kw: 'เน็ต|internet|wifi|มือถือ|โทรศัพท์|ค่าโทร|ais|true|dtac|3bb' },
    { code: '5111', name: 'ค่าไฟฟ้า', g: 5, kw: 'ค่าไฟ|ไฟฟ้า|กฟน|กฟภ|mea|pea' },
    { code: '5112', name: 'ค่าน้ำประปา', g: 5, kw: 'ค่าน้ำ|ประปา|กปน|กปภ|mwa|pwa' },
    { code: '5105', name: 'ของใช้', g: 5, kw: 'ของใช้|สบู่|ยาสีฟัน|ทิชชู่|ผงซักฟอก|lotus|โลตัส|บิ๊กซี|big c|makro|แม็คโคร' },
    { code: '5106', name: 'ช้อปปิ้ง', g: 5, kw: 'เสื้อ|รองเท้า|shopee|lazada|กระเป๋า' },
    { code: '5107', name: 'สุขภาพ', g: 5, kw: 'ยา|หมอ|โรงพยาบาล|คลินิก|ฟัน|ฟิตเนส|gym' },
    { code: '5108', name: 'บันเทิง', g: 5, kw: 'หนัง|netflix|spotify|youtube|เกม|คอนเสิร์ต' },
    { code: '5109', name: 'ประกันสังคม', g: 5, sys: 'ss' },
    { code: '5110', name: 'เบี้ยประกัน', g: 5, kw: 'ประกัน' },
    { code: '5180', name: 'ดอกเบี้ยจ่าย', g: 5, sys: 'int' },
    { code: '5185', name: 'ขาดทุนจากทรัพย์สิน', g: 5, sys: 'aloss' },
    { code: '5186', name: 'ค่าเสื่อมราคา', g: 5, sys: 'dep' },
    { code: '4390', name: 'กำไรจากทรัพย์สิน', g: 4, tax: 'none', sys: 'again' },
    { code: '5190', name: 'ภาษีเงินได้', g: 5, sys: 'pit' },
    { code: '5199', name: 'อื่น ๆ', g: 5 }
  ];

  // ---------- tax rules per tax year (Buddhist-era key) ----------
  const BRACKETS = [
    [150000, 0], [300000, 0.05], [500000, 0.10], [750000, 0.15],
    [1000000, 0.20], [2000000, 0.25], [5000000, 0.30], [Infinity, 0.35]
  ];
  const TAX_RULES = {
    2568: { ssCap: 9000 },
    2569: { ssCap: 10500 } // SSO wage ceiling 17,500 -> max 875/month from Jan 2569
  };
  const COMMON_RULES = {
    brackets: BRACKETS,
    personal: 60000, spouse: 60000, child: 30000, child2: 60000,
    lifeCap: 100000, healthCap: 25000, lifeHealthCap: 100000, parentsHealthCap: 15000,
    ssfRate: 0.30, ssfCap: 200000, rmfRate: 0.30, rmfCap: 500000, retireCap: 500000,
    homeLoanCap: 100000,
    // expense deduction (simplified flat-rate where law offers a choice)
    expense: {
      '40(1)+(2)': { rate: 0.5, cap: 100000 },
      '40(3)': { rate: 0.5, cap: 100000 },
      '40(4)': { rate: 0 },
      '40(5)': { rate: 0.3 },
      '40(6)': { rate: 0.3 },
      '40(7)': { rate: 0.6 },
      '40(8)': { rate: 0.6 }
    },
    altMinIncome: 120000, altRate: 0.005
  };
  const rulesFor = (be) => {
    const keys = Object.keys(TAX_RULES).map(Number).sort((a, b) => a - b);
    let k = keys[0];
    keys.forEach((x) => { if (x <= be) k = x; });
    return Object.assign({}, COMMON_RULES, TAX_RULES[k], { year: be, basedOn: k });
  };
  const TAX_TYPES = ['40(1)', '40(2)', '40(3)', '40(4)', '40(5)', '40(6)', '40(7)', '40(8)', 'none'];

  // ---------- state ----------
  const newState = () => ({
    v: 1,
    settings: {
      startDate: today().slice(0, 4) + '-01-01',
      pinHash: null, lastBackup: null, dupMinutes: 10,
      deductions: {}
    },
    accounts: DEFAULT_ACCOUNTS.map((a) => Object.assign({ hidden: false }, a)),
    txns: [],
    counters: {},
    learn: {}
  });

  const acct = (st, code) => st.accounts.find((a) => a.code === code);
  const accName = (st, code) => { const a = acct(st, code); return a ? a.name : code; };
  const groupOf = (st, code) => { const a = acct(st, code); return a ? a.g : 0; };
  const nextCode = (st, g) => {
    const codes = st.accounts.filter((a) => a.g === g).map((a) => Number(a.code));
    let c = g * 1000 + 101;
    while (codes.indexOf(c) >= 0) c++;
    return String(c);
  };

  // ---------- vouchers ----------
  const PREFIX = { exp: 'PV', inc: 'IV', tr: 'JV', ob: 'JV', adj: 'JV' };
  // PV6911-1101 = payment voucher, BE 2569, Nov, day 11, 1st voucher of that day (per prefix).
  const voucherKey = (kind, date) => {
    const [y, m] = date.split('-').map(Number);
    return PREFIX[kind] + pad((y + 543) % 100) + pad(m);
  };
  const assignNo = (st, kind, date) => {
    const k = voucherKey(kind, date), day = date.slice(8, 10), ck = k + '-' + day;
    st.counters[ck] = (st.counters[ck] || 0) + 1;
    return ck + String(st.counters[ck]).padStart(2, '0');
  };

  // ---------- building journal lines from simple forms ----------
  // exp: {date,name,acc,amount,cat}|{...,splits:[{cat,amount}]}
  // inc: {date,name,cat,acc,amount,wht,ss}
  // tr : {date,name,from,to,amount}
  function buildLines(kind, f) {
    const L = [];
    if (kind === 'exp') {
      const parts = (f.splits && f.splits.length) ? f.splits : [{ cat: f.cat, amount: f.amount }];
      let tot = 0;
      parts.forEach((p) => { if (p.amount > 0) { L.push({ a: p.cat, dr: p.amount, cr: 0 }); tot += p.amount; } });
      if (f.splits && f.splits.length && tot !== f.amount) throw new Error('ยอดที่แยกยังไม่เท่ากับยอดบิล');
      L.push({ a: f.acc, dr: 0, cr: tot });
    } else if (kind === 'inc') {
      // payslip: amount = base pay (cat), ot -> otCat, deductions: wht, ss, deds[{a, amount}]
      const wht = f.wht || 0, ss = f.ss || 0, ot = f.ot > 0 ? f.ot : 0;
      const deds = (f.deds || []).filter((d) => d.amount > 0);
      const dedSum = deds.reduce((x, d) => x + d.amount, 0);
      const net = f.amount + ot - wht - ss - dedSum;
      if (net < 0) throw new Error('ยอดหักรวมมากกว่ารายได้');
      if (net > 0) L.push({ a: f.acc, dr: net, cr: 0 });
      if (wht > 0) L.push({ a: '1190', dr: wht, cr: 0 });
      if (ss > 0) L.push({ a: '5109', dr: ss, cr: 0 });
      deds.forEach((d) => { if (!d.a) throw new Error('เลือกบัญชีของรายการหักให้ครบ'); L.push({ a: d.a, dr: d.amount, cr: 0 }); });
      L.push({ a: f.cat, dr: 0, cr: f.amount });
      if (ot > 0) L.push({ a: f.otCat || '4103', dr: 0, cr: ot });
    } else if (kind === 'tr') {
      if (f.from === f.to) throw new Error('บัญชีต้นทางและปลายทางต้องต่างกัน');
      L.push({ a: f.to, dr: f.amount, cr: 0 });
      L.push({ a: f.from, dr: 0, cr: f.amount });
    }
    return L;
  }
  const isBalanced = (lines) => {
    let d = 0, c = 0; lines.forEach((l) => { d += l.dr; c += l.cr; });
    return d === c && d > 0;
  };
  const txnTotal = (t) => t.lines.reduce((s, l) => s + l.dr, 0);

  function validateForm(kind, f) {
    if (!f.date) return 'กรุณาเลือกวันที่';
    if (!(f.amount > 0)) return 'กรุณาใส่จำนวนเงิน';
    if (kind === 'exp' && !f.acc) return 'กรุณาเลือกบัญชีที่จ่าย';
    if (kind === 'exp' && !(f.splits && f.splits.length) && !f.cat) return 'กรุณาเลือกหมวด';
    if (kind === 'inc' && (!f.cat || !f.acc)) return 'กรุณาเลือกหมวดและบัญชีที่รับเข้า';
    if (kind === 'tr' && (!f.from || !f.to)) return 'กรุณาเลือกบัญชีต้นทางและปลายทาง';
    return null;
  }

  // Create or update a transaction. Returns the txn.
  function saveTxn(st, kind, f, editId) {
    const err = validateForm(kind, f);
    if (err) throw new Error(err);
    const lines = buildLines(kind, f);
    if (!isBalanced(lines)) throw new Error('เดบิตกับเครดิตไม่เท่ากัน');
    const name = (f.name || '').trim() || defaultName(st, kind, f);
    let t;
    if (editId) {
      t = st.txns.find((x) => x.id === editId);
      if (!t) throw new Error('ไม่พบรายการ');
      if (t.kind !== kind || t.date !== f.date) { t.kind = kind; t.no = assignNo(st, kind, f.date); }
      Object.assign(t, { date: f.date, name: name, lines: lines, form: clone(f), edited: Date.now() });
    } else {
      t = { id: uid(), no: assignNo(st, kind, f.date), kind: kind, date: f.date, name: name, lines: lines, form: clone(f), void: false, ts: Date.now() };
      st.txns.push(t);
    }
    learn(st, kind, name, f);
    return t;
  }
  function defaultName(st, kind, f) {
    if (kind === 'exp') return (f.splits && f.splits.length) ? 'บิลแยกหมวด' : accName(st, f.cat);
    if (kind === 'inc') return accName(st, f.cat);
    return 'โอน ' + accName(st, f.from) + ' → ' + accName(st, f.to);
  }
  function voidTxn(st, id) { const t = st.txns.find((x) => x.id === id); if (t) { t.void = true; t.voidedAt = Date.now(); } }

  // Opening balances: {code: satang} for groups 1 and 2 (positive = normal balance)
  function setOpening(st, date, bal) {
    const L = []; let dr = 0, cr = 0;
    Object.keys(bal).forEach((code) => {
      const v = bal[code] || 0; if (!v) return;
      const g = groupOf(st, code);
      if (g === 1) { L.push({ a: code, dr: v, cr: 0 }); dr += v; }
      if (g === 2) { L.push({ a: code, dr: 0, cr: v }); cr += v; }
    });
    const eq = dr - cr;
    if (eq > 0) L.push({ a: '3101', dr: 0, cr: eq });
    if (eq < 0) L.push({ a: '3101', dr: -eq, cr: 0 });
    let t = st.txns.find((x) => x.kind === 'ob' && !x.void);
    st.settings.startDate = date;
    if (!L.length) { if (t) t.void = true; return null; }
    if (t) { t.date = date; t.lines = L; t.form = { bal: clone(bal) }; t.edited = Date.now(); }
    else {
      t = { id: uid(), no: assignNo(st, 'ob', date), kind: 'ob', date: date, name: 'ยอดยกมา', lines: L, form: { bal: clone(bal) }, void: false, ts: Date.now() };
      st.txns.push(t);
    }
    return t;
  }
  const openingOf = (st) => { const t = st.txns.find((x) => x.kind === 'ob' && !x.void); return t ? t.form.bal : {}; };

  // ---------- queries ----------
  const live = (st) => st.txns.filter((t) => !t.void);
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  const sortTx = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ts - b.ts);

  // raw dr-cr of account in range
  function rawBal(st, code, from, to) {
    let v = 0;
    live(st).forEach((t) => { if (inRange(t.date, from, to)) t.lines.forEach((l) => { if (l.a === code) v += l.dr - l.cr; }); });
    return v;
  }
  const normalSign = (g) => (g === 1 || g === 5 ? 1 : -1);
  const balance = (st, code, from, to) => normalSign(groupOf(st, code)) * rawBal(st, code, from, to);

  function journal(st, from, to) {
    return live(st).filter((t) => inRange(t.date, from, to)).sort(sortTx).reverse();
  }

  function ledger(st, code, from, to) {
    const g = groupOf(st, code), sgn = normalSign(g);
    const opening = from ? sgn * rawBal(st, code, null, addDays(from, -1)) : 0;
    let run = opening, inc = 0, dec = 0;
    const rows = [];
    live(st).filter((t) => inRange(t.date, from, to)).sort(sortTx).forEach((t) => {
      t.lines.forEach((l) => {
        if (l.a !== code) return;
        const delta = sgn * (l.dr - l.cr);
        run += delta; if (delta >= 0) inc += delta; else dec -= delta;
        rows.push({ id: t.id, no: t.no, date: t.date, name: t.name, delta: delta, bal: run });
      });
    });
    return { opening: opening, rows: rows, inc: inc, dec: dec, closing: run };
  }

  // Trial balance for a period: groups 1-3 cumulative to `to`; groups 4-5 for [from,to];
  // net income before `from` shown as retained earnings brought forward so it balances.
  function trialBalance(st, from, to) {
    const rows = []; let tdr = 0, tcr = 0;
    st.accounts.slice().sort((a, b) => a.code.localeCompare(b.code)).forEach((a) => {
      const v = a.g <= 3 ? rawBal(st, a.code, null, to) : rawBal(st, a.code, from, to);
      if (!v) return;
      const r = { code: a.code, name: a.name, g: a.g, dr: v > 0 ? v : 0, cr: v < 0 ? -v : 0 };
      tdr += r.dr; tcr += r.cr; rows.push(r);
    });
    if (from) {
      let re = 0; // credit-positive
      st.accounts.forEach((a) => { if (a.g >= 4) re -= rawBal(st, a.code, null, addDays(from, -1)); });
      if (re) {
        const r = { code: '3190', name: 'รายได้สูงกว่าค่าใช้จ่ายสะสม (ยกมา)', g: 3, dr: re < 0 ? -re : 0, cr: re > 0 ? re : 0 };
        tdr += r.dr; tcr += r.cr;
        const i = rows.findIndex((x) => x.g >= 4); rows.splice(i < 0 ? rows.length : i, 0, r);
      }
    }
    return { rows: rows, dr: tdr, cr: tcr, ok: tdr === tcr };
  }

  function balanceSheet(st, asOf) {
    const sec = (g) => st.accounts.filter((a) => a.g === g).map((a) => ({ code: a.code, name: a.name, v: balance(st, a.code, null, asOf) })).filter((r) => r.v !== 0);
    const assets = sec(1), liab = sec(2), eq = sec(3);
    let ni = 0;
    st.accounts.forEach((a) => { if (a.g >= 4) ni -= rawBal(st, a.code, null, asOf); });
    const sum = (a) => a.reduce((s, r) => s + r.v, 0);
    const ta = sum(assets), tl = sum(liab), te = sum(eq) + ni;
    return { assets: assets, liab: liab, eq: eq, ni: ni, ta: ta, tl: tl, te: te, ok: ta === tl + te, net: ta - tl };
  }

  // income/expense totals by day or group
  function periodTotals(st, from, to) {
    let inc = 0, exp = 0;
    live(st).forEach((t) => {
      if (!inRange(t.date, from, to)) return;
      t.lines.forEach((l) => { const g = groupOf(st, l.a); if (g === 4) inc += l.cr - l.dr; if (g === 5) exp += l.dr - l.cr; });
    });
    return { inc: inc, exp: exp, net: inc - exp };
  }
  function expenseByCat(st, from, to) {
    const m = {};
    live(st).forEach((t) => {
      if (!inRange(t.date, from, to)) return;
      t.lines.forEach((l) => { if (groupOf(st, l.a) === 5) m[l.a] = (m[l.a] || 0) + l.dr - l.cr; });
    });
    return Object.keys(m).map((c) => ({ code: c, name: accName(st, c), v: m[c] })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
  }
  // buckets: array of {label, from, to}
  function flow(st, buckets) {
    return buckets.map((b) => Object.assign({ label: b.label }, periodTotals(st, b.from, b.to)));
  }

  // ---------- Thai personal income tax ----------
  function taxIncome(st, year) {
    const from = year + '-01-01', to = year + '-12-31';
    const by = {}; const months = {};
    let wht = 0, ss = 0; const whtM = {}, ssM = {};
    live(st).forEach((t) => {
      if (!inRange(t.date, from, to)) return;
      const m = Number(t.date.slice(5, 7));
      t.lines.forEach((l) => {
        const a = acct(st, l.a); if (!a) return;
        if (a.g === 4 && a.tax && a.tax !== 'none') {
          const v = l.cr - l.dr; by[a.tax] = (by[a.tax] || 0) + v;
          if (a.tax === '40(1)' && v > 0) months[m] = true;
        }
        if (a.sys === 'wht' && l.dr > 0 && t.kind === 'inc') { wht += l.dr; whtM[m] = true; }
        if (a.sys === 'ss') { ss += l.dr - l.cr; if (l.dr > 0) ssM[m] = true; }
      });
    });
    // salary typed in on the tax page for months before the app was used (satang).
    // A month that already has 40(1) income in the books uses the books; the typed figures are ignored.
    const hist = ((st.settings.taxHist || {})[year + 543]) || {}, used = {};
    Object.keys(hist).forEach((k) => {
      const m = Number(k), h = hist[k]; if (!h || months[m]) return;
      const inc = (h.sal || 0) + (h.ot || 0) + (h.bonus || 0) + (h.extra || 0);
      if (inc > 0) { by['40(1)'] = (by['40(1)'] || 0) + inc; months[m] = true; }
      if (h.wht > 0) { wht += h.wht; whtM[m] = true; }
      if (h.ss > 0) { ss += h.ss; ssM[m] = true; }
      if (inc > 0 || h.wht > 0 || h.ss > 0) used[m] = true;
    });
    return { by: by, months: months, wht: wht, ss: ss, whtM: whtM, ssM: ssM, hist: used };
  }
  // per month of a tax year: where the salary figure comes from ('app' | 'hist' | '') and the amounts (baht)
  function taxMonths(st, year) {
    const from = year + '-01-01', to = year + '-12-31', app = {};
    live(st).forEach((t) => {
      if (!inRange(t.date, from, to)) return;
      const m = Number(t.date.slice(5, 7));
      t.lines.forEach((l) => {
        const a = acct(st, l.a); if (!a) return;
        if (a.g === 4 && a.tax === '40(1)') { app[m] = app[m] || { inc: 0, wht: 0, ss: 0 }; app[m].inc += l.cr - l.dr; }
        if (a.sys === 'wht' && l.dr > 0 && t.kind === 'inc') { app[m] = app[m] || { inc: 0, wht: 0, ss: 0 }; app[m].wht += l.dr; }
        if (a.sys === 'ss') { app[m] = app[m] || { inc: 0, wht: 0, ss: 0 }; app[m].ss += l.dr - l.cr; }
      });
    });
    const hist = ((st.settings.taxHist || {})[year + 543]) || {}, out = [];
    for (let m = 1; m <= 12; m++) {
      const a = app[m], h = hist[m];
      if (a && a.inc > 0) out.push({ m: m, src: 'app', inc: a.inc / 100, wht: a.wht / 100, ss: a.ss / 100, typed: !!h });
      else if (h) out.push({ m: m, src: 'hist', inc: ((h.sal || 0) + (h.ot || 0) + (h.bonus || 0) + (h.extra || 0)) / 100, wht: (h.wht || 0) / 100, ss: (h.ss || 0) / 100, h: h });
      else out.push({ m: m, src: '', inc: 0, wht: 0, ss: 0 });
    }
    return out;
  }
  const project = (total, mset) => {
    const ks = Object.keys(mset).map(Number); if (!ks.length) return total;
    const last = Math.max.apply(null, ks), avg = total / ks.length;
    return Math.round(total + avg * (12 - last));
  };
  function bracketTax(net, brackets) {
    let prev = 0, tax = 0; const steps = [];
    for (const [top, rate] of brackets) {
      if (net <= prev) break;
      const part = Math.min(net, top) - prev;
      const t = part * rate; tax += t;
      steps.push({ from: prev, to: Math.min(net, top), rate: rate, tax: t });
      prev = top;
    }
    return { tax: tax, steps: steps };
  }
  // Everything here in baht (not satang) to match the law's figures; returned in baht.
  function computeTax(st, year, opts) {
    opts = opts || {};
    const be = year + 543, R = rulesFor(be);
    const raw = taxIncome(st, year);
    const B = (s) => s / 100;
    const by = {}; Object.keys(raw.by).forEach((k) => { by[k] = B(raw.by[k]); });
    let wht = B(raw.wht), ss = B(raw.ss);
    const projected = !!opts.project;
    if (projected) {
      if (by['40(1)']) by['40(1)'] = B(project(raw.by['40(1)'], raw.months));
      wht = B(project(raw.wht, raw.whtM));
      ss = B(project(raw.ss, raw.ssM));
    }
    const D = Object.assign({ spouse: false, child1: 0, child2: 0, life: 0, health: 0, parentsHealth: 0, ssf: 0, rmf: 0, homeLoan: 0, other: 0 }, (st.settings.deductions || {})[be] || {});
    const income = Object.keys(by).reduce((s, k) => s + Math.max(0, by[k]), 0);
    // expenses
    const exp = []; let expTotal = 0;
    const e12 = (by['40(1)'] || 0) + (by['40(2)'] || 0);
    if (e12 > 0) { const r = R.expense['40(1)+(2)']; const v = Math.min(e12 * r.rate, r.cap); exp.push({ label: '40(1)+(2) หัก 50% ไม่เกิน 100,000', v: v }); expTotal += v; }
    ['40(3)', '40(4)', '40(5)', '40(6)', '40(7)', '40(8)'].forEach((k) => {
      const inc = by[k] || 0; if (inc <= 0) return; const r = R.expense[k];
      const v = Math.min(inc * r.rate, r.cap || Infinity);
      exp.push({ label: k + ' หัก ' + Math.round(r.rate * 100) + '%' + (r.cap ? ' ไม่เกิน ' + r.cap.toLocaleString('en-US') : ''), v: v }); expTotal += v;
    });
    const afterExp = Math.max(0, income - expTotal);
    // deductions
    const ded = [];
    const add = (label, v) => { v = Math.max(0, Math.round(v * 100) / 100); if (v > 0) ded.push({ label: label, v: v }); };
    add('ส่วนตัว', R.personal);
    if (D.spouse) add('คู่สมรส (ไม่มีเงินได้)', R.spouse);
    if (D.child1) add('บุตร ' + D.child1 + ' คน × 30,000', D.child1 * R.child);
    if (D.child2) add('บุตรคนที่ 2 ขึ้นไป เกิดตั้งแต่ 2561 · ' + D.child2 + ' คน × 60,000', D.child2 * R.child2);
    add('ประกันสังคม', Math.min(ss, R.ssCap));
    const life = Math.min(D.life, R.lifeCap);
    const health = Math.min(D.health, R.healthCap, Math.max(0, R.lifeHealthCap - life));
    add('เบี้ยประกันชีวิต', life); add('เบี้ยประกันสุขภาพ', health);
    add('ประกันสุขภาพบิดามารดา', Math.min(D.parentsHealth, R.parentsHealthCap));
    const ssf = Math.min(D.ssf, income * R.ssfRate, R.ssfCap);
    const rmf = Math.min(D.rmf, income * R.rmfRate, R.rmfCap, Math.max(0, R.retireCap - ssf));
    add('SSF', ssf); add('RMF', rmf);
    add('ดอกเบี้ยเงินกู้ซื้อที่อยู่อาศัย', Math.min(D.homeLoan, R.homeLoanCap));
    add('ลดหย่อนอื่น ๆ', D.other);
    const dedTotal = ded.reduce((s, d) => s + d.v, 0);
    const net = Math.max(0, afterExp - dedTotal);
    const m1 = bracketTax(net, R.brackets);
    const other = ['40(2)', '40(3)', '40(4)', '40(5)', '40(6)', '40(7)', '40(8)'].reduce((s, k) => s + Math.max(0, by[k] || 0), 0);
    const m2 = other >= R.altMinIncome ? other * R.altRate : 0;
    const tax = Math.round(Math.max(m1.tax, m2) * 100) / 100;
    return {
      year: year, be: be, rules: R, projected: projected, by: by, income: income,
      exp: exp, expTotal: expTotal, ded: ded, dedTotal: dedTotal, net: net,
      steps: m1.steps, taxM1: m1.tax, taxM2: m2, useM2: m2 > m1.tax, tax: tax,
      wht: wht, due: Math.round((tax - wht) * 100) / 100
    };
  }

  // How much should still be withheld each remaining month so the year ends even.
  // (annual tax projected − withheld so far) ÷ months left after the last salary month.
  function withholdingPlan(st, year) {
    const raw = taxIncome(st, year);
    const ms = Object.keys(raw.months).map(Number);
    if (!ms.length) return null;
    const last = Math.max.apply(null, ms), left = 12 - last;
    const full = computeTax(st, year, { project: true });
    const soFar = raw.wht / 100;
    const whtMonths = Object.keys(raw.whtM).length;
    const avg = whtMonths ? soFar / whtMonths : 0;
    const need = Math.max(0, full.tax - soFar);
    const perMonth = left > 0 ? Math.round(need / left * 100) / 100 : 0;
    const dueIfSame = Math.round((full.tax - soFar - avg * left) * 100) / 100;
    return { year, last, left, tax: full.tax, soFar, avg: Math.round(avg * 100) / 100, need, perMonth,
      extra: Math.max(0, Math.round((perMonth - avg) * 100) / 100), dueIfSame, dueNow: Math.round((full.tax - soFar) * 100) / 100 };
  }

  // ---------- learning / guessing ----------
  const norm = (s) => (s || '').trim().toLowerCase();
  function learn(st, kind, name, f) {
    const k = norm(name); if (!k || kind === 'tr') return;
    const prev = st.learn[k] || { n: 0 };
    const cat = kind === 'exp' ? ((f.splits && f.splits.length) ? null : f.cat) : f.cat;
    st.learn[k] = { name: name.trim(), kind: kind, cat: cat || prev.cat || null, acc: f.acc, amount: f.amount, n: prev.n + 1, last: Date.now(), hour: new Date().getHours() };
  }
  function suggest(st, q, kind) {
    q = norm(q); if (!q) return [];
    const hr = new Date().getHours();
    return Object.keys(st.learn).map((k) => st.learn[k])
      .filter((x) => norm(x.name).indexOf(q) >= 0 && norm(x.name) !== q && (!kind || kind === 'tr' || x.kind === kind || true))
      .map((x) => Object.assign({ score: x.n * 10 + (Math.abs((x.hour || 0) - hr) <= 2 ? 5 : 0) + (norm(x.name).indexOf(q) === 0 ? 3 : 0) }, x))
      .sort((a, b) => b.score - a.score).slice(0, 4);
  }
  function guess(st, q, kind) {
    q = norm(q); if (!q || kind === 'tr') return null;
    const hit = st.learn[q];
    if (hit && hit.kind === kind && hit.cat && acct(st, hit.cat) && !acct(st, hit.cat).hidden) return { cat: hit.cat, acc: hit.acc, src: 'history' };
    if (q.length >= 2) {
      const pre = Object.keys(st.learn).map((k) => st.learn[k]).filter((x) => x.kind === kind && x.cat && norm(x.name).indexOf(q) === 0).sort((a, b) => b.n - a.n)[0];
      if (pre) return { cat: pre.cat, acc: pre.acc, src: 'history' };
    }
    if (kind === 'exp') {
      const a = st.accounts.find((x) => x.g === 5 && !x.hidden && x.kw && new RegExp(x.kw, 'i').test(q));
      if (a) return { cat: a.code, acc: null, src: 'keyword' };
    }
    return null;
  }

  // ---------- duplicates ----------
  function findDuplicate(st, kind, f, editId) {
    const win = (st.settings.dupMinutes || 10) * 60000, now = Date.now(), name = norm(f.name);
    if (!name) return null;
    return live(st).filter((t) => t.id !== editId && t.kind === kind && t.date === f.date && norm(t.name) === name &&
      txnTotal(t) === (kind === 'inc' ? f.amount : f.amount) && t.form && (t.form.acc || t.form.from) === (f.acc || f.from) &&
      now - (t.edited || t.ts) < win).sort((a, b) => b.ts - a.ts)[0] || null;
  }

  // social security employee share: 5% of wage, wage floor 1,650, monthly cap = yearly cap / 12 (satang)
  function ssAuto(wage, year) {
    if (!(wage > 0)) return 0;
    const cap = Math.round(rulesFor(Number(year) + 543).ssCap * 100 / 12);
    return Math.min(cap, Math.round(Math.max(wage, 165000) * 0.05));
  }
  // ---------- assets (things you own: gold, funds, phone, car) ----------
  // An asset is a g1 account with hold:true and meta a.asset = {type:'invest'|'item', life (months, items only)}
  // Every asset txn carries form.asset = code and form.aop = 'buy'|'reval'|'dep'|'sell'
  const ASSET_TYPES = { invest: 'ลงทุน (มูลค่าขึ้นลง)', item: 'ของใช้ (เสื่อมค่า)' };
  function saveAsset(st, code, name, meta) {
    let a = code && acct(st, code);
    if (!a) { a = { code: nextCode(st, 1), name: name, g: 1, hold: true, hidden: false }; st.accounts.push(a); }
    a.name = name; a.hold = true; a.asset = clone(meta);
    return a;
  }
  const aTx = (st, code, op) => live(st).filter((t) => t.form && t.form.asset === code && (!op || t.form.aop === op));
  function assetInfo(st, code, asOf) {
    const a = acct(st, code), val = balance(st, code, null, asOf);
    const all = aTx(st, code).filter((t) => t.date <= asOf).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.ts - y.ts));
    const lastSell = all.filter((t) => t.form.aop === 'sell').map((t) => t.date).pop() || '';
    const buys = all.filter((t) => t.form.aop === 'buy' && t.date >= lastSell);
    // an opening buy (owned before the start date) carries origCost/origDate; its earlier wear is already netted into amount
    const cost = buys.reduce((s, t) => s + (t.form.origCost || t.form.amount), 0);
    const first = buys.length ? buys.map((t) => t.form.origDate || t.date).sort()[0] : null;
    const prior = buys.reduce((s, t) => s + (t.form.origCost ? t.form.origCost - t.form.amount : 0), 0);
    const dep = prior + all.filter((t) => t.form.aop === 'dep' && t.date >= lastSell).reduce((s, t) => s + t.form.amount, 0);
    return Object.assign({ code: code, name: a.name, val: val, cost: cost, first: first, dep: dep, sold: !!lastSell && val === 0 }, a.asset);
  }
  function assets(st, asOf) { return st.accounts.filter((a) => a.g === 1 && a.asset && !a.hidden).map((a) => assetInfo(st, a.code, asOf)); }
  function assetBuy(st, o) { return saveTxn(st, 'tr', { date: o.date, name: o.name || ('ซื้อ ' + accName(st, o.asset)), from: o.from, to: o.asset, amount: o.amount, asset: o.asset, aop: 'buy' }); }
  // asset owned before the start date: one entry on the start date at its worn value (cost minus wear so far)
  function assetOpening(st, o) {
    const sd = st.settings.startDate, a = acct(st, o.asset), life = (a.asset || {}).life || 0;
    let nbv = o.cost;
    if (a.asset && a.asset.type === 'item' && life > 0) {
      const per = Math.round(o.cost / life); let ym = o.date.slice(0, 7), n = 0;
      while (ym < sd.slice(0, 7)) { n++; ym = shiftMonth(ym, 1); }
      nbv = Math.max(0, o.cost - per * n);
    }
    return saveTxn(st, 'tr', { date: sd, name: 'ยอดยกมา ' + a.name, from: '3101', to: o.asset, amount: nbv, asset: o.asset, aop: 'buy', origCost: o.cost, origDate: o.date });
  }
  // when a purchase is deleted and nothing else bought remains, its depreciation goes too
  function assetCleanup(st, code) {
    if (aTx(st, code, 'buy').length) return 0;
    let n = 0; aTx(st, code, 'dep').forEach((t) => { voidTxn(st, t.id); n++; }); return n;
  }
  // set market value: gain -> income 4390, loss -> expense 5185
  function assetReval(st, o) {
    const diff = o.value - balance(st, o.asset, null, o.date), nm = 'ปรับมูลค่า ' + accName(st, o.asset);
    if (!diff) return null;
    if (diff > 0) return saveTxn(st, 'inc', { date: o.date, name: nm, cat: '4390', acc: o.asset, amount: diff, wht: 0, ss: 0, asset: o.asset, aop: 'reval' });
    return saveTxn(st, 'exp', { date: o.date, name: nm, cat: '5185', acc: o.asset, amount: -diff, asset: o.asset, aop: 'reval' });
  }
  // straight-line depreciation for items: one entry per finished month, dated month end
  function depDue(st, code, asOf) {
    const i = assetInfo(st, code, asOf); if (i.type !== 'item' || !i.first || !(i.life > 0) || i.val <= 0) return [];
    const per = Math.round(i.cost / i.life), done = aTx(st, code, 'dep').map((t) => t.date.slice(0, 7));
    // never post depreciation before the app's start date (older wear belongs in the starting value)
    const sd = (st.settings.startDate || '').slice(0, 7), out = []; let ym = i.first.slice(0, 7) < sd ? sd : i.first.slice(0, 7), left = i.val;
    while (true) {
      const end = monthEnd(ym); if (end > asOf || left <= 0) break;
      if (done.indexOf(ym) < 0) { const amt = Math.min(per, left); out.push({ date: end, amount: amt }); left -= amt; }
      ym = shiftMonth(ym, 1);
    }
    return out;
  }
  function assetDep(st, code, asOf) {
    return depDue(st, code, asOf).map((d) => saveTxn(st, 'exp', { date: d.date, name: 'ค่าเสื่อม ' + accName(st, code), cat: '5186', acc: code, amount: d.amount, asset: code, aop: 'dep' }));
  }
  // sell everything: book value moves to `to`, difference is gain/loss
  function assetSell(st, o) {
    const book = balance(st, o.asset, null, o.date), nm = 'ขาย ' + accName(st, o.asset), out = [];
    const tr = Math.min(book, o.price);
    if (tr > 0) out.push(saveTxn(st, 'tr', { date: o.date, name: nm, from: o.asset, to: o.to, amount: tr, asset: o.asset, aop: 'sell' }));
    if (o.price > book) out.push(saveTxn(st, 'inc', { date: o.date, name: nm + ' (กำไร)', cat: '4390', acc: o.to, amount: o.price - book, wht: 0, ss: 0, asset: o.asset, aop: 'sell' }));
    if (o.price < book) out.push(saveTxn(st, 'exp', { date: o.date, name: nm + ' (ขาดทุน)', cat: '5185', acc: o.asset, amount: book - o.price, asset: o.asset, aop: 'sell' }));
    return out;
  }
  // ---------- debts ----------
  // A debt is a liability account (g 2) carrying meta a.debt = {type:'loan'|'later', limit, rate, due, min} (money in satang, rate %/yr)
  const DEBT_TYPES = { loan: 'สินเชื่อเงินสด', later: 'จ่ายทีหลัง / บัตร' };
  function debts(st, asOf) {
    return st.accounts.filter((a) => a.g === 2 && a.debt && !a.hidden)
      .map((a) => Object.assign({ code: a.code, name: a.name, bal: balance(st, a.code, null, asOf) }, a.debt));
  }
  function balExcl(st, code, asOf, exclId) {
    let v = 0;
    live(st).forEach((t) => { if (t.id !== exclId && t.date <= asOf) t.lines.forEach((l) => { if (l.a === code) v += l.cr - l.dr; }); });
    return v;
  }
  function lastPayDate(st, code, before, exclId) {
    let last = null;
    live(st).forEach((t) => { if (t.id !== exclId && t.kind !== 'ob' && t.date <= before && t.lines.some((l) => l.a === code && l.dr > 0) && (!last || t.date > last)) last = t.date; });
    return last;
  }
  const estInterest = (bal, rate, days) => Math.max(0, Math.round(bal * (rate || 0) / 100 * days / 365));
  // o: {date, debt, acc, amount, after (satang|null)}; returns {before, principal, interest, est, err}
  function debtSplit(st, o, exclId) {
    const before = balExcl(st, o.debt, o.date, exclId), d = (acct(st, o.debt) || {}).debt || {};
    let interest, est = false;
    if (o.interest != null && o.interest !== '') {
      if (o.interest > o.amount) return { before, err: 'ดอกเบี้ยมากกว่ายอดที่จ่าย' };
      interest = o.interest;
    } else if (o.after != null && o.after !== '') {
      interest = o.amount - (before - o.after);
      if (o.after > before) return { before, err: 'ยอดหนี้หลังจ่ายมากกว่ายอดก่อนจ่าย' };
      if (interest < 0) return { before, err: 'ยอดหนี้หลังจ่ายน้อยเกินไป (ลดลงมากกว่าที่จ่าย)' };
    } else {
      const lp = lastPayDate(st, o.debt, o.date, exclId);
      // one billing cycle at most: a longer gap usually means a payment wasn't recorded, not extra interest
      const days = lp ? Math.min(31, Math.max(1, Math.round((new Date(o.date) - new Date(lp)) / 864e5))) : 30;
      interest = Math.min(o.amount, estInterest(before, d.rate, days)); est = true;
    }
    const principal = Math.min(before > 0 ? before : o.amount, o.amount - interest);
    return { before, principal, interest: o.amount - principal, est };
  }
  function debtPayForm(st, o, exclId) {
    const r = debtSplit(st, o, exclId);
    if (r.err) throw new Error(r.err);
    const splits = [];
    if (r.principal > 0) splits.push({ cat: o.debt, amount: r.principal });
    if (r.interest > 0) splits.push({ cat: '5180', amount: r.interest });
    return { date: o.date, name: o.name || ('ชำระ ' + accName(st, o.debt)), acc: o.acc, amount: o.amount, splits, debt: o.debt, after: o.after == null || o.after === '' ? null : o.after, interestIn: o.interest == null || o.interest === '' ? null : o.interest };
  }
  function obInfo(st) { const t = st.txns.find((x) => x.kind === 'ob' && !x.void); return { date: t ? t.date : st.settings.startDate, bal: t ? clone(t.form.bal) : {} }; }
  // create (code null) or update a debt; start = balance at opening date
  function saveDebt(st, code, name, meta, start) {
    let a = code && acct(st, code);
    if (!a) { a = { code: nextCode(st, 2), name: name, g: 2, hidden: false }; st.accounts.push(a); }
    a.name = name; a.debt = clone(meta);
    if (start != null) { const o = obInfo(st); if (start) o.bal[a.code] = start; else delete o.bal[a.code]; setOpening(st, o.date, o.bal); }
    return a;
  }
  // monthly simulation. list: [{name, bal, rate, min}] (satang). method 'rate' | 'small'
  function payoff(list, monthly, method) {
    const ds = list.filter((d) => d.bal > 0).map((d) => ({ name: d.name, code: d.code, bal: d.bal, rate: d.rate || 0, min: d.min || 0, done: null }));
    let month = 0, interest = 0, first = null;
    const pick = method === 'small' ? (a, b) => a.bal - b.bal || b.rate - a.rate : (a, b) => b.rate - a.rate || a.bal - b.bal;
    while (ds.some((d) => d.bal > 0) && month < 600) {
      month++;
      ds.forEach((d) => { if (d.bal > 0) { const i = Math.round(d.bal * d.rate / 1200); d.bal += i; interest += i; } });
      let budget = monthly;
      ds.forEach((d) => { if (d.bal > 0) { const p = Math.min(d.bal, d.min, budget); d.bal -= p; budget -= p; } });
      const order = ds.filter((d) => d.bal > 0).sort(pick);
      if (month === 1) first = order[0] ? order[0].name : null;
      for (let k = 0; k < order.length && budget > 0; k++) { const p = Math.min(order[k].bal, budget); order[k].bal -= p; budget -= p; }
      ds.forEach((d) => { if (d.bal <= 0 && !d.done) { d.bal = 0; d.done = month; } });
    }
    const ok = !ds.some((d) => d.bal > 0);
    return { months: ok ? month : null, interest: interest, first: first, order: ds.slice().sort((a, b) => (a.done || 1e9) - (b.done || 1e9)) };
  }

  // ---------- backup ----------
  function exportData(st) { return JSON.stringify({ app: 'Cashfull', exported: new Date().toISOString(), data: st }, null, 1); }
  function importData(text) {
    const o = JSON.parse(text);
    const d = o && o.app === 'Cashfull' ? o.data : o;
    if (!d || !Array.isArray(d.accounts) || !Array.isArray(d.txns)) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของ Cashfull');
    d.txns.forEach((t) => { if (!t.void && !isBalanced(t.lines)) throw new Error('พบรายการไม่สมดุล: ' + t.no); });
    d.settings = Object.assign(newState().settings, d.settings || {});
    d.counters = d.counters || {}; d.learn = d.learn || {};
    migrate(d);
    // make sure system accounts exist
    DEFAULT_ACCOUNTS.filter((a) => a.sys).forEach((a) => { if (!d.accounts.find((x) => x.code === a.code)) d.accounts.push(Object.assign({ hidden: false }, a)); });
    return d;
  }

  // upgrade older data: split utilities into 3 categories
  function migrate(d) {
    d.settings = d.settings || {};
    if (!(d.settings.mig >= 1)) migrate1(d);
    if (!(d.settings.mig >= 2)) {
      d.settings.mig = 2;
      ['4103', '1150'].forEach((c) => {
        const def = DEFAULT_ACCOUNTS.find((x) => x.code === c);
        if (d.accounts.some((x) => x.name === def.name)) return;
        const code = d.accounts.some((x) => x.code === c) ? nextCode(d, def.g) : c;
        d.accounts.push(Object.assign({ hidden: false }, def, { code: code }));
      });
    }
  }
  function migrate1(d) {
    d.settings.mig = 1;
    const a = d.accounts.find((x) => x.code === '5104');
    if (a && a.name === 'ค่าน้ำ ค่าไฟ ค่าเน็ต') { const def = DEFAULT_ACCOUNTS.find((x) => x.code === '5104'); a.name = def.name; a.kw = def.kw; }
    ['5111', '5112'].forEach((c) => {
      const def = DEFAULT_ACCOUNTS.find((x) => x.code === c);
      if (d.accounts.some((x) => x.name === def.name)) return;
      const code = d.accounts.some((x) => x.code === c) ? nextCode(d, 5) : c;
      d.accounts.push(Object.assign({ hidden: false }, def, { code: code }));
    });
  }
  // change an account's code everywhere. swap=true exchanges codes with the account already using `nw`
  function checkCode(st, old, nw) {
    const a = acct(st, old); if (!a) return 'ไม่พบบัญชี';
    if (!/^[1-5]\d{3,5}$/.test(nw)) return 'เลขที่บัญชีต้องเป็นตัวเลข 4–6 หลัก';
    if (nw[0] !== String(a.g)) return 'เลขที่ต้องขึ้นต้นด้วย ' + a.g + ' (' + GROUPS[a.g - 1].name + ')';
    if (nw === '3190') return 'เลขนี้สงวนไว้ใช้ในงบทดลอง';
    const b = acct(st, nw);
    if (b && b.code !== old && b.sys) return 'เลขนี้เป็นของบัญชีระบบ "' + b.name + '"';
    return null;
  }
  function recode(st, old, nw, swap) {
    if (old === nw) return;
    const err = checkCode(st, old, nw); if (err) throw new Error(err);
    if (acct(st, old).sys) throw new Error('บัญชีระบบเปลี่ยนเลขที่ไม่ได้');
    const other = acct(st, nw);
    if (other && !swap) throw new Error('เลขนี้มีบัญชี "' + other.name + '" ใช้อยู่');
    const map = {}; map[old] = nw; if (other) map[nw] = old;
    const f = (c) => (c != null && map[c] != null ? map[c] : c);
    st.accounts.forEach((a) => { a.code = f(a.code); });
    st.txns.forEach((t) => {
      t.lines.forEach((l) => { l.a = f(l.a); });
      const fm = t.form; if (!fm) return;
      ['cat', 'acc', 'from', 'to', 'debt', 'otCat', 'asset'].forEach((k) => { if (fm[k] != null) fm[k] = f(fm[k]); });
      if (fm.splits) fm.splits.forEach((x) => { x.cat = f(x.cat); });
      if (fm.deds) fm.deds.forEach((x) => { x.a = f(x.a); });
      if (fm.bal) { const nb = {}; Object.keys(fm.bal).forEach((k) => { nb[f(k)] = fm.bal[k]; }); t.form.bal = nb; }
    });
    Object.keys(st.learn || {}).forEach((k) => { const x = st.learn[k]; x.cat = f(x.cat); x.acc = f(x.acc); });
    const last = (st.settings || {}).last || {};
    Object.keys(last).forEach((k) => { const x = last[k] || {}; ['cat', 'acc', 'from', 'to'].forEach((q) => { if (x[q] != null) x[q] = f(x[q]); }); });
  }
  // worksheet-style trial balance: opening, period Dr/Cr, closing (amounts dr-positive)
  function trialSheet(st, from, to) {
    const prev = from ? addDays(from, -1) : null, rows = [];
    const T = { obDr: 0, obCr: 0, dr: 0, cr: 0, cbDr: 0, cbCr: 0 };
    const mov = {};
    live(st).forEach((t) => { if (inRange(t.date, from, to)) t.lines.forEach((l) => { const x = mov[l.a] || (mov[l.a] = { dr: 0, cr: 0 }); x.dr += l.dr; x.cr += l.cr; }); });
    const push = (r) => {
      r.cb = r.ob + r.dr - r.cr;
      if (!r.ob && !r.dr && !r.cr) return;
      if (r.ob > 0) T.obDr += r.ob; else T.obCr -= r.ob;
      if (r.cb > 0) T.cbDr += r.cb; else T.cbCr -= r.cb;
      T.dr += r.dr; T.cr += r.cr; rows.push(r);
    };
    let re = 0;
    if (prev) st.accounts.forEach((a) => { if (a.g >= 4) re += rawBal(st, a.code, null, prev); });
    st.accounts.slice().sort((a, b) => a.code.localeCompare(b.code)).forEach((a) => {
      if (a.g >= 4 && re && !rows.some((r) => r.code === '3190')) push({ code: '3190', name: re > 0 ? 'ค่าใช้จ่ายสูงกว่ารายได้สะสม' : 'รายได้สูงกว่าค่าใช้จ่ายสะสม', g: 3, ob: re, dr: 0, cr: 0 });
      const mv = mov[a.code] || { dr: 0, cr: 0 };
      push({ code: a.code, name: a.name, g: a.g, ob: a.g <= 3 && prev ? rawBal(st, a.code, null, prev) : 0, dr: mv.dr, cr: mv.cr });
    });
    T.ok = T.obDr === T.obCr && T.dr === T.cr && T.cbDr === T.cbCr;
    return { rows: rows, t: T };
  }

  // ---------- utils ----------
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  const api = {
    toSatang, fmt, today, iso, addDays, monthStart, monthEnd, shiftMonth, thDate, thMonth, TH_M, TH_MF,
    GROUPS, DEFAULT_ACCOUNTS, TAX_TYPES, rulesFor, newState, acct, accName, groupOf, nextCode,
    ASSET_TYPES, saveAsset, assetOpening, assetCleanup, assets, assetInfo, assetBuy, assetReval, depDue, assetDep, assetSell, ssAuto, trialSheet, migrate, checkCode, recode, DEBT_TYPES, debts, debtSplit, debtPayForm, saveDebt, payoff, obInfo, PREFIX, voucherKey, buildLines, isBalanced, txnTotal, saveTxn, voidTxn, setOpening, openingOf,
    live, balance, rawBal, journal, ledger, trialBalance, balanceSheet, periodTotals, expenseByCat, flow,
    computeTax, bracketTax, withholdingPlan, taxMonths, suggest, guess, findDuplicate, exportData, importData, clone, validateForm
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CF = api;
})(typeof window !== 'undefined' ? window : globalThis);
