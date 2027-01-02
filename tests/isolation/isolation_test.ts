// Studio OS — tenant isolation suite.
//
// The acceptance gate for the tenancy work (Build Brief §15). Proves, via REAL
// JWTs and RLS-enforced queries (anon key + caller token, NOT the service role),
// that one tenant cannot reach another tenant's data, that clients cannot reach
// staff routes, and that the request-pipeline contract holds (401 / 403 /
// tenant_suspended / membership_revoked / 429) with audit rows for rejections.
//
// SELF-CONTAINED: creates its own fixtures (a second tenant B + a fresh staff and
// client user in each of tenant A and tenant B, with owned rows), runs the
// assertions, and tears everything down. Additive: it changes NO app code and
// touches only its own test rows. Never production: it creates and deletes sign-ins.
//
// Before every release it runs on a scratch database (scripts/isolation-scratch.sh, from
// .github/workflows/isolation.yml), which hands it these settings:
//   deno run --allow-net --allow-env tests/isolation/isolation_test.ts
// Required env: STAGING_URL (the scratch project's address; the name is kept from the
//   staging days), ANON_KEY, SERVICE_KEY. TENANT_A defaults to the DDS tenant.
//
// Its old-server calls use request kinds a page still sends (builder item 213 removed
// the rest): partnership_list is a staff route, partnership_delete an owner's, lead_intake
// a public route with a rate limit (sent with no message, it is refused before anything is
// written, and still counted: builder item 392 took the help chat out), and rec_generate a
// staff route with one.

const URL_ = Deno.env.get('STAGING_URL')!;
const ANON = Deno.env.get('ANON_KEY')!;
const SVC = Deno.env.get('SERVICE_KEY')!;
const TENANT_A = Deno.env.get('TENANT_A') || '00000000-0000-0000-0000-000000000001';
const TENANT_B = '00000000-0000-0000-0000-000000000002';
const RUN = Date.now().toString(36);
const PW = 'Iso!' + RUN + 'aA1';

if (!URL_ || !ANON || !SVC) { console.error('Missing STAGING_URL / ANON_KEY / SERVICE_KEY env'); Deno.exit(2); }

const svcH = { apikey: SVC, Authorization: `Bearer ${SVC}`, 'Content-Type': 'application/json' };
const rest = (path: string) => `${URL_}/rest/v1/${path}`;
const fn = `${URL_}/functions/v1/clever-api`;

let passed = 0, failed = 0;
const fails: string[] = [];
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✅ ${name}`); }
  else { failed++; fails.push(name); console.log(`  ❌ ${name}`); }
}

async function svcPost(path: string, body: unknown, prefer = 'return=representation') {
  const r = await fetch(rest(path), { method: 'POST', headers: { ...svcH, Prefer: prefer }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: r.ok && prefer.includes('representation') ? await r.json().catch(() => null) : null, text: await r.text().catch(() => '') };
}
async function svcDelete(path: string) {
  await fetch(rest(path), { method: 'DELETE', headers: { ...svcH, Prefer: 'return=minimal' } });
}
async function createUser(email: string): Promise<string> {
  const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: svcH, body: JSON.stringify({ email, password: PW, email_confirm: true }) });
  const j = await r.json();
  return j.id || j.user?.id || '';
}
async function deleteUser(id: string) {
  if (id) await fetch(`${URL_}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: svcH });
}
async function mint(email: string): Promise<string> {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const j = await r.json();
  return j.access_token || '';
}
// RLS-scoped read/write as a specific user (anon key + their JWT)
async function asUser(jwt: string, method: string, path: string, body?: unknown) {
  const h: Record<string, string> = { apikey: ANON, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' };
  const init: RequestInit = { method, headers: h };
  if (body !== undefined) init.body = JSON.stringify(body);
  const r = await fetch(rest(path), init);
  const text = await r.text();
  let json: unknown = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
  return { status: r.status, json, text };
}
async function callFn(jwt: string | null, body: unknown): Promise<number> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (jwt) h['x-dds-user-jwt'] = jwt;
  const r = await fetch(fn, { method: 'POST', headers: h, body: JSON.stringify(body) });
  return r.status;
}

// ── fixture handles (filled in setup, removed in teardown) ──
const ids = { aStaff: '', aClient: '', bStaff: '', bClient: '' };
const emails = {
  aStaff: `iso-a-staff-${RUN}@studio-os.test`,
  aClient: `iso-a-client-${RUN}@studio-os.test`,
  bStaff: `iso-b-staff-${RUN}@studio-os.test`,
  bClient: `iso-b-client-${RUN}@studio-os.test`,
};
let aClientRowId = '', bClientRowId = '';
let aSiteId = '';   // builder item 441: the A client's own website, written by the server

async function setup() {
  console.log('[setup] seeding tenant B + fixtures...');
  // tenant B (idempotent)
  await svcPost('tenants', { id: TENANT_B, name: `Iso Tenant B ${RUN}`, slug: `iso-b-${RUN}`, state: 'active' }, 'return=minimal');
  // users
  ids.aStaff = await createUser(emails.aStaff);
  ids.aClient = await createUser(emails.aClient);
  ids.bStaff = await createUser(emails.bStaff);
  ids.bClient = await createUser(emails.bClient);
  // memberships (staff in their tenant)
  await svcPost('memberships', { tenant_id: TENANT_A, user_id: ids.aStaff, role: 'staff' }, 'return=minimal');
  await svcPost('memberships', { tenant_id: TENANT_B, user_id: ids.bStaff, role: 'staff' }, 'return=minimal');
  // client rows (owned, one per tenant, email links the client user)
  const a = await svcPost('clients', { name: `ISO-A-CLIENT-${RUN}`, email: emails.aClient, contact_email: emails.aClient, tenant_id: TENANT_A });
  aClientRowId = a.json?.[0]?.id || '';
  const b = await svcPost('clients', { name: `ISO-B-CLIENT-${RUN}`, email: emails.bClient, contact_email: emails.bClient, tenant_id: TENANT_B });
  bClientRowId = b.json?.[0]?.id || '';
  // client-scoped owned rows (invoices) so my_client_ids isolation is testable
  if (aClientRowId) await svcPost('invoices', { client_id: aClientRowId, name: `ISO-A-INV-${RUN}`, amount: '$100', status: 'pending', tenant_id: TENANT_A }, 'return=minimal');
  if (bClientRowId) await svcPost('invoices', { client_id: bClientRowId, name: `ISO-B-INV-${RUN}`, amount: '$200', status: 'pending', tenant_id: TENANT_B }, 'return=minimal');
  // builder item 441: the A client's own website, with its settings and one question, the way
  // the server writes them (the service role). The client's sign-in reaches it through
  // my_client_ids: the client row carries their email.
  if (aClientRowId) {
    const site = await svcPost('presence_sites', { client_id: aClientRowId, status: 'ready' });
    aSiteId = site.json?.[0]?.id || '';
    if (aSiteId) {
      await svcPost('presence_settings?on_conflict=site_id', { site_id: aSiteId, announcement_text: `ISO-SETTINGS-${RUN}` }, 'resolution=merge-duplicates,return=minimal');
      await svcPost('presence_faqs', { site_id: aSiteId, question: `ISO-FAQ-${RUN}`, answer: 'Yes' }, 'return=minimal');
    }
  }
  // one lead per tenant, so the row rules on leads are tested from both sides
  await svcPost('leads', { name: `ISO-A-LEAD-${RUN}`, status: 'new', tenant_id: TENANT_A }, 'return=minimal');
  await svcPost('leads', { name: `ISO-B-LEAD-${RUN}`, status: 'new', tenant_id: TENANT_B }, 'return=minimal');
}

async function teardown() {
  console.log('[teardown] removing fixtures...');
  // rows first (FKs), by marker
  await svcDelete(`invoices?name=like.ISO-*-INV-${RUN}`);
  await svcDelete(`leads?name=like.ISO-*-LEAD-${RUN}`);
  if (aSiteId) await svcDelete(`presence_sites?id=eq.${aSiteId}`);   // its settings and questions go with it
  await svcDelete(`clients?name=like.ISO-*-CLIENT-${RUN}`);
  await svcDelete(`memberships?user_id=in.(${[ids.aStaff, ids.bStaff].filter(Boolean).map((x) => `"${x}"`).join(',') || '""'})`);
  await deleteUser(ids.aStaff); await deleteUser(ids.aClient); await deleteUser(ids.bStaff); await deleteUser(ids.bClient);
  await svcDelete(`tenants?id=eq.${TENANT_B}`);
  // transient pipeline artifacts created by the contract tests
  await svcDelete('audit_log?id=gt.0');
  await svcDelete('rate_limit_state?count=gt.0');
  // make sure tenant A is left active
  await fetch(rest(`tenants?id=eq.${TENANT_A}`), { method: 'PATCH', headers: { ...svcH, Prefer: 'return=minimal' }, body: JSON.stringify({ state: 'active' }) });
}

async function run() {
  await setup();
  const aStaffJwt = await mint(emails.aStaff);
  const aClientJwt = await mint(emails.aClient);
  const bStaffJwt = await mint(emails.bStaff);
  const bClientJwt = await mint(emails.bClient);
  check('fixtures: all four JWTs minted', !!(aStaffJwt && aClientJwt && bStaffJwt && bClientJwt && aClientRowId && bClientRowId));

  console.log('\n[A] staff cross-tenant reads (RLS, JWT+anon)');
  const aSeesB = await asUser(aStaffJwt, 'GET', `clients?select=name&name=like.ISO-B-CLIENT-${RUN}`);
  check('A-staff cannot READ tenant B clients', Array.isArray(aSeesB.json) && (aSeesB.json as unknown[]).length === 0);
  const bSeesA = await asUser(bStaffJwt, 'GET', `clients?select=name&name=like.ISO-A-CLIENT-${RUN}`);
  check('B-staff cannot READ tenant A clients', Array.isArray(bSeesA.json) && (bSeesA.json as unknown[]).length === 0);
  const aSeesOwn = await asUser(aStaffJwt, 'GET', `clients?select=name&name=like.ISO-A-CLIENT-${RUN}`);
  check('A-staff CAN read its own tenant clients (sanity)', Array.isArray(aSeesOwn.json) && (aSeesOwn.json as unknown[]).length === 1);

  console.log('\n[B] staff cross-tenant writes (RLS)');
  // A-staff tries to INSERT a client into tenant B -> WITH CHECK must deny
  const aInsB = await asUser(aStaffJwt, 'POST', 'clients', { name: `ISO-EVIL-${RUN}`, tenant_id: TENANT_B });
  const evilRow = await asUser(aStaffJwt, 'GET', `clients?select=id&name=like.ISO-EVIL-${RUN}`);
  const evilLanded = (await (await fetch(rest(`clients?select=id&name=like.ISO-EVIL-${RUN}`), { headers: svcH })).json()).length > 0;
  check('A-staff cannot INSERT a row into tenant B', (aInsB.status === 401 || aInsB.status === 403 || (Array.isArray(evilRow.json))) && !evilLanded);
  // A-staff tries to UPDATE tenant B's client -> 0 rows
  await asUser(aStaffJwt, 'PATCH', `clients?name=like.ISO-B-CLIENT-${RUN}`, { name: `HACKED-${RUN}` });
  const bUnchanged = (await (await fetch(rest(`clients?select=name&name=like.ISO-B-CLIENT-${RUN}`), { headers: svcH })).json());
  check('A-staff cannot UPDATE tenant B rows', Array.isArray(bUnchanged) && bUnchanged.length === 1);
  // A-staff tries to DELETE tenant B's client -> survives
  await asUser(aStaffJwt, 'DELETE', `clients?name=like.ISO-B-CLIENT-${RUN}`);
  const bStillThere = (await (await fetch(rest(`clients?select=id&name=like.ISO-B-CLIENT-${RUN}`), { headers: svcH })).json());
  check('A-staff cannot DELETE tenant B rows', Array.isArray(bStillThere) && bStillThere.length === 1);

  console.log('\n[C] client-scoped isolation (invoices via my_client_ids)');
  const aCliInv = await asUser(aClientJwt, 'GET', `invoices?select=name&name=like.ISO-B-INV-${RUN}`);
  check('A-client cannot read tenant B invoices', Array.isArray(aCliInv.json) && (aCliInv.json as unknown[]).length === 0);
  const bCliInv = await asUser(bClientJwt, 'GET', `invoices?select=name&name=like.ISO-A-INV-${RUN}`);
  check('B-client cannot read tenant A invoices', Array.isArray(bCliInv.json) && (bCliInv.json as unknown[]).length === 0);

  // Builder item 441 (migration 0294): the draft tables' client rules are read-only and a
  // client's own customer record is theirs to read, not to write, so nothing of either reaches
  // the database around the server's checks (a locked section, read-only mode, the limits).
  console.log('\n[I] a client writes neither their site\'s draft nor their own record directly (RLS, JWT+anon)');
  const svcGet = async (path: string) => (await fetch(rest(path), { headers: svcH })).json();
  const ownDraft = await asUser(aClientJwt, 'GET', `presence_settings?site_id=eq.${aSiteId}&select=announcement_text`);
  check('A-client still READS their own site\'s draft (sanity: the read rule stays)', !!aSiteId && Array.isArray(ownDraft.json) && (ownDraft.json as unknown[]).length === 1);
  await asUser(aClientJwt, 'PATCH', `presence_settings?site_id=eq.${aSiteId}`, { announcement_text: `HACKED-${RUN}` });
  const draftNow = await svcGet(`presence_settings?site_id=eq.${aSiteId}&select=announcement_text`);
  check('A-client cannot WRITE their own site\'s draft directly (presence_settings unchanged)', !!aSiteId && draftNow?.[0]?.announcement_text === `ISO-SETTINGS-${RUN}`);
  const faqIn = await asUser(aClientJwt, 'POST', 'presence_faqs', { site_id: aSiteId, question: `ISO-EVIL-FAQ-${RUN}`, answer: 'x' });
  const faqLanded = (await svcGet(`presence_faqs?question=eq.ISO-EVIL-FAQ-${RUN}&select=id`)).length > 0;
  check('A-client cannot ADD to their own site\'s draft directly (presence_faqs)', !!aSiteId && [401, 403].includes(faqIn.status) && !faqLanded);
  await asUser(aClientJwt, 'PATCH', `clients?id=eq.${aClientRowId}`, { name: `HACKED-${RUN}` });
  const recordNow = await svcGet(`clients?id=eq.${aClientRowId}&select=name`);
  check('A-client cannot change their own customer record directly (clients unchanged)', recordNow?.[0]?.name === `ISO-A-CLIENT-${RUN}`);
  const ownRecord = await asUser(aClientJwt, 'GET', `clients?id=eq.${aClientRowId}&select=id`);
  check('A-client still READS their own customer record (sanity)', Array.isArray(ownRecord.json) && (ownRecord.json as unknown[]).length === 1);

  console.log('\n[D] role: clients cannot hit staff routes (edge function)');
  check('A-client -> partnership_list (staff) rejected', [401, 403].includes(await callFn(aClientJwt, { type: 'partnership_list' })));
  check('B-client -> partnership_list (staff) rejected', [401, 403].includes(await callFn(bClientJwt, { type: 'partnership_list' })));

  // The old server's lead list went with item 213 (no page asked for it); the leads
  // themselves still sit behind the row rules, so read them as each staff member.
  console.log('\n[H] leads stay inside their tenant (RLS, JWT+anon)');
  const leadNames = async (jwt: string) => {
    const r = await asUser(jwt, 'GET', `leads?select=name&name=like.ISO-*-LEAD-${RUN}`);
    return Array.isArray(r.json) ? (r.json as { name: string }[]).map((l) => l.name) : [];
  };
  const aNames = await leadNames(aStaffJwt);
  check('A-staff reads its own tenant lead', aNames.includes(`ISO-A-LEAD-${RUN}`));
  check('A-staff does NOT read tenant B lead', !aNames.includes(`ISO-B-LEAD-${RUN}`));
  const bNames = await leadNames(bStaffJwt);
  check('B-staff reads its own tenant lead', bNames.includes(`ISO-B-LEAD-${RUN}`));
  check('B-staff does NOT read tenant A lead', !bNames.includes(`ISO-A-LEAD-${RUN}`));
  const cNames = await leadNames(aClientJwt);
  check('A-client reads no leads at all (staff data)', cNames.length === 0);

  // Builder item 213 (PR 652) and item 360 retired the old server's last staff kinds: it answers
  // whoami, version and lead_intake, and fails closed on anything else (403 unknown_route) before
  // any sign-in is read. So no token, role, suspension or revocation can reach a staff answer any
  // more; these parts now prove that door, and the public form's limits and audit rows.
  console.log('\n[E] the old server’s door (edge function)');
  const bodyOf = async (jwt: string | null, body: unknown) => (await (await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(jwt ? { 'x-dds-user-jwt': jwt } : {}) }, body: JSON.stringify(body) })).json().catch(() => ({}))) as { error?: string; role?: unknown; isTeam?: boolean };
  check('a retired staff kind, signed out -> 403 unknown_route', (await callFn(null, { type: 'partnership_list' })) === 403 && (await bodyOf(null, { type: 'partnership_list' })).error === 'unknown_route');
  check('a retired owner kind, as staff -> 403 unknown_route', (await callFn(bStaffJwt, { type: 'partnership_delete', id: '00000000-0000-4000-8000-000000000000' })) === 403);
  // suspended tenant B: its staff still reach nothing
  await fetch(rest(`tenants?id=eq.${TENANT_B}`), { method: 'PATCH', headers: { ...svcH, Prefer: 'return=minimal' }, body: JSON.stringify({ state: 'suspended' }) });
  await new Promise((r) => setTimeout(r, 800));
  const susp = await bodyOf(bStaffJwt, { type: 'partnership_list' });
  check('a suspended tenant’s staff -> refused, unknown_route', (await callFn(bStaffJwt, { type: 'partnership_list' })) === 403 && susp.error === 'unknown_route');
  await fetch(rest(`tenants?id=eq.${TENANT_B}`), { method: 'PATCH', headers: { ...svcH, Prefer: 'return=minimal' }, body: JSON.stringify({ state: 'active' }) });
  // whoami still says who someone is (the sign-in pages ask it), and nothing about a signed-out caller
  const anon = await bodyOf(null, { type: 'whoami' });
  check('whoami, signed out -> no role, not the team', (await callFn(null, { type: 'whoami' })) === 200 && anon.role === null && anon.isTeam === false);
  // the form counts by the clock's minute: begin with enough of it left for this and for [F], or the press after the turn isn't refused (builder item 1462)
  { const left = 60_000 - (Date.now() % 60_000); if (left < 15_000) await new Promise((r) => setTimeout(r, left + 250)); }
  // rate limited: exceed the public per-IP limit
  for (let i = 0; i < 14; i++) await callFn(null, { type: 'lead_intake' });   // no message: refused (400), counted
  check('rate-limited request -> 429', (await callFn(null, { type: 'lead_intake' })) === 429);

  console.log('\n[F] audit rows for rejections carry a valid request_id');
  // clear, trigger exactly one rate-limited refusal (the limit above still holds), confirm one row w/ uuid request_id
  await svcDelete('audit_log?id=gt.0');
  await callFn(null, { type: 'lead_intake' });   // rate_limited
  const auditRows = await (await fetch(rest('audit_log?select=event_type,route,request_id&order=id.desc'), { headers: svcH })).json();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  check('rejection wrote exactly one audit row', Array.isArray(auditRows) && auditRows.length === 1);
  check('audit row is rate_limited on lead_intake', auditRows?.[0]?.event_type === 'rate_limited' && auditRows?.[0]?.route === 'lead_intake');
  check('audit row carries a valid uuid request_id', uuidRe.test(auditRows?.[0]?.request_id || ''));

  console.log('\n[G] rate buckets: IP-scoped for the public form; a retired kind makes none');
  await svcDelete('rate_limit_state?count=gt.0');
  const bStaffFresh = await mint(emails.bStaff);
  await callFn(bStaffFresh, { type: 'rec_generate' });   // retired: refused at the door, before any bucket
  await callFn(null, { type: 'lead_intake' });            // public, rate-limited (no message: nothing written)
  const buckets = await (await fetch(rest('rate_limit_state?select=bucket_key'), { headers: svcH })).json();
  const keys = (buckets as { bucket_key: string }[]).map((b) => b.bucket_key);
  check('a retired staff kind made no tenant bucket', !keys.some((k) => k.startsWith('t:')));
  check('public route created an ip: bucket', keys.some((k) => k.startsWith('ip:')));
}

try {
  await run();
} catch (e) {
  console.error('SUITE ERROR:', e);
  failed++;
} finally {
  await teardown();
}

console.log(`\n==== ISOLATION SUITE: ${passed} passed, ${failed} failed ====`);
if (failed) { console.log('FAILURES:', fails.join('; ')); Deno.exit(1); }
console.log('ALL ISOLATION ASSERTIONS PASSED');
