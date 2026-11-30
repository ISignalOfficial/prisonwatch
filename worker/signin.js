/* Sign-in service for the PrisonWatch data desk (a Cloudflare Worker).

   GitHub sign-in needs a secret that cannot sit in a public web page, so this small service holds it.
   /login     sends the browser to GitHub to approve the sign-in
   /callback  GitHub sends the browser back here; the service swaps the one-time code for a token
              and returns the browser to the data desk with the token in the address fragment.

   Settings (Cloudflare dashboard > the Worker > Settings > Variables and secrets):
   GITHUB_CLIENT_ID      from the GitHub OAuth app
   GITHUB_CLIENT_SECRET  from the GitHub OAuth app (add it as a secret)
   DESK_URL              https://isignalofficial.github.io/prisonwatch/admin/
*/
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const state = (url.searchParams.get('state') || '').replace(/[^a-f0-9]/g, '').slice(0, 64);

    if (url.pathname === '/login') {
      const gh = new URL('https://github.com/login/oauth/authorize');
      gh.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
      gh.searchParams.set('redirect_uri', `${url.origin}/callback`);
      gh.searchParams.set('scope', 'public_repo');
      gh.searchParams.set('state', state);
      gh.searchParams.set('allow_signup', 'false');
      return Response.redirect(gh.toString(), 302);
    }

    if (url.pathname === '/callback') {
      const back = new URLSearchParams({ state });
      const code = url.searchParams.get('code');
      if (!code) {
        back.set('error', url.searchParams.get('error_description') || 'GitHub did not approve the sign-in');
      } else {
        const r = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'prisonwatch-signin' },
          body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/callback` }),
        });
        const j = await r.json().catch(() => ({}));
        if (j.access_token) back.set('token', j.access_token);
        else back.set('error', j.error_description || 'GitHub did not return a token');
      }
      return new Response(null, { status: 302, headers: { Location: `${env.DESK_URL}#${back}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    }

    return new Response('PrisonWatch sign-in service', { status: 404 });
  },
};
