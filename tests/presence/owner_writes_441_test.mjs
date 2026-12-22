// ── Builder item 441, the server's half: an owner's draft writes go through the server ──
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_writes_441_test.mjs
// The ten client rules on the draft tables let a signed-in client write them straight into
// the database, around the server's checks. Migration 0294 makes them read-only, so the
// server writes an owner's draft with its own key instead, held to the owner's own site the
// way a studio's scoped write is (lib/db.ts siteDb, pinViolation). Ownership stays the
// database's answer: before the first write of a request, the site is read under the owner's
// sign-in. This drives siteDb's owner path against a stand-in for PostgREST.
Deno.env.set('SUPABASE_URL', 'http://stub.local');
Deno.env.set('SERVICE_ROLE_KEY', 'SERVICE-KEY');
Deno.env.set('SUPABASE_ANON_KEY', 'ANON-KEY');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNS = { 'jwt-owner': [SITE], 'jwt-stranger': [] };
let calls = [], siteReadFails = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const headers = new Headers(init.headers);
  const token = (headers.get('Authorization') || '').replace(/^Bearer /, '');
  const table = u.pathname.replace('/rest/v1/', '');
  const method = (init.method || 'GET').toUpperCase();
  calls.push({ table, method, query: decodeURIComponent(u.search), role: token === 'SERVICE-KEY' ? 'service' : 'user', token, apikey: headers.get('apikey') });
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (table === 'presence_sites') {
    if (siteReadFails) return reply({ message: 'boom' }, 500);
    const id = u.searchParams.get('id')?.replace(/^eq\./, '');
    return reply((OWNS[token] || []).includes(id) ? [{ id }] : []);
  }
  return reply(method === 'GET' ? [] : [{ id: 'row', site_id: SITE }], method === 'POST' ? 201 : 200);
};
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

const { siteDb, OWNER_DRAFT_TABLES } = await import('../../supabase/functions/presence/lib/db.ts');
const site = { id: SITE };
const owner = (jwt = 'jwt-owner') => siteDb(jwt, site, { scope: null, member: null });
const siteReads = () => calls.filter((c) => c.table === 'presence_sites');
const writes = () => calls.filter((c) => c.table !== 'presence_sites' && c.method !== 'GET');
const patch = (body = { updated_at: '2026-11-22T12:00:00Z' }) => ({ method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });   // a column all ten have
const upsert = () => ({ method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ site_id: SITE, tagline: 'x' }) });

ok('the ten draft tables, the ones whose client rules 0294 makes read-only', OWNER_DRAFT_TABLES.size === 10 && ['presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations', 'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile'].every((t) => OWNER_DRAFT_TABLES.has(t)));

// reads are as they were
calls = [];
let r = await owner()(`presence_settings?site_id=eq.${SITE}&select=pages&limit=1`);
ok('a read of the draft stays under the owner\'s JWT and the anon key, with no extra read', r.ok && calls.length === 1 && calls[0].role === 'user' && calls[0].token === 'jwt-owner' && calls[0].apikey === 'ANON-KEY');

// every draft table's write goes through the server, pinned, once the site is the owner's
for (const t of OWNER_DRAFT_TABLES) {
  calls = [];
  r = await owner()(`${t}?site_id=eq.${SITE}&select=site_id`, patch());   // four of them have one row a site, and no id
  ok(`${t}: the site is read under the owner's JWT first, then the write is the service role`, r.ok && siteReads().length === 1 && siteReads()[0].role === 'user' && siteReads()[0].token === 'jwt-owner' && writes().length === 1 && writes()[0].role === 'service' && writes()[0].query.includes(`site_id=eq.${SITE}`), JSON.stringify(calls));
}
calls = [];
r = await owner()(`presence_identity?on_conflict=site_id&select=tagline`, upsert());
ok('the upsert a singleton save sends (on site_id) goes through the server too', r.ok && writes().length === 1 && writes()[0].role === 'service' && writes()[0].method === 'POST');

calls = [];
const db = owner();
await db(`presence_offerings?id=eq.row&site_id=eq.${SITE}&select=id`, patch());
await db(`presence_faqs?id=eq.row&site_id=eq.${SITE}&select=id`, patch());
await db('presence_posts?select=id', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: SITE, title: 'x', slug: 'x' }) });
ok('three writes in one request ask the database once whose site it is', siteReads().length === 1 && writes().length === 3 && writes().every((c) => c.role === 'service'));

// what stays under the JWT, and what is refused
calls = [];
r = await owner()(`presence_plan_notices?site_id=eq.${SITE}&id=eq.n1`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) });
ok('a write to any other table is unchanged: under the owner\'s JWT, no extra read', calls.length === 1 && calls[0].role === 'user' && calls[0].table === 'presence_plan_notices');

calls = [];
r = await quiet(() => owner()('presence_offerings?id=eq.row', patch()));
ok('an owner\'s write that is not pinned to their site is refused, and never sent', !r.ok && r.status === 403 && r.text === 'not_filtered_to_site' && writes().length === 0);
calls = [];
r = await quiet(() => owner()('presence_faqs?select=id', { method: 'POST', body: JSON.stringify({ site_id: OTHER, question: 'x' }) }));
ok('…and so is an insert naming another site', !r.ok && r.status === 403 && r.text === 'insert_outside_site' && writes().length === 0);
calls = [];
r = await quiet(() => owner()(`presence_settings?site_id=eq.${SITE}`, { method: 'DELETE' }));
ok('…and a hard delete, which no draft route sends', !r.ok && r.status === 403 && r.text === 'method_not_allowed' && writes().length === 0);

calls = [];
const stranger = siteDb('jwt-stranger', site, { scope: null, member: null });
const ins = await quiet(() => stranger('presence_faqs?select=id', { method: 'POST', body: JSON.stringify({ site_id: SITE, question: 'x' }) }));
const upd = await quiet(() => stranger(`presence_faqs?id=eq.row&site_id=eq.${SITE}&select=id`, patch()));
ok('a caller whose site it isn\'t is answered as the write rules answered: the insert refused…', !ins.ok && ins.status === 403 && ins.json?.code === '42501');
ok('…the update finds nothing, and neither one is sent', upd.ok && Array.isArray(upd.json) && upd.json.length === 0 && writes().length === 0);

calls = []; siteReadFails = true;
r = await quiet(() => owner()(`presence_faqs?id=eq.row&site_id=eq.${SITE}&select=id`, patch()));
siteReadFails = false;
ok('if the database can\'t say whose site it is, nothing is written', writes().length === 0 && r.ok && r.json.length === 0);

// a studio's scope and a member's seat keep their own path
calls = [];
r = await siteDb('jwt-studio', site, { scope: { site_id: SITE, name: 'x' }, member: null })(`presence_faqs?id=eq.row&site_id=eq.${SITE}&select=id`, patch());
ok('a studio\'s scoped write is as it was: the service role, no ownership read', siteReads().length === 0 && writes().length === 1 && writes()[0].role === 'service');

const failed = results.filter((x) => !x).length;
console.log(`\n════ OWNER WRITES (item 441): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
