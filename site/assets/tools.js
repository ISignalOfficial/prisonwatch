/* Shared by Places, Compare and Rankings: reads window.MEASURES (built by scripts/build_measures.py) as window.MT. */
(function () {
  const M = window.MEASURES, P = window.PW, C = P.COLORS;
  const ID = Object.fromEntries(M.measures.map(m => [m.id, m]));
  const SMALL = M.rules.small_min, COVER = M.rules.cover_min;
  // colours for up to four chosen places (house series palette), India in grey
  const SERIES = ['#101a44', '#2e989e', '#e27a36', '#5a3f83'];
  const INDIA = '#968e89';

  // a value: undefined when the place has no row that year (not yet formed, or merged), null when it gave no figure
  const val = (id, y, p) => { const d = (M.v[id] || {})[y]; return d ? d[p] : undefined; };
  const ut = (y, p) => val('ut', y, p);
  const isState = p => M.kind[p] === 'state';
  const small = (y, p) => isState(p) && ut(y, p) != null && ut(y, p) < SMALL;
  const fmt = (m, v) => (v == null ? '–' : m.unit === 'number' ? P.inr(v) : m.unit === '%' ? P.pct(v) : v.toFixed(1));
  const unitText = m => (m.unit === '%' ? '%' : m.unit === 'per 100,000' ? 'per 100,000 people' : 'number');
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const yearsOf = m => (m.id === 'ut_rate' ? M.rate.years : m.years);

  // why a place has no value for a measure in a year: never a blank or a 0 without a reason
  function reason(m, y, p) {
    if (m.id === 'ut_rate' && !M.rate.years.includes(+y)) return `Rates are shown for ${M.rate.years[M.rate.years.length - 1]} only (population: Census 2011)`;
    if (ut(y, p) === undefined) return (P.bornNote(p) || `No figures for ${p} in ${y}`);
    if (m.id === 'ut_rate' && M.kind[p] === 'total') return 'No population figure for this total';
    if (['murder', 'topcharge'].includes(m.id) && ((M.noipc || {})[y] || []).includes(p)) return `No undertrials held under the IPC or BNS in ${p} in ${y}`;
    return `Not reported by ${p} in ${y}`;
  }
  // every state and UT that existed in year y; the old Union Territories only in the years they existed
  const placesIn = y => Object.keys(M.kind).filter(p => isState(p) && ut(y, p) !== undefined).sort((a, b) => a.localeCompare(b));
  function ranking(id, y) {
    const m = ID[id], all = placesIn(y);
    const have = all.filter(p => val(id, y, p) != null);
    return {
      ranked: have.filter(p => !small(y, p)).map(p => [p, val(id, y, p)]).sort((a, b) => b[1] - a[1]),
      small: have.filter(p => small(y, p)).map(p => [p, val(id, y, p)]).sort((a, b) => b[1] - a[1]),
      none: all.filter(p => val(id, y, p) == null).map(p => [p, reason(m, y, p)])
        .concat(P.STATES.filter(p => !all.includes(p) && ut(y, p) === undefined && M.kind[p]).map(p => [p, reason(m, y, p)])),
    };
  }
  function rankOf(id, y, p) {
    if (!isState(p)) return null;
    if (small(y, p)) return 'Small: not ranked';
    const r = ranking(id, y).ranked, k = r.findIndex(d => d[0] === p);
    return k < 0 ? null : `${ord(k + 1)} of ${r.length}`;
  }
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
  // India's breakdown covers only the states that reported it
  function coverFlag(m, y, p) {
    if (!m.cov || M.kind[p] === 'state') return '';
    const c = m.cov[y];
    return c && c[0] < COVER ? `Covers ${c[0]}% of undertrials. No breakdown from: ${P.andList(c[1])}.` : '';
  }
  // the explorer, set to this place and measure
  const link = (m, p) => `${m.topic}#` + new URLSearchParams(Object.assign({ state: p === 'All States' || p === 'All UTs' ? 'India' : p }, m.view));
  const top = (y, p) => (M.top[y] || {})[p];

  /* A strip: every state as a dot on one scale; chosen places in colour; India as a line; the median as a tick.
     marks: [[place, colour]] */
  function strip(el, id, y, marks, o = {}) {
    const node = typeof el === 'string' ? document.querySelector(el) : el;
    node.innerHTML = '';
    const m = ID[id], w = Math.max(160, node.clientWidth), H = o.h || 34, pad = 8;
    const pts = placesIn(y).map(p => [p, val(id, y, p)]).filter(d => d[1] != null);
    // a count for India is on another scale from a state's: India is left off count strips
    const iv = m.unit === 'number' ? null : val(id, y, 'India');
    const vals = pts.map(d => d[1]).concat(iv != null ? [iv] : []);
    if (!vals.length) return;
    const lo = d3.min(vals), hi = d3.max(vals), sp = (hi - lo) * 0.04 || 1;
    const x = d3.scaleLinear().domain([Math.max(0, lo - sp), hi + sp]).range([pad, w - pad]);
    const s = d3.select(node).append('svg').attr('width', w).attr('height', H).attr('role', 'img')
      .attr('aria-label', `${m.label}, ${y}: every state as a dot`);
    const cy = H / 2;
    s.append('line').attr('x1', pad).attr('x2', w - pad).attr('y1', cy).attr('y2', cy).attr('stroke', C.HAIR);
    if (o.median) {
      const md = median(pts.filter(d => !small(y, d[0])).map(d => d[1]));
      if (md != null) s.append('line').attr('x1', x(md)).attr('x2', x(md)).attr('y1', cy + 6).attr('y2', cy + 12).attr('stroke', C.INK).attr('stroke-width', 1.5)
        .append('title').text(`Median state: ${fmt(m, md)}`);
    }
    const chosen = new Map(marks);
    pts.filter(d => !chosen.has(d[0])).forEach(([p, v]) => s.append('circle').attr('cx', x(v)).attr('cy', cy).attr('r', 4)
      .attr('fill', small(y, p) ? C.PAPER || '#faf8f4' : '#b3aaa4').attr('stroke', small(y, p) ? '#b3aaa4' : 'none').attr('fill-opacity', small(y, p) ? 1 : 0.75)
      .append('title').text(`${p}: ${fmt(m, v)}${small(y, p) ? '. Small: not ranked' : ''}`));
    if (iv != null) s.append('line').attr('x1', x(iv)).attr('x2', x(iv)).attr('y1', 3).attr('y2', H - 3).attr('stroke', C.INK).attr('stroke-width', 1.5).attr('stroke-dasharray', '3 2')
      .append('title').text(`India: ${fmt(m, iv)}`);
    marks.forEach(([p, c]) => { const v = val(id, y, p); if (v == null || p === 'India') return;
      s.append('circle').attr('cx', x(v)).attr('cy', cy).attr('r', 6.5).attr('fill', c).attr('stroke', '#fff').attr('stroke-width', 1.5)
        .append('title').text(`${p}: ${fmt(m, v)}`); });
  }

  /* Lines over time for a few places: series [[name, [[year, value]], colour, dashed]]. Missing years break the line. */
  function lines(el, series, o = {}) {
    const node = typeof el === 'string' ? document.querySelector(el) : el;
    node.innerHTML = '';
    const mob = P.mobile(), w = node.clientWidth, H = o.h || (mob ? 220 : 240), T = mob ? 12 : 14;
    const ser = series.map(([n, d, c, dash]) => [n, d.filter(p => p[1] != null), c, dash]).filter(d => d[1].length);
    if (!ser.length) { node.innerHTML = `<p class="bnote nofig">${o.empty || 'No figures to show.'}</p>`; return; }
    const lw = o.noLabels ? 0 : d3.max(ser, d => d[0].length) * (T * 0.55) + 50;
    const mg = { t: 22, r: Math.min(lw, mob ? 120 : 190), b: 26, l: mob ? 34 : 42 };
    const all = ser.flatMap(d => d[1]);
    const x = d3.scaleLinear().domain(o.domain || d3.extent(all, d => d[0])).range([mg.l + 4, w - mg.r]);
    const y = d3.scaleLinear().domain([0, d3.max(all, d => d[1]) * 1.1 || 1]).nice().range([H - mg.b, mg.t]);
    const s = d3.select(node).append('svg').attr('width', w).attr('height', H).attr('role', 'img').attr('aria-label', o.label || '');
    const span = x.domain()[1] - x.domain()[0];
    s.append('g').attr('transform', `translate(0,${H - mg.b})`).call(d3.axisBottom(x).ticks(Math.min(span, mob ? 3 : 5)).tickFormat(d3.format('d')).tickSize(0).tickPadding(8))
      .call(g => g.select('.domain').attr('stroke', C.INK)).selectAll('text').attr('font-size', T).attr('fill', C.INK);
    s.append('g').attr('transform', `translate(${mg.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat(o.yFmt || null).tickSize(-(w - mg.l - mg.r)).tickPadding(5))
      .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', C.HAIR)).selectAll('text').attr('font-size', T).attr('fill', C.MUTED);
    if (o.yTitle) s.append('text').attr('x', 0).attr('y', 11).attr('font-size', T - 1).attr('font-weight', 700).attr('fill', C.INK).text(o.yTitle);
    const yrs = d3.range(x.domain()[0], x.domain()[1] + 1);
    const ln = d3.line().defined(p => p[1] != null).x(d => x(d[0])).y(d => y(d[1]));
    ser.slice().reverse().forEach(([n, d, c, dash]) => {
      const mp = new Map(d), pts = yrs.map(yr => [yr, mp.has(yr) ? mp.get(yr) : null]);
      s.append('path').datum(pts).attr('fill', 'none').attr('stroke', c).attr('stroke-width', dash ? 2 : 2.5).attr('stroke-dasharray', dash ? '5 3' : null).attr('d', ln);
      pts.forEach((p, k) => { if (p[1] != null && (k === 0 || pts[k - 1][1] == null) && (k === pts.length - 1 || pts[k + 1][1] == null))
        s.append('circle').attr('cx', x(p[0])).attr('cy', y(p[1])).attr('r', 2.5).attr('fill', c); });
    });
    if (!o.noLabels) {
      const labs = ser.map(([n, d, c]) => ({ n, c, d: d[d.length - 1], y: y(d[d.length - 1][1]) })).sort((a, b) => a.y - b.y);
      for (let k = 1; k < labs.length; k++) labs[k].y = Math.max(labs[k].y, labs[k - 1].y + T + 3);
      labs.forEach(l => {
        s.append('circle').attr('cx', x(l.d[0])).attr('cy', y(l.d[1])).attr('r', 3.5).attr('fill', l.c);
        const t = s.append('text').attr('x', x(l.d[0]) + 8).attr('y', l.y).attr('dy', '0.35em').attr('font-size', T).attr('fill', l.c === INDIA ? C.MUTED : C.INK);
        t.append('tspan').attr('font-weight', 700).text(o.fmt(l.d[1]) + ' '); t.append('tspan').text(l.n);
      });
    }
    // hover: a rule at the nearest year and every value in a tooltip
    const g = s.append('g').style('pointer-events', 'none').style('display', 'none');
    const rule = g.append('line').attr('y1', mg.t).attr('y2', H - mg.b).attr('stroke', C.INK).attr('stroke-dasharray', '2 3');
    const maps = ser.map(d => new Map(d[1]));
    s.append('rect').attr('x', mg.l).attr('y', mg.t).attr('width', Math.max(0, w - mg.l - mg.r + 10)).attr('height', H - mg.t - mg.b).attr('fill', 'transparent')
      .on('pointermove', e => {
        const yr = Math.max(x.domain()[0], Math.min(x.domain()[1], Math.round(x.invert(d3.pointer(e)[0]))));
        const rows = ser.map((d, i) => [d[0], maps[i].get(yr)]).filter(r => r[1] != null);
        if (!rows.length) { g.style('display', 'none'); P.tipOff(); return; }
        g.style('display', null); rule.attr('x1', x(yr)).attr('x2', x(yr));
        P.tipAt(`<div class="h">${yr}</div>` + rows.map(([n, v]) => `<div class="r"><span>${n}</span><b>${o.fmt(v)}</b></div>`).join(''), e);
      })
      .on('pointerleave', () => { g.style('display', 'none'); P.tipOff(); });
  }

  /* Page buttons: CSV of the page, link, cite. o = { csv: () => rows, title: () => text } */
  function pageTools(el, o) {
    const node = document.querySelector(el);
    node.className = 'ptools';
    node.innerHTML = (o.extra || '') + '<button type="button" data-t="csv">CSV</button><button type="button" data-t="link">Copy link</button><button type="button" data-t="cite">Cite</button><div class="embedbox" hidden></div>';
    const box = node.querySelector('.embedbox');
    const save = (text, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
    const cell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const copy = (b, t) => { const w = b.textContent; if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => { b.textContent = 'Copied'; setTimeout(() => (b.textContent = w), 1500); }, () => {}); };
    node.querySelector('[data-t=csv]').onclick = () => save('﻿' + o.csv().map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', 'prisonwatch-' + slug(o.title()) + '.csv');
    node.querySelector('[data-t=link]').onclick = e => copy(e.currentTarget, location.href);
    node.querySelector('[data-t=cite]').onclick = () => {
      if (!box.hidden) { box.hidden = true; return; }
      const c = window.PW.cite(o.title(), o.years ? o.years() : '', location.href);
      box.innerHTML = '<label>Cite this<span><textarea readonly rows="3"></textarea><button type="button">Copy</button></span></label>'
        + '<label>BibTeX<span><textarea readonly rows="8"></textarea><button type="button">Copy</button></span></label>';
      const ta = box.querySelectorAll('textarea'); ta[0].value = c.text; ta[1].value = c.bib; box.hidden = false;
      box.querySelectorAll('button').forEach((b, i) => b.onclick = e => copy(e.currentTarget, i ? c.bib : c.text));
    };
  }

  window.MT = { M, ID, SERIES, INDIA, val, ut, small, fmt, unitText, ord, yearsOf, reason, placesIn, ranking, rankOf, median, coverFlag, link, top, strip, lines, pageTools, isState };
})();
