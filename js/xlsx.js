/*
 * Minimal .xlsx reader with no dependencies: an .xlsx file is a zip of XML parts, and the browser
 * can inflate zip entries natively (DecompressionStream). Everything runs locally.
 *
 * FP.xlsx.write(sheets)     -> Uint8Array of a .xlsx file. sheets: [{ name, rows, freeze }]. A cell is a string,
 *                               a number, null, or { v, s } with s in 'head' | 'pct' | 'int' | 'dec'.
 * FP.xlsx.read(arrayBuffer)  -> Promise<{ sheets: [{ name, rows: [{ n, cells: string[] }] }] }>
 * Every cell comes back as text (what a CSV would hold). Date-formatted numbers become ISO dates.
 * Hidden sheets and completely empty rows are skipped. n is the row number in the sheet.
 */
FP.xlsx = (function () {
  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const utf8 = new TextDecoder('utf-8');

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot open Excel files. Save the sheet as CSV instead.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /* Index the zip's central directory; entries are inflated on demand. */
  function openZip(buf) {
    const b = new Uint8Array(buf), dv = new DataView(buf);
    if (b.length >= 8 && dv.getUint32(0, true) === 0xE011CFD0) {
      throw new Error('That looks like an old .xls (or password-protected) file. Save it as .xlsx or CSV and try again.');
    }
    if (b.length < 22 || dv.getUint32(0, true) !== 0x04034b50) throw new Error('This file is not a valid .xlsx workbook.');
    let e = b.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This file is not a valid .xlsx workbook.');
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const entries = {};
    for (let i = 0; i < count && dv.getUint32(p, true) === 0x02014b50; i++) {
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const name = utf8.decode(b.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      entries[name] = { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), offset: dv.getUint32(p + 42, true) };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { b, dv, entries };
  }

  async function readText(zip, name) {
    const en = zip.entries[name];
    if (!en) return null;
    const nameLen = zip.dv.getUint16(en.offset + 26, true), extraLen = zip.dv.getUint16(en.offset + 28, true);
    const start = en.offset + 30 + nameLen + extraLen;
    const raw = zip.b.subarray(start, start + en.size);
    if (en.method === 0) return utf8.decode(raw);
    if (en.method === 8) return utf8.decode(await inflateRaw(raw));
    throw new Error('This workbook uses an unsupported compression method.');
  }

  function parseXml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('This workbook contains unreadable XML.');
    return doc;
  }
  const all = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));

  /* Text of a shared/inline string: every <t> that is not inside phonetic (<rPh>) runs. */
  function stringText(si) {
    return all(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  }

  const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

  /* Which cell styles hold dates? Built-in date ids plus custom formats that use d/m/y/h/s tokens. */
  function dateStyles(stylesDoc) {
    const custom = {};
    if (stylesDoc) all(stylesDoc, 'numFmt').forEach((n) => { custom[n.getAttribute('numFmtId')] = n.getAttribute('formatCode') || ''; });
    const isDate = (id) => {
      if (BUILTIN_DATE_FORMATS.has(Number(id))) return true;
      const code = custom[id];
      if (!code) return false;
      return /[dmyhs]/.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '').toLowerCase());
    };
    const xfs = stylesDoc ? all(stylesDoc, 'cellXfs')[0] : null;
    return xfs ? Array.from(xfs.children).map((xf) => isDate(xf.getAttribute('numFmtId'))) : [];
  }

  const colIndex = (ref) => {
    let n = 0;
    for (const ch of ref.replace(/[0-9]/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  function serialToIso(serial, date1904) {
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    return new Date(base + Math.floor(serial) * 86400000).toISOString().slice(0, 10);
  }

  function parseSheet(doc, shared, isDateStyle, date1904) {
    const rows = [];
    all(doc, 'row').forEach((row, ri) => {
      const cells = [];
      all(row, 'c').forEach((c, ci) => {
        const ref = c.getAttribute('r');
        const idx = ref ? colIndex(ref) : ci;
        const v = Array.from(c.children).find((x) => x.localName === 'v');
        const type = c.getAttribute('t');
        let text = '';
        if (type === 'inlineStr') {
          const is = Array.from(c.children).find((x) => x.localName === 'is');
          text = is ? stringText(is) : '';
        } else if (v) {
          const raw = v.textContent;
          if (type === 's') text = shared[Number(raw)] || '';
          else if (type === 'b') text = raw === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'e') text = '';
          else if (type === 'str') text = raw;
          else if (isDateStyle[Number(c.getAttribute('s') || 0)] && isFinite(Number(raw))) text = serialToIso(Number(raw), date1904);
          else text = raw;
        }
        while (cells.length < idx) cells.push('');
        cells[idx] = text;
      });
      if (cells.some((x) => String(x).trim() !== '')) rows.push({ n: Number(row.getAttribute('r')) || ri + 1, cells });
    });
    return rows;
  }

  async function read(buf) {
    const zip = openZip(buf);
    const workbookXml = await readText(zip, 'xl/workbook.xml');
    if (!workbookXml) throw new Error('This file is not an Excel workbook.');
    const workbook = parseXml(workbookXml);
    const rels = {};
    all(parseXml(await readText(zip, 'xl/_rels/workbook.xml.rels') || '<r/>'), 'Relationship').forEach((r) => {
      const t = r.getAttribute('Target') || '';
      rels[r.getAttribute('Id')] = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
    });

    const sstXml = await readText(zip, 'xl/sharedStrings.xml');
    const shared = sstXml ? all(parseXml(sstXml), 'si').map(stringText) : [];
    const stylesXml = await readText(zip, 'xl/styles.xml');
    const isDateStyle = dateStyles(stylesXml ? parseXml(stylesXml) : null);
    const pr = all(workbook, 'workbookPr')[0];
    const date1904 = !!pr && ['1', 'true'].includes(pr.getAttribute('date1904'));

    const sheets = [];
    for (const s of all(workbook, 'sheet')) {
      if (s.getAttribute('state') && s.getAttribute('state') !== 'visible') continue;
      const target = rels[s.getAttributeNS(REL_NS, 'id') || s.getAttribute('r:id')];
      const xml = target ? await readText(zip, target) : null;
      if (xml) sheets.push({ name: s.getAttribute('name'), rows: parseSheet(parseXml(xml), shared, isDateStyle, date1904) });
    }
    return { sheets };
  }

  /* ---------- writer ---------- */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* Store-only zip (no compression): simple, and spreadsheets are small. */
  function zip(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    files.forEach((f) => {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
      chunks.push(new Uint8Array(lh.buffer), name, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const parts = chunks.concat(central, [new Uint8Array(end.buffer)]);
    const out = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
    let at = 0;
    parts.forEach((c) => { out.set(c, at); at += c.length; });
    return out;
  }

  const esc = (v) => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const STYLE_ID = { head: 1, pct: 2, int: 3, dec: 4 };
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  function sheetXml(sheet) {
    const widths = [];
    const rowsXml = sheet.rows.map((row, r) => {
      const cells = row.map((cell, c) => {
        if (cell == null || cell === '') return '';
        const obj = typeof cell === 'object' ? cell : { v: cell };
        const style = STYLE_ID[obj.s] ? ` s="${STYLE_ID[obj.s]}"` : '';
        const ref = colName(c) + (r + 1);
        const len = String(typeof obj.v === 'number' ? obj.v.toLocaleString('en-US') : obj.v).length;
        widths[c] = Math.max(widths[c] || 8, Math.min(48, len + 2));
        if (typeof obj.v === 'number' && isFinite(obj.v)) return `<c r="${ref}"${style}><v>${obj.v}</v></c>`;
        return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(obj.v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}">${cells}</row>`;
    }).join('');
    const cols = widths.length
      ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const view = sheet.freeze
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}">${view}${cols}<sheetData>${rowsXml}</sheetData></worksheet>`;
  }

  const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5F1EA"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  /* Excel sheet names: at most 31 characters, none of [ ] : * ? / \, and unique. */
  function sheetNames(sheets) {
    const used = new Set();
    return sheets.map((sh, i) => {
      let base = String(sh.name || `Sheet${i + 1}`).replace(/[\[\]:*?\/\\]/g, '-').trim().slice(0, 31) || `Sheet${i + 1}`;
      let name = base, n = 2;
      while (used.has(name.toLowerCase())) name = `${base.slice(0, 28)} ${n++}`;
      used.add(name.toLowerCase());
      return name;
    });
  }

  function write(sheets) {
    const names = sheetNames(sheets);
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const files = [
      { name: '[Content_Types].xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', text: STYLES_XML },
      ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(sh) })),
    ];
    return zip(files);
  }

  return { read, write };
})();
