/* Pure calculation functions: aggregation, variances and the price/volume/mix bridge. No DOM access. */
FP.METRICS = {
  rev: { label: 'Revenue',      kind: 'money', get: (a) => a.rev },
  gm:  { label: 'Gross margin', kind: 'money', get: (a) => a.rev - a.cogs },
  gmp: { label: 'GM %',         kind: 'ratio', get: (a) => (a.rev ? (a.rev - a.cogs) / a.rev : null) },
  u:   { label: 'Units',        kind: 'int',   get: (a) => a.u },
  asp: { label: 'Avg price',    kind: 'price', get: (a) => (a.u ? a.rev / a.u : null) },
};

FP.calc = (function () {
  const ZERO = Object.freeze({ u: 0, rev: 0, cogs: 0 });

  function periodMonths(mode, month) {
    if (mode === 'CM') return [month];
    const last = mode === 'FY' ? 12 : month;
    return Array.from({ length: last }, (_, i) => i + 1);
  }

  /* Label for fiscal period p, e.g. "Oct 2026". */
  function monthLabel(p, short) {
    const S = FP.store.settings;
    const cal = (S.fiscalStart - 1 + p - 1) % 12;
    const year = S.reportYear + (S.fiscalStart - 1 + p - 1 >= 12 ? 1 : 0);
    return short ? FP.MONTH_NAMES[cal] : `${FP.MONTH_NAMES[cal]} ${year}`;
  }

  function periodLabel(mode, month) {
    if (mode === 'CM') return monthLabel(month);
    if (mode === 'FY') return `FY ${FP.store.settings.reportYear}`;
    return `YTD ${monthLabel(month)}`;
  }

  function matcher(f) {
    f = f || {};
    return (r) => (!f.category || r.cat === f.category)
      && (!f.channel || r.ch === f.channel)
      && (!f.region || r.rg === f.region)
      && (!f.product || r.p === f.product);
  }

  /* Sums units/revenue/cogs for a scenario over the given periods, grouped by a row field (or all). */
  function agg(scn, months, filters, key) {
    const inPeriod = Array(13).fill(false);
    months.forEach((m) => { inPeriod[m] = true; });
    const ok = matcher(filters);
    const out = new Map();
    for (const r of FP.data.rowsBy[scn] || []) {
      if (!inPeriod[r.m] || !ok(r)) continue;
      const k = key ? r[key] : 'ALL';
      let a = out.get(k);
      if (!a) { a = { u: 0, rev: 0, cogs: 0 }; out.set(k, a); }
      a.u += r.u; a.rev += r.rev; a.cogs += r.cogs;
    }
    return out;
  }

  function total(scn, months, filters) {
    return agg(scn, months, filters).get('ALL') || ZERO;
  }

  /* Map key -> array indexed by period 1..12 of {u, rev, cogs}. */
  function monthlyBy(scn, filters, key) {
    const ok = matcher(filters);
    const out = new Map();
    for (const r of FP.data.rowsBy[scn] || []) {
      if (!ok(r)) continue;
      const k = key ? r[key] : 'ALL';
      let arr = out.get(k);
      if (!arr) { arr = Array.from({ length: 13 }, () => ({ u: 0, rev: 0, cogs: 0 })); out.set(k, arr); }
      const a = arr[r.m];
      a.u += r.u; a.rev += r.rev; a.cogs += r.cogs;
    }
    return out;
  }

  function monthly(scn, filters) {
    return monthlyBy(scn, filters).get('ALL') || Array.from({ length: 13 }, () => ({ u: 0, rev: 0, cogs: 0 }));
  }

  /* Operating expenses for a scenario: { byLine: {key: amount}, total }. */
  function opex(scn, months) {
    const inPeriod = Array(13).fill(false);
    months.forEach((m) => { inPeriod[m] = true; });
    const byLine = {};
    FP.OPEX_LINES.forEach((l) => { byLine[l.key] = 0; });
    let sum = 0;
    for (const r of FP.data.opexBy[scn] || []) {
      if (!inPeriod[r.m]) continue;
      byLine[r.k] += r.amt;
      sum += r.amt;
    }
    return { byLine, total: sum };
  }

  /* Difference between a value and its base. Ratios give a point difference, no percentage. */
  function variance(kind, v, base) {
    if (v == null || base == null) return { abs: null, pct: null };
    const abs = v - base;
    if (kind === 'ratio') return { abs, pct: null };
    return { abs, pct: base !== 0 ? abs / Math.abs(base) : null };
  }

  /*
   * Gross-margin bridge from a base set to a comparison set. Inputs are Maps of key -> {u, rev, cogs}
   * (key = product, category, channel...). Effects add up exactly to the change in gross margin:
   *   volume = change in total units, valued at the base average margin per unit
   *   mix    = shift between items at constant total units, valued at each item's base margin per unit
   *   price  = comparison units x change in selling price per unit
   *   cost   = comparison units x change in unit cost (negative when cost rises)
   * Items with no base volume (new products) take the comparison price/cost as their base, so their
   * whole margin lands in mix.
   */
  function bridge(base, comp) {
    const keys = Array.from(new Set([...base.keys(), ...comp.keys()]));
    const items = keys.map((key) => {
      const b = base.get(key) || ZERO;
      const c = comp.get(key) || ZERO;
      const pc0 = c.u ? c.rev / c.u : 0;
      const cc0 = c.u ? c.cogs / c.u : 0;
      const pb = b.u ? b.rev / b.u : pc0;
      const cb = b.u ? b.cogs / b.u : cc0;
      return { key, ub: b.u, uc: c.u, gmb: b.rev - b.cogs, gmc: c.rev - c.cogs, pb, cb, pc: c.u ? pc0 : pb, cc: c.u ? cc0 : cb };
    });

    const Ub = items.reduce((s, i) => s + i.ub, 0);
    const Uc = items.reduce((s, i) => s + i.uc, 0);
    const GMb = items.reduce((s, i) => s + i.gmb, 0);
    const GMc = items.reduce((s, i) => s + i.gmc, 0);
    const avgMb = Ub ? GMb / Ub : 0;

    const totals = { gmBase: GMb, gmComp: GMc, vol: 0, mix: 0, price: 0, cost: 0, ub: Ub, uc: Uc };
    items.forEach((i) => {
      const mb = i.pb - i.cb;
      const sb = Ub ? i.ub / Ub : 0;
      i.vol = (Uc - Ub) * sb * mb;
      i.mix = (i.uc - Uc * sb) * mb;
      i.price = i.uc * (i.pc - i.pb);
      i.cost = -i.uc * (i.cc - i.cb);
      i.total = i.gmc - i.gmb;
      totals.vol += i.vol; totals.mix += i.mix; totals.price += i.price; totals.cost += i.cost;
    });
    totals.avgMb = avgMb;
    return { items, totals };
  }

  return { periodMonths, monthLabel, periodLabel, agg, total, monthly, monthlyBy, opex, variance, bridge, ZERO };
})();
