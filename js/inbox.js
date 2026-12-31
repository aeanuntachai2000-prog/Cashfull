/* รับการแก้จากชีต รายการ เข้าแอป
   แถวที่แก้หรือเพิ่มเข้าแอปเองเมื่อผ่านการตรวจ ที่ไม่ผ่านค้างใน st.inbox.edits พร้อมเหตุผล และแสดงค่าที่ผู้ใช้พิมพ์ไว้ตามเดิม
   แถวที่ถูกลบค้างใน st.inbox.del จนกว่าผู้ใช้จะยืนยันในแอป ไม่ลบเอง */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const CF = root.CF || (node ? require('./engine.js') : null), IO = root.CFIO || (node ? require('./io.js') : null);
  const HEAD = IO.HEAD.concat(['รหัส (ห้ามแก้)', 'สถานะ']), N = IO.HEAD.length;
  const DEL = 'ลบในตาราง รอยืนยันในแอป', CLASH = 'แก้ทั้งในแอปและในตาราง เลือกในแอป', GONE = 'รายการนี้ถูกลบในแอปแล้ว เลือกในแอป';

  // ค่าที่ใช้เทียบว่าแถวเปลี่ยนจริงหรือไม่ ไม่ขึ้นกับรูปแบบการแสดงผล
  const canon = (r) => JSON.stringify(r.slice(0, N).map((v, i) => {
    if (i === 0) return IO.parseDate(v) || String(v);
    if (i >= 6 && i <= 8) { const n = IO.parseNum(v); return isNaN(n) ? String(v) : n; }
    return String(v == null ? '' : v).trim();
  }));
  const owner = (code) => String(code).split('/')[0];
  const filled = (r) => r.slice(0, N).some((v) => String(v == null ? '' : v).trim() !== '');
  const txn = (st, id) => st.txns.find((t) => t.id === id && !t.void);
  const box = (st) => st.inbox || (st.inbox = { edits: [], del: [] });
  const tidy = (st) => { if (st.inbox && !st.inbox.edits.length && !st.inbox.del.length) delete st.inbox; };
  const byOwner = (rows) => { const m = new Map(); rows.forEach((r) => { const k = owner(r[N]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };

  const plain = (st) => IO.txnsToRows(st, '0000-01-01', '9999-12-31', true).map((r) => { const x = r.slice(); x[0] = r[0].date; x[9] = String(r[9]); return x; });
  // แถวทั้งหมดของชีต รายการ รวมที่ค้างตรวจ
  function render(st) {
    const b = st.inbox || { edits: [], del: [] }, ed = new Map(b.edits.map((e) => [e.id, e])), del = new Set(b.del), shown = new Set(), out = [];
    const put = (e) => { if (!shown.has(e.id)) { shown.add(e.id); e.rows.forEach((r) => out.push(r.slice(0, N + 1).concat(e.msg || 'รอตรวจ'))); } };
    plain(st).forEach((r) => { const id = owner(r[N]), e = ed.get(id); if (e) put(e); else out.push(r.concat(del.has(id) ? DEL : '')); });
    b.edits.forEach(put);
    return out;
  }

  // base = แถวที่แอปรู้แล้ว, cur = แถวในตารางตอนนี้
  function ingest(st, base, cur) {
    const b = box(st), known = new Set(base.map((r) => String(r[N])));
    cur = cur.filter(filled).map((r) => r.slice(0, N + 1).map((v, i) => (i === N ? String(v) : v)));
    // รหัสถูกลบไปแต่เนื้อหาเหมือนเดิม: ถือเป็นแถวเดิม
    const have = new Set(cur.map((r) => r[N]));
    cur.forEach((r) => {
      if (known.has(r[N])) return;
      const o = base.find((x) => !have.has(String(x[N])) && canon(x) === canon(r));
      if (o) { r[N] = String(o[N]); have.add(r[N]); }
    });
    const was = byOwner(base), now = byOwner(cur.filter((r) => known.has(r[N]))), state = byOwner(plain(st));
    const same = (x, y) => !!x && !!y && x.length === y.length && x.every((r, i) => canon(r) === canon(y[i]));
    const put = (e) => { const i = b.edits.findIndex((x) => x.id === e.id); if (i < 0) b.edits.push(e); else b.edits[i] = e; b.del = b.del.filter((d) => d !== e.id); };
    was.forEach((old, id) => {
      const rows = now.get(id), item = b.edits.find((e) => e.id === id), live = txn(st, id);
      if (!rows) {
        b.edits = b.edits.filter((e) => e !== item);
        if (live && !b.del.includes(id)) b.del.push(id);
        return;
      }
      const full = old.map((o) => rows.find((r) => r[N] === String(o[N])) || o.slice(0, N + 1)), part = rows.length < old.length;
      if (!part && same(full, old)) return;
      if (item) { put(Object.assign({}, item, { rows: full, part: part })); return; }
      if (!part && same(full, state.get(id))) return;
      put({ id: id, rows: full, part: part, clash: !live ? 'gone' : same(old, state.get(id)) ? '' : 'both' });
    });
    // แถวใหม่ แถวที่มีกลุ่มบิลเดียวกันรวมเป็นบิลเดียว
    const groups = new Map();
    cur.filter((r) => !known.has(r[N])).forEach((r) => { const g = String(r[9] == null ? '' : r[9]).trim(), k = g ? 'g' + g : r[N]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const used = new Set(); b.edits.forEach((e) => e.rows.forEach((r) => used.add(String(r[N]))));
    groups.forEach((rows) => {
      rows = rows.filter((r) => !used.has(r[N])); if (!rows.length) return;
      const id = rows[0][N], t = st.txns.find((x) => x.id === id);
      if (!t) { put({ id: id, rows: rows, isNew: true }); return; }
      if (!t.void && rows.length === 1 && !same(rows, state.get(id))) put({ id: id, rows: rows, clash: 'both' });
    });
    tidy(st);
  }

  function apply(st, e) {
    const t = e.isNew ? null : txn(st, e.id), f0 = (t && t.form) || {};
    if (t && (f0.asset || f0.debt)) throw new Error('รายการทรัพย์สินหรือหนี้ แก้ได้ในแอปเท่านั้น');
    if (e.part) throw new Error('ลบแค่บางแถวของบิลแยกหมวดไม่ได้ แก้ในแอป หรือลบทุกแถว');
    // ชื่ออยู่ซ้ำทุกแถวของบิล ใช้ชื่อที่ถูกแก้
    const names = e.rows.map((r) => r[2]), name = (t && names.find((n) => String(n).trim() !== t.name)) || names.find((n) => String(n).trim()) || '';
    const many = e.rows.length > 1, res = IO.rowsToTxns(st, [IO.HEAD].concat(e.rows.map((r) => { const x = r.slice(0, N); x[2] = name; x[9] = many ? 'g' : ''; return x; })));
    if (res.errors.length) throw new Error(res.errors[0].msg);
    if (res.items.length !== 1) throw new Error('แถวของบิลเดียวกันต้องเป็นรายจ่าย วันที่และบัญชีเดียวกัน');
    const it = res.items[0], f = Object.assign({}, f0, it.form);
    if (t && t.kind !== it.kind) throw new Error('เปลี่ยนประเภทของรายการเดิมไม่ได้ ลบแถวแล้วเพิ่มใหม่');
    if (it.form.splits) delete f.cat; else delete f.splits;
    const s = CF.saveTxn(st, it.kind, f, t ? t.id : null);
    if (!t) s.id = st.txns.some((x) => x !== s && x.id === e.id) ? s.id : e.id;
    return !t;
  }
  // รับรายการที่ผ่านการตรวจ คืน { add, edit } จำนวนที่รับเข้า
  function settle(st) {
    const n = { add: 0, edit: 0 }; if (!st.inbox) return n;
    st.inbox.edits = st.inbox.edits.filter((e) => {
      if (e.clash) { e.msg = e.clash === 'gone' ? GONE : CLASH; return true; }
      try { n[apply(st, e) ? 'add' : 'edit']++; return false; } catch (err) { e.msg = err.message; return true; }
    });
    st.inbox.del = st.inbox.del.filter((id) => txn(st, id));
    tidy(st); return n;
  }
  const waiting = (st) => (st.inbox ? st.inbox.edits.length + st.inbox.del.length : 0);
  // ผู้ใช้ตัดสินในแอป: take = ใช้ค่าจากตาราง, drop = ใช้ค่าในแอป (แถวใหม่ถูกทิ้ง)
  function decide(st, id, take) {
    const e = st.inbox.edits.find((x) => x.id === id); if (!e) return n0();
    if (take) { if (e.clash === 'gone') e.isNew = true; delete e.clash; return settle(st); }
    st.inbox.edits = st.inbox.edits.filter((x) => x !== e); tidy(st); return n0();
  }
  const n0 = () => ({ add: 0, edit: 0 });
  function decideDel(st, yes) {
    const ids = st.inbox ? st.inbox.del : []; let n = 0;
    if (yes) ids.forEach((id) => { const t = txn(st, id); if (!t) return; CF.voidTxn(st, id); n++; if (t.form && t.form.aop === 'buy') CF.assetCleanup(st, t.form.asset); });
    if (st.inbox) { st.inbox.del = []; tidy(st); }
    return n;
  }
  const api = { HEAD, render, ingest, settle, waiting, decide, decideDel, txn };
  if (node) module.exports = api; else root.CFInbox = api;
})(typeof window !== 'undefined' ? window : globalThis);
