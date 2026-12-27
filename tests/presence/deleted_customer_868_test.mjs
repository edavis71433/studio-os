// ── A deleted customer comes back whole or not at all (builder item 868) ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/deleted_customer_868_test.mjs
// Live check, Dec 21 2026: a customer was deleted with their website, only the website was
// restored from the Sites Trash, and Link to a customer on the Client portal page tied it to
// them again. They were on Customers and in Recently deleted at once, with a second project and
// no contact, and Delete customer said "Deleting customers needs one database step first."
// Drives the real handlers on the in-memory PostgREST, which names a clash the way the real
// database does ("presence_deleted_customers_open_uq"):
//   · the whole walk, with the website sent to the Trash and with it kept on Sites;
//   · every other way of tying a customer to the studio (Invite the owner, Add a customer by the
//     email they sign in with, a deal's project);
//   · a customer already half-way (made before this fix): one Delete takes everything, one Restore
//     brings everything back;
//   · two presses of Delete at once, and what the second one is told;
//   · a read that fails changes nothing;
//   · the same mistaken match in the eight other places that had it;
//   · and what a fresh read of the fix found (sections 10 to 18): a spreadsheet never undoes a deletion, Add a
//     customer asks first, a database that goes away half-way loses nobody, two presses make one project, and
//     nobody is emailed about a portal that isn't there.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const users = { 'jwt-owner': { id: UID, email: 'owner@studio.test' } };
const db = installFakePostgrest({
  users, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }],
    presence_deleted_customers: [{ name: 'presence_deleted_customers_open_uq', cols: ['studio_site_id', 'client_id'], where: (r) => r.restored_at == null && r.closed_at == null }],
    presence_customer_endings: [{ name: 'presence_customer_endings_open_idx', cols: ['studio_site_id', 'client_id'], where: (r) => r.stopped_at == null }],
    presence_agency_clients: [['site_id']], presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
    presence_sites: [['client_id']], presence_entitlements: [['client_id', 'product']],
  },
});
const outside = { mails: [] };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
  const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/auth/v1/admin/users' && method === 'POST') { const id = crypto.randomUUID(); users['jwt-' + id] = { id, email: body.email }; return ok({ id, email: body.email }); }
  if (u.pathname === '/auth/v1/admin/generate_link') return ok({ action_link: 'https://app.test/sign-in-link', properties: { action_link: 'https://app.test/sign-in-link' } });
  if (u.hostname === 'api.resend.com') { outside.mails.push({ to: body.to, subject: body.subject }); return ok({ id: 'mail-' + outside.mails.length }); }
  if (u.hostname === 'api.netlify.com') {
    if (method === 'POST' && u.pathname === '/api/v1/sites') return ok({ id: 'nf-' + crypto.randomUUID().slice(0, 8), name: body.name, default_domain: body.name + '.netlify.app' });
    const id = u.pathname.split('/').pop(); return ok({ id, default_domain: id + '.netlify.app' });
  }
  return inner(url, init);
};
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/customers.ts');
const E = await import('../../supabase/functions/presence/routes/customer_ending.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { handleStudioCustomers } = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const { ensureProjectForDeal } = await import('../../supabase/functions/presence/lib/service_bridge.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: STUDIO };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const add = (b) => S.handleSalesAddCustomer(req('POST', '/sales/customers', b), site, owner, cors).then(res);
const route = (method, path, b) => C.handleCustomerRoute(req(method, path, b), path, method, site, owner, cors).then((r) => r ? res(r) : { status: 0, body: null });
const agency = (method, path, b) => handleAgency(req(method, path, b), path, method, member, owner, cors).then(res);
const T = () => db.tables;
const base = () => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_contacts: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [], presence_agency_clients: [],
  presence_entitlements: [], presence_identity: [], presence_brand_profile: [], presence_first_run: [], presence_deleted_customers: [], presence_invoices: [],
  presence_monitor_connections: [], presence_settings: [], presence_customer_endings: [], presence_deals: [],
});
const onCustomers = async (id) => { const r = await res(await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors)); return (r.body?.data || []).filter((x) => x.client_id === id); };
const inDeleted = async (id) => { const r = await res(await S.handleSalesDeleted(site, cors)); return (r.body?.data?.customers || []).filter((x) => x.id === id); };
const linksOf = (id) => T().presence_service_links.filter((l) => l.customer_client_id === id);
const projectsOf = (id) => T().presence_projects.filter((p) => p.client_id === id);
const peopleOf = (id) => T().presence_contacts.filter((c) => c.client_id === id);
/** Whole: on Customers once with a live project and their person, and nowhere in Recently deleted. */
const whole = async (id) => {
  const c = await onCustomers(id), d = await inDeleted(id);
  return { ok: c.length === 1 && d.length === 0 && linksOf(id).some((l) => l.status === 'active') && peopleOf(id).length > 0 && peopleOf(id).every((p) => !p.deleted_at) && projectsOf(id).every((p) => !p.deleted_at),
    say: JSON.stringify({ customers: c.length, deleted: d.length, links: linksOf(id).map((l) => l.status), projects: projectsOf(id).map((p) => !!p.deleted_at), people: peopleOf(id).map((p) => !!p.deleted_at) }) };
};
/** A made-up customer with a website, saved and made the way the pages do it. */
async function customerWithSite(name, email) {
  const s = await add({ mode: 'save', name: 'Robin Vale', business_name: name, email });
  const id = s.body?.data?.client_id;
  const w = await agency('POST', '/agency/sites', { business_name: name, client_id: id, industry_key: 'restaurant' });
  return { id, siteId: w.body?.data?.site_id };
}

// ═══ 1. The walk that was seen live: the website alone restored, then Link to a customer ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Quill & Fern', 'robin@quillfern.example');
  const first = linksOf(id)[0];
  ok('walk: a customer with a website, on Customers', !!id && !!siteId && (await whole(id)).ok, (await whole(id)).say);
  const del = await route('POST', `/sales/customers/${id}/delete`, { site: 'trash' });
  ok('walk: deleted with their website; both are put away', del.status === 200 && (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1 && T().presence_agency_clients.find((p) => p.site_id === siteId).status === 'trashed', JSON.stringify(del.body));
  const back = await agency('POST', `/agency/sites/${siteId}/restore`);
  ok('walk: only the website comes back from the Sites Trash; the customer stays in Recently deleted', back.status === 200 && (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1, JSON.stringify(back.body));
  const ov = await agency('GET', '/agency/portal/overview');
  ok('walk: the Client portal page offers Link to a customer for it', (ov.body?.data?.clients || []).find((c) => c.site_id === siteId)?.linked === false, JSON.stringify(ov.body).slice(0, 300));
  const linked = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  const w = await whole(id);
  ok('walk: linking brings the customer back whole: on Customers once, out of Recently deleted, with their person', linked.status === 200 && linked.body?.data?.linked === true && w.ok, `${JSON.stringify(linked)} ${w.say}`);
  ok('walk: it is their own project and link, not a second, empty one', projectsOf(id).length === 1 && linksOf(id).length === 1 && linksOf(id)[0].id === first.id && linked.body?.data?.project_id === first.project_id && linksOf(id)[0].customer_site_id === siteId, JSON.stringify(projectsOf(id)));
  ok('walk: the answer says they came back, by name, so the page can say it', linked.body?.data?.restored === true && linked.body?.data?.name === 'Quill & Fern', JSON.stringify(linked.body));
  const ov2 = await agency('GET', '/agency/portal/overview');
  ok('walk: …and their portal can be seen', (ov2.body?.data?.clients || []).find((c) => c.site_id === siteId)?.linked === true);
  const again = await route('POST', `/sales/customers/${id}/delete`, { site: 'trash' });
  ok('walk: Delete customer works again, first press', again.status === 200 && again.body?.data?.deleted === true && (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1, JSON.stringify(again.body));
  const re = await route('POST', `/sales/customers/${id}/restore`);
  ok('walk: and Restore brings back all of it', re.status === 200 && (await whole(id)).ok && T().presence_agency_clients.find((p) => p.site_id === siteId).status === 'active', JSON.stringify(re.body));
}

// ═══ 2. The same with the website kept on Sites (no Trash at all) ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Marlow Tiles', 'ada@marlow.example');
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const linked = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  const w = await whole(id);
  ok('kept website: Link to a customer brings them back whole too', linked.status === 200 && linked.body?.data?.restored === true && w.ok && projectsOf(id).length === 1, `${JSON.stringify(linked.body)} ${w.say}`);
  const fresh = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  ok('kept website: pressed again, nothing more happens and nothing says they came back', fresh.status === 200 && !fresh.body?.data?.restored && linksOf(id).length === 1, JSON.stringify(fresh.body));
}

// ═══ 3. Every other way of tying a customer to the studio ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Harbor Yoga', 'lena@harbor.example');
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const inv = await agency('POST', `/agency/sites/${siteId}/invite`, { email: 'lena@harbor.example', name: 'Lena' });
  const w = await whole(id);
  ok('Invite the owner on Sites: the deleted customer is back whole, with one contact', inv.status === 200 && w.ok && peopleOf(id).length === 1 && projectsOf(id).length === 1, `${JSON.stringify(inv.body)} ${w.say}`);
  // …and now they have a sign-in of their own, so Add a customer finds them by its email
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const typed = await add({ mode: 'save', name: 'Lena', business_name: 'Harbor Yoga', email: 'lena@harbor.example' });
  ok('Add a customer with the email they sign in with: it asks first, and they stay deleted (section 11 brings them back)', typed.status === 409 && typed.body?.error === 'recently_deleted' && typed.body?.customer?.client_id === id && (await onCustomers(id)).length === 0, JSON.stringify(typed.body));
  await route('POST', `/sales/customers/${id}/restore`);
  // a won deal of theirs is handed to a project after they were deleted
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const deal = { id: '77777777-7777-4777-8777-777777777777', site_id: STUDIO, title: 'New booking page', stage: 'won', converted_client_id: id, converted_site_id: siteId, created_project_id: null, deleted_at: null };
  T().presence_deals = [deal];
  const ph = await ensureProjectForDeal({ agencySiteId: STUDIO, deal, clientId: id, customerSiteId: siteId, actor: 'owner@studio.test', actorKind: 'staff' });
  const w3 = await whole(id);
  ok('a won deal’s project: its customer is back whole, with that project beside the one they had', ph.ok && w3.ok && projectsOf(id).length === 2, w3.say);
}

// ═══ 4. Someone already half-way, from before this fix ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Pinecone Press', 'sam@pinecone.example');
  await route('POST', `/sales/customers/${id}/delete`, { site: 'trash' });
  await agency('POST', `/agency/sites/${siteId}/restore`);
  // what Link to a customer wrote before the fix: a second, empty project and a live link, the deletion left open
  const P2 = '88888888-8888-4888-8888-888888888888';
  T().presence_projects.push({ id: P2, site_id: STUDIO, client_id: id, name: 'Pinecone Press', status: 'active', deleted_at: null, created_at: new Date().toISOString() });
  T().presence_service_links.push({ id: '99999999-9999-4999-8999-999999999999', agency_site_id: STUDIO, project_id: P2, customer_client_id: id, customer_site_id: siteId, status: 'active', created_at: new Date().toISOString() });
  ok('half-way: they show in both places, as seen live', (await onCustomers(id)).length === 1 && (await inDeleted(id)).length === 1);
  const del = await route('POST', `/sales/customers/${id}/delete`, { site: 'trash' });
  ok('half-way: one press of Delete customer deletes them', del.status === 200 && del.body?.data?.deleted === true, JSON.stringify(del));
  ok('half-way: …all of them: off Customers, once in Recently deleted, every project and person put away', (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1 && linksOf(id).every((l) => l.status === 'ended') && projectsOf(id).every((p) => !!p.deleted_at) && peopleOf(id).every((p) => !!p.deleted_at), JSON.stringify({ l: linksOf(id).map((l) => l.status), p: projectsOf(id).map((p) => !!p.deleted_at) }));
  const re = await route('POST', `/sales/customers/${id}/restore`);
  ok('half-way: one Restore brings both projects and their person back', re.status === 200 && (await whole(id)).ok && projectsOf(id).length === 2, (await whole(id)).say);
}

// ═══ 5. Two presses of Delete at once ═══
db.reset(base());
{
  const { id } = await customerWithSite('Two Press Diner', 'jo@twopress.example');
  const both = await Promise.all([route('POST', `/sales/customers/${id}/delete`, { site: 'keep' }), route('POST', `/sales/customers/${id}/delete`, { site: 'keep' })]);
  const done = both.find((r) => r.status === 200), other = both.find((r) => r !== done);
  ok('two presses: one deletes them; the other says they’re already in Recently deleted, never a database step', !!done && other?.status === 409 && other.body?.error === 'already_deleted' && /already in Recently deleted/.test(other.body?.message || '') && !/database/.test(other.body?.message || ''), JSON.stringify(both.map((r) => [r.status, r.body?.message])));
  ok('two presses: deleted once', (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1);
}

// ═══ 6. A read that fails changes nothing ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Copper Kettle', 'max@copper.example');
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const projects = projectsOf(id).length;
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (String(url).includes('/rest/v1/presence_deleted_customers') && (init.method || 'GET').toUpperCase() === 'GET'
    ? Promise.resolve(new Response('{"message":"upstream request timeout"}', { status: 504, headers: { 'Content-Type': 'application/json' } })) : real(url, init));
  const linked = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  globalThis.fetch = real;
  ok('Recently deleted couldn’t be read: Link says try again, and ties nothing', linked.status === 502 && linksOf(id).every((l) => l.status === 'ended') && projectsOf(id).length === projects, JSON.stringify(linked));
  const retry = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  ok('…and pressed again, they come back whole', retry.status === 200 && (await whole(id)).ok);
}

// ═══ 7. Their links couldn't be brought back: still deleted, and it says so ═══
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Saltbox Studio', 'ida@saltbox.example');
  await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (String(url).includes('/rest/v1/presence_service_links') && (init.method || 'GET').toUpperCase() === 'PATCH'
    ? Promise.resolve(new Response('{"message":"upstream request timeout"}', { status: 504, headers: { 'Content-Type': 'application/json' } })) : real(url, init));
  const linked = await agency('POST', `/agency/portal/sites/${siteId}/link`);
  globalThis.fetch = real;
  ok('their link couldn’t be brought back: it says try again, and they stay in Recently deleted, whole', linked.status === 502 && (await onCustomers(id)).length === 0 && (await inDeleted(id)).length === 1 && projectsOf(id).length === 1, JSON.stringify(linked));
}

// ═══ 8. The same mistaken match in End our work together ═══
db.reset(base());
{
  const { id } = await customerWithSite('Elm Street Vets', 'vet@elm.example');
  const day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const press = () => E.handleCustomerEnding(req('POST', `/sales/customers/${id}/ending`, { last_day: day }), `/sales/customers/${id}/ending`, 'POST', site, owner, cors).then(res);
  const both = await Promise.all([press(), press()]);
  ok('End our work together, pressed twice at once: both open the one list, neither says it needs a database step', both.every((r) => r.status < 300) && T().presence_customer_endings.length === 1, JSON.stringify(both.map((r) => [r.status, r.body?.error, r.body?.message])));
}

// ═══ 9. "That table isn't there", everywhere it was asked by the table's own name ═══
// A value the table's own rule refuses, and a table that isn't there, both name the table. Only the second is a
// database step; the first is a save that didn't work, and the words say so.
db.reset(base());
{
  const { id, siteId } = await customerWithSite('Nine Doors Deli', 'kit@ninedoors.example');
  const DEAL = '66666666-6666-4666-8666-666666666666', day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  T().presence_deals = [{ id: DEAL, site_id: STUDIO, title: 'Menu page', stage: 'won', converted_client_id: id, converted_site_id: siteId, deleted_at: null }];
  const { handleDealCosts } = await import('../../supabase/functions/presence/routes/costs.ts');
  const { handleDeletedPages } = await import('../../supabase/functions/presence/routes/deleted_pages.ts');
  const { handlePeopleActivity } = await import('../../supabase/functions/presence/routes/todos.ts');
  const { handleOldPagesList } = await import('../../supabase/functions/presence/routes/old_addresses.ts');
  const { createTransfer } = await import('../../supabase/functions/presence/lib/site_transfer.ts');
  const { markThreadRead } = await import('../../supabase/functions/presence/lib/thread_reads.ts');
  const refused = (t) => [400, { code: '23514', details: 'Failing row contains (…).', hint: null, message: `new row for relation "${t}" violates check constraint "${t}_value_check"` }];
  const notThere = (t) => [404, { code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${t}' in the schema cache` }];
  /** Run one step while its table gives this answer. */
  const answering = async (table, method, [status, body], run) => {
    const real = globalThis.fetch;
    globalThis.fetch = (url, init = {}) => (new URL(String(url)).pathname === `/rest/v1/${table}` && (init.method || 'GET').toUpperCase() === method
      ? Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) : real(url, init));
    try { return await run(); } finally { globalThis.fetch = real; }
  };
  const asksForAStep = (r) => /database (step|update)/.test(String(r.body?.message || '')) || r.body?.error === 'unavailable' || r.body?.data?.ready === false;
  const places = [
    ['Delete customer', 'presence_deleted_customers', 'POST', () => route('POST', `/sales/customers/${id}/delete`, { site: 'keep' })],
    ['End our work together', 'presence_customer_endings', 'POST', () => E.handleCustomerEnding(req('POST', `/sales/customers/${id}/ending`, { last_day: day }), `/sales/customers/${id}/ending`, 'POST', site, owner, cors).then(res)],
    ['a cost on a deal', 'presence_customer_costs', 'POST', () => handleDealCosts(req('POST', `/sales/deals/${DEAL}/costs`, { label: 'Domain name', amount_cents: 1200 }), site, owner, DEAL, cors).then(res)],
    ['Snooze on Home', 'presence_needs_snoozes', 'POST', () => agency('POST', '/agency/needs-you/snooze', { key: 'invoice:abc', days: 3 })],
    ['the pages deleted lately', 'presence_deleted_pages', 'GET', () => handleDeletedPages(site, cors).then(res)],
    ['a call written down for a customer', 'presence_person_events', 'POST', () => handlePeopleActivity(req('POST', '/sales/people/activity', { kind: 'call', client_id: id, body: 'Rang about the menu' }), site, owner, cors).then(res)],
    ['the old site’s page list', 'presence_old_pages', 'GET', () => handleOldPagesList(site, cors).then(res)],
    ['a website handed to a new owner', 'presence_site_transfers', 'POST', () => createTransfer({ siteId, clientId: id, fromEmail: 'kit@ninedoors.example', toEmail: 'new@ninedoors.example', keepOld: false, startedBy: 'owner@studio.test', side: 'studio' }, new Date().toISOString()).then((r) => ({ status: r.row ? 200 : 502, body: r }))],
  ];
  for (const [what, table, method, run] of places) {
    const no = await answering(table, method, refused(table), run);
    ok(`${what}: a value its table refuses is a step that failed, never a database step`, no.status >= 400 && !asksForAStep(no), JSON.stringify(no));
    const gone = await answering(table, method, notThere(table), run);
    ok(`${what}: with the table really not there, it still says so`, asksForAStep(gone), JSON.stringify(gone));
  }
  const said = [], real = console.error; console.error = (...a) => said.push(a.join(' '));
  try {
    await answering('presence_thread_reads', 'POST', refused('presence_thread_reads'), () => markThreadRead(STUDIO, 'owner@studio.test', 'form:1'));
    const first = said.length;
    await answering('presence_thread_reads', 'POST', notThere('presence_thread_reads'), () => markThreadRead(STUDIO, 'owner@studio.test', 'form:1'));
    console.error = real;
    ok('a message’s read mark that can’t be saved is written to the log; before its table, it isn’t', first === 1 && said.length === 1, JSON.stringify(said));
  } finally { console.error = real; }
}

// ═══ What the read of Dec 21 found (review-small-868-dec-21.md). From here each case is run on its own customer ═══
const P = await import('../../supabase/functions/presence/routes/projects.ts');
/** What is true of them now, in one line. */
const now = async (id) => ({ customers: (await onCustomers(id)).length, deleted: (await inDeleted(id)).length, links: linksOf(id).map((l) => l.status), projects: projectsOf(id).map((p) => (p.deleted_at ? 'deleted' : 'live')), people: peopleOf(id).map((p) => (p.deleted_at ? 'deleted' : 'live')) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const AWAY = { customers: 0, deleted: 1, links: ['ended'], projects: ['deleted'], people: ['deleted'] };
const BACK = { customers: 1, deleted: 0, links: ['active'], projects: ['live'], people: ['live'] };
/** A deleted customer with a website, `signIn` when they were invited before. */
async function away(name, email, { site = 'keep', signIn = false } = {}) {
  db.reset(base()); outside.mails.length = 0;
  const c = await customerWithSite(name, email);
  if (signIn) await agency('POST', `/agency/sites/${c.siteId}/invite`, { email, name: 'Robin Vale' });
  await route('POST', `/sales/customers/${c.id}/delete`, { site });
  outside.mails.length = 0;
  return c;
}
const link = (siteId) => agency('POST', `/agency/portal/sites/${siteId}/link`);
const newProject = (b) => P.handleProjects(req('POST', '/projects', b), 'jwt-owner', site, owner, cors).then(res).catch((e) => ({ status: 502, body: { error: e?.name } }));   // index.ts answers a failed read 502, try again
/** The database times out whenever `when(table, method, body)` says so. */
const failing = async (when, run) => {
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => { const u = new URL(String(url)); let b = null; try { b = init.body ? JSON.parse(String(init.body)) : null; } catch { b = null; }
    return u.pathname.startsWith('/rest/v1/') && when(u.pathname.slice(9), (init.method || 'GET').toUpperCase(), b) ? Promise.resolve(new Response('{"message":"upstream request timeout"}', { status: 504, headers: { 'Content-Type': 'application/json' } })) : real(url, init); };
  try { return await run(); } finally { globalThis.fetch = real; }
};
/** Half-way, as main left them: a second project and a live link, the deletion still open. */
function halfway(id, siteId) {
  const pid = crypto.randomUUID();
  T().presence_projects.push({ id: pid, site_id: STUDIO, client_id: id, name: 'Again', status: 'active', deleted_at: null, created_at: new Date().toISOString() });
  T().presence_service_links.push({ id: crypto.randomUUID(), agency_site_id: STUDIO, project_id: pid, customer_client_id: id, customer_site_id: siteId, status: 'active', created_at: new Date().toISOString() });
  for (const d of T().presence_deleted_customers) d.deleted_at = new Date(Date.now() - 3600_000).toISOString();   // an hour ago, not a Delete still running
}

// ═══ 10. The Customers list import: a spreadsheet never undoes a deletion ═══
for (const [what, email, o] of [['with a sign-in, their website in the Trash', 'lena@harbor.example', { site: 'trash', signIn: true }], ['with a sign-in, their website kept', 'lena@harbor.example', { signIn: true }], ['never invited', 'lena@harbor.example', {}]]) {
  const { id } = await away('Harbor Yoga', email, o);
  const contacts = T().presence_contacts.length;
  const row = await add({ mode: 'connect', name: 'Lena', business_name: 'Harbor Yoga', email: 'Lena@Harbor.example' });
  ok(`the list import, a deleted customer ${what}: it changes nothing, and says where they are`, row.status === 409 && row.body?.error === 'recently_deleted' && /^Harbor Yoga is in Recently deleted/.test(row.body?.message || '') && same(await now(id), AWAY) && T().presence_contacts.length === contacts && outside.mails.length === 0, JSON.stringify([row, await now(id), T().presence_contacts.length - contacts]));
}
{
  const { id } = await away('Harbor Yoga', 'lena@harbor.example', { signIn: true });
  const other = await add({ mode: 'connect', name: 'Ola', business_name: 'New Leaf', email: 'ola@newleaf.example' });
  ok('…and the other rows of the file go in as they always did', other.status === 200 && other.body?.data?.pending === true && T().presence_contacts.some((c) => c.email === 'ola@newleaf.example') && same(await now(id), AWAY), JSON.stringify(other));
}

// ═══ 11. Add a customer asks before it brings anybody back ═══
for (const [what, o, canAdd] of [['somebody never invited', {}, true], ['somebody with a sign-in, their website in the Trash', { site: 'trash', signIn: true }, false]]) {
  const { id, siteId } = await away('Pinecone Press', 'sam@pinecone.example', o);
  const day = T().presence_deleted_customers[0].deleted_at;
  const press = (more = {}) => add({ mode: 'connect', save: true, name: 'Sam', business_name: 'Pinecone Press', email: 'sam@pinecone.example', ...more });
  const asked = await press();
  ok(`Add a customer, ${what}: it asks, and nothing changes yet`, asked.status === 409 && asked.body?.error === 'recently_deleted' && same(asked.body?.customer, { client_id: id, name: 'Pinecone Press', deleted_at: day, website: o.site === 'trash', can_add: canAdd }) && same(await now(id), AWAY) && T().clients.length === 2, JSON.stringify(asked));
  const re = await route('POST', `/sales/customers/${id}/restore`);
  const saved = await press();
  ok(`…Bring them back, then the same Save: them, whole, with the project and the person they had${o.site === 'trash' ? ', and their website' : ''}`, re.status === 200 && saved.status === 200 && saved.body?.data?.client_id === id && same(await now(id), BACK) && T().presence_agency_clients.find((x) => x.site_id === siteId).status === 'active', JSON.stringify([re, saved, await now(id)]));
  if (!canAdd) {
    await route('POST', `/sales/customers/${id}/delete`, { site: 'keep' });
    const again = await press({ new_anyway: true });
    ok('…an account is one customer, so “save as new” can’t make a second of them', again.status === 409 && again.body?.error === 'recently_deleted' && again.body?.customer?.can_add === false, JSON.stringify(again));
  }
}
{
  const { id } = await away('Pinecone Press', 'sam@pinecone.example');
  const fresh = await add({ mode: 'connect', save: true, name: 'Sam', business_name: 'Pinecone Books', email: 'sam@pinecone.example', new_anyway: true });
  ok('Add a customer, save as new instead: a new customer, and the deleted one stays deleted', fresh.status === 201 && fresh.body?.data?.client_id !== id && same(await now(id), AWAY) && same(await now(fresh.body?.data?.client_id), BACK), JSON.stringify([fresh, await now(id)]));
  const third = await add({ mode: 'connect', save: true, name: 'Sam', business_name: 'Pinecone Books', email: 'sam@pinecone.example' });
  ok('…and from then on that email is the new one’s: nothing asks about the deleted one again', third.status === 200 && third.body?.data?.already === true && third.body?.data?.client_id === fresh.body?.data?.client_id, JSON.stringify(third));
}
{
  db.reset(base());
  const s = await add({ mode: 'save', name: 'Bo', business_name: 'Bo Plumbing', phone: '(818) 555-0142' }), id = s.body?.data?.client_id;
  await route('POST', `/sales/customers/${id}/delete`, {});
  const asked = await add({ mode: 'connect', save: true, name: 'Bo', phone: '(818) 555-0142' });
  ok('somebody saved with a phone and no email is asked about too', s.status === 201 && asked.status === 409 && asked.body?.customer?.client_id === id && asked.body?.customer?.can_add === true, JSON.stringify([s.status, asked]));
  for (const d of T().presence_deleted_customers) d.deleted_at = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const late = await add({ mode: 'connect', save: true, name: 'Bo', phone: '(818) 555-0142' });
  ok('…and after the 30 days, when Restore is over, they are simply a new customer', late.status === 201 && late.body?.data?.client_id !== id, JSON.stringify(late));
}
// a couple or an office shares a phone: the question is about the person by that name, never about somebody else on it
{
  db.reset(base());
  const phone = '(818) 555-0142', s = await add({ mode: 'save', name: 'Bo', business_name: 'Bo Plumbing', phone }), id = s.body?.data?.client_id;
  await route('POST', `/sales/customers/${id}/delete`, {});
  const ann = await add({ mode: 'connect', save: true, name: 'Ann', phone });
  ok('Ann, on the phone Bo had: she is a new customer, and nobody asks about Bo', ann.status === 201 && ann.body?.data?.client_id !== id, JSON.stringify(ann));
  const bo = await add({ mode: 'connect', save: true, name: 'bo ', phone });
  ok('…and Bo again, with Ann a customer on that phone, is still asked about, so there is never a second Bo', bo.status === 409 && bo.body?.customer?.client_id === id, JSON.stringify(bo));
}
// …and the studio is asked, not told, so whoever may well be them is asked about too: typed by the business's name, a letter apart, or in another alphabet
{
  const phone = '(818) 555-0142';
  /** Somebody saved with a phone and no email, then deleted; `beside` is a customer on the same phone who stays. */
  const gone = async (person, business, beside) => {
    db.reset(base());
    const id = (await add({ mode: 'save', name: person, business_name: business, phone })).body?.data?.client_id;
    await route('POST', `/sales/customers/${id}/delete`, {});
    if (beside) await add({ mode: 'save', name: beside, phone, new_anyway: true });
    return id;
  };
  for (const [what, person, business, typed, beside] of [
    ['the business’s name typed as the name', 'Bo Miller', 'Bo Plumbing', { name: 'Bo Plumbing' }],
    ['the business’s name, beside somebody else’s', 'Bo Miller', 'Bo Plumbing', { name: 'Ann', business_name: 'Bo Plumbing' }],
    ['one letter apart', 'Jane Moss', 'Moss Garden', { name: 'Jayne Moss' }],
    ['kept in Armenian, typed in English', 'Աննա Պետրոսյան', 'Lavash Corner', { name: 'Anna Petrosyan' }],
    ['kept in English, typed in Armenian', 'Anna Petrosyan', 'Lavash Corner', { name: 'Աննա Պետրոսյան' }],
    ['by their own name, with somebody a letter apart a customer on that phone', 'Jane Moss', 'Moss Garden', { name: 'Jane Moss' }, 'Jayne Moss'],
  ]) {
    const id = await gone(person, business, beside), had = T().clients.length;
    const r = await add({ mode: 'save', ...typed, phone });
    ok(`the same phone, ${what}: it asks about them, and makes nobody yet`, r.status === 409 && r.body?.customer?.client_id === id && T().clients.length === had, JSON.stringify(r));
    const anyway = await add({ mode: 'save', ...typed, phone, new_anyway: true });
    ok('…and “Add as new anyway” is taken at its word', anyway.status === 201 && anyway.body?.data?.client_id !== id, JSON.stringify(anyway));
  }
  for (const [what, typed, beside] of [['somebody else altogether', { name: 'Ann Lee', business_name: 'Lee Flowers' }], ['somebody who is a customer on that phone, a letter apart from them', { name: 'Jayne Moss' }, 'Jayne Moss']]) {
    const id = await gone('Jane Moss', 'Moss Garden', beside), r = await add({ mode: 'save', ...typed, phone });
    ok(`the same phone, ${what}: nobody asks`, r.status < 300 && r.body?.data?.client_id !== id, JSON.stringify(r));
  }
}
{
  const { id } = await away('Harbor Yoga', 'lena@harbor.example', { signIn: true });
  for (const d of T().presence_deleted_customers) d.deleted_at = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const late = await add({ mode: 'connect', save: true, name: 'Lena', business_name: 'Harbor Yoga', email: 'lena@harbor.example' });
  ok('after the 30 days, somebody with a sign-in is still the one customer they were: back whole, with the contact they had', late.status === 200 && late.body?.data?.client_id === id && same(await now(id), BACK), JSON.stringify([late, await now(id)]));
}
{
  const { id } = await away('Harbor Yoga', 'lena@harbor.example', { signIn: true });
  const dup = await add({ mode: 'provision', name: 'Lena', business_name: 'Harbor Two', email: 'lena@harbor.example', edition: 'presence' });
  ok('Duplicate on Sites, with a deleted customer’s email: it says where they are, and makes nothing', dup.status === 409 && dup.body?.error === 'recently_deleted' && same(await now(id), AWAY) && outside.mails.length === 0, JSON.stringify(dup));
  const real = globalThis.fetch;
  const down = await failing((t, m) => t === 'presence_deleted_customers' && m === 'GET', () => add({ mode: 'connect', name: 'Lena', email: 'lena@harbor.example' }).catch((e) => ({ status: 502, body: { error: e?.name } })));
  ok('Recently deleted couldn’t be read: the import’s row fails, and changes nothing', globalThis.fetch === real && down.status === 502 && same(await now(id), AWAY), JSON.stringify(down));
}

// ═══ 12. Invite the owner: nobody is told a portal is ready that isn't ═══
{
  const { id, siteId } = await away('Copper Kettle', 'max@copper.example');
  const press = () => agency('POST', `/agency/sites/${siteId}/invite`, { email: 'max@copper.example', name: 'Max' });
  const no = await failing((t, m, b) => t === 'presence_service_links' && m === 'PATCH' && b?.status === 'active', press);
  ok('Invite the owner, and they can’t be brought back: it says try again, and no sign-in, contact or email is made', no.status === 502 && /try again/i.test(no.body?.message || '') && outside.mails.length === 0 && (await inDeleted(id)).length === 1 && peopleOf(id).length === 1 && !T().clients.find((c) => c.id === id).email, JSON.stringify([no, outside.mails, await now(id)]));
  const yes = await press();
  ok('…pressed again, they are invited, back whole, and the answer says they were in Recently deleted', yes.status === 200 && yes.body?.data?.invited === true && yes.body?.data?.restored === 'Copper Kettle' && same(await now(id), BACK) && outside.mails.length === 1, JSON.stringify([yes, await now(id)]));
}

// ═══ 13. The database goes away half-way: they are still in Recently deleted, and nothing is lost ═══
for (const [door, press] of [['Link to a customer', (c) => link(c.siteId)], ['Restore', (c) => route('POST', `/sales/customers/${c.id}/restore`)]]) for (const [after, stops, onTheList] of [
  ['before anything came back', (t, m) => t === 'presence_contacts' && m === 'PATCH', 0],
  ['after their people', (t, m) => t === 'presence_projects' && m === 'PATCH', 0],
  ['after their project', (t, m, b) => t === 'presence_service_links' && m === 'PATCH' && b?.status === 'active', 0],
  ['before Recently deleted let them go', (t, m) => t === 'presence_deleted_customers' && m === 'PATCH', 1],   // all of them is back: only the last word is missing
]) {
  const c = await away('Quill & Fern', 'robin@quillfern.example');
  let down = false;   // from the step that fails on, every change fails
  const no = await failing((t, m, b) => { if (stops(t, m, b)) down = true; return down && m !== 'GET'; }, () => press(c));
  ok(`${door}, the database gone ${after}: it says try again, and they are still in Recently deleted`, no.status === 502 && /try again/i.test(no.body?.message || '') && (await inDeleted(c.id)).length === 1 && (await onCustomers(c.id)).length === onTheList, JSON.stringify([no, await now(c.id)]));
  const re = await route('POST', `/sales/customers/${c.id}/restore`);
  ok('…and Restore brings back all of it, in the project they had', re.status === 200 && same(await now(c.id), BACK), JSON.stringify([re, await now(c.id)]));
}

// ═══ 14. Somebody half-way: Link and Invite put them right too ═══
{
  const c = await away('Pinecone Press', 'sam@pinecone.example');
  halfway(c.id, c.siteId);
  const l = await link(c.siteId);
  ok('half-way, Link to a customer: whole again, off Recently deleted', l.status === 200 && l.body?.data?.name === 'Pinecone Press' && (await whole(c.id)).ok, JSON.stringify([l, await now(c.id)]));
  const d = await away('Pinecone Press', 'sam@pinecone.example');
  halfway(d.id, d.siteId);
  const i = await agency('POST', `/agency/sites/${d.siteId}/invite`, { email: 'sam@pinecone.example', name: 'Sam' });
  ok('half-way, Invite the owner: whole again, with the one contact they had', i.status === 200 && (await whole(d.id)).ok && peopleOf(d.id).length === 1, JSON.stringify([i, await now(d.id)]));
}

// ═══ 15. + New project and a deal's project ═══
{
  const DEAL = { id: '77777777-7777-4777-8777-777777777777', site_id: STUDIO, title: 'Menu', stage: 'won', created_project_id: null, deleted_at: null };
  const c = await away('Marlow Tiles', 'ada@marlow.example');
  T().presence_deals = [{ ...DEAL, converted_client_id: c.id, converted_site_id: c.siteId }];
  const press = () => newProject({ name: 'Spring refresh', customer_client_id: c.id });
  const no = await failing((t, m, b) => t === 'presence_service_links' && m === 'PATCH' && b?.status === 'active', press);
  ok('+ New project, and they can’t be brought back: it says so, and no project is made', no.status === 502 && !projectsOf(c.id).some((p) => p.name === 'Spring refresh') && (await onCustomers(c.id)).length === 0 && (await inDeleted(c.id)).length === 1, JSON.stringify([no, await now(c.id)]));
  const yes = await press();
  ok('…pressed again: the project is made, they are back whole, and the answer says so by name', yes.status === 201 && yes.body?.restored === 'Marlow Tiles' && (await whole(c.id)).ok && projectsOf(c.id).length === 2, JSON.stringify([yes.status, yes.body?.restored, await now(c.id)]));

  const d = await away('Marlow Tiles', 'ada@marlow.example');
  const deal = { ...DEAL, converted_client_id: d.id, converted_site_id: d.siteId, created_project_id: projectsOf(d.id)[0].id };
  T().presence_deals = [deal];
  const start = () => newProject({ deal_id: deal.id });
  const stop = await failing((t, m, b) => t === 'presence_service_links' && m === 'PATCH' && b?.status === 'active', start);
  ok('a deal’s project, and they can’t be brought back: it says try again, and makes nothing', stop.status === 502 && projectsOf(d.id).length === 1 && (await inDeleted(d.id)).length === 1, JSON.stringify([stop, await now(d.id)]));
  const go = await start();
  ok('…pressed again: the deal’s own project is back, and no second one is made', go.status === 200 && go.body?.data?.id === deal.created_project_id && same(await now(d.id), BACK), JSON.stringify([go.status, go.body?.error, await now(d.id)]));
}

// ═══ 16. Their person can't come back, because somebody in Contacts has the email now ═══
{
  const c = await away('Saltbox Studio', 'ida@saltbox.example');
  T().presence_contacts.push({ id: crypto.randomUUID(), site_id: STUDIO, client_id: null, name: 'Ida', email: 'ida@saltbox.example', deleted_at: null });
  const real = globalThis.fetch;   // the real database refuses the second live contact with one email; the stand-in only does that for a new row
  globalThis.fetch = (url, init = {}) => (String(url).includes('/rest/v1/presence_contacts') && (init.method || 'GET').toUpperCase() === 'PATCH' && String(init.body).includes('"deleted_at":null')
    ? Promise.resolve(new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "presence_contacts_site_email_uq"' }), { status: 409, headers: { 'Content-Type': 'application/json' } })) : real(url, init));
  const NOTE = 'One of their people is still in Recently deleted, because somebody else in Contacts has that email now.';
  const l = await link(c.siteId);
  ok('Link to a customer, their email on somebody else’s contact: they come back, and the answer says one person didn’t', l.status === 200 && l.body?.data?.name === 'Saltbox Studio' && l.body?.data?.people_left === 1 && l.body?.data?.people_note === NOTE && same(await now(c.id), { ...BACK, people: ['deleted'] }), JSON.stringify([l, await now(c.id)]));
  // the same through Restore: deleted again (their person already is), then as Delete wrote it the first time
  const row = T().presence_deleted_customers[0]; row.restored_at = null;
  const re = await route('POST', `/sales/customers/${c.id}/restore`).finally(() => { globalThis.fetch = real; });
  ok('…and Restore says the same', re.status === 200 && re.body?.data?.people_left === 1 && re.body?.data?.people_note === NOTE, JSON.stringify(re));
}

// ═══ 17. A Delete that is refused uses nothing up ═══
for (const [what, o, choice, status] of [['with no word about their website', {}, undefined, 400], ['their website already in the Trash', { site: 'trash', signIn: true }, 'trash', 409]]) {
  const c = await away('Harbor Yoga', 'lena@harbor.example', o);
  halfway(c.id, c.siteId);
  const was = await now(c.id);
  const no = await route('POST', `/sales/customers/${c.id}/delete`, { site: choice });
  ok(`half-way, Delete refused (${what}): nothing about them changed`, no.status === status && same(await now(c.id), was), JSON.stringify([no, was, await now(c.id)]));
}

// ═══ 18. Two presses, close together, never make a second project ═══
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Each call to the database takes 12 ms, as a real one does. */
  const slow = async (run) => { const real = globalThis.fetch; globalThis.fetch = async (u, i) => { if (String(u).includes('/rest/v1/')) await sleep(12); return real(u, i); }; try { return await run(); } finally { globalThis.fetch = real; } };
  const seen = [];
  for (const gap of [0, 10, 25, 40, 60, 90]) {
    const c = await away('Two Press Diner', 'jo@twopress.example');
    const both = await slow(() => Promise.all([link(c.siteId), sleep(gap).then(() => link(c.siteId))]));
    const end = await now(c.id);
    if (!(both.every((r) => r.status === 200) && same(end, BACK))) seen.push([gap, both.map((r) => r.status), end]);
  }
  ok('Link to a customer pressed twice, 0 to 90 thousandths of a second apart: both say linked, and there is one project', !seen.length, JSON.stringify(seen));
}

// ═══ 19. A customer who works with another studio now doesn't come back to the first ═══
{
  const OTHER = '11111111-1111-4111-8111-1111111111b2';
  const c = await away('Elm Street Vets', 'vet@elm.example', { signIn: true });
  T().presence_customer_agency.forEach((x) => { if (x.customer_client_id === c.id) x.agency_site_id = OTHER; });
  T().presence_service_links.push({ id: crypto.randomUUID(), agency_site_id: OTHER, project_id: crypto.randomUUID(), customer_client_id: c.id, customer_site_id: c.siteId, status: 'active' });
  const re = await route('POST', `/sales/customers/${c.id}/restore`);
  ok('Restore, when they work with another studio now: it says so, and gives this one no link to them', re.status === 409 && /another studio/.test(re.body?.message || '') && linksOf(c.id).filter((l) => l.agency_site_id === STUDIO).every((l) => l.status === 'ended') && projectsOf(c.id).every((p) => !!p.deleted_at), JSON.stringify([re, linksOf(c.id)]));
  const typed = await add({ mode: 'connect', save: true, name: 'Vic', business_name: 'Elm Street Vets', email: 'vet@elm.example' });
  ok('…and Add a customer asks them, as for anybody else’s customer', typed.status === 200 && typed.body?.data?.requested === true, JSON.stringify(typed));
}

console.log(`\n════ DELETED CUSTOMERS COME BACK WHOLE (builder item 868): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
