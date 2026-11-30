/* Explorer page: one dataset, one filter bar, three views.
   1. One place, every category over time (year slider under it).
   2. One category, every state and year as a heat table (year slider under it).
   3. One category on the India map for a chosen year, then two small maps to compare two years.
   Reads window.X (built by scripts/build_explore_data.py) and window.PAGE (the page's words). */
(function () {
  const X = window.X, PG = window.PAGE, P = window.PW, $ = id => document.getElementById(id);
  const inr = P.inr, pct = P.pct, ys = X.years, Y0 = ys[0], Y1 = ys[ys.length - 1];
  const SHORT = { 'Andaman and Nicobar Islands': 'A&N Islands', 'Dadra and Nagar Haveli and Daman and Diu': 'DNH & DD', 'Jammu and Kashmir': 'J&K' };
  const MOB = Object.assign({}, SHORT, { 'Arunachal Pradesh': 'Arunachal', 'Himachal Pradesh': 'Himachal', 'Dadra and Nagar Haveli': 'DNH',
    'Andhra Pradesh': 'Andhra', 'Madhya Pradesh': 'MP', 'Uttar Pradesh': 'UP' });
  const label = n => (P.mobile() ? MOB[n] : SHORT[n]) || n;
  const GW = { Total: 'All', Female: 'Women', Male: 'Men', Transgender: 'Transgender' };
  const moved = (a, b) => (b > a ? 'Rose' : b < a ? 'Fell' : 'Stayed');
  const cap = s => s.replace(/(^|\s)\S/g, c => c.toUpperCase());

  // filters live in the address, so a view can be shared: #state=Delhi&cat=Convicts&g=Female&m=share&r1=2010-2024&y=2020&a=2005&b=2024
  const q = new URLSearchParams(location.hash.slice(1));
  const yr = (v, d) => (ys.includes(+v) ? +v : d);
  const rng = v => { const [a, b] = String(v || '').split('-').map(Number); return ys.includes(a) && ys.includes(b) && a < b ? [a, b] : [Y0, Y1]; };
  // Each chart has its own filters: changing one redraws only that chart. A shared link (cat, g) sets all three at load.
  const cat0 = c => (X.cats.includes(c) ? c : null), g0 = g => (X.genders && X.genders.includes(g) ? g : null);
  const CAT = cat0(q.get('cat')) || PG.cat || X.cats[0], G = g0(q.get('g')) || 'Total';
  const st = {
    state: X.states.includes(q.get('state')) ? q.get('state') : 'India',
    cat1: cat0(q.get('cat1')) || CAT, cat2: cat0(q.get('cat2')) || CAT, cat3: cat0(q.get('cat3')) || CAT,
    g1: g0(q.get('g1')) || G, g2: g0(q.get('g2')) || G, g3: g0(q.get('g3')) || G,
    p2: null, p3: null,
    m1: q.get('m1') === 'share' ? 'share' : 'n', m2: q.get('m2') === 'share' ? 'share' : 'n', m3: q.get('m3') === 'share' ? 'share' : 'n',
    r1: rng(q.get('r1')), r2: rng(q.get('r2')),
    y: yr(q.get('y'), Y1), a: yr(q.get('a'), Y0), b: yr(q.get('b'), Y1),
  };
  // which chart is embedded on its own (#...&embed=2), and the data each chart shows, for CSV
  const EMB = [1, 2, 3, 4].includes(+q.get('embed')) ? +q.get('embed') : 0;
  const CSV = {};
  const MEAS = { count: 'Number', share: 'Share (%)', rate: 'Per 100,000 people' };
  // the filters a chart reads while it draws
  let C = { cat: st.cat1, g: st.g1 };
  const save = () => {
    const p = new URLSearchParams({ state: st.state });
    ['cat1', 'cat2', 'cat3'].forEach(k => { if (st[k] !== CAT) p.set(k, st[k]); });
    if (X.genders) ['g1', 'g2', 'g3'].forEach(k => { if (st[k] !== 'Total') p.set(k, st[k]); });
    ['m1', 'm2', 'm3'].forEach(k => { if (st[k] === 'share') p.set(k, 'share'); });
    ['r1', 'r2'].forEach(k => { if (st[k][0] !== Y0 || st[k][1] !== Y1) p.set(k, st[k].join('-')); });
    if (st.y !== Y1) p.set('y', st.y);
    if (st.a !== Y0 || st.b !== Y1) { p.set('a', st.a); p.set('b', st.b); }
    if (EMB) p.set('embed', EMB);
    history.replaceState(null, '', '#' + p.toString());
  };

  // Numbers. kind: 'count', 'share' (% of the Total row) or 'rate' (per 100,000 people, Census 2011)
  const raw = (s, c, g) => X.d[`${s}|${c}|${g}`] || [];
  function parts(kind, s, i) {
    const n = raw(s, C.cat, C.g)[i];
    if (n == null) return null;
    if (kind === 'count') return [n, 1];
    const den = kind === 'share' ? raw(s, 'Total', C.g)[i] : (X.pop[s] || [])[i];
    return den ? [n, den] : null;
  }
  const MULT = { count: 1, share: 100, rate: 1e5 };
  // a share above 100% means the source row does not add up (NCRB Lakshadweep 2005): leave it out
  const val = (kind, s, i) => { const p = parts(kind, s, i); if (!p) return null; const v = (p[0] / p[1]) * MULT[kind]; return kind === 'share' && v > 100 ? null : v; };
  const FMT = { count: inr, share: pct, rate: v => v.toFixed(1) };
  const KEYF = { count: inr, share: v => v + '%', rate: v => String(v) };
  const lineKind = k => (st[k] === 'n' ? 'count' : 'share');
  const mapKind = () => (st.m3 === 'n' ? 'rate' : 'share');
  const iy = y => ys.indexOf(y);
  const inR = r => ys.map((y, i) => [y, i]).filter(([y]) => y >= r[0] && y <= r[1]);
  const gw = () => (C.g === 'Total' ? '' : GW[C.g] + ' ');
  const catPhrase = c => gw() + (PG.catTitle ? PG.catTitle(c) : c);
  const whole = () => (C.g === 'Total' ? PG.wholeOf : `${GW[C.g].toLowerCase()} ${PG.wholeOf}`);
  const places = X.states.filter(s => s !== 'India');

  // one continuous colour scale per measure, from every state and year, so the maps read the same across years.
  // It runs from 0 to a round number near the top (95th percentile); anything above takes the darkest shade.
  const round2 = v => (v > 0 ? +v.toPrecision(2) : 0);
  function scale(kind) {
    const vals = places.flatMap(s => ys.map((y, i) => val(kind, s, i))).filter(v => v != null).sort(d3.ascending);
    const hi = round2(d3.quantile(vals, 0.95)) || 1;
    const color = d3.scaleSequential(d3.interpolateRgbBasis(P.RAMP)).domain([0, hi]).clamp(true);
    const f = KEYF[kind];
    const key = `<div class="ckey"><div class="cbar" style="background:linear-gradient(to right,${d3.range(0, 1.01, 0.1).map(t => color(t * hi)).join(',')})"></div>
      <div class="cticks"><span>${f(0)}</span><span>${f(round2(hi / 2))}</span><span>${f(hi)} and above</span></div></div>`;
    return { color, key };
  }

  // today's map shapes, and which row of data covers each in a given year
  const SPLITS = { Telangana: ['Andhra Pradesh', 2014], Chhattisgarh: ['Madhya Pradesh', 2001], Jharkhand: ['Bihar', 2001],
    Uttarakhand: ['Uttar Pradesh', 2001], Ladakh: ['Jammu and Kashmir', 2020] };
  const DNHDD = 'Dadra and Nagar Haveli and Daman and Diu', OLD = ['Dadra and Nagar Haveli', 'Daman and Diu'];
  function geo(kind, y) {
    const i = iy(y), has = s => parts(kind, s, i) != null;
    const owner = n => {
      if (has(n)) return n;
      if (n === DNHDD && y < 2020) return OLD.find(has) || null;
      if (SPLITS[n] && y < SPLITS[n][1] && has(SPLITS[n][0])) return SPLITS[n][0];
      return null;
    };
    const value = n => {
      if (n === DNHDD && y < 2020) {   // the two UTs together
        const ps = OLD.map(o => parts(kind, o, i)).filter(Boolean);
        return ps.length ? (d3.sum(ps, p => p[0]) / d3.sum(ps, p => p[1])) * MULT[kind] : null;
      }
      const o = owner(n); return o ? val(kind, o, i) : null;
    };
    return { owner, value };
  }

  // numbers for the page's opening sentence: % of India's undertrials in a year, of those whose category was reported
  const others = X.cats.filter(c => c !== 'Total');
  const pick = (cs, y) => { const i = iy(y), sum = list => list.reduce((t, c) => (t == null || raw('India', c, 'Total')[i] == null ? null : t + raw('India', c, 'Total')[i]), 0);
    const n = sum(cs), d = sum(others); return n != null && d ? (n / d) * 100 : null; };
  const W = { Y: Y1, Y0, pct, ratio: (p, c) => P.ratio(p, c), up: (a, b) => moved(a, b).toLowerCase(),
    share: (cs, y = Y1) => pick([].concat(cs), y), first: cs => ys.find(y => pick([].concat(cs), y) != null) };
  const intro = typeof PG.intro === 'function' ? PG.intro(W) : PG.intro;

  // page frame
  const yearOpts = ys.slice().reverse();
  const sel = (k, lab) => `<label>${lab}<select data-k="${k}"></select></label>`;
  const gsel = k => (X.genders ? sel(k, 'Gender') : '');
  const pill = (k, a, b) => `<div class="cm" role="group" aria-label="Show"><button type="button" data-mk="${k}" data-v="n">${a}</button><button type="button" data-mk="${k}" data-v="share">${b}</button></div>`;
  $('x').innerHTML = `
    <header class="head"><div class="col"><h1>${PG.title}</h1><p>${intro}</p></div></header>
    <section class="xsec first">
      <h2 id="h1"></h2><p class="dek">${PG.top ? 'The biggest ' + PG.catLabel.toLowerCase() + 's' : 'Every ' + PG.catLabel.toLowerCase().replace(/ \(.*\)/, '')} over time</p>
      <div class="cf">${sel('state', 'State or Union Territory')}${sel('cat1', PG.catLabel)}${gsel('g1')}${pill('m1', 'Number', 'Share')}</div>
      <figure class="wide"><p class="ct" id="t1"></p><p class="cs" id="s1"></p><div id="c1"></div><div id="r1"></div><p class="src"><b>Source:</b> ${PG.source}</p><p class="bnote" id="g1"></p></figure>
    </section>
    <section class="xsec">
      <h2 id="h2"></h2><p class="dek">Every state and Union Territory, every year</p>
      <div class="cf">${sel('cat2', PG.catLabel)}${gsel('g2')}${pill('m2', 'Number', 'Share')}</div>
      <figure class="wide"><p class="ct" id="t2"></p><p class="cs" id="s2"></p><div class="key" id="k2"></div><div id="c2"></div><div id="r2"></div><p class="src"><b>Source:</b> ${PG.source}</p><p class="bnote" id="g2"></p></figure>
    </section>
    <section class="xsec">
      <h2>On the map</h2><p class="dek" id="d3"></p>
      <div class="cf">${sel('cat3', PG.catLabel)}${gsel('g3')}${sel('y', 'Year')}${pill('m3', 'Per 100,000 people', 'Share')}</div>
      <figure class="wide"><p class="ct" id="t3"></p><p class="cs" id="s3"></p><div class="key" id="k3"></div><div class="mapone"><div id="c3"></div></div>
        <p class="bnote">Maps show today's boundaries. Before a state or Union Territory was formed, it is shaded with the one it was part of.</p>
        <p class="src"><b>Source:</b> ${PG.source}; Census 2011 for rates per 100,000 people</p></figure>
      <div class="cf cmp"><span>Compare</span>${sel('a', 'First year')}<span>with</span>${sel('b', 'Second year')}</div>
      <figure class="wide"><p class="ct" id="t4"></p><p class="cs" id="s4"></p><div class="key" id="k4"></div>
        <div class="maptwo"><div><p class="mt" id="m-a"></p><div id="c4a"></div></div><div><p class="mt" id="m-b"></p><div id="c4b"></div></div></div>
        <p class="src"><b>Source:</b> ${PG.source}</p></figure>
    </section>
    <div class="wide"><p class="bnote" id="notes"></p></div>`;

  // each control belongs to one chart, and only that chart redraws
  const CATS = [X.cats, v => v], GS = [X.genders || [], g => GW[g]], YRS = [yearOpts, v => v];
  const OPTS = { state: [X.states, v => v], cat1: CATS, cat2: CATS, cat3: CATS, g1: GS, g2: GS, g3: GS, y: YRS, a: YRS, b: YRS };
  const OWNER = { state: 1, cat1: 1, g1: 1, m1: 1, cat2: 2, g2: 2, m2: 2, cat3: 3, g3: 3, y: 3, m3: 3, a: 3, b: 3 };
  document.querySelectorAll('select[data-k]').forEach(el => {
    const k = el.dataset.k, [items, name] = OPTS[k];
    el.innerHTML = items.map(v => `<option value="${v}">${name(v)}</option>`).join('');
    el.onchange = () => { st[k] = ['y', 'a', 'b'].includes(k) ? +el.value : el.value; redraw(OWNER[k]); };
  });
  document.querySelectorAll('button[data-mk]').forEach(b => b.onclick = () => { st[b.dataset.mk] = b.dataset.v; redraw(OWNER[b.dataset.mk]); });
  const sync = () => {
    document.querySelectorAll('select[data-k]').forEach(el => { el.value = String(st[el.dataset.k]); });
    document.querySelectorAll('button[data-mk]').forEach(b => b.setAttribute('aria-pressed', st[b.dataset.mk] === b.dataset.v));
  };
  P.rangeSlider('#r1', ys, st.r1, r => { st.r1 = r; save(); view1(); });
  P.rangeSlider('#r2', ys, st.r2, r => { st.r2 = r; save(); view2(); });
  // clicking a state marks it in that chart only
  const pick2 = s => { st.p2 = st.p2 === s ? null : s; view2(); };
  const pick3 = s => { st.p3 = st.p3 === s ? null : s; view3(); };

  // 1. One place, every category
  function view1() {
    C = { cat: st.cat1, g: st.g1 };
    const kind = lineKind('m1'), fmt = FMT[kind], I = inR(st.r1);
    // long category lists (offences) show the biggest few in this place, plus the chosen one
    let cats = X.cats;
    if (PG.top && cats.length > PG.top) {
      const lastOf = c => { const v = raw(st.state, c, C.g); for (let j = I.length - 1; j >= 0; j--) if (v[I[j][1]] != null) return v[I[j][1]]; return -1; };
      cats = cats.slice().sort((p, q) => lastOf(q) - lastOf(p)).slice(0, PG.top);
      if (!cats.includes(C.cat)) cats.push(C.cat);
    }
    const ser = cats.map(c => [c, I.map(([y, i]) => {
      const n = raw(st.state, c, C.g)[i], t = raw(st.state, 'Total', C.g)[i];
      return [y, n == null ? null : kind === 'count' ? n : t && n <= t ? (n / t) * 100 : null];
    })]);
    const pts = ser.find(d => d[0] === C.cat)[1].filter(p => p[1] != null), a = pts[0], b = pts[pts.length - 1];
    $('h1').textContent = st.state;
    if (!a) { $('t1').textContent = `No Figures For ${catPhrase(C.cat)} In ${st.state} In These Years`; $('s1').textContent = ''; $('c1').innerHTML = ''; return; }
    $('t1').textContent = kind === 'count'
      ? `${catPhrase(C.cat)} In ${st.state} ${moved(a[1], b[1])} From ${fmt(a[1])} In ${a[0]} To ${fmt(b[1])} In ${b[0]}`
      : `${catPhrase(C.cat)} Were ${fmt(b[1])} Of ${cap(whole())} In ${st.state} In ${b[0]}, Against ${fmt(a[1])} In ${a[0]}`;
    $('s1').textContent = (kind === 'count' ? `Number of ${whole()}, by ${PG.catLabel.toLowerCase()}` : `% of ${whole()}, by ${PG.catLabel.toLowerCase()}`) + (cats.length < X.cats.length ? `: the ${PG.top} biggest in ${st.state}` + (cats.length > PG.top ? ' and the one you picked' : '') : '');
    $('g1').textContent = P.gapNote(ser.map(d => d[1]));
    CSV[1] = P.wide(ser.map(([c, a]) => [c + (kind === 'share' ? ' (%)' : ''), a]));
    CSV[1][0][0] = `Year (${st.state}${C.g === 'Total' ? '' : ', ' + GW[C.g]})`;
    const max = d3.max(ser.flatMap(d => d[1]), p => p[1]) || 0, k = kind === 'count' && max >= 10000;
    P.multiLine('#c1', ser, { fmt, focus: C.cat,
      yTitle: kind === 'count' ? (k ? `${cap(whole())} (thousand)` : cap(whole())) : `% of ${whole()}`,
      yFmt: kind === 'count' ? (k ? v => v / 1000 : inr) : v => v + '%' });
  }

  // 2. One category in every state: a small line chart each, India dashed in every one
  function view2() {
    C = { cat: st.cat2, g: st.g2 };
    const kind = lineKind('m2'), fmt = FMT[kind], I = inR(st.r2), y0 = I[0][0], y1 = I[I.length - 1][0];
    $('h2').textContent = catPhrase(C.cat);
    const rows = places.map(s => [s, I.map(([y, i]) => [y, val(kind, s, i)])]).filter(r => r[1][r[1].length - 1][1] != null)
      .sort((p, q) => q[1][q[1].length - 1][1] - p[1][p[1].length - 1][1] || p[0].localeCompare(q[0]));
    const both = rows.filter(r => r[1][0][1] != null), up = both.filter(r => r[1][r[1].length - 1][1] > r[1][0][1]).length;
    $('t2').textContent = y0 < y1 && both.length
      ? `${catPhrase(C.cat)} ${kind === 'count' ? 'Rose' : 'Rose As A Share'} In ${up} Of ${both.length} States And Union Territories Between ${y0} And ${y1}`
      : `${catPhrase(C.cat)} By State In ${y1}`;
    const share = kind === 'share';
    $('g2').textContent = P.gapNote(rows.map(r => r[1]));
    CSV[2] = [[`State or Union Territory (${catPhrase(C.cat)}, ${MEAS[kind]})`].concat(I.map(d => d[0]))]
      .concat([['India', I.map(([, i]) => val(kind, 'India', i))]].concat(rows).map(([s, a]) => [s].concat(a.map(p => (Array.isArray(p) ? p[1] : p)))));
    $('s2').textContent = share
      ? `% of ${whole()}, ${y0} to ${y1}. Every chart has the same scale. Dashed line is India. Sorted by ${y1}`
      : `Number of ${whole()}, ${y0} to ${y1}. Each chart has its own scale, so read the shape, not the height. Sorted by ${y1}`;
    $('k2').innerHTML = share ? '<span><i style="height:3px;background:#101a44"></i>State</span><span><i style="height:0;border-top:2px dashed #968e89"></i>India</span>' : '';
    P.smallLines('#c2', rows, { pick: st.p2, onPick: pick2, label, fmt: kind === 'count' ? inr : v => v.toFixed(0) + '%',
      shared: share, ref: share ? I.map(([y, i]) => [y, val(kind, 'India', i)]) : null });
  }

  // 3. The map for one year, then two years side by side on the same scale
  function view3() {
    C = { cat: st.cat3, g: st.g3 };
    const kind = mapKind(), fmt = FMT[kind], sc = scale(kind), i = iy(st.y);
    const unit = kind === 'rate' ? ' per 100,000 people' : '';
    $('d3').textContent = kind === 'rate' ? `${catPhrase(C.cat)} for every 100,000 people` : `${catPhrase(C.cat)} as a share of ${whole()}`;
    $('k3').innerHTML = sc.key; $('k4').innerHTML = sc.key;
    const rk = places.map(s => [s, val(kind, s, i)]).filter(p => p[1] != null).sort((p, q) => q[1] - p[1]);
    const india = val(kind, 'India', i);
    CSV[3] = [['State or Union Territory', `${catPhrase(C.cat)}, ${MEAS[kind]}, ${st.y}`], ['India', india]].concat(rk);
    CSV[4] = [['State or Union Territory', `${catPhrase(C.cat)}, ${MEAS[kind]}, ${st.a}`, `${st.b}`]]
      .concat(['India'].concat(places).map(s => [s, val(kind, s, iy(st.a)), val(kind, s, iy(st.b))]).filter(r => r[1] != null || r[2] != null));
    $('t3').textContent = rk.length
      ? `${rk[0][0]} Had The Highest ${kind === 'rate' ? 'Rate' : 'Share'} Of ${catPhrase(C.cat)} In ${st.y}, ${fmt(rk[0][1])}${cap(unit)}` + (india != null ? `, Against ${fmt(india)} For India` : '')
      : `No Figures For ${st.y}`;
    $('s3').textContent = (kind === 'rate' ? `${catPhrase(C.cat)} per 100,000 people (population from Census 2011)` : `% of ${whole()}`) + `, ${st.y}`;
    const tip = (n, v) => `${n}: ${fmt(v)}${unit}`;
    const G = geo(kind, st.y);
    P.indiaMap('#c3', { pick: st.p3, outline: true, owner: G.owner, value: G.value, onPick: pick3, color: sc.color, tip });

    // compare two years
    const [ea, la] = [Math.min(st.a, st.b), Math.max(st.a, st.b)];
    $('m-a').textContent = st.a; $('m-b').textContent = st.b;
    const ch = places.map(s => [s, val(kind, s, iy(ea)), val(kind, s, iy(la))]).filter(p => p[1] != null && p[2] != null);
    if (st.a === st.b || !ch.length) { $('t4').textContent = 'Pick Two Different Years To Compare'; $('s4').textContent = ''; }
    else {
      const big = ch.slice().sort((p, q) => (q[2] - q[1]) - (p[2] - p[1]))[0], up = ch.filter(p => p[2] > p[1]).length;
      $('t4').textContent = `The ${kind === 'rate' ? 'Rate' : 'Share'} Of ${catPhrase(C.cat)} Rose In ${up} Of ${ch.length} States And Union Territories From ${ea} To ${la}, Most In ${big[0]}`;
      $('s4').textContent = `${big[0]}: ${fmt(big[1])} in ${ea}, ${fmt(big[2])} in ${la}${unit}. Same colours as the map above`;
    }
    [['#c4a', st.a], ['#c4b', st.b]].forEach(([el, y]) => {
      const g = geo(kind, y);
      P.indiaMap(el, { pick: st.p3, outline: true, owner: g.owner, value: g.value, onPick: pick3, color: sc.color, tip });
    });
  }

  // notes: the page's own, the selected place's gaps, and boundary changes
  const BOUND = [['Andhra Pradesh', 2014, 'Before 2014, Andhra Pradesh includes Telangana.'], ['Jammu and Kashmir', 2020, 'Before 2020, Jammu and Kashmir includes Ladakh.'],
    ['Madhya Pradesh', 2001, 'Before 2001, Madhya Pradesh includes Chhattisgarh.'], ['Bihar', 2001, 'Before 2001, Bihar includes Jharkhand.'],
    ['Uttar Pradesh', 2001, 'Before 2001, Uttar Pradesh includes Uttarakhand.']];
  function notes() {
    const out = (PG.notes || []).slice();
    BOUND.forEach(([s, y, t]) => { if (st.state === s && Y0 < y) out.push(t); });
    if (st.state === DNHDD) out.push('The two Union Territories merged in 2020; earlier years are listed separately.');
    const by = {};
    ys.forEach(y => { const n = X.notes[`${st.state}|${y}`]; if (n) (by[n] = by[n] || []).push(y); });
    Object.entries(by).forEach(([n, y]) => out.push(`${st.state}, ${y.join(', ')}: ${n}.`));
    $('notes').textContent = out.join(' ');
  }

  function draw() {
    if (document.documentElement.clientWidth < 200) return;
    save(); sync(); view1(); view2(); view3(); notes();
  }
  // one chart only (1, 2 or 3); the notes follow the place in chart 1
  function redraw(v) {
    save(); sync();
    if (v === 1) { view1(); notes(); } else if (v === 2) view2(); else view3();
  }
  window.PWdraw = draw;
  draw();
  const FIGS = [...$('x').querySelectorAll('figure')];
  FIGS.forEach((f, k) => P.tools(f, { csv: () => CSV[k + 1], link: () => P.embedLink(location.hash.slice(1), k + 1) }));
  if (EMB) P.embedMode(FIGS[EMB - 1], EMB, location.href.replace(/([#&])embed=\d+/, '$1').replace(/&$/, ''));
  const name = () => document.querySelectorAll('figure').forEach(f => {
    const t = f.querySelector('.ct'), svg = f.querySelector('svg');
    if (t && svg) svg.setAttribute('aria-label', t.textContent);
  });
  name(); new MutationObserver(name).observe($('x'), { childList: true, subtree: true });
})();
