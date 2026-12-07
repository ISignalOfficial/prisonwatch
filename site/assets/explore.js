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
  // rules from scripts/rules.py, and how rates are computed (scripts/population.py)
  const RU = Object.assign({ small_min: 500, cover_min: 95, bns_year: 2024 }, X.rules);
  const RATE = X.rate || { by_year: false, years: [Y1], label: 'per 100,000 people (Census 2011)', source: 'Census 2011' };
  const RATE_PILL = 'Per 100,000 people' + (RATE.by_year ? '' : ` (${RATE.years[RATE.years.length - 1]})`);
  const DAY = 'NCRB counts prisoners on one day, 31 December. Many more people pass through jail as undertrials during a year.';

  // filters live in the address, so a view can be shared: #state=Delhi&cat=Convicts&g=Female&m=share&r1=2010-2024&y=2020&a=2005&b=2024
  const q = new URLSearchParams(location.hash.slice(1));
  const yr = (v, d) => (ys.includes(+v) ? +v : d);
  const rng = v => { const [a, b] = String(v || '').split('-').map(Number); return ys.includes(a) && ys.includes(b) && a < b ? [a, b] : [Y0, Y1]; };
  // Each chart has its own filters: changing one redraws only that chart. A shared link (cat, g) sets all three at load.
  const cat0 = c => (X.cats.includes(c) ? c : null), g0 = g => (X.genders && X.genders.includes(g) ? g : null);
  const CAT = cat0(q.get('cat')) || PG.cat || X.cats[0], G = g0(q.get('g')) || 'Total';
  // the state chosen for the whole site (PW.getState): chart 1 shows it, charts 2 and 3 mark it
  const S0 = P.getState(), own = s => (X.states.includes(s) ? s : 'India');
  const st = {
    state: own(S0),
    cat1: cat0(q.get('cat1')) || CAT, cat2: cat0(q.get('cat2')) || CAT, cat3: cat0(q.get('cat3')) || CAT,
    g1: g0(q.get('g1')) || G, g2: g0(q.get('g2')) || G, g3: g0(q.get('g3')) || G,
    p2: own(S0) === 'India' ? null : own(S0), p3: own(S0) === 'India' ? null : own(S0),
    m1: q.get('m1') === 'share' ? 'share' : 'n', m2: q.get('m2') === 'share' ? 'share' : 'n', m3: q.get('m3') === 'share' ? 'share' : 'n',
    r1: rng(q.get('r1')), r2: rng(q.get('r2')),
    y: yr(q.get('y'), Y1), a: yr(q.get('a'), Y0), b: yr(q.get('b'), Y1),
  };
  // which chart is embedded on its own (#...&embed=2), and the data each chart shows, for CSV
  const EMB = [1, 2, 3, 4].includes(+q.get('embed')) ? +q.get('embed') : 0;
  const CSV = {}, CY = {};
  const span = I => (I[0][0] === I[I.length - 1][0] ? String(I[0][0]) : `${I[0][0]} to ${I[I.length - 1][0]}`);
  const MEAS = { count: 'Number', share: 'Share (%)', rate: 'Per 100,000 people' };
  // the filters a chart reads while it draws
  let C = { cat: st.cat1, g: st.g1 };
  const save = () => {
    const p = new URLSearchParams({ state: P.getState() });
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
  // A breakdown share is of the undertrials whose detail was reported. On pages with PAGE.lfl (caste, religion, education)
  // that is the sum of the categories, so India's share is not lowered by states that gave no breakdown;
  // other pages divide by the Total row. reported(s, g, i) is that base when the state gave the breakdown, else null.
  const NC = X.cats.filter(c => c !== 'Total');
  const catSum = (s, g, i) => { const v = NC.map(c => raw(s, c, g)[i]); return v.some(x => x == null) ? null : d3.sum(v); };
  const den = (s, g, i) => (PG.lfl ? catSum(s, g, i) ?? raw(s, 'Total', g)[i] : raw(s, 'Total', g)[i]);
  const reported = (s, g, i) => (PG.lfl ? catSum(s, g, i) : NC.some(c => raw(s, c, g)[i] != null) ? raw(s, 'Total', g)[i] : null);
  function parts(kind, s, i) {
    const n = raw(s, C.cat, C.g)[i];
    if (n == null) return null;
    if (kind === 'count') return [n, 1];
    const den0 = kind === 'share' ? den(s, C.g, i) : (X.pop[s] || [])[i];
    return den0 ? [n, den0] : null;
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
  // the years each gender has figures (age by gender: 2005 to 2015 only; transgender from 2020)
  const GYRS = {};
  (X.genders || []).forEach(g => { GYRS[g] = g === 'Total' ? ys : ys.filter((y, i) => X.cats.concat('Total').some(c => X.states.some(s => raw(s, c, g)[i] != null))); });
  const gYears = g => GYRS[g] || ys;
  const gSpan = g => { const a = gYears(g); return [a[0], a[a.length - 1]]; };
  const clampR = (r, g) => { const [a, b] = gSpan(g), lo = Math.max(r[0], a), hi = Math.min(r[1], b); return lo <= hi ? [lo, hi] : null; };
  const gLimited = g => g !== 'Total' && gYears(g).length < ys.length;
  const gNote = g => { const [a, b] = gSpan(g); return `NCRB gives figures for ${GW[g].toLowerCase()} only ${b < Y1 ? `for ${a} to ${b}` : `from ${a}`}, so the years are limited to that.`; };
  // a single line, in place of a chart, saying why there is nothing to draw
  const nofig = (el, text) => { $(el).innerHTML = `<p class="bnote nofig">${text}</p>`; };
  const ANY = (kind, i) => places.some(s => val(kind, s, i) != null);
  // like-for-like: the share (or number) of cats in two years, over only the states that reported the breakdown in both.
  // Used when either year has a state that gave no breakdown (X.coverage); otherwise every state reported in both.
  const missingAt = y => (X.coverage && X.coverage[y] ? X.coverage[y][1].length : 0);
  const needLfl = (y0, y1) => !!(missingAt(y0) || missingAt(y1));
  function lfl(cs, y0, y1, kind = 'share', g = 'Total') {
    cs = [].concat(cs); const i0 = iy(y0), i1 = iy(y1); let n0 = 0, d0 = 0, n1 = 0, d1 = 0, k = 0;
    places.forEach(s => {
      const a = reported(s, g, i0), b = reported(s, g, i1); if (!a || !b) return;
      n0 += d3.sum(cs, c => raw(s, c, g)[i0]); n1 += d3.sum(cs, c => raw(s, c, g)[i1]); d0 += a; d1 += b; k++;
    });
    return k ? (kind === 'count' ? [n0, n1] : [n0 / d0 * 100, n1 / d1 * 100]) : null;
  }
  // a place with fewer than RU.small_min undertrials in a year is shown but not ranked
  const small = (s, i) => { const u = X.ut && X.ut[s] && X.ut[s][i]; return u != null && u < RU.small_min; };
  const heldAt = n => (['Delhi', 'Chandigarh'].includes(n) ? ' (Where They Are Held)' : '');
  const HELD = 'Undertrials are counted where they are held, not where they live. Delhi (Tihar) and Chandigarh hold people from neighbouring states.';
  // offences: from RU.bns_year NCRB counts IPC and BNS together; X.bns lists the heads flagged as new under the BNS
  const BY = X.bns && X.bns.length ? RU.bns_year : null;
  const BNS = `From ${RU.bns_year} NCRB counts IPC and BNS together. Some heads changed, so a change between ${RU.bns_year - 1} and ${RU.bns_year} can come from the new law, not from charges.`;
  const flagged = cats => [].concat(cats).some(c => (X.bns || []).includes(c));
  const lawIn = (y0, y1) => BY && y1 >= BY;
  const lawCross = (y0, y1, cats) => BY && y0 < BY && y1 >= BY && flagged(cats);
  const lawNote = (y0, y1, cats) => (lawIn(y0, y1) && flagged(cats) ? { [BY]: BNS } : null);
  const covAt = y => (X.coverage && X.coverage[y] ? X.coverage[y][0] : 100);

  // one continuous colour scale per measure, from every state and year, so the maps read the same across years.
  // It runs from 0 to a round number near the top (95th percentile); anything above takes the darkest shade.
  const round2 = v => (v > 0 ? +v.toPrecision(2) : 0);
  function scale(kind) {
    const yy = kind === 'rate' ? RATE.years : ys;
    const vals = places.flatMap(s => yy.map(y => val(kind, s, iy(y)))).filter(v => v != null).sort(d3.ascending);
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
  // change(cs): the share in Y0 and Y1, like-for-like when either year has states that gave no breakdown
  const change = (cs, y0 = Y0, y1 = Y1) => {
    const both = needLfl(y0, y1), v = both ? lfl(cs, y0, y1) : [pick([].concat(cs), y0), pick([].concat(cs), y1)];
    return { a: v ? v[0] : null, b: v ? v[1] : null, both };
  };
  const W = { Y: Y1, Y0, pct, ratio: (p, c) => P.ratio(p, c), up: (a, b) => moved(a, b).toLowerCase(), change,
    share: (cs, y = Y1) => pick([].concat(cs), y), lfl: (cs, y0 = Y0, y1 = Y1) => lfl(cs, y0, y1) || [null, null],
    cov: (y = Y1) => +covAt(y).toFixed(1), miss: (y = Y1) => (X.coverage && X.coverage[y] ? X.coverage[y][1] : []), andList: P.andList,
    words: n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] || String(n), first: cs => ys.find(y => pick([].concat(cs), y) != null) };
  const intro = typeof PG.intro === 'function' ? PG.intro(W) : PG.intro;

  // page frame
  const yearOpts = ys.slice().reverse();
  const sel = (k, lab) => `<label>${lab}<select data-k="${k}"></select></label>`;
  const gsel = k => (X.genders ? sel(k, 'Gender') : '');
  const more = inner => (inner ? `<details class="more"><summary>More options</summary><div class="cf">${inner}</div></details>` : '');
  const pill = (k, a, b) => `<div class="cm" role="group" aria-label="Show"><button type="button" data-mk="${k}" data-v="n">${a}</button><button type="button" data-mk="${k}" data-v="share">${b}</button></div>`;
  $('x').innerHTML = `
    <header class="head"><div class="col"><h1>${PG.title}</h1><p>${intro}</p><p class="seeplace" id="see" hidden></p></div></header>
    <section class="xsec first">
      <h2 id="h1"></h2><p class="dek">${PG.top ? 'The biggest ' + PG.catLabel.toLowerCase() + 's' : 'Every ' + PG.catLabel.toLowerCase().replace(/ \(.*\)/, '')} over time</p>
      <div class="cf">${sel('cat1', PG.catLabel)}${pill('m1', 'Number', 'Share')}</div>${more(gsel('g1') + '<div class="yrs"><span>Years</span><div id="r1"></div></div>')}
      <figure class="wide"><p class="ct" id="t1"></p><p class="cs" id="s1"></p><div id="c1"></div><p class="src"><b>Source:</b> ${PG.source}</p><p class="bnote" id="g1"></p></figure>
    </section>
    <section class="xsec">
      <h2 id="h2"></h2><p class="dek">Every state and Union Territory, every year</p>
      <div class="cf">${sel('cat2', PG.catLabel)}${pill('m2', 'Number', 'Share')}</div>${more(gsel('g2') + '<div class="yrs"><span>Years</span><div id="r2"></div></div>')}
      <figure class="wide"><p class="ct" id="t2"></p><p class="cs" id="s2"></p><div class="key" id="k2"></div><div id="c2"></div><p class="src"><b>Source:</b> ${PG.source}</p><p class="bnote" id="g2"></p></figure>
    </section>
    <section class="xsec">
      <h2>On the map</h2><p class="dek" id="d3"></p>
      <div class="cf">${sel('cat3', PG.catLabel)}${pill('m3', RATE_PILL, 'Share')}</div>${more(gsel('g3') + sel('y', 'Year'))}
      <figure class="wide"><p class="ct" id="t3"></p><p class="cs" id="s3"></p><div class="key" id="k3"></div><div class="mapone"><div id="c3"></div></div>
        <p class="bnote" id="n3"></p><p class="bnote">Maps show today's boundaries. Before a state or Union Territory was formed, it is shaded with the one it was part of.</p>
        <p class="src"><b>Source:</b> ${PG.source}; ${RATE.source} for rates per 100,000 people</p></figure>
      <div class="cf cmp" id="cmp"><span>Compare</span>${sel('a', 'First year')}<span>with</span>${sel('b', 'Second year')}</div>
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
    el.onchange = () => {
      if (k === 'state') { P.setState(el.value); return; }   // the site's state: the 'pw:state' listener redraws the page
      st[k] = ['y', 'a', 'b'].includes(k) ? +el.value : el.value;
      // a gender with fewer years narrows the years shown; going back restores them
      if (k === 'g1' || k === 'g2') {
        const r = 'r' + k[1], was = WIDE[k[1]] || st[r];
        if (gLimited(st[k])) { WIDE[k[1]] = was; const c = clampR(was, st[k]) || gSpan(st[k]); st[r] = c[0] < c[1] ? c : gSpan(st[k]); }
        else { st[r] = was; WIDE[k[1]] = null; }
        slider(+k[1]);
      }
      redraw(OWNER[k]);
    };
  });
  document.querySelectorAll('button[data-mk]').forEach(b => b.onclick = () => { st[b.dataset.mk] = b.dataset.v; redraw(OWNER[b.dataset.mk]); });
  const sync = () => {
    document.querySelectorAll('select[data-k]').forEach(el => { el.value = String(st[el.dataset.k]); });
    document.querySelectorAll('button[data-mk]').forEach(b => b.setAttribute('aria-pressed', st[b.dataset.mk] === b.dataset.v));
  };
  const WIDE = {};
  const slider = n => P.rangeSlider('#r' + n, ys, st['r' + n], r => { st['r' + n] = r; WIDE[n] = null; save(); if (n === 1) view1(); else view2(); });
  slider(1); slider(2);
  // the gender menu lists only the genders with figures in the years shown, and hides when there is only All
  function genders(k, has) {
    const el = document.querySelector(`select[data-k="${k}"]`); if (!el) return;
    const ok = X.genders.filter(g => g === 'Total' || has(g));
    if (!ok.includes(st[k])) st[k] = 'Total';
    el.innerHTML = ok.map(g => `<option value="${g}">${GW[g]}</option>`).join(''); el.value = st[k];
    el.closest('label').hidden = ok.length < 2;
  }
  // clicking a state marks it in that chart only
  const pick2 = s => { st.p2 = st.p2 === s ? null : s; view2(); };
  const pick3 = s => { st.p3 = st.p3 === s ? null : s; view3(); };

  // 1. One place, every category
  function view1() {
    genders('g1', g => !!clampR(st.r1, g));
    C = { cat: st.cat1, g: st.g1 };
    const kind = lineKind('m1'), fmt = FMT[kind], I = inR(clampR(st.r1, C.g) || st.r1);
    // long category lists (offences) show the biggest few in this place, plus the chosen one
    let cats = X.cats;
    if (PG.top && cats.length > PG.top) {
      const lastOf = c => { const v = raw(st.state, c, C.g); for (let j = I.length - 1; j >= 0; j--) if (v[I[j][1]] != null) return v[I[j][1]]; return -1; };
      cats = cats.slice().sort((p, q) => lastOf(q) - lastOf(p)).slice(0, PG.top);
      if (!cats.includes(C.cat)) cats.push(C.cat);
    }
    const ser = cats.map(c => [c, I.map(([y, i]) => {
      const n = raw(st.state, c, C.g)[i], t = den(st.state, C.g, i);
      return [y, n == null ? null : kind === 'count' ? n : t && n <= t ? (n / t) * 100 : null];
    })]);
    const pts = ser.find(d => d[0] === C.cat)[1].filter(p => p[1] != null), a = pts[0], b = pts[pts.length - 1];
    $('h1').textContent = st.state; CY[1] = span(I);
    // a state formed later (Telangana, 2014): say what it was part of, never an empty chart
    const born = P.BORN[st.state], bn = P.bornNote(st.state), r0 = I[0][0], r1 = I[I.length - 1][0];
    const bornLine = born && r0 < born[2] ? `${st.state}: ${bn.charAt(0).toLowerCase() + bn.slice(1)}; NCRB figures for ${st.state} start in ${born[2]}.` : '';
    if (!a) {
      $('t1').textContent = born && r1 < born[2] ? cap(bn) : `No Figures For ${catPhrase(C.cat)} In ${st.state} In These Years`;
      $('s1').textContent = '';
      $('c1').innerHTML = `<p class="bnote nofig">${born && r1 < born[2] ? `${bn}. NCRB figures for ${st.state} start in ${born[2]}: widen the years below, or pick ${born[0] || 'the two Union Territories'}.` : `NCRB has no figures for ${catPhrase(C.cat).toLowerCase()} in ${st.state} between ${r0} and ${r1}.`}</p>`;
      $('g1').textContent = ''; CSV[1] = [['Note'], [$('c1').textContent]];
      return;
    }
    // caste and religion for India: a change between two years counts only the states that reported in both
    const both = st.state === 'India' && a[0] !== b[0] && needLfl(a[0], b[0]) ? lfl(C.cat, a[0], b[0], kind, C.g) : null;
    const [va, vb] = both || [a[1], b[1]], tail = both ? ', Among States That Reported In Both Years' : '';
    $('t1').textContent = (kind === 'count'
      ? `${catPhrase(C.cat)} In ${st.state} ${moved(va, vb)} From ${fmt(va)} In ${a[0]} To ${fmt(vb)} In ${b[0]}`
      : `${catPhrase(C.cat)} Were ${fmt(vb)} Of ${cap(whole())} In ${st.state} In ${b[0]}, Against ${fmt(va)} In ${a[0]}`) + tail;
    $('s1').textContent = (kind === 'count' ? `Number of ${whole()}, by ${PG.catLabel.toLowerCase()}` : `% of ${whole()}, by ${PG.catLabel.toLowerCase()}`) + (cats.length < X.cats.length ? `: the ${PG.top} biggest in ${st.state}` + (cats.length > PG.top ? ' and the one you picked' : '') : '');
    const y0 = I[0][0], y1 = I[I.length - 1][0];
    const cov = X.coverage && st.state === 'India' ? P.cover(X.coverage, y0, y1, RU.cover_min) : { weak: {}, line: '' };
    // population shares (Census 2011) as dashed lines, on share charts of all undertrials
    const B = X.bench && kind === 'share' && C.g === 'Total' ? X.bench.places[st.state] : null;
    const refs = B ? cats.filter(c => B[c] != null).map(c => [c, B[c]]) : [];
    const benchNote = !X.bench || kind !== 'share' || C.g !== 'Total' ? '' : refs.length
      ? `Dashed lines: ${X.bench.label.charAt(0).toLowerCase() + X.bench.label.slice(1)}${Object.keys(X.bench.places).length === 1 ? '. Population share shown for India' : ''}.`
      : 'Population share shown for India.';
    $('g1').textContent = [gLimited(C.g) ? gNote(C.g) : '', bornLine, P.gapNote(ser.map(d => d[1])), cov.line, benchNote, lawIn(y0, y1) ? BNS : ''].filter(Boolean).join(' ');
    CSV[1] = P.wide(ser.map(([c, a]) => [c + (kind === 'share' ? ' (%)' : ''), a]));
    CSV[1][0][0] = `Year (${st.state}${C.g === 'Total' ? '' : ', ' + GW[C.g]})`;
    const max = d3.max(ser.flatMap(d => d[1]), p => p[1]) || 0, k = kind === 'count' && max >= 10000;
    P.multiLine('#c1', ser, { fmt, focus: C.cat, weak: cov.weak, mark: lawIn(y0, y1) ? [BY, 'IPC + BNS'] : null,
      yearNote: lawNote(y0, y1, cats), refs, refName: X.bench && X.bench.label,
      domain: bornLine ? [r0, r1] : null, before: bornLine ? [born[2], bn] : null,
      yTitle: kind === 'count' ? (k ? `${cap(whole())} (thousand)` : cap(whole())) : `% of ${whole()}`,
      yFmt: kind === 'count' ? (k ? v => v / 1000 : inr) : v => v + '%' });
  }

  // 2. One category in every state: a small line chart each, India dashed in every one
  function view2() {
    genders('g2', g => !!clampR(st.r2, g));
    C = { cat: st.cat2, g: st.g2 };
    const kind = lineKind('m2'), fmt = FMT[kind], I0 = inR(clampR(st.r2, C.g) || st.r2);
    const has = I0.filter(([, i]) => ANY(kind, i)), I = has.length ? I0.filter(([y]) => y >= has[0][0] && y <= has[has.length - 1][0]) : [];
    $('h2').textContent = catPhrase(C.cat);
    if (!I.length) {
      $('t2').textContent = `No Figures For ${catPhrase(C.cat)} Between ${I0[0][0]} And ${I0[I0.length - 1][0]}`; $('s2').textContent = ''; $('k2').innerHTML = '';
      nofig('c2', `NCRB published no figures for ${catPhrase(C.cat).toLowerCase()} in these years.${gLimited(C.g) ? ' ' + gNote(C.g) : ''} Pick other years under More options.`);
      $('g2').textContent = ''; CSV[2] = [['Note'], [$('c2').textContent]]; return;
    }
    CY[2] = span(I);
    const y0 = I[0][0], y1 = I[I.length - 1][0], cut = I0.filter(([y]) => y > y1).map(d => d[0]);
    const iLast = I[I.length - 1][1], sm = s => small(s, iLast);
    const rows = places.map(s => [s, I.map(([y, i]) => [y, val(kind, s, i)])]).filter(r => r[1][r[1].length - 1][1] != null)
      .sort((p, q) => sm(p[0]) - sm(q[0]) || q[1][q[1].length - 1][1] - p[1][p[1].length - 1][1] || p[0].localeCompare(q[0]));
    const both = rows.filter(r => r[1][0][1] != null), up = both.filter(r => r[1][r[1].length - 1][1] > r[1][0][1]).length;
    $('t2').textContent = y0 < y1 && both.length
      ? `${catPhrase(C.cat)} ${kind === 'count' ? 'Rose' : 'Rose As A Share'} In ${up} Of ${both.length} States And Union Territories Between ${y0} And ${y1}`
      : `${catPhrase(C.cat)} By State In ${y1}`;
    const share = kind === 'share';
    $('g2').textContent = [gLimited(C.g) ? gNote(C.g) : '', cut.length ? `No figures for ${cut.length > 1 ? cut[0] + ' to ' + cut[cut.length - 1] : cut[0]}, so the charts end in ${y1}.` : '', P.gapNote(rows.map(r => r[1])), lawIn(y0, y1) ? 'Dashed rule at ' + BY + ': IPC + BNS. ' + BNS : ''].filter(Boolean).join(' ');
    CSV[2] = [[`State or Union Territory (${catPhrase(C.cat)}, ${MEAS[kind]})`].concat(I.map(d => d[0]))]
      .concat([['India', I.map(([, i]) => val(kind, 'India', i))]].concat(rows).map(([s, a]) => [s].concat(a.map(p => (Array.isArray(p) ? p[1] : p)))));
    $('s2').textContent = share
      ? `% of ${whole()}, ${y0} to ${y1}. Every chart has the same scale. Dashed line is India. Sorted by ${y1}`
      : `Number of ${whole()}, ${y0} to ${y1}. Each chart has its own scale, so read the shape, not the height. Sorted by ${y1}`;
    $('k2').innerHTML = share ? '<span><i style="height:3px;background:#101a44"></i>State</span><span><i style="height:0;border-top:2px dashed #968e89"></i>India</span>' : '';
    P.smallLines('#c2', rows, { pick: st.p2, onPick: pick2, label: n => label(n) + (sm(n) ? ' (Small: not ranked)' : ''), fmt: kind === 'count' ? inr : v => v.toFixed(0) + '%',
      shared: share, mark: lawIn(y0, y1) ? [BY] : null, yearNote: lawNote(y0, y1, C.cat), ref: share ? I.map(([y, i]) => [y, val(kind, 'India', i)]) : null });
  }

  // 3. The map for one year, then two years side by side on the same scale
  function view3() {
    const kind = mapKind(), base = kind === 'rate' ? RATE.years : ys;
    const yNow = base.includes(st.y) ? st.y : base[base.length - 1];
    genders('g3', g => gYears(g).includes(yNow));
    C = { cat: st.cat3, g: st.g3 };
    // rates only for the years that have a population (RATE.years); a gender only for its own years; never a year with no figures
    const yo = base.filter(y => gYears(C.g).includes(y) && ANY(kind, iy(y))).reverse();
    const skipped = base.filter(y => gYears(C.g).includes(y) && !yo.includes(y));
    if (!yo.length) {
      $('t3').textContent = `No Figures For ${catPhrase(C.cat)} On The Map`; $('s3').textContent = ''; $('k3').innerHTML = ''; $('k4').innerHTML = '';
      nofig('c3', `NCRB has no ${kind === 'rate' ? 'rates' : 'figures'} for ${catPhrase(C.cat).toLowerCase()} in any state.`);
      ['c4a', 'c4b', 'm-a', 'm-b', 't4', 's4'].forEach(k => { $(k).innerHTML = ''; }); $('cmp').hidden = true; $('n3').textContent = '';
      CSV[3] = CSV[4] = [['Note'], [$('c3').textContent]]; return;
    }
    const fill = (k, keep) => {
      const el = document.querySelector(`select[data-k="${k}"]`);
      if (el.options.length !== yo.length) el.innerHTML = yo.map(v => `<option value="${v}">${v}</option>`).join('');
      if (!yo.includes(st[k])) st[k] = keep;
      el.value = st[k];
    };
    fill('y', yo[0]); fill('a', yo[yo.length - 1]); fill('b', yo[0]);
    if (st.a === st.b && yo.length > 1) { st.a = yo[yo.length - 1]; document.querySelector('select[data-k="a"]').value = st.a; }
    document.querySelector('select[data-k="y"]').closest('label').hidden = yo.length < 2;
    const oneYear = yo.length < 2;
    $('cmp').hidden = oneYear;
    save();
    const fmt = FMT[kind], sc = scale(kind), i = iy(st.y);
    CY[3] = String(st.y); CY[4] = `${Math.min(st.a, st.b)} and ${Math.max(st.a, st.b)}`;
    const unit = kind === 'rate' ? ' per 100,000 people' : '';
    $('d3').textContent = kind === 'rate' ? `${catPhrase(C.cat)} for every 100,000 people` : `${catPhrase(C.cat)} as a share of ${whole()}`;
    $('k3').innerHTML = sc.key; $('k4').innerHTML = sc.key;
    const all = places.map(s => [s, val(kind, s, i)]).filter(p => p[1] != null).sort((p, q) => q[1] - p[1]);
    const rk = all.filter(p => !small(p[0], i)), sm3 = all.filter(p => small(p[0], i)).map(p => p[0]);
    const india = val(kind, 'India', i);
    CSV[3] = [['State or Union Territory', `${catPhrase(C.cat)}, ${MEAS[kind]}, ${st.y}`], ['India', india]].concat(all);
    CSV[4] = [['State or Union Territory', `${catPhrase(C.cat)}, ${MEAS[kind]}, ${st.a}`, `${st.b}`]]
      .concat(['India'].concat(places).map(s => [s, val(kind, s, iy(st.a)), val(kind, s, iy(st.b))]).filter(r => r[1] != null || r[2] != null));
    $('t3').textContent = rk.length
      ? `${rk[0][0]}${kind === 'rate' ? heldAt(rk[0][0]) : ''} Had The Highest ${kind === 'rate' ? 'Rate' : 'Share'} Of ${catPhrase(C.cat)} In ${st.y}, ${fmt(rk[0][1])}${cap(unit)}` + (india != null ? `, Against ${fmt(india)} For India` : '')
      : `No Figures For ${st.y}`;
    $('s3').textContent = (kind === 'rate' ? `${catPhrase(C.cat)} ${RATE.label}` : `% of ${whole()}`) + `, ${st.y}`;
    const cross = lawCross(Math.min(st.a, st.b), Math.max(st.a, st.b), C.cat), law1 = BY && st.y === BY && flagged(C.cat);
    const tipFor = (g, j, cmp) => (n, v) => { const o = g.owner(n); return `${n}: ${fmt(v)}${unit}` + (o && small(o, j) ? '. Small: not ranked' : '') + ((cmp ? cross : law1) ? '. ' + BNS : ''); };
    const G = geo(kind, st.y);
    P.indiaMap('#c3', { pick: st.p3, outline: true, owner: G.owner, value: G.value, onPick: pick3, color: sc.color, tip: tipFor(G, i) });
    $('n3').textContent = [gLimited(C.g) ? gNote(C.g) : '', skipped.length ? `No figures for ${P.andList(skipped.map(String))}, so ${skipped.length > 1 ? 'those years are' : 'that year is'} not in the menu.` : '', kind === 'rate' ? HELD : '', sm3.length ? `Small: not ranked. ${P.andList(sm3)} held fewer than ${inr(RU.small_min)} undertrials in ${st.y}; shown on the map but not ranked.` : '', BY && kind && C.cat && flagged(C.cat) ? BNS : ''].filter(Boolean).join(' ');

    // compare two years
    if (oneYear) {
      $('t4').textContent = `Rates Are Shown For ${yo[0]} Only`;
      $('s4').textContent = `Rates ${RATE.label} are shown for the latest year only. Pick Share to compare two years.`;
      ['k4', 'c4a', 'c4b', 'm-a', 'm-b'].forEach(k => { $(k).innerHTML = ''; });
      CSV[4] = [['Note'], [$('s4').textContent]];
      return;
    }
    const [ea, la] = [Math.min(st.a, st.b), Math.max(st.a, st.b)];
    $('m-a').textContent = st.a; $('m-b').textContent = st.b;
    const ch = places.filter(s => !small(s, iy(ea)) && !small(s, iy(la))).map(s => [s, val(kind, s, iy(ea)), val(kind, s, iy(la))]).filter(p => p[1] != null && p[2] != null);
    if (st.a === st.b || !ch.length) { $('t4').textContent = 'Pick Two Different Years To Compare'; $('s4').textContent = ''; }
    else {
      const big = ch.slice().sort((p, q) => (q[2] - q[1]) - (p[2] - p[1]))[0], up = ch.filter(p => p[2] > p[1]).length;
      $('t4').textContent = `The ${kind === 'rate' ? 'Rate' : 'Share'} Of ${catPhrase(C.cat)} Rose In ${up} Of ${ch.length} States And Union Territories From ${ea} To ${la}, Most In ${big[0]}${kind === 'rate' ? heldAt(big[0]) : ''}`;
      $('s4').textContent = `${big[0]}: ${fmt(big[1])} in ${ea}, ${fmt(big[2])} in ${la}${unit}. Same colours as the map above`;
    }
    [['#c4a', st.a], ['#c4b', st.b]].forEach(([el, y]) => {
      const g = geo(kind, y);
      P.indiaMap(el, { pick: st.p3, outline: true, owner: g.owner, value: g.value, onPick: pick3, color: sc.color, tip: tipFor(g, iy(y), true) });
    });
  }

  // notes: the page's own, the selected place's gaps, and boundary changes
  const BOUND = [['Andhra Pradesh', 2014, 'Before 2014, Andhra Pradesh includes Telangana.'], ['Jammu and Kashmir', 2020, 'Before 2020, Jammu and Kashmir includes Ladakh.'],
    ['Madhya Pradesh', 2001, 'Before 2001, Madhya Pradesh includes Chhattisgarh.'], ['Bihar', 2001, 'Before 2001, Bihar includes Jharkhand.'],
    ['Uttar Pradesh', 2001, 'Before 2001, Uttar Pradesh includes Uttarakhand.']];
  function notes() {
    const out = [DAY].concat(PG.notes || []);
    BOUND.forEach(([s, y, t]) => { if (st.state === s && Y0 < y) out.push(t); });
    if (st.state === DNHDD) out.push('The two Union Territories merged in 2020; earlier years are listed separately.');
    const by = {};
    ys.forEach(y => { const n = X.notes[`${st.state}|${y}`]; if (n) (by[n] = by[n] || []).push(y); });
    Object.entries(by).forEach(([n, y]) => out.push(`${st.state}, ${y.join(', ')}: ${n}.`));
    $('notes').textContent = out.join(' ');
    const see = $('see'); see.hidden = !P.ready('place.html');
    see.innerHTML = `<a href="place.html#state=${encodeURIComponent(st.state)}" data-place>See ${st.state} in Places →</a>`;
  }

  // a More options panel with nothing left in it is hidden
  const tidy = () => document.querySelectorAll('details.more').forEach(d => { d.hidden = ![...d.querySelector('.cf').children].some(c => !c.hidden); });
  function draw() {
    if (document.documentElement.clientWidth < 200) return;
    save(); sync(); view1(); view2(); view3(); notes(); tidy();
  }
  // one chart only (1, 2 or 3); the notes follow the place in chart 1
  function redraw(v) {
    save(); sync();
    if (v === 1) { view1(); notes(); } else if (v === 2) view2(); else view3(); tidy();
  }
  window.PWdraw = draw;
  // a new state chosen anywhere on the page (header or chart 1) redraws every chart
  window.addEventListener('pw:state', e => {
    st.state = own(e.detail); st.p2 = st.p3 = st.state === 'India' ? null : st.state;
    draw();
  });
  draw();
  const FIGS = [...$('x').querySelectorAll('figure')];
  FIGS.forEach((f, k) => P.menu(f, { csv: () => CSV[k + 1], years: () => CY[k + 1], link: () => P.embedLink(location.hash.slice(1), k + 1) }));
  if (EMB) P.embedMode(FIGS[EMB - 1], EMB, location.href.replace(/([#&])embed=\d+/, '$1').replace(/&$/, ''));
  const name = () => document.querySelectorAll('figure').forEach(f => {
    const t = f.querySelector('.ct'), svg = f.querySelector('svg');
    if (t && svg) svg.setAttribute('aria-label', t.textContent);
  });
  name(); new MutationObserver(name).observe($('x'), { childList: true, subtree: true });
})();
