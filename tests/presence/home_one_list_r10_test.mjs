// ── Round ten, home-r10: Home is the one list of what needs you ──────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/home_one_list_r10_test.mjs
//
// The Dec 15 ease-of-use review (reports/ease-of-use-2026-12-15/REVIEW.md) and the whole-app
// trace (WHOLE-APP-PLAN.md). Each check drives the real routes on the fake database:
//   812  an invoice written but not sent is on Home's Needs you ("Send your invoice to …"), and
//        so are a client's decision on an approval and a file a client sent; nothing is sent by it
//   805  "N messages waiting" counts the client's messages since the studio last wrote, the number
//        the client's own Messages shows, not every line of the conversation
//   806  a to-do due today or late is on Home's list (To-dos feeds it); Plan my week and a client's
//        Do next say the same words for the same thing, and a Home row is done where Home does it
//   802  "Finish setting up" leaves the switches out: they are settings, not set-up
// Fake names only. The clock is pinned: Saturday Dec 19 2026, noon in Burbank.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-19T20:00:00.000Z';
pinClock(NOW, { ticking: true });
const TODAY = '2026-12-19';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', AGENCY = 'cccccccc-0000-4000-8000-000000000001';
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000002', DESIGNER = 'aaaaaaaa-0000-4000-8000-000000000003';   // review S7: a teammate of each reach
const AM = 'aaaaaaaa-0000-4000-8000-000000000004', SUPPORT = 'aaaaaaaa-0000-4000-8000-000000000005';
const SITE = '11111111-1111-4111-8111-111111111111', OWNER_CLIENT = 'c0000000-0000-4000-8000-000000000000';
const hex = (n) => n.toString(16).padStart(12, '0');
const id = (p, n) => `${p}-0000-4000-8000-${hex(n)}`;
const ago = (min) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' }, 'jwt-admin': { id: ADMIN, email: 'admin@studio.test' }, 'jwt-designer': { id: DESIGNER, email: 'pat@studio.test' }, 'jwt-am': { id: AM, email: 'am@studio.test' }, 'jwt-support': { id: SUPPORT, email: 'help@studio.test' } }, ownSite: { 'jwt-owner': SITE } });

// four customers, each with a site of theirs and a project on the studio's site
const CUST = [
  { n: 1, name: 'Harbor Lane Bakery' },
  { n: 2, name: 'Juniper Yoga' },
  { n: 3, name: 'Northside Dental' },
  { n: 4, name: 'Maple Street Studio' },
];
const cs = (n) => id('5ee00000', n), cc = (n) => id('c0000000', n), pj = (n) => id('b0000000', n);
const D3 = id('d0000000', 3), AP2 = id('a9000000', 2), T1 = id('7a000000', 1);
const INV = { draft: id('1e000000', 1), part: id('1e000000', 2), recurring: id('1e000000', 3), sent: id('1e000000', 4) };
const ev = (n, k, kind, min, detail) => ({ id: id('e0000000', n * 10 + k), site_id: SITE, project_id: pj(n), kind, detail, client_visible: true, created_at: ago(min) });

function world(over = {}) {
  const clients = [{ id: OWNER_CLIENT, name: 'Bright Studio', email: 'owner@studio.test' }];
  const sites = [{ id: SITE, client_id: OWNER_CLIENT, status: 'live', edition: 'presence' }];
  const links = [], serviceLinks = [], projects = [];
  for (const c of CUST) {
    clients.push({ id: cc(c.n), name: c.name, email: `owner${c.n}@client.test` });
    sites.push({ id: cs(c.n), client_id: cc(c.n), status: 'live', edition: 'presence', last_published_at: ago(60 * 24 * 30) });
    links.push({ site_id: cs(c.n), agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: ago(99999), portal_only: false });
    serviceLinks.push({ agency_site_id: SITE, customer_site_id: cs(c.n), customer_client_id: cc(c.n), project_id: pj(c.n), status: 'active', created_at: ago(99999) });
    projects.push({ id: pj(c.n), site_id: SITE, name: `${c.name} website`, client_id: cc(c.n), status: 'active', client_visible: true, deleted_at: null });
  }
  const events = [
    // 1 · Harbor Lane Bakery: the studio wrote, then the client wrote twice
    ev(1, 1, 'message', 300, { from: 'studio' }), ev(1, 2, 'message', 200, { from: 'client' }), ev(1, 3, 'message', 100, { from: 'client' }),
    // 2 · Juniper Yoga: the studio wrote two days ago; the client approved the homepage an hour ago
    ev(2, 1, 'message', 60 * 48, { from: 'studio' }), ev(2, 2, 'approval_decided', 50, { from: 'client', approval_id: AP2, decision: 'approved' }),
    // 4 · Maple Street Studio: the client sent a file
    ev(4, 1, 'message', 60 * 24 * 3, { from: 'studio' }), ev(4, 2, 'client_upload', 30, { from: 'client', title: 'menu.pdf' }),
  ];
  const inv = (o) => ({ site_id: SITE, deal_id: D3, currency: 'usd', purpose: 'service', status: 'open', deleted_at: null, due_date: null, stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, recurring_id: null, send_on_due: false, created_at: ago(60 * 24), ...o });
  return {
    presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE }],
    presence_agency_members: [{ id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: ago(99999) }],
    presence_agency_clients: links, presence_sites: sites, clients, contacts: [], presence_contacts: [], presence_identity: [],
    presence_service_links: serviceLinks, presence_projects: projects, presence_project_events: events,
    presence_approvals: [{ id: AP2, site_id: SITE, project_id: pj(2), title: 'Homepage design', status: 'approved', client_visible: true, deleted_at: null, decided_at: ago(50), created_at: ago(60 * 24) }],
    presence_deals: [{ id: D3, site_id: SITE, title: 'Northside website', stage: 'won', converted_client_id: cc(3), converted_site_id: cs(3), contact_id: null, next_step: null, next_step_at: null, deleted_at: null, assigned_to: null, updated_at: ago(60 * 24), created_at: ago(60 * 24 * 20) }],
    presence_invoices: [
      inv({ id: INV.draft, number: 12, title: 'Website, second half', amount_cents: 120000 }),
      inv({ id: INV.part, number: 13, title: 'Part 2 of 3', amount_cents: 50000, send_on_due: true, due_date: '2027-01-15' }),
      inv({ id: INV.recurring, number: 14, title: 'Monthly care, January', amount_cents: 15000, recurring_id: id('4e000000', 1) }),
      inv({ id: INV.sent, number: 11, title: 'Deposit', amount_cents: 60000, stripe_url: 'https://pay.example.test/x', first_sent_at: ago(60 * 24 * 2), link_gen: 1, due_date: '2027-01-08', created_at: ago(60 * 24 * 2) }),
    ],
    presence_deal_tasks: [{ id: T1, site_id: SITE, deal_id: D3, contact_id: null, client_id: null, title: 'Call about the holiday hours', due_date: TODAY, status: 'open', assigned_to: null, deleted_at: null, created_at: ago(60 * 24 * 2) }],
    presence_tasks: [],
    presence_support_requests: [], presence_support_messages: [], presence_site_members: [], presence_thread_reads: [], presence_activity_reads: [],
    presence_plan_notices: [], presence_moments: [], presence_publishes: [], presence_infra_plans: [], presence_connection_writes: [], presence_media: [],
    presence_section_comments: [], presence_item_shares: [], presence_form_submissions: [], presence_settings: [{ site_id: SITE }], presence_entitlements: [],
    presence_needs_snoozes: [], presence_connections: [], presence_scheduled_publishes: [], presence_locations: [], presence_appointments: [],
    presence_estimates: [], presence_recurring_invoices: [], presence_reserved: [],
    ...over,
  };
}

const A = await import('../../supabase/functions/presence/agency/routes.ts');
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE };   // privacy-r10: the studio's home on record (APPLY-0610)
const req = (path, method = 'GET', body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'x-dds-user-jwt': 'jwt-owner', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const route = (path) => path.split('?')[0];
const call = async (path, method = 'GET', body) => quiet(async () => { const r = await A.handleAgency(req(path, method, body), route(path), method, member, principal, {}); return { status: r.status, body: await r.json().catch(() => null) }; });
const needsOf = async (over) => { db.reset(world(over)); A.forgetKeptNeeds?.(); const r = await call(`/agency/needs-you?fresh=1&today=${TODAY}`); return r.body?.data || {}; };
const rowsOf = (d) => [...(d.rows || []), ...(d.rest || [])];

// ═══ 812: an invoice written but not sent, a client's decision, a client's file ═══
{
  const d = await needsOf();
  const all = rowsOf(d);
  const draft = all.find((r) => r.key === `unsent:${INV.draft}`);
  ok('812: the invoice written but not sent is on Home’s list', !!draft, JSON.stringify(all.map((r) => r.key)));
  ok('812: …named by its customer, in the drawing’s words, with Send', draft && draft.name === 'Northside Dental' && draft.what === 'send your invoice: $1,200, Website, second half, written but not sent yet' && draft.verb === 'Send', JSON.stringify(draft));
  ok('812: …and Send opens the invoice on its deal, where Send is pressed (nothing goes by itself)', draft && draft.href === `/crm.html?deal=${D3}&tab=billing`, draft && draft.href);
  ok('812: …the customer’s own row, so their record and Plan my week find it', draft && draft.site_id === cs(3) && draft.client_id === cc(3), JSON.stringify(draft));
  ok('812: a plan part set to go by itself, a recurring invoice and one already sent are not asked about', !all.some((r) => [INV.part, INV.recurring, INV.sent].some((x) => String(r.key).includes(x))), JSON.stringify(all.map((r) => r.key)));
  ok('812: nothing was written to the invoices by reading the list', !db.log.some((l) => l.method !== 'GET' && l.method !== 'HEAD' && l.url.startsWith('/rest/v1/presence_invoices')));
  const juniper = all.find((r) => r.client_id === cc(2) && r.kind === 'message');
  ok('812: the client’s approval is on Home’s list, by what they approved', juniper && juniper.what === 'approved “Homepage design”', JSON.stringify(juniper || all.map((r) => r.key)));
  ok('812: …opening the project, where approvals are', juniper && juniper.verb === 'Open' && juniper.href === `/crm.html?project=${pj(2)}&tab=delivery`, JSON.stringify(juniper));
  const maple = all.find((r) => r.client_id === cc(4) && r.kind === 'message');
  ok('812: a file the client sent is on Home’s list as a file, by its name (builder 837)', maple && maple.what === 'sent you “menu.pdf”', JSON.stringify(maple));
  ok('812: …and the row opens the file (builder 837); this one was sent before its id was kept, so its project', maple && maple.verb === 'Open' && maple.href === `/projects.html?project=${pj(4)}`, JSON.stringify(maple));
  // once the studio has opened the conversation, a clean approval is seen; a message still waits for a reply
  const seen = await needsOf({ presence_thread_reads: [{ site_id: SITE, reader: ME, thread_key: `client:${cc(2)}`, last_seen_at: ago(10) }, { site_id: SITE, reader: ME, thread_key: `client:${cc(1)}`, last_seen_at: ago(10) }] });
  ok('812: an approval the studio has seen leaves the list', !rowsOf(seen).some((r) => r.client_id === cc(2) && r.kind === 'message'), JSON.stringify(rowsOf(seen).map((r) => r.key)));
  ok('812: …a message seen but not answered stays', rowsOf(seen).some((r) => r.client_id === cc(1) && r.kind === 'message'), JSON.stringify(rowsOf(seen).map((r) => r.key)));
  // a change request waits for the studio's word
  const changes = await needsOf({ presence_project_events: [ev(2, 1, 'message', 60 * 48, { from: 'studio' }), ev(2, 3, 'approval_decided', 40, { from: 'client', approval_id: AP2, decision: 'changes_requested' })], presence_approvals: [{ id: AP2, site_id: SITE, project_id: pj(2), title: 'Homepage design', status: 'changes_requested', client_visible: true, deleted_at: null }] });
  const ch = rowsOf(changes).find((r) => r.client_id === cc(2) && r.kind === 'message');
  ok('812: a change request reads as one, with Reply', ch && ch.what === 'asked for changes to “Homepage design”' && ch.verb === 'Reply', JSON.stringify(ch));
}

// ═══ sales 285: one customer, one name, the business first ═══
// On Dec 7 a business name put on a contact showed on Changes and Monthly reports, while Home's list and the bell
// still called his messages and deals by his own name, beside his site's row under the business.
{
  const person = 'Rhea Stone', CT1 = id('c7000000', 1), CT9 = id('c7000000', 9), D9 = id('d0000000', 9), D1 = id('d0000000', 1);
  const w = world();
  const d = await needsOf({
    clients: w.clients.map((c) => (c.id === cc(1) ? { ...c, name: person } : c)),
    presence_contacts: [
      { id: CT1, site_id: SITE, client_id: cc(1), name: person, company: 'Harbor Labs', email: 'rhea@harbor.test', phone: '', deleted_at: null, updated_at: ago(60) },
      { id: CT9, site_id: SITE, client_id: null, name: 'Theo Marsh', company: 'Quill Books', email: 'theo@quill.test', phone: '', deleted_at: null, updated_at: ago(60) },
    ],
    presence_deals: [...w.presence_deals,
      { ...w.presence_deals[0], id: D1, title: 'Bakery care', stage: 'won', converted_client_id: cc(1), converted_site_id: cs(1), contact_id: CT1 },
      { ...w.presence_deals[0], id: D9, title: 'Shop website', stage: 'proposal', converted_client_id: null, converted_site_id: null, contact_id: CT9, next_step: 'Call Theo', next_step_at: '2026-12-01' }],
    presence_invoices: [{ ...w.presence_invoices[0], id: id('1e000000', 9), deal_id: D1, amount_cents: 45000 }],
  });
  const all = rowsOf(d);
  const names = (kind) => [...new Set(all.filter((r) => r.kind === kind && (r.client_id === cc(1) || String(r.key).includes(D1))).map((r) => r.name))];
  ok('285: his messages are under the business', JSON.stringify(names('message')) === '["Harbor Labs"]', JSON.stringify(names('message')));
  ok('285: …and so is his invoice', JSON.stringify(names('unsent')) === '["Harbor Labs"]', JSON.stringify(names('unsent')));
  ok('285: a deal with someone from a business is under the business', all.filter((r) => String(r.key).includes(D9)).length > 0 && all.filter((r) => String(r.key).includes(D9)).every((r) => r.name === 'Quill Books'), JSON.stringify(all.filter((r) => String(r.key).includes(D9)).map((r) => [r.key, r.name])));
  ok('285: nobody on the list has two names', !all.some((r) => r.name === person || r.name === 'Theo Marsh'), JSON.stringify(all.map((r) => r.name)));
  // the names couldn't be read: the stored name stands, never "A customer"
  const w2 = world(); db.reset({ ...w2, clients: w2.clients.map((c) => (c.id === cc(1) ? { ...c, name: person } : c)) }); db.fail.add('presence_identity'); A.forgetKeptNeeds?.();
  const r2 = await call(`/agency/needs-you?fresh=1&today=${TODAY}`);
  ok('285: with the business names unread, the stored name stands', rowsOf(r2.body?.data || {}).some((r) => r.client_id === cc(1) && r.kind === 'message' && r.name === person), JSON.stringify(rowsOf(r2.body?.data || {}).map((r) => r.name)));
  db.fail.clear();
}

// ═══ sales 395: a job nobody has started is its customer's here too ═══
// Rhea signs in for Harbor Labs, a customer. A second job isn't started yet, so its rows read "Rhea Stone", with no
// customer behind them, beside Harbor Labs' own.
{
  const CT1 = id('c7000000', 1), D8 = id('d0000000', 8), D7 = id('d0000000', 7), T8 = id('7a000000', 8);
  const w = world(), job = (o) => ({ ...w.presence_deals[0], converted_client_id: null, converted_site_id: null, contact_id: CT1, ...o });
  const over = {
    clients: w.clients.map((c) => (c.id === cc(1) ? { ...c, name: 'Harbor Labs', email: 'rhea@harbor.test' } : c)),
    presence_contacts: [{ id: CT1, site_id: SITE, client_id: cc(1), name: 'Rhea Stone', company: '', email: 'rhea@harbor.test', phone: '', deleted_at: null, updated_at: ago(60) }],
    presence_deals: [...w.presence_deals, job({ id: D8, title: 'Second site', stage: 'proposal', next_step: 'Call about the menu', next_step_at: '2026-12-01' }), job({ id: D7, title: 'Third site', stage: 'won' })],
    presence_invoices: [{ ...w.presence_invoices[0], id: id('1e000000', 8), deal_id: D8, amount_cents: 45000 }],
    presence_deal_tasks: [{ ...w.presence_deal_tasks[0], id: T8, deal_id: D8, title: 'Send the menu' }],
  };
  // sales 453: nobody signs in for them yet, and a second person was put on their record
  const second = { ...over, clients: over.clients.map((c) => (c.id === cc(1) ? { ...c, email: null, contact_email: null } : c)), presence_contacts: [...over.presence_contacts, { id: id('c7000000', 2), site_id: SITE, client_id: cc(1), name: 'Sol Quist', company: 'Harbor Labs', email: 'sol@home.test', phone: '', deleted_at: null, updated_at: ago(5) }] };
  for (const [n, o] of [['395', over], ['453, a second person on them', second]]) {
    const d = await needsOf(o);
    const all = rowsOf(d), of = (k) => all.find((r) => String(r.key).startsWith(k));
    for (const [what, key] of [['the invoice not sent', `unsent:${id('1e000000', 8)}`], ['the to-do', `task:${T8}`], ['the next step that is late', `deal:${D8}`], ['the next job', `next:${D7}`]])
      ok(`${n}: ${what} on it is under the customer`, of(key)?.name === 'Harbor Labs', JSON.stringify(of(key) || all.map((r) => r.key)));
    ok(`${n}: …and the invoice and the to-do are the customer’s own rows, so their record and Plan my week find them`, [`unsent:${id('1e000000', 8)}`, `task:${T8}`].every((k) => of(k)?.client_id === cc(1) && of(k)?.site_id === cs(1)), JSON.stringify([of('unsent:'), of('task:')]));
    ok(`${n}: nothing on the list calls them Rhea Stone or Sol Quist`, !all.some((r) => /Rhea Stone|Sol Quist/.test(r.name)), JSON.stringify(all.map((r) => [r.key, r.name])));
    ok(`${n}: read in full, the list says nothing is missing`, d.partial === false, JSON.stringify(d.partial));
  }
  db.reset(world(over)); db.fail.add('presence_contacts'); A.forgetKeptNeeds?.();
  const r2 = await call(`/agency/needs-you?fresh=1&today=${TODAY}`); db.fail.clear();
  ok('395: whose it is unread: the row is still there, and the list says it may be missing something', rowsOf(r2.body?.data || {}).some((r) => r.key === `unsent:${id('1e000000', 8)}`) && r2.body?.data?.partial === true, JSON.stringify([r2.body?.data?.partial, rowsOf(r2.body?.data || {}).map((r) => r.key)]));
}

// ═══ 805: one count of messages waiting ═══
{
  const d = await needsOf();
  const harbor = rowsOf(d).find((r) => r.client_id === cc(1) && r.kind === 'message');
  ok('805: two messages since the studio last wrote read "sent you 2 messages" (it counted all 3 lines of the conversation)', harbor && harbor.what === 'sent you 2 messages', JSON.stringify(harbor));
  ok('805: …on the customer’s own row (their site), so their Messages page finds the same row', harbor && harbor.site_id === cs(1), JSON.stringify(harbor));
  ok('805: …and the row carries the number the Inbox shows', harbor && harbor.waiting === 2, JSON.stringify(harbor));
  // one message after a studio reply: "sent you a message", never "2 messages are waiting"
  const one = await needsOf({ presence_project_events: [ev(1, 1, 'message', 300, { from: 'client' }), ev(1, 2, 'message', 200, { from: 'studio' }), ev(1, 3, 'message', 100, { from: 'client' })] });
  const h1 = rowsOf(one).find((r) => r.client_id === cc(1) && r.kind === 'message');
  ok('805: one message after the studio’s reply reads "sent you a message"', h1 && h1.what === 'sent you a message' && h1.waiting === 1, JSON.stringify(h1));
  // the studio's own feed (the Inbox) carries the same count
  db.reset(world());
  const W = await import('../../supabase/functions/presence/routes/workspace.ts');
  const feed = await quiet(async () => (await (await W.handlePortalFeed('jwt-owner', world().presence_sites[0], principal, {})).json()).data || {});
  const conv = (feed.client_messages || []).find((m) => m.type === 'message' && m.client_id === cc(1));
  ok('805: the Inbox’s row for the same conversation says 2 waiting', conv && conv.asks && conv.asks.messages === 2, JSON.stringify(conv));
  // Plan my week says the same words for the same thing
  db.reset(world()); A.forgetKeptNeeds?.();
  const week = (await call(`/agency/week?today=${TODAY}`)).body?.data || {};
  const items = (week.clients || []).flatMap((c) => c.items.map((i) => ({ ...i, client: c.name })));
  const wk = items.find((i) => i.key === harbor?.key);
  ok('805: Plan my week says what Home says', wk && wk.what === 'sent you 2 messages' && wk.client === 'Harbor Lane Bakery', JSON.stringify(items.map((i) => [i.client, i.what])));
}

// ═══ 806: one list ═══
{
  const d = await needsOf();
  const all = rowsOf(d);
  const todo = all.find((r) => r.key === `task:${T1}`);
  ok('806: a to-do due today is on Home’s list (To-dos feeds it)', !!todo, JSON.stringify(all.map((r) => r.key)));
  ok('806: …in the to-do’s own words, due today, with Done', todo && todo.what === 'Call about the holiday hours' && todo.when === 'Due today' && todo.verb === 'Done' && todo.task && todo.task.kind === 'deal_task' && todo.task.id === T1, JSON.stringify(todo));
  ok('806: …under its customer', todo && todo.name === 'Northside Dental' && todo.site_id === cs(3), JSON.stringify(todo));
  ok('806: the list’s total counts every row, the to-do included (the bell says this number)', d.total === all.length, `${d.total} vs ${all.length}`);
  const late = await needsOf({ presence_deal_tasks: [{ id: T1, site_id: SITE, deal_id: D3, title: 'Call about the holiday hours', due_date: '2026-12-16', status: 'open', assigned_to: null, deleted_at: null, created_at: ago(60 * 24 * 5) }] });
  const lt = rowsOf(late).find((r) => r.key === `task:${T1}`);
  ok('806: a late to-do says how late', lt && lt.when === '3 days late', JSON.stringify(lt));
  const later = await needsOf({ presence_deal_tasks: [{ id: T1, site_id: SITE, deal_id: D3, title: 'Call about the holiday hours', due_date: '2026-12-22', status: 'open', assigned_to: null, deleted_at: null, created_at: ago(60) }] });
  ok('806: a to-do due later stays on To-dos only', !rowsOf(later).some((r) => r.key === `task:${T1}`), JSON.stringify(rowsOf(later).map((r) => r.key)));
  // Plan my week: the to-do is one thing, not two
  db.reset(world()); A.forgetKeptNeeds?.();
  const week = (await call(`/agency/week?today=${TODAY}`)).body?.data || {};
  const keys = (week.clients || []).flatMap((c) => c.items.map((i) => i.key));
  ok('806: Plan my week lists the to-do once', keys.filter((k) => k === `task:${T1}`).length === 1, JSON.stringify(keys));
  // a client's Do next: the rows from Home's list, marked as Home's, and decided only there
  db.reset(world()); A.forgetKeptNeeds?.();
  const dn = (await call(`/agency/sites/${cs(1)}/do-next`)).body?.data || {};
  const fromHome = (dn.items || []).find((i) => i.source === 'needs');
  ok('806: a client’s Do next shows their row from Home’s list, in Home’s words', fromHome && fromHome.title === 'Sent you 2 messages', JSON.stringify(dn.items));
  ok('806: …marked as on Home’s list', fromHome && fromHome.home === true, JSON.stringify(fromHome));
  const dec = await call(`/agency/sites/${cs(1)}/do-next/decide`, 'POST', { key: fromHome?.key || 'message:client:x', decision: 'done', title: 'x' });
  ok('806: …and Done there is refused: it is done where Home does it, so the two lists never disagree', dec.status === 400, JSON.stringify(dec));
}

// ═══ 806 with sales-r10's lib/next_step.ts: a deal's next job, by the rule its own page shows ═══
{
  const DA = id('d0000000', 7), DL = id('d0000000', 8), PA = id('9a000000', 7), NOTE = id('a1000000', 7);
  const deal = (o) => ({ site_id: SITE, converted_client_id: null, converted_site_id: null, contact_id: null, next_step: null, next_step_at: null, deleted_at: null, assigned_to: null, expected_value_cents: 240000, created_project_id: null, created_at: ago(60 * 24 * 20), updated_at: ago(60), ...o });
  const over = (body) => ({
    presence_deals: [...world().presence_deals, deal({ id: DA, title: 'Lakeside Clinic website', stage: 'proposal' }), deal({ id: DL, title: 'A lead with nothing yet', stage: 'lead' })],
    presence_proposals: [{ id: PA, site_id: SITE, deal_id: DA, status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 240000 }], decided_at: ago(30), deleted_at: null, created_at: ago(60 * 24 * 3) }],
    presence_contracts: [],
    presence_plan_notices: [{ id: NOTE, site_id: SITE, client_id: OWNER_CLIENT, kind: 'deal_signed', period: `accepted:${DA}`, headline: 'Proposal accepted — Lakeside Clinic website', body, status: 'active', created_at: ago(30) }],
  });
  const d = await needsOf(over('The client accepted your proposal. Prepare the agreement to sign.'));
  const all = rowsOf(d);
  const next = all.find((r) => r.key === `next:${DA}:agreement:write`);
  ok('806: an accepted proposal is a row in its page’s own words, keyed on the deal and the job', next && next.what === 'they said yes. Write the agreement.' && next.verb === 'Check and send' && next.href === `/crm.html?deal=${DA}&next=1`, JSON.stringify(next || all.map((r) => r.key)));
  ok('806: …and the acceptance notice is not a second row for the same deal', !all.some((r) => r.key === `deal:accepted:${DA}`), JSON.stringify(all.map((r) => r.key)));
  ok('806: a lead with nothing written yet stays on Pipeline (Home lists what happened, not every lead)', !all.some((r) => String(r.key).includes(DL)), JSON.stringify(all.map((r) => r.key)));
  const plan = await needsOf(over('The client chose a plan of $19.99 a month, with no one-time fee. Set up the retainer from the deal (its amount is filled in), and prepare the agreement to sign.'));
  const pr = rowsOf(plan).find((r) => r.key === `next:${DA}:agreement:write`);
  ok('370: a plan they chose says to set up the retainer too', pr && pr.when === 'Set up the $19.99 a month retainer too', JSON.stringify(pr));
}
// sales item 370 (with money-r10): when the next jobs can't be read, the notice row says it instead
{
  const { buildNeedsYou } = await import('../../supabase/functions/presence/agency/needs_you.ts');
  const DX = id('d0000000', 9);
  const rows = buildNeedsYou({ nowIso: NOW, links: [], clientNames: {}, own: { notices: [{ id: id('a2000000', 1), kind: 'deal_signed', period: `accepted:${DX}`, headline: 'Proposal accepted — Corner Shop', body: 'The client accepted your proposal: $2,400, then $150 a month. Prepare the agreement to sign, and set up the retainer for the $150 a month from the deal (its amount is filled in).', tier: 'needs_you' }] } });
  const r = rows.find((x) => x.key === `deal:accepted:${DX}`);
  ok('370: the notice row names the plan and the retainer', r && r.what === 'chose a $150 a month plan: set up the retainer and send the agreement', JSON.stringify(r));
}

// ═══ review of PR 719: a failed read is never "nothing", an internal note answers nobody, one client's rows only ═══
{
  db.reset(world({ presence_deals: [...world().presence_deals, { id: id('d0000000', 11), site_id: SITE, title: 'An open deal', stage: 'proposal', converted_client_id: null, converted_site_id: null, contact_id: null, next_step: null, next_step_at: null, deleted_at: null, assigned_to: null, expected_value_cents: 100000, created_at: ago(9000), updated_at: ago(60) }] }));
  A.forgetKeptNeeds?.(); db.fail.add('presence_proposals');
  const m1 = (await call(`/agency/needs-you?fresh=1&today=${TODAY}`)).body?.data || {};
  ok('M1: the deals’ next jobs couldn’t be read: the list says it may be missing something', m1.partial === true, JSON.stringify({ partial: m1.partial }));
  db.reset(world()); A.forgetKeptNeeds?.(); db.fail.add('presence_project_events');
  const s5 = (await call(`/agency/needs-you?fresh=1&today=${TODAY}`)).body?.data || {};
  ok('S5: the conversations couldn’t be read: partial, never "nothing waiting" alone', s5.partial === true && !rowsOf(s5).some((r) => r.kind === 'message'), JSON.stringify({ partial: s5.partial }));
  // sales item 403: whose one of the invoices is can't be read (the only read that failed)
  const PX = id('d1000000', 9), whose = { presence_contacts: [{ id: PX, site_id: SITE, client_id: cc(3), name: 'Nora', email: 'nora@home.test', deleted_at: null, created_at: ago(9000) }], presence_person_emails: [], presence_deals: world().presence_deals.map((d) => ({ ...d, contact_id: PX, converted_client_id: null, converted_site_id: null })) };
  // Home asks whose more than once: each of those reads fails on its own, and the list must say so for each
  const inner = globalThis.fetch, asks = /presence_contacts\?site_id=eq\.[^&]+&id=in\.[^&]+&client_id=not\.is\.null/, seen = []; let asked = 0;
  for (let broken = 0; broken <= Math.max(1, asked); broken++) {
    db.reset(world(whose)); A.forgetKeptNeeds?.(); let k = 0;
    globalThis.fetch = (u, i) => (asks.test(String(u?.url || u)) && ++k === broken ? Promise.resolve(Response.json({ message: 'boom' }, { status: 500 })) : inner(u, i));
    try { seen.push((await call(`/agency/needs-you?fresh=1&today=${TODAY}`)).body?.data?.partial); } finally { globalThis.fetch = inner; }
    if (!broken) asked = k;
  }
  ok('403: an invoice whose customer couldn’t be read: Home’s list says that part of it couldn’t be checked', asked > 0 && seen.length === asked + 1 && seen[0] === false && seen.slice(1).every((x) => x === true), JSON.stringify([asked, seen]));
  // …and only the money list's own read fails: which of those customers are still the studio's. Nothing else says it
  const mine = []; let hit = 0;
  for (const broken of [false, true]) {
    db.reset(world({ ...whose, clients: (world().clients || []).map((c) => (c.id === cc(3) ? { ...c, email: 'nora@home.test' } : c)) })); A.forgetKeptNeeds?.();
    if (broken) globalThis.fetch = (u, i) => (/presence_service_links\?agency_site_id=eq\.[^&]+&customer_client_id=in\./.test(String(u?.url || u)) ? (hit++, Promise.resolve(Response.json({ message: 'boom' }, { status: 500 }))) : inner(u, i));
    try { mine.push((await call(`/agency/needs-you?fresh=1&today=${TODAY}`)).body?.data?.partial); } finally { globalThis.fetch = inner; }
  }
  ok('403: only the money list’s own read of the studio’s customers fails: Home’s list says so too', mine[0] === false && mine[1] === true && hit > 0, JSON.stringify([mine, hit]));
  const note = await needsOf({ presence_project_events: [ev(1, 1, 'message', 300, { from: 'studio' }), ev(1, 2, 'message', 200, { from: 'client' }), ev(1, 3, 'message', 100, { from: 'client' }), { ...ev(1, 4, 'message', 50, { from: 'studio' }), client_visible: false }] });
  const h = rowsOf(note).find((r) => r.client_id === cc(1) && r.kind === 'message');
  ok('S4: a teammate’s internal note after their messages leaves them waiting', h && h.what === 'sent you 2 messages', JSON.stringify(h || rowsOf(note).map((r) => r.key)));
  db.reset(world()); A.forgetKeptNeeds?.();
  const conv = (await call(`/agency/client-conversation?site=${cs(1)}`)).body?.data || {};
  ok('S3: one client’s Messages gets that client’s conversation from the server, and no one else’s', (conv.rows || []).length === 1 && conv.rows[0].client_id === cc(1) && conv.rows[0].asks?.messages === 2, JSON.stringify((conv.rows || []).map((r) => r.client_id)));
  const nobody = await call(`/agency/client-conversation?site=${id('5ee00000', 99)}`);
  ok('S3: a site that isn’t the studio’s client is refused', nobody.status === 404, String(nobody.status));
  db.reset(world({ presence_service_links: world().presence_service_links.map((l) => (l.customer_client_id === cc(4) ? { ...l, customer_site_id: null } : l)) })); A.forgetKeptNeeds?.();
  const bridged = (await call(`/agency/client-conversation?site=${cs(4)}`)).body?.data || {};
  ok('S3: a customer whose link names no site is found by the customer who owns the site', (bridged.rows || []).some((r) => r.client_id === cc(4)), JSON.stringify(bridged.rows));
}

// ═══ review of PR 719, S7: each person's own to-dos on Home; the studio's book only for the roles that reach it ═══
// Reach (builder 783c): full = Owner, Admin, Account manager; website = Content strategist, Designer, Developer; none = Support,
// Read only. The last two have no seat on the studio's home (lib/site_roles.ts homeSeatRole), so To-dos can't read the
// studio's to-dos for them today: their Home and their week list none, theirs included, and nothing of the book.
{
  const T2 = id('7a000000', 2), T3 = id('7a000000', 3), T4 = id('7a000000', 4), T5 = id('7a000000', 5), T6 = id('7a000000', 6);
  const EST = id('e5000000', 1), REC = id('4e000000', 9);
  const mate = (mid, uid, email, role, n) => ({ id: mid, agency_id: AGENCY, email, user_id: uid, role, status: 'active', created_at: ago(99999 - n) });
  const team = [mate('m1', ME, 'owner@studio.test', 'owner', 0), mate('m2', ADMIN, 'admin@studio.test', 'admin', 1), mate('m3', DESIGNER, 'pat@studio.test', 'designer', 2),
    mate('m4', AM, 'am@studio.test', 'account_manager', 3), mate('m5', SUPPORT, 'help@studio.test', 'support', 4)];
  const task = (tid, who, title) => ({ id: tid, site_id: SITE, deal_id: D3, contact_id: null, client_id: null, title, due_date: TODAY, status: 'open', assigned_to: who, deleted_at: null, created_at: ago(60 * 24) });
  // the studio's home on record (builder 783b): since 711 it is every teammate's own site. This week's book: an estimate
  // that runs out and a plan invoice that goes out.
  const teamWorld = () => world({ presence_agencies: [{ ...world().presence_agencies[0], home_site_id: SITE }], presence_agency_members: team,
    presence_deal_tasks: [world().presence_deal_tasks[0], task(T2, ADMIN, 'Send the photos to the printer'), task(T3, ADMIN, 'Book the shoot'), task(T4, AM, 'Check the proofs'),
      task(T5, SUPPORT, 'Answer the question about hours'), task(T6, DESIGNER, 'Send the homepage mockups')],
    presence_estimates: [{ id: EST, site_id: SITE, deal_id: D3, title: 'Patio menu boards', subtotal_cents: 50000, status: 'sent', expires_at: '2026-12-22', deleted_at: null, created_at: ago(60 * 24 * 5) }],
    presence_recurring_invoices: [{ id: REC, site_id: SITE, deal_id: D3, title: 'Monthly care', amount_cents: 15000, status: 'active', next_on: '2026-12-23', deleted_at: null, created_at: ago(60 * 24 * 40) }] });
  const as = (jwt, uid, email, role, mid) => ({ jwt, principal: { kind: 'client', userId: uid, email, jwt, requestId: 't' }, member: { ...member, member_id: mid, email, role, home_site_id: SITE } });
  const OWNER = as('jwt-owner', ME, 'owner@studio.test', 'owner', 'm1'), ADM = as('jwt-admin', ADMIN, 'admin@studio.test', 'admin', 'm2'), PAT = as('jwt-designer', DESIGNER, 'pat@studio.test', 'designer', 'm3');
  const AMG = as('jwt-am', AM, 'am@studio.test', 'account_manager', 'm4'), SUP = as('jwt-support', SUPPORT, 'help@studio.test', 'support', 'm5');
  const callAs = (who, path) => quiet(async () => { const r = await A.handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { 'x-dds-user-jwt': who.jwt } }), route(path), 'GET', who.member, who.principal, {}); return { status: r.status, body: await r.json().catch(() => null) }; });
  const homeOf = async (who) => (await callAs(who, `/agency/needs-you?fresh=1&today=${TODAY}`)).body?.data || {};
  const weekOf = async (who) => (await callAs(who, `/agency/week?today=${TODAY}`)).body?.data || {};
  const keysOf = (d) => rowsOf(d).map((r) => r.key);
  const itemsOf = (w) => (w.clients || []).flatMap((c) => c.items || []);
  const TASKS = [T1, T2, T3, T4, T5, T6];
  // (lib/customer_names.ts reads which person each customer is from their deal, for every role, as on main: no deal's details)
  const book = (u) => u.includes(SITE) && (/presence_(deal_tasks|tasks|invoices|proposals|contracts|estimates|recurring_invoices)\?/.test(u) || (/presence_deals\?/.test(u) && /select=[^&]*\b(title|stage|next_step|expected_value_cents)\b/.test(u)));
  const reads = () => db.log.filter((l) => l.method === 'GET').map((l) => decodeURIComponent(l.url));
  db.reset(teamWorld()); A.forgetKeptNeeds?.();
  const own = await homeOf(OWNER), adm = await homeOf(ADM);
  ok('S7: the owner’s Home lists their own to-do, not the Admin’s', keysOf(own).includes(`task:${T1}`) && !TASKS.filter((t) => t !== T1).some((t) => keysOf(own).includes(`task:${t}`)), JSON.stringify(keysOf(own)));
  ok('S7: an Admin’s Home lists their own to-dos, read as To-dos reads them, and not the owner’s', keysOf(adm).includes(`task:${T2}`) && keysOf(adm).includes(`task:${T3}`) && ![T1, T4, T5, T6].some((t) => keysOf(adm).includes(`task:${t}`)), JSON.stringify(keysOf(adm)));
  const kO = A.keptStudioNeedsTotal(AGENCY, 'owner', ME), kA = A.keptStudioNeedsTotal(AGENCY, 'admin', ADMIN);
  ok('S7: each one’s bell keeps their own total', !!kO && !!kA && kO.total === own.total && kA.total === adm.total && kA.total !== kO.total, JSON.stringify([kO, own.total, kA, adm.total]));
  // website and none: nothing of the book and no one's to-dos, on Home and in the week, and no false "couldn't be checked"
  for (const [who, label, reach] of [[PAT, 'a Designer', 'website'], [SUP, 'a Support teammate', 'none']]) {
    db.log.length = 0;
    const h = await homeOf(who), hr = reads();
    ok(`S7 (${reach}): ${label}’s Home lists no to-dos, theirs included, and no deals, invoices or next jobs of the studio’s`, !rowsOf(h).some((r) => ['task', 'unsent', 'deal', 'money'].includes(r.kind) || /^(task|ptask|unsent|next):/.test(String(r.key))), JSON.stringify(keysOf(h)));
    ok(`S7 (${reach}): …and reads none of them from the studio’s home`, !hr.some(book), JSON.stringify(hr.filter(book)));
    ok(`S7 (${reach}): …and doesn’t say some of it couldn’t be checked when nothing it reads failed`, h.partial === false, JSON.stringify({ partial: h.partial }));
    ok(`S7 (${reach}): …and an empty list never says all is paid or done, when to-dos may wait for them on the studio’s home`, h.reach === reach && (rowsOf(h).length > 0 || (/To-dos and the studio’s money aren’t shown here/.test(String(h.empty_line)) && !/paid|published/i.test(String(h.empty_line)))), JSON.stringify({ reach: h.reach, rows: keysOf(h), empty_line: h.empty_line }));
    db.log.length = 0;
    const w = await weekOf(who), wr = reads();
    ok(`S7 (${reach}): ${label}’s Plan my week reads none of the studio’s money, deals or to-dos (on main it read them all)`, !wr.some(book), JSON.stringify(wr.filter(book)));
    ok(`S7 (${reach}): …the week says its reach, so an empty week is worded by it`, w.reach === reach, JSON.stringify(w.reach));
    ok(`S7 (${reach}): …and lists no to-dos and nothing of the book: no invoices, estimates or recurring invoices`, !itemsOf(w).some((it) => ['task', 'estimate', 'recurring', 'money', 'unsent', 'deal', 'invoice'].includes(String(it.kind))), JSON.stringify(itemsOf(w).map((it) => it.key)));
    const me = (await callAs(who, '/agency/me')).body?.data || {};
    ok(`S7 (${reach}): /agency/me says so, and To-dos says "on Home’s list" only where it is`, me.reach === reach, JSON.stringify(me.reach));
  }
  // full: the book as Home has it, and their own to-dos only
  db.log.length = 0;
  const amHome = await homeOf(AMG), amWeek = await weekOf(AMG), amItems = itemsOf(amWeek);
  ok('S7 (full): an Account manager’s Plan my week has the studio’s book, as their Home reads it: the estimate that runs out and the plan invoice that goes out', amItems.some((it) => it.key === `estimate:${EST}`) && amItems.some((it) => it.key === `recurring:${REC}`) && reads().some((u) => /presence_invoices\?/.test(u) && u.includes(SITE)), JSON.stringify(amItems.map((it) => it.key)));
  ok('S7 (full): …and their own to-do, on Home and in the week, and no one else’s', keysOf(amHome).includes(`task:${T4}`) && amItems.some((it) => it.key === `task:${T4}`) && ![T1, T2, T3, T5, T6].some((t) => keysOf(amHome).includes(`task:${t}`) || amItems.some((it) => it.key === `task:${t}`)), JSON.stringify({ home: keysOf(amHome), week: amItems.map((it) => it.key) }));
  const meA = (await callAs(AMG, '/agency/me')).body?.data || {};
  ok('S7 (full): /agency/me says full for an Account manager', meA.reach === 'full', JSON.stringify(meA.reach));
}

// ═══ round ten after 713: the rule's new jobs (they signed: a plan to set up, a deposit asked for), and its money first ═══
{
  const deal = (o) => ({ site_id: SITE, converted_client_id: null, converted_site_id: null, contact_id: null, next_step: null, next_step_at: null, deleted_at: null, assigned_to: null, expected_value_cents: 0, created_project_id: null, retainer: null, created_at: ago(60 * 24 * 20), updated_at: ago(60), ...o });
  const DP = id('d0000000', 21), PP = id('9a000000', 21), KP = id('ac000000', 21);
  const planOnly = { id: PP, site_id: SITE, deal_id: DP, status: 'accepted', line_items: [{ __meta__: { recurring: { label: 'Care', cents: 15000, every: 'month' } } }], decided_at: ago(60 * 24), deleted_at: null, created_at: ago(60 * 24 * 3) };
  const over = (retainer) => ({ presence_deals: [...world().presence_deals, deal({ id: DP, title: 'Corner Shop care', stage: 'won', retainer })], presence_proposals: [planOnly],
    presence_contracts: [{ id: KP, site_id: SITE, deal_id: DP, status: 'signed', body: 'The monthly plan starts when the site is live.', deleted_at: null, created_at: ago(60 * 24) }] });
  const d = await needsOf(over(null));
  const r = rowsOf(d).find((x) => x.key === `next:${DP}:deposit:retainer`);
  ok('713: they signed a plan with no one-time price: Home says to set up their monthly plan, as the deal’s page does', r && r.what === 'they signed. Set up their monthly plan.' && r.verb === 'Set up the retainer', JSON.stringify(r || rowsOf(d).map((x) => x.key)));
  const set = await needsOf(over({ status: 'pending' }));
  ok('713: …and not once the retainer is set up (the deal’s retainer is read)', !rowsOf(set).some((x) => x.key === `next:${DP}:deposit:retainer`), JSON.stringify(rowsOf(set).map((x) => x.key)));
  const DD = id('d0000000', 23), PD = id('9a000000', 23), KD = id('ac000000', 23);
  const dep = await needsOf({ presence_deals: [...world().presence_deals, deal({ id: DD, title: 'Hilltop Inn website', stage: 'won', expected_value_cents: 300000 })],
    presence_proposals: [{ id: PD, site_id: SITE, deal_id: DD, status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 300000 }], decided_at: ago(60 * 24), deleted_at: null, created_at: ago(60 * 24 * 3) }],
    presence_contracts: [{ id: KD, site_id: SITE, deal_id: DD, status: 'signed', body: 'A deposit of half is due when this is signed.', deleted_at: null, created_at: ago(60 * 24) }] });
  const dr = rowsOf(dep).find((x) => x.key === `next:${DD}:deposit:missing`);
  ok('713: they signed an agreement that asks for a deposit and none is on the deal: Home says so (the agreement’s words are read)', dr && dr.verb === 'Request a deposit', JSON.stringify(dr || rowsOf(dep).map((x) => x.key)));
  // a proposal out with them and an invoice written but not sent: the rule's job is the invoice, and Home has its own row for it
  const DM = id('d0000000', 22), PM = id('9a000000', 22), IM = id('1e000000', 22);
  const m = await needsOf({ presence_deals: [...world().presence_deals, deal({ id: DM, title: 'Pier Cafe website', stage: 'proposal', expected_value_cents: 90000 })],
    presence_proposals: [{ id: PM, site_id: SITE, deal_id: DM, status: 'sent', line_items: [{ label: 'Website', qty: 1, unit_cents: 90000 }], expires_at: '2027-01-30', first_viewed_at: null, deleted_at: null, created_at: ago(60 * 24) }],
    presence_invoices: [...world().presence_invoices, { id: IM, site_id: SITE, deal_id: DM, number: 21, title: 'Deposit', amount_cents: 45000, currency: 'usd', purpose: 'deposit', status: 'open', deleted_at: null, due_date: null, stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, recurring_id: null, send_on_due: false, created_at: ago(60) }] });
  const keys = rowsOf(m).map((x) => x.key);
  ok('713: an invoice the rule puts first is one row on Home, its own, not a second as the deal’s next job', keys.includes(`unsent:${IM}`) && !keys.some((k) => k.startsWith(`next:${DM}:`)), JSON.stringify(keys));
}

// ═══ 802: Finish setting up leaves the switches out ═══
{
  db.reset(world());
  const S = await import('../../supabase/functions/presence/routes/setup_strip.ts');
  const site = world().presence_sites[0];
  const r = await quiet(async () => (await (await S.handleSetupStrip(new Request('https://fn.test/functions/v1/presence/sales/setup'), site, { ...principal, jwt: '' }, {})).json()).data || {});
  const keys = (r.steps || []).map((s) => s.key);
  ok('802: the switches (follow-ups, AI help) are not set-up steps', keys.length > 0 && !keys.includes('followups') && !keys.includes('ai'), JSON.stringify(keys));
  ok('802: …the steps left are things to set up once', keys.every((k) => ['business', 'logo', 'services', 'contact', 'deal', 'goal', 'portal', 'twostep'].includes(k)), JSON.stringify(keys));
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) Deno.exit(1);
