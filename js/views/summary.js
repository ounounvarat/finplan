/* Executive summary: KPI cards, scenario comparison, monthly trend, top movers, written insights. */
FP.views = FP.views || {};

FP.views.summary = (function () {
  const h = FP.h, U = FP.ui, C = FP.calc;
  const st = { trend: 'rev', basis: 'PLAN', metric: 'gm' };

  function totals(c) {
    const tot = {}, ox = {};
    FP.SCENARIO_ORDER.forEach((s) => {
      tot[s] = C.total(s, c.months, c.filters);
      ox[s] = C.opex(s, c.months);
    });
    const gm = (s) => tot[s].rev - tot[s].cogs;
    const op = (s) => (c.filtered ? null : gm(s) - ox[s].total);
    return { tot, ox, gm, op };
  }

  function kpiCard(c, k) {
    const p = c.primary;
    const v = k.get(p);
    const row = (label, base) => {
      const d = C.variance(k.kind, v, k.get(base));
      const cls = U.varClass(d.abs, false, k.kind === 'ratio' ? 0.0005 : k.kind === 'int' ? 0.5 : 5000);
      const text = k.kind === 'ratio' ? FP.fmt.pts(d.abs) : `${U.fmtDelta(k.kind, d.abs)}  ·  ${d.pct == null ? 'n/a' : FP.fmt.signedPct(d.pct)}`;
      return h('div', { class: 'cmp' }, h('span', null, label), h('span', { class: cls }, d.abs == null ? '–' : text));
    };
    return h('div', { class: 'kpi' },
      h('div', { class: 'lbl' }, k.label),
      h('div', { class: 'val' }, U.fmtValue(k.kind, v), k.kind === 'money' && h('small', null, FP.fmt.unitLabel().replace('THB ', ''))),
      v == null ? h('div', { class: 'cmp' }, h('span', null, 'Company-wide measure; clear filters')) : [row('vs Plan', 'PLAN'), row('vs Last Year', 'LY')]);
  }

  function insights(c, T) {
    const p = c.primary, P = T.tot[p], out = [];
    const rel = (v, base) => (v == null || base == null || !base ? null : (v - base) / Math.abs(base));
    const word = (r) => `${FP.fmt.pct(Math.abs(r))} ${r >= 0 ? 'above' : 'below'}`;

    const rp = rel(P.rev, T.tot.PLAN.rev), rl = rel(P.rev, T.tot.LY.rev);
    if (rp != null) {
      out.push(`${FP.SCENARIOS[p].label} revenue for ${c.label} is ${FP.fmt.amount(P.rev)}, ${word(rp)} Plan${rl != null ? ` and ${word(rl)} last year` : ''}.`);
    }
    const gmp = (s) => (T.tot[s].rev ? T.gm(s) / T.tot[s].rev : null);
    if (gmp(p) != null && gmp('PLAN') != null) {
      const d = gmp(p) - gmp('PLAN');
      const dl = gmp('LY') == null ? null : gmp(p) - gmp('LY');
      out.push(`Gross margin is ${FP.fmt.pct(gmp(p))}, ${FP.fmt.ptsPlain(d)} ${d >= 0 ? 'above' : 'below'} Plan${dl != null ? ` and ${FP.fmt.ptsPlain(dl)} ${dl >= 0 ? 'above' : 'below'} last year` : ''}.`);
    }

    const a = C.agg(p, c.months, c.filters, 'p'), b = C.agg('PLAN', c.months, c.filters, 'p');
    const deltas = FP.data.products.map((pr) => {
      const x = a.get(pr.id) || C.ZERO, y = b.get(pr.id) || C.ZERO;
      return { name: pr.name, d: (x.rev - x.cogs) - (y.rev - y.cogs) };
    }).sort((m, n) => n.d - m.d);
    if (deltas.length > 1) {
      const top = deltas[0], low = deltas[deltas.length - 1];
      const parts = [];
      if (top.d > 0) parts.push(`biggest gross-margin gain vs Plan is ${top.name} (${FP.fmt.amount(top.d)} ahead)`);
      if (low.d < 0) parts.push(`biggest shortfall is ${low.name} (${FP.fmt.amount(-low.d)} behind)`);
      if (parts.length) out.push(`${parts.join('; ')}.`.replace(/^./, (ch) => ch.toUpperCase()));
    }

    if (!c.filtered) {
      const opP = T.op(p), opPlan = T.op('PLAN');
      if (opP != null && opPlan != null) {
        out.push(`Operating profit is ${FP.fmt.amount(opP)} (${FP.fmt.pct(P.rev ? opP / P.rev : null)} of revenue), ${FP.fmt.amount(Math.abs(opP - opPlan))} ${opP >= opPlan ? 'ahead of' : 'behind'} Plan.`);
      }
    }
    if (c.mode === 'FY') {
      out.push(`The estimate is actuals through ${C.monthLabel(FP.store.settings.cutoff)} plus Plan for the remaining periods, adjusted by each product's recent run-rate.`);
    }
    return out;
  }

  function trendChart(c, host) {
    const S = FP.store.settings;
    const get = { rev: (a) => a.rev, gm: (a) => a.rev - a.cogs, u: (a) => a.u }[st.trend];
    const series = FP.SCENARIO_ORDER.map((s) => {
      const m = C.monthly(s, c.filters);
      const values = Array.from({ length: 12 }, (_, i) => {
        const a = m[i + 1];
        if (s === 'ACT' && i + 1 > S.cutoff) return null;
        if (s === 'EST' && i + 1 < S.cutoff) return null;
        return a.u || a.rev ? get(a) : null;
      });
      return { label: FP.SCENARIOS[s].label, color: FP.SCENARIOS[s].color, dash: s === 'EST' || s === 'PLAN', values };
    });
    FP.charts.line(host, {
      series,
      labels: Array.from({ length: 12 }, (_, i) => C.monthLabel(i + 1, true)),
      fmt: st.trend === 'u' ? FP.fmt.int : (v) => FP.fmt.money(v),
      axisFmt: st.trend === 'u' ? (v) => FP.fmt.int(v) : null,
      marker: { index: S.cutoff - 1, label: `Actuals to ${C.monthLabel(S.cutoff, true)}` },
      title: 'Monthly trend by scenario',
    });
  }

  function movers(c) {
    const val = (a) => (st.metric === 'rev' ? a.rev : a.rev - a.cogs);
    const a = C.agg(c.primary, c.months, c.filters, 'p'), b = C.agg(st.basis, c.months, c.filters, 'p');
    const all = FP.data.products.map((pr) => ({ name: pr.name, d: val(a.get(pr.id) || C.ZERO) - val(b.get(pr.id) || C.ZERO) }));
    const up = all.filter((x) => x.d > 0).sort((m, n) => n.d - m.d).slice(0, 5);
    const down = all.filter((x) => x.d < 0).sort((m, n) => m.d - n.d).slice(0, 5);
    const rows = up.concat(down);
    if (!rows.length) return U.empty('No differences to show');
    const max = Math.max(...rows.map((r) => Math.abs(r.d)));
    return h('div', { class: 'movers' }, rows.map((r) => h('div', { class: 'mover' },
      h('span', { class: 'nm', title: r.name }, r.name),
      h('div', { class: 'track' }, h('div', { class: `bar ${r.d >= 0 ? 'up' : 'down'}`, style: { width: `${(Math.abs(r.d) / max) * 50}%` } })),
      h('span', { class: `v ${r.d >= 0 ? 'pos' : 'neg'}` }, FP.fmt.signedMoney(r.d)))));
  }

  function render(root) {
    const c = FP.ctx(), T = totals(c), p = c.primary;
    if (FP.data.empty) {
      root.append(U.empty('No data loaded yet.', h('a', { class: 'btn primary', href: '#/data' }, 'Import data')));
      return;
    }

    const kpis = [
      { label: 'Revenue', kind: 'money', get: (s) => T.tot[s].rev },
      { label: 'Gross margin', kind: 'money', get: (s) => T.gm(s) },
      { label: 'GM %', kind: 'ratio', get: (s) => (T.tot[s].rev ? T.gm(s) / T.tot[s].rev : null) },
      { label: 'Operating profit', kind: 'money', get: (s) => T.op(s) },
      { label: 'Units sold', kind: 'int', get: (s) => T.tot[s].u },
    ];
    root.append(h('div', { class: 'kpis' }, kpis.map((k) => kpiCard(c, k))));

    root.append(U.card('What stands out', h('ul', { class: 'insights' }, insights(c, T).map((t) => h('li', null, t))), null,
      { sub: `${c.label} · ${FP.SCENARIOS[p].label} compared with Plan and Last Year` }));

    const rows = [
      { label: 'Units sold', kind: 'int', get: (s) => T.tot[s].u },
      { label: 'Revenue', kind: 'money', get: (s) => T.tot[s].rev, bold: true },
      { label: 'Cost of goods sold', kind: 'money', cost: true, get: (s) => T.tot[s].cogs },
      { label: 'Gross margin', kind: 'money', get: (s) => T.gm(s), bold: true },
      { label: 'Gross margin %', kind: 'ratio', get: (s) => (T.tot[s].rev ? T.gm(s) / T.tot[s].rev : null) },
      { label: 'Operating expenses', kind: 'money', cost: true, get: (s) => (c.filtered ? null : T.ox[s].total) },
      { label: 'Operating profit', kind: 'money', bold: true, get: (s) => T.op(s) },
      { label: 'Operating margin %', kind: 'ratio', get: (s) => (c.filtered || !T.tot[s].rev ? null : T.op(s) / T.tot[s].rev) },
    ];
    const tbl = U.compareTable(rows, p, { firstCol: unitHeader(), actLabel: c.mode === 'FY' ? 'Actual (to date)' : null });
    root.append(U.card(`Scenario comparison — ${c.label}`, [tbl, c.filtered && h('p', { class: 'note' }, 'Operating expenses are company-wide, so profit lines are hidden while a category, channel or region filter is on.')],
      U.exportButton(() => tbl.querySelector('table'), `summary-${c.label.replace(/\s+/g, '-')}.csv`)));

    const trendHost = h('div', { class: 'chart-host' });
    const legend = h('div', { class: 'legend' }, FP.SCENARIO_ORDER.map((s) =>
      h('span', null, h('i', { class: s === 'EST' || s === 'PLAN' ? 'dash' : '', style: { borderColor: FP.SCENARIOS[s].color } }), FP.SCENARIOS[s].label)));
    const trendCtl = U.seg([{ value: 'rev', label: 'Revenue' }, { value: 'gm', label: 'Gross margin' }, { value: 'u', label: 'Units' }], st.trend,
      (v) => { st.trend = v; FP.app.render(); }, 'Trend measure');
    const moverCtl = [
      U.seg([{ value: 'PLAN', label: 'vs Plan' }, { value: 'LY', label: 'vs Last Year' }], st.basis, (v) => { st.basis = v; FP.app.render(); }, 'Compare against'),
      U.seg([{ value: 'gm', label: 'Gross margin' }, { value: 'rev', label: 'Revenue' }], st.metric, (v) => { st.metric = v; FP.app.render(); }, 'Measure'),
    ];
    root.append(h('div', { class: 'grid-2' },
      U.card('Monthly trend', [legend, trendHost], trendCtl, { sub: `${FP.fmt.unitLabel()}${c.filtered ? ' · filtered' : ''}` }),
      U.card('Top movers by product', movers(c), moverCtl, { sub: `${FP.SCENARIOS[p].label} vs ${FP.SCENARIOS[st.basis].label}, ${c.label}` })));
    trendChart(c, trendHost);
  }

  const unitHeader = () => FP.fmt.unitLabel();

  return { title: 'Executive Summary', filterBar: 'full', render };
})();
