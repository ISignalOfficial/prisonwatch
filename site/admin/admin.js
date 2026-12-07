/* PrisonWatch data desk.
   1. Sign in with GitHub, through the sign-in service (worker/signin.js) and the PrisonWatch GitHub App, which is
      installed on this repository only. The service sends the browser back here with #token=...; the token is
      taken out of the address bar at once and kept in sessionStorage only (gone when the tab closes).
   2. The chosen sheets go to the data-update branch in one commit. The "Check data" workflow checks them,
      rebuilds the site's data on that branch and writes data/report.json.
   3. Publish merges data-update into main, which runs the "Publish site" workflow. Discard deletes the branch. */
(function () {
  const REPO = 'ISignalOfficial/prisonwatch';
  const SIGNIN = '';   // address of the sign-in service, e.g. https://prisonwatch-signin.example.workers.dev
  const SITE = 'https://isignalofficial.github.io/prisonwatch/';
  const BRANCH = 'data-update';
  const API = 'https://api.github.com';
  const SHEETS = [
    ['headline', 'Headline totals', 'NCRB’s total undertrials and total prisoners, one row a year'],
    ['inmate_population', 'Inmate population', 'Undertrials, convicts, detenues and others, by gender'],
    ['confinement_duration', 'Confinement duration', 'How long undertrials have been held, by gender'],
    ['education', 'Education', 'How much schooling undertrials have'],
    ['age', 'Age', 'Age groups (by gender up to 2015)'],
    ['religion', 'Religion', 'Hindu, Muslim, Sikh, Christian and others'],
    ['caste', 'Caste', 'SC, ST, OBC and others'],
    ['offences', 'Offences', 'Charges under the IPC and the BNS'],
    // optional: the site works without them
    ['population', 'Population (optional)', 'Population of each state, every year, for rates per 100,000 people', 'Columns: year, state, population, source'],
    ['benchmarks', 'Population shares', 'Each caste and religion group’s share of India’s population (Census 2011)'],
    ['census2011_groups', 'State population shares (optional)', 'Each group’s share of each state’s population', 'Columns: state, group, share'],
  ];
  const $ = id => document.getElementById(id);
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const chosen = {};
  // ---------- sign-in token: read it from the address before anything else, then wipe the address ----------
  const back = new URLSearchParams(location.hash.slice(1));
  const returned = back.has('token') || back.has('error');
  if (returned) history.replaceState(null, '', location.pathname + location.search);
  let token = sessionStorage.getItem('pw-token'), pending = false;

  function say(id, text, bad, busy) {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('bad', !!bad);
    el.classList.toggle('wait', !!busy);
  }

  // ---------- GitHub ----------
  async function gh(path, opts = {}) {
    const r = await fetch(API + path, Object.assign({}, opts, {
      headers: Object.assign({ Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
        opts.body ? { 'Content-Type': 'application/json' } : {}),
    }));
    if (r.status === 401) { signOut(); throw new Error('Your sign-in has expired. Please sign in again.'); }
    if (r.status === 404 && path === `/repos/${REPO}`) { const e = new Error(`The PrisonWatch GitHub App cannot see ${REPO}. Ask ISignal to install the app on the repository and to give this account write access.`); e.status = 404; throw e; }
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((j && j.message) || `GitHub said ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  const post = (path, body, method = 'POST') => gh(path, { method, body: JSON.stringify(body) });
  const branchSha = () => gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`).then(r => r.object.sha, e => { if (e.status === 404) return null; throw e; });

  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const unb64 = t => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0)));

  // ---------- sign in ----------
  if (returned) {
    const okState = back.get('state') && back.get('state') === sessionStorage.getItem('pw-state');
    sessionStorage.removeItem('pw-state');
    if (okState && back.get('token')) {
      token = back.get('token');
      sessionStorage.setItem('pw-token', token);
      const life = Number(back.get('expires_in'));
      if (life > 0) sessionStorage.setItem('pw-expires', String(Date.now() + life * 1000));
    } else say('m-in', back.get('error') ? `Sign-in did not work: ${back.get('error')}` : 'Sign-in did not work. Please try again.', true);
  }
  // GitHub App tokens last eight hours; past that, ask for a fresh sign-in
  if (token && Number(sessionStorage.getItem('pw-expires')) && Date.now() > Number(sessionStorage.getItem('pw-expires')) - 60e3) {
    signOut();
    say('m-in', 'Your sign-in has expired. Please sign in again.', true);
  }
  $('signin').onclick = () => {
    if (!SIGNIN) { say('m-in', 'Sign-in is not set up yet. The web team needs to add the sign-in service address to admin.js.', true); return; }
    const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('pw-state', state);
    location.href = `${SIGNIN}/login?state=${state}`;
  };
  function signOut() {
    // ask GitHub to cancel the token too, so a copy of it stops working; the page does not wait for the answer
    if (token && SIGNIN) fetch(`${SIGNIN}/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), keepalive: true }).catch(() => {});
    token = null;
    ['pw-token', 'pw-expires', 'pw-state'].forEach(k => sessionStorage.removeItem(k));
    $('who').innerHTML = '';
    $('signin').hidden = false; $('signout').hidden = true;
    $('f-up').hidden = true; $('f-rep').hidden = true;
  }
  $('signout').onclick = () => { signOut(); say('m-in', 'Signed out.'); };

  async function start() {
    if (!token) return;
    say('m-in', 'Checking your access', false, true);
    try {
      const [me, repo] = await Promise.all([gh('/user'), gh(`/repos/${REPO}`)]);
      $('who').innerHTML = `<img src="${esc(me.avatar_url)}" alt="">Signed in as <b>${esc(me.login)}</b>`;
      $('signin').hidden = true; $('signout').hidden = false;
      if (!repo.permissions || !repo.permissions.push) {
        say('m-in', `${me.login} cannot change ${REPO}. Ask ISignal to add this account to the repository with write access.`, true);
        return;
      }
      say('m-in', '');
      $('f-up').hidden = false;
      const sha = await branchSha();
      if (sha) { pending = true; await watch(sha, true); }
    } catch (e) { say('m-in', e.message, true); }
  }

  // ---------- choose sheets ----------
  $('rows').innerHTML = SHEETS.map(([k, name, what, cols]) => `<tr id="row-${k}"><td>${name}</td><td>${what}</td>
    <td>${cols ? esc(cols) : `<a href="https://github.com/${REPO}/raw/main/data/source/${k}.xlsx">${k}.xlsx</a>`}</td>
    <td><label class="pick">Choose file<input type="file" accept=".xlsx" data-k="${k}"></label><span class="chosen" id="c-${k}"></span></td></tr>`).join('');
  $('rows').addEventListener('change', e => {
    const k = e.target.dataset.k, f = e.target.files[0];
    if (!k) return;
    if (f && !/\.xlsx$/i.test(f.name)) { say('m-up', `${f.name} is not an .xlsx file.`, true); e.target.value = ''; return; }
    if (f) chosen[k] = f; else delete chosen[k];
    $(`c-${k}`).textContent = f ? f.name : '';
    $(`row-${k}`).classList.toggle('on', !!f);
    say('m-up', '');
    $('check').disabled = !Object.keys(chosen).length;
  });

  // ---------- check: one commit on the data-update branch ----------
  $('check').onclick = async () => {
    const keys = Object.keys(chosen);
    if (pending && !confirm('An update is already waiting to be published. Replace it with these sheets?')) return;
    $('check').disabled = true;
    try {
      say('m-up', 'Uploading the sheets', false, true);
      const main = await gh(`/repos/${REPO}/git/ref/heads/main`);
      const base = await gh(`/repos/${REPO}/git/commits/${main.object.sha}`);
      const tree = [];
      for (const k of keys) {
        const blob = await post(`/repos/${REPO}/git/blobs`, { content: b64(await chosen[k].arrayBuffer()), encoding: 'base64' });
        tree.push({ path: `data/source/${k}.xlsx`, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const t = await post(`/repos/${REPO}/git/trees`, { base_tree: base.tree.sha, tree });
      const c = await post(`/repos/${REPO}/git/commits`, { message: `Data update: ${keys.join(', ')}`, tree: t.sha, parents: [main.object.sha] });
      if (await branchSha()) await post(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { sha: c.sha, force: true }, 'PATCH');
      else await post(`/repos/${REPO}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: c.sha });
      pending = true;
      say('m-up', 'Uploaded.');
      await watch(c.sha);
    } catch (e) { say('m-up', e.message, true); }
    $('check').disabled = !Object.keys(chosen).length;
  };

  // ---------- wait for the check, then show its report ----------
  async function watch(sha, resume) {
    $('f-rep').hidden = false;
    $('publish').hidden = true; $('discard').hidden = true;
    $('r-title').textContent = 'Checking the data';
    $('r-sub').textContent = 'This takes about two minutes. You can leave this page open.';
    $('report').innerHTML = '';
    say('m-rep', 'Checking', false, true);
    // coming back to a waiting update: the branch ends either in the check's own commit or in the uploaded one
    if (resume) {
      const c = await gh(`/repos/${REPO}/git/commits/${sha}`);
      if (c.message.startsWith('Data check report')) sha = c.parents[0].sha;
    }
    let report = await readReport();
    if (!report || report.source_commit !== sha) {
      const t0 = Date.now();
      let run = null;
      while (Date.now() - t0 < 15 * 60e3) {
        const runs = await gh(`/repos/${REPO}/actions/runs?branch=${BRANCH}&event=push&per_page=10`);
        run = runs.workflow_runs.find(r => r.head_sha === sha && r.name === 'Check data');
        if (run && run.status === 'completed') break;
        await wait(8000);
      }
      if (!run || run.status !== 'completed') { say('m-rep', 'The check is taking longer than usual. Reload this page in a few minutes.', true); return; }
      report = await readReport();
      if (!report || report.source_commit !== sha) {
        say('m-rep', '');
        $('r-title').textContent = 'The check could not run';
        $('r-sub').innerHTML = `Something went wrong before the sheets could be read. <a href="${esc(run.html_url)}" target="_blank" rel="noopener">See the details on GitHub</a>.`;
        $('discard').hidden = false;
        return;
      }
    }
    show(report);
  }
  async function readReport() {
    try {
      const f = await gh(`/repos/${REPO}/contents/data/report.json?ref=${BRANCH}`);
      return JSON.parse(unb64(f.content));
    } catch (e) { if (e.status === 404) return null; throw e; }
  }

  function show(r) {
    say('m-rep', '');
    const ready = r.ok && r.built;
    $('r-title').textContent = ready ? 'The data passed the check' : 'The data needs fixing';
    $('r-sub').textContent = r.new_years && r.new_years.length ? `New year: ${r.new_years.join(', ')}` : 'No new year in these sheets.';
    const list = (title, items, cls) => (items && items.length ? `<h3>${title}</h3><ul class="${cls || ''}">${items.map(i => `<li><b>${esc(i.sheet)}</b>: ${esc(i.text)}</li>`).join('')}</ul>` : '');
    let html = `<span class="verdict ${ready ? 'ok' : 'no'}">${ready ? 'Ready to publish' : 'Not ready'}</span>`;
    const h = r.headline;
    if (h) {
      const n = v => Number(v).toLocaleString('en-IN');
      html += `<div class="nums">
        <div><b>${n(h.undertrials)}</b><span>undertrials, ${h.year}</span></div>
        ${h.change_pct != null ? `<div><b>${h.change_pct > 0 ? '+' : ''}${h.change_pct}%</b><span>from ${h.prev_year}</span></div>` : ''}
        <div><b>${h.share_of_prisoners}%</b><span>of prisoners were undertrials</span></div>
        <div><b>${h.held_over_a_year_pct}%</b><span>held for more than a year</span></div></div>`;
    }
    html += list('Problems that stop the update', r.errors, 'errs') + list('Look at these before publishing', r.warnings) + list('Sheets', r.sheets);
    $('report').innerHTML = html;
    $('publish').hidden = !ready;
    $('discard').hidden = false;
    if (!ready) say('m-rep', 'Fix the problems in the sheets, choose them again above and press Check the data.');
  }

  // ---------- publish or discard ----------
  $('publish').onclick = async () => {
    if (!confirm('Publish this update to the live PrisonWatch site?')) return;
    $('publish').disabled = true; $('discard').disabled = true;
    try {
      say('m-rep', 'Publishing', false, true);
      const m = await post(`/repos/${REPO}/merges`, { base: 'main', head: BRANCH, commit_message: 'Publish data update' });
      await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: 'DELETE' });
      pending = false;
      if (!m) { say('m-rep', 'The site already has this data.'); return; }
      const t0 = Date.now();
      while (Date.now() - t0 < 10 * 60e3) {
        const runs = await gh(`/repos/${REPO}/actions/runs?branch=main&event=push&per_page=10`);
        const run = runs.workflow_runs.find(r => r.head_sha === m.sha && r.name === 'Publish site');
        if (run && run.status === 'completed') {
          if (run.conclusion === 'success') {
            $('r-title').textContent = 'Published';
            $('publish').hidden = true; $('discard').hidden = true;
            $('m-rep').innerHTML = `The site is updated: <a href="${SITE}" target="_blank" rel="noopener">open PrisonWatch</a>. Browsers that had the site open may need a reload.`;
          } else {
            $('m-rep').innerHTML = `The data was saved, but publishing did not finish. <a href="${esc(run.html_url)}" target="_blank" rel="noopener">See the details on GitHub</a>.`;
            $('m-rep').classList.add('bad');
          }
          $('m-rep').classList.remove('wait');
          return;
        }
        await wait(8000);
      }
      say('m-rep', 'Publishing is taking longer than usual. Check the site in a few minutes.', true);
    } catch (e) {
      say('m-rep', e.status === 409 ? 'The site changed since this update was checked. Press Check the data again, then publish.' : e.message, true);
    }
    $('publish').disabled = false; $('discard').disabled = false;
  };
  $('discard').onclick = async () => {
    if (!confirm('Discard this update? The sheets you uploaded will not be published.')) return;
    try {
      await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: 'DELETE' });
      pending = false;
      $('f-rep').hidden = true;
      say('m-up', 'The update was discarded. Nothing on the site changed.');
    } catch (e) { say('m-rep', e.message, true); }
  };

  start();
})();
