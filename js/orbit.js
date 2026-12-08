/* Cashfull "expense universe": categories as lit 3D-looking planets orbiting income (the sun). Canvas 2D. */
(function () {
  'use strict';
  const RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#4BE3A6', '#B98CFF', '#6EA8FF', '#FF6FB1', '#3FE0FF', '#FFD23F', '#D7DEEA'];
  let cur = null;

  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mix = (c, t, k) => { const a = hex(c), b = hex(t); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`; };
  const rgba = (c, a) => { const v = hex(c); return `rgba(${v[0]},${v[1]},${v[2]},${a})`; };
  const fmt = (sat) => Math.round(sat / 100).toLocaleString('en-US');

  function mount(cv, info, data) {
    unmount();
    const ctx = cv.getContext('2d');
    const st = { cv, ctx, info, data, W: 0, H: 0, dpr: 1, t0: performance.now(), sel: 0, hits: [], raf: 0, alive: true, born: performance.now() };
    // build planets: top 5 + others
    // a category the user named "อื่น ๆ" joins the others bucket, so only one "อื่น ๆ" planet ever shows
    const isOther = (c) => /^อื่น\s*ๆ?$/.test(String(c.name).trim());
    const named = data.cats.filter((c) => !isOther(c)), extra = named.slice(5).concat(data.cats.filter(isOther));
    const cats = named.slice(0, 5);
    const rest = extra.reduce((s, c) => s + c.v, 0);
    const restPrev = extra.reduce((s, c) => s + (c.prev || 0), 0);
    if (rest) cats.push({ name: 'อื่น ๆ', v: rest, prev: restPrev });
    const tot = cats.reduce((s, c) => s + c.v, 0) || 1;
    st.planets = cats.map((c, i) => ({ ...c, share: c.v / tot, color: c.name === 'อื่น ๆ' ? '#D7DEEA' : COLORS[Math.min(i, COLORS.length - 2)], phase: i * 2.1 + 0.6, band: i % 2 === 1, ring: i === 0 }));
    st.tot = tot;
    const ro = new ResizeObserver(() => size(st)); ro.observe(cv); st.ro = ro;
    cv.addEventListener('click', st.onClick = (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = -1, d = 1e9;
      st.hits.forEach((h) => { const dd = Math.hypot(x - h.x, y - h.y); if (dd < h.r + 14 && dd < d) { d = dd; best = h.i; } });
      if (best >= 0) { st.sel = best; renderInfo(st); if (RM) frame(st, performance.now()); }
      wake(st, 2500);
    });
    cur = st; size(st); renderInfo(st);
    st.painted = 0;
    // ~30 fps is plenty for slow orbits and halves the battery/CPU cost on phones
    // power saving: run only for a short while after mount or a tap, then hold still
    st.awake = performance.now() + 1800;
    const loop = (now) => {
      if (!st.alive) return;
      if (!document.hidden && now - st.painted >= 32) { st.painted = now; frame(st, now); }
      if (window.CF_ECO && now > st.awake) { st.raf = 0; return; }
      st.raf = requestAnimationFrame(loop);
    };
    st.loop = loop;
    if (RM) frame(st, performance.now()); else st.raf = requestAnimationFrame(loop);
  }
  function unmount() { if (!cur) return; cur.alive = false; cancelAnimationFrame(cur.raf); cur.ro.disconnect(); cur.cv.removeEventListener('click', cur.onClick); cur = null; }
  function size(st) {
    st.dpr = Math.min(2, window.devicePixelRatio || 1);
    st.W = st.cv.clientWidth; st.H = st.cv.clientHeight;
    st.cv.width = Math.round(st.W * st.dpr); st.cv.height = Math.round(st.H * st.dpr);
    if (RM) frame(st, performance.now());
  }
  function renderInfo(st) {
    const p = st.planets[st.sel]; if (!p || !st.info) { if (st.info) st.info.innerHTML = ''; return; }
    const hide = st.data.hide, d = p.v - (p.prev || 0), pct = p.prev ? Math.round(d / p.prev * 100) : null;
    const chg = !p.prev ? '<span class="muted">ไม่มีเดือนก่อน</span>' : d === 0 ? '<span class="muted">เท่าเดือนก่อน</span>'
      : `<span style="color:${d > 0 ? 'var(--red-t)' : 'var(--green-t)'}">${d > 0 ? '+' : '−'}${pct === null ? '' : Math.abs(pct) + '%'} จากเดือนก่อน</span>`;
    st.info.innerHTML = `<span class="sw" style="background:${p.color};width:10px;height:10px;border-radius:5px"></span><span style="font-weight:500">${esc(p.name)}</span>
      <span class="n">${hide ? '••••' : fmt(p.v)}</span><span class="muted n">${p.budget > 0 && !hide ? '/ งบ ' + fmt(p.budget) : Math.round(p.share * 100) + '%'}</span><span class="xs" style="margin-left:auto">${hide ? '' : chg}</span>`;
  }
  // thin gauge around a planet: how much of its monthly budget is used
  function drawBudget(ctx, q, t) {
    const u = q.p.v / q.p.budget, R = q.r + Math.max(4, q.r * 0.28), a0 = -Math.PI / 2;
    const col = u >= 1 ? '#FF5A5A' : u >= 0.8 ? '#FFB547' : '#4BE3A6';
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, q.r * 0.12);
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = col; ctx.globalAlpha = u >= 1 ? 0.75 + 0.25 * Math.sin(t / 300) : 1;
    ctx.beginPath(); ctx.arc(q.x, q.y, R, a0, a0 + 6.283 * Math.min(1, u)); ctx.stroke(); ctx.globalAlpha = 1;
    if (u >= 1) { ctx.fillStyle = 'rgba(255,60,60,.22)'; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill(); }
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function drawSun(ctx, x, y, R, t, inc, hide) {
    const pulse = 1 + 0.025 * Math.sin(t / 900);
    // wide soft halo
    let g = ctx.createRadialGradient(x, y, R * 0.9, x, y, R * 5.5 * pulse);
    g.addColorStop(0, 'rgba(255,178,96,.26)'); g.addColorStop(0.18, 'rgba(255,150,70,.13)'); g.addColorStop(0.45, 'rgba(232,120,50,.05)'); g.addColorStop(1, 'rgba(232,120,50,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 5.5 * pulse, 0, 6.283); ctx.fill();
    // living corona: many faint wavy layers stacked -> soft, flowing edge (no hard rays)
    const L = 14;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let j = L - 1; j >= 0; j--) {
      const f = j / (L - 1), base = R * (1.05 + f * 1.25) * pulse, amp = 0.03 + f * 0.13, N = 44;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const a2 = i / N * 6.283;
        const n = 0.5 * Math.sin(a2 * 5 + t / 1500 + f) + 0.3 * Math.sin(a2 * 8 - t / 1900 - f * 2) + 0.2 * Math.sin(a2 * 13 + t / 900);
        const r = base * (1 + amp * n);
        if (i) ctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r); else ctx.moveTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
      }
      ctx.closePath();
      const al = 0.056 * (1 - f) + 0.009;
      ctx.fillStyle = `rgba(${255},${Math.round(215 - f * 80)},${Math.round(150 - f * 90)},${al.toFixed(3)})`;
      ctx.fill();
    }
    ctx.restore();
    // disc with limb darkening
    g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, '#FFF7E4'); g.addColorStop(0.35, '#FFE3A3'); g.addColorStop(0.7, '#FFC163'); g.addColorStop(0.92, '#F59A3E'); g.addColorStop(1, '#E9822F');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, 6.283); ctx.fill();
    // slow soft surface flow
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, R, 0, 6.283); ctx.clip();
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + t / 6000 * (i % 2 ? 1 : -1), rr = R * (0.25 + (i % 3) * 0.22), sx = x + Math.cos(a) * rr, sy = y + Math.sin(a) * rr;
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.45);
      sg.addColorStop(0, i % 2 ? 'rgba(255,250,230,.16)' : 'rgba(230,120,40,.10)'); sg.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = sg; ctx.fillRect(x - R, y - R, R * 2, R * 2);
    }
    // gentle top-left sheen
    const hg = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, 0, x - R * 0.35, y - R * 0.4, R * 0.8);
    hg.addColorStop(0, 'rgba(255,255,245,.35)'); hg.addColorStop(1, 'rgba(255,255,245,0)');
    ctx.fillStyle = hg; ctx.fillRect(x - R, y - R, R * 2, R * 2);
    ctx.restore();
    // thin glowing rim
    g = ctx.createRadialGradient(x, y, R * 0.9, x, y, R * 1.12);
    g.addColorStop(0, 'rgba(255,220,150,0)'); g.addColorStop(0.45, 'rgba(255,225,160,.5)'); g.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.12, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#4A2A0C'; ctx.textAlign = 'center';
    ctx.font = `500 ${Math.max(9, R * 0.3)}px 'IBM Plex Sans Thai',sans-serif`; ctx.fillText('รายรับ', x, y - R * 0.08);
    ctx.font = `600 ${Math.max(10, R * 0.36)}px 'IBM Plex Sans Thai',sans-serif`; ctx.fillText(hide ? '••••' : fmt(inc), x, y + R * 0.36);
  }
  function drawRing(ctx, x, y, r, color, front) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.38);
    ctx.lineWidth = r * 0.22; ctx.strokeStyle = rgba(color, 0.5);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.85, r * 0.52, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); ctx.stroke();
    ctx.lineWidth = r * 0.07; ctx.strokeStyle = rgba('#FFFFFF', 0.28);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.62, r * 0.45, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  function drawPlanet(ctx, p, x, y, r, lx, ly, dim, t) {
    // atmosphere glow
    let g = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.45);
    g.addColorStop(0, rgba(p.color, 0.55 * dim)); g.addColorStop(1, rgba(p.color, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.45, 0, 6.283); ctx.fill();
    // lit body: highlight toward the sun
    g = ctx.createRadialGradient(x + lx * r * 0.45, y + ly * r * 0.45, r * 0.05, x, y, r * 1.02);
    g.addColorStop(0, mix(p.color, '#FFFFFF', 0.6)); g.addColorStop(0.5, p.color); g.addColorStop(1, mix(p.color, '#05060A', 0.3));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.clip();
    if (p.band) { // gas-giant bands
      for (let i = -2; i <= 2; i++) { ctx.fillStyle = i % 2 ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(x, y + i * r * 0.36 + Math.sin(t / 3000 + i) * r * 0.03, r * 1.2, r * 0.11, -0.12, 0, 6.283); ctx.fill(); }
    } else { // craters / continents
      ctx.fillStyle = 'rgba(0,0,0,.13)';
      [[-0.35, -0.2, 0.22], [0.3, 0.25, 0.17], [0.05, 0.5, 0.12]].forEach(([dx, dy, rr]) => { ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, rr * r, 0, 6.283); ctx.fill(); });
    }
    // night side shadow
    g = ctx.createRadialGradient(x - lx * r * 1.1, y - ly * r * 1.1, r * 0.2, x - lx * r * 0.6, y - ly * r * 0.6, r * 1.6);
    g.addColorStop(0, 'rgba(3,4,8,.38)'); g.addColorStop(0.55, 'rgba(3,4,8,.14)'); g.addColorStop(1, 'rgba(3,4,8,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
    // rim light on the sun side
    ctx.save(); ctx.lineWidth = Math.max(1, r * 0.08); ctx.strokeStyle = rgba('#FFF3DE', 0.6 * dim);
    const a0 = Math.atan2(ly, lx); ctx.beginPath(); ctx.arc(x, y, r * 0.96, a0 - 1.0, a0 + 1.0); ctx.stroke(); ctx.restore();
    if (dim < 1) { ctx.fillStyle = `rgba(7,8,13,${(1 - dim) * 0.6})`; ctx.beginPath(); ctx.arc(x, y, r * 1.01, 0, 6.283); ctx.fill(); }
  }

  function frame(st, now) {
    const { ctx, W, H, dpr, planets } = st; if (!W || !H) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const t = Math.max(0, now - st.t0), grow = RM ? 1 : Math.max(0, Math.min(1, (now - st.born) / 900)), ease = 1 - Math.pow(1 - grow, 3);
    const cx = W / 2, cy = H * 0.5, tilt = 0.46, minD = Math.min(W, H / tilt * 0.5);
    const sunR = Math.max(16, Math.min(W, H) * 0.085);
    const rin = sunR * 3, rout = Math.max(rin, Math.min(W * 0.46, (H * 0.36) / tilt));
    const n = planets.length, step = n > 1 ? (rout - rin) / (n - 1) : 0;
    // orbits
    planets.forEach((p, i) => {
      const R = (rin + i * step) * ease;
      ctx.strokeStyle = i === st.sel ? rgba(p.color, 0.45) : 'rgba(255,255,255,.09)'; ctx.lineWidth = i === st.sel ? 1.2 : 1;
      ctx.setLineDash(i === st.sel ? [] : [2, 5]); ctx.beginPath(); ctx.ellipse(cx, cy, R, R * tilt, 0, 0, 6.283); ctx.stroke();
    });
    ctx.setLineDash([]);
    const pos = planets.map((p, i) => {
      const R = (rin + i * step) * ease, w = 0.00042 / Math.pow(1 + i * 0.45, 1.1);
      const a = p.phase + (RM ? 0 : t * w);
      const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R * tilt, depth = Math.sin(a); // -1 far, +1 near
      const sc = 0.78 + 0.22 * (depth + 1) / 2;
      // size vs income: planet area ~ amount / income (sun = whole income); if spending beats income, scale by spending
      const ref = Math.max(st.data.inc || 0, st.tot);
      const r = Math.max(4, Math.min(sunR * 0.95, sunR * 0.8 * Math.sqrt(p.v / ref))) * sc * ease;
      const dx = cx - x, dy = cy - y, dl = Math.hypot(dx, dy) || 1;
      return { p, i, x, y, r, lx: dx / dl, ly: dy / dl, dim: 0.86 + 0.14 * (depth + 1) / 2 };
    }).sort((a, b) => a.y - b.y);
    st.hits = []; let sunDone = false;
    const label = (q) => {
      ctx.textAlign = 'center'; ctx.globalAlpha = 0.6 + 0.4 * q.dim;
      ctx.fillStyle = '#ECEEF2'; ctx.font = `${q.i === st.sel ? 600 : 500} 11px 'IBM Plex Sans Thai',sans-serif`;
      ctx.fillText(q.p.name, q.x, q.y + q.r + 13);
      ctx.fillStyle = '#9AA1AF'; ctx.font = `400 10px 'IBM Plex Sans Thai',sans-serif`;
      ctx.fillText(st.data.hide ? '••••' : fmt(q.p.v), q.x, q.y + q.r + 25); ctx.globalAlpha = 1;
    };
    pos.forEach((q) => {
      if (!sunDone && q.y >= cy) { drawSun(ctx, cx, cy, sunR, t, st.data.inc, st.data.hide); sunDone = true; }
      if (q.i === st.sel) {
        const br = 0.5 + 0.5 * Math.sin(t / 450), gr = ctx.createRadialGradient(q.x, q.y, q.r * 0.9, q.x, q.y, q.r * (1.9 + 0.3 * br));
        gr.addColorStop(0, rgba(q.p.color, 0.55 + 0.2 * br)); gr.addColorStop(1, rgba(q.p.color, 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(q.x, q.y, q.r * (1.9 + 0.3 * br), 0, 6.283); ctx.fill();
      }
      if (q.p.ring) drawRing(ctx, q.x, q.y, q.r, q.p.color, false);
      drawPlanet(ctx, q.p, q.x, q.y, q.r, q.lx, q.ly, q.dim, t);
      if (q.p.ring) drawRing(ctx, q.x, q.y, q.r, q.p.color, true);
      if (q.p.budget > 0) drawBudget(ctx, q, t);
      label(q);
      st.hits.push({ i: q.i, x: q.x, y: q.y, r: q.r });
    });
    if (!sunDone) drawSun(ctx, cx, cy, sunR, t, st.data.inc, st.data.hide);
  }
  function wake(st, ms) { if (!st || RM || !st.alive) return; st.awake = Math.max(st.awake || 0, performance.now() + (ms || 2500)); if (!st.raf) st.raf = requestAnimationFrame(st.loop); }
  window.CFOrbit = { mount, unmount, wake: (ms) => wake(cur, ms) };
})();
