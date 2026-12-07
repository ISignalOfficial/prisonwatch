/* PrisonWatch chart helpers (D3 v7), shared by every page as window.PW. */
(function () {
  /* Colours: navy leads the data; warm greys carry context. */
  const INK = '#0d0d0d', MUTED = '#55575c', NAVY = '#101a44', HAIR = '#d8d1cc', TINT = '#eee9e6', PAPER = '#faf8f4';
  const GREY = '#cfc8c3', MID = '#968e89';
  const mobile = () => window.innerWidth < 480;
  const T = () => (mobile() ? 12 : 15);
  const inr = n => Math.round(n).toLocaleString('en-US');
  const pct = v => v.toFixed(1) + '%';

  function box(el, h) {
    const node = typeof el === 'string' ? document.querySelector(el) : el;
    node.innerHTML = '';
    const w = node.clientWidth;
    return { s: d3.select(node).append('svg').attr('width', w).attr('height', h).attr('role', 'img'), w, node };
  }

  /* Tooltip: one floating box for the page. tipAt(html, event) shows it by the pointer; tipOff() hides it. */
  let tipEl = null;
  function tipAt(html, e) {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'pwtip'; tipEl.setAttribute('role', 'tooltip'); document.body.appendChild(tipEl); }
    tipEl.innerHTML = html; tipEl.style.display = 'block';
    const r = tipEl.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > vw - 6) x = e.clientX - r.width - 14;
    if (x < 6) x = 6;
    if (y + r.height > window.innerHeight - 6) y = e.clientY - r.height - 14;
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }
  function tipOff() { if (tipEl) tipEl.style.display = 'none'; }
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // any chart mark with a <title> gets the styled tooltip instead of the slow browser one
  document.addEventListener('pointerover', e => {
    const el = e.target.closest && e.target.closest('svg *');
    if (!el) return;
    const t = el.querySelector(':scope > title');
    if (t) { el.dataset.tip = t.textContent; t.remove(); }
    if (el.dataset.tip) { const [h, ...rest] = el.dataset.tip.split(': '); tipAt(rest.length ? `<div class="h">${esc(h)}</div>${esc(rest.join(': '))}` : esc(h), e); }
  });
  document.addEventListener('pointermove', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && tipEl && tipEl.style.display === 'block') tipAt(tipEl.innerHTML, e); });
  document.addEventListener('pointerout', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) tipOff(); });
  window.addEventListener('scroll', tipOff, { passive: true });

  /* Hover on a year chart: a rule at the nearest year, a dot on each line, and a tooltip.
     at(year) -> { html, dots: [[y px, colour]] } or null. */
  function yearHover(s, x, top, bottom, at) {
    const [x0, x1] = x.range(), g = s.append('g').style('pointer-events', 'none').style('display', 'none');
    const rule = g.append('line').attr('y1', top).attr('y2', bottom).attr('stroke', INK).attr('stroke-width', 1).attr('stroke-dasharray', '2 3');
    const dots = g.append('g');
    s.append('rect').attr('x', x0 - 8).attr('y', top).attr('width', Math.max(0, x1 - x0 + 16)).attr('height', Math.max(0, bottom - top)).attr('fill', 'transparent')
      .on('pointermove', e => {
        const yr = Math.round(x.invert(d3.pointer(e)[0])), [a, b] = x.domain(), y = Math.max(a, Math.min(b, yr)), r = at(y);
        if (!r) { g.style('display', 'none'); tipOff(); return; }
        g.style('display', null); rule.attr('x1', x(y)).attr('x2', x(y));
        dots.selectAll('*').remove();
        r.dots.forEach(([cy, c]) => dots.append('circle').attr('cx', x(y)).attr('cy', cy).attr('r', 4.5).attr('fill', c).attr('stroke', '#fff').attr('stroke-width', 1.5));
        tipAt(r.html, e);
      })
      .on('pointerleave', () => { g.style('display', 'none'); tipOff(); });
  }
  /* A dashed rule at one year (o.mark = [year, label]), e.g. 2024, when NCRB began counting IPC and BNS together. */
  function markYear(s, x, top, bottom, mk, small) {
    if (!mk || mk[0] < x.domain()[0] || mk[0] > x.domain()[1]) return;
    const g = s.append('g').style('pointer-events', 'none');
    g.append('line').attr('x1', x(mk[0])).attr('x2', x(mk[0])).attr('y1', top).attr('y2', bottom).attr('stroke', MUTED).attr('stroke-width', 1).attr('stroke-dasharray', '4 3');
    if (mk[1] && !small) g.append('text').attr('x', x(mk[0]) - 5).attr('y', top + 2).attr('dy', '0.7em').attr('text-anchor', 'end')
      .attr('font-size', T() - 2).attr('font-weight', 700).attr('fill', MUTED).text(mk[1]);
  }
  const rowsHtml = (head, rows) => `<div class="h">${esc(head)}</div>` + rows.map(([n, v, f]) => `<div class="r${f ? ' f' : ''}"><span>${esc(n)}</span><b>${esc(v)}</b></div>`).join('');

  /* A share in words: 72.4 -> "nearly three in four", 48.1 -> "nearly half". */
  const NUM = ['', 'one', 'two', 'three', 'four', 'five'];
  function ratio(p, capital) {
    const F = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5]].map(([a, b]) => [a, b, (a / b) * 100]);
    const [a, b, v] = F.reduce((x, y) => (Math.abs(y[2] - p) < Math.abs(x[2] - p) ? y : x));
    const lead = Math.abs(v - p) < 0.6 ? '' : p < v ? 'nearly ' : 'more than ';
    let t = lead + (b === 2 ? 'half' : `${NUM[a] || a} in ${NUM[b] || b}`);
    return capital ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }

  /* Line with three labels: first, peak, last. */
  function line(el, data, o = {}) {
    const m = mobile(), H = m ? 240 : 320, mg = { t: 34, r: m ? 70 : 92, b: 32, l: m ? 30 : 40 };
    const { s, w } = box(el, H);
    const full = data; data = data.filter(d => d[1] != null);
    const x = d3.scaleLinear().domain(d3.extent(data, d => d[0])).range([mg.l + 6, w - mg.r]);
    const y = d3.scaleLinear().domain([0, o.yMax || d3.max(data, d => d[1]) * 1.15]).range([H - mg.b, mg.t]);
    s.append('g').attr('transform', `translate(0,${H - mg.b})`)
      .call(d3.axisBottom(x).ticks(Math.min(x.domain()[1] - x.domain()[0], m ? 4 : 7)).tickFormat(d3.format('d')).tickSize(0).tickPadding(10))
      .call(g => g.select('.domain').attr('stroke', INK)).selectAll('text').attr('font-size', T()).attr('fill', INK);
    s.append('g').attr('transform', `translate(${mg.l},0)`)
      .call(d3.axisLeft(y).ticks(4).tickFormat(o.yFmt).tickSize(-(w - mg.l - mg.r)).tickPadding(6))
      .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', HAIR))
      .selectAll('text').attr('font-size', T()).attr('fill', MUTED);
    if (o.yTitle) s.append('text').attr('x', 0).attr('y', 14).attr('font-size', T() - 2).attr('font-weight', 700).attr('fill', INK).text(o.yTitle);
    const byYr = new Map(full.filter(d => d[0] >= x.domain()[0] && d[0] <= x.domain()[1]).map(d => [d[0], d[1]]));
    const pts = d3.range(x.domain()[0], x.domain()[1] + 1).map(yr => [yr, byYr.has(yr) ? byYr.get(yr) : null]);
    s.append('path').datum(pts).attr('fill', 'none').attr('stroke', NAVY).attr('stroke-width', m ? 2 : 2.5)
      .attr('d', d3.line().defined(d => d[1] != null).x(d => x(d[0])).y(d => y(d[1])));
    const pk = data.reduce((a, b) => (b[1] > a[1] ? b : a)), first = data[0], last = data[data.length - 1];
    [[first, 'start', -12, 0], [pk, 'middle', -12, 0], [last, 'start', 0, 10]].forEach(([d, anchor, dy, dx], i) => {
      if (i === 1 && (pk === first || pk === last)) return;
      s.append('circle').attr('cx', x(d[0])).attr('cy', y(d[1])).attr('r', m ? 3.5 : 4.5).attr('fill', NAVY);
      s.append('text').attr('x', x(d[0]) + dx - (i === 0 ? 4 : 0)).attr('y', y(d[1]) + dy).attr('dy', i === 2 ? '0.35em' : 0)
        .attr('text-anchor', anchor).attr('font-size', T()).attr('font-weight', 700).attr('fill', INK)
        .text((i === 1 ? d[0] + ': ' : '') + o.fmt(d[1]));
    });
    const mp = new Map(data);
    yearHover(s, x, mg.t - 10, H - mg.b, yr => mp.has(yr) ? { html: rowsHtml(yr, [[o.tipName || 'Undertrials', o.fmt(mp.get(yr))]]), dots: [[y(mp.get(yr)), NAVY]] } : null);
  }

  /* 100% stacked area, every year; the last band sits on the baseline. */
  function bandArea(el, data, names, colors) {
    const m = mobile(), H = m ? 280 : 360, mg = { t: 10, r: 8, b: 30, l: m ? 38 : 48 };
    const { s, w } = box(el, H);
    const years = Object.keys(data).map(Number).sort((a, b) => a - b), k = names.length;
    const rows = years.map(y => { const r = { y }; data[y].forEach((v, i) => { r[i] = v; }); return r; });
    const stack = d3.stack().keys(d3.range(k).reverse())(rows);
    const x = d3.scaleLinear().domain(d3.extent(years)).range([mg.l, w - mg.r]);
    const y = d3.scaleLinear().domain([0, 100]).range([H - mg.b, mg.t]);
    s.append('g').attr('transform', `translate(0,${H - mg.b})`)
      .call(d3.axisBottom(x).ticks(Math.min(x.domain()[1] - x.domain()[0], m ? 4 : 7)).tickFormat(d3.format('d')).tickSize(0).tickPadding(10))
      .call(g => g.select('.domain').attr('stroke', INK)).selectAll('text').attr('font-size', T()).attr('fill', INK);
    s.append('g').attr('transform', `translate(${mg.l},0)`)
      .call(d3.axisLeft(y).tickValues([0, 50, 100]).tickFormat(v => v + '%').tickSize(0).tickPadding(6))
      .call(g => g.select('.domain').remove()).selectAll('text').attr('font-size', T()).attr('fill', MUTED);
    stack.forEach(layer => s.append('path').datum(layer).attr('fill', colors[layer.key]).attr('stroke', PAPER).attr('stroke-width', 1)
      .attr('d', d3.area().x(d => x(d.data.y)).y0(d => y(d[0])).y1(d => y(d[1]))));
    stack.forEach(layer => {
      const i = layer.key, end = layer[layer.length - 1], thin = y(end[0]) - y(end[1]) < 24;
      s.append('text').attr('x', x(end.data.y) - 8).attr('y', thin ? y(end[1]) - 8 : (y(end[0]) + y(end[1])) / 2)
        .attr('dy', thin ? 0 : '0.35em').attr('text-anchor', 'end').attr('font-size', T()).attr('font-weight', 700)
        .attr('fill', thin ? NAVY : i === 3 ? '#fff' : INK).text(`${names[i]} ${pct(end.data[i])}`);
      if (i === k - 1) {
        const st = layer[0];
        s.append('text').attr('x', x(st.data.y) + 8).attr('y', y(st[1]) - 8).attr('font-size', T()).attr('font-weight', 700)
          .attr('fill', NAVY).text(pct(st.data[i]));
      }
    });
    yearHover(s, x, mg.t, H - mg.b, yr => data[yr] ? { html: rowsHtml(yr, names.map((n, i) => [n, pct(data[yr][i]), i === k - 1])), dots: [] } : null);
  }

  /* Every state and Union Territory the map can show, past and present. */
  const PLACES = [
    'Chandigarh', 'Jammu and Kashmir', 'Ladakh', 'Punjab',
    'Himachal Pradesh', 'Uttarakhand', 'Arunachal Pradesh', 'Rajasthan',
    'Haryana', 'Delhi', 'Uttar Pradesh', 'Bihar',
    'Sikkim', 'Assam', 'Nagaland', 'Gujarat',
    'Madhya Pradesh', 'Chhattisgarh', 'Jharkhand', 'West Bengal',
    'Meghalaya', 'Manipur', 'Daman and Diu', 'Dadra and Nagar Haveli',
    'Dadra and Nagar Haveli and Daman and Diu', 'Maharashtra', 'Telangana', 'Odisha',
    'Tripura', 'Mizoram', 'Goa', 'Karnataka',
    'Andhra Pradesh', 'Lakshadweep', 'Kerala', 'Tamil Nadu',
    'Puducherry', 'Andaman and Nicobar Islands',
  ];
  const BINS = [10, 20, 30, 50, 70];
  const RAMP = ['#e6e9f3', '#c2c9e3', '#919fcc', '#5f72b0', '#34478f', '#101A44'];
  /* Years between the first and last shown that have no figure in any series, as a note: "Data for 2016 is not available." */
  function gapNote(series) {
    const have = new Set(series.flatMap(d => d.filter(p => p[1] != null).map(p => p[0])));
    if (!have.size) return '';
    const lo = d3.min(have), hi = d3.max(have), miss = d3.range(lo, hi + 1).filter(y => !have.has(y));
    if (!miss.length) return '';
    const list = miss.length === 1 ? miss[0] : miss.slice(0, -1).join(', ') + ' and ' + miss[miss.length - 1];
    return `Data for ${list} is not available.`;
  }

  /* Coverage of a breakdown, from the data files: cov {year: [percent, [states that gave none]]}.
     Returns weak {year: tooltip note} for years below 95% within [lo, hi], and the line that goes under the chart. */
  const andList = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  function cover(cov, lo = -Infinity, hi = Infinity, min = 95) {
    const weak = {}, low = [];
    Object.entries(cov || {}).forEach(([y, [p, miss]]) => {
      y = +y; if (y < lo || y > hi || p >= min) return;
      weak[y] = `Covers ${Math.round(p)}% of undertrials. No breakdown from: ${andList(miss)}.`; low.push(y);
    });
    low.sort((a, b) => a - b);
    const runs = []; low.forEach(y => { const r = runs[runs.length - 1]; if (r && r[1] === y - 1) r[1] = y; else runs.push([y, y]); });
    const yrs = runs.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a} to ${b}`));
    return { weak, line: low.length ? `Hollow points (${andList(yrs)}) cover less than ${min}% of undertrials, because some states gave no breakdown.` : '' };
  }

  /* The map card's line: every year for one place, the picked year marked. data [[year, n]], o.year, o.fmt */
  function cardLine(el, data, o = {}) {
    const node = document.querySelector(el), W = node.clientWidth || 260, F = o.fmt || inr;
    node.innerHTML = '';
    const H = Math.max(150, Math.min(320, node.clientHeight || 170));
    const { s } = box(el, H);
    s.style('position', 'absolute').style('left', 0).style('top', 0);
    s.attr('width', W);
    const mg = { t: 24, r: 6, b: 22, l: 6 };
    const x = d3.scaleLinear().domain(d3.extent(data, d => d[0])).range([mg.l, W - mg.r]);
    const y = d3.scaleLinear().domain([0, d3.max(data, d => d[1]) * 1.05]).range([H - mg.b, mg.t]);
    s.append('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', INK).attr('stroke-width', 1);
    const pk = data.reduce((a, b) => (b[1] > a[1] ? b : a)), f = data[0], l = data[data.length - 1];
    const sel = data.find(d => d[0] === o.year);
    s.append('path').datum(data).attr('fill', 'none').attr('stroke', NAVY).attr('stroke-width', 1.75).attr('d', d3.line().x(d => x(d[0])).y(d => y(d[1])));
    // value labels: first, peak (when it is not an end) and last; the picked year gets a navy dot
    const lab = [[f, 'start', -9], [l, 'end', -9]];
    if (pk !== f && pk !== l) {
      const nearEnd = x(l[0]) - x(pk[0]) < 60;
      if (x(pk[0]) - x(f[0]) > 50) lab.push([pk, nearEnd ? 'end' : 'middle', -9]);
      if (nearEnd) lab[1][2] = 18;   // the last value sits under its point, clear of the peak
    }
    lab.forEach(([d, a, dy]) => s.append('text').attr('x', x(d[0]) + (a === 'end' && d === pk ? 4 : 0)).attr('y', y(d[1]) + dy).attr('text-anchor', a)
      .attr('font-size', 13).attr('font-weight', 700).attr('fill', INK).text((d === pk && d !== l ? d[0] + ': ' : '') + F(d[1])));
    [f, l].forEach((d, i) => s.append('text').attr('x', x(d[0])).attr('y', H - 4).attr('text-anchor', i ? 'end' : 'start').attr('font-size', 13).attr('fill', MUTED).text(d[0]));
    [f, l].concat(pk === f || pk === l ? [] : [pk]).forEach(d => s.append('circle').attr('cx', x(d[0])).attr('cy', y(d[1])).attr('r', 2.5).attr('fill', NAVY));
    if (sel) s.append('circle').attr('cx', x(sel[0])).attr('cy', y(sel[1])).attr('r', 4.5).attr('fill', NAVY).attr('stroke', PAPER).attr('stroke-width', 1.5);
    const mp = new Map(data);
    yearHover(s, x, mg.t - 10, H - mg.b, yr => mp.has(yr) ? { html: rowsHtml(yr, [[o.name || 'Undertrials', F(mp.get(yr))]]), dots: [[y(mp.get(yr)), NAVY]] } : null);
  }

  /* Small multiples: one small line chart per place, sorted as given. rows: [[label, [[year, value]...]]].
     o.ref: [[year, value]] drawn dashed in every panel (India). o.shared: same y scale in every panel. */
  function smallLines(el, rows, o = {}) {
    const node = typeof el === 'string' ? document.querySelector(el) : el;
    node.innerHTML = '';
    const m = mobile(), cols = m ? 2 : 4, gap = m ? 14 : 22, W = node.clientWidth, pw = Math.floor((W - gap * (cols - 1)) / cols);
    const H = m ? 118 : 132, mg = { t: 34, r: 8, b: 20, l: 8 }, F = o.fmt || pct;
    const grid = d3.select(node).append('div').style('display', 'grid').style('grid-template-columns', `repeat(${cols}, ${pw}px)`)
      .style('gap', `${gap + 4}px ${gap}px`);
    const all = rows.flatMap(r => r[1]).concat(o.ref || []).filter(d => d[1] != null);
    const yrs = d3.extent(all, d => d[0]), sharedMax = o.max || d3.max(all, d => d[1]) || 1;
    rows.forEach(([lab, data]) => {
      const pts = data.filter(d => d[1] != null), picked = lab === o.pick;
      const cell = grid.append('div').style('cursor', o.onPick ? 'pointer' : null)
        .style('border-top', `${picked ? 3 : 1}px solid ${picked ? NAVY : HAIR}`)
        .attr('role', o.onPick ? 'button' : null).attr('tabindex', o.onPick ? 0 : null).attr('aria-label', o.onPick ? `Show ${lab}` : null);
      if (o.onPick) cell.on('click', () => o.onPick(lab)).on('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onPick(lab); } });
      const s = cell.append('svg').attr('width', pw).attr('height', H).attr('role', 'img');
      const last = pts[pts.length - 1];
      s.append('text').attr('x', 0).attr('y', 18).attr('font-size', T()).attr('font-weight', 700).attr('fill', INK).text(o.label ? o.label(lab) : lab);
      if (!last) return;
      s.append('text').attr('x', pw).attr('y', 18).attr('text-anchor', 'end').attr('font-size', T()).attr('font-weight', 700).attr('fill', INK).text(F(last[1]));
      const x = d3.scaleLinear().domain(yrs).range([mg.l, pw - mg.r]);
      const top = o.shared ? sharedMax : d3.max(pts.concat(o.ref || []).filter(d => d[1] != null), d => d[1]) || 1;
      const y = d3.scaleLinear().domain([0, top]).range([H - mg.b, mg.t]);
      s.append('line').attr('x1', mg.l).attr('x2', pw - mg.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', HAIR);
      const ln = d3.line().defined(p => p[1] != null).x(d => x(d[0])).y(d => y(d[1]));
      markYear(s, x, mg.t, H - mg.b, o.mark, true);
      if (o.ref) s.append('path').datum(o.ref).attr('fill', 'none').attr('stroke', MID).attr('stroke-width', 1.5).attr('stroke-dasharray', '3 3').attr('d', ln);
      s.append('path').datum(data).attr('fill', 'none').attr('stroke', o.color || NAVY).attr('stroke-width', m ? 2 : 2.5).attr('d', ln);
      s.append('circle').attr('cx', x(last[0])).attr('cy', y(last[1])).attr('r', 3.5).attr('fill', o.color || NAVY);
      s.append('text').attr('x', mg.l).attr('y', H - 4).attr('font-size', m ? 12 : 13).attr('fill', MUTED).text(yrs[0]);
      s.append('text').attr('x', pw - mg.r).attr('y', H - 4).attr('text-anchor', 'end').attr('font-size', m ? 12 : 13).attr('fill', MUTED).text(yrs[1]);
      const dm = new Map(data), rm = new Map(o.ref || []);
      yearHover(s, x, mg.t - 6, H - mg.b, yr => {
        const rows = [], dots = [];
        if (dm.get(yr) != null) { rows.push([lab, F(dm.get(yr)), true]); dots.push([y(dm.get(yr)), o.color || NAVY]); }
        if (rm.get(yr) != null) { rows.push([o.refName || 'India', F(rm.get(yr))]); dots.push([y(rm.get(yr)), MID]); }
        const note = (o.yearNote || {})[yr];
        return rows.length ? { html: rowsHtml(yr, rows) + (note ? `<div class="n">${esc(note)}</div>` : ''), dots } : null;
      });
    });
  }

  /* Year range: a track with two round handles. Calls onChange([from, to]) while dragging. */
  function rangeSlider(el, years, init, onChange) {
    const node = document.querySelector(el), min = years[0], max = years[years.length - 1];
    let v = init.slice();
    node.classList.add('range');
    const pos = y => ((y - min) / (max - min)) * 100;
    const every = max - min > 15 ? 5 : max - min > 6 ? 2 : 1;
    node.innerHTML = `<div class="rtrack"><div class="rfill"></div>${years.map(y =>
      `<i class="rt${y % every === 0 || y === min || y === max ? ' lab' : ''}" style="left:${pos(y)}%" data-y="${y}"></i>`).join('')}</div>
      <div class="rends">${years.filter(y => y % every === 0 || y === min || y === max).map(y => `<span style="left:${pos(y)}%" data-y="${y}">${y}</span>`).join('')}</div>`;
    const track = node.querySelector('.rtrack'), fill = node.querySelector('.rfill');
    const ticks = node.querySelectorAll('.rt'), ends = node.querySelectorAll('.rends span');
    const hs = [0, 1].map(i => {
      const h = document.createElement('button');
      h.type = 'button'; h.className = 'rh'; h.setAttribute('role', 'slider');
      h.setAttribute('aria-label', i ? 'Last year' : 'First year');
      h.setAttribute('aria-valuemin', min); h.setAttribute('aria-valuemax', max);
      h.innerHTML = '<span></span>';
      track.appendChild(h);
      return h;
    });
    function render() {
      fill.style.left = pos(v[0]) + '%'; fill.style.width = (pos(v[1]) - pos(v[0])) + '%';
      hs.forEach((h, i) => { h.style.left = pos(v[i]) + '%'; h.setAttribute('aria-valuenow', v[i]); h.firstChild.textContent = v[i]; });
      ticks.forEach(t => t.classList.toggle('on', +t.dataset.y >= v[0] && +t.dataset.y <= v[1]));
      // a scale year is dropped when a handle's tag would sit on it
      const near = (max - min) * 0.06;
      ends.forEach(e => { const y = +e.dataset.y; e.style.visibility = v.some(w => Math.abs(w - y) < near) ? 'hidden' : 'visible'; });
    }
    function set(i, y) {
      y = Math.round(Math.max(min, Math.min(max, y)));
      y = i ? Math.max(y, v[0] + 1) : Math.min(y, v[1] - 1);
      if (y === v[i]) return;
      v[i] = y; render(); onChange(v.slice());
    }
    const yearAt = x => { const r = track.getBoundingClientRect(); return min + ((x - r.left) / r.width) * (max - min); };
    hs.forEach((h, i) => {
      h.addEventListener('pointerdown', e => { e.preventDefault(); h.setPointerCapture(e.pointerId); h.focus(); });
      h.addEventListener('pointermove', e => { if (h.hasPointerCapture(e.pointerId)) set(i, yearAt(e.clientX)); });
      h.addEventListener('keydown', e => {
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key];
        if (d) { e.preventDefault(); set(i, v[i] + d); }
        if (e.key === 'Home') { e.preventDefault(); set(i, min); }
        if (e.key === 'End') { e.preventDefault(); set(i, max); }
      });
    });
    track.addEventListener('pointerdown', e => {
      if (e.target.closest('.rh')) return;
      const y = yearAt(e.clientX); set(Math.abs(y - v[0]) <= Math.abs(y - v[1]) ? 0 : 1, y);
    });
    render();
  }

  /* Several lines on one scale, labelled at their right ends, darkest for the largest last value.
     series [[name, [[year, value]]]], o.fmt, o.yTitle */
  const SHADES = [NAVY, '#6e6762', '#968e89', '#b3aaa4', '#cfc8c3', '#cfc8c3'];
  function multiLine(el, series, o = {}) {
    const m = mobile(), H = m ? 330 : 340;
    const ser = series.map(([n, d]) => [n, d.filter(p => p[1] != null)]).filter(([, d]) => d.length)
      .sort((a, b) => b[1][b[1].length - 1][1] - a[1][a[1].length - 1][1]);
    // the line the title is about is drawn darkest; the rest are greys, darker for larger values
    if (o.focus) { const k = ser.findIndex(d => d[0] === o.focus); if (k > 0) ser.unshift(ser.splice(k, 1)[0]); }
    const names = ser.map(d => o.short ? o.short(d[0]) : d[0]);
    const lw = d3.max(names, n => n.length) * (m ? 6.4 : 7.6) + (m ? 0 : 60);
    const mg = { t: 34, r: Math.min(lw + 14, m ? 140 : 260), b: 32, l: m ? 30 : 40 };
    const { s, w } = box(el, H);
    const all = ser.flatMap(d => d[1]);
    // o.domain keeps the years asked for even where a place has no figures yet; o.before = [first year, text] fills that stretch
    const x = d3.scaleLinear().domain(o.domain || d3.extent(all, d => d[0])).range([mg.l + 6, w - mg.r]);
    const refs = (o.refs || []).filter(r => r[1] != null);
    const y = d3.scaleLinear().domain([0, d3.max(all.map(d => d[1]).concat(refs.map(r => r[1]))) * 1.1]).nice().range([H - mg.b, mg.t]);
    const span = x.domain()[1] - x.domain()[0];
    s.append('g').attr('transform', `translate(0,${H - mg.b})`)
      .call(d3.axisBottom(x).ticks(Math.min(span, m ? 4 : 7)).tickFormat(d3.format('d')).tickSize(0).tickPadding(10))
      .call(g => g.select('.domain').attr('stroke', INK)).selectAll('text').attr('font-size', T()).attr('fill', INK);
    s.append('g').attr('transform', `translate(${mg.l},0)`)
      .call(d3.axisLeft(y).ticks(4).tickFormat(o.yFmt || null).tickSize(-(w - mg.l - mg.r)).tickPadding(6))
      .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', HAIR))
      .selectAll('text').attr('font-size', T()).attr('fill', MUTED);
    if (o.yTitle) s.append('text').attr('x', 0).attr('y', 14).attr('font-size', T() - 2).attr('font-weight', 700).attr('fill', INK).text(o.yTitle);
    markYear(s, x, mg.t - 6, H - mg.b, o.mark);
    if (o.before && o.before[0] > x.domain()[0]) {
      const x0 = x(x.domain()[0]), x1 = x(Math.min(o.before[0], x.domain()[1])) - 8;
      s.append('rect').attr('x', x0).attr('y', mg.t).attr('width', Math.max(0, x1 - x0)).attr('height', H - mg.b - mg.t).attr('fill', TINT).attr('opacity', 0.6);
      if (x1 - x0 > 90) s.append('text').attr('x', (x0 + x1) / 2).attr('y', (mg.t + H - mg.b) / 2).attr('text-anchor', 'middle').attr('font-size', T() - 1)
        .attr('font-style', 'italic').attr('fill', MUTED).text(o.before[1]);
    }
    // o.refs [[name, value]]: dashed lines, e.g. each group's share of the population, in its line's shade
    const shadeOf = n => { const k = ser.findIndex(d => d[0] === n); return k < 0 ? MID : SHADES[k] || MID; };
    // labels sit in a year no line covers (the 2016 gap), else at the left edge
    const allYrs = new Set(all.map(d => d[0])), hole = d3.range(x.domain()[0] + 1, x.domain()[1]).find(yr => !allYrs.has(yr));
    // one label per group of lines too close to label apart ("Population: Christian 2.3%, Sikh 1.7%")
    const sorted = refs.slice().sort((a, b) => b[1] - a[1]), groups = [];
    sorted.forEach(r => { const g = groups[groups.length - 1]; if (g && y(r[1]) - y(g[0][1]) < T() + 2) g.push(r); else groups.push([r]); });
    groups.forEach(gr => {
      const g = s.append('g');
      gr.forEach(([n, v]) => g.append('line').attr('x1', mg.l).attr('x2', w - mg.r).attr('y1', y(v)).attr('y2', y(v)).attr('stroke', shadeOf(n))
        .attr('stroke-width', 1.2).attr('stroke-dasharray', '5 4').append('title').text(`${o.refName || 'Share of population'}: ${n} ${o.fmt(v)}`));
      const c = gr.length === 1 ? shadeOf(gr[0][0]) : MUTED;
      g.append('text').attr('x', hole ? x(hole) : mg.l + 4).attr('text-anchor', hole ? 'middle' : 'start').attr('y', y(gr[0][1]) - 4).attr('font-size', T() - 3)
        .attr('font-weight', 700).attr('fill', c === NAVY ? NAVY : MUTED).attr('paint-order', 'stroke').attr('stroke', PAPER).attr('stroke-width', 3)
        .text(gr.length === 1 ? `${gr[0][0]} population ${o.fmt(gr[0][1])}` : 'Population: ' + gr.map(([n, v]) => `${n} ${o.fmt(v)}`).join(', '));
    });
    // a year with no figure leaves a gap in the line (2016 for caste and religion)
    const ln = d3.line().defined(p => p[1] != null).x(d => x(d[0])).y(d => y(d[1]));
    const yrs = d3.range(x.domain()[0], x.domain()[1] + 1);
    ser.slice().reverse().forEach(([n, d], ri) => {
      const i = ser.length - 1 - ri, mp = new Map(d), pts = yrs.map(yr => [yr, mp.has(yr) ? mp.get(yr) : null]);
      s.append('path').datum(pts).attr('fill', 'none')
        .attr('stroke', SHADES[i] || SHADES[SHADES.length - 1]).attr('stroke-width', i === 0 ? (m ? 2.5 : 3) : 2).attr('d', ln);
      // a year standing alone between gaps would draw nothing: give it a dot
      pts.forEach((p, k) => { if (p[1] != null && (k === 0 || pts[k - 1][1] == null) && (k === pts.length - 1 || pts[k + 1][1] == null) && pts.length > 1)
        s.append('circle').attr('cx', x(p[0])).attr('cy', y(p[1])).attr('r', 2.5).attr('fill', SHADES[i] || MID); });
    });
    // o.weak {year: note}: years whose figure covers only part of the country are drawn as hollow points
    const weak = o.weak || {};
    ser.forEach(([n, d], i) => d.filter(p => weak[p[0]]).forEach(p => s.append('circle').attr('class', 'weak')
      .attr('cx', x(p[0])).attr('cy', y(p[1])).attr('r', 4).attr('fill', PAPER).attr('stroke', SHADES[i] || MID).attr('stroke-width', 1.8)
      .append('title').text(`${p[0]}: ${names[i]} ${o.fmt(p[1])}. ${weak[p[0]]}`)));
    // end labels, pushed apart so none overlap
    const gap = m ? T() * 2 + 4 : T() + 5;
    const labs = ser.map(([n, d], i) => ({ n: names[i], d: d[d.length - 1], i, y: y(d[d.length - 1][1]) })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < labs.length; k++) labs[k].y = Math.max(labs[k].y, labs[k - 1].y + gap);
    const over = labs.length ? labs[labs.length - 1].y - (H - mg.b - (m ? T() : 0)) : 0;
    if (over > 0) labs.forEach(l => { l.y -= over; });
    for (let k = labs.length - 2; k >= 0; k--) labs[k].y = Math.min(labs[k].y, labs[k + 1].y - gap);
    labs.forEach(l => {
      const c = l.i === 0 ? INK : MUTED, lx = x(l.d[0]) + 10;
      if (!weak[l.d[0]]) s.append('circle').attr('cx', x(l.d[0])).attr('cy', y(l.d[1])).attr('r', 3.5).attr('fill', SHADES[l.i] || MID);
      const t = s.append('text').attr('y', l.y).attr('font-size', T()).attr('fill', c);
      if (m) {
        t.append('tspan').attr('x', lx).attr('dy', '-0.15em').attr('font-weight', 700).text(o.fmt(l.d[1]));
        t.append('tspan').attr('x', lx).attr('dy', '1.1em').text(l.n);
      } else {
        t.attr('x', lx).attr('dy', '0.35em');
        t.append('tspan').attr('font-weight', 700).text(o.fmt(l.d[1]));
        t.append('tspan').text(' ' + l.n);
      }
    });
    const maps = ser.map(([n, d]) => new Map(d));
    yearHover(s, x, mg.t - 10, H - mg.b, yr => {
      const have = ser.map((d, i) => [i, maps[i].get(yr)]).filter(p => p[1] != null).sort((p, q) => q[1] - p[1]);
      return have.length ? { html: rowsHtml(yr, have.map(([i, v]) => [names[i], o.fmt(v), i === 0])) + [weak[yr], (o.yearNote || {})[yr]].filter(Boolean).map(t => `<div class="n">${esc(t)}</div>`).join(''), dots: have.map(([i, v]) => [y(v), SHADES[i] || MID]) } : null;
    });
  }

  /* India map. Shapes are today's 36 states and UTs; owner(shape) says which row of data covers it in the year shown. */
  const GEO_URL = 'https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@ef25ebc/topojson/india.json';
  const GEO_NAME = { 'Andaman and Nicobar Islands': 'Andaman and Nicobar Islands', 'Jammu and Kashmir': 'Jammu and Kashmir',
    'Dadra and Nagar Haveli and Daman and Diu': 'Dadra and Nagar Haveli and Daman and Diu' };
  let geo = null, geoWait = null;
  function loadIndia() {
    if (!geoWait) geoWait = d3.json(GEO_URL).then(t => {
      geo = topojson.feature(t, t.objects.states);
      geo.features.forEach(f => { f.properties.name = GEO_NAME[f.properties.st_nm] || f.properties.st_nm; });
      return geo;
    });
    return geoWait;
  }
  function indiaMap(el, o) {
    const node = document.querySelector(el);
    if (!geo) { loadIndia().then(() => indiaMap(el, o)); return; }
    node.innerHTML = '';   // clear first, so the old drawing does not hold the box at its old width
    const m = mobile(), w = node.clientWidth, H = Math.round(w * 1.08);
    const { s } = box(node, H);
    const proj = d3.geoMercator().fitSize([w, H], geo), path = d3.geoPath(proj);
    const col = o.color || d3.scaleThreshold().domain(BINS).range(RAMP);
    const rings = [], lines = [], grey = o.pick && !o.outline;
    geo.features.forEach(f => {
      const owner = o.owner(f.properties.name), v = o.value(f.properties.name);
      const picked = o.pick && owner === o.pick;
      const own = !grey && o.fill ? o.fill(f.properties.name, v) : null;
      const fill = own || (grey ? (picked ? NAVY : GREY) : v == null ? TINT : col(v));
      const p = s.append('path').attr('d', path(f)).attr('fill', fill).attr('stroke', grey ? PAPER : '#fff').attr('stroke-width', 0.8)
        .style('cursor', owner ? 'pointer' : 'default').on('click', () => owner && o.onPick(owner))
        .on('pointerenter', function () { d3.select(this).raise().attr('stroke', INK).attr('stroke-width', 1.5); })
        .on('pointerleave', function () { d3.select(this).attr('stroke', grey ? PAPER : '#fff').attr('stroke-width', 0.8); });
      if (!grey && v == null && !own) p.attr('stroke', MID).attr('stroke-dasharray', '2 2');
      p.attr('data-owner', owner || '');
      if (picked && o.outline) lines.push(f);
      p.append('title').text(v == null ? `${f.properties.name}: no figure` : o.tip ? o.tip(f.properties.name, v) : `${f.properties.name}: ${v.toFixed(1)} undertrials per 100,000 people`);
      // very small places get a ring so they can be seen and clicked
      if (picked && path.area(f) < 120) rings.push(path.centroid(f));
    });
    // with outline, the picked place keeps its shade and gets a dark border drawn on top
    lines.forEach(f => s.append('path').attr('d', path(f)).attr('fill', 'none').attr('stroke', INK).attr('stroke-width', 2).style('pointer-events', 'none'));
    rings.forEach(([cx, cy]) => s.append('circle').attr('cx', cx).attr('cy', cy).attr('r', m ? 9 : 12).attr('fill', 'none')
      .attr('stroke', o.outline ? INK : NAVY).attr('stroke-width', 2.5).style('pointer-events', 'none'));
    // hi(owner): outline one place from outside the map (a ranking row); hi(null) clears it
    const hiG = s.append('g').style('pointer-events', 'none');
    node.hi = owner => {
      hiG.selectAll('*').remove();
      if (!owner) return;
      geo.features.filter(f => o.owner(f.properties.name) === owner).forEach(f => {
        hiG.append('path').attr('d', path(f)).attr('fill', 'none').attr('stroke', INK).attr('stroke-width', 2.5);
        if (path.area(f) < 120) { const [cx, cy] = path.centroid(f); hiG.append('circle').attr('cx', cx).attr('cy', cy).attr('r', m ? 9 : 12).attr('fill', 'none').attr('stroke', INK).attr('stroke-width', 2.5); }
      });
    };
  }

  /* Horizontal bars, largest first: rows [[name, value, note]], value labels at the bar ends, a tooltip on each bar. */
  function hbars(el, rows, o = {}) {
    const m = mobile(), bh = m ? 26 : 30, gap = m ? 22 : 12, lw = m ? 0 : Math.min(300, d3.max(rows, r => r[0].length) * 8 + 16);
    const step = bh + gap + (m ? 16 : 0), H = rows.length * step + 8;
    const { s, w } = box(el, H);
    const x = d3.scaleLinear().domain([0, d3.max(rows, r => r[1]) * 1.12]).range([0, w - lw - 4]);
    rows.forEach(([n, v, note], i) => {
      const top = i * step + (m ? 16 : 0), g = s.append('g').attr('transform', `translate(${lw},${top})`);
      s.append('text').attr('x', m ? 0 : lw - 10).attr('y', m ? top - 5 : top + bh / 2).attr('dy', m ? 0 : '0.35em').attr('text-anchor', m ? 'start' : 'end')
        .attr('font-size', T()).attr('fill', INK).text(n + (note ? ' *' : ''));
      g.append('rect').attr('width', Math.max(1, x(v))).attr('height', bh).attr('fill', i === 0 ? NAVY : '#5f72b0')
        .append('title').text(`${n}: ${o.fmt ? o.fmt(v) : v}${o.tipOf ? ' ' + o.tipOf : ''}${note ? '. ' + note : ''}`);
      g.append('text').attr('x', x(v) + 6).attr('y', bh / 2).attr('dy', '0.35em').attr('font-size', T()).attr('font-weight', 700).attr('fill', INK)
        .style('pointer-events', 'none').text(o.fmt ? o.fmt(v) : v);
    });
  }
  /* The picked place on its own, for the card. */
  function shapeOf(el, names, size = [220, 150]) {
    const node = document.querySelector(el);
    if (!geo) { loadIndia().then(() => shapeOf(el, names, size)); return; }
    const fc = { type: 'FeatureCollection', features: geo.features.filter(f => names.includes(f.properties.name)) };
    const { s } = box(node, size[1]);
    s.attr('width', size[0]);
    if (!fc.features.length) return;
    const path = d3.geoPath(d3.geoMercator().fitSize(size, fc));
    fc.features.forEach(f => s.append('path').attr('d', path(f)).attr('fill', NAVY).attr('stroke', PAPER).attr('stroke-width', 1));
  }

  /* ---------- One chosen state for the whole site ----------
     Read from the address (#state=Bihar), else from this browser's last choice (localStorage), else India.
     setState() saves it, writes it into the address and into every link to another page, updates the header,
     and fires a 'pw:state' event so the page can redraw. */
  const OLD_UTS = ['Dadra and Nagar Haveli', 'Daman and Diu'];
  const STATES = PLACES.filter(p => !OLD_UTS.includes(p)).sort((a, b) => a.localeCompare(b));
  const KNOWN = new Set(['India'].concat(PLACES));
  const KEY = 'pw.state';
  // a state or UT formed from another: [the place it was part of, the year it was formed, the first year NCRB counts it alone]
  const BORN = { Telangana: ['Andhra Pradesh', 2014, 2014], Chhattisgarh: ['Madhya Pradesh', 2000, 2001], Jharkhand: ['Bihar', 2000, 2001],
    Uttarakhand: ['Uttar Pradesh', 2000, 2001], Ladakh: ['Jammu and Kashmir', 2019, 2020],
    'Dadra and Nagar Haveli and Daman and Diu': [null, 2020, 2020] };
  const bornNote = s => {
    const b = BORN[s]; if (!b) return '';
    return b[0] ? `Part of ${b[0]} until ${b[1]}` : `Two Union Territories, Dadra and Nagar Haveli and Daman and Diu, until ${b[1]}`;
  };
  const hashParams = () => new URLSearchParams(location.hash.slice(1));
  function readState() {
    const h = hashParams().get('state');
    if (h && KNOWN.has(h)) return h;
    try { const v = localStorage.getItem(KEY); if (v && KNOWN.has(v)) return v; } catch (e) { /* storage blocked */ }
    return 'India';
  }
  let STATE = readState();
  const getState = () => STATE;
  // every link to another page of the site carries the state in its address
  function fixLink(a) {
    const h = a.getAttribute('href');
    if (!h || !/^[\w-]+\.html(#|$)/.test(h) || a.hasAttribute('download') || a.hasAttribute('data-place')) return;
    const [page, hash = ''] = h.split('#'), p = new URLSearchParams(hash);
    p.set('state', STATE);
    a.setAttribute('href', `${page}#${p}`);
  }
  function syncLinks() { document.querySelectorAll('a[href]').forEach(fixLink); }
  // links a page script adds or changes later get the state the moment they are pressed, focused or right-clicked
  ['pointerdown', 'focusin', 'contextmenu', 'click'].forEach(t => document.addEventListener(t, e => {
    const a = e.target.closest && e.target.closest('a[href]'); if (a) fixLink(a);
  }, true));
  function writeHash() {
    const p = hashParams(); p.set('state', STATE);
    history.replaceState(null, '', '#' + p.toString());
  }
  function setState(s) {
    if (!KNOWN.has(s) || s === STATE) return;
    STATE = s;
    try { localStorage.setItem(KEY, s); } catch (e) { /* storage blocked: the address still carries it */ }
    writeHash(); syncLinks();
    const pk = document.getElementById('pw-state'); if (pk) pk.value = STATE;
    window.dispatchEvent(new CustomEvent('pw:state', { detail: STATE }));
  }

  /* ---------- Header: Topics menu, other tools, the state picker and search ---------- */
  const TOPICS = [['population.html', 'Inmate Population'], ['religion.html', 'Religion'], ['caste.html', 'Caste'], ['education.html', 'Education'],
    ['age.html', 'Age'], ['offences.html', 'IPC Offences'], ['time.html', 'Confinement Duration']];
  // pages still to be built stay out of the menu, so it has no dead links
  const TOOLS = [['place.html', 'Places', true], ['compare.html', 'Compare', true], ['rankings.html', 'Rankings', true], ['methods.html', 'Methods', true]];
  const ready = f => !!(TOOLS.find(t => t[0] === f) || [])[2];
  function header() {
    const nav = document.querySelector('body > nav'), links = nav && nav.querySelector('.links');
    if (!links) return;
    const here = location.pathname.split('/').pop() || 'index.html';
    const cur = f => (f === here ? ' aria-current="page"' : '');
    const inTopics = TOPICS.some(([f]) => f === here);
    links.innerHTML = `<details class="dd"${inTopics ? ' data-current' : ''}><summary>Topics</summary><div class="menu">${TOPICS.map(([f, n]) => `<a href="${f}"${cur(f)}>${n}</a>`).join('')}</div></details>`
      + TOOLS.filter(t => t[2]).map(([f, n]) => `<a href="${f}"${cur(f)}>${n}</a>`).join('')
      + `<a href="data.html"${cur('data.html')}>Data</a>`;
    const bar = document.createElement('div');
    bar.className = 'pick-bar';
    bar.innerHTML = `<label for="pw-state">Pick a state</label><select id="pw-state">${['India'].concat(STATES).map(s => `<option>${s}</option>`).join('')}</select>
      <input id="pw-search" type="search" list="pw-find" placeholder="Find a state or topic" aria-label="Find a state or topic" autocomplete="off">
      <datalist id="pw-find">${STATES.map(s => `<option value="${s}">`).join('')}${TOPICS.map(([, n]) => `<option value="${n} (topic)">`).join('')}</datalist>`;
    nav.appendChild(bar);
    const pk = bar.querySelector('select'), q = bar.querySelector('input');
    pk.value = KNOWN.has(STATE) && STATES.concat('India').includes(STATE) ? STATE : 'India';
    pk.onchange = () => setState(pk.value);
    const go = () => {
      const v = q.value.trim().toLowerCase(); if (!v) return;
      const st = ['India'].concat(STATES).find(s => s.toLowerCase() === v);
      const tp = TOPICS.find(([, n]) => `${n} (topic)`.toLowerCase() === v || n.toLowerCase() === v);
      if (st) { setState(st); q.value = ''; q.blur(); }
      else if (tp) location.href = `${tp[0]}#state=${encodeURIComponent(STATE)}`;
    };
    q.addEventListener('change', go);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    // close the Topics menu on a click elsewhere or on Escape
    const dd = links.querySelector('details');
    document.addEventListener('click', e => { if (dd.open && !dd.contains(e.target)) dd.open = false; });
    dd.addEventListener('keydown', e => { if (e.key === 'Escape') { dd.open = false; dd.querySelector('summary').focus(); } });
  }
  header();
  syncLinks();

  window.PW = { ready, hbars, tipAt, tipOff, mobile, inr, pct, ratio, cover, andList, getState, setState, syncLinks, bornNote, BORN, STATES, line, bandArea, smallLines, rangeSlider, multiLine, indiaMap, cardLine, gapNote, shapeOf, loadIndia,
    PLACES, BINS, RAMP, COLORS: { INK, MUTED, NAVY, HAIR, TINT, GREY, MID } };
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => window.PWdraw && window.PWdraw(), 150); });
})();

/* Tally marks (groups of four and a slash), drawn into any svg.tally with a little wobble. */
document.querySelectorAll('svg.tally').forEach(s => {
  let x = 6, h = ''; const r = a => (Math.random() - .5) * a;
  for (let g = 0; g < 10; g++) {
    const x0 = x;
    for (let i = 0; i < 4; i++) { h += `<line x1="${x + r(2)}" y1="${6 + r(3)}" x2="${x + r(3)}" y2="${40 + r(3)}"/>`; x += 10; }
    h += `<line x1="${x0 - 6 + r(2)}" y1="${34 + r(3)}" x2="${x - 2 + r(2)}" y2="${10 + r(3)}"/>`; x += 30;
  }
  s.innerHTML = `<g stroke="#0d0d0d" stroke-width="1.6" stroke-linecap="round">${h}</g>`;
});

/* Chart tools: download the chart as PNG, download the data shown as CSV, and a link and embed code for this chart alone.
   PW.tools(figure, { csv: () => [[head...], [row...], ...], link: () => url })
   PW.wide(series) turns [[name, [[year, value], ...]], ...] into a Year-by-name table.
   PW.embedMode(figure, n, fullUrl) shows only that figure, for an iframe. */
(function () {
  const P = window.PW;
  const slug = t => (t || 'chart').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').replace(/^(.{0,80})-.*$/, '$1');
  const num = v => (v == null || Number.isNaN(v) ? '' : Number.isInteger(v) ? v : +v.toFixed(2));
  const cell = v => { const s = String(typeof v === 'number' ? num(v) : v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const save = (blob, name) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const titleOf = fig => (fig.querySelector('.ct') || {}).textContent || document.title;

  /* PW.cite(title, years, url): the citation, and a BibTeX entry, for one chart, table or view.
     years: '1998 to 2024', '2024' or '2005 and 2024'; when missing, read from the page's footer source line. */
  const pageYears = () => { const m = ((document.querySelector('footer .end span') || {}).textContent || '').match(/(?:19|20)\d\d to (?:19|20)\d\d/); return m ? m[0] : ''; };
  // the years a chart covers, from its CSV: years in the header row or the first column
  P.yearsIn = rows => {
    const ys = (rows || []).flatMap((r, i) => (i ? [r[0]] : r)).map(v => String(v).match(/^((?:19|20)\d\d)\b/)).filter(Boolean).map(m => +m[1]);
    if (!ys.length) return '';
    const a = Math.min(...ys), b = Math.max(...ys);
    return a === b ? String(a) : `${a} to ${b}`;
  };
  P.cite = function (title, years, url) {
    const d = new Date(), when = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const yrs = years || pageYears(), t = String(title).trim().replace(/\.$/, '');
    const text = `PrisonWatch by ISignal. ${t}. Data: NCRB, Prison Statistics India${yrs ? ' ' + yrs : ''}. ${url}. Accessed ${when}.`;
    const tex = s => s.replace(/([%&#_$])/g, '\\$1');
    const key = 'prisonwatch_' + slug(t).replace(/-+/g, '_').slice(0, 40).replace(/_+$/, '') + '_' + d.getFullYear();
    const bib = `@misc{${key},\n  author       = {{ISignal}},\n  title        = {{${tex(t)}}},\n  howpublished = {PrisonWatch by ISignal},\n  year         = {${d.getFullYear()}},\n` +
      `  url          = {${url}},\n  note         = {Data: NCRB, Prison Statistics India${yrs ? ' ' + yrs : ''}. Accessed ${when}}\n}`;
    return { text, bib };
  };

  P.wide = function (series) {
    const ys = [...new Set(series.flatMap(([, a]) => a.map(d => d[0])))].sort((a, b) => a - b);
    const m = series.map(([, a]) => new Map(a.map(d => [d[0], d[1]])));
    return [['Year'].concat(series.map(d => d[0]))].concat(ys.map(y => [y].concat(m.map(x => x.get(y)))));
  };

  let lib;
  const loadLib = () => lib || (lib = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
    s.onload = () => ok(window.htmlToImage); s.onerror = no; document.head.appendChild(s);
  }));
  const SKIP = ['ftools', 'fmenu', 'range', 'embedbox'];

  async function png(fig, btn) {
    const was = btn.textContent; btn.textContent = 'Preparing…'; btn.disabled = true;
    const credit = document.createElement('p');
    credit.className = 'pngcredit'; credit.textContent = 'PrisonWatch by ISignal · isignal.in';
    fig.appendChild(credit);
    // hide the controls while the picture is taken, so they leave no gap
    const hid = [...fig.querySelectorAll(SKIP.map(c => '.' + c).join(','))].map(n => [n, n.style.display]);
    hid.forEach(([n]) => (n.style.display = 'none'));
    try {
      const h2i = await loadLib(), TAB = 34, PAD = 16;
      const bg = getComputedStyle(document.body).backgroundColor;
      const url = await h2i.toPng(fig, {
        pixelRatio: 2, backgroundColor: bg,
        width: fig.offsetWidth + PAD * 2, height: fig.offsetHeight + TAB + PAD,
        style: { margin: TAB + 'px ' + PAD + 'px ' + PAD + 'px' },
        filter: n => !(n.classList && SKIP.some(c => n.classList.contains(c))),
      });
      const blob = await (await fetch(url)).blob();
      save(blob, 'prisonwatch-' + slug(titleOf(fig)) + '.png');
    } catch (e) { console.error(e); alert('Sorry, the image could not be made in this browser.'); }
    hid.forEach(([n, d]) => (n.style.display = d));
    credit.remove(); btn.textContent = was; btn.disabled = false;
  }

  function csv(fig, rows) {
    if (!rows || !rows.length) return;
    const text = '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
    save(new Blob([text], { type: 'text/csv;charset=utf-8' }), 'prisonwatch-' + slug(titleOf(fig)) + '.csv');
  }

  function copy(btn, text) {
    const done = () => { const w = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = w), 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => {}); else done();
  }

  P.tools = function (fig, o) {
    const bar = document.createElement('div');
    bar.className = 'ftools';
    bar.innerHTML = '<button type="button" data-t="png">Download PNG</button><button type="button" data-t="csv">Download CSV</button><button type="button" data-t="embed" aria-expanded="false">Link and embed</button>';
    const box = document.createElement('div');
    box.className = 'embedbox'; box.hidden = true;
    box.innerHTML = '<label>Link to this chart<span><input type="text" readonly data-f="link"><button type="button" data-c="link">Copy</button></span></label>' +
      '<label>Embed code<span><textarea readonly rows="3" data-f="code"></textarea><button type="button" data-c="code">Copy</button></span></label>' +
      '<p>The chart keeps the filters you have chosen now.</p>';
    fig.appendChild(bar); fig.appendChild(box);
    const fill = () => {
      const url = o.link(), h = Math.ceil(fig.offsetHeight - bar.offsetHeight - box.offsetHeight + 70);
      box.querySelector('[data-f=link]').value = url;
      box.querySelector('[data-f=code]').value = '<iframe src="' + url + '" title="' + titleOf(fig).replace(/"/g, '&quot;') + '" width="100%" height="' + Math.max(420, h) + '" style="border:0" loading="lazy"></iframe>';
    };
    bar.querySelector('[data-t=png]').onclick = e => png(fig, e.currentTarget);
    bar.querySelector('[data-t=csv]').onclick = () => csv(fig, o.csv());
    bar.querySelector('[data-t=embed]').onclick = e => {
      box.hidden = !box.hidden; e.currentTarget.setAttribute('aria-expanded', !box.hidden);
      if (!box.hidden) fill();
    };
    box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { fill(); const f = box.querySelector('[data-f=' + b.dataset.c + ']'); f.select(); copy(b, f.value); });
    box.querySelectorAll('input,textarea').forEach(f => f.onfocus = () => f.select());
  };

  /* PW.menu(figure, { csv, link, cite }): a small "⋯" button with Table, CSV, Image, Link to this view and Cite this. */
  P.menu = function (fig, o) {
    const wrap = document.createElement('div');
    wrap.className = 'fmenu';
    wrap.innerHTML = '<button type="button" class="dots" aria-haspopup="true" aria-expanded="false" aria-label="Chart options">⋯</button>' +
      '<div class="fm" hidden><button type="button" data-t="table">Table</button><button type="button" data-t="csv">CSV</button>' +
      '<button type="button" data-t="png">Image</button><button type="button" data-t="link">Link to this view</button><button type="button" data-t="cite">Cite this</button></div>';
    fig.appendChild(wrap);
    const dots = wrap.querySelector('.dots'), fm = wrap.querySelector('.fm');
    const show = v => { fm.hidden = !v; dots.setAttribute('aria-expanded', v); };
    dots.onclick = e => { e.stopPropagation(); show(fm.hidden); };
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) show(false); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') { show(false); dots.focus(); } });
    // one panel under the chart, for the table, the link or the citation
    const box = document.createElement('div');
    box.className = 'embedbox'; box.hidden = true; fig.appendChild(box);
    let open = null;
    const panel = (k, html) => {
      if (open === k && !box.hidden) { box.hidden = true; open = null; return; }
      box.innerHTML = html; box.hidden = false; open = k;
      box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const f = box.querySelector('[data-f=' + b.dataset.c + ']'); f.select(); copy(b, f.value); });
      box.querySelectorAll('input,textarea').forEach(f => f.onfocus = () => f.select());
    };
    const escH = t => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const field = (lab, k, v, area) => `<label>${lab}<span>${area ? `<textarea readonly rows="${area === true ? 3 : area}" data-f="${k}">${escH(v)}</textarea>` : `<input type="text" readonly data-f="${k}" value="${escH(v)}">`}<button type="button" data-c="${k}">Copy</button></span></label>`;
    fm.onclick = e => {
      const t = e.target.dataset.t; if (!t) return; show(false);
      if (t === 'csv') csv(fig, o.csv());
      else if (t === 'png') png(fig, dots);
      else if (t === 'table') {
        const r = o.csv() || [];
        panel('table', `<div class="ftable"><table><thead><tr>${(r[0] || []).map(h => `<th scope="col">${escH(h)}</th>`).join('')}</tr></thead><tbody>` +
          r.slice(1).map(row => `<tr>${row.map((v, i) => i ? `<td>${escH(typeof v === 'number' ? num(v) : v)}</td>` : `<th scope="row">${escH(v)}</th>`).join('')}</tr>`).join('') + '</tbody></table></div>');
      } else if (t === 'link') {
        const url = o.link(), h = Math.max(420, Math.ceil(fig.offsetHeight + 40));
        panel('link', field('Link to this view', 'link', url) + (o.embed === false ? '' : field('Embed code', 'code', `<iframe src="${url}" title="${titleOf(fig).replace(/"/g, '&quot;')}" width="100%" height="${h}" style="border:0" loading="lazy"></iframe>`, true)) + '<p>The link keeps the place and options you have chosen now.</p>');
      } else if (t === 'cite') {
        const c = P.cite(titleOf(fig), o.years ? o.years() : P.yearsIn(o.csv()), o.link().replace(/([#&])embed=[^&]*&?/, '$1').replace(/[#&]$/, ''));
        panel('cite', field('Cite this', 'cite', c.text, true) + field('BibTeX', 'bib', c.bib, 8));
      }
    };
  };

  // this page's address with the given filters and the chart to embed
  P.embedLink = (params, key) => { const p = new URLSearchParams(params); p.delete('embed'); p.set('embed', key); return location.origin + location.pathname + '#' + p.toString(); };

  P.embedMode = function (fig, n, full) {
    document.body.classList.add('embed');
    fig.classList.add('emb-on');
    const sec = fig.closest('section'); if (sec) sec.classList.add('emb-on');
    fig.style.counterSet = 'file ' + n;
    const c = document.createElement('p');
    c.className = 'emb-credit';
    c.innerHTML = '<a href="' + full + '" target="_blank" rel="noopener">PrisonWatch by ISignal</a>';
    fig.appendChild(c);
  };
})();
