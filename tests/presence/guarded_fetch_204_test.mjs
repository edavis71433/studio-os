// ── Builder list item 204: every fetch of a typed address goes through the one guarded fetcher ──
//   deno run --allow-read --allow-env --allow-net tests/presence/guarded_fetch_204_test.mjs
// Nov 12 review, finding 93: the link checker, the prospect look, the health probes and
// the domain check fetched addresses an owner typed, and followed their redirects, with
// no public-address guard. Part A: guardedFetch (_shared/tools/url_guard.ts) guards the
// first address and every hop. Part B: the places that fetched without it refuse a
// private address, on the first hop and on a redirect, and never reach it. Part C: a
// tripwire over the whole presence function: a fetch of an address that isn't fixed fails
// here until it goes through the guard or is listed below with why it is safe.
Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

// every address the server asks for, and what each one answers
const asked = [];
let answers = {};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = String(typeof input === 'string' ? input : input.url);
  asked.push({ url: u, method: (init.method || 'GET').toUpperCase(), redirect: init.redirect });
  const a = answers[u];
  if (typeof a === 'function') return a();
  if (a) return a;
  if (u.startsWith('https://db.test/rest/v1/')) return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response('<html><head><title>x</title><meta name="viewport" content="width=device-width"></head></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
};
const moved = (to) => () => new Response(null, { status: 301, headers: { Location: to } });
const reachedPrivate = () => asked.some((a) => /\/\/(127\.|10\.|169\.254\.|192\.168\.|\[::1\]|localhost)/.test(a.url));
const fresh = () => { asked.length = 0; answers = {}; };

const { guardedFetch, assertPublicHttpUrl } = await import('../../supabase/functions/_shared/tools/url_guard.ts');
const { linkOk } = await import('../../supabase/functions/presence/routes/search.ts');
const { quickSiteLook } = await import('../../supabase/functions/presence/routes/prospects.ts');
const { collectOptimization } = await import('../../supabase/functions/presence/optimization/collect.ts');
const { strangerStatus } = await import('../../supabase/functions/presence/routes/publish.ts');
const { handlePushSubscribe } = await import('../../supabase/functions/presence/routes/push.ts');

// ═══ A · the one guarded fetcher ═══
{
  fresh();
  answers['http://203.0.113.5/'] = moved('http://203.0.113.6/next');
  answers['http://203.0.113.6/next'] = new Response('fine', { status: 200 });
  const r = await guardedFetch('http://203.0.113.5/');
  ok('a public address and its public redirect: followed by hand, the last answer comes back', r.status === 200 && (await r.text()) === 'fine' && asked.length === 2 && asked.every((a) => a.redirect === 'manual'));
  fresh();
  let threw = '';
  try { await guardedFetch('http://169.254.169.254/latest/meta-data/'); } catch (e) { threw = e.message; }
  ok('a private first address: refused before anything is asked', threw === 'blocked_ip' && asked.length === 0);
  fresh();
  answers['http://203.0.113.5/'] = moved('http://127.0.0.1:5432/');
  threw = '';
  try { await guardedFetch('http://203.0.113.5/'); } catch (e) { threw = e.message; }
  ok('a redirect to a private address: refused at that hop, never asked', threw === 'blocked_ip' && asked.length === 1 && !reachedPrivate());
  fresh();
  answers['http://203.0.113.5/'] = moved('http://[::ffff:7f00:1]/');
  threw = '';
  try { await guardedFetch('http://203.0.113.5/'); } catch (e) { threw = e.message; }
  ok('…an IPv6 spelling of one too (PR 292)', threw === 'blocked_ip' && asked.length === 1);
  fresh();
  for (let i = 0; i < 6; i++) answers[`http://203.0.113.5/${i}`] = moved(`http://203.0.113.5/${i + 1}`);
  threw = '';
  try { await guardedFetch('http://203.0.113.5/0'); } catch (e) { threw = e.message; }
  ok('too many hops: refused', threw === 'too_many_redirects' && asked.length === 4);
  fresh();
  answers['http://203.0.113.5/'] = moved('http://10.0.0.1/');
  const first = await guardedFetch('http://203.0.113.5/', {}, { follow: false });
  ok('follow: false hands back the redirect itself, and goes no further', first.status === 301 && asked.length === 1);
  // some servers send their Location line twice, which arrives as one, "address, address": a browser goes to that address
  const twice = (to) => () => new Response(null, { status: 302, headers: [['Location', to], ['Location', to]] });
  for (const [how, to] of [['a whole address', 'http://203.0.113.6/next'], ['one on the same site', '/next']]) {
    fresh();
    answers['http://203.0.113.5/'] = twice(to);
    answers['http://203.0.113.5/next'] = answers['http://203.0.113.6/next'] = () => new Response('fine', { status: 200 });
    const got = await guardedFetch('http://203.0.113.5/').catch((e) => ({ status: e.message }));
    ok(`a redirect sent twice, ${how}: it goes there`, got.status === 200 && asked.at(-1).url === new URL(to, 'http://203.0.113.5/').href, JSON.stringify(asked));
  }
  fresh();
  answers['http://203.0.113.5/'] = moved('http://203.0.113.6/shop,sale');
  await guardedFetch('http://203.0.113.5/');
  ok('…and an address with a comma in it is one address', asked.at(-1).url === 'http://203.0.113.6/shop,sale', JSON.stringify(asked));
  // a name with two addresses, one of them not public: refused like the rest, with a word of its own
  const why = (...ips) => assertPublicHttpUrl('https://two.example/', async (_n, type) => (type === 'A' ? ips.filter((i) => !i.includes(':')) : ips.filter((i) => i.includes(':')))).then(() => 'fine', (e) => e.message);
  ok('a name with a public address and one that isn’t: refused, and told apart from a name with no public one', await why('203.0.113.5', '::1') === 'blocked_partly' && await why('203.0.113.5', '10.0.0.5') === 'blocked_partly'
    && await why('10.0.0.5', '::1') === 'blocked_resolved' && await why('203.0.113.5', '2001:db9::5') === 'fine', JSON.stringify([await why('203.0.113.5', '::1'), await why('10.0.0.5', '::1')]));
  ok('a scheme that isn’t the web: refused', await guardedFetch('file:///etc/passwd').then(() => false, (e) => e.message === 'blocked_scheme'));
}

// ═══ B · the places that fetched without it ═══
{
  fresh();
  ok('Search: a typed link to a private address reads as broken, and is never asked', await linkOk('http://127.0.0.1:8080/admin') === false && asked.length === 0);
  fresh();
  answers['http://203.0.113.5/book'] = moved('http://169.254.169.254/latest/meta-data/');
  ok('Search: …nor is a private address its redirect points to', await linkOk('http://203.0.113.5/book') === false && !reachedPrivate());
  fresh();
  answers['http://203.0.113.5/'] = new Response('<html></html>', { status: 200 });
  ok('Search: a public link that answers is fine', await linkOk('http://203.0.113.5/') === true);
  fresh();
  ok('Prospects: a private “website” can’t be checked, and is never asked', JSON.stringify(await quickSiteLook('http://10.0.0.5/')) === JSON.stringify({ health: 'unknown', score: 50 }) && asked.length === 0);
  fresh();
  answers['https://203.0.113.5/'] = answers['http://203.0.113.5/'] = moved('http://192.168.1.1/');   // https is tried first
  ok('Prospects: …nor a redirect to one', (await quickSiteLook('http://203.0.113.5/')).health === 'unknown' && asked.length > 0 && !reachedPrivate());
  fresh();
  answers['https://203.0.113.5/'] = answers['http://203.0.113.5/'] = moved('https://203.0.113.6/');
  answers['https://203.0.113.6/'] = () => { throw new TypeError('connection refused'); };
  ok('Prospects: a site that answers and forwards somewhere that won’t connect isn’t called “won’t open”', (await quickSiteLook('http://203.0.113.5/')).health === 'unknown');
  fresh();
  answers['https://203.0.113.5/'] = answers['http://203.0.113.5/'] = () => { throw new TypeError('connection refused'); };
  ok('Prospects: one that refuses at both addresses is', (await quickSiteLook('http://203.0.113.5/')).health === 'unreachable');
  fresh();
  answers['http://203.0.113.5/'] = moved('http://10.0.0.1/admin');
  const opt = await collectOptimization({ id: 'site-1', custom_domain: '203.0.113.5' }, 'http://127.0.0.1/', null);
  ok('Health probes: a domain whose redirect points inside, and a live address inside, are never asked', !reachedPrivate() && opt.homeProbe === null && opt.robotsTxt === null && opt.sitemapXml === null, JSON.stringify(asked.map((a) => a.url)));
  fresh();
  ok('The live-site check after a password change: a private address is never asked', await strangerStatus('http://127.0.0.1/', () => true, 1, 0) === 0 && asked.length === 0);
  fresh();
  const sub = async (endpoint) => (await handlePushSubscribe(new Request('https://fn.test/push/subscribe', { method: 'POST', body: JSON.stringify({ endpoint, keys: { p256dh: 'k', auth: 'a' } }) }), { kind: 'public', jwt: null }, {})).status;
  ok('Push: a browser can’t hand us a private address to post to later', await sub('https://169.254.169.254/latest') === 422 && await sub('https://10.0.0.1/push') === 422 && !asked.some((a) => a.url.includes('push_subscriptions')));
}

// ═══ C · the tripwire: no fetch of an address that isn't fixed, outside the guard ═══
// A fetch whose address is a variable or built from one, in the presence function. Each one
// here is not a typed address: a fixed service, our own storage, or a script that runs in a
// visitor's browser. A new one fails until it goes through guardedFetch or is listed, with why.
const SAFE = {
  'lib/registrar_namecom.ts': [1, 'builder item 519: Name.com, one of its two fixed addresses (namecomBase: the sandbox, or production when NAMECOM_API names it exactly), never an address a person typed'],
  'commerce/account.ts': [1, 'Resend’s email API, or the stand-in a scratch run names in RESEND_API_URL: a server setting, never a typed address'],
  'connected/adapters.ts': [2, 'a connection provider’s fixed API, from its own spec'],
  'connected/auth.ts': [2, 'a connection provider’s fixed token and revoke endpoints'],
  'connected/execute.ts': [1, 'a connection provider’s fixed write endpoint, from its spec'],
  'lib/media.ts': [2, 'our own storage: a signed upload address and the image transform'],
  'lib/stock/pexels.ts': [1, 'a photo address the Pexels API answered with'],
  'lib/photo_look.ts': [1, 'our own storage: the signed link to a photo’s small copy (lib/media.ts signThumb), moved here from routes/assets.ts (builder item 776)'],
  'routes/assets.ts': [2, 'our own storage’s signed links, and Replicate’s delivery host (readPrediction)'],
  'routes/handover_pack.ts': [1, 'our own storage: a file the hand-over pack carries, read by its stored path'],
  'visual/model.ts': [2, 'the image model’s endpoint, from the platform’s own settings'],
  'routes/backup_codes.ts': [4, 'our own sign-in service’s admin API (SUPABASE_URL): a user by id, a user by email, a factor removed (builder item 347), the day two-step went off marked on the user (builder item 487)'],
  'lib/upload_check.ts': [1, 'our own storage (SUPABASE_URL): a new upload read back by its stored path (builder item 395)'],
  'connected/gbp_reviews.ts': [1, 'builder items 545 and 378: Google’s fixed v4 reviews API (mybusiness.googleapis.com), the path made from the listing’s checked ids'],
  'ops/outside_copies.ts': [1, 'builder items 754 and 952: one of its own constants, GitHub’s public lists of this repository’s runs (api.github.com); nothing anyone typed reaches it'],
  'ops/speed_scores.ts': [1, 'builder item 380: Google’s fixed PageSpeed API (www.googleapis.com/pagespeedonline); the page it tests is the site’s own live address, sent as a query value'],
  // scripts drawn into pages: the visitor's browser runs these, never the server
  'lib/documents.ts': [2, 'two page scripts: Download PDF, and "Paid another way? Tell us" (sales item 172)'], 'lib/feedback_panel.ts': [2, 'a page script'], 'lib/search_index.ts': [1, 'a page script'],
  'lib/site_send.ts': [3, 'a page script'], 'routes/reviews.ts': [1, 'a page script'],
  'lib/google_wall.ts': [1, 'a page script: the live reviews wall asks our own server for its ticked Google reviews (builder item 545)'],
};
{
  const FIXED = /^(?:['"]https:\/\/|`https:\/\/|`\$\{(?:SB_URL|SB|REST|API|base|url|DOH|APP_URL|RESEND_API|SUPABASE_URL)\})/;
  const found = {};
  const walk = (dir) => {
    for (const e of Deno.readDirSync(new URL(dir, ROOT))) {
      const rel = `${dir}${e.name}`;
      if (e.isDirectory) { walk(`${rel}/`); continue; }
      if (!e.name.endsWith('.ts')) continue;
      // builder item 726: fetchT (_shared/fetch_t.ts) is fetch with a time limit, so it is watched the same way
      for (const m of read(rel).matchAll(/(?<![\w.])fetchT?\(\s*([^,)]+)/g)) {
        if (FIXED.test(m[1].trim())) continue;
        const key = rel.replace('supabase/functions/presence/', '');
        found[key] = (found[key] || 0) + 1;
      }
    }
  };
  walk('supabase/functions/presence/');
  const unlisted = Object.entries(found).filter(([f, n]) => !SAFE[f] || SAFE[f][0] !== n);
  ok('tripwire: every fetch of an address that isn’t fixed goes through guardedFetch, or is listed with why it is safe', unlisted.length === 0, unlisted.map(([f, n]) => `${f} (${n}, listed ${SAFE[f] ? SAFE[f][0] : 0})`).join(', '));
  const gone = Object.keys(SAFE).filter((f) => !found[f]);
  ok('tripwire: the list names no file that has no such fetch any more', gone.length === 0, gone.join(', '));
  const uses = ['routes/search.ts', 'routes/prospects.ts', 'optimization/collect.ts', 'evidence/collect.ts', 'lib/domain_health.ts', 'routes/services.ts', 'routes/publish.ts', 'routes/commercial.ts', 'lib/webpush.ts', 'monitor/external.ts'];
  const missing = uses.filter((f) => !read(`supabase/functions/presence/${f}`).includes('guardedFetch('));
  ok('the five places the review named, and the five more found with them, use the guarded fetcher', missing.length === 0, missing.join(', '));
}

globalThis.fetch = realFetch;
const passed = results.filter(Boolean).length;
console.log(`\n════ GUARDED FETCH (item 204): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
