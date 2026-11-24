/* DOM, number formatting and CSV helpers shared by every module. */
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
  }

  function applyAttrs(el, attrs) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }

  /* Element factory. Children are always appended as text, never parsed as HTML. */
  FP.h = function (tag, attrs, ...kids) {
    const el = document.createElement(tag);
    applyAttrs(el, attrs);
    append(el, kids);
    return el;
  };

  FP.svg = function (tag, attrs, ...kids) {
    const el = document.createElementNS(SVG_NS, tag);
    applyAttrs(el, attrs);
    append(el, kids);
    return el;
  };

  /* ---------- number formatting ---------- */

  const digits = (d) => ({ minimumFractionDigits: d, maximumFractionDigits: d });
  const hasValue = (v) => v != null && isFinite(v);

  function divisor() {
    const u = FP.store.settings.unit;
    return u === 'm' ? 1e6 : u === 'k' ? 1e3 : 1;
  }

  function money(v, dp) {
    if (!hasValue(v)) return '–';
    const x = v / divisor();
    const d = dp != null ? dp : divisor() === 1e6 ? 2 : 0;
    const s = Math.abs(x).toLocaleString('en-US', digits(d));
    return x < 0 && /[1-9]/.test(s) ? `(${s})` : s;
  }

  function signedMoney(v, dp) {
    if (!hasValue(v)) return '–';
    const s = money(v, dp);
    return v > 0 && /[1-9]/.test(s) ? `+${s}` : s;
  }

  function int(v) {
    if (!hasValue(v)) return '–';
    const s = Math.abs(Math.round(v)).toLocaleString('en-US');
    return v < 0 && s !== '0' ? `(${s})` : s;
  }

  function signedInt(v) {
    if (!hasValue(v)) return '–';
    return v > 0 && Math.round(v) !== 0 ? `+${int(v)}` : int(v);
  }

  function pct(v, dp = 1) {
    return hasValue(v) ? `${(v * 100).toLocaleString('en-US', digits(dp))}%` : '–';
  }

  function signedPct(v, dp = 1) {
    if (!hasValue(v)) return 'n/a';
    const s = (Math.abs(v) * 100).toLocaleString('en-US', digits(dp));
    if (!/[1-9]/.test(s)) return `${s}%`;
    return `${v > 0 ? '+' : '-'}${s}%`;
  }

  function pts(v, dp = 1) {
    if (!hasValue(v)) return '–';
    const s = (Math.abs(v) * 100).toLocaleString('en-US', digits(dp));
    if (!/[1-9]/.test(s)) return `${s} pt`;
    return `${v > 0 ? '+' : '-'}${s} pt`;
  }

  /* "THB 362.08 million": a full phrase for sentences. */
  function amount(v) {
    const u = FP.store.settings.unit;
    return `THB ${money(v)}${u === 'm' ? ' million' : u === 'k' ? ' thousand' : ''}`;
  }

  function ptsPlain(v, dp = 1) {
    return hasValue(v) ? `${(Math.abs(v) * 100).toLocaleString('en-US', digits(dp))} pt` : '–';
  }

  /* Axis labels for a set of ticks, all with the same number of decimals (0, 1 or 2). */
  function axisLabels(ticks) {
    const xs = ticks.map((t) => t / divisor());
    const whole = (x, k) => Math.abs(x * 10 ** k - Math.round(x * 10 ** k)) < 1e-6;
    const dp = [0, 1, 2].find((k) => xs.every((x) => whole(x, k)));
    return xs.map((x) => x.toLocaleString('en-US', digits(dp == null ? 2 : dp)));
  }

  /* Short axis label in the display unit, e.g. 43.1 or 120. */
  function compact(v) {
    if (!hasValue(v)) return '';
    const x = v / divisor();
    const a = Math.abs(x);
    return x.toLocaleString('en-US', digits(a >= 100 || divisor() === 1 ? 0 : a >= 10 ? 1 : 2));
  }

  function unitLabel() {
    return { full: 'THB', k: "THB '000", m: 'THB million' }[FP.store.settings.unit];
  }

  FP.fmt = { money, signedMoney, int, signedInt, pct, signedPct, pts, ptsPlain, amount, axisLabels, compact, unitLabel, divisor };

  /* ---------- CSV ---------- */

  FP.csv = {
    /* RFC 4180-style parser: quoted fields, escaped quotes, CRLF/LF. */
    parse(text) {
      const rows = [];
      let row = [], field = '', quoted = false;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
          if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
          else if (c === '"') quoted = false;
          else field += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n' || c === '\r') {
          if (c === '\r' && text[i + 1] === '\n') i++;
          row.push(field); field = '';
          rows.push(row); row = [];
        } else field += c;
      }
      if (field !== '' || row.length) { row.push(field); rows.push(row); }
      return rows.filter((r) => r.some((x) => x.trim() !== ''));
    },

    stringify(rows) {
      const cell = (v) => {
        const s = v == null ? '' : String(v);
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      return rows.map((r) => r.map(cell).join(',')).join('\r\n');
    },
  };

  /* Downloads text as a file. The BOM keeps Excel from mangling non-ASCII text. */
  FP.download = function (filename, text, mime = 'text/csv') {
    const blob = new Blob(['﻿', text], { type: `${mime};charset=utf-8` });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  FP.downloadBytes = function (filename, bytes, mime) {
    const blob = new Blob([bytes], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
})();
