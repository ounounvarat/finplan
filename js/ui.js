/* Shared application state and reusable UI building blocks. */
FP.state = {
  view: 'summary',
  mode: 'YTD', // CM | YTD | FY
  month: FP.store.settings.cutoff,
  filters: { category: '', channel: '', region: '' },
};

/* Resolved selection (periods, filters, primary scenario) that every view reads. */
FP.ctx = function () {
  const S = FP.store.settings, st = FP.state;
  const month = Math.min(Math.max(1, st.month), S.cutoff);
  const f = st.filters;
  return {
    mode: st.mode,
    month,
    months: FP.calc.periodMonths(st.mode, month),
    primary: st.mode === 'FY' ? 'EST' : 'ACT',
    filters: { category: f.category, channel: f.channel, region: f.region },
    filtered: !!(f.category || f.channel || f.region),
    label: FP.calc.periodLabel(st.mode, month),
  };
};

FP.ui = (function () {
  const h = FP.h;
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  function seg(options, value, onChange, label) {
    return h('div', { class: 'seg', role: 'group', 'aria-label': label || null },
      options.map((o) => h('button', {
        type: 'button', class: o.value === value ? 'on' : '', 'aria-pressed': String(o.value === value),
        onclick: () => onChange(o.value),
      }, o.label)));
  }

  function select(options, value, onChange, label) {
    const el = h('select', { 'aria-label': label || null, onchange: (e) => onChange(e.target.value) },
      options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
    return el;
  }

  function field(label, control) {
    return h('label', { class: 'field' }, h('span', null, label), control);
  }

  function card(title, body, actions, opts = {}) {
    return h('section', { class: `card ${opts.class || ''}` },
      (title || actions) && h('header', { class: 'card-head' },
        h('div', null, h('h2', null, title), opts.sub && h('p', { class: 'sub' }, opts.sub)),
        h('div', { class: 'card-actions' }, actions)),
      body);
  }

  function empty(msg, action) {
    return h('div', { class: 'empty' }, h('p', null, msg), action);
  }

  let toastTimer;
  function toast(msg, kind) {
    const root = document.getElementById('toast-root');
    root.replaceChildren(h('div', { class: `toast ${kind || ''}`, role: 'status' }, msg));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => root.replaceChildren(), 4200);
  }

  function closeDrawer() {
    document.getElementById('drawer-root').replaceChildren();
    document.removeEventListener('keydown', onEsc);
  }
  function onEsc(e) { if (e.key === 'Escape') closeDrawer(); }

  function drawer(title, sub, body) {
    const root = document.getElementById('drawer-root');
    root.replaceChildren(h('div', { class: 'drawer-wrap' },
      h('div', { class: 'backdrop', onclick: closeDrawer }),
      h('aside', { class: 'drawer', role: 'dialog', 'aria-label': title },
        h('header', null,
          h('div', null, h('h2', null, title), sub && h('p', { class: 'sub' }, sub)),
          h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Close', onclick: closeDrawer }, '✕')),
        h('div', { class: 'drawer-body' }, body))));
    document.addEventListener('keydown', onEsc);
  }

  /*
   * Turns displayed text back into a real spreadsheet value: "(1.32)" -> -1.32, "+3,365" -> 3365, "48.0%" -> 0.48.
   * Anything else (names, "n/a", "-0.1 pt") stays text.
   */
  function toCell(text) {
    const m = text.match(/^(\()?([+-])?(\d[\d,]*(?:\.\d+)?|\.\d+)(\))?(%)?$/);
    if (!m || !!m[1] !== !!m[4]) return text;
    const raw = m[3].replace(/,/g, '');
    let v = Number(raw);
    if (m[1] || m[2] === '-') v = -v;
    if (m[5]) return { v: Math.round(v * 1e8) / 1e10, s: 'pct' };  // v / 100 without float noise
    return { v, s: raw.includes('.') ? 'dec' : 'int' };
  }

  function exportTable(table, filename, sheetName) {
    const trs = Array.from(table.querySelectorAll('tr')).filter((tr) => !tr.hidden);
    const rows = trs.map((tr, i) => Array.from(tr.children).map((c) => {
      const t = c.textContent.trim();
      return i === 0 ? { v: t, s: 'head' } : toCell(t);
    }));
    const bytes = FP.xlsx.write([{ name: sheetName || filename.replace(/\.[a-z]+$/i, ''), rows, freeze: true }]);
    FP.downloadBytes(filename.replace(/\.[a-z]+$/i, '') + '.xlsx', bytes, XLSX_MIME);
  }

  function exportButton(getTable, filename) {
    return h('button', { class: 'btn', type: 'button', onclick: () => exportTable(getTable(), filename) }, 'Export Excel');
  }

  /* Colour class for a variance: green when favourable, red when not. Cost lines invert the sign. */
  function varClass(abs, cost, eps = 0.5) {
    if (abs == null || Math.abs(abs) < eps) return '';
    return (abs > 0) !== !!cost ? 'pos' : 'neg';
  }

  function fmtValue(kind, v) {
    if (v == null) return '–';
    if (kind === 'ratio') return FP.fmt.pct(v);
    if (kind === 'int') return FP.fmt.int(v);
    if (kind === 'price') return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return FP.fmt.money(v);
  }

  function fmtDelta(kind, v) {
    if (v == null) return '–';
    if (kind === 'ratio') return FP.fmt.pts(v);
    if (kind === 'int') return FP.fmt.signedInt(v);
    if (kind === 'price') return (v > 0 ? '+' : '') + fmtValue('price', v);
    return FP.fmt.signedMoney(v);
  }

  const epsFor = (kind) => (kind === 'ratio' ? 0.0005 : kind === 'price' ? 0.005 : kind === 'int' ? 0.5 : 5000);

  /*
   * Scenario comparison table. rows: [{ label, get(scn) -> number|null, kind, cost, bold, indent, section }]
   * Variances are the primary scenario against Plan and Last Year.
   */
  function compareTable(rows, primary, opts = {}) {
    const scn = FP.SCENARIO_ORDER;
    const head = h('tr', null,
      h('th', { class: 'l' }, opts.firstCol || ''),
      scn.map((s) => h('th', { class: s === primary ? 'col-primary' : '' }, s === 'ACT' && opts.actLabel ? opts.actLabel : FP.SCENARIOS[s].label)),
      h('th', { class: 'gap' }, `${FP.SCENARIOS[primary].label} vs Plan`), h('th', null, '%'),
      h('th', { class: 'gap' }, `${FP.SCENARIOS[primary].label} vs LY`), h('th', null, '%'));

    const body = rows.map((r) => {
      if (r.section) return h('tr', { class: 'section' }, h('td', { colspan: 10 }, r.section));
      const vals = {};
      scn.forEach((s) => { vals[s] = r.get(s); });
      const vp = FP.calc.variance(r.kind, vals[primary], vals.PLAN);
      const vl = FP.calc.variance(r.kind, vals[primary], vals.LY);
      const eps = epsFor(r.kind);
      const pctCell = (v) => (r.kind === 'ratio' ? h('td', { class: 'num' }) : h('td', { class: `num ${varClass(v.abs, r.cost, eps)}` }, v.pct == null && v.abs != null ? 'n/a' : FP.fmt.signedPct(v.pct)));
      return h('tr', { class: r.bold ? 'tot' : '' },
        h('td', { class: `l ${r.indent ? 'indent' : ''}` }, r.label),
        scn.map((s) => h('td', { class: `num ${s === primary ? 'col-primary' : ''}` }, fmtValue(r.kind, vals[s]))),
        h('td', { class: `num gap ${varClass(vp.abs, r.cost, eps)}` }, fmtDelta(r.kind, vp.abs)), pctCell(vp),
        h('td', { class: `num gap ${varClass(vl.abs, r.cost, eps)}` }, fmtDelta(r.kind, vl.abs)), pctCell(vl));
    });
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl compare' }, h('thead', null, head), h('tbody', null, body)));
  }

  return { seg, select, field, card, empty, toast, drawer, closeDrawer, exportTable, exportButton, varClass, fmtValue, fmtDelta, compareTable };
})();
