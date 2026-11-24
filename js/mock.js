/*
 * Demo data: a fictional Thai lifestyle retailer (24 products, 3 channels, 5 regions).
 * Deterministic (seeded) so every load shows the same numbers.
 * Generates LY, PLAN and ACT only; EST is derived in data.js, exactly as it is for real data.
 *
 * Years: 2026 is the main demo year (actuals to the closed period). 2025 is also available as a full report year:
 * its Actual is exactly the Last Year that the 2026 report shows, so the two years agree; its Plan and its Last Year
 * (2024) are derived from that. Products launched in 2026 do not exist in 2025.
 *
 * Stories built into the data, so drill-downs have something to explain:
 *   C06  volume up, price discounted     -> revenue up, margin % down
 *   C01  online channel outperforming    -> star product
 *   F02  stock shortage from period 5    -> volume well below plan
 *   H02  supplier cost increase from 6   -> margin squeeze
 *   N01  launched in period 4            -> no last-year history, below plan
 */
FP.mock = (function () {
  const CAT = {
    Apparel:       { growth: 1.03, seas: [1.05, 0.92, 0.98, 1.10, 0.95, 0.90, 0.88, 0.92, 0.95, 1.00, 1.10, 1.25] },
    Footwear:      { growth: 1.04, seas: [0.95, 0.90, 0.95, 1.05, 1.20, 1.05, 0.90, 0.90, 0.95, 1.00, 1.05, 1.10] },
    Accessories:   { growth: 1.05, seas: [1.05, 0.95, 1.00, 1.10, 1.00, 0.92, 0.90, 0.92, 0.95, 1.00, 1.08, 1.13] },
    'Home & Living': { growth: 1.02, seas: [1.00, 0.90, 0.95, 0.98, 0.95, 0.92, 0.92, 0.95, 1.00, 1.05, 1.15, 1.23] },
  };
  const SUMMER = [1.10, 1.15, 1.25, 1.30, 1.10, 0.90, 0.80, 0.80, 0.85, 0.90, 0.95, 0.95];
  const RAINY  = [0.70, 0.60, 0.70, 0.80, 1.20, 1.50, 1.50, 1.40, 1.30, 1.00, 0.60, 0.60];

  // price = last year's list price (THB), costPct = unit cost / list price, units = LY monthly units, all channels/regions
  const PRODUCTS = [
    { id: 'A01', name: 'Classic Cotton Tee',    cat: 'Apparel', price: 350,  costPct: 0.48, units: 5200 },
    { id: 'A02', name: 'Slim Fit Chinos',       cat: 'Apparel', price: 1290, costPct: 0.52, units: 1900 },
    { id: 'A03', name: 'Linen Summer Shirt',    cat: 'Apparel', price: 990,  costPct: 0.50, units: 1500, seas: SUMMER },
    { id: 'A04', name: 'Denim Jacket',          cat: 'Apparel', price: 2190, costPct: 0.55, units: 700,  story: { units: () => 0.90 } },
    { id: 'A05', name: 'Active Leggings',       cat: 'Apparel', price: 790,  costPct: 0.50, units: 2300, story: { units: () => 1.12 } },
    { id: 'A06', name: 'Rain Shell Jacket',     cat: 'Apparel', price: 1890, costPct: 0.56, units: 600,  seas: RAINY },
    { id: 'F01', name: 'Canvas Sneakers',       cat: 'Footwear', price: 1190, costPct: 0.54, units: 2200 },
    { id: 'F02', name: 'Runner Pro Shoes',      cat: 'Footwear', price: 2890, costPct: 0.58, units: 1100, story: { units: (m) => (m >= 5 ? 0.78 : 1) } },
    { id: 'F03', name: 'Leather Loafers',       cat: 'Footwear', price: 2490, costPct: 0.55, units: 600 },
    { id: 'F04', name: 'Beach Flip-Flops',      cat: 'Footwear', price: 390,  costPct: 0.45, units: 4200, seas: SUMMER },
    { id: 'F05', name: 'Kids School Shoes',     cat: 'Footwear', price: 890,  costPct: 0.52, units: 1800 },
    { id: 'C01', name: 'Everyday Backpack',     cat: 'Accessories', price: 1590, costPct: 0.50, units: 1300, story: { units: (m, ch) => (ch === 'Online' ? 1.35 : 1) } },
    { id: 'C02', name: 'Canvas Tote Bag',       cat: 'Accessories', price: 450,  costPct: 0.40, units: 3000 },
    { id: 'C03', name: 'Leather Wallet',        cat: 'Accessories', price: 890,  costPct: 0.42, units: 1500 },
    { id: 'C04', name: 'Sun Cap',               cat: 'Accessories', price: 290,  costPct: 0.44, units: 3300, seas: SUMMER },
    { id: 'C05', name: 'Polarised Sunglasses',  cat: 'Accessories', price: 1190, costPct: 0.46, units: 900,  seas: SUMMER },
    { id: 'C06', name: 'Smart Watch Band',      cat: 'Accessories', price: 590,  costPct: 0.38, units: 2000, story: { units: () => 1.18, price: () => 0.91 } },
    { id: 'H01', name: 'Cotton Bed Sheet Set',  cat: 'Home & Living', price: 1790, costPct: 0.55, units: 800 },
    { id: 'H02', name: 'Bath Towel 3-Pack',     cat: 'Home & Living', price: 690,  costPct: 0.52, units: 1700, story: { cost: (m) => (m >= 6 ? 1.07 : 1) } },
    { id: 'H03', name: 'Scented Candle',        cat: 'Home & Living', price: 390,  costPct: 0.40, units: 2600 },
    { id: 'H04', name: 'Ceramic Mug Set',       cat: 'Home & Living', price: 590,  costPct: 0.50, units: 1400 },
    { id: 'H05', name: 'Storage Basket',        cat: 'Home & Living', price: 490,  costPct: 0.48, units: 1800 },
    { id: 'H06', name: 'Aroma Diffuser',        cat: 'Home & Living', price: 1290, costPct: 0.52, units: 700 },
    { id: 'N01', name: 'Eco Water Bottle (new)', cat: 'Home & Living', price: 590, costPct: 0.46, units: 1800, launch: 4, story: { units: () => 0.85 } },
  ];

  // share of volume, price vs store list price, extra growth planned / achieved
  const CHANNELS = [
    { name: 'Store',     share: 0.55, price: 1.00, planTrend: 1.00, actTrend: 0.98 },
    { name: 'Online',    share: 0.30, price: 0.96, planTrend: 1.06, actTrend: 1.05 },
    { name: 'Wholesale', share: 0.15, price: 0.78, planTrend: 1.02, actTrend: 1.00 },
  ];
  const REGIONS = [
    { name: 'Bangkok',   share: 0.40 },
    { name: 'Central',   share: 0.20 },
    { name: 'North',     share: 0.12 },
    { name: 'Northeast', share: 0.18 },
    { name: 'South',     share: 0.10 },
  ];

  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // 2025 plan bias per product: >1 means the plan was set too high (actual falls short)
  const BIAS_2025 = { C03: 1.12, F05: 1.10, A03: 0.90 };

  let cache = null;

  function generate(cutoff, year = 2026) {
    if (cache && cache.cutoff === cutoff && cache.year === year) return cache.rows;
    const rows = [];
    const push = (s, m, prod, ch, rg, u, price, cost) => {
      if (u <= 0) return;
      rows.push({ s, m, p: prod.id, pn: prod.name, cat: prod.cat, ch: ch.name, rg: rg.name,
        u, rev: Math.round(u * price), cogs: Math.round(u * cost) });
    };

    PRODUCTS.forEach((prod) => {
      const rand = rng(hash(prod.id));
      const seas = prod.seas || CAT[prod.cat].seas;
      const story = prod.story || {};
      const perf = 0.98 + rand() * 0.06;
      const monthNoise = Array.from({ length: 13 }, () => 1 + (rand() - 0.5) * 0.08);
      const cost0 = prod.price * prod.costPct;
      const r25 = year === 2025 ? rng(hash(`${prod.id}|2025`)) : null;
      const bias25 = r25 ? (BIAS_2025[prod.id] || 0.93 + r25() * 0.14) : 1;
      const priceF25 = r25 ? 1 + (r25() - 0.5) * 0.03 : 1;
      const costF25 = r25 ? 1 + (r25() - 0.5) * 0.03 : 1;

      CHANNELS.forEach((ch) => REGIONS.forEach((rg) => {
        for (let m = 1; m <= 12; m++) {
          // draw every random number up front so stories never shift the sequence
          const nLY = 1 + (rand() - 0.5) * 0.08;
          const nACT = 1 + (rand() - 0.5) * 0.06;
          const nPrice = 1 + (rand() - 0.5) * 0.02;
          const nCost = 1 + (rand() - 0.5) * 0.03;

          const share = ch.share * rg.share;
          const ramp = prod.launch ? Math.min(1, Math.max(0, (m - prod.launch + 1) / 3)) : 1;
          const base = prod.units * seas[m - 1] * share;

          const lyU = prod.launch ? 0 : Math.round(base * nLY);
          const lyPrice = prod.price * ch.price;
          if (year === 2025) {
            if (prod.launch) continue;
            // ACT 2025 = the LY of the 2026 report; LY here is 2024, one year of growth earlier
            const g = CAT[prod.cat].growth;
            const u24 = Math.round(lyU / (g * ch.actTrend * (1 + (r25() - 0.5) * 0.08)));
            const price24 = lyPrice / 1.03, cost24 = cost0 / 1.02;
            push('LY', m, prod, ch, rg, u24, price24, cost24);
            push('PLAN', m, prod, ch, rg, Math.round(u24 * g * ch.planTrend * bias25), price24 * 1.03 * priceF25, cost24 * 1.02 * costF25);
            if (m <= cutoff) push('ACT', m, prod, ch, rg, lyU, lyPrice, cost0);
            continue;
          }
          push('LY', m, prod, ch, rg, lyU, lyPrice, cost0);

          const planU = prod.launch
            ? Math.round(base * ramp)
            : Math.round(lyU * CAT[prod.cat].growth * ch.planTrend);
          const planPrice = prod.price * 1.03 * ch.price;
          const planCost = cost0 * 1.02;
          push('PLAN', m, prod, ch, rg, planU, planPrice, planCost);

          if (m <= cutoff) {
            const su = story.units ? story.units(m, ch.name) : 1;
            const sp = story.price ? story.price(m, ch.name) : 1;
            const sc = story.cost ? story.cost(m, ch.name) : 1;
            const actU = Math.round(planU * perf * monthNoise[m] * nACT * su * (ch.actTrend / ch.planTrend));
            push('ACT', m, prod, ch, rg, actU, planPrice * sp * nPrice, planCost * sc * nCost);
          }
        }
      }));
    });

    cache = { cutoff, year, rows };
    return rows;
  }

  return { generate, PRODUCTS };
})();
