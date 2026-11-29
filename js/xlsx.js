/* Minimal .xlsx reader/writer for Cashfull (no external libraries).
   Reading: unzip (stored/deflate via DecompressionStream) + parse sheet XML.
   Writing: take a template .xlsx, replace rows of named sheets, zip it back. */
(function (root) {
  'use strict';
  const td = new TextDecoder(), te = new TextEncoder();

  // ---------- CRC32 ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  async function pipe(u8, stream) {
    const s = new Blob([u8]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const inflate = (u8) => pipe(u8, new DecompressionStream('deflate-raw'));
  const deflate = (u8) => (typeof CompressionStream !== 'undefined' ? pipe(u8, new CompressionStream('deflate-raw')) : null);

  // ---------- unzip ----------
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ Excel (.xlsx)');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ไฟล์ Excel เสียหาย');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      const ln = dv.getUint16(off + 26, true), lx = dv.getUint16(off + 28, true);
      const data = u8.subarray(off + 30 + ln + lx, off + 30 + ln + lx + csize);
      files[name] = method === 0 ? data.slice() : method === 8 ? await inflate(data) : null;
      if (files[name] === null) throw new Error('รูปแบบการบีบอัดไม่รองรับ');
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  // ---------- zip ----------
  async function zip(files) {
    const parts = [], central = []; let off = 0;
    const now = new Date();
    const dtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const ddate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const name of Object.keys(files)) {
      const raw = typeof files[name] === 'string' ? te.encode(files[name]) : files[name];
      const crc = crc32(raw);
      let data = raw, method = 0;
      try { const d = await deflate(raw); if (d && d.length < raw.length) { data = d; method = 8; } } catch (_) {}
      const nb = te.encode(name);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
      lh.setUint16(10, dtime, true); lh.setUint16(12, ddate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nb, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
      ch.setUint16(12, dtime, true); ch.setUint16(14, ddate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, raw.length, true);
      ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const csize = central.reduce((s, x) => s + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    const count = Object.keys(files).length;
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------- xml helpers ----------
  const unesc = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const k = e.toLowerCase(); if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'amp') return '&'; if (k === 'quot') return '"'; if (k === 'apos') return "'";
    return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  });
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? unesc(m[1]) : null; };
  const text = (xml) => { let s = ''; xml.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (m, t) => { s += unesc(t); return m; }); return s; };
  const colNum = (L) => { let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const colName = (n) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

  function sheetPaths(files) {
    const wb = td.decode(files['xl/workbook.xml']);
    const rels = td.decode(files['xl/_rels/workbook.xml.rels']);
    const relMap = {};
    rels.replace(/<Relationship\b[^>]*>/g, (t) => { relMap[attr(t, 'Id')] = attr(t, 'Target'); return t; });
    const out = [];
    wb.replace(/<sheet\b[^>]*>/g, (t) => {
      let tgt = relMap[attr(t, 'r:id')] || '';
      tgt = tgt.startsWith('/') ? tgt.slice(1) : 'xl/' + tgt.replace(/^\.\//, '');
      out.push({ name: attr(t, 'name'), path: tgt });
      return t;
    });
    return out;
  }
  function sharedStrings(files) {
    const x = files['xl/sharedStrings.xml']; if (!x) return [];
    const s = td.decode(x), out = [];
    s.replace(/<si>([\s\S]*?)<\/si>/g, (m, inner) => { out.push(text(inner)); return m; });
    return out;
  }

  // Read a sheet into an array of rows (arrays of values). Numbers stay numbers.
  async function readSheet(buf, preferName) {
    const files = await unzip(buf);
    const sheets = sheetPaths(files);
    const sh = sheets.find((s) => s.name === preferName) || sheets[0];
    if (!sh || !files[sh.path]) throw new Error('ไม่พบชีตในไฟล์');
    const ss = sharedStrings(files), xml = td.decode(files[sh.path]);
    const rows = [];
    xml.replace(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g, (m, inner) => {
      const rn = Number(attr(m.slice(0, m.indexOf('>') + 1), 'r')) || rows.length + 1;
      const row = [];
      (inner || '').replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (cm, a, body) => {
        const ref = attr('<c' + a + '>', 'r') || ''; const t = attr('<c' + a + '>', 't');
        const ci = colNum(ref.replace(/\d+/g, '')) - 1; let v = null;
        if (body) {
          const vm = body.match(/<v>([\s\S]*?)<\/v>/);
          if (t === 's') v = vm ? ss[Number(vm[1])] : null;
          else if (t === 'inlineStr') v = text(body);
          else if (t === 'str' || t === 'e') v = vm ? unesc(vm[1]) : null;
          else if (t === 'b') v = vm ? vm[1] === '1' : null;
          else v = vm ? Number(vm[1]) : null;
        }
        if (ci >= 0) row[ci] = v;
        return cm;
      });
      rows[rn - 1] = row;
      return m;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return { sheet: sh.name, sheets: sheets.map((s) => s.name), rows: rows };
  }

  // Fill template: data = { sheetName: { startRow, cols:['A',...], rows:[[v,...]], styleRow? } }
  // Values: string -> inline string, number -> number, {date:'YYYY-MM-DD'} -> Excel serial.
  function serial(iso) { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5); }
  function cellXml(ref, s, v) {
    const sa = s ? ` s="${s}"` : '';
    if (v == null || v === '') return `<c r="${ref}"${sa}/>`;
    if (typeof v === 'object' && v.date) return `<c r="${ref}"${sa}><v>${serial(v.date)}</v></c>`;
    if (typeof v === 'number') return `<c r="${ref}"${sa}><v>${v}</v></c>`;
    return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }
  function fillSheetXml(xml, spec) {
    const head = xml.slice(0, xml.indexOf('<sheetData'));
    const sdOpen = xml.match(/<sheetData[^>]*?(\/>|>)/);
    const afterIdx = sdOpen[1] === '/>' ? xml.indexOf(sdOpen[0]) + sdOpen[0].length : xml.indexOf('</sheetData>') + '</sheetData>'.length;
    const inner = sdOpen[1] === '/>' ? '' : xml.slice(xml.indexOf(sdOpen[0]) + sdOpen[0].length, xml.indexOf('</sheetData>'));
    const tail = xml.slice(afterIdx);
    // existing rows by number
    const rowMap = new Map();
    inner.replace(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (m) => { rowMap.set(Number(attr(m.slice(0, m.indexOf('>') + 1), 'r')), m); return m; });
    const modelNo = spec.styleRow || spec.startRow;
    const model = rowMap.get(modelNo) || '';
    const cols = new Set(spec.cols);
    const parseCells = (rowXml) => {
      const cells = [];
      rowXml.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (m, a) => { const ref = attr('<c' + a + '>', 'r'); cells.push({ col: ref.replace(/\d+/g, ''), s: attr('<c' + a + '>', 's'), xml: m }); return m; });
      return cells;
    };
    const modelCells = parseCells(model);
    const lastRow = Math.max(spec.startRow + spec.rows.length - 1, ...rowMap.keys());
    const out = [];
    for (let r = 1; r <= lastRow; r++) {
      const di = r - spec.startRow;
      const has = di >= 0 && di < spec.rows.length;
      const clear = di >= 0 && !has && spec.clearRest;
      if (!has && !clear) { if (rowMap.has(r)) out.push(rowMap.get(r)); continue; }
      const base = rowMap.get(r) || model.replace(/<row\b/, '<row').replace(/\sr="\d+"/, ` r="${r}"`);
      const openTag = (base.match(/<row\b[^>]*?>/) || ['<row>'])[0].replace(/\/>$/, '>').replace(/\sr="\d+"/, ` r="${r}"`);
      const cells = rowMap.has(r) ? parseCells(rowMap.get(r)) : modelCells.map((c) => ({ col: c.col, s: c.s, xml: c.xml.replace(new RegExp('\\b([A-Z]{1,3})' + modelNo + '(?!\\d)', 'g'), '$1' + r) }));
      const vals = has ? spec.rows[di] : [];
      const seen = new Set(); const parts = [];
      cells.forEach((c) => {
        seen.add(c.col);
        if (cols.has(c.col)) parts.push(cellXml(c.col + r, c.s, vals[spec.cols.indexOf(c.col)]));
        else parts.push(c.xml.replace(/<v>[\s\S]*?<\/v>/, ''));  // drop cached value -> recalculated on open
      });
      spec.cols.forEach((L, i) => { if (!seen.has(L) && vals[i] != null && vals[i] !== '') parts.push(cellXml(L + r, null, vals[i])); });
      parts.sort((a, b) => colNum(a.match(/r="([A-Z]+)/)[1]) - colNum(b.match(/r="([A-Z]+)/)[1]));
      out.push(openTag + parts.join('') + '</row>');
    }
    let h = head.replace(/<dimension ref="[^"]*"\/>/, (m) => m.replace(/:[A-Z]+\d+/, (x) => x.replace(/\d+$/, String(lastRow))));
    return h + '<sheetData>' + out.join('') + '</sheetData>' + tail;
  }
  async function fillTemplate(buf, specs) {
    const files = await unzip(buf);
    const sheets = sheetPaths(files);
    Object.keys(specs).forEach((name) => {
      const sh = sheets.find((s) => s.name === name); if (!sh) return;
      files[sh.path] = fillSheetXml(td.decode(files[sh.path]), specs[name]);
    });
    // force Excel / Numbers to recalculate formulas on open
    let wb = td.decode(files['xl/workbook.xml']);
    if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)\/>/, (m, a) => '<calcPr' + a.replace(/\sfullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"/>');
    else wb = wb.replace('</workbook>', '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
    files['xl/workbook.xml'] = wb;
    delete files['xl/calcChain.xml'];
    if (files['[Content_Types].xml']) files['[Content_Types].xml'] = td.decode(files['[Content_Types].xml']).replace(/<Override[^>]*calcChain[^>]*\/>/, '');
    return zip(files);
  }

  // ---------- CSV ----------
  function readCSV(textIn) {
    const s = textIn.replace(/^﻿/, ''); const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  const api = { unzip, zip, readSheet, fillTemplate, fillSheetXml, readCSV, serial, colName, colNum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.XLSX = api;
})(typeof window !== 'undefined' ? window : globalThis);
