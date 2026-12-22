// ── The last places that worked out a day on London's clock (builder item 735, sales item 345) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/london_days_735_test.mjs
// From 4 PM in Burbank it is already tomorrow in London, and each of these cut "today", or the day of a moment, from
// London's clock. Seen live on the evening of Dec 21 2026: a client's to-do due that day read "Overdue"; Customers said
// "Ended Dec 21" on the last day itself; the Website health PDF was dated Dec 22; Analytics called an invoice due that day
// a day late. The real routes are run at 10:05 PM Pacific on Dec 21, and again at five past midnight, for a studio in
// Burbank and, where it matters, one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('APPROVAL_SECRET', 'days-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
const U = (n, k = '0') => `${k.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STUDIO = U(1), THEIRS = U(2), CLIENT = U(3), OWN_CLIENT = U(4), PROJECT = U(5), TASK = U(6), AGENCY = U(7), DEAL = U(8), INV = U(9), IDEA = U(10);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: 'u-owner', email: 'studio@example.com' } }, ownSite: { 'jwt-owner': STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const inner = globalThis.fetch;
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
let mails = [];
globalThis.fetch = async (u, i = {}) => {
  const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('api.resend.com')) { mails.push(JSON.parse(i.body)); return js({ id: 'm' + mails.length }); }
  if (url.includes('/rpc/rate_hit')) return js(true);
  // the ideas still open, or put off until a day that has come: one condition inside another, answered here from the same rows
  const due = /or=\(status\.eq\.open,and\(status\.eq\.deferred,deferred_until\.lte\.(\d{4}-\d\d-\d\d)\)\)/.exec(decodeURIComponent(url));
  if (due) return js((db.tables.presence_growth_opportunities || []).filter((r) => r.status === 'open' || (r.status === 'deferred' && r.deferred_until <= due[1])));
  return inner(u, i);
};
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const at = async (iso, fn) => { const back = pinClock(iso); try { return await quiet(fn); } finally { back(); } };
const body = async (r) => (r ? await r.json().catch(() => null) : null);

const LA = 'America/Los_Angeles', NY = 'America/New_York';
const EVENING = '2026-12-22T06:05:00Z';      // 10:05 PM on Monday Dec 21 in Burbank; 1:05 AM on Dec 22 in New York and past it in London
const NEXT_DAY = '2026-12-22T08:05:00Z';     // 12:05 AM on Dec 22 in Burbank
const AFTERNOON = '2026-12-21T22:10:00+00:00', SIX_PM = '2026-12-22T02:00:00+00:00';   // 2:10 PM and 6 PM on Dec 21 in Burbank

const where = (site, tz) => (tz ? [{ id: `loc-${site}`, site_id: site, timezone: tz, created_at: '2026-01-01T00:00:00+00:00' }] : []);
const seed = (extra = {}, tz = LA) => { mails = []; db.reset({
  presence_sites: [
    { id: STUDIO, client_id: OWN_CLIENT, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: null },
    { id: THEIRS, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: '2026-10-01T18:00:00+00:00' }],
  presence_locations: [...where(STUDIO, tz), ...where(THEIRS, tz)],
  clients: [{ id: CLIENT, name: 'Juniper Florist', email: 'owner@example.com' }, { id: OWN_CLIENT, name: 'North Light Studio', email: 'studio@example.com' }],
  presence_identity: [{ id: 'i1', site_id: THEIRS, business_name: 'Juniper Florist' }, { id: 'i2', site_id: STUDIO, business_name: 'North Light Studio', email: 'studio@example.com' }],
  presence_service_links: [{ id: U(20), agency_site_id: STUDIO, customer_client_id: CLIENT, customer_site_id: THEIRS, project_id: PROJECT, status: 'active', created_at: '2026-09-01T00:00:00+00:00' }],
  presence_projects: [{ id: PROJECT, site_id: STUDIO, name: 'Website', status: 'active', client_visible: true, deleted_at: null }],
  presence_agencies: [{ id: AGENCY, name: 'North Light Studio', status: 'active', owner_user_id: 'u-owner' }],
  presence_agency_clients: [{ site_id: THEIRS, agency_id: AGENCY, status: 'active' }],
  presence_agency_members: [{ id: U(21), agency_id: AGENCY, user_id: 'u-owner', email: 'studio@example.com', role: 'owner', status: 'active' }],
  ...extra,
}); };
const site = (id) => ({ ...db.tables.presence_sites.find((s) => s.id === id) });
const OWNER = { kind: 'client', userId: 'u-owner', email: 'studio@example.com', jwt: 'jwt-owner' }, THEM = { kind: 'client', userId: 'u-them', email: 'owner@example.com' };
const MEMBER = { agency_id: AGENCY, member_id: U(21), user_id: 'u-owner', email: 'studio@example.com', role: 'owner', agency_name: 'North Light Studio' };

// ═══ a client's page: a to-do and an invoice on their last day ═══
const CD = await import(`${P}/routes/client_delivery.ts`);
{
  const todo = { id: TASK, project_id: PROJECT, site_id: STUDIO, title: 'Send your logo', status: 'todo', client_action_required: true, client_visible: true, due_date: '2026-12-21', sort_order: 1, deleted_at: null };
  const bundle = async (iso, tz) => { seed({ presence_tasks: [todo] }, tz); return at(iso, async () => ({
    late: (await body(await CD.handleClientProject(new Request('https://fn.test/x'), site(THEIRS), THEM, PROJECT, {})))?.data?.tasks?.[0]?.derived?.overdue,
    counted: (await body(await CD.handleClientReport(new Request('https://fn.test/x'), site(THEIRS), THEM, PROJECT, {})))?.data?.summary?.overdue_tasks })); };
  const eve = await bundle(EVENING, LA), next = await bundle(NEXT_DAY, LA), ny = await bundle(EVENING, NY), none = await bundle(EVENING, '');
  ok('a to-do due Dec 21 isn’t late at 10:05 PM that day, in the project or in its report', eve.late === false && eve.counted === 0, eve);
  ok('…it is once the day is over', next.late === true && next.counted === 1, next);
  ok('…and for a studio in New York, where it is already the 22nd', ny.late === true && ny.counted === 1, ny);
  ok('a studio with no time zone on file: Pacific', none.late === false && none.counted === 0, none);

  const invoice = { id: INV, site_id: STUDIO, customer_client_id: CLIENT, number: 12, title: 'Logo', amount_cents: 10000, status: 'open', due_date: '2026-12-21', first_sent_at: '2026-12-10T18:00:00+00:00', stripe_url: 'https://pay.example/x', created_at: '2026-12-10T18:00:00+00:00', deleted_at: null };
  const bill = async (iso, tz) => { seed({ presence_invoices: [invoice] }, tz); const d = (await at(iso, async () => body(await CD.handleClientBilling(new Request('https://fn.test/x'), site(THEIRS), THEM, {}))))?.data; return { state: d?.invoices?.[0]?.state, overdue: d?.summary?.overdue_count, open: d?.summary?.open_count, pay: d?.invoices?.[0]?.pay_url }; };
  const e = await bill(EVENING, LA), n = await bill(NEXT_DAY, LA), y = await bill(EVENING, NY);
  ok('an invoice due Dec 21 is still to come at 10:05 PM that day, and can be paid', e.state === 'upcoming' && e.overdue === 0 && e.open === 1 && !!e.pay, e);
  ok('…overdue once the day is over, and in New York by then', n.state === 'overdue' && n.overdue === 1 && !!n.pay && y.state === 'overdue', [n, y]);
}

// ═══ a customer who is leaving: their last day, and the day their portal closes ═══
const CU = await import(`${P}/routes/customers.ts`);
const CE = await import(`${P}/routes/customer_ending.ts`);
{
  const ending = { id: U(30), studio_site_id: STUDIO, client_id: CLIENT, last_day: '2026-12-21', portal_until: '2026-12-21', steps: {}, started_at: '2026-12-01T18:00:00+00:00', started_by: 'studio@example.com', done_at: null, stopped_at: null };
  const list = async (iso, tz) => { seed({ presence_customer_endings: [ending] }, tz); return at(iso, async () => (await body(await CD.handleStudioCustomers(new Request('https://fn.test/x'), 'jwt-owner', site(STUDIO), OWNER, {})))?.data?.find?.((r) => r.client_id === CLIENT)?.ending?.words); };
  const eve = await list(EVENING, LA), next = await list(NEXT_DAY, LA), ny = await list(EVENING, NY);
  ok('Customers says “Leaving Dec 21” on the last day itself, at 10:05 PM', eve === 'Leaving Dec 21', eve);
  ok('…and that it ended once the day is over', /^Ended Dec 21/.test(next || '') && /^Ended Dec 21/.test(ny || ''), [next, ny]);

  const del = async (iso) => { seed({ presence_customer_endings: [ending] }); return at(iso, async () => { const r = await CU.handleCustomerDelete(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ site: 'keep' }) }), site(STUDIO), OWNER, CLIENT, {}); return { status: r.status, ...(await body(r)) }; }); };
  const no = await del(EVENING), after = await del(NEXT_DAY);
  ok('a customer whose portal is promised open until Dec 21 can’t be deleted at 10:05 PM that day', no.status === 409 && no.error === 'portal_open' && /until Dec 21/.test(no.message), no);
  ok('…and nothing stops it the day after', after.error !== 'portal_open', after);

  // the list on their record: three moments said as days, each at 6 PM Pacific on Dec 21
  seed({ presence_customer_endings: [{ ...ending, last_day: '2027-01-15', portal_until: null }],
    presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Care plan', stage: 'won', converted_client_id: CLIENT, deleted_at: null, updated_at: '2026-12-01T00:00:00+00:00', retainer: { status: 'active', amount_cents: 5000, interval: 'month', ends_at: SIX_PM } }],
    presence_invoices: [{ id: INV, site_id: STUDIO, customer_client_id: CLIENT, deal_id: DEAL, number: 12, title: 'Last month', amount_cents: 10000, status: 'open', first_sent_at: SIX_PM, created_at: SIX_PM, deleted_at: null }],
    presence_sales_templates: [{ id: U(31), site_id: THEIRS, kind: 'proposal', name: '__handover_pack__', title: '', body: JSON.stringify({ sent_at: SIX_PM, sent_to: 'owner@example.com' }), deleted_at: null, updated_at: SIX_PM }] });
  const steps = (await at(EVENING, async () => body(await CE.handleCustomerEnding(new Request('https://fn.test/x?today=2026-12-21'), `/sales/customers/${CLIENT}/ending`, 'GET', site(STUDIO), OWNER, {}))))?.data?.steps || [];
  const said = (k) => steps.find((s) => s.key === k)?.words || '';
  ok('their list: an invoice sent at 6 PM on Dec 21 went Dec 21', / went Dec 21\./.test(said('invoice')), said('invoice'));
  ok('…a retainer whose paid month runs out that evening ends Dec 21', / ends Dec 21,/.test(said('retainer')), said('retainer'));
  ok('…and the pack was emailed Dec 21', /^Emailed Dec 21\./.test(said('pack')), said('pack'));
}

// ═══ the two Trash emails, and the publish lock's refusal ═══
const S = await import(`${P}/agency/sites.ts`);
const TR = await import(`${P}/ops/site_trash.ts`);
const LOCK = await import(`${P}/lib/publish_lock.ts`);
{
  // hosted here and already taken offline, so nothing is left to switch off and the letter goes
  const trash = async (tz) => { seed({ presence_publishes: [{ id: U(31), site_id: THEIRS, status: 'live', kind: 'publish', created_at: '2026-10-01T18:00:00+00:00' }] }, tz);
    Object.assign(db.tables.presence_sites.find((x) => x.id === THEIRS), { netlify_site_id: 'n1', offline_at: '2026-12-20T18:00:00+00:00' });
    await at(EVENING, () => S.trashClientSite(THEIRS, MEMBER, OWNER, { id: STUDIO })); return mails.map((m) => String(m.html)).join('\n'); };
  const la = await trash(LA), ny = await trash(NY);
  ok('a site put in the Trash at 10:05 PM on Dec 21: its owner reads “until March 21, 2027”, 90 days on, as the studio’s Trash says', la.includes('until March 21, 2027.'), la.slice(0, 700) || 'no email');
  ok('…and March 22 from a studio in New York, where it was already the 22nd', ny.includes('until March 22, 2027.'), ny.slice(0, 700) || 'no email');
  seed({ presence_agency_clients: [{ site_id: THEIRS, agency_id: AGENCY, status: 'trashed', trashed_at: SIX_PM, trashed_was_live: true }] });
  await at('2027-03-25T16:00:00Z', () => TR.runSiteTrashPurge());
  const gone = mails.map((m) => String(m.html)).join('\n');
  ok('…and 90 days later the letter says it went there on December 21', gone.includes('in its trash on December 21, 2026 and'), gone.slice(0, 700) || 'no email');

  const lock = { id: U(32), site_id: THEIRS, kind: 'proposal', name: '__publish_lock__', title: '', body: JSON.stringify({ on: true, at: SIX_PM, by_kind: 'operator', words: '' }), deleted_at: null, updated_at: SIX_PM };
  const refused = async (tz, who) => { seed({ presence_sales_templates: [lock] }, tz); return at(EVENING, async () => (await LOCK.lockStop(THEIRS, who))?.body?.message || ''); };
  const own = await refused(LA, 'client'), staff = await refused(LA, 'staff'), east = await refused(NY, 'client');
  ok('publishing locked at 6 PM on Dec 21: the refusal says Dec 21, to the owner and to the studio', /locked publishing on Dec 21\./.test(own) && /locked since Dec 21\./.test(staff) && /on Dec 21\./.test(east), [own, staff, east]);
}

// ═══ moving a website here, what has been happening, and the to-do about the old host ═══
const O = await import(`${P}/routes/old_addresses.ts`);
const T = await import(`${P}/routes/timeline.ts`);
const N = await import(`${P}/lib/domain_notify.ts`);
{
  seed({ presence_old_sites: [{ site_id: THEIRS, host: 'old.example', read_at: SIX_PM, facts: { platform: 'wix' } }],
    presence_old_pages: [{ id: 'o1', site_id: THEIRS, path: '/careers', kept_at: SIX_PM, checked_at: SIX_PM, check_state: 'missing' }],
    presence_publishes: [], presence_redirects: [] });
  const steps = (await at(EVENING, async () => body(await O.handleMove(site(THEIRS), {}))))?.data?.steps || [];
  const w = (k) => steps.find((s) => s.key === k)?.words || '';
  ok('the old site’s page list kept at 6 PM on Dec 21 says Dec 21, and so does the check of its addresses', / kept on Dec 21\./.test(w('list')) && /^The check on Dec 21 found /.test(w('check')), [w('list'), w('check')]);

  const change = (id, created_at, summary) => ({ id, site_id: THEIRS, entity_type: 'offering', action: 'update', summary, actor_kind: 'client', created_at });
  const feed = async (iso, rows, tz = LA) => { seed({ presence_change_events: rows }, tz); const d = (await at(iso, async () => body(await T.handleWebsiteTimeline(site(THEIRS), {}))))?.data; return { groups: Object.fromEntries((d?.groups || []).filter((g) => g.key !== 'earlier').map((g) => [g.key, g.events.map((e) => `${e.title} / ${e.when}`)])), last: d?.last_activity_when }; };
  const eve = await feed(EVENING, [change('c1', AFTERNOON, 'Price'), change('c2', '2026-12-21T05:30:00+00:00', 'Photo')]);   // 2:10 PM today; 9:30 PM the day before
  ok('at 10:05 PM, a change made at 2:10 PM that day is today’s, and last night’s is yesterday’s', JSON.stringify(eve.groups.today || '').includes('/ today') && (eve.groups.today || []).length === 1 && JSON.stringify(eve.groups.yesterday || '').includes('/ yesterday') && (eve.groups.yesterday || []).length === 1 && eve.last === 'today', eve);
  const morning = await feed('2026-12-22T17:00:00Z', [change('c1', SIX_PM, 'Price')]);   // 9 AM on the 22nd
  ok('the next morning, a change made at 6 PM the evening before is yesterday’s, not today’s', !morning.groups.today && (morning.groups.yesterday || []).length === 1 && morning.last === 'yesterday', morning);

  const later = async (when) => { seed({ presence_scheduled_publishes: [{ id: 'sp1', site_id: THEIRS, status: 'pending', kind: 'publish', scheduled_for: when, created_at: AFTERNOON }] }); const d = (await at(EVENING, async () => body(await T.handleWebsiteTimeline(site(THEIRS), {}))))?.data; const e = d?.groups?.find((g) => g.key === 'upcoming')?.events?.[0]; return `${e?.when} / ${e?.description}`; };
  const soon = [await later('2026-12-22T07:30:00+00:00'), await later('2026-12-22T17:00:00+00:00'), await later('2026-12-30T17:00:00+00:00')];   // 11:30 PM tonight, 9 AM tomorrow, Dec 30
  ok('a publish set for later says when: today, tomorrow, or on Dec 30', JSON.stringify(soon) === JSON.stringify(['today / Your changes are set to go live today.', 'tomorrow / Your changes are set to go live tomorrow.', 'on Dec 30 / Your changes are set to go live on Dec 30.']), soon);

  seed({ presence_old_sites: [{ site_id: THEIRS, host: 'old.example', facts: { platform: 'wix' } }], presence_tasks: [] });
  await at(EVENING, () => N.oldHostTodo(THEIRS, 'juniper.example', new Date().toISOString()));
  const t = db.tables.presence_tasks[0] || {};
  ok('a site that went live at 10:05 PM on Dec 21: the to-do about the old plan says December 21, 2026 and comes up 30 days on, Jan 20', /went live here on December 21, 2026, /.test(t.detail || '') && t.due_date === '2027-01-20', t);
}

// ═══ Do next, and an idea put off ═══
const DN = await import(`${P}/agency/do_next.ts`);
const CO = await import(`${P}/routes/coach.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
{
  const mark = (at_, title) => ({ state: 'done', at: at_, by: 'studio@example.com', title });
  const marks = { decided: { 'health:a.b': mark('2026-11-12T18:00:00+00:00', 'Done on Nov 12'), 'health:c.d': mark('2026-12-01T03:00:00+00:00', 'Done at 7 PM on Nov 30') } };
  const list = async (iso, q) => { seed({ presence_sales_templates: [{ id: U(33), site_id: THEIRS, kind: 'proposal', name: '__do_next__', title: '', body: JSON.stringify(marks), deleted_at: null, updated_at: iso }] });
    const { handleAgency } = await import(`${P}/agency/routes.ts`);
    return at(iso, async () => { const r = await handleAgency(new Request(`https://fn.test/agency/sites/${THEIRS}/do-next${q}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), `/agency/sites/${THEIRS}/do-next`, 'GET', MEMBER, OWNER, {}); return ((await body(r))?.data?.decided || []).map((d) => d.title).sort(); }); };
  const eve = await list('2026-12-01T03:30:00Z', '?today=2026-11-30&tzo=480'), dec = await list('2026-12-02T18:00:00Z', '?today=2026-12-02&tzo=480'), plain = await list('2026-12-01T03:30:00Z', '');
  ok('Do next at 7:30 PM on Nov 30: what was done in November is still “done this month”', eve.length === 2, eve);
  ok('…and on Dec 2 none of it is, not even what was done at 7 PM on Nov 30', dec.length === 0, dec);
  ok('…the same for a page that doesn’t say its day', plain.length === 2, plain);

  const row = (deferred_until) => ({ id: IDEA, site_id: THEIRS, area: 'holiday', opportunity: 'A New Year note', status: 'deferred', deferred_until, created_at: '2026-12-01T00:00:00+00:00' });
  const ideas = async (iso, until, tz = LA) => { seed({ presence_growth_opportunities: [row(until)] }, tz); return at(iso, async () => ((await body(await CO.handleCoachList(svc, site(THEIRS), {})))?.data || []).length); };
  const back = [await ideas(EVENING, '2026-12-22'), await ideas(NEXT_DAY, '2026-12-22'), await ideas(EVENING, '2026-12-22', NY)];
  ok('an idea put off until Dec 22 stays away at 10:05 PM on Dec 21, and is back at midnight', JSON.stringify(back) === '[0,1,1]', back);
  seed({ presence_growth_opportunities: [{ ...row(null), status: 'open' }] });
  await at(EVENING, () => CO.handleCoachDecide(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ decision: 'defer' }) }), site(THEIRS), IDEA, {}));
  ok('…and one put off that evening is put off for 30 days from Dec 21', db.tables.presence_growth_opportunities[0].deferred_until === '2027-01-20', db.tables.presence_growth_opportunities[0]);

  const EN = await import(`${P}/coach/engine.ts`);
  const thought = async (iso) => { seed({ presence_growth_opportunities: [], presence_moments: [], presence_evidence_runs: [], presence_evidence: [], presence_settings: [{ site_id: THEIRS }], presence_publishes: [{ id: U(31), site_id: THEIRS, status: 'live', created_at: '2026-10-01T18:00:00+00:00' }] });
    await at(iso, () => EN.runGrowthCoach(site(THEIRS))); return db.tables.presence_growth_opportunities.map((o) => `${o.timing_phrase} / ${o.timing_starts}`); };
  const party = [await thought('2027-01-01T01:05:00Z'), await thought('2027-01-01T18:00:00Z')];
  ok('the ideas made at 5:05 PM on Dec 31 say New Year’s Day is tomorrow, and the next morning that it is today', JSON.stringify(party) === JSON.stringify([['New Year’s Day is tomorrow / 2026-12-31'], ['New Year’s Day is today / 2027-01-01']]), party);
}

// ═══ dates on what people download ═══
{
  const HP = await import(`${P}/routes/health_page.ts`);
  const pdf = async (tz) => { seed({}, tz); return at(EVENING, async () => { const r = await HP.handleWebsiteHealthPdf(site(THEIRS), {}); return { name: /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || '', text: new TextDecoder('latin1').decode(new Uint8Array(await r.arrayBuffer())) }; }); };
  const la = await pdf(LA), ny = await pdf(NY);
  ok('the Website health PDF made at 10:05 PM on Dec 21 is dated Dec 21, and so is its name', la.name.endsWith('-health-2026-12-21.pdf') && la.text.includes('Dec 21, 2026') && !la.text.includes('Dec 22'), [la.name, /Dec \d+, 2026/.exec(la.text)?.[0]]);
  ok('…Dec 22 for a studio in New York', ny.name.endsWith('-health-2026-12-22.pdf') && ny.text.includes('Dec 22, 2026'), ny.name);

  const EP = await import(`${P}/routes/erase_person.ts`);
  seed({ presence_contacts: [{ id: U(40), site_id: THEIRS, name: 'Pat Lee', email: 'pat@example.com', emails: ['pat@example.com'], deleted_at: null, created_at: SIX_PM }],
    presence_form_submissions: [{ id: U(41), site_id: THEIRS, form_kind: 'contact', name: 'Pat Lee', email: 'pat@example.com', message: 'Hello', fields: {}, status: 'new', spam: false, created_at: SIX_PM }] });
  const copy = await at(EVENING, async () => { const r = await EP.handlePeopleCopy(new Request('https://fn.test/people/copy', { method: 'POST', body: JSON.stringify({ email: 'pat@example.com' }) }), 'POST', site(THEIRS), THEM, {}); return { status: r.status, name: /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || '', text: new TextDecoder().decode(new Uint8Array(await r.arrayBuffer())) }; });
  // the zip is stored, not squeezed, so its words can be read as they are
  ok('what the business keeps about a person, downloaded at 10:05 PM on Dec 21, is named for Dec 21', copy.name === 'what-we-keep-pat-lee-2026-12-21.zip', copy.name || copy.status);
  ok('…its times are the business’s own, and it says so', copy.text.includes('2026-12-21 18:00') && !copy.text.includes('2026-12-22 02:00') && /Made 2026-12-21 22:05, Pacific/.test(copy.text) && !copy.text.includes('(UTC)'), (/Made [^\r\n]+/.exec(copy.text) || [])[0]);
}

// ═══ the hand-over pack, the website's own copy, a sign-up, the report's map line, search and a logged call ═══
{
  const HO = await import(`${P}/routes/handover_pack.ts`);
  const EX = await import(`${P}/platform/exporter.ts`);
  seed({ presence_media: [], presence_appointments: [], presence_connections: [], presence_invoices: [],
    presence_reviews: [{ id: U(42), site_id: THEIRS, created_at: SIX_PM, reviewer_name: 'Lena', reviewer_email: 'lena@example.com', rating: 5, body: 'Lovely', status: 'approved', owner_reply: '' }],
    presence_form_submissions: [{ id: U(43), site_id: THEIRS, spam: false, created_at: SIX_PM, form_kind: 'contact', name: 'Lena', email: 'lena@example.com', message: 'Hi', status: 'new' }] });
  const pack = await at(EVENING, async () => { const r = await HO.handleHandoverPack(new Request('https://fn.test/handover/pack'), site(THEIRS), OWNER, {}); return { status: r.status, name: /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || '', text: new TextDecoder().decode(new Uint8Array(await r.arrayBuffer())) }; });
  ok('the hand-over pack made at 10:05 PM on Dec 21 is named for Dec 21, and says so inside', pack.name === 'hand-over-pack-juniper-florist-2026-12-21.zip' && pack.text.includes('made 2026-12-21.'), [pack.status, pack.name, (/made \d{4}-\d\d-\d\d/.exec(pack.text) || [])[0]]);
  // the website's own privacy page keeps the date its version was made, as visitors read it (a line of its own on the list)
  ok('…a message and a review from 6 PM that day are dated Dec 21', /2026-12-21,Enquiry,Lena/.test(pack.text) && /2026-12-21,Lena,/.test(pack.text) && !pack.text.replace(/Effective 2026-12-22/g, '').includes('2026-12-22'), (/2026-12-2\d,[^\r\n]+/.exec(pack.text) || [])[0]);
  seed();
  const out = await at(EVENING, () => EX.buildExport(site(THEIRS)));
  ok('the cover of a downloaded website says it was exported on Dec 21', out.cover_html.includes('exported 2026-12-21.'), (/exported [^<]+/.exec(out.cover_html) || [])[0]);

  const FO = await import(`${P}/routes/commercial.ts`);
  const { joinLinkToken } = await import(`${P}/lib/join_confirm.ts`);
  seed({ presence_contacts: [] });
  await at(EVENING, async () => FO.handleJoinPost(new Request('https://fn.test/join', { method: 'POST', body: JSON.stringify({ t: await joinLinkToken(THEIRS, 'sam@example.com', '/') }) }), {}));
  const note = db.tables.presence_contacts[0]?.subscribed_note || '';
  ok('someone who confirms joining the list at 10:05 PM on Dec 21 said yes on Dec 21', note.endsWith('Said yes by email on 2026-12-21.'), note || 'nobody joined');

  const MR = await import(`${P}/ops/monthly_report.ts`);
  const PDF = await import(`${P}/lib/report_pdf.ts`);
  const d = { month: '2026-12', monthLabel: 'December 2026', visitors: 8, pageviews: 19, truncated: false, enquiries: 0, topPages: [], publishes: 0, lastPublishedAt: null, address: 'https://juniper.example', siteName: 'Juniper Florist', priorLabel: 'November', priorVisitors: null, search: null, followed: [], ai: null, reviews: null, health: null,
    maps: { phrase: 'florist', size: 7, spacing: 1, ranks: Array(49).fill(2), top3: 49, total: 49, priorTop3: null, checkedAt: SIX_PM, others: [] } };
  const mail = (z) => (/Checked by your studio on [^.<]+/.exec(MR.reportHtml({ ...d, timeZone: z }, { studioName: 'North Light', note: '' }).html) || [])[0], paper = new TextDecoder().decode(PDF.reportPdf({ ...d, timeZone: LA }, { studioName: 'North Light', siteName: 'Juniper Florist' }));
  ok('the report’s Google Maps line: a check made at 6 PM on Dec 21 was on Dec 21, in the email and on the PDF', mail(LA) === 'Checked by your studio on Dec 21' && paper.includes('on Dec 21.') && !paper.includes('on Dec 22.'), [mail(LA), (/on Dec \d+/.exec(paper) || [])[0]]);

  const CR = await import(`${P}/routes/crm.ts`);
  seed({ presence_form_submissions: [{ id: U(44), site_id: STUDIO, spam: false, created_at: SIX_PM, form_kind: 'contact', name: 'Marigold Vance', email: 'marigold@example.com', message: 'Do you do weddings?', status: 'new', fields: {} }] });
  const found = await at(EVENING, async () => body(await CR.handleCrmSearch(new Request('https://fn.test/crm/search?q=marigold'), 'jwt-owner', site(STUDIO), OWNER, {})));
  const hit = JSON.stringify(found?.data || found || '');
  ok('a message from 6 PM on Dec 21 is found with “Dec 21” beside it', hit.includes('Dec 21') && !hit.includes('Dec 22'), hit.slice(0, 400));

  const DA = await import(`${P}/crm/deal_activity.ts`);
  const noon = (day) => new Date(`${day}T12:00:00-08:00`).toISOString();   // the pages send noon of the day picked, where they are
  const logged = (day, now) => { const occurred = DA.normalizeOccurredAt(noon(day), now); return DA.mergeDealTimeline([{ id: 'e1', kind: 'note', created_at: now, detail: DA.buildActivityDetail('call', 'Talked it over', occurred) }])[0].backdated; };
  ok('a call logged at 10:05 PM for that same day isn’t shown as logged later', logged('2026-12-21', EVENING) === false && logged('2026-12-21', '2026-12-21T16:30:00Z') === false);
  ok('…one logged for the day before still is, late in the evening and first thing in the morning', logged('2026-12-20', EVENING) === true && logged('2026-12-21', NEXT_DAY) === true);
}

// ═══ a quiet deal, and an invoice reminder that went out this morning ═══
{
  // the nudge about a quiet deal: a next step planned for today is still a plan until the day is over
  const LC = await import(`${P}/commerce/lifecycle.ts`);
  const nudged = async (iso, tz) => { seed({ presence_settings: [{ site_id: STUDIO, deal_nudges: true, deal_nudge_days: 3 }], presence_plan_notices: [],
    presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Website for Juniper', stage: 'proposal', updated_at: '2026-12-10T18:00:00+00:00', next_step_at: '2026-12-21', converted_client_id: null, deleted_at: null }] }, tz);
    await at(iso, () => LC.runDealFollowups(20)); return db.tables.presence_plan_notices.filter((x) => x.kind === 'deal_followup').length; };
  const n = [await nudged(EVENING, LA), await nudged(NEXT_DAY, LA), await nudged(EVENING, NY)];
  ok('a quiet deal whose next step is today isn’t nudged about at 10:05 PM; it is once the day is over', JSON.stringify(n) === '[0,1,1]', n);

  // the client's own reminder: an invoice sent at 6 PM on Dec 21 and due the next day
  const reminded = async (iso, over = {}, tz = LA) => { seed({ presence_settings: [{ site_id: STUDIO, invoice_reminders: true, invoice_remind_after_days: 2 }], presence_plan_notices: [],
    presence_contacts: [{ id: U(40), site_id: STUDIO, name: 'Lena Hart', email: 'lena@example.com', deleted_at: null }],
    presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Website for Juniper', stage: 'won', contact_id: U(40), converted_client_id: null, deleted_at: null }],
    presence_invoices: [{ id: INV, site_id: STUDIO, deal_id: DEAL, number: 12, title: 'Deposit', amount_cents: 10000, currency: 'usd', purpose: 'deposit', status: 'open', due_date: '2026-12-22', stripe_url: 'https://pay.example/x', link_gen: 1, first_sent_at: SIX_PM, created_at: SIX_PM, processing_since: null, payment_for: null, client_says_paid: null, deleted_at: null, ...over }] }, tz);
    await at(iso, () => LC.runInvoiceReminders(20, Date.parse(iso))); return mails.filter((m) => String(m.to).includes('lena@')).map((m) => m.subject); };
  const due = [await reminded(EVENING), await reminded('2026-12-22T17:30:00Z'), await reminded('2026-12-23T17:30:00Z', { due_date: '2026-12-30' }, NY)];
  ok('an invoice sent at 6 PM on Dec 21 and due Dec 22: nothing that evening, and “Due today” at 9:30 the next morning', !due[0].length && due[1].length === 1 && due[1][0].startsWith('Due today — Deposit ($100.00)'), due);
  const old = await reminded('2026-12-22T17:30:00Z', { due_date: '2026-12-20', created_at: '2026-12-22T16:45:00+00:00', first_sent_at: '2026-12-22T16:45:00+00:00' });
  ok('…and one written that morning for a date gone by still waits a day', old.length === 0, old);

  // the yearly plan's own reminder: a plan paid at 6 PM renews at 6 PM
  const renews = async (tz) => { seed({ presence_plan_notices: [], presence_publishes: [], presence_entitlements: [{ id: U(45), client_id: OWN_CLIENT, product: 'presence', status: 'active', term: 'annual', plan: 'presence', cancel_at_period_end: false, canceled_at: null, grace_until: null, trial_ends_at: null, deletion_requested_at: null, current_period_end: '2026-12-29T02:00:00+00:00' }] }, tz);
    await at('2026-12-22T17:00:00Z', () => LC.runRenewalReminders()); const x = db.tables.presence_plan_notices.find((r) => r.kind === 'renewal_reminder') || {}; return `${x.headline} ${x.body} ${mails.map((m) => m.subject + ' ' + m.html).join(' ')}`.match(/December \d+, 2026/g) || []; };
  const plan = [await renews(LA), await renews(NY)];
  ok('a yearly plan that renews at 6 PM on Dec 28 says December 28, on the bell and in the email', plan[0].length >= 2 && plan[0].every((d) => d === 'December 28, 2026') && plan[1].every((d) => d === 'December 28, 2026'), plan);

  // Home's list: once a reminder has gone out today the row says so, and offers their details instead of Resend
  const { handleAgency } = await import(`${P}/agency/routes.ts`);
  const home = async (iso, q, sent) => { seed({ presence_agencies: [{ id: AGENCY, name: 'North Light Studio', status: 'active', owner_user_id: 'u-owner', home_site_id: STUDIO }], presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Website for Juniper', stage: 'won', converted_client_id: CLIENT, deleted_at: null, updated_at: '2026-12-01T18:00:00+00:00' }],
    presence_invoices: [{ id: INV, site_id: STUDIO, deal_id: DEAL, number: 12, title: 'Deposit', amount_cents: 10000, currency: 'usd', status: 'open', due_date: '2026-12-18', first_sent_at: '2026-12-10T18:00:00+00:00', created_at: '2026-12-10T18:00:00+00:00', deleted_at: null }],
    presence_plan_notices: [{ id: U(34), site_id: STUDIO, client_id: OWN_CLIENT, kind: 'deal_followup', period: `invremind:${INV}:after`, headline: 'Reminder sent', body: '', created_at: sent }] });
    return at(iso, async () => { const d = (await body(await handleAgency(new Request(`https://fn.test/agency/needs-you?fresh=1&${q}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/needs-you', 'GET', { ...MEMBER, home_site_id: STUDIO }, OWNER, {})))?.data; const r = [...(d?.rows || []), ...(d?.rest || [])].find((x) => x.key === `money:${INV}`); return r ? `${r.when} / ${r.verb}` : 'no row'; }); };
  const NINE_AM = '2026-12-21T17:00:00+00:00';
  const eve = await home(EVENING, 'today=2026-12-21&tzo=480', NINE_AM), next = await home(NEXT_DAY, 'today=2026-12-22&tzo=480', NINE_AM), last = await home('2026-12-22T17:00:00Z', 'today=2026-12-22&tzo=480', SIX_PM);
  ok('Home at 10:05 PM: an overdue invoice whose reminder went out at 9 AM says so, and doesn’t offer to send it again', eve === 'Reminder went out today · no payment yet / Customer details', eve);
  ok('…once the day is over it asks again, and one from 6 PM last evening isn’t called today’s the next morning', next === 'No payment yet / Resend' && last === next, [next, last]);
}

// ═══ sales item 345: Analytics ═══
{
  const SA = await import(`${P}/routes/sales.ts`);
  const AN = await import(`${P}/routes/analytics.ts`);
  const inv = (n, due_date, cents) => ({ id: U(n, 'b'), site_id: STUDIO, number: n, title: `Invoice ${n}`, amount_cents: cents, status: 'open', due_date, first_sent_at: '2026-12-01T18:00:00+00:00', created_at: '2026-12-01T18:00:00+00:00', deleted_at: null });
  const invoices = [inv(1, '2026-12-21', 8000), inv(2, '2026-12-18', 100)];
  const report = async (iso, q) => { seed({ presence_invoices: invoices }); const o = (await at(iso, async () => body(await SA.handleSalesReports(new Request('https://fn.test/sales/reports' + q), site(STUDIO), OWNER, {}))))?.data?.overdue; return { rows: (o?.rows || []).map((r) => [r.due_date, r.days_overdue]), total: o?.total_cents }; };
  const eve = await report(EVENING, '?today=2026-12-21'), next = await report(NEXT_DAY, '?today=2026-12-22');
  ok('Overdue invoices at 10:05 PM on Dec 21: one due that day isn’t on the list, and one due Dec 18 is 3 days late', JSON.stringify(eve) === JSON.stringify({ rows: [['2026-12-18', 3]], total: 100 }), eve);
  ok('…both are, a day later', JSON.stringify(next) === JSON.stringify({ rows: [['2026-12-18', 4], ['2026-12-21', 1]], total: 8100 }), next);

  const money = async (iso, q) => { seed({ presence_invoices: invoices }); const d = (await at(iso, async () => body(await AN.handleAnalyticsDashboard(new Request('https://fn.test/analytics/dashboard' + q), site(STUDIO), {}))))?.data; return d?.sales?.invoices || d?.invoices || null; };
  const m = await money(EVENING, '?period=month&tzo=480'), m2 = await money(NEXT_DAY, '?period=month&tzo=480');
  ok('Analytics’ Money figures at 10:05 PM: $1.00 overdue, $80.00 not yet', m?.overdue_cents === 100 && m2?.overdue_cents === 8100, [m, m2]);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
