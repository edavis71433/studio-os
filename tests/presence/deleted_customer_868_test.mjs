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
//   · the same mistaken match in the eight other places that had it.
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
  const w2 = await whole(id);
  ok('Add a customer with the email they sign in with: back whole, with the contact they had', typed.status === 200 && typed.body?.data?.client_id === id && w2.ok && peopleOf(id).length === 1 && projectsOf(id).length === 1, `${JSON.stringify(typed.body)} ${w2.say}`);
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

console.log(`\n════ DELETED CUSTOMERS COME BACK WHOLE (builder item 868): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
