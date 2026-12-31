/* Cashfull UI */
(function () {
  'use strict';
  const C = window.CF;
  const $ = (s, r) => (r || document).querySelector(s);
  const S = C.toSatang;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VERSION = '1.11.0';
  const RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // power saving mode (device-only preference)
  window.CF_ECO = (function () { try { return localStorage.getItem('cf.eco') === '1'; } catch (_) { return false; } })();
  document.body.classList.toggle('eco', window.CF_ECO);
  const CU = {}; let lastScreen = null;
  let LENS = null, tabScrub = false, radOpen = false; // liquid-glass tab bar (set up near the end)
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  // count-up numbers: <span data-cu="key" data-v="satang">
  function countUp(root, fresh) {
    if (RM || U.hide) return;
    root.querySelectorAll('[data-cu]').forEach((el) => {
      const key = el.dataset.cu, to = Number(el.dataset.v), from = fresh || CU[key] == null ? 0 : CU[key];
      CU[key] = to; if (from === to) return;
      const sign = el.dataset.sign || '', t0 = performance.now(), dur = 650;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur), raw = from + (to - from) * easeOut(k), v = k < 1 && to % 100 === 0 ? Math.round(raw / 100) * 100 : Math.round(raw);
        el.textContent = sign + C.fmt(v); if (k < 1 && el.isConnected) requestAnimationFrame(step);
      };
      el.textContent = sign + C.fmt(from); requestAnimationFrame(step);
    });
  }
  function drawArcs(root) {
    if (RM) return;
    const arcs = root.querySelectorAll('[data-arc]'); let d = 0;
    arcs.forEach((a) => {
      const fin = a.getAttribute('stroke-dasharray'), C0 = fin.split(' ')[1];
      a.style.transition = 'none'; a.setAttribute('stroke-dasharray', '0 ' + C0);
      a.getBoundingClientRect();
      a.style.transition = `stroke-dasharray .5s cubic-bezier(.4,0,.2,1) ${d}s`; d += 0.12;
      requestAnimationFrame(() => a.setAttribute('stroke-dasharray', fin));
    });
  }

  let ST = null;            // persisted data
  const today = C.today();
  const U = {               // UI state (not persisted)
    screen: 'home', prev: 'home', accTab: (function () { try { const k = localStorage.getItem('cf.accTab'); return ['journal', 'ledger', 'trial', 'bs'].indexOf(k) >= 0 ? k : 'journal'; } catch (_) { return 'journal'; } })(), planTab: '', planM: 'rate', month: today.slice(0, 7), hide: false,
    rg: '7', ct: 'bar', from: today.slice(0, 7) + '-01', to: today, ledgerAcc: '1101', bsDate: today,
    listFrom: today.slice(0, 7) + '-01', listTo: today, listCat: '',
    taxYear: Number(today.slice(0, 4)), taxProject: true,
    open: { ob: false, coa: false }
  };
  let E = null;             // entry form

  // ---------- persistence ----------
  let saving = Promise.resolve();
  function persist() {
    saving = saving.then(() => Store.save(ST, LINK)).catch(() => toast('บันทึกลงเครื่องไม่สำเร็จ ลองสำรองข้อมูลไว้ก่อน'));
    if (SYNC) SYNC.changed();
    return saving;
  }

  // ---------- Google Sheets sync ----------
  const BOX = window.CFInbox;
  let LINK = null;          // { key, url, sheet, mark }: saved next to the state, only on this device
  let SYNC = null, syncMsg = '', syncBad = false, askDone = null, askOk = false;
  const linked = () => !!(LINK && LINK.url);
  const syncText = () => {
    if (!linked()) return 'บันทึกในแอปแล้วขึ้นตารางเอง ใช้ได้หลายเครื่อง';
    if (syncMsg) return syncMsg;
    if (LINK.v < window.CFSheets.VERSION) return 'อัปเดตโค้ดในตารางเพื่อแก้จากตารางได้ แตะเพื่อดูวิธี';
    const wait = BOX.waiting(ST); if (wait) return `มี ${wait} รายการจากตารางรอตรวจ`;
    const at = LINK.mark && LINK.mark.at;
    return at ? 'บันทึกในตารางแล้ว ' + new Date(at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'เชื่อมแล้ว';
  };
  const syncBanner = () => {
    if (syncBad && navigator.onLine !== false) return syncMsg;
    const n = linked() ? BOX.waiting(ST) : 0; return n ? `มี ${n} รายการจากตารางรอตรวจ` : '';
  };
  const calm = () => { const el = document.activeElement; return U.screen !== 'entry' && $('#sheet').hidden && !(el && /^(INPUT|SELECT)$/.test(el.tagName)); };
  const tookText = (n) => 'รับจากตารางแล้ว' + (n.add ? ` เพิ่ม ${n.add}` : '') + (n.edit ? ` แก้ ${n.edit}` : '') + ' รายการ';
  function syncPaint() {
    const a = $('#syncSub'), b = $('#syncBan');
    if (a) a.textContent = syncText();
    if (b) { b.hidden = !syncBanner(); b.firstElementChild.textContent = syncBanner(); }
  }
  const isBlank = (st) => !st.txns.length && JSON.stringify(st.accounts) === JSON.stringify(C.newState().accounts) && !Object.keys(st.budgets || {}).length;
  const stateSum = (st) => { const l = C.live(st), d = l.map((t) => t.date).sort().pop(); return `${l.length} รายการ${d ? ' ล่าสุดวันที่ ' + C.thDate(d, true) : ''}`; };
  function syncStart() {
    if (SYNC) SYNC.close();
    SYNC = null; syncMsg = ''; syncBad = false;
    if (!linked()) return;
    SYNC = window.CFSync.create({
      remote: window.CFSheets.open(LINK), mark: LINK.mark, state: () => ST, blank: isBlank, parse: (t) => C.importData(t),
      note: (mark) => { LINK.mark = mark; saving = saving.then(() => Store.save(ST, LINK)); return saving; },
      use: (st, mark) => {
        ST = st; LINK.mark = mark; saving = saving.then(() => Store.save(ST, LINK));
        if (calm()) render();
        toast('อัปเดตข้อมูลจากตารางแล้ว');
        return saving;
      },
      merge: (base, cur, mark) => {
        BOX.ingest(ST, base, cur); const n = BOX.settle(ST);
        LINK.mark = mark; saving = saving.then(() => Store.save(ST, LINK));
        if (n.add || n.edit) toast(tookText(n));
        if (calm()) render();
        return saving;
      },
      settle: () => { const n = BOX.settle(ST); if (n.add || n.edit) { toast(tookText(n)); if (calm()) render(); } },
      // asked only after the user taps, so it never interrupts an entry
      ask: (q) => {
        if (!askOk) return ''; askOk = false;
        return new Promise((res) => {
          sheet(`<h3>ข้อมูลสองชุดไม่ตรงกัน</h3><div class="small muted" style="line-height:1.6">มีการแก้ทั้งในเครื่องนี้และในอีกเครื่อง เลือกชุดที่จะใช้ต่อ อีกชุดเก็บไว้ในประวัติของตาราง ไม่ถูกลบ</div>
            <button class="btn row sb" style="height:auto;padding:10px 14px" data-act="syncPick" data-k="cloud"><span style="text-align:left">ใช้ชุดในตาราง<br><span class="xs muted">${stateSum(q.cloud)} · บันทึก ${new Date(q.at).toLocaleString('th-TH')}</span></span></button>
            <button class="btn row sb" style="height:auto;padding:10px 14px" data-act="syncPick" data-k="local"><span style="text-align:left">ใช้ชุดในเครื่องนี้<br><span class="xs muted">${stateSum(q.local)}</span></span></button>
            <button class="btn" data-act="closeSheet">ยังไม่เลือก</button>`);
          askDone = res;
        });
      },
      status: (t, bad) => { syncMsg = t; syncBad = !!bad; syncPaint(); }
    });
    SYNC.sync();
  }
  function linkSheet() {
    if (linked()) {
      sheet(`<h3>Google Sheets</h3><div class="small muted" style="line-height:1.6">${esc(syncText())}</div>
        ${LINK.v < window.CFSheets.VERSION ? `<div class="card col" style="background:var(--bg)"><div class="small" style="line-height:1.7">อัปเดตโค้ดเพื่อให้แก้และเพิ่มรายการในตารางได้<br>1. คัดลอกโค้ด แล้ววางแทนโค้ดเดิมใน Apps Script และบันทึก<br>2. กด Deploy → Manage deployments → ไอคอนดินสอ → Version เลือก New version → Deploy</div><button class="btn primary" data-act="linkScript">คัดลอกโค้ด</button></div>` : ''}
        ${BOX.waiting(ST) ? `<button class="btn primary" data-act="inbox">ตรวจ ${BOX.waiting(ST)} รายการจากตาราง</button>` : ''}
        ${LINK.sheet ? `<a class="btn row sb" style="text-decoration:none;color:inherit" target="_blank" rel="noopener" href="${esc(LINK.sheet)}">เปิดตาราง<span class="dim">›</span></a>` : ''}
        <button class="btn" data-act="syncNow">ซิงก์ตอนนี้</button>
        <button class="btn" data-act="linkCode">คัดลอกรหัสเชื่อมต่อสำหรับเครื่องอื่น</button>
        <div class="xs muted" style="line-height:1.6">ใครมีรหัสนี้จะอ่านและแก้ข้อมูลได้ อย่าส่งให้ผู้อื่น · แก้หรือเพิ่มแถวในชีต รายการ ได้ แอปรับเข้าเมื่อเปิดอยู่ ชีตสรุปและยอดบัญชีแก้ไม่ได้</div>
        <button class="btn danger" data-act="unlink">เลิกเชื่อมเครื่องนี้</button>`);
      return;
    }
    sheet(`<h3>เชื่อม Google Sheets</h3>
      <div class="small muted" style="line-height:1.7">1. สร้างไฟล์ใหม่ใน Google Sheets แล้วเปิดเมนู ส่วนขยาย → Apps Script (ทำในคอมจะง่ายกว่า)<br>2. ลบโค้ดเดิม วางโค้ดจากปุ่มนี้ แล้วกดบันทึก</div>
      <button class="btn" data-act="linkScript">คัดลอกโค้ด</button>
      <div class="small muted" style="line-height:1.7">3. กด Deploy → New deployment → Web app<br>ตั้ง Execute as เป็น Me และ Who has access เป็น Anyone แล้วกดอนุญาต<br>4. คัดลอก Web app URL มาวางที่นี่ หรือวางรหัสเชื่อมต่อจากเครื่องที่เชื่อมไว้แล้ว</div>
      ${field('Web app URL หรือรหัสเชื่อมต่อ', '<input class="input" id="linkIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec">')}
      <div class="bad" id="linkErr" style="text-align:left" hidden></div>
      <button class="btn primary" data-act="linkGo">เชื่อม</button>`);
  }
  function inboxSheet() {
    const b = ST.inbox; if (!b) { closeSheet(); return; }
    const amt = (r) => { const n = window.CFIO.parseNum(r[6]); return n > 0 ? C.fmt(Math.round(n * 100), { dec: 2 }) : esc(r[6]); };
    const line = (r) => `<div class="kv small"><span>${esc([r[0], r[2] || r[3], r[4]].filter(Boolean).join(' · '))}</span><span class="n">${amt(r)}</span></div>`;
    sheet(`<h3>รายการจากตาราง</h3>
      ${b.edits.slice(0, 30).map((e) => `<div class="card col" style="gap:6px;background:var(--bg)">${e.rows.map(line).join('')}<div class="xs" style="color:var(--amber-t)">${esc(e.msg || 'รอตรวจ')}</div>
        <div class="grid2"><button class="btn sm" data-act="inboxDrop" data-k="${esc(e.id)}">${e.isNew || e.clash === 'gone' ? 'ทิ้งแถวนี้' : 'ใช้ค่าในแอป'}</button>${e.clash ? `<button class="btn sm primary" data-act="inboxTake" data-k="${esc(e.id)}">ใช้ค่าจากตาราง</button>` : ''}</div></div>`).join('')}
      ${b.edits.length > 30 ? `<div class="xs muted">และอีก ${b.edits.length - 30} รายการ</div>` : ''}
      ${b.edits.some((e) => !e.clash) ? '<div class="xs muted" style="line-height:1.6">แถวที่ข้อมูลไม่ครบหรือผิด แก้ในตารางได้เลย แล้วแอปจะรับเข้าเอง</div>' : ''}
      ${b.del.length ? `<div class="card col" style="gap:6px;background:var(--bg)"><div class="small" style="font-weight:600">ถูกลบในตาราง ${b.del.length} รายการ</div>
        ${b.del.slice(0, 30).map((id) => { const t = BOX.txn(ST, id); return t ? `<div class="kv small"><span>${C.thDate(t.date)} · ${esc(t.name)}</span><span class="n">${C.fmt(C.txnTotal(t), { dec: 2 })}</span></div>` : ''; }).join('')}
        ${b.del.length > 30 ? `<div class="xs muted">และอีก ${b.del.length - 30} รายการ</div>` : ''}
        <div class="grid2"><button class="btn sm" data-act="inboxKeep">เก็บไว้</button><button class="btn sm danger" data-act="inboxDel">ลบในแอปด้วย</button></div></div>` : ''}`);
  }
  async function copyText(t, ok) {
    try { await navigator.clipboard.writeText(t); toast(ok); }
    catch (_) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); const y = document.execCommand('copy'); a.remove(); toast(y ? ok : 'คัดลอกไม่ได้'); }
  }

  // ---------- helpers ----------
  const m = (sat, o) => (U.hide ? '••••' : C.fmt(sat, o));
  const mb = (baht) => (U.hide ? '••••' : Number(baht).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const accts = (pred) => ST.accounts.filter((a) => !a.hidden && pred(a)).sort((a, b) => a.code.localeCompare(b.code));
  const payAccts = () => accts((a) => (a.g === 1 && a.sys !== 'wht' && !a.hold) || a.g === 2);
  const cashAccts = () => accts((a) => a.g === 1 && a.sys !== 'wht' && !a.hold);
  const dedAccts = () => accts((a) => (a.g === 1 && a.hold && !a.asset) || a.g === 2 || (a.g === 5 && !a.sys));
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
  function okPop(title, sub) {
    const old = $('.okpop'); if (old) old.remove();
    const el = document.createElement('div'); el.className = 'okpop'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="box"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="c" pathLength="1" cx="32" cy="32" r="28" fill="none" stroke="#0E9F6E" stroke-width="4" transform="rotate(-90 32 32)"/><path class="k" pathLength="1" d="M20 33l8 8 16-17" fill="none" stroke="#3DD598" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="t">${esc(title)}</div><div class="s mono">${esc(sub || '')}</div></div>`;
    $('#app').appendChild(el);
    setTimeout(() => el.classList.add('out'), RM ? 900 : 1050);
    setTimeout(() => el.remove(), RM ? 1100 : 1300);
  }
  // asteroid hit when paying a debt; closed=true -> full explosion
  function debtPop(name, no, before, after) {
    if (RM) { okPop(after <= 0 ? 'ปิดหนี้ ' + name + ' แล้ว' : 'ชำระหนี้แล้ว', no); return; }
    const old = $('.dpop'); if (old) old.remove();
    const closed = after <= 0, el = document.createElement('div'); el.className = 'dpop'; el.setAttribute('role', 'status');
    el.innerHTML = `<canvas></canvas><div class="t">${closed ? 'ปิดหนี้ ' + esc(name) + ' แล้ว' : 'ชำระ ' + esc(name)}</div><div class="s">${closed ? 'หนี้ก้อนนี้หมดแล้ว' : 'เหลือ ' + C.fmt(after)}</div><div class="s mono">${esc(no)}</div>`;
    $('#app').appendChild(el);
    const cv = el.querySelector('canvas'), ctx = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
    const W = el.clientWidth, H = el.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
    const cx = W / 2, cy = H / 2 - 40, R0 = 46, R1 = closed ? 0 : Math.max(18, R0 * Math.sqrt(after / Math.max(before, 1)));
    const N = 12, shp = Array.from({ length: N }, (_, i) => 0.78 + 0.22 * (Math.sin(i * 2.7 + 1.3) * 0.5 + 0.5));
    const rock = (x, y, r, rot) => {
      const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r * 1.1);
      g.addColorStop(0, '#BFB1A1'); g.addColorStop(0.6, '#6E6259'); g.addColorStop(1, '#2A2420'); ctx.fillStyle = g;
      ctx.beginPath(); shp.forEach((k, i) => { const a = rot + i / N * 6.283; ctx.lineTo(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k); }); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.arc(x + r * 0.25, y + r * 0.1, r * 0.22, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(x - r * 0.25, y + r * 0.35, r * 0.12, 0, 7); ctx.fill();
    };
    const parts = [], frags = [];
    const boom = () => {
      const n = closed ? 90 : 22;
      for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, v = (closed ? 5 : 2.4) * Math.random() + 0.6; parts.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, s: Math.random() * 2 + 1, c: closed ? ['#FFD23F', '#4BE3A6', '#FFF4C2', '#FF9A2E'][k % 4] : '#A89C8F' }); }
      const nf = closed ? 7 : 2;
      for (let k = 0; k < nf; k++) { const a = closed ? k / nf * 6.283 + 0.3 : -0.6 + k * 1.1, v = closed ? 3.2 : 2; frags.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: closed ? 12 + (k % 3) * 4 : 9, rot: k, l: 1 }); }
    };
    const T = closed ? 2300 : 1500, hitAt = 380; let t0 = null, hit = false;
    vib(closed ? [20, 40, 30] : 12);
    const draw = (ts) => {
      if (t0 == null) t0 = ts; const t = ts - t0; ctx.clearRect(0, 0, W, H);
      if (t >= hitAt && !hit) { hit = true; boom(); }
      if (closed && hit) { const q = Math.min(1, (t - hitAt) / 600); ctx.strokeStyle = `rgba(255,214,120,${1 - q})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 20 + q * 140, 0, 7); ctx.stroke();
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 90); g.addColorStop(0, `rgba(255,230,150,${0.7 * (1 - q)})`); g.addColorStop(1, 'rgba(255,200,80,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 90, 0, 7); ctx.fill(); }
      const shake = t < hitAt ? (t / hitAt) * 4 : Math.max(0, 1 - (t - hitAt) / 250) * 3;
      const r = !hit ? R0 : closed ? 0 : R1 + (R0 - R1) * Math.max(0, 1 - (t - hitAt) / 260);
      if (r > 0) {
        rock(cx + (Math.random() - 0.5) * shake * 2, cy + (Math.random() - 0.5) * shake * 2, r, t / 900);
        if (t > hitAt * 0.55 && !hit) { ctx.strokeStyle = 'rgba(255,190,120,.85)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - 6, cy - 22); ctx.lineTo(cx + 3, cy - 6); ctx.lineTo(cx - 4, cy + 6); ctx.lineTo(cx + 8, cy + 20); ctx.stroke(); }
      }
      frags.forEach((f) => { f.x += f.vx; f.y += f.vy; f.vy += 0.04; f.l -= closed ? 0.012 : 0.02; ctx.globalAlpha = Math.max(0, f.l); rock(f.x, f.y, f.r, f.rot += 0.08); ctx.globalAlpha = 1; });
      parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vx *= 0.97; p.vy *= 0.97; p.l -= closed ? 0.012 : 0.022; ctx.globalAlpha = Math.max(0, p.l); ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, p.s, p.s); ctx.globalAlpha = 1; });
      if (t < T) requestAnimationFrame(draw); else { el.classList.add('out'); setTimeout(() => el.remove(), 220); }
    };
    requestAnimationFrame(draw);
  }
  const vib = (n) => { try { navigator.vibrate && navigator.vibrate(n); } catch (_) {} };

  let closeT = null;
  function sheet(html) {
    clearTimeout(closeT);
    const w = $('#sheet'), sh = w.querySelector('.sheet');
    w.classList.remove('closing'); sh.style.transform = ''; sh.classList.remove('drag', 'settled');
    sh.innerHTML = '<div class="grab"></div>' + html; sh.scrollTop = 0; w.hidden = false;
  }
  function closeSheet() {
    if (askDone) { const f = askDone; askDone = null; f(''); }
    const w = $('#sheet'); if (w.hidden) return;
    const done = () => { w.hidden = true; w.classList.remove('closing'); w.style.zIndex = ''; w.querySelector('.sheet').style.transform = ''; };
    if (RM) { done(); return; }
    w.classList.add('closing'); clearTimeout(closeT); closeT = setTimeout(done, 190);
  }
  (function () {
    const sh = $('#sheet .sheet'); let y0 = null, dy = 0, t0 = 0;
    // once the sheet has slid up, switch its entry animation off for good: otherwise touching the top of the sheet
    // (the drag zone) restarts it, the sheet jumps down under the finger and the tap lands on the backdrop and closes it
    sh.addEventListener('animationend', (e) => { if (e.target === sh && e.animationName === 'sheetUp') sh.classList.add('settled'); });
    sh.addEventListener('pointerdown', (e) => {
      if (sh.scrollTop > 0 || e.target.closest('input,select,textarea')) return;
      if (e.clientY - sh.getBoundingClientRect().top > 70) return;
      y0 = e.clientY; dy = 0; t0 = Date.now(); sh.classList.add('drag');
    });
    window.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; });
    const end = () => {
      if (y0 == null) return; y0 = null; sh.classList.remove('drag');
      const fast = dy > 40 && Date.now() - t0 < 250;
      if (dy > 110 || fast) { sh.style.transition = 'transform .18s ease-in'; sh.style.transform = 'translateY(100%)'; setTimeout(() => { sh.style.transition = ''; const w = $('#sheet'); w.hidden = true; w.style.zIndex = ''; sh.style.transform = ''; }, 180); }
      else { sh.style.transition = 'transform .3s cubic-bezier(.2,1.3,.4,1)'; sh.style.transform = ''; setTimeout(() => { sh.style.transition = ''; }, 300); }
    };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  })();

  // ---------- render ----------
  function render() {
    const v = $('#view');
    const fn = SCREENS[U.screen] || SCREENS.home;
    const oc = $('#accChips'), chipX = oc ? oc.scrollLeft : null;
    v.innerHTML = fn();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.to === U.screen || (U.screen === 'plan' && t.dataset.to === 'acc')));
    if (LENS) LENS.sync();
    const fresh = lastScreen !== U.screen; lastScreen = U.screen;
    if (U.screen === 'home') U.justSaved = false;
    countUp(v, fresh); drawArcs(v);
    if (window.CFOrbit) {
      const cv = $('#orbitCv');
      if (cv) {
        const ms = U.month + '-01', me = C.monthEnd(U.month), pm = C.shiftMonth(U.month, -1);
        const prev = {}; C.expenseByCat(ST, pm + '-01', C.monthEnd(pm)).forEach((c) => { prev[c.code] = c.v; });
        const bud = ST.budgets || {};
        const cats = C.expenseByCat(ST, ms, me).map((c) => ({ name: c.name, v: c.v, prev: prev[c.code] || 0, budget: bud[c.code] || 0 }));
        CFOrbit.mount(cv, $('#orbitInfo'), { inc: C.periodTotals(ST, ms, me).inc, cats: cats, hide: U.hide });
      } else CFOrbit.unmount();
    }
    if (U.screen === 'entry') entryRefresh();
    const c = $('#accChips');
    if (c) {
      // 3 copies of the menu -> endless loop; keep the view inside the middle copy
      const n = c.children.length / 3, setW = c.children[n].offsetLeft - c.children[0].offsetLeft;
      const centerOf = (b) => b.offsetLeft + b.offsetWidth / 2;
      const ons = Array.prototype.filter.call(c.children, (b) => b.classList.contains('on'));
      const mid = (chipX == null ? setW : chipX) + c.clientWidth / 2;
      const ch = ons.slice().sort((a, b) => Math.abs(centerOf(a) - mid) - Math.abs(centerOf(b) - mid))[0];
      const x = centerOf(chipX == null ? ons[1] : ch) - c.clientWidth / 2;
      const norm = () => { if (c.scrollLeft < setW * 0.5) c.scrollLeft += setW; else if (c.scrollLeft > setW * 1.5) c.scrollLeft -= setW; };
      let t = null; c.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(norm, 160); }, { passive: true });
      if (chipX == null || RM) { c.scrollLeft = x; norm(); }
      else { c.scrollLeft = chipX; requestAnimationFrame(() => c.scrollTo({ left: x, behavior: 'smooth' })); }
    }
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
    const last = Number(C.monthEnd(ym).slice(8)), b = [];
    for (let d = 1; d <= last; d++) { const ds = ym + '-' + String(d).padStart(2, '0'); b.push({ label: String(d), from: ds, to: ds }); }
    return { title: C.thMonth(ym) + ' (รายวัน)', rows: C.flow(ST, b) };
  }
  function chartSVG(rows, type) {
    const padL = 28, FW = 320, W = FW - padL, H = 98, top = 8, base = 80, ph = base - top, n = rows.length, cw = W / n;
    const raw = Math.max(1, ...rows.map((r) => Math.max(r.inc, r.exp)));
    // nice scale: top tick = 1/2/2.5/5 x 10^k (in baht), gridlines at half and top
    const nice = (v) => { const b = v / 100, p = Math.pow(10, Math.floor(Math.log10(Math.max(b, 1)))); const k = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * p >= b); return k * p * 100; };
    const mx = nice(raw);
    const y = (v) => base - Math.max(0, v) / mx * ph;
    const lab = (v) => { const b = v / 100; return b >= 1000 ? (b / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k' : String(Math.round(b)); };
    let g = '', ax = '';
    [0.5, 1].forEach((f) => {
      g += `<line x1="0" x2="${W}" y1="${base - ph * f}" y2="${base - ph * f}" stroke="#22262E"/>`;
      ax += `<text class="yl" x="${padL - 5}" y="${base - ph * f + 3}" text-anchor="end">${lab(mx * f)}</text>`;
    });
    ax += `<text class="yl" x="${padL - 5}" y="${base + 3}" text-anchor="end">0</text>`;
    g += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#2E333D"/>`;
    if (type === 'line') {
      const pts = (k) => rows.map((r, i) => `${(i + 0.5) * cw},${y(r[k]).toFixed(1)}`).join(' ');
      g += `<polyline class="gl" pathLength="1" points="${pts('inc')}" fill="none" stroke="#0E9F6E" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      g += `<polyline class="gl" style="animation-delay:.1s" pathLength="1" points="${pts('exp')}" fill="none" stroke="#E5534B" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      rows.forEach((r, i) => {
        const dl = `style="animation-delay:${(0.1 + i / n * 0.7).toFixed(2)}s"`;
        const rr = n > 10 ? 1.8 : 3.2;
        g += `<circle class="gd" ${dl} cx="${(i + 0.5) * cw}" cy="${y(r.inc)}" r="${rr}" fill="#0E9F6E"/><circle class="gd" ${dl} cx="${(i + 0.5) * cw}" cy="${y(r.exp)}" r="${rr}" fill="#E5534B"/>`;
      });
    } else {
      const bw = n > 10 ? Math.max(1.6, cw * 0.36) : Math.min(14, cw * 0.32);
      rows.forEach((r, i) => {
        const cx = (i + 0.5) * cw;
        const hi = r.inc > 0 ? Math.max(2, base - y(r.inc)) : 0, he = r.exp > 0 ? Math.max(2, base - y(r.exp)) : 0;
        const dl = ` style="animation-delay:${(i * (n > 10 ? 0.015 : 0.05)).toFixed(3)}s"`;
        const gap = n > 10 ? 0.4 : 1, rx = n > 10 ? 1 : 2.5;
        if (hi) g += `<rect class="gb"${dl} x="${cx - bw - gap}" y="${base - hi}" width="${bw}" height="${hi}" rx="${rx}" fill="#0E9F6E"/>`;
        if (he) g += `<rect class="gb"${dl} x="${cx + gap}" y="${base - he}" width="${bw}" height="${he}" rx="${rx}" fill="#E5534B"/>`;
      });
    }
    const many = n > 10;
    rows.forEach((r, i) => {
      const d = i + 1;
      if (!many || d === 1 || d % 5 === 0 || d === n) {
        if (many && d === n && n % 5 !== 0 && n - Math.floor(n / 5) * 5 < 3) return; // avoid crowding e.g. 30 & 31
        g += `<text x="${(i + 0.5) * cw}" y="${H - 6}" text-anchor="middle">${esc(r.label)}</text>`;
      }
    });
    return `<svg class="chart" viewBox="0 0 ${FW} ${H}" role="img" aria-label="กราฟเงินเข้าและเงินออก สเกลสูงสุด ${lab(mx)} บาท">${ax}<g transform="translate(${padL},0)">${g}</g></svg>`;
  }
  const PALETTE = ['#3DD598', '#5B82FF', '#E8833A', '#C2AEFF', '#6B7280'];
  function donut(cats) {
    const isOther = (c) => /^อื่น\s*ๆ?$/.test(String(c.name).trim()), named = cats.filter((c) => !isOther(c));
    const top = named.slice(0, 4), rest = named.slice(4).concat(cats.filter(isOther)).reduce((s, c) => s + c.v, 0);
    const items = top.concat(rest ? [{ name: 'อื่น ๆ', v: rest }] : []);
    const tot = items.reduce((s, c) => s + c.v, 0), Cc = 2 * Math.PI * 40;
    let off = 0, arcs = '';
    items.forEach((c, i) => {
      const len = c.v / tot * Cc, gap = items.length > 1 ? Math.min(1.2, len / 3) : 0;
      arcs += `<circle data-arc cx="50" cy="50" r="40" fill="none" stroke="${PALETTE[i]}" stroke-width="14" stroke-dasharray="${(len - gap).toFixed(2)} ${Cc.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += len;
    });
    const leg = items.map((c, i) => `<div class="leg-item"><span class="sw" style="background:${PALETTE[i]};width:10px;height:10px;border-radius:3px"></span><span class="nm">${esc(c.name)}</span><span class="n muted">${Math.round(c.v / tot * 100)}%</span></div>`).join('');
    return `<div class="donut-row"><div class="donut-wrap"><svg width="100" height="100" viewBox="0 0 100 100" style="transform:rotate(-90deg)" aria-hidden="true">${arcs}</svg>
      <div class="donut-mid"><span class="xs muted">รวม</span><span class="n" style="font-size:15px;font-weight:600" data-cu="donut" data-v="${tot}">${m(tot)}</span></div></div>
      <div class="col" style="flex:1;min-width:0;gap:7px">${leg}</div></div>`;
  }
  const LOGO = `<svg width="28" height="28" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)" fill="none" stroke-width="13"><circle cx="50" cy="50" r="32" stroke="#3DD598" stroke-dasharray="86 201"/><circle cx="50" cy="50" r="32" stroke="#5B82FF" stroke-dasharray="54 201" stroke-dashoffset="-91"/><circle cx="50" cy="50" r="32" stroke="#E8833A" stroke-dasharray="46 201" stroke-dashoffset="-150"/></g><path d="M39 50l8 8 15-15" stroke="#ECEEF2" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
  // ---------- living logo ----------
  function logoMode(pt) {
    const d = new Date(), md = (d.getMonth() + 1) * 100 + d.getDate(), td = C.today();
    const demo = U.fxDemo || '';
    const fx = { moon: false, pay: false, newyear: false, songkran: false, warn: pt.net < 0 };
    if (demo === 'warn') fx.warn = true; else if (demo) fx[demo] = true;
    if (!demo) {
      fx.moon = d.getHours() === 0;
      fx.newyear = md >= 1231 || md <= 103;
      fx.songkran = md >= 413 && md <= 415;
      fx.pay = C.live(ST).some((t) => t.kind === 'inc' && t.date === td && t.lines.some((l) => (C.acct(ST, l.a) || {}).tax === '40(1)'));
    }
    return fx;
  }
  function logoSVG(fx, spin) {
    const S = 36;
    let core;
    if (fx.moon) {
      core = `<defs><mask id="lgMoon"><rect x="0" y="0" width="100" height="100" fill="#fff"/><circle cx="66" cy="38" r="30" fill="#000"/></mask></defs><g class="lg-moon"><circle cx="50" cy="50" r="40" fill="#FFE9B0" opacity=".18" mask="url(#lgMoon)"/><circle cx="50" cy="50" r="34" fill="#F4EBD0" mask="url(#lgMoon)"/>
        <circle cx="22" cy="22" r="3" fill="#ECEEF2" class="lg-tw"/><circle cx="84" cy="80" r="2.5" fill="#ECEEF2" class="lg-tw" style="animation-delay:.8s"/><circle cx="90" cy="20" r="2" fill="#ECEEF2" class="lg-tw" style="animation-delay:1.5s"/></g>`;
    } else {
      const mark = fx.warn
        ? `<path class="lg-tick" pathLength="1" d="M50 33v22" stroke="#FF8A3D" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="50" cy="67" r="4.2" fill="#FF8A3D"/>`
        : `<path class="lg-tick" pathLength="1" d="M39 50l8 8 15-15" stroke="#3DD598" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
      core = `<g class="lg-ring"><g transform="rotate(-90 50 50)" fill="none" stroke-width="13"><circle cx="50" cy="50" r="32" stroke="#3DD598" stroke-dasharray="86 201"/><circle cx="50" cy="50" r="32" stroke="#5B82FF" stroke-dasharray="54 201" stroke-dashoffset="-91"/><circle cx="50" cy="50" r="32" stroke="#E8833A" stroke-dasharray="46 201" stroke-dashoffset="-150"/></g></g>${mark}`;
    }
    let deco = '';
    if (fx.pay) deco += [0, 1, 2].map((i) => `<g class="lg-coin" style="animation-delay:${i * 0.7}s"><circle cx="${38 + i * 12}" cy="-6" r="7" fill="#FFD23F" stroke="#B8860B" stroke-width="2"/><text x="${38 + i * 12}" y="-3" text-anchor="middle" font-size="9" font-weight="700" fill="#8A5A00">฿</text></g>`).join('');
    if (fx.newyear) deco += [0, 1].map((k) => `<g class="lg-fw" style="animation-delay:${k * 0.9}s;transform-origin:${k ? 96 : 6}px ${k ? 4 : 10}px">` + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = a * Math.PI / 180, cx = k ? 96 : 6, cy = k ? 4 : 10; return `<line x1="${cx + Math.cos(r) * 4}" y1="${cy + Math.sin(r) * 4}" x2="${cx + Math.cos(r) * 13}" y2="${cy + Math.sin(r) * 13}" stroke="${['#FFD23F', '#FF6FB1', '#6EA8FF', '#4BE3A6'][(a / 45) % 4]}" stroke-width="3" stroke-linecap="round"/>`; }).join('') + '</g>').join('');
    if (fx.songkran) deco += [[-14, 30], [112, 40], [8, 100], [96, 98], [50, -12]].map(([x, y], i) => `<path class="lg-drop" style="animation-delay:${i * 0.25}s" d="M${x} ${y - 7} q6 8 0 12 q-6 -4 0 -12z" fill="#6EA8FF" stroke="#BFE0FF" stroke-width="1"/>`).join('');
    return `<svg class="lg ${spin ? 'spin' : ''}" width="${S}" height="${S}" viewBox="0 0 100 100" aria-hidden="true" style="overflow:visible">${core}${deco}</svg>`;
  }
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
    const needBackup = !fresh && !linked() && (!lb || (Date.now() - lb) > 30 * 864e5);
    return `<div class="page home">
      <div class="row sb"><div class="row">${logoSVG(logoMode(pt), U.justSaved)}<span class="brand">Cashfull</span></div>
        <button class="iconbtn" data-act="hide" aria-label="ซ่อนหรือแสดงตัวเลข">${U.hide ? EYE_OFF : EYE}</button></div>
      <button class="banner" id="syncBan" data-act="syncTap" ${syncBanner() ? '' : 'hidden'}><span>${esc(syncBanner())}</span><span>›</span></button>
      ${needBackup ? `<button class="banner" data-act="backup"><span>ยังไม่ได้สำรองข้อมูล${lb ? 'มากกว่า 30 วัน' : ''} แตะเพื่อสำรองตอนนี้</span><span>›</span></button>` : ''}
      ${fresh ? `<div class="card col"><div style="font-weight:600">เริ่มต้นใช้ Cashfull</div>
        <div class="small muted" style="line-height:1.6">1. ตั้งยอดยกมา: ใส่เงินที่มีอยู่ตอนนี้ในแต่ละบัญชี<br>2. กดปุ่ม + เพื่อบันทึกรายการแรก (กดค้างเพื่อเลือกรายรับหรือโอน)</div>
        <button class="btn primary" data-act="goOpening">ตั้งยอดยกมา</button></div>` : ''}
      <div class="monthbar"><button data-act="month" data-k="-1" aria-label="เดือนก่อน">‹</button><span>${C.thMonth(U.month)}</span><button data-act="month" data-k="1" aria-label="เดือนถัดไป">›</button></div>
      <div class="grid2" style="gap:8px">
        <div class="stat"><div class="k">รายรับเดือนนี้</div><div class="v n pos" data-cu="inc" data-v="${pt.inc}">${m(pt.inc)}</div>${(() => { const o = ST.accounts.find((a) => a.name === 'ค่าล่วงเวลา (OT)'); const v = o ? C.balance(ST, o.code, ms, me) : 0; return v > 0 ? `<div class="xs muted">รวม OT ${m(v)}</div>` : ''; })()}</div>
        <div class="stat"><div class="k">รายจ่ายเดือนนี้</div><div class="v n neg" data-cu="exp" data-v="${pt.exp}">${m(pt.exp)}</div></div>
      </div>
      ${fresh ? '' : planStrip()}
      <div class="card orbitcard">
        <div class="row sb"><span style="font-size:13px;font-weight:500">รายจ่ายตามหมวด</span><span class="small muted">เหลือเก็บ <span class="n ${pt.net >= 0 ? 'pos' : 'neg'}" data-cu="net" data-v="${pt.net}">${m(pt.net)}</span></span></div>
        ${cats.length ? '<canvas id="orbitCv" aria-label="ดาวเคราะห์รายจ่ายแต่ละหมวดโคจรรอบรายรับ แตะดาวเพื่อดูรายละเอียด"></canvas><div id="orbitInfo" class="orbitinfo small"></div>' : '<div class="empty" style="margin:auto">ยังไม่มีรายจ่ายในเดือนนี้</div>'}
      </div>
      <div class="card col flowcard" style="gap:8px">
        <div class="row sb"><div class="col" style="gap:0"><span style="font-size:13px;font-weight:500">กระแสเงิน</span><span class="xs muted"><span class="pos">เข้า <b class="n" style="font-weight:500">${m(fd.rows.reduce((s, r) => s + r.inc, 0))}</b></span> · <span class="neg">ออก <b class="n" style="font-weight:500">${m(fd.rows.reduce((s, r) => s + r.exp, 0))}</b></span></span></div>
          <div class="seg" style="grid-template-columns:repeat(2,34px);padding:2px;border-radius:10px">
            <button class="${U.ct === 'bar' ? 'on' : ''}" style="height:30px;border-radius:8px" data-act="ct" data-k="bar" aria-label="กราฟแท่ง"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 20V11M12 20V5M18 20v-6"/></svg></button>
            <button class="${U.ct === 'line' ? 'on' : ''}" style="height:30px;border-radius:8px" data-act="ct" data-k="line" aria-label="กราฟเส้น"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/></svg></button>
          </div></div>
        <div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr));padding:2px">
          ${[['7', '7 วัน'], ['this', 'เดือนนี้'], ['last', 'เดือนก่อน']].map(([k, t]) => `<button class="${U.rg === k ? 'on' : ''}" style="height:30px;font-size:12px" data-act="rg" data-k="${k}">${t}</button>`).join('')}
        </div>
        ${chartSVG(fd.rows, U.ct)}
      </div>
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
      split: false, splits: [], wht: '', ss: '', ot: '', deds: [], ssTouched: false, guessed: false, touchedCat: false, touchedAcc: false
    };
    if (kind === 'exp' && !C.acct(ST, E.cat) && ex) E.cat = ex.code;
  }
  const s2str = (v) => (v ? String(v / 100) : '');
  function loadEntry(t) {
    const f = t.form;
    newEntry(t.kind);
    Object.assign(E, { editId: t.id, date: t.date, name: t.name, amount: String(f.amount / 100) });
    if (t.kind === 'exp') { E.acc = f.acc; E.cat = f.cat || E.cat; if (f.splits && f.splits.length) { E.split = true; E.splits = f.splits.map((s) => ({ cat: s.cat, amt: s2str(s.amount) })); } }
    if (t.kind === 'inc') { E.acc = f.acc; E.cat = f.cat; E.wht = s2str(f.wht); E.ss = s2str(f.ss); E.ot = s2str(f.ot); E.deds = (f.deds || []).map((d) => ({ a: d.a, amt: s2str(d.amount) })); E.ssTouched = true; }
    if (t.kind === 'tr') { E.from = f.from; E.to = f.to; }
    E.touchedCat = E.touchedAcc = true;
  }
  const is401 = () => E.kind === 'inc' && (C.acct(ST, E.cat) || {}).tax === '40(1)';
  function formFromE() {
    const f = { date: E.date, name: E.name, amount: S(E.amount) };
    if (E.kind === 'exp') { f.acc = E.acc; if (E.split) f.splits = E.splits.map((s) => ({ cat: s.cat, amount: S(s.amt) })).filter((s) => s.amount > 0); else f.cat = E.cat; }
    if (E.kind === 'inc') {
      f.cat = E.cat; f.acc = E.acc; const p = is401();
      f.wht = p ? S(E.wht) : 0; f.ss = p ? S(E.ss) : 0;
      if (p && S(E.ot) > 0) { f.ot = S(E.ot); f.otCat = (ST.accounts.find((a) => a.code === '4103' || a.name === 'ค่าล่วงเวลา (OT)') || { code: '4103' }).code; }
      if (p) { const d = E.deds.map((x) => ({ a: x.a, amount: S(x.amt) })).filter((x) => x.amount > 0); if (d.length) f.deds = d; }
    }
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
      if (!E.split) fields += field('หมวด', `<select class="select" id="eCat" data-in="eCat">${opts(expCats(), E.cat)}</select><div class="xs budhint" id="budHint"></div>`);
      fields += field('จ่ายจาก', `<select class="select" id="eAcc" data-in="eAcc">${opts(payAccts(), E.acc)}</select>`);
    } else if (k === 'inc') {
      fields += field('หมวด', `<select class="select" id="eCat" data-in="eCat">${opts(incCats(), E.cat)}</select>`);
      fields += field('รับเข้า', `<select class="select" id="eAcc" data-in="eAcc">${opts(cashAccts(), E.acc)}</select>`);
    } else {
      fields += field('จาก', `<select class="select" data-in="eFrom">${opts(payAccts(), E.from)}</select>`);
      fields += field('ไปยัง', `<select class="select" data-in="eTo">${opts(payAccts(), E.to)}</select>`);
    }
    const extra = k === 'inc' && is401() ? `<div class="slip col">
        <div class="xs muted">สลิปเงินเดือน · ช่องจำนวนเงินด้านบน = เงินเดือนก่อนหัก</div>
        <div class="grid2">${field('ค่าล่วงเวลา (OT)', `<input class="input n" inputmode="decimal" data-in="eOt" value="${esc(E.ot)}" placeholder="0">`)}${field('ภาษีหัก ณ ที่จ่าย', `<input class="input n" inputmode="decimal" data-in="eWht" value="${esc(E.wht)}" placeholder="0">`)}</div>
        ${field('ประกันสังคม' + (E.ssTouched ? '' : ' · คำนวณให้ 5% สูงสุด ' + C.fmt(C.ssAuto(99999999, E.date.slice(0, 4)))), `<input class="input n" id="eSs" inputmode="decimal" data-in="eSs" value="${esc(E.ss)}" placeholder="0">`)}
        ${E.deds.map((d, i) => `<div class="splitrow"><select class="select" style="flex:1" data-in="dedA" data-i="${i}" aria-label="หักเข้าบัญชี">${opts(dedAccts(), d.a)}</select><input class="input n" inputmode="decimal" data-in="dedAmt" data-i="${i}" value="${esc(d.amt)}" placeholder="0" aria-label="จำนวนเงิน"><button class="link" style="width:32px;font-size:20px;color:var(--muted)" data-act="dedDel" data-i="${i}" aria-label="ลบรายการหัก">×</button></div>`).join('')}
        <button class="btn sm" style="border-style:dashed;color:var(--amber-t)" data-act="dedAdd">+ รายการหักอื่น (เช่น เงินประกันการทำงาน)</button>
        <div class="slipsum" id="slipSum"></div></div>` : k === 'inc' ? `<button class="btn sm" style="border-style:dashed;color:var(--green-t)" data-act="toSalary">บันทึกเงินเดือนแบบสลิป (OT, ประกันสังคม, รายการหัก)</button>` : '';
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
    // budget hint under the expense category
    const bh = $('#budHint');
    if (bh) {
      const b = (ST.budgets || {})[E.cat] || 0;
      if (!b || E.kind !== 'exp') bh.innerHTML = '';
      else {
        const ym = E.date.slice(0, 7); let u = budgetUse(ym)[E.cat] || 0;
        if (E.editId) { const o = ST.txns.find((x) => x.id === E.editId); if (o && !o.void && o.date.slice(0, 7) === ym) u -= o.lines.filter((l) => l.a === E.cat).reduce((a, l) => a + l.dr - l.cr, 0); }
        const left = b - u, after = left - S(E.amount);
        bh.innerHTML = after < 0 ? `<span class="neg">งบ${esc(C.accName(ST, E.cat))}เดือนนี้เหลือ ${C.fmt(Math.max(0, left))} · บันทึกแล้วจะเกินงบ ${C.fmt(-after)}</span>`
          : `<span class="muted">งบ${esc(C.accName(ST, E.cat))}เดือนนี้เหลือ ${C.fmt(left)}${S(E.amount) ? ' · หลังบันทึกเหลือ ' + C.fmt(after) : ''}</span>`;
      }
    }
    // payslip: auto social security + net summary
    if (E.kind === 'inc' && is401()) {
      if (!E.ssTouched) { E.ss = s2str(C.ssAuto(S(E.amount), E.date.slice(0, 4))); const si = $('#eSs'); if (si && document.activeElement !== si) si.value = E.ss; }
      const sm = $('#slipSum');
      if (sm) {
        const gross = S(E.amount) + S(E.ot), ded = S(E.wht) + S(E.ss) + E.deds.reduce((x, d) => x + S(d.amt), 0);
        sm.innerHTML = `<div class="kv"><span>รายได้รวม${S(E.ot) ? ' (รวม OT ' + C.fmt(S(E.ot)) + ')' : ''}</span><span class="n pos">${C.fmt(gross)}</span></div><div class="kv"><span>หักรวม</span><span class="n neg">−${C.fmt(ded)}</span></div><div class="kv b"><span>เข้าบัญชี</span><span class="n">${C.fmt(gross - ded)}</span></div>`;
      }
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
    persist(); vib(12); U.justSaved = true;
    const wasEdit = !!E.editId;
    okPop(wasEdit ? 'แก้ไขแล้ว' : 'บันทึกแล้ว', t.no);
    if (wasEdit) { E = null; go(U.prev === 'entry' ? 'list' : U.prev); }
    else { const k = E.kind; newEntry(k); render(); }
  }

  // ----- accounts -----
  SCREENS.acc = function () {
    const tabs = [['journal', 'สมุดรายวัน'], ['ledger', 'แยกประเภท'], ['trial', 'งบทดลอง'], ['bs', 'งบดุล']]
      .map(([k, t]) => `<button class="${U.accTab === k ? 'on' : ''}" data-act="accTab" data-k="${k}">${t}</button>`).join('');
    const range = `<div class="grid2">${field('ตั้งแต่วันที่', dateIn('from', U.from))}${field('ถึงวันที่', dateIn('to', U.to))}</div>`;
    let body = '';
    if (U.accTab === 'journal') body = range + journalView();
    if (U.accTab === 'ledger') body = range + ledgerView();
    if (U.accTab === 'trial') body = range + trialView();
    if (U.accTab === 'bs') body = bsView();
    return `<div class="page"><div class="row sb"><div class="h1">บัญชี</div><button class="link" data-act="go" data-to="plan">แผนการเงิน ›</button></div>
      <div class="seg" style="grid-template-columns:repeat(4,minmax(0,1fr))">${tabs}</div>${body}</div>`;
  };

  // ----- financial plan: budget, debts, assets, tax -----
  const PLAN = [['budget', 'งบประมาณ'], ['debt', 'หนี้'], ['asset', 'ทรัพย์สิน'], ['tax', 'ภาษี']];
  // headline figure for each tool, shared by the plan hub and the home strip
  function planStats() {
    const ym = today.slice(0, 7), B = ST.budgets || {}, used = budgetUse(ym);
    const codes = Object.keys(B).filter((c) => B[c] > 0 && C.acct(ST, c));
    const tb = codes.reduce((a, c) => a + B[c], 0), tu = codes.reduce((a, c) => a + (used[c] || 0), 0);
    const debts = C.debts(ST, today), dTot = debts.reduce((a, d) => a + Math.max(0, d.bal), 0);
    const late = debts.filter((d) => dueInfo(d).late).length, soon = debts.filter((d) => dueInfo(d).cls === 'warn').length;
    const assets = C.assets(ST, today).filter((a) => !a.sold), aTot = assets.reduce((a, x) => a + x.val, 0);
    const y = Number(today.slice(0, 4)), tx = C.computeTax(ST, y, { project: true }), hasInc = Object.keys(tx.by).length > 0;
    return {
      budget: codes.length ? { v: m(Math.abs(tb - tu)), cls: tb - tu < 0 ? 'neg' : '', k: tb - tu < 0 ? 'เกินงบ' : 'งบเหลือ', sub: 'ใช้ไป ' + Math.round(tu / tb * 100) + '% ของ ' + m(tb) } : { v: '–', k: 'งบเหลือ', sub: 'ยังไม่ได้ตั้งงบ' },
      debt: debts.length ? { v: m(dTot), cls: dTot > 0 ? 'neg' : 'pos', k: 'หนี้คงเหลือ', sub: late ? `<span class="neg">เลยกำหนด ${late} รายการ</span>` : soon ? `<span style="color:var(--amber-t)">ใกล้ครบกำหนด ${soon} รายการ</span>` : debts.filter((d) => d.bal > 0).length + ' รายการ' } : { v: '–', k: 'หนี้คงเหลือ', sub: 'ยังไม่มีหนี้ในระบบ' },
      asset: assets.length ? { v: m(aTot), k: 'มูลค่าทรัพย์สิน', sub: assets.length + ' รายการ' } : { v: '–', k: 'มูลค่าทรัพย์สิน', sub: 'ยังไม่มีทรัพย์สิน' },
      tax: hasInc ? { v: mb(Math.abs(tx.due)), cls: tx.due > 0 ? 'neg' : 'pos', k: tx.due > 0 ? 'ภาษีต้องจ่ายเพิ่ม' : 'ภาษีได้คืน', sub: 'ประมาณการปี ' + (y + 543) } : { v: '–', k: 'ภาษี', sub: 'ยังไม่มีเงินได้ปี ' + (y + 543) }
    };
  }
  SCREENS.plan = function () {
    if (!U.planTab) {
      const st = planStats();
      const cards = PLAN.map(([k, t]) => { const x = st[k]; return `<button class="card col plancard" data-act="planTab" data-k="${k}">
          <span class="row sb"><span style="font-weight:600;font-size:15px">${t}</span><span class="dim">›</span></span>
          <span class="xs muted">${x.k}</span><span class="n plv ${x.cls || ''}">${x.v}</span><span class="xs muted">${x.sub}</span></button>`; }).join('');
      return `<div class="page"><div class="row sb"><div class="h1">แผนการเงิน</div><button class="link" data-act="go" data-to="acc">รายงานบัญชี ›</button></div>
        <div class="grid2" style="gap:8px">${cards}</div></div>`;
    }
    const tabs = PLAN.map(([k, t]) => `<button class="${U.planTab === k ? 'on' : ''}" data-act="planTab" data-k="${k}">${t}</button>`).join('');
    const body = U.planTab === 'budget' ? budgetView() : U.planTab === 'debt' ? debtView() : U.planTab === 'asset' ? assetView() : taxView();
    return `<div class="page"><div class="row" style="gap:6px"><button class="iconbtn" data-act="planTab" data-k="" aria-label="กลับไปหน้าแผนการเงิน"><span style="font-size:22px;line-height:1;margin-top:-2px">‹</span></button><div class="h1">แผนการเงิน</div></div>
      <div class="seg" style="grid-template-columns:repeat(4,minmax(0,1fr))">${tabs}</div>${body}</div>`;
  };
  // home: one row with the four headline figures, tap to open that tool
  function planStrip() {
    const st = planStats(), short = { budget: 'งบเหลือ', debt: 'หนี้', asset: 'ทรัพย์สิน', tax: 'ภาษี' };
    return `<div class="card col" style="gap:6px;padding:10px 12px">
      <button class="row sb" style="border:0;background:none;padding:0;color:inherit" data-act="go" data-to="plan"><span style="font-size:13px;font-weight:500">แผนการเงิน</span><span class="xs muted">ดูทั้งหมด ›</span></button>
      <div class="planstrip">${PLAN.map(([k]) => { const x = st[k]; return `<button data-act="planOpen" data-k="${k}"><span class="xs muted">${k === 'tax' && x.v !== '–' ? (x.cls === 'neg' ? 'ภาษีจ่าย' : 'ภาษีคืน') : k === 'budget' && x.cls === 'neg' ? 'เกินงบ' : short[k]}</span><span class="n ${x.cls || ''}">${String(x.v).replace(/\.\d+$/, '')}</span></button>`; }).join('')}</div></div>`;
  }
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
    const ts = C.trialSheet(ST, U.from, U.to), T = ts.t;
    if (!ts.rows.length) return '<div class="card empty">ยังไม่มีข้อมูล</div>';
    const amt = (v) => v ? m(v) : '<span class="dim">-</span>';
    const gName = { 1: 'สินทรัพย์', 2: 'หนี้สิน', 3: 'ส่วนของเจ้าของ', 4: 'รายได้', 5: 'ค่าใช้จ่าย' };
    let lastG = 0;
    const rows = ts.rows.map((r) => {
      const h = r.g !== lastG ? `<div class="tsg g${r.g}">${gName[r.g]}</div>` : ''; lastG = r.g;
      return `${h}<div class="tsr"><div class="tsn">${esc(r.name)}</div><div class="tsv n"><span>${amt(r.ob > 0 ? r.ob : 0)}</span><span>${amt(r.ob < 0 ? -r.ob : 0)}</span><span>${amt(r.dr)}</span><span>${amt(r.cr)}</span></div></div>`;
    }).join('');
    const chk = (k, a, b) => `<div class="kv"><span>${k}</span><span class="n">${m(a)} / ${m(b)} <b class="${a === b ? 'pos' : 'neg'}">${a === b ? '✓' : '✗'}</b></span></div>`;
    return `<div class="card flush ts"><div class="tsh"><div class="tsv tsh1"><span>ยอดยกมา</span><span>ระหว่างงวด</span></div><div class="tsv"><span>เดบิต</span><span>เครดิต</span><span>เดบิต</span><span>เครดิต</span></div></div>${rows}
      <div class="tsr tst"><div class="tsn">รวม</div><div class="tsv n"><span>${m(T.obDr)}</span><span>${m(T.obCr)}</span><span>${m(T.dr)}</span><span>${m(T.cr)}</span></div></div></div>
      <div class="card col" style="gap:0">
        <div class="small" style="font-weight:600;margin-bottom:2px">ตรวจสมดุล (เดบิต / เครดิต)</div>
        ${chk('ยอดยกมา', T.obDr, T.obCr)}${chk('ระหว่างงวด', T.dr, T.cr)}${chk('ยอดยกไป', T.cbDr, T.cbCr)}</div>
      <div class="xs muted" style="line-height:1.5">ยอดยกมา = ยอด ณ วันก่อนวันเริ่มต้น · รายได้และค่าใช้จ่ายของงวดก่อนรวมเป็นยอดสะสมไว้ในส่วนของเจ้าของ</div>`;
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


  // ----- budgets (monthly, per expense category; ST.budgets = {code: satang}) -----
  function budgetUse(ym) {
    const used = {}; C.expenseByCat(ST, ym + '-01', C.monthEnd(ym)).forEach((c) => { used[c.code] = c.v; }); return used;
  }
  function budgetView() {
    const B = ST.budgets || {}, ym = U.month, used = budgetUse(ym), codes = Object.keys(B).filter((c) => B[c] > 0 && C.acct(ST, c));
    const last = Number(C.monthEnd(ym).slice(8)), isNow = ym === today.slice(0, 7), day = isNow ? Number(today.slice(8)) : ym < today.slice(0, 7) ? last : 0;
    const daysLeft = isNow ? last - day + 1 : 0, pace = day / last;
    const nav = `<div class="monthbar"><button data-act="month" data-k="-1" aria-label="เดือนก่อน">‹</button><span>${C.thMonth(ym)}</span><button data-act="month" data-k="1" aria-label="เดือนถัดไป">›</button></div>`;
    if (!codes.length) return nav + `<div class="card col" style="gap:10px;text-align:center;padding:22px 16px">
      <div style="font-size:15px;font-weight:600">ยังไม่ได้ตั้งงบประมาณ</div>
      <div class="small muted" style="line-height:1.6">ตั้งงบรายหมวดต่อเดือน เช่น อาหาร 6,000 แล้วดูได้ว่าใช้ไปเท่าไหร่ ใกล้เกินเมื่อไหร่ ดาวเคราะห์ในหน้าหลักจะมีวงบอกด้วย</div>
      <button class="btn primary" data-act="budEdit">+ ตั้งงบหมวดแรก</button></div>`;
    const tb = codes.reduce((a, c) => a + B[c], 0), tu = codes.reduce((a, c) => a + (used[c] || 0), 0);
    const outside = Object.keys(used).filter((c) => !(B[c] > 0)).reduce((a, c) => a + used[c], 0);
    const rows = codes.map((c) => ({ c, b: B[c], u: used[c] || 0 })).sort((x, y) => y.u / y.b - x.u / x.b).map((r) => {
      const pct = r.u / r.b, col = pct >= 1 ? 'var(--red)' : pct >= 0.8 ? '#E8A33C' : 'var(--green)', left = r.b - r.u;
      const note = left < 0 ? `<span class="neg">เกิน ${m(-left)}</span>` : isNow && daysLeft > 0 ? `เหลือ ${m(left)} · ใช้ได้วันละ ${m(Math.floor(left / daysLeft))}` : `เหลือ ${m(left)}`;
      const fast = isNow && pct < 1 && pct > pace + 0.15 ? ' <span style="color:#E8A33C">· ใช้เร็วกว่าแผน</span>' : '';
      return `<button class="card col debtc" data-act="budEdit" data-k="${r.c}">
        <div class="row sb"><span style="font-weight:600;font-size:15px">${esc(C.accName(ST, r.c))}</span><span class="n small"><b>${m(r.u)}</b> <span class="muted">/ ${m(r.b)}</span></span></div>
        <div class="ubar" style="position:relative;height:7px"><i style="width:${Math.min(100, pct * 100).toFixed(1)}%;background:${col}"></i>${day && day < last ? `<span class="pace" style="left:${(pace * 100).toFixed(1)}%"></span>` : ''}</div>
        <div class="xs muted">${note}${fast}</div></button>`;
    }).join('');
    const un = Object.keys(used).filter((c) => !(B[c] > 0)).sort((a, b) => used[b] - used[a]).map((c) => `<button class="kv" style="width:100%;border:0;background:none;color:inherit;text-align:left" data-act="budEdit" data-k="${c}"><span>${esc(C.accName(ST, c))}</span><span class="n">${m(used[c])} <span class="xs" style="color:var(--green-t)">ตั้งงบ ›</span></span></button>`).join('');
    return nav + `<div class="card col" style="gap:6px">
        <div class="row sb"><span class="small muted">ใช้ไปแล้ว</span><span class="small muted">งบรวม ${m(tb)}</span></div>
        <div class="big n ${tu > tb ? 'neg' : ''}">${m(tu)}</div>
        <div class="ubar" style="position:relative;height:9px"><i style="width:${Math.min(100, tu / tb * 100).toFixed(1)}%;background:${tu > tb ? 'var(--red)' : tu / tb >= 0.8 ? '#E8A33C' : 'var(--green)'}"></i>${day && day < last ? `<span class="pace" style="left:${(pace * 100).toFixed(1)}%"></span>` : ''}</div>
        <div class="xs muted">${tu > tb ? '<span class="neg">เกินงบรวม ' + m(tu - tb) + '</span>' : 'เหลือ ' + m(tb - tu)}${outside ? ' · รายจ่ายนอกงบ ' + m(outside) : ''}${day && day < last ? ' · เส้นขาว = ผ่านเดือนไป ' + Math.round(pace * 100) + '%' : ''}</div></div>
      <button class="btn sm" data-act="budEdit">+ ตั้งงบหมวดอื่น</button>${rows}
      ${un ? `<div class="card col" style="gap:0"><div class="small muted" style="margin-bottom:4px">ยังไม่ได้ตั้งงบ</div>${un}</div>` : ''}`;
  }
  function budEdit(code) {
    const B = ST.budgets || {}, cats = expCats().filter((a) => !a.sys || a.code === '5180');
    const c = code || (cats.find((a) => !(B[a.code] > 0)) || cats[0] || {}).code;
    let avg = 0; for (let i = 1; i <= 3; i++) { const ym = C.shiftMonth(today.slice(0, 7), -i); avg += budgetUse(ym)[c] || 0; } avg = Math.round(avg / 3 / 10000) * 10000;
    sheet(`<h3>${B[c] > 0 ? 'แก้งบ' : 'ตั้งงบ'}ต่อเดือน</h3>
      ${field('หมวด', `<select class="select" id="bCat" data-in="bCat">${opts(cats, c)}</select>`)}
      ${field('งบต่อเดือน', bahtIn('bAmt', B[c] || null, 'เช่น 6000'))}
      <div class="xs muted" id="bAvg" style="line-height:1.5">${avg ? 'เฉลี่ย 3 เดือนก่อน ' + m(avg) + ' · <button class="link" data-act="budAvg" data-v="' + avg + '" style="color:var(--green-t)">ใช้ตัวเลขนี้</button>' : 'ใช้เป็นงบเดิมทุกเดือน แก้ได้ตลอด'}</div>
      <div class="grid2">${B[c] > 0 ? `<button class="btn" style="color:var(--red-t)" data-act="budDel" data-k="${c}">ลบงบหมวดนี้</button>` : '<button class="btn" data-act="closeSheet">ยกเลิก</button>'}<button class="btn primary" data-act="budSave">บันทึก</button></div>`);
  }
  // ----- debts -----
  function dueInfo(d) {
    if (!d.due) return { cls: 'muted', txt: '' };
    const ym = today.slice(0, 7), endD = Number(C.monthEnd(ym).slice(8));
    const dueThis = ym + '-' + String(Math.min(d.due, endD)).padStart(2, '0');
    const paid = C.live(ST).some((t) => t.kind !== 'ob' && t.date.slice(0, 7) === ym && t.lines.some((l) => l.a === d.code && l.dr > 0));
    if (d.bal <= 0) return { cls: 'pos', txt: 'ปิดหนี้แล้ว', paid: true };
    if (paid) { const nm = C.shiftMonth(ym, 1), e2 = Number(C.monthEnd(nm).slice(8)); return { cls: 'pos', txt: 'จ่ายแล้ว · งวดหน้า ' + C.thDate(nm + '-' + String(Math.min(d.due, e2)).padStart(2, '0')), paid: true }; }
    if (d.since && d.since > dueThis) { const nm = C.shiftMonth(ym, 1), e2 = Number(C.monthEnd(nm).slice(8)); return { cls: 'muted', txt: 'งวดแรก ' + C.thDate(nm + '-' + String(Math.min(d.due, e2)).padStart(2, '0')) }; }
    const days = Math.round((new Date(dueThis) - new Date(today)) / 864e5);
    if (days < 0) return { cls: 'neg', txt: 'เลยกำหนด ' + (-days) + ' วัน', late: true };
    if (days === 0) return { cls: 'warn', txt: 'ครบกำหนดวันนี้' };
    if (days <= 5) return { cls: 'warn', txt: 'อีก ' + days + ' วัน (' + C.thDate(dueThis) + ')' };
    return { cls: 'muted', txt: 'ครบ ' + C.thDate(dueThis) };
  }
  function debtView() {
    const list = C.debts(ST, today);
    if (!list.length) return `<div class="card col" style="gap:10px;text-align:center;padding:22px 16px">
      <div style="font-size:15px;font-weight:600">ยังไม่มีหนี้ในระบบ</div>
      <div class="small muted" style="line-height:1.6">เพิ่มสินเชื่อ หรือบัญชีจ่ายทีหลังอย่าง SPayLater เพื่อติดตามยอด วันครบกำหนด และวางแผนปลดหนี้</div>
      <button class="btn primary" data-act="debtEdit">+ เพิ่มหนี้</button>
      <button class="btn sm" data-act="debtSample">ใส่หนี้ตัวอย่าง (7 รายการจาก MyMoney)</button></div>`;
    const tot = list.reduce((s, d) => s + Math.max(0, d.bal), 0);
    const dueNow = list.reduce((s, d) => { const di = dueInfo(d); return s + (di.paid || di.txt.indexOf('งวดแรก') === 0 ? 0 : Math.min(Math.max(0, d.bal), d.min || 0)); }, 0);
    const y = today.slice(0, 4), intY = C.balance(ST, '5180', y + '-01-01', today);
    list.sort((a, b) => (b.rate || 0) - (a.rate || 0) || b.bal - a.bal);
    const cards = list.map((d) => {
      const di = dueInfo(d), use = d.limit ? Math.min(100, Math.max(0, d.bal / d.limit * 100)) : null;
      return `<button class="card col debtc" data-act="debtOpen" data-k="${d.code}">
        <div class="row sb"><span style="font-weight:600;font-size:15px">${esc(d.name)}</span><span class="n neg" style="font-weight:600;font-size:16px">${m(d.bal)}</span></div>
        <div class="row sb xs"><span class="muted">${d.type === 'later' ? 'จ่ายทีหลัง' : 'สินเชื่อ'} · ดอกเบี้ย ${d.rate || 0}%</span><span class="muted">ขั้นต่ำ ${m(d.min || 0)}</span></div>
        ${use != null ? `<div class="ubar"><i style="width:${use.toFixed(1)}%;background:${use > 85 ? 'var(--red)' : use > 60 ? '#E8A33C' : 'var(--green)'}"></i></div><div class="xs muted">ใช้วงเงิน ${use.toFixed(0)}% จาก ${m(d.limit)}</div>` : ''}
        ${di.txt ? `<div class="xs dtag ${di.cls}">${di.txt}</div>` : ''}</button>`;
    }).join('');
    return `<div class="card col" style="gap:6px">
        <div class="small muted">หนี้คงเหลือทั้งหมด</div><div class="big neg n">${m(tot)}</div>
        <div class="grid2" style="margin-top:4px"><div><div class="xs muted">ต้องจ่ายเดือนนี้</div><div class="n" style="font-weight:600">${m(dueNow)}</div></div>
        <button class="intbtn" data-act="intSheet" data-k="${y}"><div class="xs muted">ดอกเบี้ยจ่ายปี ${Number(y) + 543} ›</div><div class="n" style="font-weight:600;color:var(--amber-t)">${m(intY)}</div></button></div></div>
      <div class="grid2"><button class="btn sm" data-act="debtEdit">+ เพิ่มหนี้</button><button class="btn sm primary" data-act="debtPlan">แผนปลดหนี้</button></div>
      ${cards}`;
  }
  const bahtIn = (id, val, ph) => `<input class="input n" id="${id}" inputmode="decimal" placeholder="${ph || '0.00'}" value="${val != null && val !== '' ? (val / 100).toFixed(2).replace(/\.00$/, '') : ''}" ${id.startsWith('dp') ? 'data-in="dpCalc"' : id.startsWith('df') ? 'data-in="dfCalc"' : ''}>`;
  const sat = (id) => { const v = ($('#' + id) || {}).value; if (v == null || String(v).trim() === '') return null; const n = Number(String(v).replace(/[,\s]/g, '')); return isFinite(n) ? C.toSatang(n) : NaN; };
  function debtOpen(code) {
    const d = C.debts(ST, today).find((x) => x.code === code); if (!d) return;
    const hist = C.ledger(ST, code, null, null);
    const rows = hist.rows.slice(-8).reverse().map((r) => `<button class="kv" style="width:100%;border:0;background:none;color:inherit;text-align:left" data-act="detail" data-id="${r.id}"><span>${C.thDate(r.date)} · ${esc(r.name)}</span><span class="n ${r.delta > 0 ? 'neg' : 'pos'}">${r.delta > 0 ? '+' : '−'}${m(Math.abs(r.delta))}</span></button>`).join('');
    sheet(`<div class="row sb"><h3 style="margin:0">${esc(d.name)}</h3><button class="btn sm" style="width:auto;padding:0 14px" data-act="debtEdit" data-k="${code}">แก้ไข</button></div>
      <div class="card col" style="gap:2px;background:var(--bg)">
        <div class="kv b"><span>ยอดหนี้คงเหลือ</span><span class="n neg">${m(d.bal)}</span></div>
        <div class="kv"><span>แบบ</span><span>${C.DEBT_TYPES[d.type] || ''}</span></div>
        <div class="kv"><span>ดอกเบี้ย</span><span>${d.rate || 0}% ต่อปี</span></div>
        <div class="kv"><span>ครบกำหนด / ขั้นต่ำ</span><span>${d.due ? 'ทุกวันที่ ' + d.due : '-'} · ${m(d.min || 0)}</span></div>
        ${d.limit ? `<div class="kv"><span>วงเงิน / ใช้ได้อีก</span><span class="n">${m(d.limit)} / ${m(Math.max(0, d.limit - d.bal))}</span></div>` : ''}</div>
      <div class="grid2"><button class="btn primary" data-act="debtPay" data-k="${code}">ชำระหนี้</button>
      ${d.type === 'later' ? `<button class="btn" data-act="debtSpend" data-k="${code}">ซื้อของ (จ่ายทีหลัง)</button>` : `<button class="btn" data-act="debtDraw" data-k="${code}">กดเงินเพิ่ม</button>`}</div>
      <button class="btn sm" style="border-style:dashed" data-act="debtFix" data-k="${code}">ปรับยอดให้ตรงกับยอดจริง</button>
      <div class="small muted" style="margin-top:4px">ความเคลื่อนไหวล่าสุด</div>
      <div class="col" style="gap:0">${rows || '<div class="small muted">ยังไม่มีรายการ</div>'}</div>`);
  }
  function debtEdit(code) {
    const a = code ? C.acct(ST, code) : null, d = (a && a.debt) || { type: 'loan', rate: '', due: '', min: '', limit: '' };
    const ob = C.obInfo(ST), start = a ? ob.bal[a.code] : null;
    sheet(`<h3>${a ? 'แก้ไขหนี้' : 'เพิ่มหนี้'}</h3>
      ${field('ชื่อ', `<input class="input" id="dName" value="${a ? esc(a.name) : ''}" placeholder="เช่น Firstchoice, SPayLater">`)}
      <div class="seg" style="grid-template-columns:1fr 1fr" id="dType">${['loan', 'later'].map((k) => `<button class="${d.type === k ? 'on' : ''}" data-act="dType" data-k="${k}">${k === 'loan' ? 'สินเชื่อเงินสด' : 'จ่ายทีหลัง / บัตร'}</button>`).join('')}</div>
      <div class="grid2">${field('ดอกเบี้ย %/ปี', `<input class="input n" id="dRate" inputmode="decimal" value="${d.rate || ''}" placeholder="25">`)}${field('ครบกำหนดทุกวันที่', `<input class="input n" id="dDue" inputmode="numeric" value="${d.due || ''}" placeholder="1–31">`)}
      ${field('ยอดขั้นต่ำ/เดือน', bahtIn('dMin', d.min))}${field('วงเงิน (ถ้ามี)', bahtIn('dLimit', d.limit))}</div>
      ${field('ยอดหนี้ ณ ' + C.thDate(ob.date) + ' (วันยอดยกมา)', bahtIn('dStart', start))}
      <div class="xs muted" style="line-height:1.5">ยอดนี้จะลงเป็นยอดยกมาของหนี้ รายการกดเงินหรือชำระหลังจากนั้นให้บันทึกผ่านปุ่มในหน้าหนี้</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="debtSave" data-k="${code || ''}">บันทึก</button></div>`);
    U.dType = d.type;
  }
  function debtPaySheet(code, t) {
    const f = t ? t.form : null, d = C.acct(ST, code);
    const amt = f ? f.amount : (d.debt.min || null);
    sheet(`<h3>ชำระ ${esc(d.name)}</h3>
      <div class="grid2">${field('วันที่', `<input type="date" class="input" id="dpDate" data-in="dpCalc" value="${f ? f.date : today}">`)}
      ${field('จ่ายจาก', `<select class="select" id="dpAcc">${opts(cashAccts(), f ? f.acc : lastAcc('exp', 'acc', '1102'))}</select>`)}</div>
      ${field('ยอดที่จ่าย', bahtIn('dpAmt', amt))}
      <div class="grid2">${field('ดอกเบี้ยงวดนี้', bahtIn('dpInt', f && f.interestIn != null ? f.interestIn : null, 'ถ้ารู้'))}${field('ยอดหนี้หลังจ่าย', bahtIn('dpAfter', f ? f.after : null, 'ถ้ารู้'))}</div>
      <div class="xs muted" style="line-height:1.5;margin-top:-4px">ใส่ช่องไหนก็ได้ อีกช่องคำนวณให้ ไม่ใส่เลยแอปจะประมาณดอกเบี้ยให้</div>
      <div class="card col" style="gap:2px;background:var(--bg)" id="dpOut"></div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="debtPaySave" data-k="${code}" data-id="${t ? t.id : ''}">บันทึก</button></div>`);
    U.dpCode = code; U.dpId = t ? t.id : null; U.dpLast = f && f.interestIn != null ? 'int' : f && f.after != null ? 'after' : null; dpCalc();
  }
  function dpCalc() {
    const out = $('#dpOut'); if (!out) return;
    const amount = sat('dpAmt'), date = $('#dpDate').value;
    if (!(amount > 0) || !date) { out.innerHTML = '<div class="small muted">ใส่ยอดที่จ่าย</div>'; return; }
    const o = dpInput(); o.date = date; o.amount = amount;
    const r = C.debtSplit(ST, o, U.dpId);
    // fill the other box from the one the user typed
    const fill = (id, v) => { const e = $('#' + id); if (e && document.activeElement !== e) e.value = v == null ? '' : (v / 100).toFixed(2).replace(/\.00$/, ''); };
    if (!r.err) { if (U.dpLast === 'int') fill('dpAfter', r.before - r.principal); else if (U.dpLast === 'after') fill('dpInt', r.interest); }
    if (r.err) { out.innerHTML = `<div class="kv"><span>ยอดก่อนจ่าย</span><span class="n">${m(r.before)}</span></div><div class="small neg">${r.err}</div>`; return; }
    out.innerHTML = `<div class="kv"><span>ยอดก่อนจ่าย</span><span class="n">${m(r.before)}</span></div>
      <div class="kv"><span>ตัดเงินต้น</span><span class="n pos">${m(r.principal)}</span></div>
      <div class="kv"><span>ดอกเบี้ย${r.est ? ' (ประมาณ)' : ''}</span><span class="n" style="color:var(--amber-t)">${m(r.interest)}</span></div>
      <div class="kv b"><span>คงเหลือหลังจ่าย</span><span class="n neg">${m(r.before - r.principal)}</span></div>
      ${r.est ? '<div class="xs muted" style="line-height:1.5">ใส่ยอดหนี้หลังจ่ายจากแอปเจ้าหนี้ ดอกเบี้ยจะตรงเป๊ะ</div>' : ''}`;
  }
  function dpInput() {
    const o = { debt: U.dpCode };
    if (U.dpLast === 'int' && sat('dpInt') != null) o.interest = sat('dpInt');
    else if (U.dpLast === 'after' && sat('dpAfter') != null) o.after = sat('dpAfter');
    return o;
  }
  function debtDrawSheet(code) {
    const d = C.acct(ST, code);
    sheet(`<h3>กดเงิน ${esc(d.name)}</h3>
      <div class="grid2">${field('วันที่', `<input type="date" class="input" id="ddDate" value="${today}">`)}${field('เงินเข้าบัญชี', `<select class="select" id="ddAcc">${opts(cashAccts(), lastAcc('inc', 'acc', '1102'))}</select>`)}</div>
      ${field('จำนวนเงินที่ได้รับ', bahtIn('ddAmt', null))}
      <div class="xs muted" style="line-height:1.5">ไม่นับเป็นรายรับ เงินเข้าบัญชีและหนี้เพิ่มขึ้นเท่ากัน</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="debtDrawSave" data-k="${code}">บันทึก</button></div>`);
  }
  function debtPlanSheet() {
    const list = C.debts(ST, today).filter((d) => d.bal > 0);
    const minSum = list.reduce((s, d) => s + Math.min(d.bal, d.min || 0), 0);
    if (U.planAmt == null) U.planAmt = minSum;
    const run = (mt) => C.payoff(list, U.planAmt, mt);
    const a = run(U.planM), b = run(U.planM === 'rate' ? 'small' : 'rate');
    const when = (n) => { const ym = C.shiftMonth(today.slice(0, 7), n - 1); return C.thMonth(ym); };
    const body = !a.months ? `<div class="bad" style="padding:10px 14px;line-height:1.5;text-align:left">ยอดนี้ไม่พอจ่ายดอกเบี้ย หนี้จะไม่หมด ลองเพิ่มยอดต่อเดือน</div>` : `
      <div class="card col" style="gap:2px;background:var(--bg)">
        <div class="kv b" style="font-size:15px"><span>หมดหนี้</span><span>${when(a.months)}</span></div>
        <div class="kv"><span>ใช้เวลา</span><span>${Math.floor(a.months / 12) ? Math.floor(a.months / 12) + ' ปี ' : ''}${a.months % 12 ? (a.months % 12) + ' เดือน' : ''}</span></div>
        <div class="kv"><span>ดอกเบี้ยรวม</span><span class="n" style="color:var(--amber-t)">${m(a.interest)}</span></div>
        ${b.months ? `<div class="xs muted" style="line-height:1.5">${U.planM === 'rate' ? 'ถ้าปิดก้อนเล็กก่อน' : 'ถ้าโปะดอกสูงก่อน'} ดอกเบี้ย ${m(b.interest)} · หมด ${when(b.months)}</div>` : ''}</div>
      ${a.first ? `<div class="ok" style="padding:10px 14px;line-height:1.5;text-align:left">เดือนนี้ จ่ายขั้นต่ำทุกตัว แล้วเอาเงินที่เหลือ <b>${m(Math.max(0, U.planAmt - minSum))}</b> โปะ <b>${esc(a.first)}</b></div>` : ''}
      <div class="small muted">ลำดับที่หมด</div>
      ${a.order.map((d, i) => `<div class="kv"><span>${i + 1}. ${esc(d.name)}</span><span>${when(d.done)}</span></div>`).join('')}`;
    sheet(`<h3>แผนปลดหนี้</h3>
      ${field('จ่ายหนี้ได้เดือนละ (ขั้นต่ำรวม ' + m(minSum) + ')', `<input class="input n" id="plAmt" inputmode="decimal" data-in="plAmt" value="${(U.planAmt / 100).toFixed(0)}">`)}
      <div class="seg" style="grid-template-columns:1fr 1fr">${[['rate', 'โปะดอกสูงก่อน'], ['small', 'ปิดก้อนเล็กก่อน']].map(([k, t]) => `<button class="${U.planM === k ? 'on' : ''}" data-act="planM" data-k="${k}">${t}</button>`).join('')}</div>
      ${body}`);
  }

  // ----- assets -----
  // bought before the start date and funded by equity -> one opening entry at its worn value
  function assetBuyOrOpen(date, asset, from, amount) {
    if (from === '3101' && date < ST.settings.startDate) return C.assetOpening(ST, { date, asset, cost: amount });
    return C.assetBuy(ST, { date, asset, from, amount });
  }
  // owned before the app's start date: the other side is owner's equity, not cash or debt
  const EQ_OPT = '<option value="3101">ทุน · มีอยู่ก่อนเริ่มใช้แอป</option>';
  function assetView() {
    const list = C.assets(ST, today);
    const due = list.reduce((s2, a) => s2 + C.depDue(ST, a.code, today).length, 0);
    if (!list.length) return `<div class="card col" style="gap:10px;text-align:center;padding:22px 16px">
      <div style="font-size:15px;font-weight:600">ยังไม่มีทรัพย์สิน</div>
      <div class="small muted" style="line-height:1.6">บันทึกของที่ซื้อไว้แล้วยังมีมูลค่า เช่น ทอง กองทุน หุ้น มือถือ รถ ไม่นับเป็นรายจ่าย แต่ไปอยู่ในงบดุล</div>
      <button class="btn primary" data-act="assetEdit">+ เพิ่มทรัพย์สิน</button></div>`;
    const have = list.filter((a) => !a.sold), tot = have.reduce((s2, a) => s2 + a.val, 0), cost = have.reduce((s2, a) => s2 + a.cost, 0);
    const cards = list.sort((a, b) => (a.sold - b.sold) || b.val - a.val).map((a) => {
      const g = a.val - a.cost, item = a.type === 'item';
      let sub = '';
      if (a.sold) sub = '<span class="dtag pos xs">ขายแล้ว</span>';
      else if (item) { const per = a.life ? Math.round(a.cost / a.life) : 0, left = per ? Math.round(a.val / per) : 0; sub = `<div class="xs muted">ทุน ${m(a.cost)} · เสื่อมแล้ว ${m(a.dep)}${a.life ? ' · เหลืออีกประมาณ ' + left + ' เดือน' : ''}</div><div class="ubar"><i style="width:${a.cost ? (a.val / a.cost * 100).toFixed(1) : 0}%;background:var(--green)"></i></div>`; }
      else sub = `<div class="row sb xs"><span class="muted">ทุน ${m(a.cost)}</span><span class="${g >= 0 ? 'pos' : 'neg'}">${g >= 0 ? '+' : '−'}${m(Math.abs(g))}${a.cost ? ' (' + (g / a.cost * 100).toFixed(1) + '%)' : ''}</span></div>`;
      return `<button class="card col debtc" data-act="assetOpen" data-k="${a.code}"${a.sold ? ' style="opacity:.55"' : ''}>
        <div class="row sb"><span style="font-weight:600;font-size:15px">${esc(a.name)}</span><span class="n" style="font-weight:600;font-size:16px">${m(a.val)}</span></div>
        <div class="xs muted">${item ? 'ของใช้ · เสื่อมค่า' : 'ลงทุน · มูลค่าขึ้นลง'}</div>${sub}</button>`;
    }).join('');
    return `<div class="card col" style="gap:6px">
        <div class="small muted">มูลค่าทรัพย์สินทั้งหมด</div><div class="big pos n">${m(tot)}</div>
        <div class="xs muted">ทุนรวม ${m(cost)} · ${tot - cost >= 0 ? 'สูงกว่าทุน' : 'ต่ำกว่าทุน'} <span class="${tot - cost >= 0 ? 'pos' : 'neg'}">${m(Math.abs(tot - cost))}</span></div></div>
      ${due ? `<button class="banner" data-act="depAll"><span>มีค่าเสื่อมราคา ${due} เดือนที่ยังไม่ได้ลง แตะเพื่อลงให้</span><span>›</span></button>` : ''}
      <button class="btn sm" data-act="assetEdit">+ เพิ่มทรัพย์สิน</button>${cards}`;
  }
  function assetEdit(code) {
    const a = code ? C.acct(ST, code) : null, d = (a && a.asset) || { type: 'invest', life: '' };
    U.aType = d.type;
    sheet(`<h3>${a ? 'แก้ไขทรัพย์สิน' : 'เพิ่มทรัพย์สิน'}</h3>
      ${field('ชื่อ', `<input class="input" id="aName" value="${a ? esc(a.name) : ''}" placeholder="เช่น ทองคำ, กองทุน SSF, iPhone">`)}
      <div class="seg" style="grid-template-columns:1fr 1fr" id="aType">${['invest', 'item'].map((k) => `<button class="${d.type === k ? 'on' : ''}" data-act="aType" data-k="${k}">${k === 'invest' ? 'ลงทุน (ขึ้นลง)' : 'ของใช้ (เสื่อมค่า)'}</button>`).join('')}</div>
      <div id="aLifeBox" style="${d.type === 'item' ? '' : 'display:none'}">${field('ใช้งานได้ประมาณ (เดือน)', `<input class="input n" id="aLife" inputmode="numeric" value="${d.life || ''}" placeholder="เช่น มือถือ 36, รถ 120">`)}</div>
      ${a ? '' : `<div class="small muted" style="margin-top:4px">ซื้อครั้งแรก</div>
      <div class="grid2">${field('วันที่ซื้อ', `<input type="date" class="input" id="aDate" value="${today}" max="${today}">`)}${field('จ่ายจาก', `<select class="select" id="aFrom">${opts(payAccts(), lastAcc('exp', 'acc', '1102'))}${EQ_OPT}</select>`)}</div>
      ${field('ราคาที่ซื้อ', bahtIn('aAmt', null))}`}
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="assetSave" data-k="${code || ''}">บันทึก</button></div>`);
  }
  function assetOpen(code) {
    const a = C.assetInfo(ST, code, today), item = a.type === 'item';
    const allRows = C.ledger(ST, code, null, null).rows, recent = allRows.slice(-8);
    const keep = allRows.filter((r) => recent.indexOf(r) < 0 && r.delta > 0);
    const hist = keep.concat(recent).reverse().map((r) => `<button class="kv" style="width:100%;border:0;background:none;color:inherit;text-align:left" data-act="detail" data-id="${r.id}"><span>${C.thDate(r.date)} · ${esc(r.name)}</span><span class="n ${r.delta > 0 ? 'pos' : 'neg'}">${r.delta > 0 ? '+' : '−'}${m(Math.abs(r.delta))}</span></button>`).join('');
    const dueN = C.depDue(ST, code, today).length;
    sheet(`<div class="row sb"><h3 style="margin:0">${esc(a.name)}</h3><button class="btn sm" style="width:auto;padding:0 14px" data-act="assetEdit" data-k="${code}">แก้ไข</button></div>
      <div class="card col" style="gap:2px;background:var(--bg)">
        <div class="kv b"><span>มูลค่าตอนนี้</span><span class="n">${m(a.val)}</span></div>
        <div class="kv"><span>ทุน</span><span class="n">${m(a.cost)}</span></div>
        ${item ? `<div class="kv"><span>เสื่อมไปแล้ว</span><span class="n">${m(a.dep)}</span></div><div class="kv"><span>อายุใช้งาน</span><span>${a.life || '-'} เดือน</span></div>` : `<div class="kv"><span>สูง/ต่ำกว่าทุน</span><span class="n ${a.val - a.cost >= 0 ? 'pos' : 'neg'}">${a.val - a.cost >= 0 ? '+' : '−'}${m(Math.abs(a.val - a.cost))}</span></div>`}</div>
      <div class="grid2"><button class="btn" data-act="assetBuy" data-k="${code}">ซื้อเพิ่ม</button>${item
        ? `<button class="btn" data-act="assetDep" data-k="${code}"${dueN ? '' : ' style="opacity:.5"'}>ลงค่าเสื่อม${dueN ? ' (' + dueN + ')' : ''}</button>`
        : `<button class="btn" data-act="assetReval" data-k="${code}">ปรับมูลค่า</button>`}</div>
      <button class="btn primary" data-act="assetSell" data-k="${code}"${a.val > 0 ? '' : ' style="opacity:.5"'}>ขาย</button>
      <div class="small muted" style="margin-top:4px">ความเคลื่อนไหวล่าสุด</div><div class="col" style="gap:0">${hist || '<div class="small muted">ยังไม่มีรายการ</div>'}</div>`);
  }
  function assetFormSheet(code, op) {
    const a = C.assetInfo(ST, code, today);
    const t = { buy: 'ซื้อเพิ่ม', reval: 'ปรับมูลค่า', sell: 'ขาย' }[op];
    sheet(`<h3>${t} ${esc(a.name)}</h3>
      <div class="grid2">${field('วันที่', `<input type="date" class="input" id="afDate" value="${today}" max="${today}">`)}
      ${op === 'reval' ? `<div>${field('มูลค่าเดิม', `<div class="input n" style="display:flex;align-items:center">${m(a.val)}</div>`)}</div>`
        : field(op === 'buy' ? 'จ่ายจาก' : 'เงินเข้าบัญชี', `<select class="select" id="afAcc">${opts(op === 'buy' ? payAccts() : cashAccts(), lastAcc('exp', 'acc', '1102'))}${op === 'buy' ? EQ_OPT : ''}</select>`)}</div>
      ${field(op === 'buy' ? 'ราคาที่ซื้อ' : op === 'reval' ? 'มูลค่าตลาดตอนนี้' : 'ราคาที่ขายได้ (ขายทั้งหมด)', bahtIn('afAmt', null))}
      <div class="xs muted" style="line-height:1.5">${op === 'reval' ? 'สูงขึ้นลงเป็นกำไรจากทรัพย์สิน ต่ำลงลงเป็นขาดทุนจากทรัพย์สิน (ยังไม่ได้ขาย)' : op === 'sell' ? 'มูลค่าตอนนี้ ' + m(a.val) + ' · ส่วนต่างกับราคาขายจะลงเป็นกำไรหรือขาดทุน' : 'ไม่นับเป็นรายจ่าย เงินย้ายไปอยู่ในทรัพย์สิน'}</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="assetDo" data-k="${code}" data-op="${op}">บันทึก</button></div>`);
  }
  // interest paid per month of a year, with lenders
  function intSheet(y) {
    const rows = [];
    for (let mo = 1; mo <= 12; mo++) {
      const ym = y + '-' + String(mo).padStart(2, '0'); if (ym > today.slice(0, 7)) break;
      const by = {};
      C.live(ST).forEach((t) => {
        if (t.date.slice(0, 7) !== ym) return;
        const v = t.lines.reduce((s2, l) => s2 + (l.a === '5180' ? l.dr - l.cr : 0), 0); if (!v) return;
        const f = t.form || {}, dc = f.debt || ((C.acct(ST, f.acc) || {}).g === 2 ? f.acc : null);
        const k = dc ? C.accName(ST, dc) : 'อื่น ๆ'; by[k] = (by[k] || 0) + v;
      });
      rows.push({ ym, tot: Object.values(by).reduce((a, b) => a + b, 0), by });
    }
    while (rows.length > 1 && !rows[0].tot) rows.shift(); // start from the first month with interest
    const mx = Math.max(1, ...rows.map((r) => r.tot)), sum = rows.reduce((a, r) => a + r.tot, 0);
    const list = rows.slice().reverse().map((r) => `<div class="col" style="gap:3px;padding:8px 0;border-bottom:1px solid var(--line)">
        <div class="row sb"><span style="font-size:14px">${C.thMonth(r.ym)}</span><span class="n" style="font-weight:600;color:${r.tot ? 'var(--amber-t)' : 'var(--muted)'}">${r.tot ? m(r.tot) : '-'}</span></div>
        ${r.tot ? `<div class="ubar"><i style="width:${(r.tot / mx * 100).toFixed(1)}%;background:#E8A33C"></i></div>
        <div class="xs muted" style="line-height:1.5">${Object.entries(r.by).sort((a, b) => b[1] - a[1]).map(([k, v]) => esc(k) + ' ' + m(v)).join(' · ')}</div>` : ''}</div>`).join('');
    sheet(`<h3>ดอกเบี้ยจ่ายปี ${Number(y) + 543}</h3>
      <div class="kv b"><span>รวมทั้งปี</span><span class="n" style="color:var(--amber-t)">${m(sum)}</span></div>
      <div class="col" style="gap:0">${list}</div>
      <div class="xs muted" style="line-height:1.5">ดอกเบี้ยแยกตามเดือนที่บันทึกการชำระหรือปรับยอด เดือนไหนไม่ได้ใส่ยอดหนี้หลังจ่าย ตัวเลขจะเป็นค่าประมาณ</div>`);
  }
  // reconcile a debt to the lender's real balance
  function debtFixSheet(code) {
    const d = C.acct(ST, code), bal = C.balance(ST, code, null, today);
    sheet(`<h3>ปรับยอด ${esc(d.name)}</h3>
      <div class="kv"><span>ยอดในแอปตอนนี้</span><span class="n neg">${m(bal)}</span></div>
      ${field('ยอดหนี้จริงตอนนี้ (ดูจากแอปเจ้าหนี้)', bahtIn('dfReal', null, 'เช่น 23,150.50'))}
      <div class="col" id="dfOut" style="gap:8px"></div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="debtFixSave" data-k="${code}">บันทึก</button></div>`);
    U.dfCode = code; U.dfWhy = null; U.dfDate = null; dfCalc();
  }
  function dfCalc() {
    const out = $('#dfOut'); if (!out) return;
    const real = sat('dfReal'), bal = C.balance(ST, U.dfCode, null, today);
    if (real == null || Number.isNaN(real)) { out.innerHTML = '<div class="small muted">ใส่ยอดจริงเพื่อดูส่วนต่าง</div>'; return; }
    const diff = real - bal;
    if (!diff) { out.innerHTML = '<div class="ok" style="padding:10px 14px">ยอดตรงกันแล้ว</div>'; return; }
    if (!U.dfWhy || (diff < 0 && U.dfWhy === 'int')) U.dfWhy = diff > 0 ? 'int' : 'ob';
    const opt = (k, t, sub) => `<button class="card col dfopt ${U.dfWhy === k ? 'on' : ''}" data-act="dfWhy" data-k="${k}" style="gap:2px;text-align:left;width:100%;color:inherit"><span style="font-weight:600;font-size:14px">${t}</span><span class="xs muted" style="line-height:1.5">${sub}</span></button>`;
    out.innerHTML = `<div class="kv b"><span>ส่วนต่าง</span><span class="n ${diff > 0 ? 'neg' : 'pos'}">${diff > 0 ? '+' : '−'}${m(Math.abs(diff))}</span></div>
      ${diff > 0 ? opt('int', 'เป็นดอกเบี้ย / ค่าธรรมเนียม', 'บันทึกเป็นรายจ่ายดอกเบี้ย ยอดหนี้เพิ่มขึ้น ' + m(diff)) + (U.dfWhy === 'int' ? field('ลงดอกเบี้ยวันที่', `<input type="date" class="input" id="dfDate" value="${U.dfDate || today}" max="${today}">`) : '') : `<div class="xs muted" style="line-height:1.5">ยอดจริงน้อยกว่าในแอป ถ้าลืมบันทึกการผ่อนงวดไหน ให้กด "ชำระหนี้" ย้อนหลังแทน จะได้ประวัติครบ</div>`}
      ${opt('ob', 'แก้ยอดยกมาให้ถูก', 'ใช้เมื่อยอดตั้งต้นผิดมาตั้งแต่แรก แก้ยอด ณ ' + C.thDate(C.obInfo(ST).date) + ' ไม่สร้างรายการใหม่')}`;
  }
  const SAMPLE_DEBTS = [
    ['Easy cash', 'loan', 25, 1, 9330.6, 59943, 0], ['SPayLater', 'later', 25, 5, 4082.57, 10332.3, 0], ['SPayLater Xtra', 'loan', 25, 5, 1066.61, 5122.81, 0],
    ['Firstchoice', 'loan', 25, 1, 1619, 32529.79, 0], ['Promise', 'loan', 25, 4, 698, 23640, 0], ['Umay+', 'loan', 33, 4, 795.76, 24858.5, 0], ['LINE BK', 'loan', 33, 1, 3028, 8000, 0]];
  function taxView() {
    const yNow = Number(today.slice(0, 4));
    const years = []; for (let y = yNow; y >= yNow - 3; y--) years.push(y);
    const proj = U.taxProject && U.taxYear === yNow;
    const t = C.computeTax(ST, U.taxYear, { project: proj });
    const kv = (k, v, cls) => `<div class="kv ${cls || ''}"><span>${k}</span><span class="n">${v}</span></div>`;
    const inc = Object.keys(t.by).sort().map((k) => kv('เงินได้ ' + k, mb(t.by[k]))).join('') || kv('ยังไม่มีเงินได้ที่ต้องเสียภาษี', '0');
    const steps = t.steps.map((s) => kv(`${s.from.toLocaleString('en-US')} – ${s.to.toLocaleString('en-US')} ${s.rate ? '× ' + Math.round(s.rate * 100) + '%' : '(ยกเว้น)'}`, mb(s.tax), s.rate ? '' : 'muted')).join('');
    const mid = !proj && U.taxYear === yNow, pre = mid ? 'ถ้าคิดถึงตอนนี้: ' : '';
    const res = t.due > 0 ? `<div class="kv b neg" style="font-size:15px"><span>${pre}ต้องจ่ายเพิ่ม</span><span class="n">${mb(t.due)}</span></div>`
      : t.due < 0 ? `<div class="kv b pos" style="font-size:15px"><span>${pre}ขอคืนได้</span><span class="n">${mb(-t.due)}</span></div>`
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
      ${histCard()}
      ${planCard(yNow)}
      <button class="btn block" data-act="editDed">แก้ไขค่าลดหย่อนปี ${t.be}</button>
      <div class="xs muted" style="line-height:1.6">${t.projected ? 'ประมาณการ: เงินได้ 40(1) ภาษีหัก และประกันสังคม คิดจากค่าเฉลี่ยต่อเดือนที่มีข้อมูล (รวมเดือนที่กรอกย้อนหลัง) แล้วเติมเดือนที่เหลือ · ' : ''}ใช้กฎภาษีปี ${t.rules.basedOn} (เพดานประกันสังคม ${t.rules.ssCap.toLocaleString('en-US')} บาท) · หักค่าใช้จ่ายเงินได้ 40(5)-(8) ใช้อัตราเหมาแบบย่อ · ผลลัพธ์เป็นการประมาณเพื่อวางแผน ควรตรวจกับ e-Filing ของกรมสรรพากรอีกครั้ง</div>`;
  }

  // salary typed in by hand for months not recorded in the app (tax only, never posted to the books)
  function histCard() {
    const ms = C.taxMonths(ST, U.taxYear), TH = C.TH_M;
    const nApp = ms.filter((x) => x.src === 'app').length, nHist = ms.filter((x) => x.src === 'hist').length;
    const open = U.open.taxHist;
    const tag = (x) => x.src === 'app' ? '<span class="badge">จากรายการ</span>'
      : x.src === 'hist' ? '<span class="badge" style="color:var(--blue-t);background:var(--blue-bg)">กรอกย้อนหลัง</span>' : '<span class="xs dim">ว่าง</span>';
    const rows = ms.map((x) => `<button class="list-row" data-act="histEdit" data-m="${x.m}" style="padding:8px 0">
        <span style="width:42px;font-size:14px">${TH[x.m - 1]}</span>
        <span style="flex:1;min-width:0">${tag(x)}${x.wht ? `<span class="xs muted" style="margin-left:6px">หัก ${mb(x.wht)}</span>` : ''}</span>
        <span class="n" style="font-size:14px;${x.src ? '' : 'color:var(--dim)'}">${x.src ? mb(x.inc) : '–'}</span><span class="dim" style="width:14px;text-align:right">${x.src === 'app' ? '' : '›'}</span></button>`).join('');
    return `<div class="card col" style="gap:0;padding-top:4px;padding-bottom:${open ? 8 : 4}px">
      <button class="acc-h${open ? ' open' : ''}" data-act="toggleOpen" data-k="taxHist"><span><span style="display:block;font-weight:500;font-size:14px">เงินเดือนย้อนหลัง</span>
        <span class="xs muted">จากรายการ ${nApp} เดือน · กรอกย้อนหลัง ${nHist} เดือน</span></span>${CHEV}</button>
      ${open ? `<div class="col" style="gap:0">${rows}</div>
        <button class="btn sm block" style="margin-top:8px" data-act="histBulk">กรอกเท่ากันหลายเดือน</button>
        <div class="xs muted" style="margin-top:8px;line-height:1.6">ใช้คิดภาษีอย่างเดียว ไม่ลงสมุดรายวันและไม่กระทบยอดเงิน · เดือนที่มีรายการเงินเดือนในแอปแล้วจะใช้ตัวเลขจากรายการแทน</div>` : ''}</div>`;
  }
  function histSheet(m) {
    const be = U.taxYear + 543, TH = C.TH_M, bulk = !m;
    const h = (!bulk && ((ST.settings.taxHist || {})[be] || {})[m]) || {};
    const v = (k) => (h[k] ? h[k] / 100 : '');
    const num = (k, label) => field(label, `<input class="input n" inputmode="decimal" data-hist="${k}" value="${v(k)}" placeholder="0">`);
    const msel = (id, sel) => `<select class="select" id="${id}">${TH.map((n, i) => `<option value="${i + 1}"${i + 1 === sel ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    sheet(`<h3>${bulk ? 'กรอกเท่ากันหลายเดือน' : 'เงินเดือน ' + C.TH_MF[m - 1] + ' ' + be}</h3>
      <div class="xs muted">${bulk ? 'ใส่ยอดต่อเดือน แอปจะกรอกให้ทุกเดือนในช่วงที่เลือก ข้ามเดือนที่มีรายการในแอปแล้ว' : 'ตัวเลขตามสลิปเงินเดือน ใช้คิดภาษีอย่างเดียว'}</div>
      ${bulk ? `<div class="grid2">${field('ตั้งแต่', msel('hFrom', 1))}${field('ถึง', msel('hTo', Math.max(1, (U.taxYear === Number(today.slice(0, 4)) ? Number(today.slice(5, 7)) - 1 : 12))))}</div>` : ''}
      <div class="grid2">${num('sal', 'เงินเดือน')}${num('ot', 'ค่าล่วงเวลา (OT)')}</div>
      <div class="grid2">${num('bonus', 'โบนัส')}${num('extra', 'เงินพิเศษ')}</div>
      <div class="grid2">${num('wht', 'ภาษีหัก ณ ที่จ่าย')}${num('ss', 'ประกันสังคม')}</div>
      ${!bulk && h.sal !== undefined ? `<button class="btn danger" data-act="histDel" data-m="${m}">ลบเดือนนี้</button>` : ''}
      <button class="btn primary" data-act="histSave" data-m="${m || ''}">บันทึก</button>`);
  }

  function planCard(yNow) {
    if (U.taxProject || U.taxYear !== yNow) return '';
    const p = C.withholdingPlan(ST, U.taxYear); if (!p) return '';
    const kv = (k, v, cls) => `<div class="kv ${cls || ''}"><span>${k}</span><span class="n">${v}</span></div>`;
    const TH = C.TH_M;
    let verdict, body;
    if (p.left === 0) {
      verdict = p.dueNow > 0 ? `<div class="bad" style="text-align:left">ครบ 12 เดือนแล้ว ตอนยื่นภาษีต้องจ่ายเพิ่ม <b class="n">${mb(p.dueNow)}</b> บาท</div>` : `<div class="ok" style="text-align:left">ครบ 12 เดือนแล้ว ถูกหักพอ${p.dueNow < 0 ? ' ขอคืนได้ <b class="n">' + mb(-p.dueNow) + '</b> บาท' : 'ดี'}</div>`;
      body = '';
    } else {
      const months = TH.slice(p.last).join(', ');
      verdict = p.extra > 0
        ? `<div class="bad" style="text-align:left;line-height:1.6">ยอดที่ถูกหักตอนนี้ยังไม่พอ ควรถูกหักเดือนละ <b class="n">${mb(p.perMonth)}</b> บาท<br><span class="xs">มากกว่าตอนนี้เดือนละ ${mb(p.extra)} บาท · แจ้งฝ่ายบุคคลให้ปรับยอดหัก ณ ที่จ่าย</span></div>`
        : `<div class="ok" style="text-align:left;line-height:1.6">ยอดที่ถูกหักตอนนี้พอแล้ว<br><span class="xs">หักเท่าเดิมต่อไป สิ้นปี${p.dueIfSame < 0 ? 'ขอคืนได้ประมาณ ' + mb(-p.dueIfSame) + ' บาท' : 'พอดี'}</span></div>`;
      body = kv(`เดือนที่เหลือ (${months})`, p.left + ' เดือน') + kv('ควรถูกหักเดือนละ', mb(p.perMonth), 'b') +
        (p.extra > 0 ? kv('ถ้าหักเท่าเดิม สิ้นปีต้องจ่ายเพิ่มตอนยื่น ภ.ง.ด.91', mb(p.dueIfSame), 'neg') : '');
    }
    return `<div class="card col" style="gap:2px"><div style="font-weight:500;margin-bottom:4px">ภาษีหัก ณ ที่จ่ายเดือนที่เหลือ</div>
      ${kv('ภาษีทั้งปี (ประมาณการ)', mb(p.tax))}
      ${kv('ถูกหักแล้ว ม.ค.–' + TH[p.last - 1], '−' + mb(p.soFar), 'muted')}
      ${kv('ยังต้องหักอีก', mb(p.need), 'b')}
      ${kv('ตอนนี้ถูกหักเฉลี่ยเดือนละ', mb(p.avg), 'muted')}
      ${body}<div style="margin-top:8px">${verdict}</div>
      <div class="xs muted" style="margin-top:6px;line-height:1.6">วิธีคิด: (ภาษีทั้งปี − ภาษีที่ถูกหักแล้ว) ÷ จำนวนเดือนที่เหลือ · นายจ้างเป็นผู้หักและยื่น ภ.ง.ด.1 · ตัวเลขนี้ใช้เช็กหรือแจ้งฝ่ายบุคคลเท่านั้น</div></div>`;
  }

  // ----- settings -----
  const CHEV = '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  // settings: small line icons (24x24 stroke paths)
  const SI = {
    flag: 'M5 21V4h11l-1.5 4L16 12H5', tree: 'M4 5h6v4H4zM14 15h6v4h-6zM14 5h6v4h-6zM7 9v8h7M7 13h7', copy: 'M8 8h11v11H8zM5 16V5h11',
    leaf: 'M5 19c0-8 6-14 14-14 0 8-6 14-14 14zM5 19l7-7', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', play: 'M8 5l11 7-11 7z',
    lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', up: 'M12 16V4M7 9l5-5 5 5M5 20h14', down: 'M12 4v12M7 11l5 5 5-5M5 20h14',
    file: 'M7 3h7l5 5v13H7zM14 3v5h5', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', back: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'
  };
  const sIco = (k, c) => `<span class="sico" style="background:${c}"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SI[k]}"/></svg></span>`;
  const sRow = (o) => `<${o.tag || 'button'} class="list-row srow"${o.act ? ` data-act="${o.act}"` : ''}${o.k ? ` data-k="${o.k}"` : ''}${o.tag === 'label' ? ' style="cursor:default"' : ''}>${sIco(o.ico, o.col)}<span style="flex:1;text-align:left;min-width:0"><span style="display:block;font-size:14px${o.danger ? ';color:var(--red-t)' : ''}">${o.t}</span>${o.sub ? `<span class="xs muted">${o.sub}</span>` : ''}</span>${o.right == null ? '<span class="dim">›</span>' : o.right}</${o.tag || 'button'}>`;
  const sSec = (title, body, note) => `<div class="ssec">${title}</div><div class="card flush scard">${body}</div>${note ? `<div class="xs muted snote">${note}</div>` : ''}`;
  SCREENS.set = function () {
    const ob = C.openingOf(ST), obAccts = ST.accounts.filter((a) => (a.g === 1 && a.sys !== 'wht' && !a.hold) || a.g === 2);
    const obTotal = obAccts.reduce((s2, a) => s2 + (a.g === 1 ? 1 : -1) * (ob[a.code] || 0), 0);
    const lb = ST.settings.lastBackup, days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
    const sel = (key, w, list, cur) => `<select class="select" style="width:${w}px;margin:0;height:36px;line-height:36px" data-in="${key}">${list.map(([v, t]) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const chev = (k) => `<span class="dim" style="transition:transform .2s;transform:rotate(${U.open[k] ? 90 : 0}deg)">›</span>`;
    return `<div class="page"><div class="h1">ตั้งค่า</div>
      ${sSec('บัญชีและข้อมูลตั้งต้น',
        sRow({ ico: 'flag', col: '#2F9E74', t: 'ยอดยกมา', sub: `เริ่มใช้ ${C.thDate(ST.settings.startDate, true)} · สุทธิ ${m(obTotal, { dec: 2 })}`, act: 'toggleOpen', k: 'ob', right: chev('ob') })
        + (U.open.ob ? `<div class="col" style="padding:4px 0 14px;gap:10px">${field('วันที่เริ่มใช้', dateIn('obDate', ST.settings.startDate))}
          ${obAccts.map((a) => field(`${esc(a.name)}${a.g === 2 ? ' (ยอดหนี้)' : ''}`, `<input class="input n" inputmode="decimal" data-ob="${a.code}" value="${ob[a.code] ? ob[a.code] / 100 : ''}" placeholder="0">`)).join('')}
          <div class="xs muted">ลงคู่กับบัญชี ทุน (ส่วนของเจ้าของ) ให้อัตโนมัติ</div>
          <button class="btn primary" data-act="saveOpening">บันทึกยอดยกมา</button></div>` : '')
        + sRow({ ico: 'tree', col: '#5B6CFF', t: 'ผังบัญชี', sub: `${ST.accounts.filter((a) => !a.hidden).length} บัญชี · เพิ่ม แก้ชื่อ เลขที่ ซ่อน`, act: 'toggleOpen', k: 'coa', right: chev('coa') })
        + (U.open.coa ? `<div style="padding-bottom:6px">${C.GROUPS.map((g) => `<button class="list-row" style="padding-left:40px" data-act="coaGroup" data-g="${g.g}"><span class="gbadge g${g.g}">${g.g}</span><span style="flex:1"><span style="display:block;font-size:14px">${g.name}</span><span class="xs muted">${ST.accounts.filter((a) => a.g === g.g && !a.hidden).length} บัญชี</span></span><span class="dim">›</span></button>`).join('')}</div>` : ''))}
      ${sSec('การบันทึก',
        sRow({ tag: 'label', ico: 'copy', col: '#E8A33C', t: 'เตือนรายการซ้ำ', sub: 'ชื่อ ยอด บัญชี และวันเดียวกัน', right: sel('dupMin', 112, [[0, 'ปิด'], [5, '5 นาที'], [10, '10 นาที'], [30, '30 นาที'], [120, '2 ชั่วโมง']], Number(ST.settings.dupMinutes)) }))}
      ${sSec('การแสดงผล',
        sRow({ ico: 'leaf', col: '#3BB273', t: 'โหมดประหยัดพลังงาน', sub: 'พื้นหลังนิ่ง ดาวเคราะห์ขยับเมื่อแตะ', act: 'eco', right: `<span class="switch ${window.CF_ECO ? 'on' : ''}"></span>` })
        + sRow({ tag: 'label', ico: 'spark', col: '#B98CFF', t: 'ทดลองลูกเล่นโลโก้', right: sel('fxDemo', 132, [['', 'ตามจริง'], ['moon', 'เที่ยงคืน'], ['pay', 'วันเงินเดือนออก'], ['newyear', 'ปีใหม่'], ['songkran', 'สงกรานต์'], ['warn', 'ใช้เกินรายรับ']], U.fxDemo || '') })
        + sRow({ ico: 'play', col: '#3F8CFF', t: 'ดูหน้าเปิดแอปอีกครั้ง', act: 'replaySplash' }))}
      ${sSec('ความปลอดภัย',
        sRow({ ico: 'lock', col: '#6B7280', t: 'ล็อกแอปด้วย PIN', sub: ST.settings.pinHash ? 'เปิดอยู่ · ต้องใส่ PIN ทุกครั้งที่เปิดแอป' : 'ปิดอยู่', act: 'pin', right: `<span class="switch ${ST.settings.pinHash ? 'on' : ''}"></span>` }))}
      ${sSec('ตารางออนไลน์', sRow({ ico: 'up', col: '#1F9D55', t: 'Google Sheets', sub: `<span id="syncSub">${esc(syncText())}</span>`, act: 'linkSheet' }))}
      ${sSec('Excel',
        sRow({ ico: 'down', col: '#1F9D55', t: 'นำเข้าจาก Excel / CSV', sub: 'ใช้ชีต "รายการ" ในแม่แบบ', act: 'xlImport' })
        + sRow({ ico: 'up', col: '#1F9D55', t: 'ส่งออกเป็น Excel', sub: 'แก้แล้วนำเข้ากลับได้', act: 'xlExport' })
        + sRow({ ico: 'file', col: '#1F9D55', t: 'ดาวน์โหลดแม่แบบเปล่า', act: 'xlTemplate' }))}
      ${sSec('สำรองข้อมูล',
        sRow({ ico: 'save', col: days == null || days > 7 ? '#E8743C' : '#2F9E74', t: 'สำรองข้อมูลเป็นไฟล์', sub: lb ? `ล่าสุด ${new Date(lb).toLocaleDateString('th-TH')}${days > 0 ? ' · ' + days + ' วันที่แล้ว' : ' · วันนี้'}` : 'ยังไม่เคยสำรอง', act: 'backup' })
        + sRow({ ico: 'back', col: '#3F8CFF', t: 'กู้คืนจากไฟล์', sub: 'แทนที่ข้อมูลทั้งหมดในเครื่องนี้', act: 'restore' }),
        linked() ? 'ข้อมูลเก็บในเครื่องนี้และในไฟล์ Google Sheets ของคุณ' : 'ข้อมูลเก็บในเครื่องนี้เท่านั้น ไม่ได้ส่งขึ้นอินเทอร์เน็ต สำรองไว้เป็นประจำ')}
      ${sSec('', sRow({ ico: 'trash', col: '#D9443F', t: 'ล้างข้อมูลทั้งหมด', danger: true, act: 'wipe' }))}
      <div class="sabout">${LOGO}<div style="font-weight:600;margin-top:6px">Cashfull</div><div class="xs muted">เวอร์ชัน ${VERSION} · ${C.live(ST).length} รายการ</div></div>
      <input type="file" id="restoreFile" hidden>
      <input type="file" id="xlFile" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden>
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
      <div class="row" style="gap:10px;align-items:flex-end"><div style="width:96px;flex:none">${field('เลขที่', `<input class="input n mono" id="accCode" inputmode="numeric" maxlength="6" value="${a.code}">`)}</div><div style="flex:1">${field('ชื่อบัญชี', `<input class="input" id="accName" value="${esc(a.name)}" placeholder="ชื่อบัญชี">`)}</div></div>
      <div class="xs muted" style="line-height:1.5;margin-top:-4px">ขึ้นต้นด้วย ${a.g} · 4–6 หลัก เช่น 51041 จะเรียงต่อจาก 5104 · ถ้าเลขซ้ำจะสลับเลขกันได้</div>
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
  // share sheet on iPhone (save to Files), download elsewhere. Returns false if cancelled.
  async function saveFile(blob, name, type) {
    const file = new File([blob], name, { type: type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    const url = URL.createObjectURL(file); const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }
  async function doBackup() {
    const ok = await saveFile(C.exportData(ST), `cashfull-backup-${today.replace(/-/g, '')}.json`, 'application/json');
    if (!ok) return;
    ST.settings.lastBackup = Date.now(); persist(); toast('สำรองข้อมูลแล้ว'); render();
  }

  // ---------- Excel import / export ----------
  const XL = window.XLSX, IO = window.CFIO;
  const XCOLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  async function templateBuf() {
    const r = await fetch('template.xlsx', { cache: 'no-cache' }).catch(() => null) || await fetch('template.xlsx');
    if (!r || !r.ok) throw new Error('โหลดไฟล์แม่แบบไม่ได้');
    return r.arrayBuffer();
  }
  async function makeWorkbook(rows) {
    const buf = await templateBuf();
    return XL.fillTemplate(buf, {
      'รายการ': { startRow: 2, cols: XCOLS, rows: rows },
      'ผังบัญชี': { startRow: 5, cols: ['A', 'C', 'D', 'F'], rows: IO.coaRows(ST) }
    });
  }
  function exportSheet() {
    const y = today.slice(0, 4);
    sheet(`<h3>ส่งออกเป็น Excel</h3><div class="small muted">ได้ไฟล์แบบเดียวกับแม่แบบ (มีดรอปดาวน์ ช่องตรวจ สรุปรายเดือน) แก้ใน Excel แล้วนำเข้ากลับได้</div>
      <div class="grid2">${field('ตั้งแต่วันที่', `<input type="date" class="input" id="xFrom" value="${y}-01-01">`)}${field('ถึงวันที่', `<input type="date" class="input" id="xTo" value="${y}-12-31">`)}</div>
      <div class="xs muted">ยอดยกมาไม่ถูกส่งออก (ตั้งในหน้าตั้งค่า) · บิลแยกหมวดส่งออกเป็นหลายแถวที่มีเลขกลุ่มบิลเดียวกัน</div>
      <button class="btn primary" data-act="xlExportGo">ส่งออก</button>`);
  }
  async function exportGo() {
    const from = $('#xFrom').value, to = $('#xTo').value;
    if (!from || !to || from > to) { toast('ช่วงวันที่ไม่ถูกต้อง'); return; }
    const rows = IO.txnsToRows(ST, from, to);
    if (!rows.length) { toast('ไม่มีรายการในช่วงนี้'); return; }
    try {
      const blob = await makeWorkbook(rows);
      const ok = await saveFile(blob, `cashfull-${from.replace(/-/g, '')}-${to.replace(/-/g, '')}.xlsx`, blob.type);
      if (ok) { closeSheet(); toast(`ส่งออก ${rows.length} แถวแล้ว`); }
    } catch (e) { toast(e.message || 'ส่งออกไม่สำเร็จ'); }
  }
  async function templateGo() {
    try { const blob = await makeWorkbook([]); await saveFile(blob, 'Cashfull-import-template.xlsx', blob.type); }
    catch (e) { toast(e.message || 'สร้างแม่แบบไม่สำเร็จ'); }
  }
  let pendingImport = null;
  async function importFile(f) {
    let rows;
    try {
      if (/\.csv$/i.test(f.name) || f.type === 'text/csv') rows = XL.readCSV(await f.text());
      else rows = (await XL.readSheet(await f.arrayBuffer(), 'รายการ')).rows;
    } catch (e) { toast(e.message || 'อ่านไฟล์ไม่ได้'); return; }
    const res = IO.rowsToTxns(ST, rows);
    pendingImport = res; pendingImport.skip = true;
    importSheet();
  }
  function importSheet() {
    const r = pendingImport, s = r.stats, ok = r.items.length;
    const n = r.items.filter((i) => !(r.skip && i.dup)).length;
    const errs = r.errors.slice(0, 30).map((e) => `<div class="kv small"><span class="muted" style="white-space:nowrap">แถว ${e.row}</span><span style="text-align:right">${esc(e.msg)}</span></div>`).join('');
    sheet(`<h3>นำเข้ารายการ</h3>
      ${ok ? `<div class="card col" style="gap:2px;background:var(--bg)">
        <div class="kv"><span>ช่วงวันที่</span><span>${C.thDate(s.from, true)} – ${C.thDate(s.to, true)}</span></div>
        <div class="kv"><span>รายรับ ${s.inc} รายการ</span><span class="n pos">${C.fmt(s.incSum)}</span></div>
        <div class="kv"><span>รายจ่าย ${s.exp} รายการ</span><span class="n neg">${C.fmt(s.expSum)}</span></div>
        <div class="kv"><span>โอน</span><span>${s.tr} รายการ</span></div></div>` : ''}
      ${s.dups ? `<button class="btn row sb" data-act="xlSkip"><span class="small" style="text-align:left">ข้าม ${s.dups} รายการที่มีอยู่แล้ว<br><span class="xs muted">วันที่ ชื่อ จำนวนเงิน บัญชี ตรงกัน</span></span><span class="switch ${r.skip ? 'on' : ''}"></span></button>` : ''}
      ${r.errors.length ? `<div class="bad" style="text-align:left">มี ${r.errors.length} แถวที่ผิด แถวเหล่านี้จะไม่ถูกนำเข้า</div><div class="card col" style="gap:0;background:var(--bg);max-height:200px;overflow:auto">${errs}${r.errors.length > 30 ? '<div class="xs muted">…</div>' : ''}</div>` : (ok ? '<div class="ok">✓ ทุกแถวถูกต้อง</div>' : '')}
      <div class="xs muted">ออกเลขที่ IV / PV / JV ให้ตามเดือนของแต่ละรายการ · ถ้าเกิดปัญหากลางทาง จะไม่นำเข้าเลยสักรายการ</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn primary" data-act="xlImportGo" ${n ? '' : 'disabled style="opacity:.5"'}>นำเข้า ${n} รายการ</button></div>`);
  }
  async function importGo() {
    const r = pendingImport; if (!r) return;
    try {
      const out = IO.applyImport(ST, r.items, { skipDups: r.skip });
      ST = out.state; await persist(); pendingImport = null; closeSheet(); toast(`นำเข้าแล้ว ${out.count} รายการ`); render();
    } catch (e) { toast(e.message); }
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
    go: (el) => { if (el.dataset.to === 'plan' && U.screen !== 'plan') U.planTab = ''; go(el.dataset.to); },
    hide: () => { U.hide = !U.hide; render(); },
    month: (el) => { U.month = C.shiftMonth(U.month, Number(el.dataset.k)); render(); },
    rg: (el) => { U.rg = el.dataset.k; render(); },
    ct: (el) => { U.ct = el.dataset.k; render(); },
    goTax: () => { U.planTab = 'tax'; U.taxYear = Number(today.slice(0, 4)); go('plan'); },
    planTab: (el) => { U.planTab = el.dataset.k; if (U.planTab === 'budget') U.month = today.slice(0, 7); render(); $('#view').scrollTop = 0; },
    planOpen: (el) => { U.planTab = el.dataset.k; if (U.planTab === 'budget') U.month = today.slice(0, 7); go('plan'); },
    goOpening: () => { U.open.ob = true; go('set'); },
    accTab: (el) => { U.accTab = el.dataset.k; try { localStorage.setItem('cf.accTab', U.accTab); } catch (_) {} render(); },
    eco: () => {
      window.CF_ECO = !window.CF_ECO; document.body.classList.toggle('eco', window.CF_ECO);
      try { localStorage.setItem('cf.eco', window.CF_ECO ? '1' : '0'); } catch (_) {}
      if (!window.CF_ECO) { if (window.CFSpace && CFSpace.wake) CFSpace.wake(); if (window.CFOrbit && CFOrbit.wake) CFOrbit.wake(1e12); }
      toast(window.CF_ECO ? 'เปิดโหมดประหยัดพลังงาน' : 'ปิดโหมดประหยัดพลังงาน'); render();
    },
    budEdit: (el) => budEdit(el.dataset.k || null),
    budAvg: (el) => { $('#bAmt').value = (Number(el.dataset.v) / 100).toFixed(0); },
    budSave: () => {
      const c = $('#bCat').value, v = sat('bAmt');
      if (!(v > 0)) { toast('ใส่งบต่อเดือน'); return; }
      ST.budgets = ST.budgets || {}; ST.budgets[c] = v; persist(); closeSheet(); toast('ตั้งงบ ' + C.accName(ST, c) + ' แล้ว'); render();
    },
    budDel: (el) => { if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อลบ'; return; } delete ST.budgets[el.dataset.k]; persist(); closeSheet(); toast('ลบงบแล้ว'); render(); },
    debtOpen: (el) => debtOpen(el.dataset.k),
    debtEdit: (el) => debtEdit(el.dataset.k || null),
    dType: (el) => { U.dType = el.dataset.k; document.querySelectorAll('#dType button').forEach((b) => b.classList.toggle('on', b === el)); },
    debtSave: (el) => {
      const name = $('#dName').value.trim(); if (!name) { toast('ใส่ชื่อหนี้'); return; }
      const meta = { since: (C.acct(ST, el.dataset.k || '') || { debt: {} }).debt.since || today, type: U.dType || 'loan', rate: Number($('#dRate').value) || 0, due: Math.min(31, Math.max(0, parseInt($('#dDue').value, 10) || 0)), min: sat('dMin') || 0, limit: sat('dLimit') || 0 };
      const start = sat('dStart'); if ([meta.min, meta.limit, start].some((v) => Number.isNaN(v))) { toast('ตัวเลขไม่ถูกต้อง'); return; }
      const code = el.dataset.k || null, a = code && C.acct(ST, code);
      if (!a && ST.accounts.some((x) => x.name === name && x.g !== 2)) { toast('ชื่อนี้ซ้ำกับบัญชีอื่น'); return; }
      const ex = !a && ST.accounts.find((x) => x.name === name && x.g === 2);
      C.saveDebt(ST, a ? code : ex ? ex.code : null, name, meta, start || 0);
      persist(); closeSheet(); toast(a ? 'แก้ไขแล้ว' : 'เพิ่มหนี้แล้ว'); render();
    },
    debtSample: () => {
      SAMPLE_DEBTS.forEach(([n, t, r, due, min, bal]) => { const ex = ST.accounts.find((x) => x.name.toLowerCase() === n.toLowerCase() && x.g === 2); C.saveDebt(ST, ex ? ex.code : null, n, { since: today, type: t, rate: r, due: due, min: C.toSatang(min), limit: 0 }, C.toSatang(bal)); });
      persist(); toast('ใส่หนี้ตัวอย่างแล้ว'); render();
    },
    debtPay: (el) => debtPaySheet(el.dataset.k),
    debtFix: (el) => debtFixSheet(el.dataset.k),
    intSheet: (el) => intSheet(el.dataset.k),
    assetEdit: (el) => assetEdit(el.dataset.k || null),
    assetOpen: (el) => assetOpen(el.dataset.k),
    aType: (el) => { U.aType = el.dataset.k; document.querySelectorAll('#aType button').forEach((b) => b.classList.toggle('on', b === el)); $('#aLifeBox').style.display = U.aType === 'item' ? '' : 'none'; },
    assetSave: (el) => {
      const name = $('#aName').value.trim(); if (!name) { toast('ใส่ชื่อทรัพย์สิน'); return; }
      const code = el.dataset.k || null;
      if (ST.accounts.some((x) => x.name === name && x.code !== code)) { toast('ชื่อนี้ซ้ำกับบัญชีอื่น'); return; }
      const life = parseInt(($('#aLife') || {}).value, 10) || 0;
      if (U.aType === 'item' && !(life > 0)) { toast('ใส่อายุใช้งานเป็นเดือน'); return; }
      if (!code) { const amt = sat('aAmt'); if (!(amt > 0)) { toast('ใส่ราคาที่ซื้อ'); return; } }
      try {
        const a = C.saveAsset(ST, code, name, { type: U.aType || 'invest', life: U.aType === 'item' ? life : 0 });
        if (!code) assetBuyOrOpen($('#aDate').value, a.code, $('#aFrom').value, sat('aAmt'));
        persist(); closeSheet(); toast(code ? 'แก้ไขแล้ว' : 'เพิ่มทรัพย์สินแล้ว'); render();
      } catch (e) { toast(e.message); }
    },
    assetBuy: (el) => assetFormSheet(el.dataset.k, 'buy'),
    assetReval: (el) => assetFormSheet(el.dataset.k, 'reval'),
    assetSell: (el) => { if (C.balance(ST, el.dataset.k, null, today) > 0) assetFormSheet(el.dataset.k, 'sell'); },
    assetDo: (el) => {
      const code = el.dataset.k, op = el.dataset.op, date = $('#afDate').value, amt = sat('afAmt');
      if (amt == null || Number.isNaN(amt) || amt < 0 || (op !== 'reval' && !(amt > 0))) { toast('ใส่จำนวนเงิน'); return; }
      try {
        if (op === 'buy') assetBuyOrOpen(date, code, $('#afAcc').value, amt);
        if (op === 'reval') { if (!C.assetReval(ST, { date, asset: code, value: amt })) { toast('มูลค่าเท่าเดิม'); return; } }
        if (op === 'sell') C.assetSell(ST, { date, asset: code, to: $('#afAcc').value, price: amt });
        U.justSaved = true; persist(); closeSheet(); toast({ buy: 'บันทึกการซื้อแล้ว', reval: 'ปรับมูลค่าแล้ว', sell: 'บันทึกการขายแล้ว' }[op]); render();
      } catch (e) { toast(e.message); }
    },
    assetDep: (el) => { const n = C.assetDep(ST, el.dataset.k, today).length; if (!n) { toast('ค่าเสื่อมเป็นปัจจุบันแล้ว'); return; } persist(); closeSheet(); toast('ลงค่าเสื่อม ' + n + ' เดือนแล้ว'); render(); },
    depAll: () => { let n = 0; C.assets(ST, today).forEach((a) => { n += C.assetDep(ST, a.code, today).length; }); persist(); toast('ลงค่าเสื่อม ' + n + ' รายการแล้ว'); render(); },
    dfWhy: (el) => { const d = $('#dfDate'); if (d) U.dfDate = d.value; U.dfWhy = el.dataset.k; dfCalc(); },
    debtFixSave: (el) => {
      const code = el.dataset.k, real = sat('dfReal');
      if (real == null || Number.isNaN(real) || real < 0) { toast('ใส่ยอดจริง'); return; }
      const diff = real - C.balance(ST, code, null, today);
      if (!diff) { closeSheet(); toast('ยอดตรงกันแล้ว'); return; }
      try {
        if (U.dfWhy === 'int' && diff > 0) {
          const dt = ($('#dfDate') || {}).value || today;
          const t = C.saveTxn(ST, 'exp', { date: dt > today ? today : dt, name: 'ดอกเบี้ย ' + C.accName(ST, code) + ' (ปรับยอด)', cat: '5180', acc: code, amount: diff });
          persist(); closeSheet(); okPop('ปรับยอดแล้ว', t.no);
        } else {
          const o = C.obInfo(ST), start = (o.bal[code] || 0) + diff;
          if (start < 0) { toast('ยอดยกมาจะติดลบ ลองบันทึกการชำระย้อนหลังแทน'); return; }
          C.saveDebt(ST, code, C.accName(ST, code), C.acct(ST, code).debt, start);
          persist(); closeSheet(); toast('แก้ยอดยกมาแล้ว');
        }
        render();
      } catch (e) { toast(e.message); }
    },
    debtPaySave: (el) => {
      const amount = sat('dpAmt'), date = $('#dpDate').value, acc = $('#dpAcc').value, id = el.dataset.id || null;
      if (!(amount > 0)) { toast('ใส่ยอดที่จ่าย'); return; }
      try {
        const o = dpInput(); Object.assign(o, { date, acc, amount, debt: el.dataset.k });
        if ([o.interest, o.after].some((v) => Number.isNaN(v))) { toast('ตัวเลขไม่ถูกต้อง'); return; }
        const f = C.debtPayForm(ST, o, id);
        const t = C.saveTxn(ST, 'exp', f, id); U.justSaved = true; persist(); closeSheet();
        const left = C.balance(ST, el.dataset.k, null, f.date), prin = (f.splits.find((x) => x.cat === el.dataset.k) || { amount: 0 }).amount;
        debtPop(C.accName(ST, el.dataset.k), t.no, left + prin, left); render();
      } catch (e) { toast(e.message); }
    },
    debtDraw: (el) => debtDrawSheet(el.dataset.k),
    debtDrawSave: (el) => {
      const amount = sat('ddAmt'); if (!(amount > 0)) { toast('ใส่จำนวนเงิน'); return; }
      try { const t = C.saveTxn(ST, 'tr', { date: $('#ddDate').value, name: 'กดเงิน ' + C.accName(ST, el.dataset.k), from: el.dataset.k, to: $('#ddAcc').value, amount }); persist(); closeSheet(); okPop('บันทึกกดเงินแล้ว', t.no); render(); }
      catch (e) { toast(e.message); }
    },
    debtSpend: (el) => { closeSheet(); newEntry('exp'); E.acc = el.dataset.k; E.touchedAcc = true; U.prev = U.screen; U.screen = 'entry'; render(); },
    debtPlan: () => { U.planAmt = null; debtPlanSheet(); },
    planM: (el) => { U.planM = el.dataset.k; debtPlanSheet(); },
    detail: (el) => detail(el.dataset.id),
    closeSheet: closeSheet,
    editTx: (el) => {
      const t = ST.txns.find((x) => x.id === el.dataset.id); closeSheet();
      if (t.kind === 'ob') { U.open.ob = true; go('set'); return; }
      if (t.form && t.form.debt) { debtPaySheet(t.form.debt, t); return; }
      if (t.form && t.form.asset) { closeSheet(); toast('รายการทรัพย์สินแก้ไม่ได้ ลบแล้วบันทึกใหม่จากหน้าทรัพย์สิน'); return; }
      loadEntry(t); U.prev = U.screen; U.screen = 'entry'; render(); $('#view').scrollTop = 0;
    },
    delTx: (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อลบ'; return; }
      const vt = ST.txns.find((x) => x.id === el.dataset.id);
      C.voidTxn(ST, el.dataset.id);
      const nd = vt && vt.form && vt.form.aop === 'buy' ? C.assetCleanup(ST, vt.form.asset) : 0;
      persist(); closeSheet(); toast(nd ? 'ลบแล้ว พร้อมค่าเสื่อม ' + nd + ' รายการ' : 'ลบแล้ว (เลขที่ไม่นำกลับมาใช้ซ้ำ)'); render();
    },
    cancelEdit: () => { E = null; go(U.prev || 'list'); },
    kind: (el) => { const keep = { date: E.date, name: E.name, amount: E.amount }; newEntry(el.dataset.k); Object.assign(E, keep); applyGuess(); render(); },
    key: (el) => {
      const k = el.dataset.k; let a = E.amount;
      if (k === '⌫') a = a.length > 1 ? a.slice(0, -1) : '0';
      else if (k === '.') { if (a.indexOf('.') < 0) a += '.'; }
      else { if (a.indexOf('.') >= 0 && a.split('.')[1].length >= 2) return; if (a.replace('.', '').length >= 10) return; a = a === '0' ? k : a + k; }
      E.amount = a; vib(5); entryRefresh();
      const am = $('#amt'); if (am && !RM) { am.classList.remove('bump'); void am.offsetWidth; am.classList.add('bump'); }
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
    toSalary: () => { const sal = ST.accounts.find((x) => x.code === '4101' && !x.hidden) || ST.accounts.find((x) => x.g === 4 && x.tax === '40(1)' && !x.hidden); if (!sal) { toast('ไม่พบหมวดเงินได้ 40(1) ในผังบัญชี'); return; } E.cat = sal.code; E.touchedCat = true; render(); },
    dedAdd: () => { const h = dedAccts().find((a) => a.hold) || dedAccts()[0]; E.deds.push({ a: h ? h.code : '', amt: '' }); render(); },
    dedDel: (el) => { E.deds.splice(Number(el.dataset.i), 1); render(); },
    splitDel: (el) => { E.splits.splice(Number(el.dataset.i), 1); if (!E.splits.length) E.split = false; render(); },
    save: () => commitSave(false),
    saveForce: () => { closeSheet(); commitSave(true); },
    taxProj: () => { U.taxProject = !U.taxProject; render(); },
    editDed: dedSheet,
    histEdit: (el) => {
      const m = Number(el.dataset.m), x = C.taxMonths(ST, U.taxYear)[m - 1];
      if (x.src === 'app') { toast(C.TH_MF[m - 1] + ' มีรายการเงินเดือนในแอปแล้ว'); return; }
      histSheet(m);
    },
    histBulk: () => histSheet(0),
    histSave: (el) => {
      const be = U.taxYear + 543, h = {};
      document.querySelectorAll('[data-hist]').forEach((i) => { h[i.dataset.hist] = Math.max(0, S(i.value) || 0); });
      if (!h.sal && !h.ot && !h.bonus && !h.extra && !h.wht && !h.ss) { toast('ยังไม่ได้ใส่ตัวเลข'); return; }
      ST.settings.taxHist = ST.settings.taxHist || {}; const Y = ST.settings.taxHist[be] = ST.settings.taxHist[be] || {};
      let ms = [Number(el.dataset.m)];
      if (!el.dataset.m) {
        const a = Number($('#hFrom').value), b = Number($('#hTo').value); ms = [];
        for (let m = Math.min(a, b); m <= Math.max(a, b); m++) ms.push(m);
      }
      const info = C.taxMonths(ST, U.taxYear);
      const ok = ms.filter((m) => info[m - 1].src !== 'app'), skip = ms.length - ok.length;
      ok.forEach((m) => { Y[m] = Object.assign({}, h); });
      persist(); closeSheet(); U.open.taxHist = true;
      toast(ok.length ? `บันทึก ${ok.length} เดือนแล้ว` + (skip ? ` · ข้าม ${skip} เดือนที่มีรายการในแอป` : '') : 'ทุกเดือนที่เลือกมีรายการในแอปแล้ว'); render();
    },
    histDel: (el) => {
      const be = U.taxYear + 543, Y = (ST.settings.taxHist || {})[be];
      if (Y) { delete Y[el.dataset.m]; if (!Object.keys(Y).length) delete ST.settings.taxHist[be]; }
      persist(); closeSheet(); toast('ลบแล้ว'); render();
    },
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
      const nw = ($('#accCode').value || '').trim();
      if (code) {
        if (nw !== code) {
          const err = C.checkCode(ST, code, nw); if (err) { toast(err); return; }
          const other = C.acct(ST, nw);
          if (other && el.dataset.swap !== nw) { el.dataset.swap = nw; el.textContent = `สลับเลขกับ "${other.name}" · แตะอีกครั้ง`; return; }
          C.recode(ST, code, nw, !!other);
          if (U.ledgerAcc === code) U.ledgerAcc = nw; else if (other && U.ledgerAcc === nw) U.ledgerAcc = code;
        }
        const a = C.acct(ST, nw); a.name = name; if (tax) a.tax = tax;
      } else {
        const tmp = { code: '__new', name: name, g: g, tax: tax, hidden: false }; ST.accounts.push(tmp);
        const err = C.checkCode(ST, '__new', nw) || (C.acct(ST, nw) ? 'เลขนี้มีบัญชี "' + C.acct(ST, nw).name + '" ใช้อยู่' : null);
        if (err) { ST.accounts.pop(); toast(err); return; }
        tmp.code = nw;
      }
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
    linkSheet: linkSheet,
    linkScript: () => {
      if (!LINK) { LINK = { key: window.CFSheets.newKey() }; persist(); }
      copyText(window.CFSheets.script(LINK.key), 'คัดลอกโค้ดแล้ว');
    },
    linkGo: async (el) => {
      const err = $('#linkErr'), fail = (m2) => { err.textContent = m2; err.hidden = false; el.disabled = false; el.textContent = 'เชื่อม'; };
      let cfg; try { cfg = window.CFSheets.parseCode($('#linkIn').value, LINK && LINK.key); } catch (e) { fail(e.message); return; }
      err.hidden = true; el.disabled = true; el.textContent = 'กำลังเชื่อม…';
      let h; try { h = await window.CFSheets.open(cfg).head(); } catch (e) { fail(e.message); return; }
      LINK = { url: cfg.url, key: cfg.key, v: cfg.v, sheet: /^https:\/\/docs\.google\.com\//.test(h.sheet || '') ? h.sheet : '', mark: null };
      await persist(); closeSheet(); toast('เชื่อมตารางแล้ว'); askOk = true; syncStart(); render();
    },
    linkCode: () => copyText(window.CFSheets.code(LINK), 'คัดลอกรหัสแล้ว'),
    unlink: (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อเลิกเชื่อม (ข้อมูลไม่ถูกลบ)'; return; }
      if (SYNC) SYNC.close(); SYNC = null; LINK = null; syncMsg = ''; syncBad = false; persist(); closeSheet(); toast('เลิกเชื่อมแล้ว'); render();
    },
    inbox: inboxSheet,
    inboxDrop: (el) => { BOX.decide(ST, el.dataset.k, false); persist(); render(); inboxSheet(); },
    inboxTake: (el) => { const n = BOX.decide(ST, el.dataset.k, true); persist(); render(); inboxSheet(); if (n.add || n.edit) toast(tookText(n)); },
    inboxKeep: () => { BOX.decideDel(ST, false); persist(); render(); inboxSheet(); },
    inboxDel: (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อลบ'; return; }
      const n = BOX.decideDel(ST, true); persist(); render(); inboxSheet(); toast(`ลบแล้ว ${n} รายการ`);
    },
    syncTap: () => { if (!syncBad && BOX.waiting(ST)) inboxSheet(); else A.syncNow(); },
    syncNow: () => { closeSheet(); askOk = true; SYNC.recheck().then((ok) => { askOk = false; if (ok) toast('ข้อมูลตรงกับตารางแล้ว'); }); },
    syncPick: (el) => { const f = askDone; askDone = null; closeSheet(); if (f) f(el.dataset.k); },
    xlImport: () => $('#xlFile').click(),
    xlExport: exportSheet,
    xlExportGo: exportGo,
    xlTemplate: templateGo,
    xlSkip: () => { pendingImport.skip = !pendingImport.skip; importSheet(); },
    xlImportGo: importGo,
    restore: () => $('#restoreFile').click(),
    restoreYes: async () => { ST = pendingRestore; pendingRestore = null; await persist(); closeSheet(); toast('กู้คืนข้อมูลแล้ว'); render(); },
    wipe: () => sheet(`<h3>ล้างข้อมูลทั้งหมด?</h3><div class="small muted" style="line-height:1.6">รายการ ผังบัญชี และการตั้งค่าทั้งหมดในเครื่องนี้จะถูกลบ ย้อนกลับไม่ได้ ${linked() ? 'และเลิกเชื่อมตาราง (ข้อมูลในตารางยังอยู่) ควรคัดลอกรหัสเชื่อมต่อหรือสำรองข้อมูลก่อน' : 'ควรสำรองข้อมูลก่อน'}</div>
      <div class="grid2"><button class="btn" data-act="closeSheet">ยกเลิก</button><button class="btn danger" data-act="wipeSure">ล้างข้อมูล</button></div>`),
    wipeSure: async (el) => {
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'แตะอีกครั้งเพื่อยืนยัน'; return; }
      if (SYNC) SYNC.close(); SYNC = null; LINK = null; // the copy in Google Sheets stays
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
    fxDemo: (v) => { U.fxDemo = v; toast(v ? 'กลับไปดูโลโก้ที่หน้าหลัก' : 'กลับเป็นตามจริงแล้ว'); },
    eDate: (v) => { E.date = v; },
    eName: (v, el, ev) => { E.name = v; applyGuess(); entryRefresh(); },
    eCat: (v) => { E.cat = v; E.touchedCat = true; const was = is401(); if (E.kind === 'inc') render(); else entryRefresh(); },
    eAcc: (v) => { E.acc = v; E.touchedAcc = true; entryRefresh(); },
    eFrom: (v) => { E.from = v; entryRefresh(); }, eTo: (v) => { E.to = v; entryRefresh(); },
    eWht: (v) => { E.wht = v; entryRefresh(); }, eSs: (v) => { E.ss = v; E.ssTouched = true; entryRefresh(); },
    eOt: (v) => { E.ot = v.replace(/[^0-9.]/g, ''); entryRefresh(); },
    dedA: (v, el) => { E.deds[Number(el.dataset.i)].a = v; entryRefresh(); },
    dedAmt: (v, el) => { E.deds[Number(el.dataset.i)].amt = v.replace(/[^0-9.]/g, ''); entryRefresh(); },
    splitCat: (v, el) => { E.splits[Number(el.dataset.i)].cat = v; entryRefresh(); },
    splitAmt: (v, el) => { E.splits[Number(el.dataset.i)].amt = v.replace(/[^0-9.]/g, ''); entryRefresh(); },
    obDate: () => {},
    bCat: (v) => { budEdit(v); },
    dpCalc: (v, el) => {
      if (el && (el.id === 'dpInt' || el.id === 'dpAfter')) {
        const me = el.id === 'dpInt' ? 'int' : 'after';
        if (String(v).trim() === '') { U.dpLast = null; const o2 = $(me === 'int' ? '#dpAfter' : '#dpInt'); if (o2) o2.value = ''; }
        else U.dpLast = me;
      }
      dpCalc();
    },
    dfCalc: () => dfCalc(),
    plAmt: (v) => { const n = Number(String(v).replace(/[,\s]/g, '')); if (isFinite(n) && n >= 0) { U.planAmt = Math.round(n * 100); const y = $('#sheet .sheet').scrollTop; debtPlanSheet(); $('#sheet .sheet').scrollTop = y; } }
  };
  const LIVE = { eName: 1, eWht: 1, eSs: 1, eOt: 1, dedAmt: 1, splitAmt: 1, dpCalc: 1, dfCalc: 1 }; // handled on 'input'
  document.addEventListener('input', (e) => { const el = e.target.closest('[data-in]'); if (el && LIVE[el.dataset.in]) I[el.dataset.in](el.value, el, e); });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-in]');
    if (el && !LIVE[el.dataset.in] && I[el.dataset.in]) I[el.dataset.in](el.value, el, e);
    if (e.target.id === 'xlFile') { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); return; }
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

  // ---------- accounts tab: tap = reports, long-press = radial like the + button ----------
  (function () {
    const tab = document.querySelector('.tab[data-to="acc"]'); if (!tab) return;
    // right to left along the arc: reports sits nearest the tab and is the default pick
    const ITEMS = [['acc', '', '≣', 'บัญชี', 'var(--blue-bg)', 'var(--blue-t)'], ['plan', '', '◎', 'ภาพรวม', 'var(--green-bg)', '#6FD8AE'],
      ['plan', 'budget', '◔', 'งบประมาณ', '#3A2A18', 'var(--amber-t)'], ['plan', 'debt', '⇣', 'หนี้', 'var(--red-bg)', '#FFA79D'],
      ['plan', 'asset', '◆', 'ทรัพย์สิน', '#2A2245', 'var(--purple-t)'], ['plan', 'tax', '%', 'ภาษี', 'var(--green-bg)', '#6FD8AE']];
    const rad = document.createElement('div'); rad.className = 'radial'; rad.hidden = true;
    rad.innerHTML = '<div class="radial-dim"></div>' + ITEMS.map(([to, k, ic, t, bg, fg]) =>
      `<div class="rad" data-to="${to}" data-k="${k}" style="background:${bg};color:${fg}"><span>${ic}</span>${t}</div>`).join('') +
      '<div class="rad rad-cancel" data-cancel="1"><span>✕</span>ยกเลิก</div>';
    document.getElementById('app').appendChild(rad);
    let timer = null, open = false, sel = null;
    const items = () => Array.from(rad.querySelectorAll('.rad'));
    const place = () => {
      const app = document.getElementById('app').getBoundingClientRect(), r = tab.getBoundingClientRect();
      const W = app.width, cx = r.left - app.left + r.width / 2, cy = app.bottom - r.top + 40; // arc centre: 40px above the tab, measured from the bottom
      const R = 140, A = [50, 76, 102, 128, 154, 180];
      let pts = A.map((d) => ({ x: cx + R * Math.cos(d * Math.PI / 180), y: cy + R * Math.sin(d * Math.PI / 180) }));
      const over = Math.max(0, Math.max.apply(null, pts.map((p) => p.x)) - (W - 37)), under = Math.max(0, 37 - Math.min.apply(null, pts.map((p) => p.x)));
      pts = pts.map((p) => ({ x: p.x - over + under, y: p.y }));
      items().forEach((el, i) => { if (el.dataset.cancel) return; el.style.left = pts[i].x + 'px'; el.style.bottom = (pts[i].y - 31) + 'px'; el.style.animationDelay = (i * 18) + 'ms'; });
      // cancel sits right where the finger is, on top of the accounts tab
      const cc = rad.querySelector('.rad-cancel'); cc.style.left = cx + 'px'; cc.style.bottom = (app.bottom - (r.top + r.height / 2) - 26) + 'px';
    };
    const pick = (x, y) => {
      let best = null, d = 1e9;
      items().forEach((it) => { const r = it.getBoundingClientRect(); const dd = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if (dd < d) { d = dd; best = it; } });
      return d < 56 ? best : null;
    };
    const hl = (it) => { items().forEach((x) => x.classList.toggle('hl', x === it)); sel = it; };
    const close = () => { rad.hidden = true; tab.classList.remove('hold'); open = false; radOpen = false; hl(null); };
    const choose = (it) => {
      if (it.dataset.cancel) return;
      const to = it.dataset.to, k = it.dataset.k;
      if (to === 'plan') { U.planTab = k; if (k === 'budget') U.month = today.slice(0, 7); }
      go(to); $('#view').scrollTop = 0;
    };
    tab.addEventListener('contextmenu', (e) => e.preventDefault());
    tab.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { tab.setPointerCapture(e.pointerId); } catch (_) {}
      open = false; clearTimeout(timer);
      timer = setTimeout(() => { open = true; radOpen = true; place(); rad.hidden = false; tab.classList.add('hold'); hl(rad.querySelector('.rad-cancel')); vib(15); }, 380);
    });
    tab.addEventListener('pointermove', (e) => { if (!open) { if (tabScrub) clearTimeout(timer); return; } const it = pick(e.clientX, e.clientY); if (it !== sel) { hl(it); if (it) vib(8); } });
    tab.addEventListener('pointerup', () => {
      clearTimeout(timer);
      if (!open) { if (!tabScrub && U.screen !== 'acc') go('acc'); return; }
      const it = sel; close(); if (it) choose(it);
    });
    tab.addEventListener('pointercancel', () => { clearTimeout(timer); close(); });
    // taps are handled on pointerup; a keyboard press (no pointer) still opens the page
    tab.addEventListener('click', (e) => { e.stopImmediatePropagation(); e.preventDefault(); if (e.detail === 0) go('acc'); }, true);
  })();

  // ---------- liquid-glass tab bar: a glass lens slides to the current tab, stretching as it moves;
  //            drag along the bar and the lens follows your finger, lift to open that tab ----------
  (function () {
    const bar = document.querySelector('.tabbar'); if (!bar) return;
    const lens = document.createElement('div'); lens.className = 'lens'; lens.setAttribute('aria-hidden', 'true');
    bar.insertBefore(lens, bar.firstChild);
    const tabs = () => Array.from(bar.querySelectorAll('.tab'));
    const slot = (t) => ({ x: t.offsetLeft + 4, w: t.offsetWidth - 8 });
    const current = () => tabs().find((t) => t.classList.contains('on'));
    let x = null, v = 0, tx = 0, w = 0, raf = 0, drag = null, press = 1, pressT = 1;
    const paint = () => {
      const st = Math.min(0.45, Math.abs(v) / 38); // faster = longer and thinner, like a drop of liquid
      lens.style.width = w + 'px';
      lens.style.transform = `translateX(${x}px) scale(${(1 + st) * press}, ${(1 - st * 0.4) * press})`;
      // light up the icon the lens is over
      const mid = x + w / 2; tabs().forEach((t) => { const c = t.offsetLeft + t.offsetWidth / 2; t.classList.toggle('lit', Math.abs(c - mid) < t.offsetWidth * 0.45); });
    };
    const step = () => {
      raf = 0;
      if (RM) { x = tx; v = 0; press = pressT; paint(); return; }
      const k = drag ? 0.35 : 0.14, c = drag ? 0.55 : 0.32; // spring: stiffer while the finger leads
      v += (tx - x) * k; v *= (1 - c); x += v; press += (pressT - press) * 0.25;
      paint();
      if (Math.abs(tx - x) > 0.3 || Math.abs(v) > 0.3 || Math.abs(pressT - press) > 0.005) raf = requestAnimationFrame(step); else { x = tx; v = 0; press = pressT; paint(); }
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
    LENS = {
      sync() {
        const t = current();
        lens.classList.toggle('off', !t);
        if (!t || drag) return;
        const sl = slot(t); w = sl.w; tx = sl.x;
        if (x == null || !bar.offsetWidth) { x = tx; paint(); } else kick();
      }
    };
    addEventListener('resize', () => { x = null; LENS.sync(); });
    // drag along the bar
    bar.addEventListener('pointerdown', (e) => {
      const t = e.target.closest('.tab'); if (!t) return;
      drag = { x0: e.clientX, on: false, left: bar.getBoundingClientRect().left }; tabScrub = false;
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (radOpen) { if (!drag.on) drag = null; return; }
      if (!drag.on) { if (Math.abs(e.clientX - drag.x0) < 10) return; drag.on = true; tabScrub = true; lens.classList.remove('off'); pressT = 1.12; if (x == null) { const t = tabs()[0]; w = slot(t).w; x = slot(t).x; } }
      const ts = tabs(), minX = slot(ts[0]).x, maxX = slot(ts[ts.length - 1]).x;
      tx = Math.max(minX - 6, Math.min(maxX + 6, e.clientX - drag.left - w / 2)); kick();
    });
    const end = (e, cancel) => {
      if (!drag) return; const was = drag.on; drag = null; pressT = 1;
      if (!was) { tabScrub = false; return; }
      setTimeout(() => { tabScrub = false; }, 0);
      const mid = x + w / 2;
      const t = tabs().sort((a, b) => Math.abs(a.offsetLeft + a.offsetWidth / 2 - mid) - Math.abs(b.offsetLeft + b.offsetWidth / 2 - mid))[0];
      if (!cancel && t) { vib(10); const to = t.dataset.to; if (to === 'plan' && U.screen !== 'plan') U.planTab = ''; if (to !== U.screen && !(to === 'acc' && U.screen === 'plan')) go(to); else LENS.sync(); }
      else LENS.sync();
      kick();
    };
    bar.addEventListener('pointerup', (e) => end(e, false));
    bar.addEventListener('pointercancel', (e) => end(e, true));
    bar.addEventListener('click', (e) => { if (tabScrub) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  })();

  // ---------- swipe left/right between tabs ----------
  (function () {
    const ORDER = ['home', 'list', 'acc', 'plan', 'set'];
    const view = $('#view'); let x0 = null, y0 = 0, dx = 0, lock = null, t0 = 0, swallow = 0;
    view.addEventListener('click', (e) => { if (Date.now() - swallow < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
    const page = () => view.firstElementChild;
    view.addEventListener('pointerdown', (e) => {
      if (ORDER.indexOf(U.screen) < 0 || !$('#sheet').hidden || e.target.closest('input,select,textarea,.splitbox,.chips')) { x0 = null; return; }
      x0 = e.clientX; y0 = e.clientY; dx = 0; lock = null; t0 = Date.now();
    });
    view.addEventListener('pointermove', (e) => {
      if (x0 == null) return;
      const ddx = e.clientX - x0, ddy = e.clientY - y0;
      if (!lock) { if (Math.abs(ddx) < 10 && Math.abs(ddy) < 10) return; lock = Math.abs(ddx) > Math.abs(ddy) * 1.3 ? 'x' : 'y'; }
      if (lock !== 'x') return;
      const i = ORDER.indexOf(U.screen), edge = (ddx > 0 && i === 0) || (ddx < 0 && i === ORDER.length - 1);
      dx = edge ? ddx * 0.25 : ddx;
      if (window.CFSpace) window.CFSpace.dx = dx;
      const p = page(); if (p) { p.style.transition = 'none'; p.style.transform = `translateX(${dx}px)`; p.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 600)); }
    });
    const end = () => {
      if (x0 == null) return; x0 = null; if (window.CFSpace) window.CFSpace.dx = 0; const p = page(); if (!p || lock !== 'x') return;
      swallow = Date.now();
      const i = ORDER.indexOf(U.screen), fast = Math.abs(dx) > 50 && Date.now() - t0 < 220;
      const next = (dx < -70 || (fast && dx < 0)) ? ORDER[i + 1] : (dx > 70 || (fast && dx > 0)) ? ORDER[i - 1] : null;
      if (!next) { p.style.transition = 'transform .25s cubic-bezier(.2,1.2,.4,1), opacity .2s'; p.style.transform = ''; p.style.opacity = ''; return; }
      const dir = dx < 0 ? -1 : 1, w = view.clientWidth;
      p.style.transition = 'transform .16s ease-in, opacity .16s'; p.style.transform = `translateX(${dir * w * 0.6}px)`; p.style.opacity = '0';
      vib(6);
      setTimeout(() => {
        go(next);
        const q = page(); if (!q || RM) return;
        q.style.transition = 'none'; q.style.transform = `translateX(${-dir * w * 0.35}px)`; q.style.opacity = '0';
        q.getBoundingClientRect();
        q.style.transition = 'transform .28s cubic-bezier(.2,.9,.3,1), opacity .22s'; q.style.transform = ''; q.style.opacity = '';
      }, RM ? 0 : 150);
    };
    view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);
  })();

  // ---------- splash ----------
  function playSplash() {
    const app = $('#app'), old = $('#splash'), sp = old.cloneNode(true); old.replaceWith(sp);
    sp.hidden = false; app.classList.add('booting');
    let ended = false; const timers = [];
    const arrive = () => { app.classList.remove('booting'); };
    const finish = () => { if (ended) return; ended = true; timers.forEach(clearTimeout); sp.hidden = true; arrive(); };
    if (RM) { timers.push(setTimeout(finish, 1400)); sp.addEventListener('click', finish); return; }
    timers.push(setTimeout(() => { if (window.CFSpace) window.CFSpace.warp(1100); }, 1950));
    timers.push(setTimeout(arrive, 2700));
    timers.push(setTimeout(finish, 2800));
    sp.addEventListener('click', () => { if (ended) return; ended = true; timers.forEach(clearTimeout); sp.hidden = true; if (window.CFSpace) window.CFSpace.warp(550); setTimeout(arrive, 250); });
  }

  // ---------- boot ----------
  async function boot() {
    playSplash();
    let d = null;
    try { d = await Store.load(); } catch (_) {}
    try { ST = d ? C.importData(JSON.stringify(d)) : C.newState(); } catch (e) { ST = C.newState(); toast('ข้อมูลเดิมเสียหาย เริ่มใหม่ (กู้คืนจากไฟล์สำรองได้ในตั้งค่า)'); }
    LINK = await Store.loadMark().catch(() => null);
    if (!d) persist();
    Store.persist();
    render(); syncStart();
    if (ST.settings.pinHash) showLock('unlock');
    // updates: check for a new version whenever the app comes back to the screen, and reload once the new one takes over
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      const had = !!navigator.serviceWorker.controller; let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      }).catch(() => {});
    }
  }
  boot();
})();
