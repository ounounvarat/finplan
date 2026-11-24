/* Variance bridge: why gross margin differs between two scenarios (volume, mix, price, cost). */
FP.views = FP.views || {};

FP.views.bridge = (function () {
  const h = FP.h, U = FP.ui, C = FP.calc;
  const st = { from: 'PLAN', to: null, dim: 'p', sort: 'total' };
  const DIMS = [
    { value: 'p', label: 'Product' }, { value: 'cat', label: 'Category' },
    { value: 'ch', label: 'Channel' }, { value: 'rg', label: 'Region' },
  ];
  const EFFECTS = [
    { id: 'vol', label: 'Volume' }, { id: 'mix', label: 'Mix' }, { id: 'price', label: 'Price' }, { id: 'cost', label: 'Cost' },
  ];

  function explain(b, from, to) {
    const t = b.totals, f = FP.SCENARIOS[from].label, o = FP.SCENARIOS[to].label;
    const dir = (v, up, down) => (v >= 0 ? up : down);
    const uPct = t.ub ? (t.uc - t.ub) / t.ub : null;
    const lines = [];
    lines.push(`Volume: ${o} sold ${uPct == null ? 'units' : `${FP.fmt.pct(Math.abs(uPct))} ${dir(uPct, 'more', 'fewer')} units`} than ${f}, worth ${FP.fmt.signedMoney(t.vol)}.`);
    lines.push(`Mix: the sales mix moved ${dir(t.mix, 'towards higher-margin', 'towards lower-margin')} items, worth ${FP.fmt.signedMoney(t.mix)}.`);
    lines.push(`Price: selling prices were ${dir(t.price, 'higher', 'lower')} per unit than ${f}, worth ${FP.fmt.signedMoney(t.price)}.`);
    lines.push(`Cost: unit costs were ${dir(t.cost, 'lower', 'higher')} than ${f}, worth ${FP.fmt.signedMoney(t.cost)}.`);
    return lines;
  }

  function render(root) {
    const c = FP.ctx();
    if (FP.data.empty) { root.append(U.empty('No data loaded yet.', h('a', { class: 'btn primary', href: '#/data' }, 'Import data'))); return; }
    if (!st.to) st.to = c.primary;
    if (st.to === st.from) st.from = st.to === 'PLAN' ? 'LY' : 'PLAN';
    const from = st.from, to = st.to;
    const fl = FP.SCENARIOS[from].label, tl = FP.SCENARIOS[to].label;

    const scnOpts = FP.SCENARIO_ORDER.map((s) => ({ value: s, label: FP.SCENARIOS[s].label }));
    const controls = [
      U.field('From (base)', U.select(scnOpts, from, (v) => { st.from = v; FP.app.render(); }, 'Base scenario')),
      U.field('To (compare)', U.select(scnOpts, to, (v) => { st.to = v; FP.app.render(); }, 'Comparison scenario')),
      U.field('Analyse mix by', U.select(DIMS, st.dim, (v) => { st.dim = v; FP.app.render(); }, 'Mix dimension')),
    ];
    root.append(h('div', { class: 'card', style: { display: 'flex', gap: '16px', flexWrap: 'wrap' } }, controls));

    const base = C.agg(from, c.months, c.filters, st.dim), comp = C.agg(to, c.months, c.filters, st.dim);
    const br = C.bridge(base, comp);
    const t = br.totals;
    const nameOf = (k) => (st.dim === 'p' ? FP.data.names[k] || k : k);

    const delta = t.gmComp - t.gmBase;
    root.append(h('div', { class: 'kpis' },
      [[`${fl} gross margin`, FP.fmt.money(t.gmBase), null], [`${tl} gross margin`, FP.fmt.money(t.gmComp), null],
        ['Change', FP.fmt.signedMoney(delta), U.varClass(delta)], ['Change %', t.gmBase ? FP.fmt.signedPct(delta / Math.abs(t.gmBase)) : 'n/a', U.varClass(delta)]]
        .map(([l, v, cls]) => h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, l), h('div', { class: `val ${cls || ''}` }, v)))));

    const wf = h('div', { class: 'chart-host' });
    const how = h('details', { class: 'how' }, h('summary', null, 'How to read this'),
      h('ul', null, explain(br, from, to).map((l) => h('li', null, l)), h('li', null, 'The four effects add up exactly to the change in gross margin. The chart axis is cut off below zero so that small effects stay visible.')));
    root.append(U.card(`Gross margin bridge: ${fl} → ${tl} — ${c.label}`, [wf, how], null, { sub: `${FP.fmt.unitLabel()} · mix measured across ${DIMS.find((d) => d.value === st.dim).label.toLowerCase()}` }));

    const sortKey = st.sort;
    const items = br.items.slice().sort((a, b) => (sortKey === 'name' ? nameOf(a.key).localeCompare(nameOf(b.key)) : Math.abs(b[sortKey]) - Math.abs(a[sortKey])));
    const th = (id, label, l) => h('th', { class: `sortable ${l ? 'l' : ''}`, onclick: () => { st.sort = id; FP.app.render(); } }, label, sortKey === id ? ' ▼' : '');
    const money = (v) => h('td', { class: `num ${U.varClass(v)}` }, FP.fmt.signedMoney(v));
    const table = h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, th('name', DIMS.find((d) => d.value === st.dim).label, true), h('th', null, `Units ${fl}`), h('th', null, `Units ${tl}`),
        h('th', null, `GM ${fl}`), h('th', null, `GM ${tl}`), EFFECTS.map((e) => th(e.id, e.label)), th('total', 'Total change'))),
      h('tbody', null, items.map((i) => h('tr', { class: st.dim === 'p' ? 'click' : '', onclick: st.dim === 'p' ? () => FP.views.products.open(i.key, c) : null },
        h('td', { class: 'l' }, nameOf(i.key)), h('td', { class: 'num' }, FP.fmt.int(i.ub)), h('td', { class: 'num' }, FP.fmt.int(i.uc)),
        h('td', { class: 'num' }, FP.fmt.money(i.gmb)), h('td', { class: 'num' }, FP.fmt.money(i.gmc)),
        EFFECTS.map((e) => money(i[e.id])), money(i.total)))),
      h('tfoot', null, h('tr', { class: 'tot' }, h('td', { class: 'l' }, 'Total'), h('td', { class: 'num' }, FP.fmt.int(t.ub)), h('td', { class: 'num' }, FP.fmt.int(t.uc)),
        h('td', { class: 'num' }, FP.fmt.money(t.gmBase)), h('td', { class: 'num' }, FP.fmt.money(t.gmComp)),
        EFFECTS.map((e) => money(t[e.id])), money(delta))));
    root.append(U.card('Where the change comes from', h('div', { class: 'tbl-wrap', style: { maxHeight: '60vh' } }, table),
      U.exportButton(() => table, `bridge-${from}-to-${to}.csv`), { sub: 'Sorted by size of effect · click a column heading to re-sort' }));

    FP.charts.waterfall(wf, [
      { label: fl, value: t.gmBase, total: true }, { label: 'Volume', value: t.vol }, { label: 'Mix', value: t.mix },
      { label: 'Price', value: t.price }, { label: 'Cost', value: t.cost }, { label: tl, value: t.gmComp, total: true },
    ]);
  }

  return { title: 'Variance Bridge', filterBar: 'full', render };
})();
