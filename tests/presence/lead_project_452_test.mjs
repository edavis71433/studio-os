// ── Sales 452: which of a customer's projects stands for them ────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/lead_project_452_test.mjs
// Oak Bakery has two jobs. The first is under way; the second, made later, was put away. Customers said "Archived" and
// counted them under Done, "Mark as" would have changed the put-away project, their record's Project tab opened on it, and
// an answer from the record went to its messages. One rule now (lib/lead_project.ts): one under way, then one on hold, then
// a finished one, and one put away last; the newest of those. Every name is made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-452'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-26T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), FERN = id('c', 2), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1), ROSA = id('d', 1), ROBIN = id('d', 2);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO } });
const P = '../../supabase/functions/presence';
const [CRM, D, C] = await Promise.all(['crm', 'client_delivery', 'customers'].map((f) => import(`${P}/routes/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 500)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const theirs = { id: WS, client_id: OAK, status: 'live', edition: 'presence' }, inside = { ...owner, scope: { site_id: WS } };
const rq = (path) => new Request('https://fn.test/functions/v1/presence' + path, { headers: { 'x-dds-user-jwt': 'jwt-o' } });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

// job n: its deal e·n, its project 5·n and the link between them, each made n days into November
const proj = (n, state, o) => ({ id: id('5', n), site_id: STUDIO, client_id: OAK, deal_id: id('e', n), name: 'Work ' + n, status: state, client_visible: true, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, ...o });
const link = (n, o) => ({ id: id('6', n), agency_site_id: STUDIO, project_id: id('5', n), customer_client_id: OAK, customer_site_id: WS, deal_id: id('e', n), status: 'active', created_at: `2026-11-0${n}T00:00:00Z`, ...o });
const deal = (n, o) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, stage: 'won', contact_id: ROSA, converted_client_id: OAK, converted_site_id: WS, created_project_id: id('5', n), expected_value_cents: 10000 * n, next_step: null, next_step_at: null, source_submission_id: null, retainer: null, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, updated_at: `2026-12-0${n}T00:00:00Z`, ...o });
const person = (pid, name, o) => ({ id: pid, site_id: STUDIO, name, email: name.split(' ')[0].toLowerCase() + '@example.com', phone: '', company: '', client_id: OAK, tags: [], deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', ...o });
const EMPTY = ['presence_deal_tasks', 'presence_person_events', 'presence_deal_events', 'presence_support_requests', 'presence_support_messages', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_broadcasts', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_invoices', 'presence_recurring_invoices', 'presence_settings', 'presence_identity', 'presence_customer_endings', 'presence_sales_templates', 'presence_publishes', 'presence_approvals', 'presence_moments', 'presence_monitor_connections', 'presence_portal_invites', 'presence_customer_agency'];
/** Two jobs, the second one newer: `states` are their projects' */
const seed = (states = ['active', 'archived'], over = {}) => { db.fail.clear(); db.reset({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ ...site }, { ...theirs }, { id: OTHER, client_id: id('a', 4), status: 'live', edition: 'presence' }],
  clients: [{ id: OAK, name: 'Oak Bakery', email: 'rosa@example.com', deleted_at: null }, { id: FERN, name: 'Fern Studio', email: '', deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', deleted_at: null }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_contacts: [person(ROSA, 'Rosa Lind')],
  presence_projects: states.map((s, i) => proj(i + 1, s)), presence_service_links: states.map((_, i) => link(i + 1)), presence_deals: states.map((_, i) => deal(i + 1)),
  ...over }); };
const row = async (who = OAK) => { const r = await D.handleStudioCustomers(rq('/studio/customers'), 'jwt-o', site, owner, {}).then(res); return (r.data || []).find((c) => c.client_id === who) || r; };
const scoped = (q = '') => CRM.handleCrmRecord(rq('/crm/record' + q), 'jwt-o', theirs, inside, {}).then(res);
const record = (q) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res);
const jobOf = (r) => [r.data?.identity?.project_id, r.data?.identity?.deal_id];
const of = (n) => [id('5', n), id('e', n)];
const activity = (q = '', at = theirs, who = inside) => CRM.handleCrmActivity(rq('/crm/activity?today=2026-12-26' + q), 'jwt-o', at, who, {}).then(res);

// ═══ the one that was reported: the newer job put away ═══
seed();
let r = await row();
ok('Customers says what is under way: Active, that project’s name, and still two of them', r.status === 'active' && r.project_name === 'Work 1' && r.project_count === 2, r);
ok('…so “Mark as” changes that project, never the one put away', r.project_id === id('5', 1), r.project_id);
r = await scoped();
ok('their record opens on it, and on its own deal', same(jobOf(r), of(1)), r.data?.identity);
ok('…and still lists both', same((r.data?.related_projects || []).map((p) => p.status), ['archived', 'active']), r.data?.related_projects);
r = await record('client_id=' + OAK);
ok('…the same when it is opened by the customer and not by their website', same(jobOf(r), of(1)), r.data?.identity);
r = await activity();
ok('an answer from the record goes to that project’s messages', r.data?.project_id === id('5', 1) && r.data?.reply_to === `/projects/${id('5', 1)}/messages`, [r.data?.project_id, r.data?.reply_to]);
r = await CRM.handleCrmProfile('jwt-o', theirs, inside, {}).then(res);
ok('…and the way from their website to the project is that one too', r.data?.context?.project_id === id('5', 1), r.data?.context);

// ═══ a link that names one job is about that job ═══
r = await record('project=' + id('5', 2));
ok('a link to the project put away opens that one', same(jobOf(r), of(2)), r.data?.identity);
r = await record('deal=' + id('e', 2));
ok('…and so does a link to its deal', same(jobOf(r), of(2)), r.data?.identity);
r = await scoped('?deal=' + id('e', 2));
ok('…inside their website as well', same(jobOf(r), of(2)), r.data?.identity);
r = await scoped(`?deal=${id('e', 2)}&project=${id('5', 2)}`);
ok('…and with both named', same(jobOf(r), of(2)), r.data?.identity);

// ═══ opened by a person of theirs: that person's own job, and another only when it was put away ═══
const withRobin = (states, own) => seed(states, { presence_contacts: [person(ROSA, 'Rosa Lind'), person(ROBIN, 'Robin Helper', { created_at: '2026-12-01T00:00:00Z' })], presence_deals: states.map((_, i) => deal(i + 1, i + 1 === own ? { contact_id: ROBIN } : {})) });
withRobin(['active', 'complete'], 2); r = await record('contact=' + ROBIN);
ok('a person’s record opens on their own job, a finished one too', same(jobOf(r), of(2)), r.data?.identity);
withRobin(['active', 'archived'], 2); r = await record('contact=' + ROBIN);
ok('…put away, the project shown is the one under way', r.data?.identity?.project_id === id('5', 1), r.data?.identity);

withRobin(['archived', 'archived'], 1); r = await record('contact=' + ROBIN);
ok('…every one put away: their own', same(jobOf(r), of(1)), r.data?.identity);
withRobin(['active', 'complete'], 2); db.tables.presence_projects[1].deleted_at = '2026-12-02T00:00:00Z'; r = await record('contact=' + ROBIN);
ok('…deleted: the one that is still there', r.data?.identity?.project_id === id('5', 1), r.data?.identity);
withRobin(['active', 'active'], 2); r = await record('contact=' + ROSA);
ok('…and the other person’s record on theirs', same(jobOf(r), of(1)), r.data?.identity);
// the page goes on to their website's address (one hop), so the answer says who that address has to name (sales item 453)
withRobin(['active', 'complete'], 2); r = await record('contact=' + ROBIN);
ok('a link to somebody who isn’t the main contact: the address the page goes on to names them', same(r.data?.canonical, { key: 'client', value: WS, contact: ROBIN }), r.data?.canonical);
r = await scoped('?contact=' + ROBIN);
ok('…and there it is their record still, on their own job', r.data?.identity?.contact_id === ROBIN && r.data?.header?.person === 'Robin Helper' && same(jobOf(r), of(2)), [r.data?.identity, r.data?.header]);
r = await record('contact=' + ROSA);
ok('…a link to the main contact is the customer’s own record', same(r.data?.canonical, { key: 'client', value: WS }), r.data?.canonical);
seed(['active', 'complete']); r = await scoped('?contact=' + ROSA);
ok('…which opens on what is under way, whichever of their jobs changed last', same(jobOf(r), of(1)), r.data?.identity);
seed(['active', 'complete'], { presence_contacts: [person(ROSA, 'Rosa Lind'), person(ROBIN, 'Robin Helper', { created_at: '2026-12-01T00:00:00Z' })] }); r = await scoped('?contact=' + ROBIN);
ok('…somebody with no job of their own: the customer’s, under their name', r.data?.header?.person === 'Robin Helper' && same(jobOf(r), of(1)), [r.data?.identity, r.data?.header]);
withRobin(['active', 'complete'], 2); r = await scoped(`?contact=${ROBIN}&deal=${id('e', 1)}`);
ok('…and a job named with them stays that job', r.data?.identity?.contact_id === ROBIN && same(jobOf(r), of(1)), r.data?.identity);

// ═══ every pair, both ways round: the list, the record, the path and the answer agree ═══
const ORDER = ['active', 'on_hold', 'complete', 'archived'], wrong = [];
for (const older of ORDER) for (const newer of ORDER) {
  seed([older, newer]);
  const want = ORDER.indexOf(older) < ORDER.indexOf(newer) ? 1 : 2, list = await row(), rec = jobOf(await scoped()), byId = jobOf(await record('client_id=' + OAK)), act = await activity(), path = await C.customerProject(STUDIO, OAK);
  const got = [list.project_id, rec[0], byId[0], act.data?.project_id, path?.id];
  if (!got.every((x) => x === id('5', want)) || list.status !== [older, newer][want - 1]) wrong.push([older, newer, got.map((x) => String(x).slice(-1)), list.status]);
}
ok('one under way, then one on hold, then a finished one, one put away last; of two alike the newer: all sixteen pairs', !wrong.length, wrong);

// ═══ what isn't there, isn't theirs or can't be read ═══
seed(['archived', 'archived']); r = await row();
ok('both put away: Archived, the newer one', r.status === 'archived' && r.project_id === id('5', 2), r);
seed(['complete', 'active'], { presence_projects: [proj(1, 'complete'), proj(2, 'active', { deleted_at: '2026-12-02T00:00:00Z' })] }); r = await row();
ok('a deleted one never stands for them', r.status === 'complete' && r.project_id === id('5', 1) && r.project_count === 1 && same(jobOf(await scoped())[0], id('5', 1)), r);
seed(['active', 'archived'], { presence_deals: [deal(1, { deleted_at: '2026-12-02T00:00:00Z' }), deal(2)] }); r = await scoped();
ok('its deal was deleted: the project stays, the Deal tab opens on a deal that is still there', same(jobOf(r), [id('5', 1), id('e', 2)]) && same(jobOf(await record('client_id=' + OAK)), [id('5', 1), id('e', 2)]), r.data?.identity);
seed(['active'], { presence_projects: [proj(1, 'active', { deleted_at: '2026-12-02T00:00:00Z' })] }); r = await row();
ok('none left: still on the list, with no project', r.project_id === null && r.project_name === '' && r.project_count === 0 && (await scoped()).data?.identity?.project_id === null, r);
seed(['archived'], { presence_projects: [proj(1, 'archived'), { ...proj(3, 'active'), site_id: OTHER }], presence_service_links: [link(1), link(3, { agency_site_id: OTHER })] }); r = await row();
ok('another studio’s work for them is never named', r.status === 'archived' && r.project_id === id('5', 1) && jobOf(await scoped())[0] === id('5', 1) && jobOf(await record('client_id=' + OAK))[0] === id('5', 1), r);
seed(['active', 'archived'], { presence_projects: [proj(1, 'active', { client_visible: false }), proj(2, 'archived')] }); r = await activity();
ok('the one under way is hidden from them: the record shows it, an answer goes to one they can open', jobOf(await scoped())[0] === id('5', 1) && r.data?.reply_to === `/projects/${id('5', 2)}/messages`, r.data?.reply_to);
seed(); db.fail.add('presence_projects'); r = await row(); const rec = await scoped(), act = await activity(); db.fail.clear();
ok('the projects can’t be read: nobody is called Archived, and the way to their work stays', r.status !== 'archived' && !!r.project_id && !!rec.data?.identity?.project_id, [r, rec.data?.identity]);
ok('…and an answer waits until it’s known which one they can open: the record says some of it is missing', act.data?.reply_to === null && act.data?.partial === true, [act.data?.reply_to, act.data?.partial]);
seed(['active', 'archived'], { presence_service_links: [link(1), link(2), link(4, { customer_client_id: FERN, customer_site_id: null, deal_id: null })], presence_projects: [proj(1, 'active'), proj(2, 'archived'), proj(4, 'archived', { client_id: FERN, deal_id: null, name: 'Fern' })] });
ok('…and each customer has their own answer', (await row(FERN)).status === 'archived' && (await row()).status === 'active', await row(FERN));

console.log(`\n════ WHICH PROJECT STANDS FOR THEM (sales 452): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
