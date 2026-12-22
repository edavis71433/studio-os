// ── The quick look at a stranger's website says only what it saw (review 2 of Prospects, Dec 21: 1, 3, 5, 11) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/site_look_test.mjs
// What it says goes in an email to someone who never asked. The real fetch and the real reader, on a network
// that answers what each case needs. Every business and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z');
const db = installFakePostgrest({ users: {}, ownSite: {} });
const base = globalThis.fetch;
let net = {}, asked = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url instanceof Request ? url.url : url);
  if (!/^https?:\/\/(203\.0\.113\.|[\w.-]+\.example)/.test(u)) return base(url, init);
  asked.push(u);
  let a = net[u]; if (Array.isArray(a)) a = a.length > 1 ? a.shift() : a[0];
  if (a === undefined) a = REFUSED;
  if (a instanceof Error) throw a;
  return typeof a === 'string' ? new Response(a, { status: 200 }) : a();
};
Object.defineProperty(Deno, 'resolveDns', { value: async () => ['203.0.113.7'], configurable: true });
// the words Deno's own fetch throws, as seen on local servers
const err = (m) => new TypeError(`error sending request for url (https://x.example/): client error (Connect): ${m}`);
const REFUSED = err('tcp connect error: Connection refused (os error 111)'), RESET = err('Connection reset by peer (os error 104)');
const NO_NAME = err('dns error: failed to lookup address information: Name or service not known'), DNS_BUSY = err('dns error: failed to lookup address information: Temporary failure in name resolution');
const EXPIRED = err('invalid peer certificate: Expired'), OTHER_NAME = err('invalid peer certificate: NotValidForName'), MIDDLE = err('invalid peer certificate: UnknownIssuer');
const PX = await import('../../supabase/functions/presence/routes/prospects.ts');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); if (!p) console.log(`FAIL  ${n}${note ? ' : ' + note : ''}`); };
const page = (head, body = '<h1>Joe’s Diner</h1><p>Pancakes and pie in town since we were kids, open every day.</p><a href="/menu">Menu</a>') => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const PHONE = '<meta name="viewport" content="width=device-width">';
const FINE = page(`<title>Joe’s Diner</title>${PHONE}`), OLD = page('<title>Joe’s Diner</title>');
const S = 'https://joe.example/', H = 'http://joe.example/', NAME = 'Joe’s Diner';
const to = (where) => () => new Response(null, { status: 301, headers: { location: where } });
const look = async (n, name = NAME, at = S) => { net = n; asked = []; const l = await PX.quickSiteLook(at, name); return `${l.health}|${l.reason || ''}`; };
const is = async (what, want, n, name, at) => { const got = await look(n, name, at); ok(what, got === want, `${got} · ${asked.join(' ')}`); };

// ── 1: “Not secure” ──
await is('1: nothing listening at https, twice, and http answers: not secure', 'dated|insecure', { [S]: REFUSED, [H]: FINE });
ok('…https was asked twice first', asked.filter((u) => u === S).length === 2, asked.join());
await is('1: an expired certificate', 'dated|insecure', { [S]: EXPIRED, [H]: FINE });
await is('1: a certificate for another name', 'dated|insecure', { [S]: OTHER_NAME, [H]: FINE });
await is('1: refused once, then it answers: nothing is wrong', 'decent|', { [S]: [REFUSED, FINE], [H]: FINE });
await is('1: a certificate whose middle one is left out opens in most browsers: couldn’t check', 'unknown|', { [S]: MIDDLE, [H]: FINE });
await is('1: a dropped line at https', 'unknown|', { [S]: RESET, [H]: FINE });
await is('1: …says what it did see, and nothing about security', 'dated|phone', { [S]: RESET, [H]: OLD });
await is('1: a name that couldn’t be looked up just then', 'unknown|', { [S]: NO_NAME, [H]: FINE });
await is('1: https that forwards to http answers at https: nothing about security', 'decent|', { [S]: to(H), [H]: FINE });
await is('1: refused at the bare name, and http forwards to another name nobody asked at https', 'unknown|', { [S]: REFUSED, [H]: to('http://www.joe.example/'), 'http://www.joe.example/': FINE });

// ── 5: “wouldn’t load” ──
await is('5: refused at both', 'unreachable|', { [S]: REFUSED, [H]: REFUSED });
await is('5: no such address', 'unreachable|', { [S]: NO_NAME, [H]: NO_NAME });
await is('5: a firewall that drops our line at both', 'unknown|', { [S]: RESET, [H]: RESET });
await is('5: refused at one, dropped at the other', 'unknown|', { [S]: REFUSED, [H]: RESET });
await is('5: a name service that is busy', 'unknown|', { [S]: DNS_BUSY, [H]: DNS_BUSY });

// ── 3: somebody else's page ──
{ const real = globalThis.fetch; globalThis.fetch = async (u, i) => (String(u).startsWith('https://www.facebook.com/') ? new Response(page('<title>Joe’s Diner</title>')) : real(u, i));
  await is('3: forwards to their Facebook page, though it names them', 'unknown|', { [S]: to('https://www.facebook.com/joesdiner') }); globalThis.fetch = real; }
await is('3: forwards to a “for sale” page that spells their address', 'unknown|', { [S]: to('https://sales.example/joe'), 'https://sales.example/joe': page('<title>JoesDiner.com is for sale</title>', '<p>JoesDiner.com is available. Buy it now, or make an offer.</p><a href="/buy">Buy</a>') });
await is('3: another business’s page', 'unknown|', { [S]: to('https://other.example/'), 'https://other.example/': page('<title>Valley Web Hosting</title>', '<h1>Valley Web Hosting</h1><a href="/x">Plans</a>') });
await is('3: their own new address, which names them, is theirs', 'dated|phone', { [S]: to('https://joesplace.example/'), 'https://joesplace.example/': OLD });
await is('3: …under a longer legal name too', 'dated|phone', { [S]: to('https://joesplace.example/'), 'https://joesplace.example/': OLD }, 'Joe’s Diner, LLC');
await is('3: a page at www. or a part of the same address is theirs without its name', 'dated|phone', { [S]: to('https://www.joe.example/'), 'https://www.joe.example/': page('<title>Welcome</title>', '<p>Good food here</p><a href="/m">Menu</a>') });
for (const t of ['Account Suspended', 'This Account has been suspended.', 'Website Suspended', 'Welcome to nginx!', 'Apache2 Ubuntu Default Page: It works', 'Test Page for the Apache HTTP Server', 'IIS Windows Server', 'Default Web Site Page', 'Index of /', 'Bot Verification', 'Client Challenge', 'Captcha', 'Are you human?', 'Security Verification', 'Human Check', 'Vercel Security Checkpoint', 'Just a moment...', 'joe.example - This domain is for sale', 'joe.example is parked free', '403 Forbidden', 'Site Not Published']) {
  await is(`3: a page titled “${t}”`, 'unknown|', { [S]: page(`<title>${t}</title>`, '<h1>Hello</h1><p>Some words that are here to fill the page a little.</p><a href="/x">x</a>') });
}
await is('3: “It works!” with no title', 'unknown|', { [S]: '<html><body><h1>It works!</h1></body></html>' });
for (const t of ['Suspended Ceilings by Joe', 'Homes for sale in Burbank', 'Challenge Fitness', 'Joe’s Parking']) await is(`3: “${t}” is a business`, 'dated|phone', { [S]: page(`<title>${t}</title>`) });
await is('3: a desktop page that names its phone version', 'decent|', { [S]: page('<title>Joe’s Diner</title><link rel="alternate" media="only screen and (max-width: 640px)" href="https://m.joe.example/">') });
await is('3: …or links to it', 'decent|', { [S]: page('<title>Joe’s Diner</title>', '<h1>Joe’s Diner</h1><a href="http://m.joe.example/">Mobile site</a>') });
await is('3: …or sends phones there by script', 'decent|', { [S]: page('<title>Joe’s Diner</title><script>if(/iPhone|Android/i.test(navigator.userAgent)){location.href="/phone/";}</script>') });
await is('3: a link to someone else’s phone page is not one', 'dated|phone', { [S]: page('<title>Joe’s Diner</title>', '<h1>Joe’s Diner</h1><p>Hello</p><a href="https://m.facebook.com/joe">Facebook</a>') });
await is('3: the phone setting could be past what was read', 'unknown|', { [S]: `<html><head><title>Joe’s Diner</title><style>${'a{color:red}'.repeat(40_000)}</style>${PHONE}</head><body>Hi</body></html>` });
await is('3: a long page whose head was read whole is judged', 'dated|phone', { [S]: page('<title>Joe’s Diner</title>', `<p>${'word '.repeat(80_000)}</p>`) });
await is('255 still: no title', 'dated|no_title', { [S]: page(PHONE) });

// ── answers that aren't a web page (the second read, A), and more notices that answer “ok” (D) ──
const NOT_A_PAGE = [['a menu PDF', '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\nBT (Joe’s Diner menu) Tj ET'], ['a plain line to a robot', 'Request blocked.'], ['JSON', '{"error":"not allowed","business":"Joe’s Diner"}'], ['a photo', '\u00ff\u00d8\u00ff\u00e0JFIF 1 < 2 pancakes']];
for (const [what, body] of NOT_A_PAGE) await is(`A: ${what} is no website to judge`, 'unknown|', { [S]: body, [H]: body });
for (const t of ['This domain has expired', 'This domain name expired on December 1, 2026', 'Domain Name Expired', 'Request Rejected', 'Request Blocked']) await is(`D: “${t}” is a notice`, 'unknown|', { [S]: page(`<title>${t}</title>`) });
await is('D: …and so is one said only on the page', 'unknown|', { [S]: page('<title>joe.example</title>', '<p>This domain has expired. If you own it, renew it.</p>') });

// ── a good saved label stays (1), through the draft and the list ──
{
  const SITE = '00000000-0000-4000-8000-000000000001', P = '00000000-0000-4000-8000-000000000002';
  const site = { id: SITE, client_id: '00000000-0000-4000-8000-000000000003', status: 'live', edition: 'presence' }, who = { kind: 'client', userId: null, jwt: '', requestId: 't' };
  const seed = (o = {}) => db.reset({ presence_identity: [{ site_id: SITE, business_name: 'Harbor Studio' }], presence_pitch_packs: [], presence_sales_ai: [], presence_prospects: [{ id: P, site_id: SITE, business_name: NAME, website: S, address: '1 Main St, Burbank, CA 91501', site_health: 'decent', site_reason: '', score: 30, status: 'New', deleted_at: null, ...o }] });
  const draft = async (n) => { net = n; const r = await PX.handleProspectDraft(new Request('https://x.test', { method: 'POST' }), site, who, P, {}); return (await r.json()).data?.body || ''; };
  const row = () => { const p = db.tables.presence_prospects[0]; return `${p.site_health}|${p.site_reason}|${p.score}`; };
  for (const [what, n] of [...NOT_A_PAGE.map(([w, b]) => [w, { [S]: b, [H]: b }]), ['a dropped line at https', { [S]: RESET, [H]: FINE }], ['…with a page not made for phones at http', { [S]: MIDDLE, [H]: OLD }], ['their page moved to a “for sale” one', { [S]: to('https://sales.example/'), 'https://sales.example/': page('<title>Joe’s</title>', '<p>This name could be yours today.</p><a href="/b">Buy</a>') }]]) {
    seed(); const body = await draft(n);
    ok(`saved “Website looks fine” stays: ${what}`, row() === 'decent||30' && !/secure|phones|load/.test(body), `${row()} ${body}`);
  }
}

// ── 11: a page can't run the server down ──
{
  let sent = 0;
  net = { [S]: () => new Response(new ReadableStream({ pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536).fill(97)); if (sent > 60_000_000) c.close(); } })) };
  const l = await PX.quickSiteLook(S, NAME);
  ok('11: a page with no end is read a little way, then let go', sent < 2_000_000 && l.health === 'unknown', String(sent));
  for (const [what, bit] of [['<a ', '<a '], ['<script>', '<script>'], ['<!--', '<!--'], ['<', '<'], ['<meta ', '<meta '], ['</', '</'], ['<style', '<style '], ['location', 'location   '], ['<a href=', '<a href="'], ['<title', '<title '], ['<noscript>', '<noscript>'], ['&amp', '&a'], ['spaces', '          ']]) {
    for (const body of [bit.repeat(Math.ceil(400_000 / bit.length)), `<html><head><title>x</title></head><body><script>${bit.repeat(Math.ceil(400_000 / bit.length))}`]) {
      net = { [S]: body }; const t = performance.now(); await PX.quickSiteLook(S, NAME); const ms = performance.now() - t;
      ok(`11: broken code that repeats ${what} is read in a moment`, ms < 1500, `${Math.round(ms)} ms`);
    }
  }
}
const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
