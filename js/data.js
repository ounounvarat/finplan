/*
 * Builds the working dataset from: demo data (optional) + imported files + planning adjustments.
 *
 * Fact row:  { s: scenario, m: period 1-12, p: product id, pn: product name, cat, ch: channel,
 *              rg: region, u: units, rev: revenue THB, cogs: cost of goods THB }
 * Opex row:  { s, m, k: opex line key, amt }
 *
 * Estimate (EST) is always derived, never stored:
 *   closed periods  = Actual
 *   open periods    = Plan shaped by each product's recent attainment (volume, price, unit cost)
 */
FP.data = { sources: {}, rows: [], rowsBy: {}, opex: [], opexBy: {}, names: {}, products: [], categories: [], channels: [], regions: [], empty: true };

(function () {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function buildEstRows(rows, cutoff) {
    const act = rows.filter((r) => r.s === 'ACT');
    const plan = rows.filter((r) => r.s === 'PLAN');
    const est = act.map((r) => Object.assign({}, r, { s: 'EST' }));
    if (cutoff >= 12) return est;

    // attainment of ACT vs PLAN over the last three closed periods, per product
    const lo = Math.max(1, cutoff - 2);
    const sum = {};
    const bucket = (p) => sum[p] || (sum[p] = { au: 0, ar: 0, ac: 0, pu: 0, pr: 0, pc: 0 });
    act.forEach((r) => { if (r.m >= lo) { const b = bucket(r.p); b.au += r.u; b.ar += r.rev; b.ac += r.cogs; } });
    plan.forEach((r) => { if (r.m >= lo && r.m <= cutoff) { const b = bucket(r.p); b.pu += r.u; b.pr += r.rev; b.pc += r.cogs; } });

    const ratios = {};
    Object.keys(sum).forEach((p) => {
      const b = sum[p];
      const ok = b.au > 0 && b.pu > 0;
      ratios[p] = {
        u: ok ? clamp(b.au / b.pu, 0.5, 1.6) : 1,
        price: ok && b.pr > 0 ? clamp((b.ar / b.au) / (b.pr / b.pu), 0.85, 1.15) : 1,
        cost: ok && b.pc > 0 ? clamp((b.ac / b.au) / (b.pc / b.pu), 0.85, 1.15) : 1,
      };
    });

    plan.forEach((r) => {
      if (r.m <= cutoff || r.u <= 0) return;
      const k = ratios[r.p] || { u: 1, price: 1, cost: 1 };
      const u = r.u * k.u;
      est.push(Object.assign({}, r, { s: 'EST', u, rev: u * (r.rev / r.u) * k.price, cogs: u * (r.cogs / r.u) * k.cost }));
    });
    return est;
  }

  /* Planning edits are stored as multipliers per scenario/product/period and re-applied on every build. */
  function applyAdjustments(rows, adjustments, cutoff, year) {
    const keys = Object.keys(adjustments);
    if (!keys.length) return rows;
    return rows.map((r) => {
      if (r.s !== 'PLAN' && r.s !== 'EST') return r;
      if (r.s === 'EST' && r.m <= cutoff) return r;
      const a = adjustments[`${year}:${r.s}|${r.p}|${r.m}`];
      if (!a) return r;
      return Object.assign({}, r, { u: r.u * a.fu, rev: r.rev * a.fu * a.fp, cogs: r.cogs * a.fu });
    });
  }

  /* Demo opex: fixed lines are THB per period, variable lines are % of that scenario's revenue. */
  const OPEX_DEMO = {
    staff: { LY: 6.2e6,  PLAN: 6.5e6,  ACT: 6.55e6, decUplift: 1.3 },
    rent:  { LY: 3.4e6,  PLAN: 3.5e6,  ACT: 3.52e6 },
    mkt:   { LY: 0.034,  PLAN: 0.036,  ACT: 0.039 },
    log:   { LY: 0.028,  PLAN: 0.028,  ACT: 0.030 },
    oth:   { LY: 2.0e6,  PLAN: 2.1e6,  ACT: 2.15e6 },
  };

  /* 2025 demo: its Actual is the 2026 report's Last Year, so its opex is that Last Year; Plan sits just below it and 2024 below that. */
  function opexTable(year) {
    if (year !== 2025) return OPEX_DEMO;
    const t = {};
    Object.keys(OPEX_DEMO).forEach((k) => {
      const d = OPEX_DEMO[k], fixed = d.LY > 1;
      t[k] = { ACT: d.LY, PLAN: fixed ? d.LY * 0.985 : d.LY - 0.0005, LY: fixed ? d.LY * 0.95 : d.LY - 0.002, decUplift: d.decUplift };
    });
    return t;
  }

  function buildOpex(rows, cutoff, year) {
    const DEMO = opexTable(year);
    const rev = { ACT: Array(13).fill(0), PLAN: Array(13).fill(0), LY: Array(13).fill(0), EST: Array(13).fill(0) };
    rows.forEach((r) => { rev[r.s][r.m] += r.rev; });

    const out = [];
    const noise = (k, m) => 1 + (Math.sin(m * 12.9898 + k.length * 78.233) * 43758.5453 % 1) * 0.01;
    const amount = {};
    FP.OPEX_LINES.forEach((line) => {
      const d = DEMO[line.key];
      amount[line.key] = { ACT: Array(13).fill(0), PLAN: Array(13).fill(0), LY: Array(13).fill(0), EST: Array(13).fill(0) };
      ['LY', 'PLAN', 'ACT'].forEach((s) => {
        for (let m = 1; m <= 12; m++) {
          if (s === 'ACT' && m > cutoff) continue;
          if (rev[s][m] === 0 && line.type === 'var') continue;
          const uplift = d.decUplift && m === 12 ? d.decUplift : 1;
          amount[line.key][s][m] = line.type === 'var' ? d[s] * rev[s][m] : d[s] * uplift * noise(line.key, m);
        }
      });

      // estimate: closed periods = actual; open periods follow the YTD actual run-rate vs plan
      const ytd = (s) => amount[line.key][s].slice(1, cutoff + 1).reduce((a, b) => a + b, 0);
      const ytdRev = rev.ACT.slice(1, cutoff + 1).reduce((a, b) => a + b, 0);
      const fixedRatio = ytd('PLAN') > 0 ? ytd('ACT') / ytd('PLAN') : 1;
      const varPct = ytdRev > 0 ? ytd('ACT') / ytdRev : 0;
      for (let m = 1; m <= 12; m++) {
        amount[line.key].EST[m] = m <= cutoff
          ? amount[line.key].ACT[m]
          : line.type === 'var' ? varPct * rev.EST[m] : amount[line.key].PLAN[m] * fixedRatio;
      }
      ['LY', 'PLAN', 'ACT', 'EST'].forEach((s) => {
        for (let m = 1; m <= 12; m++) {
          if (amount[line.key][s][m] !== 0) out.push({ s, m, k: line.key, amt: amount[line.key][s][m] });
        }
      });
    });
    return out;
  }

  /* Normalised rows from an import carry their own product names. */
  FP.buildData = function () {
    const S = FP.store.settings;
    let rows = [];

    const imp = FP.store.importsFor(S.reportYear);
    const sources = {};
    ['LY', 'PLAN', 'ACT'].forEach((s) => {
      let imported = imp[s];
      sources[s] = 'imported';
      if (!(imported && imported.length) && s === 'LY') {
        // last year's actuals, if imported, are this year's Last Year
        const prev = FP.store.importsFor(S.reportYear - 1).ACT;
        if (prev && prev.length) { imported = prev.map((r) => Object.assign({}, r, { s: 'LY' })); sources[s] = 'derived'; }
      }
      if (imported && imported.length) rows = rows.concat(imported);
      else if (S.useDemo) { rows = rows.concat(FP.mock.generate(S.cutoff, S.reportYear).filter((r) => r.s === s)); sources[s] = 'demo'; }
      else sources[s] = 'empty';
    });

    rows = rows.concat(buildEstRows(rows, S.cutoff));
    rows = applyAdjustments(rows, FP.store.adjustments, S.cutoff, S.reportYear);
    const opex = rows.length ? buildOpex(rows, S.cutoff, S.reportYear) : [];

    const d = FP.data;
    d.rows = rows;
    d.opex = opex;
    d.rowsBy = { ACT: [], PLAN: [], EST: [], LY: [] };
    rows.forEach((r) => d.rowsBy[r.s].push(r));
    d.opexBy = { ACT: [], PLAN: [], EST: [], LY: [] };
    opex.forEach((r) => d.opexBy[r.s].push(r));

    d.names = {};
    const cats = {};
    rows.forEach((r) => { d.names[r.p] = r.pn || r.p; cats[r.p] = r.cat; });
    d.products = Object.keys(d.names)
      .map((id) => ({ id, name: d.names[id], cat: cats[id] }))
      .sort((a, b) => a.cat.localeCompare(b.cat) || a.id.localeCompare(b.id));
    const uniq = (f) => Array.from(new Set(rows.map(f))).sort();
    d.categories = uniq((r) => r.cat);
    d.channels = uniq((r) => r.ch);
    d.regions = uniq((r) => r.rg);
    d.empty = rows.length === 0;
    d.sources = sources;
  };

  FP.buildData();

  /*
   * Switch the report year. Demo years are fully closed for 2025 and run to period 10 for 2026; a year with
   * imported actuals is closed through the last month in those files.
   */
  FP.setReportYear = function (year) {
    const S = FP.store.settings;
    S.reportYear = year;
    const act = FP.store.importsFor(year).ACT;
    if (act && act.length) S.cutoff = Math.max(...act.map((r) => r.m));
    else if (!FP.store.hasImports(year) && S.useDemo && FP.DEMO_YEARS.includes(year)) S.cutoff = year === 2025 ? 12 : 10;
    FP.store.saveSettings();
    FP.buildData();
    FP.state.month = S.cutoff;
  };
})();

