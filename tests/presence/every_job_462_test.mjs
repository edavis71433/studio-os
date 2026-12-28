// ── Sales 461 and 462: a customer's record shows every job of theirs, whichever one it opens on ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/every_job_462_test.mjs
// Oak Bakery has two jobs, and their record shows both: what was said and done on each, and what is coming up or late on each,
// with the job's name beside every line when there is more than one. It is the same however the record is opened and whichever
// job was touched last (462), and the same again after anything is saved on it (461). Every name is made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-462'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-26T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), FERN = id('c', 2), WS = id('b', 1), AG = id('8', 1), AG2 = id('8', 9), ROSA = id('d', 1), ROBIN = id('d', 2), FAY = id('d', 3);
const ROLES = ['owner', 'admin', 'account_manager', 'content_strategist', 'designer', 'developer', 'support', 'readonly'];
const uid = (n) => id('9', n);
const users = Object.fromEntries([...ROLES.map((r, i) => ['jwt-' + r, { id: uid(i + 1), email: `${r}@studio.test` }]), ['jwt-elsewhere', { id: uid(20), email: 'owner@elsewhere.test' }], ['jwt-rosa', { id: uid(30), email: 'rosa@example.com' }]]);
const db = installFakePostgrest({ users, ownSite: { 'jwt-owner': STUDIO, 'jwt-elsewhere': OTHER, 'jwt-rosa': WS } });
const P = '../../supabase/functions/presence';
const CRM = await import(`${P}/routes/crm.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 900)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: uid(1), email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const theirs = { id: WS, client_id: OAK, status: 'live', edition: 'presence' }, inside = { ...owner, scope: { site_id: WS } };
const rq = (path) => new Request('https://fn.test/functions/v1/presence' + path, { headers: { 'x-dds-user-jwt': 'jwt-owner' } });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

// ── the made-up world ──
const D1 = id('e', 1), D2 = id('e', 2), D3 = id('e', 3), P1 = id('5', 1), P2 = id('5', 2), REBUILD = 'Website rebuild', BOOKING = 'Spring booking page';
const deal = (n, title, o) => ({ id: id('e', n), site_id: STUDIO, title, stage: 'proposal', contact_id: ROSA, converted_client_id: null, converted_site_id: null, converted_at: null, created_project_id: null, expected_value_cents: 10000 * n, next_step: null, next_step_at: null, source_submission_id: null, retainer: null, deleted_at: null, created_at: `2026-11-0${n}T18:00:00Z`, updated_at: `2026-12-0${n}T18:00:00Z`, ...o });
const person = (pid, name, o) => ({ id: pid, site_id: STUDIO, name, email: name.split(' ')[0].toLowerCase() + '@example.com', phone: '', company: '', client_id: OAK, tags: [], deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', ...o });
const event = (n, dealId, kind, detail, at, o) => ({ id: id('1', n), site_id: STUDIO, deal_id: dealId, kind, from_stage: null, to_stage: null, detail, actor: 'owner@studio.test', created_at: at, ...o });
const call = (n, dealId, body, at) => event(n, dealId, 'note', { activity_kind: 'call', body }, at);
const todo = (n, title, due, o) => ({ id: id('2', n), site_id: STUDIO, deal_id: null, contact_id: null, client_id: null, title, due_date: due, status: 'open', completed_at: null, deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, ...o });
const bill = (n, title, cents, due, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: null, customer_client_id: null, customer_site_id: null, title, description: '', amount_cents: cents, currency: 'usd', purpose: 'service', status: 'open', due_date: due, number: n, first_sent_at: '2026-12-05T00:00:00Z', link_gen: 1, stripe_url: null, processing_since: null, paid_at: null, lines: [], deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, ...o });
const said = (n, who, kind, body, at) => ({ id: id('3', n), site_id: STUDIO, contact_id: null, client_id: null, kind, body, subject: '', occurred_at: at, via: '', actor: 'owner@studio.test', created_at: at, edited_at: null, sent_id: null, deleted_at: null, ...who });
const project = (pid, name, dealId, o) => ({ id: pid, site_id: STUDIO, client_id: OAK, deal_id: dealId, name, status: 'active', client_visible: true, deleted_at: null, created_at: '2026-11-05T00:00:00Z', ...o });
const link = (n, projectId, dealId, o) => ({ id: id('6', n), agency_site_id: STUDIO, project_id: projectId, customer_client_id: OAK, customer_site_id: WS, deal_id: dealId, status: 'active', created_at: '2026-11-05T00:00:00Z', ...o });
const message = (n, projectId, body, at, o) => ({ id: id('4', n), site_id: STUDIO, project_id: projectId, audience: 'client', body, author_kind: 'client', created_at: at, deleted_at: null, ...o });
const request = (n, projectId, subject, at, o) => ({ id: id('7', n), site_id: STUDIO, project_id: projectId, client_id: null, requester: 'rosa@example.com', requester_kind: 'client', subject, body: subject + ', please', status: 'open', priority: 'normal', assigned_to: null, deleted_at: null, created_at: at, updated_at: at, ...o });
const EMPTY = ['presence_deal_tasks', 'presence_person_events', 'presence_deal_events', 'presence_support_requests', 'presence_support_messages', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_broadcasts', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_invoices', 'presence_recurring_invoices', 'presence_settings', 'presence_identity', 'presence_customer_endings', 'presence_sales_templates', 'presence_publishes', 'presence_approvals', 'presence_moments', 'presence_monitor_connections', 'presence_portal_invites', 'presence_customer_agency', 'presence_locations', 'presence_projects', 'presence_service_links', 'presence_relationship_notes', 'presence_email_messages', 'presence_members', 'presence_person_emails'];
const seed = (over = {}) => { db.fail.clear(); db.reset({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ ...site }, { ...theirs }, { id: OTHER, client_id: id('a', 4), status: 'live', edition: 'presence' }],
  clients: [{ id: OAK, name: 'Oak Bakery', email: 'rosa@example.com', deleted_at: null }, { id: FERN, name: 'Fern Studio', email: '', deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', deleted_at: null }],
  presence_entitlements: [STUDIO_CLIENT, OAK, id('a', 4)].map((client_id) => ({ client_id, product: 'presence', plan: client_id === OAK ? 'presence' : 'agency', status: 'active' })),
  presence_agencies: [[AG, 'Studio', STUDIO], [AG2, 'Elsewhere', OTHER]].map(([aid, name, home_site_id]) => ({ id: aid, name, status: 'active', home_site_id, seat_limit: 12, client_limit: 50, plan: 'agency', branding: {} })),
  presence_agency_members: [...ROLES.map((role, i) => ({ id: id('8', 20 + i), agency_id: AG, email: `${role}@studio.test`, role, status: 'active', user_id: uid(i + 1) })), { id: id('8', 40), agency_id: AG2, email: 'owner@elsewhere.test', role: 'owner', status: 'active', user_id: uid(20) }],
  presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_contacts: [person(ROSA, 'Rosa Lind'), person(ROBIN, 'Robin Helper', { created_at: '2026-12-01T00:00:00Z' }), person(FAY, 'Fay Reed', { client_id: FERN })],
  ...over }); };

// Website rebuild is under way (project P1); Spring booking page is still a proposal and came from the website
const full = (over = {}) => seed({
  presence_deals: [
    deal(1, REBUILD, { stage: 'won', converted_client_id: OAK, converted_site_id: WS, converted_at: '2026-11-05T00:00:00Z', created_project_id: P1, next_step: 'Show the new menu', next_step_at: '2026-12-29' }),
    deal(2, BOOKING, { next_step: 'Send the proposal', next_step_at: '2026-12-22', source_submission_id: id('0', 1) }),
    deal(3, 'Fern shop', { contact_id: FAY, converted_client_id: FERN, next_step: 'Fern only', next_step_at: '2026-12-20' }),
  ],
  presence_projects: [project(P1, 'Oak Bakery website', D1), project(id('5', 7), 'Fern shop', D3, { client_id: FERN })],
  presence_service_links: [link(1, P1, D1)],
  presence_deal_events: [
    call(1, D1, 'Talked about the new menu', '2026-12-10T18:00:00Z'), event(2, D1, 'stage_change', {}, '2026-11-05T18:00:00Z', { from_stage: 'contract', to_stage: 'won' }),
    call(3, D2, 'They want online booking', '2026-12-12T18:00:00Z'), event(4, D2, 'proposal_sent', { title: 'Booking page' }, '2026-12-13T18:00:00Z'),
    call(5, D3, 'Fern’s call', '2026-12-14T18:00:00Z'),
  ],
  presence_deal_tasks: [
    todo(1, 'Collect the photos', '2026-12-30', { deal_id: D1 }), todo(2, 'Price the calendar', '2026-12-20', { deal_id: D2 }), todo(3, 'Send the sitemap', '2026-12-01', { deal_id: D1, status: 'done', completed_at: '2026-12-02T18:00:00Z' }),
    todo(4, 'Send a holiday card', '2026-12-28', { client_id: OAK }), todo(5, 'Fern’s to-do', '2026-12-27', { deal_id: D3 }),
  ],
  presence_invoices: [bill(1, 'Balance', 6000, '2026-12-19', { deal_id: D1, customer_client_id: OAK }), bill(2, 'Deposit', 3000, '2026-12-16', { deal_id: D2 }), bill(3, 'Hosting', 900, '2026-12-31', { customer_client_id: OAK }), bill(4, 'Fern’s', 7700, '2026-12-18', { deal_id: D3, customer_client_id: FERN })],
  presence_form_submissions: [{ id: id('0', 1), site_id: STUDIO, form_kind: 'contact', name: 'Rosa Lind', email: 'rosa@example.com', phone: '', message: 'Can people book a table?', status: 'new', spam: false, created_at: '2026-11-02T18:00:00Z', fields: {} }],
  presence_project_messages: [message(1, P1, 'The photos are up', '2026-12-11T18:00:00Z'), message(2, id('5', 7), 'Fern’s message', '2026-12-11T19:00:00Z')],
  presence_support_requests: [request(1, P1, 'Change our hours', '2026-12-08T18:00:00Z'), request(2, null, 'A question', '2026-12-09T18:00:00Z', { client_id: OAK })],
  presence_support_messages: [{ id: id('7', 11), site_id: STUDIO, request_id: id('7', 1), body: 'Done, have a look', author_kind: 'staff', created_at: '2026-12-08T20:00:00Z', deleted_at: null }],
  presence_project_events: [{ id: id('7', 21), site_id: STUDIO, project_id: P1, kind: 'client_upload', detail: { from: 'client', title: 'menu.pdf', media_id: id('7', 22) }, created_at: '2026-12-07T18:00:00Z' }],
  presence_person_events: [said(1, { contact_id: ROSA }, 'call', 'Met at the market', '2026-12-15T18:00:00Z'), said(2, { client_id: OAK }, 'note', 'Closed on Mondays', '2026-12-16T18:00:00Z'), said(3, { contact_id: ROBIN }, 'call', 'Robin asked for the logo', '2026-12-17T18:00:00Z'), said(4, { contact_id: FAY }, 'call', 'Fay’s own call', '2026-12-17T19:00:00Z')],
  ...over });
const scoped = (q = '') => CRM.handleCrmActivity(rq('/crm/activity?today=2026-12-26' + q), 'jwt-owner', theirs, inside, {}).then(res);
const byId = (q) => CRM.handleCrmActivity(rq('/crm/activity?today=2026-12-26&' + q), 'jwt-owner', site, owner, {}).then(res);
const lines = (r) => (r.data?.items || []).map((i) => [i.body || i.title, i.job || '']);
const jobOf = (r, words) => { const i = (r.data?.items || []).find((x) => (x.title + ' ' + (x.body || '')).includes(words)); return i ? i.job || '' : 'NOT THERE'; };
const next = (r, words) => (r.data?.upcoming || []).find((x) => x.title.includes(words)) || { title: 'NOT THERE' };
const dealHref = (d) => `/pipeline.html?deal=${d}`;

// ═══ 462: every job's lines, whichever job the record is on ═══
full();
let r = await scoped();
const all = lines(r).map(([w]) => w);
ok('both jobs’ calls are in the history, and nobody else’s', ['Talked about the new menu', 'They want online booking'].every((w) => all.includes(w)) && !all.some((w) => /Fern|Fay/.test(w)), all);
ok('each logged call says which job it was on', jobOf(r, 'Talked about the new menu') === REBUILD && jobOf(r, 'They want online booking') === BOOKING, lines(r));
ok('…so does what happened on a job, and its line opens that job', jobOf(r, 'Proposal sent') === BOOKING && jobOf(r, 'Won') === REBUILD && (r.data?.items || []).filter((i) => i.kind === 'deal_event').every((i) => i.href === dealHref(i.job === REBUILD ? D1 : D2)), (r.data?.items || []).filter((i) => i.kind === 'deal_event'));
ok('…a to-do that was done', jobOf(r, 'Send the sitemap') === REBUILD && (r.data?.items || []).find((i) => i.kind === 'task')?.href === dealHref(D1), lines(r));
ok('…a message, a request, its answer and a file they sent on that job’s project', ['The photos are up', 'Change our hours', 'Done, have a look', 'menu.pdf'].every((w) => jobOf(r, w) === REBUILD), lines(r));
ok('…and the website message a job began with', jobOf(r, 'Can people book a table?') === BOOKING, lines(r));
ok('what belongs to no job has no name beside it', ['A question', 'Met at the market', 'Closed on Mondays'].every((w) => jobOf(r, w) === ''), lines(r));
ok('it says which job the record is on', r.data?.deal_id === D1, r.data?.deal_id);

// what is coming up, from every job
ok('both jobs’ open to-dos are coming up, each with its job and its own way there', next(r, 'Collect the photos').job === REBUILD && next(r, 'Collect the photos').href === dealHref(D1) && next(r, 'Price the calendar').job === BOOKING && next(r, 'Price the calendar').href === dealHref(D2), r.data?.upcoming);
ok('…both next steps', next(r, 'Show the new menu').job === REBUILD && next(r, 'Send the proposal').job === BOOKING && next(r, 'Send the proposal').href === dealHref(D2) && next(r, 'Send the proposal').overdue === true, r.data?.upcoming);
ok('…both late invoices', next(r, 'Balance').job === REBUILD && next(r, 'Balance').overdue === true && next(r, 'Deposit').job === BOOKING && next(r, 'Deposit').href === dealHref(D2), r.data?.upcoming);
ok('…their own to-do and an invoice on no job, with no job’s name and no way to a job they aren’t on', ['Send a holiday card', 'Hosting'].every((w) => next(r, w).title !== 'NOT THERE' && !next(r, w).job && !next(r, w).href), r.data?.upcoming);
ok('…and nothing of another customer’s', !(r.data?.upcoming || []).some((u) => /Fern/.test(u.title)) && (r.data?.upcoming || []).length === 8, r.data?.upcoming);

// ═══ 461: the same answer, however the page asks ═══
const answer = (x) => ({ items: x.data?.items, upcoming: x.data?.upcoming, reply_to: x.data?.reply_to, reply_support_to: x.data?.reply_support_to });
const first = answer(r), ids = `&project=${P1}&client_id=${OAK}&contact=${ROSA}`;
for (const [how, q, on] of [['naming the job the page picked', `${ids}&deal=${D1}`, D1], ['naming the other job', `${ids}&deal=${D2}`, D2], ['naming a job alone', `&deal=${D2}`, D2], ['naming the project', `&project=${P1}`, D1], ['naming their person', `&contact=${ROSA}`, D1]]) {
  const x = await scoped(q);
  ok(`${how}, the answer is the one the page opened with`, same(answer(x), first), [lines(x), x.data?.upcoming?.map((u) => u.title)]);
  ok('…on that job', x.data?.deal_id === on, x.data?.deal_id);
}
// a customer opened by their own address and not by their website: the same, but for what the website itself did
const own = answer(await byId('client_id=' + OAK));
ok('a customer opened by their own address has the same history', same(own, first), [own.items?.length, first.items?.length]);
for (const q of [`client_id=${OAK}&deal=${D2}&contact=${ROSA}&project=${P1}`, `client_id=${OAK}&deal=${D1}`]) ok('…and keeps it after a save', same(answer(await byId(q)), own), q);

// what was kept for one of their people alone is the customer's history too: that person's own address opens this record
ok('a call logged for one of their people is there from the start', all.includes('Met at the market') && all.includes('Robin asked for the logo'), all);
full({ presence_contacts: [person(ROSA, 'Rosa Lind', { client_id: null }), person(ROBIN, 'Robin Helper', { deleted_at: '2026-12-20T00:00:00Z' }), person(FAY, 'Fay Reed', { client_id: FERN })], presence_deals: [deal(1, REBUILD, { stage: 'won', converted_client_id: OAK }), deal(2, BOOKING, { converted_client_id: OAK, contact_id: FAY })] });
r = await scoped();
ok('…also when they are only on a job of the customer’s; one who was deleted, or is another customer’s person, isn’t', lines(r).some(([w]) => w === 'Met at the market') && !lines(r).some(([w]) => /Robin|Fay/.test(w)), lines(r));
ok('…and naming her changes nothing', same(answer(await scoped(`&contact=${ROSA}&deal=${D1}`)), answer(r)));

// ═══ one job: as it was, with no names ═══
full(); db.tables.presence_deals = db.tables.presence_deals.filter((d) => d.id !== D2);
r = await scoped();
ok('a customer with one job sees no job’s name', lines(r).length > 8 && !JSON.stringify(r.data).includes('"job"'), lines(r));
full(); db.tables.presence_deals.find((d) => d.id === D2).deleted_at = '2026-12-20T00:00:00Z'; r = await scoped();
ok('…nor one whose other job is in the Trash, and its lines are gone', !JSON.stringify(r.data).includes('"job"') && !lines(r).some(([w]) => w === 'They want online booking') && next(r, 'Price the calendar').title === 'NOT THERE', lines(r));

// ═══ the Pipeline's preview and a deal of nobody's customer: that one deal, as before ═══
full(); r = await byId('deal=' + D2);
ok('the Pipeline’s preview asks for one deal and gets that one', same([...new Set(lines(r).map(([w]) => w))].sort(), ['Can people book a table?', 'Proposal sent', 'They want online booking'].sort()), lines(r));
ok('…with no names, and only its own coming up', !JSON.stringify(r.data).includes('"job"') && same((r.data?.upcoming || []).map((u) => u.title).sort(), ['Next step — Send the proposal', 'Price the calendar', 'Unpaid invoice — Deposit ($30)'].sort()), r.data?.upcoming);

// ═══ two jobs with the same name: the day each was started tells them apart ═══
const twins = (over = {}) => { full(over); const d = db.tables.presence_deals; d[0].title = 'Rosa Lind — project'; d[1].title = 'rosa lind — project '; d[1].created_at = '2026-11-03T03:30:00Z'; };
twins(); r = await scoped();
ok('two jobs with one name each say the day they were started, on the studio’s clock', jobOf(r, 'Talked about the new menu') === 'Rosa Lind — project (Nov 1, 2026)' && jobOf(r, 'They want online booking') === 'rosa lind — project (Nov 2, 2026)', lines(r));
twins({ presence_locations: [{ id: id('0', 9), site_id: STUDIO, timezone: 'Europe/London', created_at: '2026-01-01T00:00:00Z' }] }); r = await scoped();
ok('…the studio’s own, wherever it is', jobOf(r, 'They want online booking') === 'rosa lind — project (Nov 3, 2026)', lines(r));
twins(); db.fail.add('presence_locations'); r = await scoped(); db.fail.clear();
ok('…and still told apart when that can’t be read', r.status === 200 && jobOf(r, 'Talked about the new menu') === 'Rosa Lind — project (Nov 1, 2026)', lines(r));
full(); db.tables.presence_deals[1].title = ' '; r = await scoped();
ok('a job with no name is called Deal', jobOf(r, 'They want online booking') === 'Deal' && jobOf(r, 'Talked about the new menu') === REBUILD, lines(r));

// the record's own list of their deals goes by the same names
const record = () => CRM.handleCrmRecord(rq('/crm/record'), 'jwt-owner', theirs, inside, {}).then(res);
twins(); let rec = await record();
ok('the record lists the jobs by the same names, and keeps each title as it is', same((rec.data?.related_deals || []).map((d) => [d.id, d.name]).sort(), [[D1, 'Rosa Lind — project (Nov 1, 2026)'], [D2, 'rosa lind — project (Nov 2, 2026)']]) && rec.data.related_deals.find((d) => d.id === D1).title === 'Rosa Lind — project', rec.data?.related_deals);
full(); rec = await record();
ok('…plain when no two are alike', same((rec.data?.related_deals || []).map((d) => d.name || d.title).sort(), [BOOKING, REBUILD]), rec.data?.related_deals);

// ═══ work that never was a deal is a job too ═══
full({ presence_projects: [project(P1, 'Oak Bakery website', null), project(P2, 'Old shop', null, { deleted_at: '2026-12-01T00:00:00Z' })], presence_service_links: [link(1, P1, null)], presence_deals: [deal(2, BOOKING)], presence_project_messages: [message(1, P1, 'The photos are up', '2026-12-11T18:00:00Z')] });
r = await scoped();
ok('a project made without a deal goes by its own name, beside the one deal', jobOf(r, 'The photos are up') === 'Oak Bakery website' && jobOf(r, 'They want online booking') === BOOKING, lines(r));
full({ presence_projects: [project(P1, 'Oak Bakery website', null), project(P2, 'Old shop', null, { deleted_at: '2026-12-01T00:00:00Z' })], presence_service_links: [link(1, P1, null)], presence_deals: [] }); r = await scoped();
ok('…with nothing else going on, no name', lines(r).some(([w]) => w === 'The photos are up') && !JSON.stringify(r.data).includes('"job"'), lines(r));

// ═══ /crm/messages, which the pages fall back on ═══
full(); r = await CRM.handleCrmMessages(rq('/crm/messages?client_id=' + OAK), 'jwt-owner', site, owner, {}).then(res);
const talk = (w) => (r.data?.items || []).find((i) => String(i.body).includes(w));
ok('the plain conversation has every job’s calls and names them too', talk('Talked about the new menu')?.job === REBUILD && talk('They want online booking')?.job === BOOKING && talk('The photos are up')?.job === REBUILD, r.data?.items?.map((i) => [i.body, i.job]));

// ═══ what can't be read is never "nothing" ═══
for (const t of ['presence_contacts', 'presence_deals']) for (const q of ['', `&deal=${D1}`]) { full(); db.fail.add(t); r = await scoped(q); db.fail.clear(); ok(`${t} unread${q ? ', a job named' : ''}: it couldn’t load, never one job alone`, r.status === 502, [r.status, lines(r)]); }

// one part of the history that can't be read is left out, and the page is told: "0 lines" was a call list that couldn't load
full(); r = await scoped(); const whole = lines(r).length;
ok('everything read: nothing is said to be missing', r.status === 200 && !('partial' in r.data), r.data?.partial);
for (const t of ['presence_deal_events', 'presence_deal_tasks', 'presence_invoices', 'presence_person_events', 'presence_project_messages', 'presence_support_requests', 'presence_support_messages', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_project_events', 'presence_projects', 'clients']) {
  full(); db.fail.add(t); r = await scoped(); db.fail.clear();
  ok(`${t} unread: the rest is there, and it says some is missing`, r.status === 200 && r.data?.partial === true && lines(r).length > 0 && lines(r).length <= whole, [r.status, r.data?.partial, lines(r).length]);
}
// …what happened on their website and the studio's own notes on them, too
const onSite = { presence_relationship_notes: [{ id: id('9', 1), site_id: WS, audience: 'internal', body: 'Rosa decides', author: 'owner@studio.test', author_kind: 'staff', pinned: false, created_at: '2026-12-18T18:00:00Z', updated_at: '2026-12-18T18:00:00Z', deleted_at: null }] };
full(onSite); r = await scoped(); ok('the studio’s own note on them is in the history', all.length + 1 === lines(r).length && lines(r).some(([w]) => w.includes('Rosa decides')) && !('partial' in r.data), [r.data?.partial, lines(r)]);
for (const t of ['presence_relationship_notes', 'presence_publishes', 'presence_change_events', 'presence_connection_events', 'presence_moments', 'presence_infra_plans', 'presence_connection_writes']) {
  full(onSite); db.fail.add(t); r = await scoped(); db.fail.clear(); ok(`${t} unread: it says some is missing`, r.status === 200 && r.data?.partial === true && lines(r).length >= all.length, [r.status, r.data?.partial]);
}
// …and what the address alone names: a project whose customer, or a deal, can't be read is "couldn't load", never an empty history
for (const [how, q, t] of [['a project', `project=${P1}`, 'presence_service_links'], ['a deal', `deal=${D2}`, 'presence_deals']]) {
  full(); r = await byId(q); const had = lines(r).length; db.fail.add(t); r = await byId(q); db.fail.clear();
  ok(`${how} named alone, and whose it is can’t be read: it couldn’t load`, had > 0 && r.status === 502, [had, r.status, lines(r).length]);
}
// which of their projects the client can open can't be read: nothing says an answer goes to this one
full({ presence_projects: [project(P1, 'Oak Bakery website', D1, { client_visible: false })] }); r = await scoped(); const hidden = r.data?.reply_to;
db.fail.add('presence_projects'); r = await scoped(); db.fail.clear();
ok('whether the client can open their project can’t be read: there is no box to answer in, and it says some is missing', hidden === null && r.data?.reply_to === null && r.data?.partial === true, [hidden, r.data?.reply_to]);
full(); r = await CRM.handleCrmActivity(rq(`/crm/activity?today=2026-12-26&deal=${D1}`), 'jwt-owner', site, owner, {}).then(res);
ok('…and a deal’s own record says nothing is missing either, when nothing is', r.status === 200 && !('partial' in r.data), r.data?.partial);

// ═══ one job has one name, at the top of the page and beside its lines ═══
full({ presence_projects: [project(P1, 'Oak Bakery website', D1), project(P2, REBUILD, null, { created_at: '2026-09-30T18:00:00Z' })], presence_service_links: [link(1, P1, D1), link(2, P2, null)],
  presence_project_messages: [message(1, P1, 'The photos are up', '2026-12-11T18:00:00Z'), message(2, P2, 'An old question', '2026-10-02T18:00:00Z')] });
r = await scoped(); rec = await record(); const called = (rec.data?.related_deals || []).find((d) => d.id === D1)?.name;
ok('a project that never was a deal has the name of one: the page and its lines call the deal the same', called === jobOf(r, 'The photos are up') && /^Website rebuild \(Nov \d+, 2026\)$/.test(called) && jobOf(r, 'An old question') === 'Website rebuild (Sep 30, 2026)', [called, lines(r)]);
ok('…and the projects it lists are the same as before', same((rec.data?.related_projects || []).map((p) => p.name).sort(), ['Oak Bakery website', REBUILD]), rec.data?.related_projects);

// ═══ who may see it: exactly who can open the deal itself ═══
const queue = []; let wake = null;
Deno.listen = () => { let one = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (one) { one = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((go) => { if (queue.length) go(queue.shift()); else wake = go; }), close() {} });
await import(`${P}/index.ts`);
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (x) => { resolve(await x); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const ask = (jwt, path, at) => send(new Request(`http://stub.local/functions/v1/presence${path}`, { headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt, ...(at ? { 'x-dds-scope-site': at } : {}) } })).then(res);
full({ presence_deals: [...[1, 2].map((n) => deal(n, [REBUILD, BOOKING][n - 1], { converted_client_id: OAK, converted_site_id: WS })), deal(3, 'Fern shop', { contact_id: FAY }), { ...deal(4, 'Work for another studio', { converted_client_id: OAK }), site_id: OTHER }],
  presence_deal_events: [call(1, D1, 'Talked about the new menu', '2026-12-10T18:00:00Z'), call(3, D2, 'They want online booking', '2026-12-12T18:00:00Z'), { ...call(6, id('e', 4), 'Another studio’s call', '2026-12-13T18:00:00Z'), site_id: OTHER }] });
const reach = {};
for (const role of ROLES) {
  const [act, one, two] = await Promise.all([ask('jwt-' + role, '/crm/activity?today=2026-12-26', WS), ask('jwt-' + role, '/sales/deals/' + D1), ask('jwt-' + role, '/sales/deals/' + D2)]);
  const has = lines(act).filter(([w]) => ['Talked about the new menu', 'They want online booking'].includes(w)).length;
  reach[role] = [act.status, has, one.status, two.status];
}
const FULL = ['owner', 'admin', 'account_manager'];
ok('an owner, an admin and an account manager see both jobs, as each deal opens for them', FULL.every((x) => same(reach[x], [200, 2, 200, 200])), reach);
ok('…and a teammate who can’t open the deals sees no line of them', ROLES.filter((x) => !FULL.includes(x)).every((x) => reach[x][0] !== 200 && reach[x][1] === 0 && reach[x][2] !== 200 && reach[x][3] !== 200), reach);
r = await ask('jwt-owner', '/crm/activity?today=2026-12-26', WS);
ok('another studio’s work for the same customer is never in it, and doesn’t count as a job', !lines(r).some(([w]) => /Another studio/.test(w)) && same([...new Set(lines(r).map(([, j]) => j))].filter(Boolean).sort(), [BOOKING, REBUILD]), lines(r));
r = await ask('jwt-elsewhere', `/crm/activity?today=2026-12-26&client_id=${OAK}&deal=${D1}`);
ok('…and that studio sees its own work for them and none of this one’s', !lines(r).some(([w]) => ['Talked about the new menu', 'They want online booking'].includes(w)), [r.status, lines(r)]);
r = await ask('jwt-rosa', '/crm/activity?today=2026-12-26');
ok('…and the customer’s own sign-in gets none of it', r.status === 403 && !r.data, r);

console.log(`\n════ EVERY JOB ON THE RECORD (sales 461, 462): ${pass}/${pass + fail} PASSED ════`);
Deno.exit(fail ? 1 : 0);
