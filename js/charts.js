/* Dependency-free SVG charts: line (monthly trend), waterfall (bridge) and sparkline. */
FP.charts = (function () {
  const S = FP.svg;

  function niceScale(min, max, n = 5) {
    if (min === max) max = min + 1;
    const step0 = (max - min) / n;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    return { lo, hi, ticks };
  }

  function tooltipBox(host) {
    host.style.position = 'relative';
    const tip = FP.h('div', { class: 'chart-tip', hidden: true });
    host.append(tip);
    return tip;
  }

  /*
   * o.series: [{ label, color, dash, values: [12 numbers | null] }]
   * o.labels: 12 short month labels, o.fmt: value formatter, o.marker: { index, label } vertical guide
   */
  function line(host, o) {
    host.replaceChildren();
    const w = Math.max(320, host.clientWidth || 720), h = 270;
    const vals = o.series.flatMap((s) => s.values).filter((v) => v != null);
    if (!vals.length) { host.append(FP.h('div', { class: 'empty' }, 'No data for this selection')); return; }
    const sc = niceScale(Math.min(0, ...vals), Math.max(...vals));
    const tickText = o.axisFmt ? sc.ticks.map(o.axisFmt) : FP.fmt.axisLabels(sc.ticks);
    const m = { t: 14, r: 16, b: 28, l: Math.max(40, Math.max(...tickText.map((t) => t.length)) * 6.5 + 14) };
    const pw = w - m.l - m.r, ph = h - m.t - m.b;
    const n = o.labels.length;
    const x = (i) => m.l + (pw * i) / (n - 1);
    const y = (v) => m.t + ph - ((v - sc.lo) / (sc.hi - sc.lo)) * ph;

    const svg = S('svg', { class: 'chart', viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': o.title || 'Trend chart' });
    sc.ticks.forEach((t, i) => {
      svg.append(S('line', { x1: m.l, x2: w - m.r, y1: y(t), y2: y(t), class: 'grid' }));
      svg.append(S('text', { x: m.l - 8, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' }, tickText[i]));
    });
    o.labels.forEach((l, i) => svg.append(S('text', { x: x(i), y: h - 8, class: 'axis', 'text-anchor': 'middle' }, l)));

    if (o.marker) {
      svg.append(S('line', { x1: x(o.marker.index), x2: x(o.marker.index), y1: m.t, y2: m.t + ph, class: 'marker' }));
      svg.append(S('text', { x: x(o.marker.index) + 5, y: m.t + 10, class: 'axis marker-label' }, o.marker.label));
    }

    o.series.forEach((s) => {
      let d = '', pen = false;
      s.values.forEach((v, i) => {
        if (v == null) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      svg.append(S('path', { d, fill: 'none', style: `stroke:${s.color}`, 'stroke-width': s.dash ? 2 : 2.5, 'stroke-dasharray': s.dash ? '6 4' : null, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    });

    const guide = S('line', { y1: m.t, y2: m.t + ph, class: 'guide', visibility: 'hidden' });
    svg.append(guide);
    const tip = tooltipBox(host);
    const hit = S('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' });
    hit.addEventListener('mousemove', (e) => {
      const box = svg.getBoundingClientRect();
      const px = ((e.clientX - box.left) / box.width) * w;
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / pw) * (n - 1))));
      guide.setAttribute('x1', x(i)); guide.setAttribute('x2', x(i)); guide.setAttribute('visibility', 'visible');
      tip.replaceChildren(
        FP.h('b', null, o.labels[i]),
        ...o.series.filter((s) => s.values[i] != null).map((s) =>
          FP.h('div', null, FP.h('i', { style: { background: s.color } }), `${s.label}: `, FP.h('span', null, (o.fmt || FP.fmt.money)(s.values[i])))),
      );
      tip.hidden = false;
      const left = x(i) > w / 2 ? x(i) - tip.offsetWidth - 12 : x(i) + 12;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${m.t}px`;
    });
    hit.addEventListener('mouseleave', () => { guide.setAttribute('visibility', 'hidden'); tip.hidden = true; });
    svg.append(hit);
    host.prepend(svg);
  }

  /*
   * steps: [{ label, value, total }]. Totals are drawn from the axis floor, deltas float.
   * The axis is truncated so that small effects stay visible next to large totals.
   */
  function waterfall(host, steps, o = {}) {
    host.replaceChildren();
    const w = Math.max(320, host.clientWidth || 720), h = 280;
    let run = 0;
    const bars = steps.map((s) => {
      const from = s.total ? 0 : run;
      const to = s.total ? s.value : run + s.value;
      run = to;
      return { s, from, to };
    });
    const levels = bars.flatMap((b) => [b.from === 0 ? b.to : b.from, b.to]);
    const lo0 = Math.min(...levels), hi0 = Math.max(...levels);
    const pad = Math.max((hi0 - lo0) * 0.35, Math.abs(hi0) * 0.02, 1);
    const sc = niceScale(lo0 - pad, hi0 + pad * 0.6);
    const tickText = FP.fmt.axisLabels(sc.ticks);
    const m = { t: 24, r: 12, b: 34, l: Math.max(40, Math.max(...tickText.map((t) => t.length)) * 6.5 + 14) };
    const pw = w - m.l - m.r, ph = h - m.t - m.b;
    const y = (v) => m.t + ph - ((v - sc.lo) / (sc.hi - sc.lo)) * ph;
    const slot = pw / bars.length, bw = Math.min(64, slot * 0.6);

    const svg = S('svg', { class: 'chart', viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': o.title || 'Bridge chart' });
    sc.ticks.forEach((t, i) => {
      svg.append(S('line', { x1: m.l, x2: w - m.r, y1: y(t), y2: y(t), class: 'grid' }));
      svg.append(S('text', { x: m.l - 8, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' }, tickText[i]));
    });

    bars.forEach((b, i) => {
      const cx = m.l + slot * i + slot / 2;
      const top = b.s.total ? y(b.to) : y(Math.max(b.from, b.to));
      const bottom = b.s.total ? y(sc.lo) : y(Math.min(b.from, b.to));
      const cls = b.s.total ? 'bar-total' : b.s.value >= 0 ? 'bar-up' : 'bar-down';
      svg.append(S('rect', { x: cx - bw / 2, y: top, width: bw, height: Math.max(1.5, bottom - top), rx: 3, class: cls }));
      if (i < bars.length - 1) {
        svg.append(S('line', { x1: cx + bw / 2, x2: cx + slot - bw / 2, y1: y(b.to), y2: y(b.to), class: 'connector' }));
      }
      const label = b.s.total ? FP.fmt.money(b.s.value) : FP.fmt.signedMoney(b.s.value);
      svg.append(S('text', { x: cx, y: top - 6, class: 'bar-label', 'text-anchor': 'middle' }, label));
      svg.append(S('text', { x: cx, y: h - 12, class: 'axis', 'text-anchor': 'middle' }, b.s.label));
    });
    host.append(svg);
  }

  /* Tiny inline trend: solid for actual periods, dashed for estimated ones. */
  function spark(values, cutoff, w = 88, h = 24) {
    const nums = values.filter((v) => v != null);
    const svg = S('svg', { class: 'spark', viewBox: `0 0 ${w} ${h}`, width: w, height: h, 'aria-hidden': 'true' });
    if (!nums.length) return svg;
    const lo = Math.min(...nums), hi = Math.max(...nums);
    const x = (i) => 2 + ((w - 4) * i) / (values.length - 1);
    const y = (v) => (hi === lo ? h / 2 : h - 3 - ((v - lo) / (hi - lo)) * (h - 6));
    const path = (from, to) => values.slice(from, to).map((v, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)},${y(v ?? lo).toFixed(1)}`).join('');
    svg.append(S('path', { d: path(0, cutoff), class: 'spark-act', fill: 'none' }));
    if (cutoff < values.length) svg.append(S('path', { d: path(cutoff - 1, values.length), class: 'spark-est', fill: 'none' }));
    return svg;
  }

  return { line, waterfall, spark, niceScale };
})();
