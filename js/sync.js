/* ซิงก์ข้อมูลกับที่เก็บออนไลน์ (js/sheets.js): เครื่องยังเก็บสำเนาเต็มเสมอ เน็ตหลุดก็ใช้ต่อได้แล้วส่งทีหลัง
   - ส่งขึ้นได้เมื่อ rev ตรงกับที่เครื่องนี้เห็นล่าสุดเท่านั้น จึงไม่ทับกันเงียบ ๆ
   - ถ้าแก้ทั้งสองเครื่อง ให้ผู้ใช้เลือก ชุดที่ไม่เลือกถูกเก็บในประวัติก่อนเสมอ
   - PIN และวันที่สำรองไฟล์เป็นค่าของแต่ละเครื่อง ไม่ส่งขึ้น */
(function (root) {
  'use strict';
  const LOCAL = ['pinHash', 'lastBackup'];
  const text = (st) => { const s = Object.assign({}, st, { settings: Object.assign({}, st.settings) }); LOCAL.forEach((k) => delete s.settings[k]); return JSON.stringify(s); };
  const hash = (s) => { // cyrb53: ใช้ดูว่าข้อมูลเปลี่ยนหรือไม่เท่านั้น
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return s.length + ':' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };

  /* o = { remote, mark, state(), blank(st), parse(text), use(st, mark) เปลี่ยนข้อมูลในแอปและบันทึก, note(mark) บันทึกเฉพาะ mark,
           ask({ cloud, at, local }) -> 'cloud' | 'local' | '', status(text, bad) }
           merge(base, cur) รับการแก้จากตารางเข้าข้อมูลในแอป, settle() ลองรับรายการที่ค้างอีกครั้ง
     seen = { base, cur } แถวในตารางที่รับเข้าแล้วแต่ตารางยังไม่ถูกเขียนใหม่
     mark = { rev, at, hash } ชุดล่าสุดที่เครื่องนี้กับตารางตรงกัน, sent = hash ของชุดที่ส่งไปแล้วยังไม่ได้รับคำตอบ */
  function create(o) {
    let mark = o.mark || null, timer = 0, retry = 0, running = null, again = false, asked = false, closed = false, layout = false;
    const setMark = (m) => { mark = m; return o.note(m); };
    const dirty = () => !mark || mark.hash !== hash(text(o.state()));

    async function send(t, rev, token, depth) {
      const h = hash(t);
      const sent = ((mark && mark.sent) || []).filter((x) => x !== h).slice(-9).concat(h);
      await setMark(Object.assign({ rev: '', at: null, hash: '' }, mark, { sent: sent }));
      const r = await o.remote.put(t, rev, JSON.parse(t), token);
      if (closed) return true;
      if (r.conflict) return false;
      if (r.edited) {
        const seen = mark.seen && mark.seen.base === r.baseId ? mark.seen.cur : r.base;
        if (r.cur.length + 20 < seen.length || r.cur.length > seen.length + 20) await o.remote.keep(t);
        if (closed) return true;
        mark = Object.assign({}, mark, { seen: { base: r.baseId, cur: r.cur } });
        await o.merge(seen, r.cur, mark); // บันทึกในเครื่องพร้อม mark ก่อนเขียนตาราง
        if (depth > 4) { again = true; return true; }
        return send(text(o.state()), rev, r.seen, (depth || 0) + 1);
      }
      layout = !!r.head;
      await setMark(Object.assign({ rev: r.rev, at: r.at, hash: h }, r.late && mark.seen ? { seen: mark.seen } : {}));
      if (r.late) again = true;
      return true;
    }
    async function take(st, row, was) {
      if (closed) return;
      if (text(o.state()) !== was) { again = true; return; } // ผู้ใช้แก้ระหว่างรอเน็ต
      LOCAL.forEach((k) => { st.settings[k] = o.state().settings[k]; });
      mark = { rev: row.rev, at: row.at, hash: hash(text(st)) };
      await o.use(st, mark);
    }
    async function pass(direct) {
      if (o.state().inbox) o.settle();
      const t = text(o.state());
      if (direct && mark && mark.rev && dirty() && await send(t, mark.rev)) return true;
      const head = await o.remote.head();
      if (closed) return true;
      if (!head.rev) { if (!await send(t, '')) again = true; return true; }
      if (mark && mark.rev === head.rev) { if ((dirty() || head.edited) && !await send(t, head.rev)) again = true; return true; }
      const row = await o.remote.get(), theirs = o.parse(row.data);
      if (o.blank(o.state()) || (mark && mark.rev && !dirty())) { await take(theirs, row, t); if (head.edited) again = true; return true; }
      if (row.data === t || text(theirs) === t) { await setMark({ rev: row.rev, at: row.at, hash: hash(t) }); return true; }
      // ชุดในตารางคือชุดที่เครื่องนี้ส่งไปเองแต่ไม่ได้รับคำตอบ (เน็ตหลุดหรือปิดแอป) ส่งของใหม่ต่อได้เลย
      if (mark && mark.sent && mark.sent.includes(hash(row.data))) { if (!await send(t, row.rev)) again = true; return true; }
      if (asked) return false;
      asked = true;
      const pick = await o.ask({ cloud: theirs, at: row.at, local: o.state() });
      if (!pick || closed) return false;
      const mine = text(o.state());
      if (pick === 'cloud') { await o.remote.keep(mine); await take(theirs, row, mine); }
      else { await o.remote.keep(row.data); if (!await send(mine, row.rev)) again = true; }
      asked = false;
      return true;
    }
    async function run() {
      o.status('กำลังซิงก์');
      let ok = true;
      for (let i = 0; i < 5; i++) { again = false; ok = await pass(i === 0); if (!again || closed) break; }
      if (closed) return false;
      if (!ok) { o.status('ข้อมูลสองเครื่องไม่ตรงกัน แตะเพื่อเลือก', true); return false; }
      if (layout) { o.status('หัวคอลัมน์ในชีต รายการ ถูกเปลี่ยน ใส่กลับตามเดิม หรือเปลี่ยนชื่อชีตนั้นเพื่อให้แอปสร้างใหม่', true); return true; }
      o.status('');
      return true;
    }
    function sync() {
      clearTimeout(timer); clearTimeout(retry);
      if (closed) return Promise.resolve(false);
      if (running) return running;
      let failed = false;
      return running = run().catch((e) => {
        failed = true; if (closed) return false;
        o.status(root.navigator && navigator.onLine === false ? 'ออฟไลน์ จะส่งขึ้นเมื่อมีเน็ต' : e.message + ' · ข้อมูลยังอยู่ในเครื่องนี้', true);
        retry = setTimeout(sync, 60000); return false;
      }).finally(() => { running = null; if (!closed && !failed && !asked && dirty()) changed(); });
    }
    function changed() { if (closed) return; clearTimeout(timer); timer = setTimeout(sync, 1500); }
    const wake = () => { sync(); };
    root.document.addEventListener('visibilitychange', wake); root.addEventListener('online', wake);
    const poll = setInterval(() => { if (!root.document.hidden && !syncing()) sync(); }, 60000);
    function syncing() { return !!running; }
    return {
      sync, changed, mark: () => mark,
      recheck: async () => { if (running) await running; asked = false; return sync(); },
      close() { closed = true; clearInterval(poll); clearTimeout(timer); clearTimeout(retry); root.document.removeEventListener('visibilitychange', wake); root.removeEventListener('online', wake); }
    };
  }
  const api = { create, text, hash };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CFSync = api;
})(typeof window !== 'undefined' ? window : globalThis);
