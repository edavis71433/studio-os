// ── A studio, and clients whose websites are on their own hosts (builder items 943 to 947) ──
// Not a test itself (the sweep runs *_test.mjs only). The real routes and rounds on the strict
// in-memory database (fake_pgrst.mjs), with the outside world stood in for: the email service, the
// domain registry, DNS, the hosting, and the clients' own websites. Import it before the code under
// test; `world()` starts again with the studio alone, `client({ … })` adds one customer.
// Fake names only: nothing here is a real business, and .example is nobody's.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

for (const [k, v] of Object.entries({ NETLIFY_AUTH_TOKEN: 'netlify-test', RESEND_KEY: 'test-resend-key', SITE_URL: 'https://app.test' })) Deno.env.set(k, v);
Deno.env.delete('OPS_ALERT_EMAIL'); Deno.env.delete('AGENCY_SITE_ID');

export const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
export const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
export const OWNER = 'owner@studio.test';
export const db = installFakePostgrest({
  users: { 'jwt-owner': { id: UID, email: OWNER } }, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_agency_clients: [['site_id']], presence_sites: [['client_id']], presence_entitlements: [['client_id', 'product']],
    presence_monitor_connections: [['site_id']], presence_plan_notices: [['client_id', 'kind', 'period']], presence_uptime_days: [['site_id', 'day']],
    presence_sales_templates: [{ cols: ['site_id', 'name'], where: (r) => !r.deleted_at }],
  },
});
const pg = globalThis.fetch;
const DB_HOST = new URL(Deno.env.get('SUPABASE_URL')).hostname;

/** The outside world: what was sent, asked and answered. */
export const out = {
  mails: [], mailDown: false, onMail: null, registry: new Map(), asked: [], down: new Set(), visited: [],
  /** database requests that don't land: { method, has, body?, times? } (no `times`: every one) */
  refuse: [],
  /** the email service remembers an email's key: the same key and message again sends nothing more, and the same key with other words is refused (as Resend does). `repeats`: the keys that came again */
  keys: new Map(), repeats: [], mailLost: 0,   // mailLost: this many emails are taken, and the answer never arrives
  stopAt: null,
  dns: new Map(),   // records by "MX name", "TXT name" or "A name"; a name with no "A" here is at 198.51.100.7
  machines: new Map(), dialled: [],   // an address: the port of a server the test started here. Any other address has nobody there
  sendsTo: new Map(), at: new Map(),   // a website that sends its visitors on: where to. A name's own addresses: [] is a name with none any more; a name not here is at a public one
  noHead: new Map(),   // a host that answers a GET, and refuses HEAD with this
};
const isAt = (f, method, full, sent) => (f.method || 'GET') === method && full.includes(f.has) && (!f.body || sent.includes(f.body));
/** Runs `job` until the request `at` ({ method, has, body?, answered? }), where the run is cut off as when the server is stopped: nothing after it happens. `answered`: that request itself still lands. */
export const cutOff = async (job, at) => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {};
  try { await Promise.race([job(), new Promise((hit) => { out.stopAt = { ...at, hit }; })]); } finally { console.error = e; console.warn = w; }
  const reached = out.stopAt === null; out.stopAt = null; open = 0;
  return reached;
};
const stopHere = () => { const { hit } = out.stopAt; out.stopAt = null; hit(); return new Promise(() => {}); };
let links = 0;
// a connection made without fetch goes to the test's own server for that address, or to nobody: never outside
const dial = Deno.connect;
Deno.connect = (o) => { out.dialled.push(`${o.hostname}:${o.port}`); const port = out.machines.get(o.hostname); return port ? dial({ hostname: '127.0.0.1', port }) : Promise.reject(new Error('connection refused')); };
// …and a name looked up without fetch is answered here too
Deno.resolveDns = async (name, type) => { const at = out.at.get(String(name)); if (at && !at.length) throw new Deno.errors.NotFound('no record found'); return type === 'A' ? at || ['93.184.216.34'] : []; };
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
let open = 0;   // what is being asked or sent right now
globalThis.fetch = async (url, init) => { open++; try { return await answer(url, init); } finally { open--; } };
/** Until nothing is being asked or sent any more (some jobs send without waiting for the email), and until `seen` is true when given: two seconds at most. */
export const settled = async (seen = () => true) => { for (let i = 0, calm = 0; i < 400 && (calm < 6 || !seen()); i++) { await new Promise((r) => setTimeout(r, 5)); calm = open ? 0 : calm + 1; } };
const answer = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const sent = typeof init.body === 'string' ? init.body : '', stop = out.stopAt && isAt(out.stopAt, method, u.hostname + decodeURIComponent(u.pathname + u.search), sent);
  if (stop && !out.stopAt.answered) return stopHere();
  if (u.hostname === 'api.resend.com') {
    const key = new Headers(init.headers).get('Idempotency-Key'), had = key && out.keys.get(key);
    if (had) { out.repeats.push(key); return had === sent ? reply({ id: 'mail-again' }) : reply({ statusCode: 409, name: 'invalid_idempotent_request', message: 'This idempotency key has already been used on a request that had a different payload.' }, 409); }
    if (out.mailDown) return reply({ message: 'down' }, out.mailDown === true ? 500 : out.mailDown);
    const b = JSON.parse(sent), m = { to: [].concat(b.to).join(','), subject: b.subject, html: b.html, text: b.text || '', files: (b.attachments || []).map((a) => ({ name: a.filename, words: pdfWords(Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0))) })) };
    out.mails.push(m);
    if (key) out.keys.set(key, sent);
    if (out.onMail) await out.onMail(m);
    if (stop) return stopHere();
    if (out.mailLost > 0) { out.mailLost--; throw new TypeError('connection reset'); }
    return reply({ id: 'mail-' + out.mails.length });
  }
  if (u.hostname === 'rdap.org') {
    const name = decodeURIComponent(u.pathname.split('/').pop()), at = out.registry.get(name);
    out.asked.push(name);
    if (at === 'failed') return reply({}, 503);
    return at ? reply({ ldhName: name.toUpperCase(), status: ['client transfer prohibited'], events: [{ eventAction: 'registration', eventDate: '2015-01-10T00:00:00Z' }, { eventAction: 'expiration', eventDate: at.ends }],
      entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', at.registrar]]] }], nameservers: [{ ldhName: 'NS1.OLDHOST.EXAMPLE' }], secureDNS: { delegationSigned: false } }) : reply({}, 404);
  }
  if (u.hostname === 'api.netlify.com') return reply({ message: 'Not Found' }, 404);
  if (u.hostname === 'api.stripe.com') return reply(u.pathname.endsWith('/payment_links') ? { id: 'plink_' + (++links), url: 'https://pay.test/' + links } : { id: 'price_x', object: 'list', data: [] });
  if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {   // every name is at its old host, but for the hosting's own
    const name = String(u.searchParams.get('name')), kept = out.dns.get(`${u.searchParams.get('type')} ${name}`);
    if (kept) return reply({ Status: 0, Answer: kept.map((data) => ({ name: name + '.', type: { A: 1, MX: 15, TXT: 16 }[u.searchParams.get('type')], data })) });
    return reply({ Status: 0, Answer: ['A', '1'].includes(u.searchParams.get('type')) ? [{ name: name + '.', type: 1, data: /netlify/.test(name) ? '75.2.60.5' : '198.51.100.7' }] : [] });
  }
  if (u.hostname !== DB_HOST) {
    out.visited.push(u.hostname);
    if (out.down.has(u.hostname)) throw new TypeError('connection refused');
    const on = out.sendsTo.get(u.hostname);
    if (on) return init.redirect === 'manual' ? new Response(null, { status: 302, headers: { Location: on } }) : answer(on, init);
    if (/,%20/.test(u.pathname)) return new Response(null, { status: 404 });   // two addresses run together are nobody's page
    if (method === 'HEAD' && out.noHead.has(u.hostname)) return new Response(null, { status: out.noHead.get(u.hostname) });
    return new Response('<h1>Their own website</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  }
  const full = decodeURIComponent(u.pathname + u.search);
  const i = out.refuse.findIndex((f) => isAt(f, method, full, sent));
  if (i >= 0) { const f = out.refuse[i]; if (f.times && --f.times <= 0) out.refuse.splice(i, 1); return reply({ message: 'busy' }, 503); }
  return pg(url, init);
};
/** The words in a PDF our own writer made: the strings it draws, in order. */
export const pdfWords = (bytes) => [...new TextDecoder('latin1').decode(bytes).matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join(' ').replace(/\s+/g, ' ');
/** What a person reads in an email: the tags out, the entities back. */
export const words = (html) => String(html || '').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, '’').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();

export const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
export const owner = { kind: 'staff', userId: UID, email: OWNER, jwt: 'jwt-owner', requestId: 't' };
export const member = { agency_id: AG, member_id: MEMBER, email: OWNER, role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
export const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: b === undefined ? undefined : JSON.stringify(b) });
export const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
/** A route's answer. A read that failed is answered 502 at the front door (index.ts); here it is caught the same way. */
export const front = async (fn) => {
  try { const r = await quiet(fn), type = r.headers.get('Content-Type') || ''; return { status: r.status, body: /json/.test(type) ? await r.json() : null, pdf: /pdf/.test(type) ? pdfWords(new Uint8Array(await r.arrayBuffer())) : '' }; }
  catch (e) { if (e?.name === 'ReadFailed') return { status: 502, body: { error: 'read_failed', message: e.message }, pdf: '' }; throw e; }
};

const id = (n, k) => `${String(n).padStart(8, '0')}-${k}000-4000-8000-000000000000`;
let made = 0;
/** The studio alone. `now` moves the clock. */
let restore = null;
/** Moves the clock, and nothing else. */
export const clock = (now) => { if (restore) restore(); restore = pinClock(now); };
export function world(now) {
  if (now) clock(now);
  made = 0; open = 0;
  Object.assign(out, { mails: [], mailDown: false, onMail: null, registry: new Map(), asked: [], down: new Set(), visited: [], refuse: [], keys: new Map(), repeats: [], mailLost: 0, stopAt: null, dns: new Map(), machines: new Map(), dialled: [], sendsTo: new Map(), at: new Map(), noHead: new Map() });
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live', custom_domain: null, netlify_site_id: null, last_published_at: '2026-01-05T00:00:00+00:00' }],
    clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: OWNER, status: 'active' }],
    presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
    presence_agency_members: [{ id: MEMBER, agency_id: AG, email: OWNER, role: 'owner', status: 'active', user_id: UID }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: OWNER }], presence_locations: [{ site_id: STUDIO, timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00+00:00' }],
    presence_contacts: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [], presence_agency_clients: [], presence_entitlements: [],
    presence_monitor_connections: [], presence_settings: [], presence_plan_notices: [], presence_sales_templates: [], presence_uptime_days: [], suppressed_emails: [],
  });
}
/** One customer with a workspace. `domain`: the address typed on their Sites card; `record`: typed on their own page
 *  ('verified' in `proof` when they proved it is theirs); neither: no website at all. `days`: the checks a month's days had. */
export function client(o = {}) {
  const n = ++made, name = o.name || `Client ${n}`, cid = id(n, 5), ws = id(n, 9), T = db.tables;
  T.clients.push({ id: cid, name, email: o.email === undefined ? `person${n}@client${n}.example` : o.email, contact_email: null, status: 'active' });
  T.presence_sites.push({ id: ws, client_id: cid, edition: o.hosted ? 'presence' : 'monitor', status: o.hosted ? 'live' : 'ready', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: o.hosted ? '2026-05-01T00:00:00+00:00' : null,
    custom_domain: o.domain || null, netlify_site_id: o.hosted ? `nf-${n}` : null, offline_at: null, uptime_ok: o.ok ?? null, uptime_fail_streak: o.streak ?? 0, uptime_checked_at: null, domain_checked_at: null, domain_lookup_status: null, domain_registrar: '', domain_expires_at: null, ...(o.row || {}) });
  T.presence_identity.push({ site_id: ws, business_name: name });
  T.presence_entitlements.push({ client_id: cid, product: 'presence', plan: o.plan || (o.hosted ? 'presence' : 'business_os_only'), status: 'active' });
  T.presence_agency_clients.push({ agency_id: AG, site_id: ws, status: o.trashed ? 'trashed' : 'active', portal_only: !!o.portalOnly, tags: [], owner_email: '', assigned: [], notes: '', ...(o.trashed ? { trashed_at: '2026-12-01T00:00:00+00:00' } : {}) });
  T.presence_service_links.push({ id: id(n, 7), agency_site_id: STUDIO, customer_client_id: cid, customer_site_id: ws, project_id: id(n, 6), status: 'active', created_at: '2026-06-01T00:00:00+00:00' });
  T.presence_projects.push({ id: id(n, 6), site_id: STUDIO, title: `${name}’s work`, status: 'active', contact_id: null });
  if (o.record) T.presence_monitor_connections.push({ site_id: ws, url: `https://${o.record}/`, domain: o.record, platform: 'custom', method: 'meta', token: 'dds-000000000000000000000000', status: o.proof || 'pending', verified_at: o.proof === 'verified' ? '2026-06-01T00:00:00+00:00' : null, last_check_note: '' });
  for (const d of o.days || []) T.presence_uptime_days.push({ site_id: ws, ...d });
  if (o.report) setting(ws, o.report);
  return { cid, ws, name, email: T.clients.at(-1).email, site: () => T.presence_sites.find((s) => s.id === ws) };
}
/** Every day of a month looked at `checks` times, each look answered, but for `bad`: { day of the month: looks answered }. */
export const monthOf = (month, { from = 1, to, checks = 96, bad = {} } = {}) => {
  const [y, m] = month.split('-').map(Number), last = to || new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last - from + 1 }, (_, i) => from + i).map((d) => ({ day: `${month}-${String(d).padStart(2, '0')}`, checks, ok_checks: d in bad ? bad[d] : checks }));
};
/** The monthly report's stored setting, and reading it back. */
export function setting(ws, body) { db.tables.presence_sales_templates.push({ id: crypto.randomUUID(), site_id: ws, kind: 'proposal', name: '__monthly_report__', title: '', body: JSON.stringify(body), deleted_at: null, updated_at: '2026-11-01T00:00:00+00:00', created_by: 'studio' }); }
export const stored = (ws, name = '__monthly_report__') => { const r = db.tables.presence_sales_templates.find((x) => x.site_id === ws && x.name === name && !x.deleted_at); return r ? JSON.parse(r.body) : null; };

/** The suite's tally: ok(name, passed, note) and done(). */
export function tally() {
  let pass = 0; const failed = [];
  return {
    ok: (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, String(note).slice(0, 700)); } },
    done: () => { console.log(`\n${pass} passed, ${failed.length} failed`); if (failed.length) { console.log('FAILED:\n  ' + failed.join('\n  ')); Deno.exit(1); } },
  };
}
