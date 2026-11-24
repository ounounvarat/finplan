/* Global namespace, static definitions and persisted user settings. */
window.FP = window.FP || {};

FP.APP_NAME = 'FinPlan';

FP.SCENARIOS = {
  ACT:  { code: 'ACT',  label: 'Actual',    color: 'var(--c-act)'  },
  PLAN: { code: 'PLAN', label: 'Plan',      color: 'var(--c-plan)' },
  EST:  { code: 'EST',  label: 'Estimate',  color: 'var(--c-est)'  },
  LY:   { code: 'LY',   label: 'Last Year', color: 'var(--c-ly)'   },
};
FP.SCENARIO_ORDER = ['ACT', 'PLAN', 'EST', 'LY'];

FP.MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Operating expense lines. 'fixed' lines hold a THB amount, 'var' lines a % of revenue. */
FP.OPEX_LINES = [
  { key: 'staff', label: 'Staff costs',            type: 'fixed' },
  { key: 'rent',  label: 'Rent & utilities',       type: 'fixed' },
  { key: 'mkt',   label: 'Marketing',              type: 'var'   },
  { key: 'log',   label: 'Logistics & fulfilment', type: 'var'   },
  { key: 'oth',   label: 'Other opex',             type: 'fixed' },
];

FP.DEFAULT_SETTINGS = {
  company: 'Siam Lifestyle Retail Co., Ltd.',
  reportYear: 2026,
  fiscalStart: 1,   // calendar month in which period 1 falls
  cutoff: 10,       // last closed period (actuals exist up to here)
  unit: 'm',        // display unit: 'full' | 'k' | 'm'
  useDemo: true,    // fill scenarios that have no imported data with demo data
};

FP.storage = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* storage unavailable */ }
  },
};

FP.store = {
  settings: Object.assign({}, FP.DEFAULT_SETTINGS, FP.storage.get('fp.settings', {})),
  adjustments: FP.storage.get('fp.adjustments', {}), // "SCN|product|period" -> { fu, fp }
  imports: FP.storage.get('fp.imports', {}),        // fiscal year -> scenario -> normalised rows

  saveSettings() { return FP.storage.set('fp.settings', this.settings); },
  saveAdjustments() { return FP.storage.set('fp.adjustments', this.adjustments); },
  saveImports() { return FP.storage.set('fp.imports', this.imports); },
  /* Imported rows for one fiscal year: { ACT, PLAN, LY }, each an array or missing. */
  importsFor(year) { return this.imports[year] || {}; },
  hasImports(year) { const i = this.importsFor(year); return Object.keys(i).some((k) => i[k] && i[k].length); },
  anyImports() { return Object.keys(this.imports).some((y) => this.hasImports(y)); },
  setImport(year, scn, rows) {
    const cur = Object.assign({}, this.importsFor(year));
    if (rows && rows.length) cur[scn] = rows; else delete cur[scn];
    if (Object.keys(cur).length) this.imports[year] = cur; else delete this.imports[year];
  },
  resetSettings() {
    this.settings = Object.assign({}, FP.DEFAULT_SETTINGS);
    FP.storage.remove('fp.settings');
  },
};

/* Earlier builds stored imports as { ACT, PLAN, LY } for whichever year was open; file them under the report year. */
(function migrateImports() {
  const imp = FP.store.imports, keys = Object.keys(imp);
  if (keys.length && keys.every((k) => ['ACT', 'PLAN', 'LY'].includes(k))) {
    FP.store.imports = { [FP.store.settings.reportYear]: imp };
    FP.store.saveImports();
  }
})();

/* Years offered in the Year selector: demo years (when demo is on), years with imported data, and the current one. */
FP.availableYears = function () {
  const S = FP.store.settings, years = new Set([S.reportYear]);
  if (S.useDemo) FP.DEMO_YEARS.forEach((y) => years.add(y));
  Object.keys(FP.store.imports).forEach((y) => { if (FP.store.hasImports(y)) years.add(Number(y)); });
  return Array.from(years).sort((a, b) => a - b);
};
FP.DEMO_YEARS = [2025, 2026];
