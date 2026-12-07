/* Sign-in service for the PrisonWatch data desk (a Cloudflare Worker).

   The desk signs people in through a GitHub App that is installed on the prisonwatch repository only.
   GitHub hands out a user-to-server token: it can do only what the app is allowed to do (contents: write,
   actions: read) and only on the repositories the app is installed on, and only what the person signing in
   could do there anyway. The token expires after eight hours.

   Exchanging GitHub's one-time code for a token needs the app's client secret, which cannot sit in a public
   web page, so this small service holds it.
   /login     sends the browser to GitHub to approve the sign-in
   /callback  GitHub sends the browser back here; the service checks the state, swaps the one-time code for
              a token and returns the browser to the data desk with the token in the address fragment
              (a fragment is never sent to a server; the desk removes it from the address bar at once)
   /revoke    the desk calls this on sign-out so the token stops working straight away

   Settings (Cloudflare dashboard > Workers & Pages > the Worker > Settings > Variables and secrets):
   GITHUB_CLIENT_ID      Client ID of the GitHub App (text)
   GITHUB_CLIENT_SECRET  a client secret generated on the GitHub App's page (secret)
   DESK_URL              https://isignalofficial.github.io/prisonwatch/admin/ (text)
*/
const STATE_COOKIE = 'pw_state';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const desk = new URL(env.DESK_URL);
    const clean = v => (v || '').replace(/[^a-f0-9]/g, '').slice(0, 64);

    if (url.pathname === '/login') {
      const state = clean(url.searchParams.get('state'));
      if (state.length < 32) return new Response('Missing sign-in state', { status: 400 });
      const gh = new URL('https://github.com/login/oauth/authorize');
      gh.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
      gh.searchParams.set('redirect_uri', `${url.origin}/callback`);
      gh.searchParams.set('state', state);
      gh.searchParams.set('allow_signup', 'false');
      // a GitHub App takes no scope: what the token can do is set by the app's permissions
      return new Response(null, {
        status: 302,
        headers: {
          Location: gh.toString(),
          'Set-Cookie': `${STATE_COOKIE}=${state}; Path=/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (url.pathname === '/callback') {
      const state = clean(url.searchParams.get('state'));
      const cookie = (request.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(`${STATE_COOKIE}=`));
      const back = new URLSearchParams({ state });
      const code = url.searchParams.get('code');
      if (!state || !cookie || clean(cookie.split('=')[1]) !== state) {
        back.set('error', 'The sign-in could not be matched to this browser. Please try again.');
      } else if (!code) {
        back.set('error', url.searchParams.get('error_description') || 'GitHub did not approve the sign-in');
      } else {
        const r = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'prisonwatch-signin' },
          body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/callback` }),
        });
        const j = await r.json().catch(() => ({}));
        // only the access token goes back to the browser; the refresh token is dropped
        if (j.access_token) {
          back.set('token', j.access_token);
          if (j.expires_in) back.set('expires_in', String(j.expires_in));
        } else back.set('error', j.error_description || 'GitHub did not return a token');
      }
      return new Response(null, {
        status: 302,
        headers: {
          Location: `${desk.href}#${back}`,
          'Set-Cookie': `${STATE_COOKIE}=; Path=/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      });
    }

    if (url.pathname === '/revoke') {
      const cors = { 'Access-Control-Allow-Origin': desk.origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
      if (request.headers.get('Origin') !== desk.origin) return new Response('Not allowed', { status: 403 });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: cors });
      const { token } = await request.json().catch(() => ({}));
      if (typeof token !== 'string' || !/^gh[a-z]_[A-Za-z0-9_]{20,255}$/.test(token)) return new Response('No token', { status: 400, headers: cors });
      const r = await fetch(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/token`, {
        method: 'DELETE',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`,
          'Content-Type': 'application/json',
          'User-Agent': 'prisonwatch-signin',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ access_token: token }),
      });
      return new Response(null, { status: r.status === 204 || r.status === 404 ? 204 : 502, headers: cors });
    }

    return new Response('PrisonWatch sign-in service', { status: 404 });
  },
};
