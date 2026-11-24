/*
 * Plan & Estimate input grid. Edits are stored as multipliers per scenario / product / period
 * (units factor `fu`, price factor `fp`) and re-applied whenever the data is rebuilt, so the
 * underlying product x channel x region rows are scaled proportionally and nothing is lost.
 */
FP.views = FP.views || {};

FP.views.planning = (function () {
  const h = FP.h, U = FP.ui, C = FP.calc;
  const st = { scn: 'PLAN', metric: 'u', bulk: { cat: '', from: 1, to: 12, units: 0, price: 0 } };

  const editable = (scn, m) => (scn === 'PLAN' ? true : m > FP.store.settings.cutoff);
  const keyOf = (scn, p, m) => `${FP.store.settings.reportYear}:${scn}|${p}|${m}`;
  const yearKeys = () => Object.keys(FP.store.adjustments).filter((k) => k.startsWith(`${FP.store.settings.reportYear}:`));

  function commit(message) {
    if (!FP.store.saveAdjustments()) U.toast('Saved for this session only: browser storage is unavailable.', 'bad');
    FP.buildData();
    if (message) U.toast(message);
  }

  function setCell(scn, p, m, metric, raw, current) {
    const next = Number(String(raw).replace(/[,\s฿]/g, ''));
    if (!isFinite(next) || next < 0 || String(raw).trim() === '') { U.toast('Enter a number of zero or more.', 'bad'); return false; }
    if (!(current > 0)) { U.toast('This cell has no base volume to scale. Import a plan for it instead.', 'bad'); return false; }
    const factor = next / current;
    if (Math.abs(factor - 1) < 1e-9) return false;
    const k = keyOf(scn, p, m);
    const a = FP.store.adjustments[k] || { fu: 1, fp: 1 };
    if (metric === 'u') a.fu *= factor; else a.fp *= factor;
    if (Math.abs(a.fu - 1) < 1e-9 && Math.abs(a.fp - 1) < 1e-9) delete FP.store.adjustments[k];
    else FP.store.adjustments[k] = a;
    commit();
    return true;
  }

  function applyBulk() {
    const b = st.bulk;
    const scope = FP.data.products.filter((pr) => !b.cat || pr.cat === b.cat);
    let n = 0;
    scope.forEach((pr) => {
      for (let m = b.from; m <= b.to; m++) {
        if (!editable(st.scn, m)) continue;
        const k = keyOf(st.scn, pr.id, m);
        const a = FP.store.adjustments[k] || { fu: 1, fp: 1 };
        a.fu *= 1 + b.units / 100;
        a.fp *= 1 + b.price / 100;
        FP.store.adjustments[k] = a;
        n++;
      }
    });
    commit(n ? `Adjusted ${n} product-period cells.` : 'Nothing to adjust: those periods are closed.');
  }

  function grid() {
    const monthly = C.monthlyBy(st.scn, {}, 'p');
    const cats = Array.from(new Set(FP.data.products.map((p) => p.cat)));
    const val = (a) => (st.metric === 'u' ? a.u : a.rev);
    const fmt = (v) => Math.round(v).toLocaleString('en-US');

    const head = h('tr', null, h('th', { class: 'l' }, 'Product'),
      Array.from({ length: 12 }, (_, i) => h('th', { class: editable(st.scn, i + 1) ? '' : 'muted' }, C.monthLabel(i + 1, true))), h('th', { class: 'gap' }, 'Total'));

    const body = [];
    cats.forEach((cat) => {
      const kids = FP.data.products.filter((p) => p.cat === cat);
      const sums = Array(13).fill(0);
      const rows = kids.map((pr) => {
        const m = monthly.get(pr.id);
        let tot = 0;
        const cells = Array.from({ length: 12 }, (_, i) => {
          const period = i + 1;
          const v = m ? val(m[period]) : 0;
          sums[period] += v; tot += v;
          const k = keyOf(st.scn, pr.id, period);
          if (!editable(st.scn, period)) return h('td', { class: 'num locked' }, fmt(v));
          const input = h('input', {
            class: `cell ${FP.store.adjustments[k] ? 'edited' : ''}`, type: 'text', inputmode: 'numeric',
            value: fmt(v),
            'aria-label': `${pr.name} ${C.monthLabel(period)}`,
            onfocus: (e) => e.target.select(),
            onchange: (e) => { if (setCell(st.scn, pr.id, period, st.metric, e.target.value, v)) refresh(); else e.target.value = fmt(v); },
          });
          return h('td', { class: 'num' }, input);
        });
        return h('tr', null, h('td', { class: 'l' }, h('span', { class: 'pid' }, pr.id), pr.name), cells, h('td', { class: 'num gap' }, fmt(tot)));
      });
      body.push(h('tr', { class: 'grp' }, h('td', { class: 'l' }, cat), Array.from({ length: 12 }, (_, i) => h('td', { class: 'num' }, fmt(sums[i + 1]))),
        h('td', { class: 'num gap' }, fmt(sums.reduce((a, b) => a + b, 0)))), rows);
    });
    return h('table', { class: 'tbl sticky1' }, h('thead', null, head), h('tbody', null, body));
  }

  function impact() {
    const all = Array.from({ length: 12 }, (_, i) => i + 1);
    const T = {};
    ['PLAN', 'EST', 'LY'].forEach((s) => { T[s] = C.total(s, all, {}); });
    const gm = (s) => T[s].rev - T[s].cogs;
    const item = (label, v, base, baseLabel) => {
      const d = C.variance('money', v, base);
      return h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, label), h('div', { class: 'val' }, FP.fmt.money(v)),
        h('div', { class: 'cmp' }, h('span', null, baseLabel), h('span', { class: U.varClass(d.abs) }, FP.fmt.signedPct(d.pct))));
    };
    return h('div', { class: 'kpis' },
      item('FY Plan revenue', T.PLAN.rev, T.LY.rev, 'vs Last Year'), item('FY Estimate revenue', T.EST.rev, T.PLAN.rev, 'vs Plan'),
      item('FY Plan gross margin', gm('PLAN'), gm('LY'), 'vs Last Year'), item('FY Estimate gross margin', gm('EST'), gm('PLAN'), 'vs Plan'));
  }

  let gridHost, impactHost;
  function refresh() {
    const wrap = gridHost.firstChild;
    const top = wrap ? wrap.scrollTop : 0, left = wrap ? wrap.scrollLeft : 0;
    gridHost.replaceChildren(h('div', { class: 'tbl-wrap', style: { maxHeight: '64vh' } }, grid()));
    gridHost.firstChild.scrollTop = top; gridHost.firstChild.scrollLeft = left;
    impactHost.replaceChildren(impact());
  }

  function bulkCard() {
    const b = st.bulk, S = FP.store.settings;
    const num = (key, label, step) => U.field(label, h('input', { type: 'number', step, value: b[key], style: { width: '110px' }, onchange: (e) => { b[key] = Number(e.target.value) || 0; } }));
    const periodOpts = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: C.monthLabel(i + 1, true) }));
    const pick = (key, label) => U.field(label, U.select(periodOpts.map((o) => ({ value: String(o.value), label: o.label })), String(b[key]), (v) => { b[key] = Number(v); }, label));
    const firstOpen = st.scn === 'EST' ? S.cutoff + 1 : 1;
    if (b.from < firstOpen) b.from = Math.min(firstOpen, 12);
    return U.card('Quick adjust', h('div', { style: { display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'end' } },
      U.field('Category', U.select([{ value: '', label: 'All products' }].concat(Array.from(new Set(FP.data.products.map((p) => p.cat))).map((x) => ({ value: x, label: x }))), b.cat, (v) => { b.cat = v; }, 'Category')),
      pick('from', 'From period'), pick('to', 'To period'), num('units', 'Units change %', 1), num('price', 'Price change %', 0.5),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { applyBulk(); refresh(); } }, 'Apply to grid')),
    null, { sub: 'Scales every product in scope for the chosen periods. Closed periods are skipped for the Estimate.' });
  }

  function render(root) {
    if (FP.data.empty) { root.append(U.empty('No data loaded yet.', h('a', { class: 'btn primary', href: '#/data' }, 'Import data'))); return; }
    const S = FP.store.settings;
    const n = yearKeys().length;

    gridHost = h('div'); impactHost = h('div');
    const ctl = [
      U.seg([{ value: 'PLAN', label: 'Plan' }, { value: 'EST', label: 'Estimate' }], st.scn, (v) => { st.scn = v; FP.app.render(); }, 'Scenario'),
      U.seg([{ value: 'u', label: 'Units' }, { value: 'rev', label: 'Revenue' }], st.metric, (v) => { st.metric = v; FP.app.render(); }, 'Measure'),
      h('button', { class: 'btn danger', type: 'button', disabled: n ? null : true, onclick: () => {
        yearKeys().forEach((k) => delete FP.store.adjustments[k]); commit(`Planning edits for ${FP.store.settings.reportYear} cleared.`); FP.app.render();
      } }, `Reset edits${n ? ` (${n})` : ''}`),
    ];
    root.append(impactHost, bulkCard());
    root.append(U.card(`${FP.SCENARIOS[st.scn].label} by product`, [gridHost,
      h('p', { class: 'note' }, st.scn === 'EST'
        ? `Estimate periods up to ${C.monthLabel(S.cutoff)} are closed (equal to Actual) and locked. Type over a cell to re-forecast it. Editing units keeps the price; editing revenue changes the price.`
        : 'Type over any cell to change the plan. Editing units keeps the price per unit; editing revenue changes the price. Edited cells are highlighted.')],
    ctl, { sub: `${st.metric === 'u' ? 'Units' : 'THB, whole numbers'} · all channels and regions` }));
    refresh();
  }

  return { title: 'Plan & Estimate', filterBar: 'none', render };
})();
