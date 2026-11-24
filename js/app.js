/* Application shell: navigation, global filter bar and hash routing. */
FP.app = (function () {
  const h = FP.h, U = FP.ui;

  const NAV = [
    { id: 'summary',  label: 'Summary' },
    { id: 'products', label: 'Products' },
    { id: 'pnl',      label: 'Profit & Loss' },
    { id: 'bridge',   label: 'Variance Bridge' },
    { id: 'planning', label: 'Plan & Estimate' },
    { id: 'data',     label: 'Data' },
    { id: 'settings', label: 'Settings' },
  ];

  function currentId() {
    const id = location.hash.replace(/^#\/?/, '');
    return FP.views[id] ? id : 'summary';
  }

  function renderSide(active) {
    document.getElementById('side').replaceChildren(
      h('a', { class: 'brand', href: '#/summary', 'aria-label': `${FP.APP_NAME} home` }, h('b', null, FP.APP_NAME)),
      h('nav', { class: 'nav', 'aria-label': 'Main' }, NAV.map((n) =>
        h('a', { href: `#/${n.id}`, 'aria-current': n.id === active ? 'page' : null }, n.label))));
  }

  function renderTop(view) {
    const S = FP.store.settings;
    const usingDemo = Object.values(FP.data.sources).includes('demo');
    document.getElementById('top').replaceChildren(
      h('div', null,
        h('h1', null, view.title, usingDemo && h('span', { class: 'badge' }, 'Demo data')),
        h('p', { class: 'sub' }, `${S.company} · Actuals through ${FP.calc.monthLabel(S.cutoff)} · ${FP.fmt.unitLabel()}`)),
      h('div', { class: 'card-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Print')));
  }

  function renderFilters(view) {
    const host = document.getElementById('filters');
    host.replaceChildren();
    host.hidden = view.filterBar === 'none';
    if (host.hidden) return;

    const S = FP.store.settings, st = FP.state, d = FP.data;
    const monthOpts = Array.from({ length: S.cutoff }, (_, i) => ({ value: String(i + 1), label: FP.calc.monthLabel(i + 1) }));
    const sel = (key, label, items) => U.field(label, U.select(
      [{ value: '', label: `All ${label.toLowerCase()}` }].concat(items.map((x) => ({ value: x, label: x }))),
      st.filters[key], (v) => { st.filters[key] = v; render(); }, label));

    host.append(
      U.field('Period', U.seg([{ value: 'CM', label: 'Current month' }, { value: 'YTD', label: 'YTD' }, { value: 'FY', label: 'Full year' }], st.mode, (v) => { st.mode = v; render(); }, 'Period type')),
      U.field('Year', U.select(FP.availableYears().map((y) => ({ value: String(y), label: String(y) })), String(S.reportYear),
        (v) => { FP.setReportYear(Number(v)); render(); }, 'Report year')));
    if (st.mode !== 'FY') {
      host.append(U.field('Month', U.select(monthOpts, String(Math.min(st.month, S.cutoff)), (v) => { st.month = Number(v); render(); }, 'Month')));
    }
    if (view.filterBar === 'full') {
      host.append(sel('category', 'Category', d.categories), sel('channel', 'Channel', d.channels), sel('region', 'Region', d.regions));
      const any = st.filters.category || st.filters.channel || st.filters.region;
      if (any) host.append(h('button', { class: 'btn', type: 'button', onclick: () => { st.filters = { category: '', channel: '', region: '' }; render(); } }, 'Clear filters'));
    }
  }

  function render() {
    const id = currentId(), view = FP.views[id];
    FP.state.view = id;
    const y = window.scrollY;
    U.closeDrawer();
    renderSide(id);
    renderTop(view);
    renderFilters(view);
    const root = document.getElementById('view');
    root.replaceChildren();
    document.title = `${view.title} · ${FP.APP_NAME}`;
    try {
      view.render(root);
    } catch (err) {
      console.error(err);
      root.replaceChildren(U.card('Something went wrong', h('p', null, `This screen failed to draw: ${err.message}`)));
    }
    window.scrollTo(0, y);
  }

  function init() {
    window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
    let lastWidth = window.innerWidth, timer;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; render(); } }, 200);
    });
    render();
  }

  return { init, render };
})();

document.addEventListener('DOMContentLoaded', FP.app.init);
