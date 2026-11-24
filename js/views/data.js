/*
 * Data screen: import Actual / Plan / Last Year from CSV with column mapping and validation,
 * see what is loaded, export everything, and download a template.
 */
FP.views = FP.views || {};

FP.views.data = (function () {
  const h = FP.h, U = FP.ui;
  const st = { scn: 'ACT', fileName: '', header: [], rows: [], lines: [], sheets: [], sheet: 0, map: {} };

  const FIELDS = [
    { id: 'month',    label: 'Month / date',   req: true,  syn: ['month', 'period', 'date', 'mth'] },
    { id: 'code',     label: 'Product code',   req: false, syn: ['product_code', 'productcode', 'sku', 'item_code', 'itemcode', 'code', 'product_id', 'item'] },
    { id: 'name',     label: 'Product name',   req: false, syn: ['product_name', 'productname', 'item_name', 'product', 'name', 'description'] },
    { id: 'category', label: 'Category',       req: false, syn: ['category', 'group', 'department'] },
    { id: 'channel',  label: 'Channel',        req: false, syn: ['channel', 'sales_channel'] },
    { id: 'region',   label: 'Region',         req: false, syn: ['region', 'area', 'zone', 'province'] },
    { id: 'units',    label: 'Units',          req: true,  syn: ['units', 'qty', 'quantity', 'volume', 'pcs'] },
    { id: 'revenue',  label: 'Revenue (THB)',  req: true,  syn: ['revenue', 'sales', 'net_sales', 'amount', 'net_revenue'] },
    { id: 'cogs',     label: 'Cost of goods (THB)', req: true, syn: ['cogs', 'cost', 'cost_of_goods', 'cost_of_sales', 'cos'] },
  ];
  const SCN_OPTS = [
    { value: 'ACT', label: 'Actual' }, { value: 'PLAN', label: 'Plan' }, { value: 'LY', label: 'Last Year (the year before)' },
  ];

  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

  function guess(header) {
    const map = {};
    const used = new Set();
    FIELDS.forEach((f) => {
      const i = header.findIndex((hd, idx) => !used.has(idx) && f.syn.includes(norm(hd)));
      if (i >= 0) { map[f.id] = i; used.add(i); }
    });
    return map;
  }

  const KNOWN_HEADERS = new Set(FIELDS.flatMap((f) => f.syn));
  const filled = (row) => row.filter((c) => String(c == null ? '' : c).trim() !== '').length;
  const headerScore = (row) => row.filter((c) => KNOWN_HEADERS.has(norm(c == null ? '' : c))).length;

  /* Index of the header row: the first of the top rows that names the most known columns. Title rows above it are skipped. */
  function findHeader(rows) {
    const limit = Math.min(rows.length - 1, 30);
    let best = 0, bestScore = -1;
    for (let i = 0; i < limit; i++) {
      const sc = headerScore(rows[i]);
      if (sc > bestScore) { best = i; bestScore = sc; }
    }
    if (bestScore >= 2) return best;
    const wide = rows.findIndex((r) => filled(r) >= 2);
    return wide >= 0 && wide < rows.length - 1 ? wide : 0;
  }

  const sheetScore = (sh) => Math.max(...sh.rows.slice(0, 30).map((r) => headerScore(r.cells)), 0);

  function parseNum(raw) {
    let t = String(raw == null ? '' : raw).trim();
    if (!t) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    t = t.replace(/THB|฿|[,\s]/gi, '');
    if (!/^-?\d*\.?\d+$/.test(t)) return NaN;
    return neg ? -Number(t) : Number(t);
  }

  /* Returns { period, fiscalYear|null } from a number, month name or ISO/dd-mm-yyyy date, or null. */
  function parseMonth(raw) {
    const t = String(raw == null ? '' : raw).trim();
    if (!t) return null;
    const fs = FP.store.settings.fiscalStart;
    let cal = null, year = null, m;
    if (/^\d{1,2}$/.test(t)) cal = Number(t);
    else if ((m = t.match(/^(\d{4})[-/](\d{1,2})/))) { year = Number(m[1]); cal = Number(m[2]); }
    else if ((m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/))) { cal = Number(m[2]); year = Number(m[3]); }
    else {
      const i = FP.MONTH_NAMES.map((n) => n.toLowerCase()).indexOf(t.slice(0, 3).toLowerCase());
      if (i >= 0) { cal = i + 1; const y = t.match(/(\d{4})/); if (y) year = Number(y[1]); }
    }
    if (!cal || cal < 1 || cal > 12) return null;
    return { period: ((cal - fs + 12) % 12) + 1, fiscalYear: year == null ? null : (cal >= fs ? year : year - 1) };
  }

  /* Validate and normalise the mapped file into rows. */
  function validate() {
    const S = FP.store.settings, m = st.map;
    const expectedYear = st.scn === 'LY' ? S.reportYear - 1 : S.reportYear;
    const res = { rows: [], errors: [], skippedYear: 0, otherYears: new Set(), missing: FIELDS.filter((f) => f.req && m[f.id] == null).map((f) => f.label) };
    if (m.code == null && m.name == null) res.missing.push('Product code or name');
    if (res.missing.length) return res;

    const get = (r, id) => (m[id] == null ? '' : (r[m[id]] || '').trim());
    const known = {};
    FP.data.products.forEach((p) => { known[p.id] = p.cat; });
    const merged = new Map();

    st.rows.forEach((r, i) => {
      const line = st.lines[i];
      const mo = parseMonth(get(r, 'month'));
      const units = parseNum(get(r, 'units')), rev = parseNum(get(r, 'revenue')), cogs = parseNum(get(r, 'cogs'));
      const code = get(r, 'code') || get(r, 'name');
      const bad = !mo ? 'unreadable month' : !code ? 'missing product'
        : (units == null || isNaN(units)) ? 'units is not a number' : (rev == null || isNaN(rev)) ? 'revenue is not a number'
        : (cogs == null || isNaN(cogs)) ? 'cost is not a number' : null;
      if (bad) { res.errors.push(`Row ${line}: ${bad}`); return; }
      if (mo.fiscalYear != null && mo.fiscalYear !== expectedYear) { res.skippedYear++; res.otherYears.add(mo.fiscalYear); return; }

      const ch = get(r, 'channel') || 'All channels', rg = get(r, 'region') || 'All regions';
      const key = [mo.period, code, ch, rg].join('|');
      let row = merged.get(key);
      if (!row) {
        row = { s: st.scn, m: mo.period, p: code, pn: get(r, 'name') || code, cat: get(r, 'category') || known[code] || 'Uncategorised', ch, rg, u: 0, rev: 0, cogs: 0 };
        merged.set(key, row);
      }
      row.u += units; row.rev += rev; row.cogs += cogs;
    });
    res.rows = Array.from(merged.values());
    return res;
  }

  function clearFile() {
    st.header = []; st.rows = []; st.lines = []; st.sheets = []; st.sheet = 0;
  }

  /* all = rows of cells; lines = their row numbers in the source. The header row is found, not assumed. */
  function useRows(all, lines) {
    const at = findHeader(all);
    st.header = all[at].map((x) => String(x == null ? '' : x).trim());
    st.rows = all.slice(at + 1).map((r) => r.map((x) => String(x == null ? '' : x)));
    st.lines = lines.slice(at + 1);
    st.map = guess(st.header);
  }

  function showSheet(i) {
    const sh = st.sheets[i];
    st.sheet = i;
    useRows(sh.rows.map((r) => r.cells), sh.rows.map((r) => r.n));
  }

  function loadFile(file) {
    const name = file.name.toLowerCase();
    if (/\.xlsx$|\.xlsm$/.test(name)) {
      file.arrayBuffer().then(FP.xlsx.read).then((book) => {
        const usable = book.sheets.filter((sh) => sh.rows.length >= 2);
        if (!usable.length) { U.toast('No sheet with a header row and data rows was found.', 'bad'); return; }
        st.fileName = file.name; st.sheets = usable;
        showSheet(usable.reduce((best, sh, i) => (sheetScore(sh) > sheetScore(usable[best]) ? i : best), 0));
        FP.app.render();
      }).catch((err) => U.toast(err.message, 'bad'));
      return;
    }
    if (/\.xls$/.test(name)) {
      U.toast('Old .xls files are not supported. In Excel: File → Save As → Excel Workbook (.xlsx).', 'bad');
      return;
    }
    if (!/\.csv$|\.txt$/.test(name) && file.type !== 'text/csv') {
      U.toast('Please use an Excel (.xlsx) or CSV file.', 'bad');
      return;
    }
    file.text().then((text) => {
      const parsed = FP.csv.parse(text);
      if (parsed.length < 2) { U.toast('The file has no data rows.', 'bad'); return; }
      st.fileName = file.name; st.sheets = []; st.sheet = 0;
      useRows(parsed, parsed.map((_, i) => i + 1));
      FP.app.render();
    });
  }

  function sheetPicker() {
    return U.field('Sheet', U.select(st.sheets.map((sh, i) => ({ value: String(i), label: sh.name })), String(st.sheet),
      (v) => { showSheet(Number(v)); FP.app.render(); }, 'Sheet'));
  }

  function mappingCard() {
    const opts = [{ value: '', label: '— not in file —' }].concat(st.header.map((hd, i) => ({ value: String(i), label: hd || `Column ${i + 1}` })));
    const fields = FIELDS.map((f) => U.field(`${f.label}${f.req ? ' *' : ''}`,
      U.select(opts, st.map[f.id] == null ? '' : String(st.map[f.id]), (v) => { if (v === '') delete st.map[f.id]; else st.map[f.id] = Number(v); FP.app.render(); }, f.label)));

    const v = validate();
    const sums = v.rows.reduce((a, r) => ({ u: a.u + r.u, rev: a.rev + r.rev, cogs: a.cogs + r.cogs }), { u: 0, rev: 0, cogs: 0 });
    const periods = Array.from(new Set(v.rows.map((r) => r.m))).sort((a, b) => a - b);
    const prods = new Set(v.rows.map((r) => r.p)).size;
    const ok = !v.missing.length && v.rows.length > 0;
    const S = FP.store.settings;
    const notes = [];
    if (v.missing.length) notes.push(h('p', { class: 'note warn' }, `Map these required fields first: ${v.missing.join(', ')}.`));
    if (v.errors.length) notes.push(h('p', { class: 'note warn' }, `${v.errors.length} row(s) will be skipped. ${v.errors.slice(0, 5).join(' · ')}${v.errors.length > 5 ? ' · …' : ''}`));
    if (v.skippedYear) notes.push(h('p', { class: 'note warn' }, `${v.skippedYear} row(s) skipped because their date is in ${Array.from(v.otherYears).join(', ')}, not ${st.scn === 'LY' ? S.reportYear - 1 : S.reportYear}.`));

    return U.card('2 · Map columns and check', [
      h('p', { class: 'sub', style: { marginBottom: '10px' } }, `${st.fileName}${st.sheets.length ? ` · sheet "${st.sheets[st.sheet].name}"` : ''} · ${st.rows.length.toLocaleString('en-US')} data rows. Columns were matched by name; adjust anything that is wrong.`),
      h('div', { class: 'form-grid' }, st.sheets.length > 1 ? [sheetPicker()].concat(fields) : fields), notes,
      ok && h('p', { class: 'note' }, `Ready: ${v.rows.length.toLocaleString('en-US')} rows · ${prods} products · periods ${periods.map((p) => FP.calc.monthLabel(p, true)).join(', ')} · revenue THB ${Math.round(sums.rev).toLocaleString('en-US')} · gross margin ${FP.fmt.pct(sums.rev ? (sums.rev - sums.cogs) / sums.rev : null)}`),
      h('div', { style: { marginTop: '12px', display: 'flex', gap: '8px' } },
        h('button', { class: 'btn primary', type: 'button', disabled: ok ? null : true, onclick: () => {
          const S = FP.store.settings;
          FP.store.setImport(S.reportYear, st.scn, v.rows);
          const saved = FP.store.saveImports();
          if (st.scn === 'ACT') { S.cutoff = Math.max(...v.rows.map((r) => r.m)); FP.store.saveSettings(); FP.state.month = S.cutoff; }
          if (!saved) U.toast('Imported for this session only: the file is too large for browser storage.', 'bad');
          else U.toast(`Imported ${v.rows.length.toLocaleString('en-US')} rows as ${FP.SCENARIOS[st.scn].label} for ${S.reportYear}.${st.scn === 'ACT' ? ` Actuals now run to ${FP.calc.monthLabel(S.cutoff)}.` : ''}`);
          FP.buildData(); clearFile(); FP.app.render();
        } }, `Import as ${FP.SCENARIOS[st.scn].label}`),
        h('button', { class: 'btn', type: 'button', onclick: () => { clearFile(); FP.app.render(); } }, 'Cancel')),
    ]);
  }

  function loadedCard() {
    const S = FP.store.settings;
    const label = { imported: 'Imported', derived: `From ${S.reportYear - 1} Actual`, demo: 'Demo data', empty: 'Empty' };
    const rows = ['ACT', 'PLAN', 'LY'].map((s) => {
      const d = FP.data.rowsBy[s] || [];
      const src = FP.data.sources[s];
      const rev = d.reduce((a, r) => a + r.rev, 0);
      const periods = new Set(d.map((r) => r.m)).size;
      return h('tr', null, h('td', { class: 'l' }, FP.SCENARIOS[s].label), h('td', { class: 'l' }, label[src]), h('td', { class: 'num' }, d.length.toLocaleString('en-US')),
        h('td', { class: 'num' }, periods), h('td', { class: 'num' }, FP.fmt.money(rev)),
        h('td', null, src === 'imported' && h('button', { class: 'btn ghost danger', type: 'button', onclick: () => {
          FP.store.setImport(S.reportYear, s, null); FP.store.saveImports(); FP.setReportYear(S.reportYear); FP.app.render();
        } }, 'Remove import')));
    });
    const hasCustom = FP.store.anyImports() || Object.keys(FP.store.adjustments).length;
    return U.card(`Data currently loaded · ${S.reportYear}`,
      [h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Scenario'), h('th', { class: 'l' }, 'Source'), h('th', null, 'Rows'), h('th', null, 'Periods'), h('th', null, `Revenue (${FP.fmt.unitLabel()})`), h('th'))),
        h('tbody', null, rows, h('tr', null, h('td', { class: 'l' }, 'Estimate'), h('td', { class: 'l', colspan: 5 }, `Derived: actual to ${FP.calc.monthLabel(S.cutoff)}, then Plan adjusted by recent run-rate`))))),
      h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn danger', type: 'button', disabled: hasCustom ? null : true, onclick: () => {
        FP.store.imports = {}; FP.store.adjustments = {}; FP.store.saveImports(); FP.store.saveAdjustments(); FP.setReportYear(S.reportYear); FP.app.render(); U.toast('Restored demo data for every year.');
      } }, 'Remove all imports and edits (restore demo)'))],
    null, { sub: 'Switch the year to see what is loaded for another year. Imported Actuals also become the next year\'s Last Year.' });
  }

  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  function exportCard() {
    const S = FP.store.settings;
    const dataRows = () => {
      const lines = [['scenario', 'period', 'month', 'product_code', 'product_name', 'category', 'channel', 'region', 'units', 'revenue', 'cogs']];
      FP.data.rows.forEach((r) => lines.push([r.s, r.m, FP.calc.monthLabel(r.m).replace(/\d{4}$/, (y) => Number(y) - (r.s === 'LY' ? 1 : 0)), r.p, r.pn, r.cat, r.ch, r.rg, Math.round(r.u), Math.round(r.rev), Math.round(r.cogs)]));
      return lines;
    };
    const templateRows = () => {
      const m = `${S.reportYear}-${String(S.fiscalStart).padStart(2, '0')}`;
      return [['month', 'product_code', 'product_name', 'category', 'channel', 'region', 'units', 'revenue', 'cogs'],
        [m, 'A01', 'Classic Cotton Tee', 'Apparel', 'Store', 'Bangkok', 1200, 420000, 201600],
        [m, 'A01', 'Classic Cotton Tee', 'Apparel', 'Online', 'Central', 640, 215000, 107500],
        [m, 'F01', 'Canvas Sneakers', 'Footwear', 'Store', 'Bangkok', 380, 452000, 244000]];
    };
    const readMe = () => [
      [{ v: 'Column', s: 'head' }, { v: 'Required', s: 'head' }, { v: 'What to put in it', s: 'head' }],
      ['month', 'yes', 'A date (2026-01-15), a month name (Jan) or a month number (1-12). Rows from other years are skipped.'],
      ['product_code', 'yes*', 'Your SKU or item code. *Give a code, a name, or both.'],
      ['product_name', 'yes*', 'Shown in reports. If missing, the code is used.'],
      ['category', 'no', 'Groups products. Blank becomes "Uncategorised".'],
      ['channel', 'no', 'For example Store, Online, Wholesale. Blank becomes "All channels".'],
      ['region', 'no', 'For example Bangkok, North. Blank becomes "All regions".'],
      ['units', 'yes', 'Quantity sold in that month.'],
      ['revenue', 'yes', 'Net sales in THB.'],
      ['cogs', 'yes', 'Cost of goods sold in THB.'],
      [],
      ['Tip', '', 'Keep one row per month and product (and channel and region if you have them). Repeated rows are added together. Column names can differ; you can match them on screen.'],
    ];
    const asCells = (rows) => rows.map((r, i) => (i === 0 ? r.map((v) => ({ v, s: 'head' })) : r));
    const xlsx = (name, sheets) => FP.downloadBytes(name, FP.xlsx.write(sheets), XLSX_MIME);
    const dis = FP.data.empty ? true : null;

    const group = (label, ...buttons) => h('div', { style: { display: 'grid', gap: '8px' } },
      h('span', { class: 'mono', style: { fontFamily: 'var(--mono)', fontSize: '10.5px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--soft)' } }, label),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, buttons));
    return U.card('Export & templates', h('div', { style: { display: 'grid', gap: '18px' } },
      group('Export all data',
        h('button', { class: 'btn primary', type: 'button', disabled: dis, onclick: () => xlsx(`finplan-data-${S.reportYear}.xlsx`, [{ name: 'Data', rows: asCells(dataRows()), freeze: true }]) }, 'Excel (.xlsx)'),
        h('button', { class: 'btn', type: 'button', disabled: dis, onclick: () => FP.download(`finplan-data-${S.reportYear}.csv`, FP.csv.stringify(dataRows())) }, 'CSV')),
      group('Import template',
        h('button', { class: 'btn primary', type: 'button', onclick: () => xlsx('finplan-import-template.xlsx', [
          { name: 'Import', rows: asCells(templateRows()), freeze: true }, { name: 'Read me', rows: readMe() }]) }, 'Excel (.xlsx)'),
        h('button', { class: 'btn', type: 'button', onclick: () => FP.download('finplan-import-template.csv', FP.csv.stringify(templateRows())) }, 'CSV'))),
    null, { sub: 'The data export holds every scenario (Actual, Plan, Estimate, Last Year) with your planning edits. To load a file back in, keep one scenario per import.' });
  }

  function importYears() {
    const y = FP.store.settings.reportYear;
    return Array.from(new Set(FP.availableYears().concat([y - 1, y, y + 1]))).sort((a, b) => a - b);
  }

  function render(root) {
    const dropZone = h('div', { class: 'drop', tabindex: 0, role: 'button', 'aria-label': 'Choose an Excel or CSV file',
      onclick: () => input.click(),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') input.click(); },
      ondragover: (e) => { e.preventDefault(); dropZone.classList.add('over'); },
      ondragleave: () => dropZone.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); dropZone.classList.remove('over'); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); } },
    h('b', null, 'Drop an Excel or CSV file here, or click to browse'),
    h('div', { class: 'sub' }, 'One row per month × product (× channel × region). Title rows above the headers are fine. Get a template under Export & templates below.'));
    const input = h('input', { type: 'file', accept: '.xlsx,.xlsm,.csv,.txt,text/csv', hidden: true, onchange: (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); } });

    root.append(U.card('1 · Import data', [
      h('div', { style: { display: 'flex', gap: '12px', alignItems: 'end', marginBottom: '12px', flexWrap: 'wrap' } },
        U.field('Load this file as', U.select(SCN_OPTS, st.scn, (v) => { st.scn = v; FP.app.render(); }, 'Scenario')),
        U.field('For fiscal year', U.select(importYears().map((y) => ({ value: String(y), label: String(y) })), String(FP.store.settings.reportYear),
          (v) => { FP.setReportYear(Number(v)); FP.app.render(); }, 'Fiscal year')),
        h('p', { class: 'sub' }, 'Estimate is calculated automatically from Actual and Plan; it is not imported.')),
      dropZone, input]));
    if (st.header.length) root.append(mappingCard());
    root.append(loadedCard(), exportCard());
  }

  return { title: 'Data', filterBar: 'none', render };
})();
