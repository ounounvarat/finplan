/* Company P&L: scenario comparison for the selected period and a month-by-month statement for one scenario. */
FP.views = FP.views || {};

FP.views.pnl = (function () {
  const h = FP.h, U = FP.ui, C = FP.calc;
  const st = { scn: 'ACT' };

  /* Everything the statement needs for one scenario over a set of periods. */
  function statement(scn, months) {
    const t = C.total(scn, months, {});
    const o = C.opex(scn, months);
    const gm = t.rev - t.cogs;
    return { u: t.u, rev: t.rev, cogs: t.cogs, gm, gmp: t.rev ? gm / t.rev : null, opex: o.byLine, opexTotal: o.total,
      op: gm - o.total, opp: t.rev ? (gm - o.total) / t.rev : null, empty: !t.u && !t.rev };
  }

  /* Row definitions shared by both tables; get(x) reads a statement. */
  function lines() {
    return [
      { label: 'Revenue', kind: 'money', bold: true, get: (x) => x.rev },
      { label: 'Cost of goods sold', kind: 'money', cost: true, get: (x) => x.cogs },
      { label: 'Gross margin', kind: 'money', bold: true, get: (x) => x.gm },
      { label: 'Gross margin %', kind: 'ratio', get: (x) => x.gmp },
      { section: 'Operating expenses' },
      ...FP.OPEX_LINES.map((l) => ({ label: l.label, kind: 'money', cost: true, indent: true, get: (x) => x.opex[l.key] })),
      { label: 'Total operating expenses', kind: 'money', cost: true, bold: true, get: (x) => x.opexTotal },
      { label: 'Operating profit', kind: 'money', bold: true, get: (x) => x.op },
      { label: 'Operating margin %', kind: 'ratio', get: (x) => x.opp },
    ];
  }

  function monthlyTable(scn) {
    const S = FP.store.settings;
    const cols = Array.from({ length: 12 }, (_, i) => i + 1);
    const data = cols.map((m) => statement(scn, [m]));
    const fy = statement(scn, cols);
    const head = h('tr', null, h('th', { class: 'l' }, FP.fmt.unitLabel()),
      cols.map((m) => h('th', { class: scn === 'ACT' && m > S.cutoff ? 'muted' : '' }, C.monthLabel(m, true))), h('th', { class: 'gap' }, scn === 'ACT' ? 'To date' : 'Full year'));
    const body = lines().map((r) => {
      if (r.section) return h('tr', { class: 'section' }, h('td', { colspan: 14 }, r.section));
      const show = (x, blank) => h('td', { class: 'num' }, blank ? '–' : U.fmtValue(r.kind, r.get(x)));
      return h('tr', { class: r.bold ? 'tot' : '' }, h('td', { class: `l ${r.indent ? 'indent' : ''}` }, r.label),
        data.map((x) => show(x, x.empty)), h('td', { class: 'num gap' }, U.fmtValue(r.kind, r.get(fy))));
    });
    return h('table', { class: 'tbl sticky1' }, h('thead', null, head), h('tbody', null, body));
  }

  function render(root) {
    const c = FP.ctx(), p = c.primary;
    if (FP.data.empty) { root.append(U.empty('No data loaded yet.', h('a', { class: 'btn primary', href: '#/data' }, 'Import data'))); return; }

    const X = {};
    FP.SCENARIO_ORDER.forEach((s) => { X[s] = statement(s, c.months); });
    const rows = lines().map((r) => (r.section ? r : Object.assign({}, r, { get: (s) => r.get(X[s]) })));
    const tbl = U.compareTable(rows, p, { firstCol: FP.fmt.unitLabel(), actLabel: c.mode === 'FY' ? 'Actual (to date)' : null });
    const warn = Object.values(FP.data.sources).some((v) => v === 'imported' || v === 'derived')
      ? h('p', { class: 'note warn' }, 'Operating expense lines are demo values: opex import is not part of this version. Revenue and cost of goods come from your imported data.') : null;
    root.append(U.card(`Profit & loss — ${c.label}`, [tbl, warn, FP.state.filters.category || FP.state.filters.channel || FP.state.filters.region
      ? h('p', { class: 'note' }, 'The P&L always shows the whole company; product filters are ignored here.') : null],
    U.exportButton(() => tbl.querySelector('table'), `pnl-${c.label.replace(/\s+/g, '-')}.csv`)));

    const monthly = monthlyTable(st.scn);
    const ctl = U.seg(FP.SCENARIO_ORDER.map((s) => ({ value: s, label: FP.SCENARIOS[s].label })), st.scn, (v) => { st.scn = v; FP.app.render(); }, 'Scenario');
    root.append(U.card('Month by month', h('div', { class: 'tbl-wrap' }, monthly),
      [ctl, U.exportButton(() => monthly, `pnl-monthly-${st.scn}.csv`)],
      { sub: `${FP.SCENARIOS[st.scn].label} · ${FP.fmt.unitLabel()}${st.scn === 'ACT' ? ' · actuals exist up to the last closed period' : ''}` }));
  }

  return { title: 'Profit & Loss', filterBar: 'period', render };
})();
