/* Product item analysis: Actual / Plan / Estimate / LY by product, grouped by category, with drill-down. */
FP.views = FP.views || {};

FP.views.products = (function () {
  const h = FP.h, U = FP.ui, C = FP.calc;
  const st = { metric: 'rev', sort: 'primary', dir: -1, collapsed: {}, query: '' };

  const COLS = [
    { id: 'ACT',   label: (c) => (c.mode === 'FY' ? 'Actual (to date)' : 'Actual') },
    { id: 'PLAN',  label: () => 'Plan' },
    { id: 'EST',   label: () => 'Estimate' },
    { id: 'LY',    label: () => 'Last Year' },
    { id: 'dPlan', label: (c) => `${FP.SCENARIOS[c.primary].label} vs Plan`, gap: true },
    { id: 'pPlan', label: () => '%' },
    { id: 'dLY',   label: (c) => `${FP.SCENARIOS[c.primary].label} vs LY`, gap: true },
    { id: 'pLY',   label: () => '%' },
  ];

  /* Value of a sort/display column for one item {vals:{ACT,PLAN,EST,LY}} given the metric and primary scenario. */
  function colValue(item, col, metric, primary) {
    const v = item.vals;
    if (FP.SCENARIOS[col]) return v[col];
    const base = col.endsWith('Plan') ? v.PLAN : v.LY;
    const d = C.variance(metric.kind, v[primary], base);
    return col.startsWith('d') ? d.abs : d.pct;
  }

  function makeItem(id, name, cat, aggs, metric) {
    const vals = {};
    FP.SCENARIO_ORDER.forEach((s) => {
      const a = aggs[s].get(id);
      vals[s] = metric.get(a || C.ZERO);
    });
    return { id, name, cat, vals };
  }

  function cell(item, col, c, metric) {
    const v = colValue(item, col.id, metric, c.primary);
    const isScn = !!FP.SCENARIOS[col.id];
    if (isScn) return h('td', { class: `num ${col.id === c.primary ? 'col-primary' : ''}` }, U.fmtValue(metric.kind, v));
    const isPct = col.id.startsWith('p');
    if (metric.kind === 'ratio' && isPct) return h('td', { class: 'num' });
    const base = col.id.endsWith('Plan') ? 'PLAN' : 'LY';
    const abs = C.variance(metric.kind, item.vals[c.primary], item.vals[base]).abs;
    const eps = metric.kind === 'ratio' ? 0.0005 : metric.kind === 'price' ? 0.005 : metric.kind === 'int' ? 0.5 : 5000;
    const cls = U.varClass(abs, false, eps);
    const text = isPct ? (v == null ? (abs == null ? '–' : 'n/a') : FP.fmt.signedPct(v)) : U.fmtDelta(metric.kind, v);
    return h('td', { class: `num ${col.gap ? 'gap' : ''} ${cls}` }, text);
  }

  function openDetail(id, c) {
    const metric = FP.METRICS.rev;
    const name = FP.data.names[id];
    const pr = FP.data.products.find((x) => x.id === id);
    const f = Object.assign({}, c.filters, { product: id });
    const body = h('div', { class: 'drawer-body-inner', style: { display: 'grid', gap: '16px' } });

    // KPI comparison table
    const T = {};
    FP.SCENARIO_ORDER.forEach((s) => { T[s] = C.total(s, c.months, f); });
    const gm = (s) => T[s].rev - T[s].cogs;
    const rows = [
      { label: 'Units', kind: 'int', get: (s) => T[s].u },
      { label: 'Average price (THB)', kind: 'price', get: (s) => (T[s].u ? T[s].rev / T[s].u : null) },
      { label: 'Revenue', kind: 'money', bold: true, get: (s) => T[s].rev },
      { label: 'Unit cost (THB)', kind: 'price', cost: true, get: (s) => (T[s].u ? T[s].cogs / T[s].u : null) },
      { label: 'Gross margin', kind: 'money', bold: true, get: (s) => gm(s) },
      { label: 'Gross margin %', kind: 'ratio', get: (s) => (T[s].rev ? gm(s) / T[s].rev : null) },
    ];
    body.append(U.card(`Scenario comparison — ${c.label}`, U.compareTable(rows, c.primary, { firstCol: FP.fmt.unitLabel() })));

    // monthly trend
    const host = h('div', { class: 'chart-host' });
    body.append(U.card('Monthly revenue', host, null, { sub: FP.fmt.unitLabel() }));

    // channel table and bridge vs plan
    const chAgg = {};
    ['ACT', 'PLAN', 'EST', 'LY'].forEach((s) => { chAgg[s] = C.agg(s, c.months, f, 'ch'); });
    const chTable = h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Channel'), [FP.SCENARIOS[c.primary].label, 'Plan', 'Last Year'].map((t) => h('th', null, t)), h('th', null, 'vs Plan %'), h('th', null, 'GM % (primary)'))),
      h('tbody', null, Array.from(new Set([...chAgg[c.primary].keys(), ...chAgg.PLAN.keys()])).map((k) => {
        const a = chAgg[c.primary].get(k) || C.ZERO, p = chAgg.PLAN.get(k) || C.ZERO, l = chAgg.LY.get(k) || C.ZERO;
        const d = C.variance('money', a.rev, p.rev);
        return h('tr', null, h('td', { class: 'l' }, k), h('td', { class: 'num' }, FP.fmt.money(a.rev)), h('td', { class: 'num' }, FP.fmt.money(p.rev)),
          h('td', { class: 'num' }, FP.fmt.money(l.rev)), h('td', { class: `num ${U.varClass(d.abs)}` }, FP.fmt.signedPct(d.pct)),
          h('td', { class: 'num' }, FP.fmt.pct(a.rev ? (a.rev - a.cogs) / a.rev : null)));
      })));
    body.append(U.card('By channel', h('div', { class: 'tbl-wrap' }, chTable)));

    const br = C.bridge(C.agg('PLAN', c.months, f, 'ch'), C.agg(c.primary, c.months, f, 'ch')).totals;
    const wfHost = h('div', { class: 'chart-host' });
    body.append(U.card(`Gross margin bridge: Plan → ${FP.SCENARIOS[c.primary].label}`, wfHost, null, { sub: 'Mix is measured across channels' }));

    U.drawer(name, `${id} · ${pr ? pr.cat : ''} · ${c.label}`, body);
    const m = {};
    FP.SCENARIO_ORDER.forEach((s) => { m[s] = C.monthly(s, f); });
    const S = FP.store.settings;
    FP.charts.line(host, {
      series: FP.SCENARIO_ORDER.map((s) => ({
        label: FP.SCENARIOS[s].label, color: FP.SCENARIOS[s].color, dash: s === 'EST' || s === 'PLAN',
        values: Array.from({ length: 12 }, (_, i) => {
          if ((s === 'ACT' && i + 1 > S.cutoff) || (s === 'EST' && i + 1 < S.cutoff)) return null;
          return m[s][i + 1].rev || null;
        }),
      })),
      labels: Array.from({ length: 12 }, (_, i) => C.monthLabel(i + 1, true)),
      marker: { index: S.cutoff - 1, label: `Actuals to ${C.monthLabel(S.cutoff, true)}` },
    });
    FP.charts.waterfall(wfHost, [
      { label: 'Plan', value: br.gmBase, total: true }, { label: 'Volume', value: br.vol }, { label: 'Mix', value: br.mix },
      { label: 'Price', value: br.price }, { label: 'Cost', value: br.cost }, { label: FP.SCENARIOS[c.primary].label, value: br.gmComp, total: true },
    ]);
  }

  function render(root) {
    const c = FP.ctx();
    if (FP.data.empty) { root.append(U.empty('No data loaded yet.', h('a', { class: 'btn primary', href: '#/data' }, 'Import data'))); return; }
    const metric = FP.METRICS[st.metric];

    const byP = {}, byC = {};
    FP.SCENARIO_ORDER.forEach((s) => { byP[s] = C.agg(s, c.months, c.filters, 'p'); byC[s] = C.agg(s, c.months, c.filters, 'cat'); });
    const trend = C.monthlyBy('EST', c.filters, 'p'); // estimate = actual for closed periods
    const S = FP.store.settings;

    const items = FP.data.products
      .filter((pr) => FP.SCENARIO_ORDER.some((s) => byP[s].has(pr.id)))
      .map((pr) => makeItem(pr.id, pr.name, pr.cat, byP, metric));

    const sortCol = st.sort === 'primary' ? c.primary : st.sort;
    const sortVal = (it) => (sortCol === 'name' ? it.name : colValue(it, sortCol, metric, c.primary));
    const cmp = (a, b) => {
      const x = sortVal(a), y = sortVal(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * st.dir * (sortCol === 'name' ? -1 : 1);
    };

    const cats = Array.from(new Set(items.map((i) => i.cat)));
    const catItems = cats.map((cat) => ({ cat, item: makeItem(cat, cat, cat, byC, metric), kids: items.filter((i) => i.cat === cat).sort(cmp) }))
      .sort((a, b) => cmp(a.item, b.item));

    const sortHead = (id, label, extra = {}) => h('th', {
      class: `sortable ${extra.l ? 'l' : ''} ${extra.gap ? 'gap' : ''} ${id === c.primary ? 'col-primary' : ''}`,
      onclick: () => { st.dir = sortCol === id ? -st.dir : -1; st.sort = id; FP.app.render(); },
    }, label, sortCol === id ? (st.dir < 0 ? ' ▼' : ' ▲') : '');

    const head = h('tr', null, sortHead('name', 'Product', { l: true }), COLS.map((col) => sortHead(col.id, col.label(c), { gap: col.gap })), h('th', null, 'Trend'));

    const trendOf = (id) => {
      const m = trend.get(id);
      return m ? FP.charts.spark(Array.from({ length: 12 }, (_, i) => metric.get(m[i + 1])), S.cutoff) : h('span');
    };

    const body = [];
    catItems.forEach(({ cat, item, kids }) => {
      const collapsed = !!st.collapsed[cat];
      body.push(h('tr', { class: `grp ${collapsed ? 'collapsed' : ''}`, onclick: () => { st.collapsed[cat] = !collapsed; FP.app.render(); }, style: { cursor: 'pointer' } },
        h('td', { class: 'l' }, h('span', { class: 'caret' }, '▾'), `${cat} (${kids.length})`),
        COLS.map((col) => cell(item, col, c, metric)), h('td')));
      if (!collapsed) {
        kids.forEach((it) => body.push(h('tr', { class: 'click', 'data-name': `${it.id} ${it.name}`.toLowerCase(), onclick: () => openDetail(it.id, c) },
          h('td', { class: 'l' }, h('span', { class: 'pid' }, it.id), it.name),
          COLS.map((col) => cell(it, col, c, metric)), h('td', null, trendOf(it.id)))));
      }
    });

    const grand = makeItem('ALL', 'Total', '', (() => {
      const o = {};
      FP.SCENARIO_ORDER.forEach((s) => { o[s] = C.agg(s, c.months, c.filters); });
      return o;
    })(), metric);
    const tfoot = h('tr', { class: 'tot' }, h('td', { class: 'l' }, 'Total'), COLS.map((col) => cell(grand, col, c, metric)), h('td'));
    const table = h('table', { class: 'tbl' }, h('thead', null, head), h('tbody', { id: 'prod-body' }, body), h('tfoot', null, tfoot));

    const search = h('input', {
      type: 'search', placeholder: 'Search product…', 'aria-label': 'Search product', value: st.query,
      oninput: (e) => {
        st.query = e.target.value.toLowerCase().trim();
        table.querySelectorAll('tbody tr.click').forEach((tr) => { tr.hidden = !!st.query && !tr.dataset.name.includes(st.query); });
      },
    });
    const metricCtl = U.select(Object.entries(FP.METRICS).map(([value, m]) => ({ value, label: m.label })), st.metric, (v) => { st.metric = v; FP.app.render(); }, 'Measure');

    root.append(U.card(`Product performance — ${c.label}`,
      [h('div', { class: 'tbl-wrap', style: { maxHeight: '70vh' } }, table),
        h('p', { class: 'note' }, 'Click a product for its monthly trend, channel split and price / volume / mix bridge. Green = favourable to the primary scenario; dashed trend = estimate.')],
      [U.field('Measure', metricCtl), search, U.exportButton(() => table, `products-${st.metric}-${c.label.replace(/\s+/g, '-')}.csv`)],
      { sub: `${metric.label}${metric.kind === 'money' ? ` · ${FP.fmt.unitLabel()}` : ''} · highlighted column = ${FP.SCENARIOS[c.primary].label}` }));
    if (st.query) search.dispatchEvent(new Event('input'));
  }

  return { title: 'Products', filterBar: 'full', render, open: openDetail };
})();
