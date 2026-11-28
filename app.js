/* Cashfull UI */
(function () {
  'use strict';
  const C = window.CF;
  const $ = (s, r) => (r || document).querySelector(s);
  const S = C.toSatang;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VERSION = '1.0.1';

  let ST = null;            // persisted data
  const today = C.today();
  const U = {               // UI state (not persisted)
    screen: 'home', prev: 'home', accTab: 'journal', month: today.slice(0, 7), hide: false,
    rg: '7', ct: 'bar', from: today.slice(0, 7) + '-01', to: today, ledgerAcc: '1101', bsDate: today,
    listFrom: today.slice(0, 7) + '-01', listTo: today, listCat: '',
    taxYear: Number(today.slice(0, 4)), taxProject: true,
    open: { ob: false, coa: false }
  };
  let E = null;             // entry form

  // ---------- persistence ----------
  let saving = Promise.resolve();
  function persist() {
    saving = saving.then(() => Store.save(ST)).catch(() => toast('บันทึกลงเครื่องไม่สำเร็จ ลองสำรองข้อมูลไว้ก่อน'));
    return saving;
  }

  // ---------- helpers ----------
  const m = (sat, o) => (U.hide ? '••••' : C.fmt(sat, o));
  const mb = (baht) => (U.hide ? '••••' : Number(baht).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const accts = (pred) => ST.accounts.filter((a) => !a.hidden && pred(a)).sort((a, b) => a.code.localeCompare(b.code));
  const payAccts = () => accts((a) => (a.g === 1 && a.sys !== 'wht') || a.g === 2);
  const cashAccts = () => accts((a) => a.g === 1 && a.sys !== 'wht');
  const expCats = () => accts((a) => a.g === 5 && a.sys !== 'pit');
  const incCats = () => accts((a) => a.g === 4);
  const opts = (list, sel) => list.map((a) => `<option value="${a.code}"${a.code === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
  const field = (label, inner) => `<label class="field">${label}${inner}</label>`;
  const dateIn = (name, val) => `<input type="date" class="input" data-in="${name}" value="${val || ''}">`;

  let toastT = null;
  function toast(t) {
    const el = $('#toast'); el.textContent = t; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2200);
  }
  const vib = (n) => { try { navigator.vibrate && navigator.vibrate(n); } catch (_) {} };

  function sheet(html) {
    const w = $('#sheet'); w.querySelector('.sheet').innerHTML = '<div class="grab"></div>' + html; w.hidden = false;
  }
  function closeSheet() { const w = $('#sheet'); w.hidden = true; w.style.zIndex = ''; }

  // ---------- render ----------
  function render() {
    const v = $('#view');
    const fn = SCREENS[U.screen] || SCREENS.home;
    v.innerHTML = fn();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.to === U.screen));
    if (U.screen === 'entry') entryRefresh();
  }
  function go(s) {
    if (s !== 'entry') E = null;
    if (s !== U.screen) { U.prev = U.screen === 'entry' ? U.prev : U.screen; U.screen = s; }
    render(); $('#view').scrollTop = 0;
  }

  // ---------- charts ----------
  function weekBuckets(ym) {
    const end = C.monthEnd(ym), last = Number(end.slice(8)), out = [];
    for (let d = 1; d <= last; d += 7) {
      const e = Math.min(d + 6, last);
      out.push({ label: d + '–' + e, from: ym + '-' + String(d).padStart(2, '0'), to: ym + '-' + String(e).padStart(2, '0') });
    }
    return out;
  }
  function flowData() {
    const endOfView = C.monthEnd(U.month) < today ? C.monthEnd(U.month) : today;
    if (U.rg === '7') {
      const b = []; for (let i = 6; i >= 0; i--) { const d = C.addDays(endOfView, -i); b.push({ label: String(Number(d.slice(8))), from: d, to: d }); }
      return { title: C.thDate(b[0].from) + ' – ' + C.thDate(b[6].from), rows: C.flow(ST, b) };
    }
    const ym = U.rg === 'this' ? U.month : C.shiftMonth(U.month, -1);
    return { title: C.thMonth(ym) + ' (รายสัปดาห์)', rows: C.flow(ST, weekBuckets(ym)) };
  }
  function chartSVG(rows, type) {
    const W = 320, H = 126, top = 6, base = 104, ph = base - top, n = rows.length, cw = W / n;
    const mx = Math.max(1, ...rows.map((r) => Math.max(r.inc, r.exp)));
    const y = (v) => base - Math.max(0, v) / mx * ph;
    let g = '';
    [0.33, 0.66].forEach((f) => { g += `<line x1="0" x2="${W}" y1="${base - ph * f}" y2="${base - ph * f}" stroke="#22262E"/>`; });
    g += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#2E333D"/>`;
    if (type === 'line') {
      const pts = (k) => rows.map((r, i) => `${(i + 0.5) * cw},${y(r[k]).toFixed(1)}`).join(' ');
      g += `<polyline points="${pts('inc')}" fill="none" stroke="#0E9F6E" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      g += `<polyline points="${pts('exp')}" fill="none" stroke="#E5534B" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      rows.forEach((r, i) => {
        g += `<circle cx="${(i + 0.5) * cw}" cy="${y(r.inc)}" r="3.2" fill="#0E9F6E"/><circle cx="${(i + 0.5) * cw}" cy="${y(r.exp)}" r="3.2" fill="#E5534B"/>`;
      });
    } else {
      const bw = Math.min(14, cw * 0.32);
      rows.forEach((r, i) => {
        const cx = (i + 0.5) * cw;
        const hi = r.inc > 0 ? Math.max(2, base - y(r.inc)) : 0, he = r.exp > 0 ? Math.max(2, base - y(r.exp)) : 0;
        if (hi) g += `<rect x="${cx - bw - 1}" y="${base - hi}" width="${bw}" height="${hi}" rx="2.5" fill="#0E9F6E"/>`;
        if (he) g += `<rect x="${cx + 1}" y="${base - he}" width="${bw}" height="${he}" rx="2.5" fill="#E5534B"/>`;
      });
    }
    rows.forEach((r, i) => { g += `<text x="${(i + 0.5) * cw}" y="${H - 6}" text-anchor="middle">${esc(r.label)}</text>`; });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟเงินเข้าและเงินออก">${g}</svg>`;
  }
  const PALETTE = ['#3DD598', '#5B82FF', '#E8833A', '#C2AEFF', '#6B7280'];
  function donut(cats) {
    const top = cats.slice(0, 4), rest = cats.slice(4).reduce((s, c) => s + c.v, 0);
    const items = top.concat(rest ? [{ name: 'อื่น ๆ', v: rest }] : []);
    const tot = items.reduce((s, c) => s + c.v, 0), Cc = 2 * Math.PI * 40;
    let off = 0, arcs = '';
    items.forEach((c, i) => {
      const len = c.v / tot * Cc, gap = items.length > 1 ? Math.min(1.2, len / 3) : 0;
      arcs += `<circle cx="50" cy="50" r="40" fill="none" stroke="${PALETTE[i]}" stroke-width="14" stroke-dasharray="${(len - gap).toFixed(2)} ${Cc.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += len;
    });
    const leg = items.map((c, i) => `<div class="leg-item"><span class="sw" style="background:${PALETTE[i]};width:10px;height:10px;border-radius:3px"></span><span class="nm">${esc(c.name)}</span><span class="n muted">${Math.round(c.v / tot * 100)}%</span></div>`).join('');
    return `<div class="donut-row"><div class="donut-wrap"><svg width="100" height="100" viewBox="0 0 100 100" style="transform:rotate(-90deg)" aria-hidden="true">${arcs}</svg>
      <div class="donut-mid"><span class="xs muted">รวม</span><span class="n" style="font-size:15px;font-weight:600">${m(tot)}</span></div></div>
      <div class="col" style="flex:1;min-width:0;gap:7px">${leg}</div></div>`;
  }
  const LOGO = `<svg width="28" height="28" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)" fill="none" stroke-width="13"><circle cx="50" cy="50" r="32" stroke="#3DD598" stroke-dasharray="86 201"/><circle cx="50" cy="50" r="32" stroke="#5B82FF" stroke-dasharray="54 201" stroke-dashoffset="-91"/><circle cx="50" cy="50" r="32" stroke="#E8833A" stroke-dasharray="46 201" stroke-dashoffset="-150"/></g><path d="M39 50l8 8 15-15" stroke="#ECEEF2" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
  const EYE = `<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/>${'<circle cx="12" cy="12" r="3"/>'}</svg>`;
  const EYE_OFF = `<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.1 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.8 0 3.3-.5 4.6-1.2"/></svg>`;

  // ---------- screens ----------
  const SCREENS = {};

  SCREENS.home = function () {
    const ms = U.month + '-01', me = C.monthEnd(U.month);
    const pt = C.periodTotals(ST, ms, me);
    const fd = flowData();
    const cats = C.expenseByCat(ST, ms, me);
    const fresh = !C.live(ST).length;
    const lb = ST.settings.lastBackup;
    const needBackup = !fresh && (!lb || (Date.now() - lb) > 30 * 864e5);
    const yr = Number(today.slice(0, 4));
    const tx = C.computeTax(ST, yr, { project: true });
    let taxLine;
    if (!tx.income) taxLine = 'ยังไม่มีเงินได้ที่ต้องเสียภาษี';
    else if (tx.due > 0) taxLine = `ต้องจ่ายเพิ่ม <span class="n">${mb(tx.due)}</span> บาท`;
    else if (tx.due < 0) taxLine = `ได้คืน <span class="n">${mb(-tx.due)}</span> บาท`;
    else taxLine = 'ภาษีพอดีกับที่ถูกหักไว้';
    return `<div class="page">
      <div class="row sb"><div class="row">${LOGO}<span class="brand">Cashfull</span></div>
        <button class="iconbtn" data-act="hide" aria-label="ซ่อนหรือแสดงตัวเลข">${U.hide ? EYE_OFF : EYE}</button></div>
      ${needBackup ? `<button class="banner" data-act="backup"><span>ยังไม่ได้สำรองข้อมูล${lb ? 'มากกว่า 30 วัน' : ''} แตะเพื่อสำรองตอนนี้</span><span>›</span></button>` : ''}
      ${fresh ? `<div class="card col"><div style="font-weight:600">เริ่มต้นใช้ Cashfull</div>
        <div class="small muted" style="line-height:1.6">1. ตั้งยอดยกมา: ใส่เงินที่มีอยู่ตอนนี้ในแต่ละบัญชี<br>2. กดปุ่ม + เพื่อบันทึกรายการแรก (กดค้างเพื่อเลือกรายรับหรือโอน)</div>
        <button class="btn primary" data-act="goOpening">ตั้งยอดยกมา</button></div>` : ''}
      <div class="monthbar"><button data-act="month" data-k="-1" aria-label="เดือนก่อน">‹</button><span>${C.thMonth(U.month)}</span><button data-act="month" data-k="1" aria-label="เดือนถัดไป">›</button></div>
      <div class="grid2" style="gap:8px">
        <div class="stat"><div class="k">รายรับเดือนนี้</div><div class="v n pos">${m(pt.inc)}</div></div>
        <div class="stat"><div class="k">รายจ่ายเดือนนี้</div><div class="v n neg">${m(pt.exp)}</div></div>
      </div>
      <div class="card col" style="gap:8px">
        <div class="row sb"><div class="col" style="gap:0"><span style="font-size:13px;font-weight:500">กระแสเงิน</span><span class="xs muted">${fd.title}</span></div>
          <div class="seg" style="grid-template-columns:repeat(2,34px);padding:2px;border-radius:10px">
            <button class="${U.ct === 'bar' ? 'on' : ''}" style="height:30px;border-radius:8px" data-act="ct" data-k="bar" aria-label="กราฟแท่ง"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 20V11M12 20V5M18 20v-6"/></svg></button>
            <button class="${U.ct === 'line' ? 'on' : ''}" style="height:30px;border-radius:8px" data-act="ct" data-k="line" aria-label="กราฟเส้น"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/></svg></button>
          </div></div>
        <div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          ${[['7', '7 วัน'], ['this', 'เดือนนี้'], ['last', 'เดือนก่อน']].map(([k, t]) => `<button class="${U.rg === k ? 'on' : ''}" data-act="rg" data-k="${k}">${t}</button>`).join('')}
        </div>
        <div class="legend"><span><i class="sw" style="background:#0E9F6E"></i>เงินเข้า <b class="n pos" style="font-weight:500">${m(fd.rows.reduce((s, r) => s + r.inc, 0))}</b></span>
          <span><i class="sw" style="background:#E5534B"></i>เงินออก <b class="n neg" style="font-weight:500">${m(fd.rows.reduce((s, r) => s + r.exp, 0))}</b></span></div>
        ${chartSVG(fd.rows, U.ct)}
      </div>
      <div class="card col" style="gap:10px">
        <div class="row sb"><span style="font-size:13px;font-weight:500">รายจ่ายตามหมวด</span><span class="small muted">เหลือเก็บ <span class="n ${pt.net >= 0 ? 'pos' : 'neg'}">${m(pt.net)}</span></span></div>
        ${cats.length ? donut(cats) : '<div class="empty" style="padding:12px">ยังไม่มีรายจ่ายในเดือนนี้</div>'}
      </div>
      <button class="taxcard" data-act="goTax"><div><div class="small">ภาษีปี ${yr + 543} (ประมาณการ)</div><div style="font-size:15px;font-weight:600">${taxLine}</div></div><span class="small">ดูภาษี ›</span></button>
    </div>`;
  };

  function txLabel(t) {
    const cats = t.lines.filter((l) => { const g = C.groupOf(ST, l.a); return t.kind === 'exp' ? g === 5 && l.dr > 0 : t.kind === 'inc' ? g === 4 : false; }).map((l) => C.accName(ST, l.a));
    if (t.kind === 'exp') return cats.join(', ') + ' · ' + C.accName(ST, t.form.acc);
    if (t.kind === 'inc') return cats.join(', ') + ' · ' + C.accName(ST, t.form.acc);
    if (t.kind === 'tr') return C.accName(ST, t.form.from) + ' → ' + C.accName(ST, t.form.to);
    return 'ยอดยกมา';
  }
  function txAmt(t) {
    const tot = t.kind === 'inc' ? t.form.amount : C.txnTotal(t);
    if (t.kind === 'exp') return `<span class="n neg">−${m(tot)}</span>`;
    if (t.kind === 'inc') return `<span class="n pos">+${m(tot)}</span>`;
    return `<span class="n tr">${m(tot)}</span>`;
  }

  SCREENS.list = function () {
    let rows = C.live(ST).filter((t) => t.kind !== 'ob' && t.date >= U.listFrom && t.date <= U.listTo);
    if (U.listCat) rows = rows.filter((t) => t.lines.some((l) => l.a === U.listCat));
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts));
    let html = '', cur = '';
    rows.forEach((t) => {
      if (t.date !== cur) { cur = t.date; html += `<div class="xs muted" style="padding:12px 0 2px">${C.thDate(t.date, true)}</div>`; }
      html += `<button class="list-row" data-act="detail" data-id="${t.id}"><div style="flex:1;min-width:0"><div style="font-size:14px">${esc(t.name)}</div><div class="xs muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(txLabel(t))}</div></div><div style="font-size:14px;font-weight:500">${txAmt(t)}</div></button>`;
    });
    const catOpts = '<option value="">ทุกหมวด</option>' + opts(accts((a) => a.g >= 4), U.listCat);
    return `<div class="page"><div class="h1">รายการ</div>
      <div class="grid2">${field('ตั้งแต่วันที่', dateIn('listFrom', U.listFrom))}${field('ถึงวันที่', dateIn('listTo', U.listTo))}</div>
      ${field('หมวด', `<select class="select" data-in="listCat">${catOpts}</select>`)}
      <div class="small muted">${rows.length} รายการ · แตะรายการเพื่อดูรายละเอียด แก้ไข หรือลบ</div>
      <div class="card flush">${html || '<div class="empty">ไม่มีรายการในช่วงนี้</div>'}</div></div>`;
  };

  // ----- entry -----
  function lastAcc(kind, key, fallback) { const v = ((ST.settings.last || {})[kind] || {})[key]; return v && C.acct(ST, v) && !C.acct(ST, v).hidden ? v : fallback; }
  function newEntry(kind) {
    const ex = expCats()[0], ic = incCats()[0];
    E = {
      kind: kind, editId: null, date: today, name: '', amount: '0',
      cat: kind === 'exp' ? lastAcc('exp', 'cat', '5101') : lastAcc('inc', 'cat', ic ? ic.code : '4101'),
      acc: kind === 'exp' ? lastAcc('exp', 'acc', '1101') : lastAcc('inc', 'acc', '1102'),
      from: lastAcc('tr', 'from', '1102'), to: lastAcc('tr', 'to', '1101'),
      split: false, splits: [], wht: '', ss: '', guessed: false, touchedCat: false, touchedAcc: false
    };
    if (kind === 'exp' && !C.acct(ST, E.cat) && ex) E.cat = ex.code;
  }
  const s2str = (v) => (v ? String(v / 100) : '');
  function loadEntry(t) {
    const f = t.form;
    newEntry(t.kind);
    Object.assign(E, { editId: t.id, date: t.date, name: t.name, amount: String(f.amount / 100) });
    if (t.kind === 'exp') { E.acc = f.acc; E.cat = f.cat || E.cat; if (f.splits && f.splits.length) { E.split = true; E.splits = f.splits.map((s) => ({ cat: s.cat, amt: s2str(s.amount) })); } }
    if (t.kind === 'inc') { E.acc = f.acc; E.cat = f.cat; E.wht = s2str(f.wht); E.ss = s2str(f.ss); }
    if (t.kind === 'tr') { E.from = f.from; E.to = f.to; }
    E.touchedCat = E.touchedAcc = true;
  }
  const is401 = () => E.kind === 'inc' && (C.acct(ST, E.cat) || {}).tax === '40(1)';
  function formFromE() {
    const f = { date: E.date, name: E.name, amount: S(E.amount) };
    if (E.kind === 'exp') { f.acc = E.acc; if (E.split) f.splits = E.splits.map((s) => ({ cat: s.cat, amount: S(s.amt) })).filter((s) => s.amount > 0); else f.cat = E.cat; }
    if (E.kind === 'inc') { f.cat = E.cat; f.acc = E.acc; f.wht = is401() ? S(E.wht) : 0; f.ss = is401() ? S(E.ss) : 0; }
    if (E.kind === 'tr') { f.from = E.from; f.to = E.to; }
    return f;
  }

  SCREENS.entry = function () {
    if (!E) newEntry('exp');
    const k = E.kind;
    const kinds = [['exp', 'รายจ่าย'], ['inc', 'รายรับ'], ['tr', 'โอน']].map(([x, t]) => `<button class="${k === x ? 'on' : ''}" data-act="kind" data-k="${x}">${t}</button>`).join('');
    let fields = field('วันที่', dateIn('eDate', E.date)) +
      field('ชื่อรายการ', `<input class="input" data-in="eName" value="${esc(E.name)}" placeholder="${k === 'inc' ? 'เงินเดือน' : k === 'tr' ? 'ถอนเงิน' : 'ข้าวมันไก่'}" autocomplete="off" enterkeyhint="done">`);
    if (k === 'exp') {
      if (!E.split) fields += field('หมวด', `<select class="select" id="eCat" data-in="eCat">${opts(expCats(), E.cat)}</select>`);
      fields += field('จ่ายจาก', `<select class="select" id="eAcc" data-in="eAcc">${opts(payAccts(), E.acc)}</select>`);
    } else if (k === 'inc') {
      fields += field('หมวด', `<select class="select" id="eCat" data-in="eCat">${opts(incCats(), E.cat)}</select>`);
      fields += field('รับเข้า', `<select class="select" id="eAcc" data-in="eAcc">${opts(cashAccts(), E.acc)}</select>`);
    } else {
      fields += field('จาก', `<select class="select" data-in="eFrom">${opts(payAccts(), E.from)}</select>`);
      fields += field('ไปยัง', `<select class="select" data-in="eTo">${opts(payAccts(), E.to)}</select>`);
    }
    const extra = k === 'inc' && is401() ? `<div class="grid2">${field('ภาษีหัก ณ ที่จ่าย', `<input class="input n" inputmode="decimal" data-in="eWht" value="${esc(E.wht)}" placeholder="0">`)}${field('ประกันสังคม', `<input class="input n" inputmode="decimal" data-in="eSs" value="${esc(E.ss)}" placeholder="0">`)}</div><div class="xs muted" style="margin-top:-6px">ใส่ยอดเต็มในช่องจำนวนเงิน (ก่อนหัก) ตามสลิปเงินเดือน</div>` : '';
    const split = k === 'exp' ? `<button class="btn row sb" style="height:40px;font-size:14px" data-act="splitToggle" aria-pressed="${E.split}"><span>แยกบิลหลายหมวด</span><span class="switch ${E.split ? 'on' : ''}"></span></button>
      ${E.split ? `<div class="splitbox">${E.splits.map((s, i) => `<div class="splitrow"><select class="select" style="flex:1" data-in="splitCat" data-i="${i}" aria-label="หมวด">${opts(expCats(), s.cat)}</select><input class="input n" inputmode="decimal" data-in="splitAmt" data-i="${i}" value="${esc(s.amt)}" placeholder="0" aria-label="จำนวนเงิน"><button class="link" style="width:32px;font-size:20px;color:var(--muted)" data-act="splitDel" data-i="${i}" aria-label="ลบบรรทัด">×</button></div>`).join('')}
        <button class="btn sm" style="border-style:dashed;color:var(--green-t)" data-act="splitAdd">+ เพิ่มหมวด</button>
        <div class="row sb small"><span class="muted" id="splitSum"></span><span id="splitRem" class="n"></span></div></div>` : ''}` : '';
    return `<div class="page">
      <div class="row sb"><div class="h1">${E.editId ? 'แก้ไขรายการ' : 'บันทึก'}</div>${E.editId ? '<button class="link" data-act="cancelEdit">ยกเลิก</button>' : ''}</div>
      <div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr))">${kinds}</div>
      <div class="amount"><div class="small muted">จำนวนเงิน</div><div class="v n" id="amt"></div></div>
      <div class="grid2">${fields}</div>
      <div id="sugs" class="col" style="gap:6px"></div>
      ${extra}${split}
      <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((x) => `<button data-act="key" data-k="${x}" aria-label="${x === '⌫' ? 'ลบ' : x}">${x}</button>`).join('')}</div>
      <button class="btn primary block" style="height:46px;font-size:16px" data-act="save">${E.editId ? 'บันทึกการแก้ไข' : 'บันทึก'}</button>
      <div class="preview" id="preview"></div>
    </div>`;
  };
  function entryRefresh() {
    if (!E) return;
    const col = { exp: 'var(--red-t)', inc: 'var(--green-t)', tr: 'var(--blue-t)' }[E.kind];
    const a = $('#amt'); if (a) { a.textContent = '฿' + Number(E.amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + (E.amount.endsWith('.') ? '.' : ''); a.style.color = col; }
    const cs = $('#eCat'), as = $('#eAcc');
    if (cs) { cs.value = E.cat; cs.classList.toggle('guessed', E.guessed && !E.touchedCat); }
    if (as) { as.value = E.acc; as.classList.toggle('guessed', E.guessed && !E.touchedAcc && !!E.guessAcc); }
    // suggestions
    const box = $('#sugs');
    if (box) {
      const list = E.editId ? [] : C.suggest(ST, E.name, E.kind);
      let h = '';
      if (E.guessed && !E.split && E.kind !== 'tr') h += `<div class="xs pos">เดาให้แล้ว: ${esc(C.accName(ST, E.cat))}${E.guessAcc ? ' · ' + esc(C.accName(ST, E.acc)) : ''} (เปลี่ยนได้)</div>`;
      if (list.length) h += `<div class="xs muted">เคยบันทึก แตะเพื่อใช้ซ้ำ</div><div class="row" style="flex-wrap:wrap;gap:6px">${list.map((x, i) => `<button class="chip" data-act="useSug" data-i="${i}">${esc(x.name)}<span class="n muted">${C.fmt(x.amount)}</span></button>`).join('')}</div>`;
      box.innerHTML = h; box._list = list;
    }
    // split summary
    if (E.split) {
      const bill = S(E.amount), sum = E.splits.reduce((s, x) => s + S(x.amt), 0), rem = bill - sum;
      const ss = $('#splitSum'), sr = $('#splitRem');
      if (ss) ss.textContent = 'แยกแล้ว ' + C.fmt(sum) + ' จาก ' + C.fmt(bill);
      if (sr) { sr.textContent = rem === 0 ? 'ครบแล้ว ✓' : rem > 0 ? 'เหลือ ' + C.fmt(rem) : 'เกิน ' + C.fmt(-rem); sr.style.color = rem === 0 ? 'var(--green-t)' : 'var(--amber-t)'; }
    }
    // preview
    const p = $('#preview');
    if (p) {
      try {
        const f = formFromE(); if (!(f.amount > 0)) throw new Error('');
        const L = C.buildLines(E.kind, f);
        p.textContent = 'ลงบัญชี: ' + L.filter((l) => l.dr).map((l) => 'Dr ' + C.accName(ST, l.a) + ' ' + C.fmt(l.dr)).join(' + ') + ' / ' + L.filter((l) => l.cr).map((l) => 'Cr ' + C.accName(ST, l.a) + ' ' + C.fmt(l.cr)).join(' + ');
      } catch (e) { p.textContent = e.message ? e.message : 'ใส่จำนวนเงินแล้วจะเห็นว่าลงบัญชีอะไร'; }
    }
  }
  function applyGuess() {
    E.guessed = false; E.guessAcc = false;
    const g = C.guess(ST, E.name, E.kind);
    if (!g) return;
    if (!E.touchedCat && !E.split) { E.cat = g.cat; E.guessed = true; }
    if (g.acc && !E.touchedAcc && C.acct(ST, g.acc) && !C.acct(ST, g.acc).hidden) { E.acc = g.acc; E.guessAcc = true; E.guessed = true; }
  }
  function commitSave(force) {
    const f = formFromE();
    const err = C.validateForm(E.kind, f);
    if (err) { toast(err); return; }
    try { C.buildLines(E.kind, f); } catch (e) { toast(e.message); return; }
    if (!force) {
      const d = C.findDuplicate(ST, E.kind, Object.assign({}, f, { name: f.name || '' }), E.editId);
      if (d) {
        const mins = Math.max(1, Math.round((Date.now() - (d.edited || d.ts)) / 60000));
        sheet(`<h3>บันทึกซ้ำหรือเปล่า?</h3><div class="small muted">มีรายการคล้ายกันเมื่อ ${mins} นาทีที่แล้ว</div>
          <div class="card row sb" style="background:var(--bg)"><div><span class="badge mono">${d.no}</span><div style="margin-top:4px">${esc(d.name)}</div></div>${txAmt(d)}</div>
          <div class="grid2"><button class="btn" data-act="closeSheet">ไม่บันทึก</button><button class="btn primary" data-act="saveForce">บันทึกต่อ</button></div>`);
        return;
      }
    }
    let t;
    try { t = C.saveTxn(ST, E.kind, f, E.editId); } catch (e) { toast(e.message); return; }
    ST.settings.last = ST.settings.last || {};
    ST.settings.last[E.kind] = E.kind === 'tr' ? { from: f.from, to: f.to } : { cat: E.split ? (ST.settings.last[E.kind] || {}).cat : f.cat, acc: f.acc };
    persist(); vib(12);
    const wasEdit = !!E.editId;
    toast((wasEdit ? 'แก้ไขแล้ว · ' : 'บันทึกแล้ว · ') + t.no);
    if (wasEdit) { E = null; go(U.prev === 'entry' ? 'list' : U.prev); }
    else { const k = E.kind; newEntry(k); render(); }
  }

  // ----- accounts -----
  SCREENS.acc = function () {
    const tabs = [['journal', 'สมุด<br>รายวัน'], ['ledger', 'แยก<br>ประเภท'], ['trial', 'งบ<br>ทดลอง'], ['bs', 'งบดุล'], ['tax', 'ภาษี']]
      .map(([k, t]) => `<button class="${U.accTab === k ? 'on' : ''}" data-act="accTab" data-k="${k}">${t}</button>`).join('');
    const range = `<div class="grid2">${field('ตั้งแต่วันที่', dateIn('from', U.from))}${field('ถึงวันที่', dateIn('to', U.to))}</div>`;
    let body = '';
    if (U.accTab === 'journal') body = range + journalView();
    if (U.accTab === 'ledger') body = range + ledgerView();
    if (U.accTab === 'trial') body = range + trialView();
    if (U.accTab === 'bs') body = bsView();
    if (U.accTab === 'tax') body = taxView();
    return `<div class="page"><div class="h1">บัญชี</div><div class="seg tall" style="grid-template-columns:repeat(5,minmax(0,1fr))">${tabs}</div>${body}</div>`;
  };
  function journalView() {
    const list = C.journal(ST, U.from, U.to);
    if (!list.length) return '<div class="card empty">ไม่มีรายการในช่วงนี้</div>';
    return list.map((t) => `<button class="card col" style="gap:2px;border:0;text-align:left;width:100%" data-act="detail" data-id="${t.id}">
      <div class="row sb"><span class="badge mono">${t.no}</span><span class="small muted">${C.thDate(t.date)}</span></div>
      <div style="font-size:14px;font-weight:500;margin:4px 0">${esc(t.name)}</div>
      ${t.lines.map((l) => `<div class="jline" style="${l.cr ? 'padding-left:20px;color:var(--muted)' : ''}"><span class="a">${l.dr ? 'Dr' : 'Cr'} ${esc(C.accName(ST, l.a))}</span><span class="n">${m(l.dr || l.cr, { dec: 2 })}</span></div>`).join('')}
    </button>`).join('');
  }
  function ledgerView() {
    if (!C.acct(ST, U.ledgerAcc)) U.ledgerAcc = '1101';
    const lg = C.ledger(ST, U.ledgerAcc, U.from, U.to);
    const sel = field('บัญชี', `<select class="select" data-in="ledgerAcc">${C.GROUPS.map((g) => `<optgroup label="${g.g} ${g.name}">${ST.accounts.filter((a) => a.g === g.g).map((a) => `<option value="${a.code}"${a.code === U.ledgerAcc ? ' selected' : ''}>${a.code} ${esc(a.name)}</option>`).join('')}</optgroup>`).join('')}</select>`);
    const rows = lg.rows.map((r) => `<button class="list-row" data-act="detail" data-id="${r.id}"><div style="width:44px" class="xs muted">${C.thDate(r.date)}</div><div style="flex:1;min-width:0"><div style="font-size:13px">${esc(r.name)}</div><div class="xs dim mono">${r.no}</div></div>
      <div class="n" style="width:78px;text-align:right;font-size:13px;color:${r.delta >= 0 ? 'var(--green-t)' : 'var(--red-t)'}">${r.delta >= 0 ? '+' : '−'}${m(Math.abs(r.delta))}</div><div class="n muted" style="width:80px;text-align:right;font-size:13px">${m(r.bal)}</div></button>`).join('');
    return sel + `<div class="card flush">
      <div class="row sb small muted" style="padding:10px 0;border-bottom:1px solid var(--line)"><span>ยอดยกมา ${C.thDate(U.from)}</span><span class="n" style="color:var(--text);font-weight:500">${m(lg.opening, { dec: 2 })}</span></div>
      ${rows || '<div class="empty">ไม่มีความเคลื่อนไหว</div>'}
      <div class="grid2 small muted" style="grid-template-columns:repeat(3,minmax(0,1fr));text-align:center;padding:10px 0">
        <div>เพิ่ม<div class="n pos" style="font-size:14px;font-weight:500">${m(lg.inc, { dec: 2 })}</div></div>
        <div>ลด<div class="n neg" style="font-size:14px;font-weight:500">${m(lg.dec, { dec: 2 })}</div></div>
        <div>ยอดยกไป<div class="n" style="font-size:14px;font-weight:600;color:var(--text)">${m(lg.closing, { dec: 2 })}</div></div></div></div>`;
  }
  function trialView() {
    const tb = C.trialBalance(ST, U.from, U.to);
    if (!tb.rows.length) return '<div class="card empty">ยังไม่มีข้อมูล</div>';
    return `<div class="card flush"><div class="trow head"><span style="flex:1">บัญชี</span><span class="c">เดบิต</span><span class="c">เครดิต</span></div>
      ${tb.rows.map((r) => `<div class="trow"><span style="flex:1;min-width:0">${esc(r.name)}</span><span class="c n">${r.dr ? m(r.dr) : ''}</span><span class="c n">${r.cr ? m(r.cr) : ''}</span></div>`).join('')}
      <div class="trow total"><span style="flex:1">รวม</span><span class="c n">${m(tb.dr)}</span><span class="c n">${m(tb.cr)}</span></div>
      <div class="${tb.ok ? 'ok' : 'bad'}" style="margin-bottom:10px">${tb.ok ? '✓ สมดุล เดบิตเท่ากับเครดิต' : '✗ ไม่สมดุล'}</div></div>
      <div class="xs muted">สินทรัพย์ หนี้สิน ทุน: ยอดสะสมถึงวันที่สิ้นสุด · รายได้ ค่าใช้จ่าย: เฉพาะช่วงที่เลือก</div>`;
  }
  function bsView() {
    const b = C.balanceSheet(ST, U.bsDate);
    const sec = (title, cls, rows, total, tl) => `<div class="card col" style="gap:4px"><div style="font-weight:600" class="${cls}">${title}</div>
      ${rows.map((r) => `<div class="kv"><span>${esc(r.name)}</span><span class="n">${m(r.v)}</span></div>`).join('') || '<div class="kv muted"><span>ไม่มี</span><span>0</span></div>'}
      <div class="kv b"><span>${tl}</span><span class="n">${m(total)}</span></div></div>`;
    return `<label class="row" style="gap:10px;font-size:14px;font-weight:500"><span style="white-space:nowrap">ฐานะการเงิน ณ วันที่</span><input type="date" class="input" style="margin:0;flex:1" data-in="bsDate" value="${U.bsDate}"></label>
      ${sec('สินทรัพย์', 'tr', b.assets, b.ta, 'รวมสินทรัพย์')}
      <div class="card col" style="gap:4px"><div style="font-weight:600;color:#FFA79D">หนี้สิน</div>
        ${b.liab.map((r) => `<div class="kv"><span>${esc(r.name)}</span><span class="n">${m(r.v)}</span></div>`).join('') || '<div class="kv muted"><span>ไม่มี</span><span>0</span></div>'}
        <div class="kv b"><span>รวมหนี้สิน</span><span class="n">${m(b.tl)}</span></div>
        <div style="font-weight:600;color:var(--purple-t);margin-top:8px">ส่วนของเจ้าของ</div>
        ${b.eq.map((r) => `<div class="kv"><span>${esc(r.name)}</span><span class="n">${m(r.v)}</span></div>`).join('')}
        <div class="kv"><span>รายได้สูงกว่าค่าใช้จ่ายสะสม</span><span class="n">${m(b.ni)}</span></div>
        <div class="kv b"><span>รวมส่วนของเจ้าของ</span><span class="n">${m(b.te)}</span></div>
        <div class="kv b"><span>รวมหนี้สินและส่วนของเจ้าของ</span><span class="n">${m(b.tl + b.te)}</span></div></div>
      <div class="${b.ok ? 'ok' : 'bad'} row sb" style="padding:10px 14px"><span>ทรัพย์สินสุทธิ</span><span class="n" style="font-weight:600">${m(b.net)}</span></div>`;
  }
  function taxView() {
    const yNow = Number(today.slice(0, 4));
    const years = []; for (let y = yNow; y >= yNow - 3; y--) years.push(y);
    const proj = U.taxProject && U.taxYear === yNow;
    const t = C.computeTax(ST, U.taxYear, { project: proj });
    const kv = (k, v, cls) => `<div class="kv ${cls || ''}"><span>${k}</span><span class="n">${v}</span></div>`;
    const inc = Object.keys(t.by).sort().map((k) => kv('เงินได้ ' + k, mb(t.by[k]))).join('') || kv('ยังไม่มีเงินได้ที่ต้องเสียภาษี', '0');
    const steps = t.steps.map((s) => kv(`${s.from.toLocaleString('en-US')} – ${s.to.toLocaleString('en-US')} ${s.rate ? '× ' + Math.round(s.rate * 100) + '%' : '(ยกเว้น)'}`, mb(s.tax), s.rate ? '' : 'muted')).join('');
    const res = t.due > 0 ? `<div class="kv b neg" style="font-size:15px"><span>ต้องจ่ายเพิ่ม</span><span class="n">${mb(t.due)}</span></div>`
      : t.due < 0 ? `<div class="kv b pos" style="font-size:15px"><span>ขอคืนได้</span><span class="n">${mb(-t.due)}</span></div>`
        : `<div class="kv b" style="font-size:15px"><span>พอดีกับที่ถูกหัก</span><span class="n">0</span></div>`;
    return `<div class="row" style="gap:10px"><label class="field" style="flex:1">ปีภาษี<select class="select" data-in="taxYear">${years.map((y) => `<option value="${y}"${y === U.taxYear ? ' selected' : ''}>${y + 543}</option>`).join('')}</select></label>
      ${U.taxYear === yNow ? `<button class="btn sm row" style="margin-top:16px;height:44px;gap:8px" data-act="taxProj"><span class="switch ${U.taxProject ? 'on' : ''}"></span>ประมาณการทั้งปี</button>` : ''}</div>
      <div class="card col" style="gap:2px">${inc}
        ${t.exp.map((e) => kv('หักค่าใช้จ่าย ' + e.label, '−' + mb(e.v), 'muted')).join('')}
        ${t.ded.map((d) => kv('ลดหย่อน ' + d.label, '−' + mb(d.v), 'muted')).join('')}
        ${kv('เงินได้สุทธิ', mb(t.net), 'b')}</div>
      <div class="card col" style="gap:2px"><div style="font-weight:500;margin-bottom:4px">ภาษีขั้นบันได</div>${steps || kv('ไม่มี', '0')}
        ${kv('ภาษีวิธีที่ 1 (ขั้นบันได)', mb(t.taxM1), 'b')}
        ${t.taxM2 ? kv('ภาษีวิธีที่ 2 (0.5% ของเงินได้ 40(2)-(8))', mb(t.taxM2)) + `<div class="xs muted">ใช้วิธีที่ให้ภาษีสูงกว่า: วิธีที่ ${t.useM2 ? 2 : 1}</div>` : ''}
        ${kv('ภาษีที่ต้องเสีย', mb(t.tax), 'b')}
        ${kv('ภาษีหัก ณ ที่จ่าย' + (t.projected ? ' (ประมาณการ)' : ''), '−' + mb(t.wht), 'muted')}${res}</div>
      <button class="btn block" data-act="editDed">แก้ไขค่าลดหย่อนปี ${t.be}</button>
      <div class="xs muted" style="line-height:1.6">${t.projected ? 'ประมาณการ: เงินได้ 40(1) ภาษีหัก และประกันสังคม คิดจากค่าเฉลี่ยต่อเดือนที่มีรายการ แล้วเติมเดือนที่เหลือ · ' : ''}ใช้กฎภาษีปี ${t.rules.basedOn} (เพดานประกันสังคม ${t.rules.ssCap.toLocaleString('en-US')} บาท) · หักค่าใช้จ่ายเงินได้ 40(5)-(8) ใช้อัตราเหมาแบบย่อ · ผลลัพธ์เป็นการประมาณเพื่อวางแผน ควรตรวจกับ e-Filing ของกรมสรรพากรอีกครั้ง</div>`;
  }

  // ----- settings -----
  const CHEV = '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  SCREENS.set = function () {
    const ob = C.openingOf(ST), obAccts = ST.accounts.filter((a) => (a.g === 1 && a.sys !== 'wht') || a.g === 2);
    const obTotal = obAccts.reduce((s, a) => s + (a.g === 1 ? 1 : -1) * (ob[a.code] || 0), 0);
    const lb = ST.settings.lastBackup;
    return `<div class="page"><div class="h1">ตั้งค่า</div>
      <div class="card" style="padding:0 14px">
        <button class="acc-h ${U.open.ob ? 'open' : ''}" data-act="toggleOpen" data-k="ob" aria-expanded="${U.open.ob}"><span><span style="display:block;font-size:15px;font-weight:500">ยอดยกมา</span><span class="xs muted">เริ่มใช้ ${C.thDate(ST.settings.startDate, true)} · รวม ${m(obTotal, { dec: 2 })}</span></span>${CHEV}</button>
        ${U.open.ob ? `<div class="col" style="padding-bottom:14px;gap:10px">${field('วันที่เริ่มใช้', dateIn('obDate', ST.settings.startDate))}
          ${obAccts.map((a) => field(`${esc(a.name)}${a.g === 2 ? ' (ยอดหนี้)' : ''}`, `<input class="input n" inputmode="decimal" data-ob="${a.code}" value="${ob[a.code] ? ob[a.code] / 100 : ''}" placeholder="0">`)).join('')}
          <div class="xs muted">ลงคู่กับบัญชี ทุน (ส่วนของเจ้าของ) ให้อัตโนมัติ</div>
          <button class="btn primary" data-act="saveOpening">บันทึกยอดยกมา</button></div>` : ''}
      </div>
      <div class="card" style="padding:0 14px">
        <button class="acc-h ${U.open.coa ? 'open' : ''}" data-act="toggleOpen" data-k="coa" aria-expanded="${U.open.coa}"><span><span style="display:block;font-size:15px;font-weight:500">ผังบัญชี</span><span class="xs muted">5 หมวด · แตะหมวดเพื่อเพิ่ม แก้ ซ่อนบัญชี</span></span>${CHEV}</button>
        ${U.open.coa ? `<div style="padding-bottom:6px">${C.GROUPS.map((g) => `<button class="list-row" data-act="coaGroup" data-g="${g.g}"><span class="gbadge g${g.g}">${g.g}</span><span style="flex:1"><span style="display:block;font-size:14px">${g.name}</span><span class="xs muted">${ST.accounts.filter((a) => a.g === g.g && !a.hidden).length} บัญชี</span></span><span class="dim">›</span></button>`).join('')}</div>` : ''}
      </div>
      <div class="card flush">
        <div class="xs muted" style="padding:10px 0 4px">ความปลอดภัย</div>
        <button class="list-row" data-act="pin"><span style="flex:1;font-size:14px">ล็อกแอปด้วย PIN</span><span class="switch ${ST.settings.pinHash ? 'on' : ''}"></span></button>
        <label class="list-row" style="cursor:default"><span style="flex:1;font-size:14px">เตือนรายการซ้ำภายใน</span><select class="select" style="width:120px;margin:0;height:38px;line-height:38px" data-in="dupMin">${[[0, 'ปิด'], [5, '5 นาที'], [10, '10 นาที'], [30, '30 นาที'], [120, '2 ชั่วโมง']].map(([v, t]) => `<option value="${v}"${Number(ST.settings.dupMinutes) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      <div class="card flush">
        <div class="xs muted" style="padding:10px 0 4px">ข้อมูล · เก็บในเครื่องนี้เท่านั้น</div>
        <button class="list-row" data-act="backup"><span style="flex:1"><span style="display:block;font-size:14px">สำรองข้อมูลเป็นไฟล์</span><span class="xs muted">${lb ? 'ล่าสุด ' + new Date(lb).toLocaleDateString('th-TH') : 'ยังไม่เคยสำรอง'}</span></span><span class="dim">›</span></button>
        <button class="list-row" data-act="restore"><span style="flex:1;font-size:14px">กู้คืนจากไฟล์</span><span class="dim">›</span></button>
        <button class="list-row" data-act="wipe"><span style="flex:1;font-size:14px;color:var(--red-t)">ล้างข้อมูลทั้งหมด</span><span class="dim">›</span></button>
      </div>
      <div class="card flush">
        <button class="list-row" data-act="replaySplash"><span style="flex:1;font-size:14px">ดูหน้าเปิดแอปอีกครั้ง</span><span class="dim">›</span></button>
        <div class="list-row" style="cursor:default">${LOGO}<span style="flex:1"><span style="display:block;font-size:14px">Cashfull</span><span class="xs muted">เวอร์ชัน ${VERSION} · ${C.live(ST).length} รายการ</span></span></div>
      </div>
      <input type="file" id="restoreFile" accept="application/json,.json" hidden>
    </div>`;
  };
  function coaSheet(g) {
    const grp = C.GROUPS.find((x) => x.g === g);
    const list = ST.accounts.filter((a) => a.g === g).sort((a, b) => a.code.localeCompare(b.code));
    sheet(`<h3>${g} · ${grp.name}</h3>
      <div>${list.map((a) => `<button class="list-row" data-act="accEdit" data-code="${a.code}" style="${a.hidden ? 'opacity:.45' : ''}"><span class="mono xs muted" style="width:40px">${a.code}</span><span style="flex:1;font-size:14px">${esc(a.name)}${a.tax ? ` <span class="xs muted">· ${a.tax === 'none' ? 'ไม่นับเป็นเงินได้' : a.tax}</span>` : ''}${a.hidden ? ' <span class="xs muted">(ซ่อน)</span>' : ''}</span><span class="dim">${a.sys ? '🔒' : '›'}</span></button>`).join('')}</div>
      <button class="btn primary" data-act="accNew" data-g="${g}">+ เพิ่มบัญชีในหมวดนี้</button>`);
  }
  function accEditSheet(code, g) {
    const a = code ? C.acct(ST, code) : { code: C.nextCode(ST, g), name: '', g: g, tax: g === 4 ? '40(1)' : undefined, hidden: false };
    if (a.sys) { toast('บัญชีระบบ ใช้ในการคำนวณ แก้ไขไม่ได้'); return; }
    const used = code ? ST.txns.some((t) => t.lines.some((l) => l.a === code)) : false;
    const taxSel = a.g === 4 ? field('ประเภทเงินได้ (มาตรา 40)', `<select class="select" id="accTax">${C.TAX_TYPES.map((t) => `<option value="${t}"${a.tax === t ? ' selected' : ''}>${t === 'none' ? 'ไม่นับเป็นเงินได้ (เช่น เงินยืมคืน)' : t + ' ' + ({ '40(1)': 'เงินเดือน ค่าจ้าง', '40(2)': 'ค่าจ้างทำของ ฟรีแลนซ์ ค่านายหน้า', '40(3)': 'ค่าลิขสิทธิ์', '40(4)': 'ดอกเบี้ย เงินปันผล', '40(5)': 'ค่าเช่าทรัพย์สิน', '40(6)': 'วิชาชีพอิสระ', '40(7)': 'รับเหมา', '40(8)': 'ธุรกิจ ค้าขาย อื่น ๆ' }[t])}</option>`).join('')}</select>`) : '';
    sheet(`<h3>${code ? 'แก้ไขบัญชี' : 'เพิ่มบัญชี'} <span class="mono small muted">${a.code}</span></h3>
      ${field('ชื่อบัญชี', `<input class="input" id="accName" value="${esc(a.name)}" placeholder="ชื่อบัญชี">`)}
      ${taxSel}
      ${code ? `<button class="btn row sb" data-act="accHide" data-code="${code}"><span>ซ่อนบัญชีนี้</span><span class="switch ${a.hidden ? 'on' : ''}"></span></button>
        ${used ? '<div class="xs muted">บัญชีนี้มีรายการแล้ว ลบไม่ได้ แต่ซ่อนได้ (ยอดเดิมยังอยู่ในรายงาน)</div>' : `<button class="btn danger" data-act="accDel" data-code="${code}">ลบบัญชี</button>`}` : ''}
      <button class="btn primary" data-act="accSave" data-code="${code || ''}" data-g="${a.g}" data-new="${a.code}">บันทึก</button>`);
  }
  function dedSheet() {
    const be = U.taxYear + 543;
    const D = Object.assign({ spouse: false, child1: 0, child2: 0, life: 0, health: 0, parentsHealth: 0, ssf: 0, rmf: 0, homeLoan: 0, other: 0 }, (ST.settings.deductions || {})[be] || {});
    const num = (k, label, hint) => field(label + (hint ? ` <span class="dim">${hint}</span>` : ''), `<input class="input n" inputmode="decimal" data-ded="${k}" value="${D[k] || ''}" placeholder="0">`);
    sheet(`<h3>ค่าลดหย่อนปี ${be}</h3><div class="xs muted">ส่วนตัว 60,000 และประกันสังคมคิดให้อัตโนมัติ · แอปจำกัดตามเพดานให้เอง</div>
      <button class="btn row sb" data-act="dedSpouse"><span>คู่สมรสไม่มีเงินได้</span><span class="switch ${D.spouse ? 'on' : ''}" id="dSpouse"></span></button>
      <div class="grid2">${num('child1', 'บุตร (คน)', '30,000/คน')}${num('child2', 'บุตรคนที่ 2+ เกิดตั้งแต่ 2561', '60,000/คน')}</div>
      <div class="grid2">${num('life', 'เบี้ยประกันชีวิต', '≤100k')}${num('health', 'ประกันสุขภาพ', '≤25k')}</div>
      <div class="grid2">${num('ssf', 'SSF', '30%, ≤200k')}${num('rmf', 'RMF', '30%, ≤500k')}</div>
      <div class="grid2">${num('parentsHealth', 'ประกันสุขภาพพ่อแม่', '≤15k')}${num('homeLoan', 'ดอกเบี้ยบ้าน', '≤100k')}</div>
      ${num('other', 'ลดหย่อนอื่น ๆ (ยอดที่ใช้สิทธิได้แล้ว)')}
      <button class="btn primary" data-act="dedSave">บันทึก</button>`);
    $('#sheet .sheet')._spouse = !!D.spouse;
  }

  // ---------- detail sheet ----------
  function detail(id) {
    const t = ST.txns.find((x) => x.id === id); if (!t) return;
    sheet(`<div class="row sb"><span class="badge mono">${t.no}</span><span class="small muted">${C.thDate(t.date, true)}</span></div>
      <h3>${esc(t.name)}</h3>
      <div class="card col" style="gap:2px;background:var(--bg)">${t.lines.map((l) => `<div class="jline" style="${l.cr ? 'padding-left:20px;color:var(--muted)' : ''}"><span class="a">${l.dr ? 'Dr' : 'Cr'} ${esc(C.accName(ST, l.a))}</span><span class="n">${C.fmt(l.dr || l.cr, { dec: 2 })}</span></div>`).join('')}</div>
      ${t.edited ? `<div class="xs muted">แก้ไขล่าสุด ${new Date(t.edited).toLocaleString('th-TH')}</div>` : ''}
      <div class="grid2"><button class="btn danger" data-act="delTx" data-id="${t.id}">ลบ</button><button class="btn primary" data-act="editTx" data-id="${t.id}">แก้ไข</button></div>`);
  }

  // ---------- backup ----------
  async function doBackup() {
    const txt = C.exportData(ST), d = today.replace(/-/g, '');
    const name = `cashfull-backup-${d}.json`;
    const file = new File([txt], name, { type: 'application/json' });
    let ok = false;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Cashfull backup' }); ok = true; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    if (!ok) {
      const url = URL.createObjectURL(file); const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000); ok = true;
    }
    ST.settings.lastBackup = Date.now(); persist(); toast('สำรองข้อมูลแล้ว'); render();
  }

  // ---------- PIN / lock ----------
  async function hashPin(p) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cashfull:' + p));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let pinBuf = '', pinMode = null, pinFirst = '';
  function pinPad(title, sub) {
    return `<div style="font-size:18px;font-weight:600">${title}</div><div class="small muted" style="margin-top:-12px;min-height:18px">${sub || ''}</div>
      <div class="dots" id="dots">${[0, 1, 2, 3].map((i) => `<i class="${i < pinBuf.length ? 'f' : ''}"></i>`).join('')}</div>
      <div class="pin">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => `<button data-act="pinKey" data-k="${k}">${k}</button>`).join('')}
      <button class="ghost" data-act="${pinMode === 'unlock' ? 'pinForgot' : 'pinCancel'}">${pinMode === 'unlock' ? 'ลืม PIN' : 'ยกเลิก'}</button><button data-act="pinKey" data-k="0">0</button><button class="ghost" data-act="pinKey" data-k="⌫" aria-label="ลบ">⌫</button></div>`;
  }
  function showLock(mode, sub) {
    pinMode = mode; pinBuf = '';
    const el = $('#lock'); el.hidden = false;
    el.innerHTML = LOGO.replace('width="28" height="28"', 'width="52" height="52"') + pinPad(mode === 'unlock' ? 'ใส่ PIN' : mode === 'set1' ? 'ตั้ง PIN 4 หลัก' : 'ยืนยัน PIN อีกครั้ง', sub);
  }
  async function pinKey(k) {
    if (k === '⌫') pinBuf = pinBuf.slice(0, -1); else if (pinBuf.length < 4) pinBuf += k;
    const dots = $('#dots'); if (dots) dots.innerHTML = [0, 1, 2, 3].map((i) => `<i class="${i < pinBuf.length ? 'f' : ''}"></i>`).join('');
    if (pinBuf.length < 4) return;
    const p = pinBuf;
    if (pinMode === 'unlock') {
      if (await hashPin(p) === ST.settings.pinHash) { $('#lock').hidden = true; pinMode = null; }
      else { pinBuf = ''; vib(60); dots.classList.add('shake'); setTimeout(() => { dots.classList.remove('shake'); dots.innerHTML = '<i></i><i></i><i></i><i></i>'; }, 320); }
    } else if (pinMode === 'set1') { pinFirst = p; showLock('set2'); }
    else if (pinMode === 'set2') {
      if (p !== pinFirst) { showLock('set1', 'PIN ไม่ตรงกัน ลองใหม่'); return; }
      ST.settings.pinHash = await hashPin(p); persist(); $('#lock').hidden = true; pinMode = null; toast('เปิดล็อกด้วย PIN แล้ว'); render();
    }
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (ST && ST.settings.pinHash && hiddenAt && Date.now() - hiddenAt > 60000 && pinMode !== 'unlock') showLock('unlock');
  });

  // ---------- actions ----------
  const A = {
    go: (el) => go(el.dataset.to),
    hide: () => { U.hide = !U.hide; render(); },
    month: (el) => { U.month = C.shiftMonth(U.month, Number(el.dataset.k)); render(); },
    rg: (el) => { U.rg = el.dataset.k; render(); },
    ct: (el) => { U.ct = el.dataset.k; render(); },
    goTax: () => { U.accTab = 'tax'; U.taxYear = Number(today.slice(0, 4)); go('acc'); },
    goOpening: () => { U.open.ob = true; go('set'); },
    accTab: (el) => { U.accTab = el.dataset.k; render(); },
    detail: (el) => detail(el.dataset.id),
    closeSheet: closeSheet,
    editTx: (el) => {
      const t = ST.txns.find((x) => x.id === el.dataset.id); closeSheet();
      if (t.kind === 'ob') { U.open.ob = true; go('set'); return; }
      loadEntry(t); U.prev = U.screen; U.screen = 'entry'; render(); $('#view').scrollTop = 0;
    },
    delTx: (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อลบ'; return; }
      C.voidTxn(ST, el.dataset.id); persist(); closeSheet(); toast('ลบแล้ว (เลขที่ไม่นำกลับมาใช้ซ้ำ)'); render();
    },
    cancelEdit: () => { E = null; go(U.prev || 'list'); },
    kind: (el) => { const keep = { date: E.date, name: E.name, amount: E.amount }; newEntry(el.dataset.k); Object.assign(E, keep); applyGuess(); render(); },
    key: (el) => {
      const k = el.dataset.k; let a = E.amount;
      if (k === '⌫') a = a.length > 1 ? a.slice(0, -1) : '0';
      else if (k === '.') { if (a.indexOf('.') < 0) a += '.'; }
      else { if (a.indexOf('.') >= 0 && a.split('.')[1].length >= 2) return; if (a.replace('.', '').length >= 10) return; a = a === '0' ? k : a + k; }
      E.amount = a; vib(5); entryRefresh();
    },
    useSug: (el) => {
      const x = ($('#sugs')._list || [])[Number(el.dataset.i)]; if (!x) return;
      if (x.kind !== E.kind) { newEntry(x.kind); }
      Object.assign(E, { name: x.name, amount: String(x.amount / 100) });
      if (x.cat && C.acct(ST, x.cat)) E.cat = x.cat;
      if (x.acc && C.acct(ST, x.acc)) E.acc = x.acc;
      E.guessed = true; E.guessAcc = !!x.acc; render();
    },
    splitToggle: () => {
      E.split = !E.split;
      if (E.split && !E.splits.length) E.splits = [{ cat: E.cat, amt: E.amount !== '0' ? E.amount : '' }, { cat: expCats().find((a) => a.code !== E.cat).code, amt: '' }];
      render();
    },
    splitAdd: () => {
      const rem = S(E.amount) - E.splits.reduce((s, x) => s + S(x.amt), 0);
      E.splits.push({ cat: '5199', amt: rem > 0 ? String(rem / 100) : '' }); render();
    },
    splitDel: (el) => { E.splits.splice(Number(el.dataset.i), 1); if (!E.splits.length) E.split = false; render(); },
    save: () => commitSave(false),
    saveForce: () => { closeSheet(); commitSave(true); },
    taxProj: () => { U.taxProject = !U.taxProject; render(); },
    editDed: dedSheet,
    dedSpouse: (el) => { const s = $('#sheet .sheet'); s._spouse = !s._spouse; $('#dSpouse').classList.toggle('on', s._spouse); },
    dedSave: () => {
      const be = U.taxYear + 543, D = { spouse: !!$('#sheet .sheet')._spouse };
      document.querySelectorAll('[data-ded]').forEach((i) => { D[i.dataset.ded] = Math.max(0, Number(String(i.value).replace(/[^0-9.]/g, '')) || 0); });
      ST.settings.deductions = ST.settings.deductions || {}; ST.settings.deductions[be] = D; persist(); closeSheet(); toast('บันทึกค่าลดหย่อนแล้ว'); render();
    },
    toggleOpen: (el) => { U.open[el.dataset.k] = !U.open[el.dataset.k]; render(); },
    saveOpening: () => {
      const bal = {}; document.querySelectorAll('[data-ob]').forEach((i) => { const v = S(i.value); if (v > 0) bal[i.dataset.ob] = v; });
      const d = ($('[data-in="obDate"]') || {}).value || ST.settings.startDate;
      C.setOpening(ST, d, bal); persist(); toast('บันทึกยอดยกมาแล้ว'); render();
    },
    coaGroup: (el) => coaSheet(Number(el.dataset.g)),
    accEdit: (el) => accEditSheet(el.dataset.code),
    accNew: (el) => accEditSheet(null, Number(el.dataset.g)),
    accSave: (el) => {
      const name = ($('#accName').value || '').trim(); if (!name) { toast('กรุณาใส่ชื่อบัญชี'); return; }
      const code = el.dataset.code, g = Number(el.dataset.g), tax = $('#accTax') ? $('#accTax').value : undefined;
      if (code) { const a = C.acct(ST, code); a.name = name; if (tax) a.tax = tax; }
      else ST.accounts.push({ code: el.dataset.new, name: name, g: g, tax: tax, hidden: false });
      persist(); coaSheet(g); toast('บันทึกแล้ว');
    },
    accHide: (el) => { const a = C.acct(ST, el.dataset.code); a.hidden = !a.hidden; persist(); coaSheet(a.g); },
    accDel: (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อลบ'; return; }
      const a = C.acct(ST, el.dataset.code); ST.accounts = ST.accounts.filter((x) => x.code !== a.code); persist(); coaSheet(a.g);
    },
    pin: () => {
      if (ST.settings.pinHash) {
        sheet(`<h3>ปิดล็อก PIN?</h3><div class="small muted">ใครหยิบเครื่องไปก็เปิดแอปได้ทันที</div><div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn danger" data-act="pinOff">ปิดล็อก</button></div>`);
      } else showLock('set1', 'ใช้ PIN นี้ทุกครั้งที่เปิดแอป');
    },
    pinOff: () => { ST.settings.pinHash = null; persist(); closeSheet(); toast('ปิดล็อกแล้ว'); render(); },
    pinKey: (el) => pinKey(el.dataset.k),
    pinCancel: () => { $('#lock').hidden = true; pinMode = null; },
    pinForgot: () => {
      sheet(`<h3>ลืม PIN</h3><div class="small muted" style="line-height:1.6">PIN ถูกเก็บแบบเข้ารหัส กู้คืนไม่ได้ ทางเดียวคือล้างข้อมูลในเครื่อง แล้วกู้คืนจากไฟล์สำรองล่าสุด</div>
        <div class="grid2"><button class="btn" data-act="closeSheet">กลับ</button><button class="btn danger" data-act="wipeSure">ล้างข้อมูล</button></div>`);
      $('#sheet').style.zIndex = 45;
    },
    backup: doBackup,
    restore: () => $('#restoreFile').click(),
    restoreYes: async () => { ST = pendingRestore; pendingRestore = null; await persist(); closeSheet(); toast('กู้คืนข้อมูลแล้ว'); render(); },
    wipe: () => sheet(`<h3>ล้างข้อมูลทั้งหมด?</h3><div class="small muted" style="line-height:1.6">รายการ ผังบัญชี และการตั้งค่าทั้งหมดในเครื่องนี้จะถูกลบ ย้อนกลับไม่ได้ ควรสำรองข้อมูลก่อน</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn danger" data-act="wipeSure">ล้างข้อมูล</button></div>`),
    wipeSure: async (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อยืนยัน'; return; }
      ST = C.newState(); await persist(); closeSheet(); $('#sheet').style.zIndex = ''; $('#lock').hidden = true; pinMode = null; toast('ล้างข้อมูลแล้ว'); go('home');
    },
    replaySplash: () => playSplash()
  };
  let pendingRestore = null;

  // ---------- inputs ----------
  const I = {
    listFrom: (v) => { U.listFrom = v; render(); }, listTo: (v) => { U.listTo = v; render(); }, listCat: (v) => { U.listCat = v; render(); },
    from: (v) => { U.from = v; render(); }, to: (v) => { U.to = v; U.bsDate = v || U.bsDate; render(); },
    bsDate: (v) => { U.bsDate = v; U.to = v || U.to; render(); },
    ledgerAcc: (v) => { U.ledgerAcc = v; render(); },
    taxYear: (v) => { U.taxYear = Number(v); render(); },
    dupMin: (v) => { ST.settings.dupMinutes = Number(v); persist(); },
    eDate: (v) => { E.date = v; },
    eName: (v, el, ev) => { E.name = v; applyGuess(); entryRefresh(); },
    eCat: (v) => { E.cat = v; E.touchedCat = true; const was = is401(); if (E.kind === 'inc') render(); else entryRefresh(); },
    eAcc: (v) => { E.acc = v; E.touchedAcc = true; entryRefresh(); },
    eFrom: (v) => { E.from = v; entryRefresh(); }, eTo: (v) => { E.to = v; entryRefresh(); },
    eWht: (v) => { E.wht = v; entryRefresh(); }, eSs: (v) => { E.ss = v; entryRefresh(); },
    splitCat: (v, el) => { E.splits[Number(el.dataset.i)].cat = v; entryRefresh(); },
    splitAmt: (v, el) => { E.splits[Number(el.dataset.i)].amt = v.replace(/[^0-9.]/g, ''); entryRefresh(); },
    obDate: () => {}
  };
  const LIVE = { eName: 1, eWht: 1, eSs: 1, splitAmt: 1 }; // handled on 'input'
  document.addEventListener('input', (e) => { const el = e.target.closest('[data-in]'); if (el && LIVE[el.dataset.in]) I[el.dataset.in](el.value, el, e); });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-in]');
    if (el && !LIVE[el.dataset.in] && I[el.dataset.in]) I[el.dataset.in](el.value, el, e);
    if (e.target.id === 'restoreFile') {
      const f = e.target.files[0]; if (!f) return;
      f.text().then((txt) => {
        try {
          pendingRestore = C.importData(txt);
          sheet(`<h3>กู้คืนข้อมูล?</h3><div class="small muted" style="line-height:1.6">ไฟล์มี ${pendingRestore.txns.filter((t) => !t.void).length} รายการ ข้อมูลปัจจุบันในเครื่องจะถูกแทนที่ทั้งหมด</div>
            <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="restoreYes">กู้คืน</button></div>`);
        } catch (err) { toast(err.message || 'อ่านไฟล์ไม่ได้'); }
        e.target.value = '';
      });
    }
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const f = A[el.dataset.act]; if (f) { e.preventDefault(); f(el, e); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.in === 'eName') e.target.blur(); });

  // ---------- plus button: tap / long-press radial ----------
  (function () {
    const plus = $('#plus'), rad = $('#radial');
    let timer = null, open = false, sel = null;
    const items = () => Array.from(rad.querySelectorAll('.rad'));
    const pick = (x, y) => {
      let best = null, d = 1e9;
      items().forEach((it) => { const r = it.getBoundingClientRect(); const dd = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if (dd < d) { d = dd; best = it; } });
      return d < 56 ? best : null;
    };
    const hl = (it) => { items().forEach((x) => x.classList.toggle('hl', x === it)); sel = it; };
    const close = () => { rad.hidden = true; plus.classList.remove('open'); open = false; hl(null); };
    const start = (k) => { newEntry(k); if (U.screen !== 'entry') U.prev = U.screen; U.screen = 'entry'; render(); $('#view').scrollTop = 0; };
    plus.addEventListener('contextmenu', (e) => e.preventDefault());
    plus.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { plus.setPointerCapture(e.pointerId); } catch (_) {}
      open = false; clearTimeout(timer);
      timer = setTimeout(() => { open = true; rad.hidden = false; plus.classList.add('open'); hl(items()[0]); vib(15); }, 380);
    });
    plus.addEventListener('pointermove', (e) => { if (!open) return; const it = pick(e.clientX, e.clientY); if (it !== sel) { hl(it); if (it) vib(8); } });
    plus.addEventListener('pointerup', () => {
      clearTimeout(timer);
      if (!open) { start('exp'); return; }
      const k = sel && sel.dataset.k; close(); if (k) start(k);
    });
    plus.addEventListener('pointercancel', () => { clearTimeout(timer); close(); });
  })();

  // ---------- splash ----------
  function playSplash() {
    const old = $('#splash'); const sp = old.cloneNode(true); old.replaceWith(sp);
    sp.hidden = false; sp.style.animation = '';
    const done = () => { sp.hidden = true; };
    sp.addEventListener('click', done);
    sp.addEventListener('animationend', (e) => { if (e.target === sp) done(); });
    setTimeout(done, 2700);
  }

  // ---------- boot ----------
  async function boot() {
    playSplash();
    let d = null;
    try { d = await Store.load(); } catch (_) {}
    try { ST = d ? C.importData(JSON.stringify(d)) : C.newState(); } catch (e) { ST = C.newState(); toast('ข้อมูลเดิมเสียหาย เริ่มใหม่ (กู้คืนจากไฟล์สำรองได้ในตั้งค่า)'); }
    if (!d) persist();
    Store.persist();
    render();
    if (ST.settings.pinHash) showLock('unlock');
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  boot();
})();
