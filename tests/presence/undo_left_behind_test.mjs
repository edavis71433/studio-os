// ── Round eight (Dec 13 review, report 23 finding 2): an undo that doesn't land is said, never swallowed ──
//   deno run --allow-read --allow-env tests/presence/undo_left_behind_test.mjs
// Five undo steps take back a half-finished step by deleting what it made: "+ New site" when the site
// can't join the studio (agency/sites.ts), Create website for a customer (routes/customers.ts), and a
// new customer account rolled back (commerce/account.ts undoCustomerAccount, routes/sales.ts convert,
// routes/admin.ts provisioning a studio). Each sent its delete with `.catch(() => {})` and never looked
// at the answer, and until migration 0546 the database refused every one of them (the change log's
// trigger fired on the cascade). So the person read "The site didn't save, please try again", the site,
// its customer record and its plan stayed, unlinked, and a second try made a second set. Now an undo
// that doesn't land is written to the server's error list (ops_errors, which Health shows) and the
// person is told part of it may show up unlinked. Drives the real routes and helpers against a pretend
// database that refuses those deletes the way the live one did. Fake names only.
Deno.env.set('SUPABASE_URL', 'http://stub.local');
Deno.env.set('SERVICE_ROLE_KEY', 'service-key');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('RESEND_KEY');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const NOW = '2026-12-13T18:00:00.000Z';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', ME = '11111111-1111-4111-8111-111111111111', UID = '99999999-0000-4000-8000-000000000009';
const OWN = 'e5e5e5e5-e5e5-4e5e-8e5e-e5e5e5e5e5e5', CO = 'c5000000-0000-4000-8000-000000000005';

let T, opts;
function reset(o = {}) {
  opts = { claimFails: false, deletesRefused: false, ...o };
  T = {
    presence_agency_members: [{ id: ME, agency_id: AG, email: 'eric@studio.example', role: 'owner', status: 'active', user_id: UID }],
    presence_agency_clients: [],
    presence_sites: [{ id: OWN, client_id: CO, edition: 'presence', status: 'live', last_published_at: '2026-09-01T00:00:00Z', custom_domain: 'mystudio.example', netlify_site_id: 'nf-own', template_slug: 'business-classic', template_version: '1.0.0' }],
    clients: [{ id: CO, name: 'Bright Studio', email: 'eric@studio.example' }],
    contacts: [], ops_errors: [], presence_change_events: [],
  };
}
function match(r, k, v) {
  const val = (x) => decodeURIComponent(x).replace(/^"(.*)"$/, '$1');
  if (v.startsWith('eq.')) return String(r[k]) === val(v.slice(3));
  if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
  if (v === 'is.null') return r[k] === null || r[k] === undefined;
  if (v === 'not.is.null') return r[k] !== null && r[k] !== undefined;
  return true;
}
const CTRL = ['select', 'limit', 'order', 'on_conflict'];
const rowsFor = (table, params) => { let rows = (T[table] || []).filter((r) => [...params.entries()].every(([k, v]) => CTRL.includes(k) || k === 'or' || match(r, k, v))); const lim = Number(params.get('limit')); if (lim) rows = rows.slice(0, lim); return rows; };
// the live database before 0546: a delete that reaches a site's change log is refused whole
const IMMUTABLE = { code: 'P0001', details: null, hint: null, message: 'presence: presence_change_events rows are immutable' };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body) : null;
  const reply = (b, status = 200) => new Response(b === null ? null : JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.host === 'api.netlify.com') { const name = body?.name || u.pathname.split('/').pop(); return reply({ id: 'nf-new', name, default_domain: `${name}.netlify.app`, state: 'ready' }, method === 'POST' ? 201 : 200); }
  if (u.pathname.startsWith('/auth/v1/')) return reply({}, 200);
  const table = u.pathname.replace(/^.*\/rest\/v1\//, '');
  const auth = String(new Headers(init.headers).get('Authorization') || '');
  if (method === 'GET' && table === 'presence_sites' && /jwt-studio/.test(auth)) return reply(T.presence_sites.filter((s) => s.id === OWN));
  if (method === 'GET' && /jwt-/.test(auth)) return reply([]);
  if (method === 'GET' || method === 'HEAD') return reply(rowsFor(table, u.searchParams));
  if (method === 'POST' && table === 'presence_agency_clients' && opts.claimFails) return reply({ message: 'busy' }, 503);
  if (method === 'DELETE' && opts.deletesRefused && ['clients', 'presence_sites'].includes(table)) return reply(IMMUTABLE, 400);
  if (method === 'PATCH') { const hit = rowsFor(table, u.searchParams); hit.forEach((r) => Object.assign(r, body)); return reply(hit); }
  if (method === 'DELETE') { const hit = rowsFor(table, u.searchParams); T[table] = (T[table] || []).filter((r) => !hit.includes(r)); return reply(hit); }
  if (method === 'POST') { const rows = (Array.isArray(body) ? body : [body]).map((r) => ({ id: crypto.randomUUID(), created_at: NOW, ...r })); (T[table] = T[table] || []).push(...rows); return reply(rows, 201); }
  return reply([]);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { undoCustomerAccount } = await import('../../supabase/functions/presence/commerce/account.ts');
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const PRINCIPAL = { kind: 'client', userId: UID, email: 'eric@studio.example' };
async function newSite(name) {
  const req = new Request('http://stub.local/functions/v1/presence/agency/sites', { method: 'POST', body: JSON.stringify({ business_name: name }), headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-studio' } });
  const res = await quiet(() => handleAgency(req, '/agency/sites', 'POST', member, PRINCIPAL, {}));
  return { status: res.status, body: await res.json().catch(() => null) };
}
const noted = () => T.ops_errors.filter((e) => /undo/i.test(String(e.kind || '')));

// ═══ 1. + New site: the site can't join the studio ═══
{
  reset({ claimFails: true, deletesRefused: true });
  const r = await newSite('Juniper Floral');
  ok('+ New site, undo refused: it still says the site didn\'t save', r.status === 502, `${r.status} ${JSON.stringify(r.body)}`);
  ok('+ New site, undo refused: it says part of it may show up unlinked (was: "please try again", nothing more)', /couldn’t be cleared away/.test(String(r.body?.message || '')), String(r.body?.message));
  ok('+ New site, undo refused: the leftover is written where Health shows it (was: nowhere)', noted().length === 1 && /New site|new site/.test(String(noted()[0]?.detail || '')), JSON.stringify(T.ops_errors));
}
{
  reset({ claimFails: true });
  const r = await newSite('Juniper Floral');
  ok('+ New site, undo landing: the usual words, nothing noted, nothing left', r.status === 502 && !/cleared away/.test(String(r.body?.message || '')) && noted().length === 0 && !T.clients.some((c) => c.name === 'Juniper Floral'), `${JSON.stringify(r.body)} ${JSON.stringify(T.clients)}`);
}
// ═══ 2. a new customer account rolled back ═══
{
  reset({ deletesRefused: true });
  T.clients.push({ id: 'c9000000-0000-4000-8000-000000000009', name: 'New Customer', email: 'new@shop.example' });
  const landed = await quiet(() => undoCustomerAccount('c9000000-0000-4000-8000-000000000009', null));
  ok('account undo refused: it says so (was: nothing, it returned nothing)', landed === false, String(landed));
  ok('account undo refused: …and the leftover is written where Health shows it', noted().length === 1, JSON.stringify(T.ops_errors));
  reset();
  T.clients.push({ id: 'c9000000-0000-4000-8000-000000000009', name: 'New Customer', email: 'new@shop.example' });
  ok('account undo landing: true, and the record is gone', (await quiet(() => undoCustomerAccount('c9000000-0000-4000-8000-000000000009', null))) === true && !T.clients.some((c) => c.name === 'New Customer') && noted().length === 0);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
