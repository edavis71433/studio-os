// ── Builder item 405: the app's reads from its own address ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/same_host_reads_405_test.mjs
// A read went to the server's own address, so the browser asked "may I?" before it (6 calls in
// 10; on Dec 6, 736 such checks to 2,057 calls). On the app's own address a read now goes to /api
// there, which the host passes on to the server (_redirects), and needs no check. Writes keep the
// direct address: the host gives up on a passed-on call after 26 seconds. This drives:
//   1  the choice (shell-kit.js apiBase): reads on the listed addresses go to /api, writes and
//      every other address go direct, and the browser switch ('dds-api') turns it either way
//   2  the portal keeps the same list as the shell (two hand-kept copies), and the host's rule
//   3  a signed-in answer that says nothing about caching is kept by no one in between
//      (lib/no_store.ts), through the real router
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const DIRECT = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence';

// ═══ 1. the choice, in the shell's one API helper ═══
const store = new Map();
globalThis.window = globalThis;
Object.defineProperty(globalThis, 'location', { value: { hostname: '127.0.0.1', origin: 'http://127.0.0.1:47395' }, writable: true, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }, writable: true, configurable: true });
await import(new URL('shell-kit.js', ROOT).href);
const apiBase = globalThis.ddsKit.apiBase;
const at = (host) => { globalThis.location = { hostname: host, origin: `https://${host}` }; };
{
  at('deploy-preview-660--studio-os-dds.netlify.app');
  ok('on a preview of the app, a read goes to /api on the page\'s own address', apiBase('GET') === 'https://deploy-preview-660--studio-os-dds.netlify.app/api' && apiBase() === apiBase('GET') && apiBase('get') === apiBase('GET'));
  ok('…and every write keeps the server\'s own address (the host gives up after 26 seconds)', ['POST', 'PUT', 'PATCH', 'DELETE'].every((m) => apiBase(m) === DIRECT));
  at('app.davisdigitalstudio.com');
  ok('the app\'s own address goes direct until a preview has shown the host passing the sign-in on', apiBase('GET') === DIRECT);
  for (const host of ['127.0.0.1', 'tools.davisdigitalstudio.com', 'deploy-preview-1--studio-os-dds.netlify.app.evil.example', 'deploy-preview-1--other-site.netlify.app', 'studio-os-dds.netlify.app.evil.example']) {
    at(host);
    ok(`anywhere else every call goes direct, as before: ${host}`, apiBase('GET') === DIRECT);
  }
  at('127.0.0.1');
  store.set('dds-api', 'same');
  ok('the browser switch "same" sends the reads to /api on any address (a test server), never a write', apiBase('GET') === 'https://127.0.0.1/api' && apiBase('POST') === DIRECT);
  at('deploy-preview-660--studio-os-dds.netlify.app');
  store.set('dds-api', 'direct');
  ok('…and "direct" sends every call direct, on a listed address too', apiBase('GET') === DIRECT);
  store.delete('dds-api');
  globalThis.localStorage = { getItem: () => { throw new Error('storage denied'); } };
  ok('storage that refuses is no switch at all (a private window)', apiBase('GET') === 'https://deploy-preview-660--studio-os-dds.netlify.app/api');
}

// ═══ 2. the portal keeps the same list, and the host passes /api on ═══
// The text is the contract here: two hand-kept copies of one list, and one line of the host's rules.
{
  const kit = Deno.readTextFileSync(new URL('shell-kit.js', ROOT));
  const portal = Deno.readTextFileSync(new URL('client.html', ROOT));
  const list = (/var SAME_HOST_READS = (\/.*\/);/.exec(kit) || [])[1];
  ok('the portal\'s reads use the shell\'s list of addresses, letter for letter', !!list && portal.includes(`.test(location.hostname))?location.origin+'/api':FN`) && portal.includes(`||${list}.test(location.hostname)`), list);
  const rules = Deno.readTextFileSync(new URL('_redirects', ROOT));
  ok('the host passes /api/* on to the production server\'s function, as a 200 rewrite', /^\/api\/\*\s+https:\/\/qksstlqzbhesadrrofgn\.supabase\.co\/functions\/v1\/presence\/:splat\s+200$/m.test(rules));
}

// ═══ 3. a signed-in answer is kept by no one in between ═══
const { noStoreIfSignedIn } = await import('../../supabase/functions/presence/lib/no_store.ts');
{
  const signed = new Request('https://x/functions/v1/presence/client/projects', { headers: { 'x-dds-user-jwt': 'jwt' } });
  const plain = new Request('https://x/functions/v1/presence/status');
  ok('a signed-in answer that says nothing about caching: private, no-store', noStoreIfSignedIn(signed, Response.json({ data: [] })).headers.get('Cache-Control') === 'private, no-store');
  ok('…an answer that says something keeps its own word (the studio\'s name is public by design)', noStoreIfSignedIn(signed, Response.json({}, { headers: { 'Cache-Control': 'public, max-age=900' } })).headers.get('Cache-Control') === 'public, max-age=900');
  ok('…and an answer to no sign-in is left as it was', noStoreIfSignedIn(plain, Response.json({})).headers.get('Cache-Control') === null);
  const moved = noStoreIfSignedIn(signed, Response.redirect('https://x/elsewhere', 302));
  ok('a redirect, whose headers can\'t change, comes back whole with the header', moved.status === 302 && moved.headers.get('Location') === 'https://x/elsewhere' && moved.headers.get('Cache-Control') === 'private, no-store');
}
{
  // through the real router: index.ts, std's serve() handed a fake listener, no database at all
  Deno.env.set('SUPABASE_URL', 'http://stub.local');
  Deno.env.set('SERVICE_ROLE_KEY', 'SERVICE-KEY');
  Deno.env.set('SUPABASE_ANON_KEY', 'ANON-KEY');
  globalThis.fetch = async () => new Response('{}', { status: 401, headers: { 'Content-Type': 'application/json' } });
  const queue = []; let wake = null;
  Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
  Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
  await import('../../supabase/functions/presence/index.ts');
  const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
  const signedIn = await send(new Request('http://stub.local/functions/v1/presence/portal/context', { headers: { 'x-dds-user-jwt': 'a-stale-token' } }));
  const signedOut = await send(new Request('http://stub.local/functions/v1/presence/portal/context'));
  ok('through the router: a signed-in call\'s answer says private, no-store; a call with no sign-in\'s doesn\'t', signedIn.headers.get('Cache-Control') === 'private, no-store' && signedOut.headers.get('Cache-Control') !== 'private, no-store', `${signedIn.status} ${signedIn.headers.get('Cache-Control')} / ${signedOut.status} ${signedOut.headers.get('Cache-Control')}`);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ READS FROM THE APP'S OWN ADDRESS, ITEM 405: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
