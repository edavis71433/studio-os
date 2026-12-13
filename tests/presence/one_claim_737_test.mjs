// ── Builder item 737: two presses or two writers, one claim ──
//   deno run --allow-read --allow-env --allow-net tests/presence/one_claim_737_test.mjs
// Review of Dec 13 (L04 #16, L04 #12b, L11 #14a, L11 #14b, L02 #19a, L15 #18; the pages' parts, 27 #20d,
// 27 #20i, 21 #7a, 21 #7b, 21 #8, 21 #17d, 21 #17h, are read in their source below and run in
// tests/e2e/one-claim-737.spec.ts). Accept twice on an AI draft (L16 #7) was built in round eight.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
// the reports' status defaults to 'open' in the database (migrations 0026, 0027); the pretend one fills it in here
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const t = new URL(String(url)).pathname.replace('/rest/v1/', '');
  if ((init.method || 'GET').toUpperCase() === 'POST' && (t === 'presence_ai_reviews' || t === 'presence_brand_reports') && init.body) {
    const b = JSON.parse(String(init.body));
    init = { ...init, body: JSON.stringify(Array.isArray(b) ? b.map((r) => ({ status: 'open', ...r })) : { status: 'open', ...b }) };
  }
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));
const restore = pinClock('2026-12-13T20:00:00Z');
const run = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };

const SITE = 'a7370000-0000-4000-8000-000000000737';
const site = { id: SITE, client_id: 'c7370000-0000-4000-8000-000000000737', status: 'live', edition: 'presence', template_slug: 'local-service' };
const staff = { kind: 'staff', userId: 'b7370000-0000-4000-8000-000000000737', email: 'studio@example.com' };
const U = (p, n) => `${p}${String(n).padStart(7, '0')}-0000-4000-8000-000000000737`;

// ═══ 1. A Google write that started and never finished isn't run again by itself (L04 #16) ═══
{
  const C = await import('../../supabase/functions/presence/routes/connections.ts');
  const plan = (n, executedAt) => ({ id: U('1', n), site_id: SITE, provider_key: 'google_business_profile', workflow: 'gbp_post', kind: 'write', title: 'A post about the holidays', status: 'approved', executed_at: executedAt, payload: { text: 'Open on the 26th' }, reversible: true, requires_approval: true, created_at: '2026-12-13T18:00:00Z' });
  db.tables.presence_connection_writes = [plan(1, '2026-12-13T19:50:00Z'), plan(2, '2026-12-13T19:59:30Z')];
  db.tables.presence_connections = [];
  const stale = await run(C.handleWriteExecute(site, 'google_business_profile', U('1', 1), staff, {}));
  ok('1a: a post claimed ten minutes ago and never marked isn\'t posted again by a second press', stale.status === 409 && stale.body.error === 'may_have_run' && /may already be on your Google listing/.test(stale.body.message || ''), JSON.stringify(stale.body));
  ok('1b: and its claim is left as it was', db.tables.presence_connection_writes[0].executed_at === '2026-12-13T19:50:00Z');
  const busy = await run(C.handleWriteExecute(site, 'google_business_profile', U('1', 2), staff, {}));
  ok('1c: one claimed thirty seconds ago is still "already being carried out"', busy.status === 409 && busy.body.error === 'in_progress', JSON.stringify(busy.body));
  const again = await run(C.handleWriteExecute(site, 'google_business_profile', U('1', 1), staff, {}, true));
  ok('1d: when the person says to try again, it is claimed and tried (here: not connected, so it is let go)', again.body.error !== 'may_have_run' && again.body.error !== 'in_progress', JSON.stringify(again.body));
  const P = await import('../../supabase/functions/presence/lib/approved_plan.ts');
  db.tables.presence_infra_plans = [{ id: U('2', 1), site_id: SITE, status: 'approved', applied_at: '2026-12-13T19:50:00Z' }];
  const taken = await P.claimApprovedPlan({ table: 'presence_infra_plans', id: U('2', 1), siteId: SITE, claimColumn: 'applied_at', select: 'id' });
  ok('1e: a plan whose step can run twice safely (a DNS record set again) still recovers by itself', taken?.id === U('2', 1));
  ok('1f: the page route passes "try again" only when asked (?retry=stale)', /handleWriteExecute\(site, key, seg, principal, cors, new URL\(req\.url\)\.searchParams\.get\('retry'\) === 'stale'\)/.test(read('supabase/functions/presence/index.ts')));
}

// ═══ 2. Content review: ids that never repeat, and a review of one item closes only its own (L11 #14) ═══
{
  const R = await import('../../supabase/functions/presence/reviewer/engine.ts');
  db.tables.presence_ai_reviews = [];
  db.tables.presence_faqs = [
    { id: U('3', 1), site_id: SITE, question: 'Do you take walk ins', answer: 'Yes we do take walk ins every day of the week and on most holidays too, unless we are full, in which case we will ask you to come back later in the afternoon when it is quieter and the chairs are free', visible: true, sort_order: 1 },
    { id: U('3', 2), site_id: SITE, question: 'Do you sell gift cards', answer: 'Yes', visible: true, sort_order: 2 },
  ];
  const a = await R.runReview(site, { kind: 'site' });
  const b = await R.runReview(site, { kind: 'site' });
  const idsA = (db.tables.presence_ai_reviews.find((x) => x.id === a.review_id)?.findings || []).map((f) => f.review_id);
  const idsB = (db.tables.presence_ai_reviews.find((x) => x.id === b.review_id)?.findings || []).map((f) => f.review_id);
  ok('2a: the reviews found something to number (else the rest proves nothing)', idsA.length > 0 && idsB.length > 0, `${idsA} | ${idsB}`);
  ok('2b: a second review doesn\'t start the numbers again, so one waiting on the AI can\'t be given its ids twice', idsB.every((id) => !idsA.includes(id)) && new Set([...idsA, ...idsB]).size === idsA.length + idsB.length, `${idsA} | ${idsB}`);
  const one = await R.runReview(site, { kind: 'entity', targetId: U('3', 1) });
  const two = await R.runReview(site, { kind: 'entity', targetId: U('3', 2) });
  const rowOne = db.tables.presence_ai_reviews.find((x) => x.id === one.review_id);
  ok('2c: reviewing one question leaves the open review of another question open', one.ok && two.ok && rowOne?.status === 'open', `${rowOne?.status}`);
  const three = await R.runReview(site, { kind: 'entity', targetId: U('3', 1) });
  ok('2d: reviewing the same question again sets its older review aside', three.ok && rowOne?.status === 'superseded');
}

// ═══ 3. Brand review ids never repeat either (L04 #12b) ═══
{
  const G = await import('../../supabase/functions/presence/guardian/engine.ts');
  db.tables.presence_brand_reports = [];
  db.tables.presence_brand_profile = [{ site_id: SITE, words_avoid: ['cheap'] }];
  db.tables.presence_identity = [{ site_id: SITE, business_name: 'Corner Cuts', tagline: 'Cheap cuts, cheap shaves, cheap prices', description: 'Cheap and quick.' }];
  const a = await G.runBrandReview(site, { kind: 'site' });
  const b = await G.runBrandReview(site, { kind: 'site' });
  const idsA = (db.tables.presence_brand_reports.find((x) => x.id === a.report_id)?.findings || []).map((f) => f.review_id);
  const idsB = (db.tables.presence_brand_reports.find((x) => x.id === b.report_id)?.findings || []).map((f) => f.review_id);
  ok('3a: the brand reviews found something to number', idsA.length > 0 && idsB.length > 0, `${idsA} | ${idsB}`);
  ok('3b: a second brand review doesn\'t start the numbers again', idsB.every((id) => !idsA.includes(id)), `${idsA} | ${idsB}`);
}

// ═══ 4. Saved views: two people saving at once both keep their view (L02 #19a) ═══
{
  const F = await import('../../supabase/functions/presence/agency/site_folders.ts');
  const start = F.normalizeSiteViews([{ id: 'v-aaaaaaaa', name: 'Late payers' }]);
  // Ana adds "Salons"; meanwhile Ben adds "Plumbers" from the same starting list. Ben's save lands first.
  const afterBen = F.mergeSiteViews(start, F.normalizeSiteViews([...start, { id: 'v-bbbbbbbb', name: 'Plumbers' }]), new Set(['v-aaaaaaaa']));
  const afterAna = F.mergeSiteViews(afterBen, F.normalizeSiteViews([...start, { id: 'v-cccccccc', name: 'Salons' }]), new Set(['v-aaaaaaaa']));
  ok('4a: both new views are kept, in each page\'s order', afterAna.map((v) => v.name).join(',') === 'Late payers,Salons,Plumbers', afterAna.map((v) => v.name).join(','));
  const removed = F.mergeSiteViews(afterAna, F.normalizeSiteViews([{ id: 'v-cccccccc', name: 'Salons' }, { id: 'v-bbbbbbbb', name: 'Plumbers' }]), new Set(['v-aaaaaaaa', 'v-bbbbbbbb', 'v-cccccccc']));
  ok('4b: a view the page removed goes', removed.map((v) => v.name).join(',') === 'Salons,Plumbers', removed.map((v) => v.name).join(','));
  const route = read('supabase/functions/presence/agency/site_folders.ts');
  ok('4c: the route merges when the page says what it started from', /was \? mergeSiteViews\(normalizeSiteViews\(cur\), views, was\) : views/.test(route));
  ok('4d: and the Sites page says it', /apiSend\('PUT','\/agency\/sites\/views',\{views,was:/.test(read('sites.html')));
}

// ═══ 5. Adding a saved page cleans up on every way out, and writes only over what it read (L15 #18) ═══
{
  const src = read('supabase/functions/presence/routes/saved_pages.ts');
  const tail = src.slice(src.indexOf('const cleanUp = async'));
  ok('5a: the second landing check cleans up before it refuses', /if \('error' in land\) \{ await cleanUp\(\); return json/.test(tail));
  ok('5b: the write names the row\'s updated_at, and a change in between reads again', /updated_at=eq\.\$\{encodeURIComponent\(String\(setRow\.updated_at\)\)\}/.test(tail) && /for \(let attempt = 0; attempt < 3; attempt\+\+\)/.test(tail));
}

// ═══ 6. The pages: one press, and every failure said (27 #20d, 27 #20i, 21 #7a, 21 #7b, 21 #8, 21 #17d, 21 #17h) ═══
{
  const gs = read('get-started.html'), sh = read('sharing.html'), fl = read('files.html'), shell = read('shell.js');
  ok('6a: the first draft runs once per press, and Review opens the same business', /if\(BUILDING\)return;/.test(gs) && /location\.href=editorUrl\('view=preview'\)/.test(gs));
  ok('6b: the Sharing switch sends one save at a time', /if\(btn\.getAttribute\('aria-busy'\)==='true'\)return;/.test(sh));
  ok('6c: Files Duplicate runs once and says the server\'s reason', /if\(DUPLICATING\)return;/.test(fl) && /toast\(\(r\.body&&r\.body\.message\)\|\|'Could not duplicate','err'\)/.test(fl));
  ok('6d: Files Replace says it is replacing and says when the upload dropped', /if\(!file\|\|!S\.current\|\|REPLACING\)return;/.test(fl) && /The upload dropped, so nothing was replaced/.test(fl));
  ok('6e: an email attachment that drops says so and goes on', /\}\)\.catch\(failed\);/.test(shell));
  ok('6f: an Undo on a to-do that didn\'t save says so', /That undo didn’t save/.test(shell));
  ok('6g: Sign out offline still signs this device out', /signOut\(\{ scope: 'local' \}\)/.test(shell));
}

restore();
globalThis.fetch = pg;
const failed = results.filter((x) => !x).length;
console.log(`\n════ ONE CLAIM (builder 737): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
