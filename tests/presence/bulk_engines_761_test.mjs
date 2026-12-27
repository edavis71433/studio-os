// ── Builder item 761: a bulk action brings its own engine, and one that can't load costs that action alone ──
//   deno run --allow-read --allow-env --allow-net tests/presence/bulk_engines_761_test.mjs
// The studio's bulk actions run one of seven engines on each site picked. All seven loaded with the studio's routes, though
// no page of the studio's needs one, so one that couldn't load took every studio page with it. Now each loads when its
// action is asked for. Here each is missing in turn from a server of its own (fresh_server.mjs, `gone`), whose very first
// question is another bulk action: that one, the rest and the studio's pages answer as a server does that has loaded every
// route, and the action that lost its engine says so for each site in plain words, does nothing, and is written where a
// crash is, so the alarm rings. The monthly AI check asks for its scan the same way, before it takes a client's month.
// Item 984: a job set for later whose engine was lost stays queued, and a server that has the engine runs it. A client's
// Do next asks for the coach only to settle an idea marked there, so the coach's file costs that page nothing else.
// Drives the real router on a pretend database, from rows the real engines left there. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { askServer } from './fresh_server.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 500)}`); };
for (const k of ['ANTHROPIC_KEY', 'ANTHROPIC_API_KEY', 'RESEND_KEY', 'STRIPE_SECRET', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const SECRET = 'test-scheduler-secret'; Deno.env.set('SCHEDULER_SECRET', SECRET);

const id = (k, n) => `${k}000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const AG = id('a9', 1), HOME = id('5a', 1), SITES = [id('5a', 2), id('5a', 3)], OWNER = id('0e', 1), NAMES = ['Marlow Studio', 'Fig & Fern', 'Harbor Kitchen'], MAIL = ['owner@marlow.example', 'hello@fig.example', 'hello@harbor.example'];
const all = NAMES.map((_, i) => i + 1);
const tables = {
  clients: all.map((n) => ({ id: id('cc', n), name: NAMES[n - 1], email: MAIL[n - 1], user_id: id('0e', n) })),
  presence_sites: all.map((n) => ({ id: id('5a', n), client_id: id('cc', n), status: 'live', edition: 'presence', template_slug: 'restaurant-classic', template_version: '1.0.0', created_at: '2026-06-01T00:00:00Z' })),
  presence_agencies: [{ id: AG, name: NAMES[0], status: 'active', seat_limit: 5, client_limit: 50, plan: 'studio', branding: {}, home_site_id: HOME }],
  presence_agency_members: [{ id: id('ab', 1), agency_id: AG, user_id: OWNER, email: MAIL[0], role: 'owner', status: 'active', created_at: '2026-06-01T00:00:00Z' }],
  presence_agency_clients: SITES.map((site_id) => ({ site_id, agency_id: AG, status: 'active', tags: [] })),
  presence_entitlements: all.map((n) => ({ client_id: id('cc', n), product: 'presence', status: 'active', plan: 'studio_os' })),
  presence_identity: all.map((n) => ({ site_id: id('5a', n), business_name: NAMES[n - 1] })),
  presence_locations: all.map((n) => ({ site_id: id('5a', n), city: 'Burbank', region: 'CA' })),
};
const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);
// what each engine starts from is what the one before it left, so the first three run here once, a day before
{
  const back = pinClock('2026-12-20T09:00:00Z'), db = installFakePostgrest(); db.reset(tables);
  for (const [file, run] of [['evidence', 'runEvidence'], ['judgment', 'runJudgment'], ['recommendation', 'runRecommendation']]) for (const site of tables.presence_sites.slice(1)) {
    const r = await (await import(new URL(`${file}/engine.ts`, PRESENCE).href))[run](site, 'operator');
    if (!r.ok) throw new Error(`${run}: ${r.error}`);
  }
  Object.assign(tables, structuredClone(db.tables)); back();
}

const ENGINES = [
  { action: 'observe', file: 'evidence/engine.ts', says: /^[1-9]\d* observations$/ },
  { action: 'judge', file: 'judgment/engine.ts', says: /^judged$/ },
  { action: 'recommend', file: 'recommendation/engine.ts', says: /^recommendations refreshed$/ },
  { action: 'moments', file: 'moments/engine.ts', says: /^[1-9]\d* active moments$/ },
  { action: 'coach', file: 'coach/engine.ts', says: /^[1-9]\d* opportunities$/ },
  { action: 'review', file: 'reviewer/engine.ts', says: /^[1-9]\d* findings$/ },
  { action: 'brand_review', file: 'guardian/engine.ts', says: /^\d+ findings$/ },
];
const bulk = ({ action }) => ({ route: '/agency/bulk', method: 'POST', jwt: 'jwt-owner', body: { action, site_ids: SITES } });
const PAGES = ['/agency/me', '/agency/portfolio', '/agency/needs-you', '/agency/members', '/agency/usage', '/agency/queues', '/agency/rollups', '/agency/approvals', '/agency/kits', '/agency/notify'].map((route) => ({ route, jwt: 'jwt-owner' }));
const RUN_DUE = { route: '/agency/jobs/run-due', method: 'POST', jwt: 'jwt-owner', body: {} };
const SAYS = 'This didn’t load just now, so nothing was done for this website. Please try again in a few minutes.';
const world = { users: { 'jwt-owner': { id: OWNER, email: MAIL[0] } }, ownSite: { 'jwt-owner': HOME }, tables, afresh: true };
const everyRoute = ['agency/routes.ts', ...[...Deno.readDirSync(new URL('routes/', PRESENCE))].map((e) => e.name).filter((n) => n.endsWith('.ts')).sort().map((n) => `routes/${n}`)];

const plain = (v) => JSON.stringify(JSON.parse(JSON.stringify(v ?? null, (k, x) => (k === 'id' || /_at$/.test(k) ? undefined : x))));
const said = (r) => (r.body?.data?.results || []).map((x) => [x.site_id, x.ok, x.note]);
const right = (r, e) => r.status === 200 && said(r).length === 2 && said(r).every(([s, o, note], i) => s === SITES[i] && o === true && e.says.test(note));
// what a question left behind it: a table that isn't as it was, bar one that was only read and is empty, or a teammate's last visit
const left = (r, from = tables) => Object.keys(r.tables).filter((t) => t !== 'presence_agency_members' && JSON.stringify(r.tables[t]) !== JSON.stringify(from[t] || [])).sort();

const [whole] = await Promise.all([askServer([...ENGINES.map(bulk), ...PAGES], { ...world, before: everyRoute })]);
ok('with nothing missing, each of the seven runs on both sites and says what it found (guard)', ENGINES.every((e, i) => right(whole[i], e)), whole[0].error || ENGINES.map((e, i) => [whole[i].status, said(whole[i])]));
ok('…and each leaves something behind, so doing nothing can be told from it (guard)', ENGINES.every((_, i) => left(whole[i]).length > 0), ENGINES.map((e, i) => [e.action, left(whole[i])]));
ok('…and the studio\'s pages answer (guard)', PAGES.every((_, i) => whole[ENGINES.length + i].status === 200), PAGES.map((p, i) => [p.route, whole[ENGINES.length + i].status]));

const stuck = [];   // the jobs these seven servers couldn't run
await Promise.all(ENGINES.map(async (gone, g) => {
  const rest = ENGINES.map((_, k) => ENGINES[(g + 1 + k) % ENGINES.length]).slice(0, -1);   // the next one first
  const job = { id: id('0b', g + 1), agency_id: AG, action: gone.action, site_ids: SITES, params: {}, status: 'queued', run_after: '2026-12-21T18:00:00Z', created_by: MAIL[0], created_at: '2026-12-21T17:00:00Z' };
  const from = { ...tables, presence_agency_jobs: [job] };
  const asks = [...rest.map(bulk), bulk(gone), RUN_DUE, ...PAGES];
  const got = await askServer(asks, { ...world, tables: from, gone: ['agency/routes.ts', gone.file] });
  const first = got[0], own = got[rest.length], due = got[rest.length + 1], pages = got.slice(rest.length + 2);
  const same = (r, e) => right(r, e) && plain(r.body) === plain(whole[ENGINES.indexOf(e)].body);
  ok(`${gone.file} can't load: a fresh server's first question, the ${rest[0].action} action, is answered as ever`, same(first, rest[0]), first.error || [first.status, first.body]);
  ok('…its own action says so for each site, in plain words, and does nothing', got.threw > 0 && own.status === 200 && JSON.stringify(said(own)) === JSON.stringify(SITES.map((s) => [s, false, SAYS])) && left(own, from).join() === 'ops_errors', [own.status, own.body, left(own, from)]);
  const noted = (own.tables.ops_errors || []).map((x) => [x.kind, x.version, x.detail.includes(`${gone.file} could not be loaded`)]);
  ok('…once, where a crash is, with the reason, so the alarm rings', JSON.stringify(noted) === JSON.stringify([[`presence:Bulk action ${gone.action}`, 'dev', true]]), noted);
  const kept = due.tables.presence_agency_jobs?.[0] || {};
  // it was marked done until item 984, and never looked at again, though every row of it says nothing was done
  ok('…one set for later stays queued, with the same words, and isn\'t counted as run', due.status === 200 && due.body.data.ran === 0 && kept.status === 'queued' && kept.run_after === job.run_after && JSON.stringify((kept.results || []).map((x) => [x.site_id, x.ok, x.note])) === JSON.stringify(SITES.map((s) => [s, false, SAYS])), [due.status, due.body, kept]);
  stuck.push(kept);
  const wrong = [...rest.slice(1).filter((e, i) => !same(got[i + 1], e)).map((e) => e.action), ...PAGES.filter((p, i) => pages[i].status !== 200 || plain(pages[i].body) !== plain(whole[ENGINES.length + i].body)).map((p) => p.route)];
  ok('…and the other actions and the studio\'s pages answer the same', wrong.length === 0, wrong.join(', '));
}));

{
  const runs = await askServer([RUN_DUE, RUN_DUE, RUN_DUE], { ...world, afresh: false, tables: { ...tables, presence_agency_jobs: stuck } });
  const jobs = runs[2].tables.presence_agency_jobs || [], done = (e) => jobs.some((j) => j.action === e.action && j.status === 'done' && j.results?.length === 2 && j.results.every((x) => x.ok === true && e.says.test(x.note)));
  ok('a server that has every engine runs those seven, five at a time, and marks each done with what it found', runs.map((r) => r.body?.data?.ran).join() === '5,2,0' && jobs.length === 7 && ENGINES.every(done), runs[0].error || [runs.map((r) => r.body?.data?.ran), jobs.map((j) => [j.action, j.status, j.results])]);
}

// ── a client's Do next: the one page of the studio's that asked for an engine (builder item 984) ──
// It needs the coach only when an idea is marked there, so that the coach doesn't suggest it again. The coach's file loaded
// with it all the same, so one that couldn't load took the whole list away, and nothing said so: no crash was written.
{
  // one idea the real coach left above; the pretend database doesn't fill in the real one's `open`
  const mine = { status: 'open', ...whole[ENGINES.findIndex((e) => e.action === 'coach')].tables.presence_growth_opportunities.find((i) => i.site_id === SITES[0]) };
  const route = `/agency/sites/${SITES[0]}/do-next`, key = `idea:${mine.id}`;
  const asks = [{ route, jwt: 'jwt-owner' }, { route: `${route}/decide`, method: 'POST', jwt: 'jwt-owner', body: { key, decision: 'done', title: mine.opportunity } }];
  const LIST = ['agency/routes.ts', 'agency/do_next.ts'];
  const [well, ill, lost] = await Promise.all([[], [...LIST, 'coach/engine.ts'], LIST].map((gone) => askServer(asks, { ...world, tables: { ...tables, presence_growth_opportunities: [mine] }, gone })));
  // the coach's idea comes last on the list, past the few it shows, so its leaving is one fewer in `more`
  const waits = (r) => (r.body?.data?.items || []).length + (r.body?.data?.more || 0), idea = (r) => r.tables.presence_growth_opportunities?.[0]?.status, noted = (r) => (r.tables.ops_errors || []).map((x) => x.kind).join();
  ok('Do next lists the coach\'s idea, and one marked done is settled with the coach (guard)', well.every((r) => r.status === 200 && noted(r) === '') && waits(well[1]) === waits(well[0]) - 1 && well[1].body.data.decided.some((d) => d.key === key) && idea(well[1]) === 'accepted', well[0].error || [well.map((r) => [r.status, waits(r), idea(r), noted(r)]), well[1].body]);
  ok('the coach\'s file can\'t load: the list answers the same, and nothing is written', ill[0].status === 200 && plain(ill[0].body) === plain(well[0].body) && noted(ill[0]) === '', ill[0].error || [ill[0].status, ill[0].body]);
  ok('…an idea marked done there still leaves the list', ill[1].status === 200 && plain(ill[1].body) === plain(well[1].body), [ill[1].status, ill[1].body]);
  ok('…and that the coach never heard is written where a crash is, so the alarm rings', ill.threw > 0 && idea(ill[1]) === 'open' && noted(ill[1]) === 'presence:Do next, an idea for the coach', [ill.threw, idea(ill[1]), noted(ill[1])]);
  ok('the list\'s own file can\'t load: the page says it didn\'t come through, and that is written where a crash is', lost.threw > 0 && lost.every((r) => r.status === 502 && r.body.error === 'agency_failed' && noted(r) === 'presence:Do next'), lost.map((r) => [r.status, r.body, noted(r)]));
}

// ── the monthly AI check: its scan is asked for before a client's month is taken ──
// The month is claimed first so two runs can't both pay for one check, and a check that fails counts as one of the month's
// three tries. A scan that can't load is no try: nothing was asked and nothing paid, so the month has to be left as it was.
{
  Deno.env.set('ANTHROPIC_KEY', 'test-key');   // an assistant to ask, or the check rests before it gets this far; the pretend database answers for its address
  const setting = { enabled: false, ai_checks: true, ai_month: '2026-11' };
  const from = { ...tables, presence_ai_checks: [], presence_scheduled_runs: [], presence_sales_templates: [{ id: id('0d', 1), site_id: SITES[0], kind: 'proposal', name: '__monthly_report__', body: JSON.stringify(setting), deleted_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }] };
  const run = { route: '/system/run', method: 'POST', body: { secret: SECRET, task: 'cycle' } };
  const [[well], ill] = await Promise.all([[], ['routes/system.ts', 'ops/ai_checks.ts', '../_shared/tools/ai_visibility/scan.ts']].map((gone) => askServer([run], { ...world, tables: from, gone, functions: { tool_spend_today: 0 } })));
  const month = (r) => { const { ai_month, ai_tries = null } = JSON.parse(r.tables.presence_sales_templates?.[0]?.body || '{}'); return JSON.stringify([ai_month, ai_tries]); };
  const tick = (r) => (r.tables.presence_scheduled_runs || []).find((x) => x.run_type === 'tick') || {}, threwIn = (r) => Object.entries(tick(r).result?.progress || {}).filter(([, v]) => v?.threw).map(([k]) => k).join();
  ok('a client due its AI check has the month taken and a try counted, when nobody answers (guard)', well.status === 200 && threwIn(well) === '' && month(well) === '["2026-11",{"month":"2026-12","count":1}]', well.error || [well.status, threwIn(well), month(well)]);
  ok('the scan can\'t load: that check is the 15-minute job\'s only failure, and the run says so', ill.threw > 0 && ill[0].status === 200 && threwIn(ill[0]) === 'ai_checks' && /ai_checks: threw: .*could not be loaded/.test(String(tick(ill[0]).last_error || '')), ill[0].error || [ill[0].status, threwIn(ill[0]), tick(ill[0]).last_error]);
  ok('…and the client\'s month is left as it was, no try counted, for a later run', month(ill[0]) === '["2026-11",null]', month(ill[0]));
  Deno.env.delete('ANTHROPIC_KEY');
}

// ── the import of contacts, which the sales routes ask for with the first row of a file (Dec 27) ──
// Before anything is written, so a row that can't be taken is told as failed and can be sent again. The rest of the sales
// routes and the 15-minute job's repeat invoices never need it.
{
  const IMPORT = id('1a', 1), KEPT = { id: id('c0', 1), site_id: HOME, name: 'Ana Bell', email: 'ana@bell.example', phone: null, company: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z' };
  const from = { ...tables, presence_contacts: [KEPT], presence_contact_imports: [{ id: IMPORT, site_id: HOME, file_name: 'list.csv', on_existing: 'update', created_at: '2026-12-21T18:59:00Z', undone_at: null }], presence_contact_import_rows: [], presence_scheduled_runs: [] };
  const add = (body) => ({ route: '/sales/contacts', method: 'POST', jwt: 'jwt-owner', body });
  const asks = [add({ name: 'Ben Ito', email: 'ben@ito.example' }), add({ name: 'Cleo Marsh', email: 'cleo@marsh.example', import_id: IMPORT }), add({ name: 'Ana Bell', email: 'ana@bell.example', phone: '818 555 0100', import_id: IMPORT }), add({ name: 'Ana Bell', email: 'ana@bell.example', company: 'Bell & Co', same_email: 'add' }),
    { route: '/system/run', method: 'POST', body: { secret: SECRET, task: 'cycle' } }];
  const people = (r) => (r.tables.presence_contacts || []).map((c) => [c.name, c.phone, c.company].filter(Boolean).join(' ')).join(), noted = (r) => (r.tables.ops_errors || []).map((x) => x.detail).join();
  const threwIn = (r) => Object.entries((r.tables.presence_scheduled_runs || []).find((x) => x.run_type === 'tick')?.result?.progress || {}).filter(([, v]) => v?.threw).map(([k]) => k).join();
  const [well, ill, half] = await Promise.all([[], ['routes/sales.ts', 'routes/contacts_more.ts'], ['routes/sales.ts', 'lib/contact_merge.ts']].map((gone) => askServer(asks, { ...world, tables: from, gone })));
  const job = await askServer([asks[4]], { ...world, tables: from, gone: ['routes/system.ts', 'routes/recurring_invoices.ts', 'routes/sales.ts', 'routes/contacts_more.ts'] });
  ok('one person, a new one of a file, one of a file already here and the details for one here: all four are taken (guard)', well.slice(0, 4).map((r) => r.status).join() === '201,201,200,200' && people(well[0]) === 'Ana Bell,Ben Ito' && people(well[1]) === 'Ana Bell,Cleo Marsh' && people(well[2]) === 'Ana Bell 818 555 0100' && people(well[3]) === 'Ana Bell Bell & Co' && well[1].tables.presence_contact_import_rows.length === 1, well[0].error || well.slice(0, 4).map((r) => [r.status, r.body, people(r)]));
  ok('the import\'s file can\'t load: one person is added as ever', ill[0].status === 201 && people(ill[0]) === people(well[0]) && noted(ill[0]) === '', ill[0].error || [ill[0].status, ill[0].body]);
  ok('…a row of a file is told as failed, nothing of it is written, and the reason is where a crash is', ill.threw > 0 && [ill[1], ill[2]].every((r) => r.status >= 500 && people(r) === 'Ana Bell' && !r.tables.presence_contact_import_rows.length && /contacts_more\.ts could not be loaded/.test(noted(r))), [ill[1], ill[2]].map((r) => [r.status, r.body, people(r), noted(r)]));
  ok('…and so are details to put on someone, whose file is the merge\'s', half.threw > 0 && half[3].status >= 500 && people(half[3]) === 'Ana Bell' && /contact_merge\.ts could not be loaded/.test(noted(half[3])), [half[3].status, half[3].body, people(half[3]), noted(half[3])]);
  ok('…the 15-minute job runs every chore without it, the repeat invoices too', job[0].status === 200 && well[4].status === 200 && threwIn(job[0]) === threwIn(well[4]) && threwIn(well[4]) === '' && !!(job[0].tables.presence_scheduled_runs || []).find((x) => x.run_type === 'tick')?.result?.progress?.recurring_invoices, job[0].error || [job[0].status, threwIn(job[0]), threwIn(well[4])]);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE BULK ACTIONS' ENGINES, ITEM 761: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
