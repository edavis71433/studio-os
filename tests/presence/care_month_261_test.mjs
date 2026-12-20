// ── Sales item 261: the monthly care round for retainer clients ──
//   deno run --allow-read --allow-env --allow-net tests/presence/care_month_261_test.mjs
// Nothing prompted or proved the monthly care work. Now the "This month" board has one row per
// running retainer (their website's health, what they asked, "what I did"); saving it puts a line
// in the client's portal the first time and goes in their next monthly report; from the 20th Home
// says who has nothing yet. Part A is pure, B the board, C saving, D the report, E the nudge,
// F the database change. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const STUDIO = '26100000-0000-4000-8000-0000000000a1';
const OWNER = '26100000-0000-4000-8000-0000000000a2';
const D1 = '26100000-0000-4000-8000-0000000000d1', D2 = '26100000-0000-4000-8000-0000000000d2', D3 = '26100000-0000-4000-8000-0000000000d3';
const C1 = '26100000-0000-4000-8000-0000000000c1', C2 = '26100000-0000-4000-8000-0000000000c2';
const S1 = '26100000-0000-4000-8000-0000000000e1', S2 = '26100000-0000-4000-8000-0000000000e2';
const P1 = '26100000-0000-4000-8000-0000000000f1';
const db = installFakePostgrest({ unique: { presence_care_months: [['deal_id', 'month']], presence_plan_notices: [['client_id', 'kind', 'period']] } });

const P = '../../supabase/functions/presence';
const M = await import(`${P}/lib/care_month.ts`);
const { handleCareBoard, handleCareSave } = await import(`${P}/routes/care.ts`);
const { reportHtml, foldReport, lastMonth } = await import(`${P}/ops/monthly_report.ts`);

const NOW = '2026-11-12T15:00:00Z';
const seed = () => db.reset({
  presence_sites: [{ id: STUDIO, client_id: OWNER }],
  presence_deals: [
    { id: D1, site_id: STUDIO, title: 'Bakery care', contact_id: null, converted_client_id: C1, converted_site_id: S1, created_project_id: P1, deleted_at: null, retainer: { status: 'active', amount_cents: 30000, interval: 'month' }, updated_at: NOW },
    { id: D2, site_id: STUDIO, title: 'Plumber care', contact_id: null, converted_client_id: C2, converted_site_id: S2, created_project_id: null, deleted_at: null, retainer: { status: 'past_due', amount_cents: 20000, interval: 'month' }, updated_at: NOW },
    { id: D3, site_id: STUDIO, title: 'Old client', contact_id: null, converted_client_id: null, converted_site_id: null, created_project_id: null, deleted_at: null, retainer: { status: 'canceled', amount_cents: 10000, interval: 'month' }, updated_at: NOW },
  ],
  clients: [{ id: C1, name: 'Corner Bakery' }, { id: C2, name: 'Pipe Pros' }],
  presence_health_days: [{ site_id: S1, day: '2026-11-11', score: 92, critical: 0, warning: 1 }, { site_id: S1, day: '2026-11-01', score: 80, critical: 2, warning: 0 }],
  presence_support_requests: [{ site_id: STUDIO, client_id: C1, subject: 'New opening hours', status: 'open', created_at: '2026-11-05T10:00:00Z', deleted_at: null }, { site_id: STUDIO, client_id: C1, subject: 'Last month’s ask', status: 'resolved', created_at: '2026-10-20T10:00:00Z', deleted_at: null }],
  presence_care_months: [], presence_project_events: [], presence_plan_notices: [],
});
const site = { id: STUDIO }, who = { email: 'eric@studio.example', userId: 'u1' }, cors = {};

// ═══ A · pure ═══
{
  ok('a month is its first day', M.monthOf('2026-11-12T15:00:00Z') === '2026-11-01' && M.addMonth('2026-12-01') === '2027-01-01' && M.addMonth('2026-11-01') === '2026-12-01');
  ok('the page may ask for another month', M.askedMonth('2026-10', NOW) === '2026-10-01' && M.askedMonth('nope', NOW) === '2026-11-01' && M.askedMonth('2026-13', NOW) === '2026-11-01');
  ok('a month in words', M.monthWords('2026-11-01') === 'November 2026');
  ok('the words are kept tidy and short', M.cleanCare(' Fixed the menu\r\nAdded photos\u0007 ') === 'Fixed the menu\nAdded photos' && M.cleanCare('x'.repeat(3000)).length === M.CARE_MAX);
  ok('a website’s health in a few words', M.healthWords({ score: 92, critical: 0, warning: 1 }).words === '92, 1 to look at' && M.healthWords({ score: 70, critical: 2 }).tone === 'bad' && M.healthWords({ score: 99 }).words === '99, all clear' && M.healthWords(null).words === 'Not checked yet');
  const w = M.nudgeWords(['Corner Bakery', 'Pipe Pros'], '2026-11-01');
  ok('Home’s words name who has nothing yet', w.headline === '2 retainer clients have nothing yet for November 2026' && w.body.startsWith('Corner Bakery, Pipe Pros. Open Monthly care'));
}

// ═══ B · the board ═══
{
  seed();
  const r = await handleCareBoard(new Request('https://x/sales/care'), site, cors, NOW);
  const b = (await r.json()).data;
  ok('one row per running retainer (a cancelled one isn’t), past due included', r.status === 200 && b.rows.length === 2 && b.rows.map((x) => x.client).join('|') === 'Corner Bakery|Pipe Pros', JSON.stringify(b.rows.map((x) => x.client)));
  const bakery = b.rows[0];
  ok('the website’s newest check', bakery.health.words === '92, 1 to look at');
  ok('what they asked this month (not last month’s)', bakery.asked.length === 1 && bakery.asked[0].subject === 'New opening hours');
  ok('nothing done yet', bakery.what_i_did === '' && bakery.done_at === null && bakery.has_project === true && b.rows[1].has_project === false);
  ok('a site never checked says so', b.rows[1].health.words === 'Not checked yet');
  db.fail.add('presence_care_months');
  const early = await handleCareBoard(new Request('https://x/sales/care'), site, cors, NOW);
  db.fail.delete('presence_care_months');
  ok('before the database step it says it needs one', early.status === 503 && (await early.json()).error === 'unavailable');
}

// ═══ C · saving what I did ═══
{
  seed();
  const put = async (deal, body) => { const r = await handleCareSave(new Request('https://x/c', { method: 'PUT', body: JSON.stringify(body) }), site, who, deal, cors, NOW); return { status: r.status, body: await r.json() }; };
  const first = await put(D1, { month: '2026-11', what_i_did: 'Updated the opening hours and checked the booking page.' });
  ok('saved for the month, with when and who', first.status === 200 && db.tables.presence_care_months.length === 1 && db.tables.presence_care_months[0].month === '2026-11-01' && db.tables.presence_care_months[0].done_by === 'eric@studio.example' && !!db.tables.presence_care_months[0].done_at);
  const ev = db.tables.presence_project_events;
  ok('the client’s portal gets a line they can read, the first time', first.body.data.portal === true && ev.length === 1 && ev[0].project_id === P1 && ev[0].client_visible === true && ev[0].kind === 'note' && ev[0].detail.care_month === '2026-11' && /opening hours/.test(ev[0].detail.text));
  const edit = await put(D1, { month: '2026-11', what_i_did: 'Updated the opening hours, checked the booking page, and fixed a broken link.' });
  ok('changing the words keeps one row and adds no second line', edit.status === 200 && db.tables.presence_care_months.length === 1 && /broken link/.test(db.tables.presence_care_months[0].what_i_did) && db.tables.presence_project_events.length === 1);
  const noProject = await put(D2, { month: '2026-11', what_i_did: 'Checked the site.' });
  ok('a client with no project: saved for the report, no portal line', noProject.status === 200 && noProject.body.data.portal === false && db.tables.presence_project_events.length === 1);
  const cleared = await put(D2, { month: '2026-11', what_i_did: '' });
  ok('empty words clear it back to nothing yet', cleared.status === 200 && db.tables.presence_care_months.find((x) => x.deal_id === D2).done_at === null);
  const stranger = await put('26100000-0000-4000-8000-0000000000ff', { month: '2026-11', what_i_did: 'x' });
  ok('a deal that isn’t this studio’s is not found', stranger.status === 404);
  const board = (await (await handleCareBoard(new Request('https://x/sales/care?month=2026-11'), site, cors, NOW)).json()).data;
  ok('the board shows it done', board.rows[0].done_at !== null && /broken link/.test(board.rows[0].what_i_did) && board.rows[1].done_at === null);
  // sales item 348: a read of what was saved before that fails is not "never done" (that set a new
  // done day and put a second line in the client's portal)
  const doneAt = db.tables.presence_care_months.find((x) => x.deal_id === D1).done_at;
  db.failMethod.set('presence_care_months', 'GET');
  const blind = await put(D1, { month: '2026-11', what_i_did: 'One more line.' });
  db.failMethod.delete('presence_care_months');
  ok('sales item 348: what was saved before unreadable: nothing saved, no second portal line', blind.status === 502 && db.tables.presence_care_months.find((x) => x.deal_id === D1).done_at === doneAt && !/One more line/.test(db.tables.presence_care_months.find((x) => x.deal_id === D1).what_i_did) && db.tables.presence_project_events.length === 1, JSON.stringify(blind));
}

// ═══ D · the monthly report ═══
{
  ok('the report finds the words for the client’s site and month', /broken link/.test(await M.careForReport(S1, '2026-11-01')) && (await M.careForReport(S1, '2026-10-01')) === '' && (await M.careForReport(S2, '2026-11-01')) === '');
  const nov = lastMonth('2026-12-03T12:00:00.000Z');
  const data = foldReport({ month: nov.month, label: nov.label, startMs: Date.parse(nov.startIso), endMs: Date.parse(nov.endIso), visits: null, enquiries: null, publishes: null, address: '', visitsCap: 5000 });
  let html = '';
  try { html = reportHtml(data, { studioName: 'Example Studio', note: '', care: 'Fixed the menu.\nAdded photos.' }).html; } catch (e) { html = String(e); }
  ok('the report says “What we did this month”, in their words', html.includes('<strong>What we did this month</strong>') && html.includes('Fixed the menu.<br>Added photos.'), html.slice(0, 300));
  let none = '';
  try { none = reportHtml(data, { studioName: 'Example Studio', note: '' }).html; } catch (e) { none = String(e); }
  ok('…and nothing when there are none', !none.includes('What we did this month'));
}

// ═══ E · from the 20th, Home says who has nothing yet ═══
{
  seed();
  ok('before the 20th: nothing', (await M.runCareNudge('2026-11-19T15:00:00Z')).told === 0 && db.tables.presence_plan_notices.length === 0);
  const r = await M.runCareNudge('2026-11-20T15:00:00Z');
  const n = db.tables.presence_plan_notices[0];
  ok('on the 20th: one notice for the studio, naming both', r.told === 1 && n && n.kind === 'care_month' && n.period === 'care:2026-11' && n.client_id === OWNER && /2 retainer clients have nothing yet/.test(n.headline), JSON.stringify(n));
  await M.runCareNudge('2026-11-21T15:00:00Z');
  ok('…once a month', db.tables.presence_plan_notices.length === 1);
  seed();
  db.tables.presence_care_months.push({ deal_id: D1, month: '2026-11-01', what_i_did: 'x', done_at: NOW, site_id: STUDIO }, { deal_id: D2, month: '2026-11-01', what_i_did: 'y', done_at: NOW, site_id: STUDIO });
  ok('all done: no notice', (await M.runCareNudge('2026-11-22T15:00:00Z')).told === 0 && db.tables.presence_plan_notices.length === 0);
}

// ═══ F · the database change (its text is the contract) ═══
{
  const read = (p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
  for (const [name, sql] of [['migration', read('supabase/migrations/0359_care_months.sql')], ['apply pack', read('docs/presence/APPLY-0359-prod.sql')]]) {
    ok(`${name}: one row per retainer deal per month`, /create table if not exists public\.presence_care_months/.test(sql) && /unique \(deal_id, month\)/.test(sql) && /check \(extract\(day from month\) = 1\)/.test(sql));
    ok(`${name}: only the server’s key`, /revoke all on table public\.presence_care_months from anon, authenticated, public;/.test(sql));
    ok(`${name}: the notice kind is added to what is there, never narrowing it`, /want text\[\] := array\['care_month'\];/.test(sql) && /unnest\(have \|\| want\)/.test(sql));
    ok(`${name}: it writes its number down`, /select public\.presence_ledger_note\(359, 'care_months'\);\s*$/.test(sql));
  }
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE MONTHLY CARE ROUND (sales item 261): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
