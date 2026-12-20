// ── + New site says where it stopped (Dec 19 2026, the coordinator's urgent fix) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/new_site_error_test.mjs
// New site failed five times on the live app (Dec 19, 8:56 to 9:00 PM Pacific), each POST /agency/sites a 502
// "provision_incomplete", "We created the account but hit a snag provisioning the workspace." Nothing said which step
// stopped it or what Netlify answered: commerce/provision.ts knew the step but not Netlify's status, and
// provisionCustomerAccount (routes/sales.ts) dropped the step for one word. Driven here against a Netlify that refuses:
// the reply's error names the step and Netlify's status ("hosting_create_failed 401"), one console.error line says the
// same, the person reads a plain sentence, and nothing is left behind.
// Part A: the provisioner. Part B: the customer account New site uses. Part C: POST /agency/sites itself.
import { installFakePostgrest } from './fake_pgrst.mjs';
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };

// Netlify, stood in: how it answers this run
let NF = 'ok';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = String(init.method || 'GET').toUpperCase();
  if (u.host === 'api.netlify.com') {
    const reply = (b, s) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
    if (NF === 'down') throw new TypeError('error sending request for url (https://api.netlify.com/api/v1/sites): connection reset');
    if (method === 'POST' && u.pathname === '/api/v1/sites') {
      if (NF === 'refuse') return reply({ code: 401, message: 'Access Denied: your token is not valid' }, 401);
      if (NF === 'taken') return reply({ errors: { subdomain: ['must be unique'] } }, 422);
      const name = JSON.parse(String(init.body)).name;
      return reply({ id: 'nf-1', name, default_domain: `${name}.netlify.app`, state: 'ready' }, 201);
    }
    if (method === 'GET') {
      if (NF === 'verify') return reply({ code: 403, message: 'Forbidden' }, 403);
      if (NF === 'taken') return reply({ code: 404, message: 'Not Found' }, 404);
      return reply({ id: 'nf-1', name: 'x', default_domain: 'x.netlify.app', state: 'ready' }, 200);
    }
  }
  return realFetch(url, init);
};
// console.error, heard
const said = [];
const realError = console.error;
console.error = (...a) => { said.push(a.map(String).join(' ')); };

const P = await import('../../supabase/functions/presence/commerce/provision.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const CLIENT = '19191919-0000-4000-8000-000000000001';
const seed = () => { db.reset({ clients: [{ id: CLIENT, name: 'Ridge Bakery', status: 'active' }], presence_sites: [], presence_entitlements: [], presence_identity: [], presence_brand_profile: [], presence_first_run: [], presence_change_events: [], presence_contacts: [] }); said.length = 0; };
const provision = () => P.provisionForSignup({ clientId: CLIENT, businessName: 'Ridge Bakery', plan: 'presence', patch: { status: 'active' } });
const hostingSentence = 'We couldn’t set up its hosting at Netlify just now, so nothing was made. Try again in a few minutes. If it keeps happening, the Netlify connection needs a look.';

// ═══ A. the provisioner says where it stopped, and what Netlify answered ═══
await check('A1: Netlify refuses to make the site: the step and Netlify’s status, and one log line saying both', async () => {
  seed(); NF = 'refuse';
  const r = await provision();
  return r.ok === false && r.error === 'hosting_create_failed' && r.status === 401 && P.provisionCode(r) === 'hosting_create_failed 401'
    && said.length === 1 && /stopped at hosting_create_failed 401/.test(said[0]) && /Access Denied/.test(said[0]);
});
await check('A2: Netlify makes it but won’t show it: the checking step, with its status', async () => {
  seed(); NF = 'verify';
  const r = await provision();
  return r.error === 'hosting_verify_failed' && r.status === 403 && P.provisionCode(r) === 'hosting_verify_failed 403' && said.some((l) => /hosting_verify_failed 403/.test(l));
});
await check('A3: the name is taken and the one there can’t be read: that step, with its status', async () => {
  seed(); NF = 'taken';
  const r = await provision();
  return r.error === 'hosting_name_taken' && P.provisionCode(r) === 'hosting_name_taken 404';
});
await check('A4: Netlify doesn’t answer at all: the step it was on, said as no answer, never a thrown error', async () => {
  seed(); NF = 'down';
  const r = await provision();
  return r.ok === false && r.error === 'hosting_create_failed' && r.status === 0 && P.provisionCode(r) === 'hosting_create_failed' && said.some((l) => /no answer from Netlify/.test(l));
});
await check('A5: a step with no outside answer keeps its name alone, and the callers that read the names still can', async () => {
  seed(); NF = 'ok';
  const was = Deno.env.get('NETLIFY_AUTH_TOKEN');
  const r = await provision();
  return r.ok === true && was === 'netlify-test' && P.provisionCode({ error: 'hosting_unconfigured' }) === 'hosting_unconfigured' && P.provisionCode({ error: 'site_create_failed', status: undefined }) === 'site_create_failed';
});
ok('A6: the sentences are plain, with no codes', P.provisionWords({ error: 'hosting_create_failed' }) === hostingSentence
  && /^We couldn’t save the new site just now/.test(P.provisionWords({ error: 'site_create_failed' })) && !/_|[0-9]{3}/.test(P.provisionWords({ error: 'hosting_verify_failed' })));

// ═══ B. the customer account New site makes, with nobody emailed ═══
await check('B1: the reply’s error names the step and Netlify’s status; the person reads a plain sentence; nothing is left behind', async () => {
  db.reset({ clients: [], presence_sites: [], presence_entitlements: [], presence_identity: [], presence_brand_profile: [], presence_first_run: [], presence_change_events: [], presence_contacts: [] });
  said.length = 0; NF = 'refuse';
  const r = await S.provisionCustomerAccount({ email: '', businessName: 'Ridge Bakery', plan: 'presence', actorEmail: 'studio@studio.example' });
  // the customer record it made is taken away again; the database drops its site and plan with it (on delete cascade,
  // which the in-memory one doesn't copy), so any site row left here belongs to a record that is gone
  const clientsLeft = (db.tables.clients || []).length, orphans = (db.tables.presence_sites || []).every((x) => !(db.tables.clients || []).some((c) => c.id === x.client_id));
  return r.ok === false && r.error === 'hosting_create_failed 401' && r.message === hostingSentence && r.httpStatus === 502
    && clientsLeft === 0 && orphans && said.filter((l) => /\[provision\]/.test(l)).length === 1;
});

// ═══ C. POST /agency/sites, as the New site sheet calls it ═══
await check('C1: + New site answers 502 with the step and Netlify’s status, and the sheet’s sentence', async () => {
  db.reset({ clients: [], presence_sites: [], presence_entitlements: [], presence_identity: [], presence_brand_profile: [], presence_first_run: [], presence_change_events: [], presence_contacts: [], presence_agency_clients: [], presence_agency_members: [] });
  said.length = 0; NF = 'refuse';
  const member = { agency_id: 'aaaaaaaa-0000-4000-8000-000000000001', member_id: 'm1', email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
  const req = new Request('http://stub.local/functions/v1/presence/agency/sites', { method: 'POST', body: JSON.stringify({ business_name: 'Ridge Bakery' }), headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, '/agency/sites', 'POST', member, { kind: 'client', userId: 'u1', email: 'eric@studio.example' }, {});
  const b = await res.json();
  return res.status === 502 && b.error === 'hosting_create_failed 401' && b.message === hostingSentence && said.filter((l) => /\[provision\]/.test(l)).length === 1;
});

console.error = realError;
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
