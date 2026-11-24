/* Settings: company, reporting calendar, display unit, brand colour. */
FP.views = FP.views || {};

FP.views.settings = (function () {
  const h = FP.h, U = FP.ui;

  function save(patch, note) {
    Object.assign(FP.store.settings, patch);
    if (!FP.store.saveSettings()) U.toast('Settings kept for this session only: browser storage is unavailable.', 'bad');
    else if (note) U.toast(note);
    FP.buildData();
    FP.state.month = patch.cutoff != null ? patch.cutoff : Math.min(FP.state.month, FP.store.settings.cutoff);
    FP.app.render();
  }

  function render(root) {
    const S = FP.store.settings;
    const months = FP.MONTH_NAMES.map((n, i) => ({ value: String(i + 1), label: n }));
    const periods = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: FP.calc.monthLabel(i + 1) }));

    const company = h('input', { type: 'text', value: S.company, style: { width: '100%' }, onchange: (e) => save({ company: e.target.value.trim() || FP.DEFAULT_SETTINGS.company }) });
    const year = h('input', { type: 'number', value: S.reportYear, min: 2000, max: 2100, style: { width: '110px' },
      onchange: (e) => { const v = Math.round(Number(e.target.value)); if (v >= 2000 && v <= 2100) { FP.setReportYear(v); FP.app.render(); } } });

    root.append(U.card('Company & reporting calendar', h('div', { class: 'form-grid' },
      U.field('Company name', company),
      U.field('Report year', year),
      U.field('Fiscal year starts in', U.select(months, String(S.fiscalStart), (v) => save({ fiscalStart: Number(v) }), 'Fiscal start month')),
      U.field('Last closed period', U.select(periods, String(S.cutoff), (v) => save({ cutoff: Number(v) }, 'Actuals now run to the selected period.'), 'Last closed period'))),
    null, { sub: 'Periods are numbered 1–12 from the fiscal start month. Actual stops at the last closed period; Estimate takes over after it. Demo data exists for 2025 and 2026.' }));

    root.append(U.card('Display', h('div', { class: 'form-grid' },
      U.field('Show amounts in', U.select([{ value: 'm', label: 'THB million' }, { value: 'k', label: "THB '000" }, { value: 'full', label: 'THB (full)' }], S.unit, (v) => save({ unit: v }), 'Display unit')),
      U.field('Demo data', U.select([{ value: 'yes', label: 'Fill scenarios with no imported data' }, { value: 'no', label: 'Only show imported data' }], S.useDemo ? 'yes' : 'no', (v) => save({ useDemo: v === 'yes' }), 'Demo data')))));

    root.append(U.card('Reset', h('button', { class: 'btn danger', type: 'button', onclick: () => {
      FP.store.resetSettings(); save({}, 'Settings reset to defaults.');
    } }, 'Reset settings to defaults'), null, { sub: 'Does not remove imported data or planning edits; use the Data screen for that.' }));
  }

  return { title: 'Settings', filterBar: 'none', render };
})();
