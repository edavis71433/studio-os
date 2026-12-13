// ── Google's speed score for each live site (builder item 380) ─────────────────────────
// Google's free PageSpeed test runs on each live site's home page every week and after a publish
// (ops/speed_scores.ts, one site a 15-minute run), and its newest score shows on Sites, in
// Website health and in the monthly report. Nothing here reaches Google: the answers are
// transcribed from the published response shape (lighthouseResult.categories.performance.score,
// 0 to 1, and the audits' numericValue), served by a stand-in, with the database in memory.
//   deno run --allow-read --allow-env --allow-net tests/presence/speed_score_380_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest();
Deno.env.delete('PSI_KEY'); Deno.env.delete('PSI_API_KEY');
const P = '../../supabase/functions/presence';
const S = await import(`${P}/lib/speed_score.ts`);
const { runSpeedScores, speedDeps, latestScores, speedSites } = await import(`${P}/ops/speed_scores.ts`);
const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);
const { foldSiteNumbers } = await import(`${P}/agency/site_numbers.ts`);
const { reportHtml } = await import(`${P}/ops/monthly_report.ts`);
const { reportPdf } = await import(`${P}/lib/report_pdf.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };

// ── Google's answer, as the API reference shapes it ──
const PSI = (score, over = {}) => ({
  id: 'https://example.test/',
  lighthouseResult: {
    finalUrl: 'https://example.test/', lighthouseVersion: '12.0.0',
    categories: { performance: { id: 'performance', score: score / 100 } },
    audits: {
      'largest-contentful-paint': { numericValue: over.lcp ?? 1850.4 },
      'cumulative-layout-shift': { numericValue: over.cls ?? 0.0213 },
      'total-blocking-time': { numericValue: over.tbt ?? 118.6 },
      'first-contentful-paint': { numericValue: 920 },
    },
  },
  loadingExperience: {},
});

// ═══ 1. pure: the address, the answer, the run ═══
{
  const u = new URL(S.psiAddress('https://marlows.example/', 'mobile'));
  ok('address: Google\'s v5 test, the home page, as a phone, the performance score only', u.origin + u.pathname === 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed' && u.searchParams.get('url') === 'https://marlows.example/' && u.searchParams.get('strategy') === 'mobile' && u.searchParams.get('category') === 'performance');
  ok('address: no key unless there is one (Google answers a few calls a day without)', !u.searchParams.has('key') && new URL(S.psiAddress('https://m.example/', 'desktop', 'k-1')).searchParams.get('key') === 'k-1');
  const sc = S.psiScore(PSI(94));
  ok('answer: the score is 0 to 100, from 0 to 1', sc.score === 94);
  ok('answer: the phone timings, as Lighthouse measured them', Math.round(sc.lcp) === 1850 && Math.abs(sc.cls - 0.0213) < 1e-9 && Math.round(sc.tbt) === 119);
  ok('answer: a page Google couldn\'t load has no score, never a zero', S.psiScore({ lighthouseResult: { runtimeError: { code: 'FAILED_DOCUMENT_REQUEST' }, categories: { performance: { score: null } } } }).score === null);
  ok('answer: nothing at all is no score', S.psiScore(null).score === null && S.psiScore({}).score === null);
  ok('problem: busy, too slow, couldn\'t load, turned down, in a few words', S.psiProblem(429, {}) === 'Google’s test was busy' && S.psiProblem(0, null, true) === 'Google’s test took too long'
    && S.psiProblem(200, { lighthouseResult: { runtimeError: { code: 'NO_FCP' } } }) === 'Google couldn’t load the page' && S.psiProblem(400, {}) === 'Google turned the test down' && S.psiProblem(500, {}) === 'Google’s test didn’t finish');
  const run = S.speedRun({ ok: true, body: PSI(88) }, { ok: true, body: PSI(99) });
  ok('run: both halves scored, the phone\'s timings kept, no problem', run.phones === 88 && run.computers === 99 && run.phones_lcp_ms === 1850 && run.phones_cls === 0.021 && run.phones_tbt_ms === 119 && run.problem === '');
  const half = S.speedRun({ ok: false, body: null, problem: S.psiProblem(429, {}) }, { ok: true, body: PSI(97) });
  ok('run: one half missing keeps the other, and says why', half.phones === null && half.computers === 97 && half.problem === 'phones: Google’s test was busy');
}

// ═══ 2. pure: who is due, and in what order ═══
{
  const now = Date.parse('2026-12-12T20:00:00Z');
  const site = (over = {}) => ({ id: 'a', url: 'https://a.example/', last_published_at: '2026-12-01T00:00:00Z', ...over });
  const run = (iso, scored = true) => ({ measured_at: iso, scored });
  ok('due: never tested is the first test', S.speedDue(site(), null, now, false) === 'first');
  ok('due: no run in the window but older ones exist is a weekly one', S.speedDue(site(), null, now, true) === 'weekly');
  ok('due: tested yesterday, nothing since: not due', S.speedDue(site(), run('2026-12-11T20:00:00Z'), now) === null);
  ok('due: a week to the minute since the last: weekly', S.speedDue(site(), run('2026-12-05T20:00:00Z'), now) === 'weekly');
  ok('due: published a minute ago: the new pages settle first', S.speedDue(site({ last_published_at: '2026-12-12T19:59:00Z' }), run('2026-12-11T20:00:00Z'), now) === null);
  ok('due: published four minutes ago: tested now, as a publish', S.speedDue(site({ last_published_at: '2026-12-12T19:56:00Z' }), run('2026-12-11T20:00:00Z'), now) === 'publish');
  ok('due: a run that didn\'t finish waits six hours', S.speedDue(site(), run('2026-12-12T15:00:00Z', false), now) === null && S.speedDue(site(), run('2026-12-12T13:59:00Z', false), now) === 'weekly');
  ok('due: …unless the site was published since, then it goes', S.speedDue(site({ last_published_at: '2026-12-12T19:50:00Z' }), run('2026-12-12T19:00:00Z', false), now) === 'publish');
  const latest = new Map([['w', run('2026-12-01T00:00:00Z')], ['p', run('2026-12-11T00:00:00Z')], ['o', run('2026-11-20T00:00:00Z')]]);
  const order = S.pickDue([site({ id: 'w' }), site({ id: 'n' }), site({ id: 'p', last_published_at: '2026-12-12T19:00:00Z' }), site({ id: 'o', last_published_at: '2026-11-01T00:00:00Z' }), site({ id: 'fresh', last_published_at: null })], latest, now, 10).map((x) => `${x.site.id}:${x.reason}`);
  ok('order: a publish first, then never tested, then the longest untested', order.join() === 'p:publish,fresh:first,n:first,o:weekly,w:weekly', order.join());
  ok('order: at most the limit', S.pickDue([site({ id: 'n' }), site({ id: 'm' })], new Map(), now, 1).length === 1);
}

// ═══ 3. pure: the words ═══
{
  ok('band: Google\'s bands', S.speedBand(90) === 'good' && S.speedBand(89) === 'fair' && S.speedBand(50) === 'fair' && S.speedBand(49) === 'poor');
  ok('day: the studio\'s own clock (Pacific): 3 am UTC on Dec 10 is Dec 9', S.speedDay('2026-12-10T03:00:00Z') === 'Dec 9' && S.speedDay('2026-12-10T03:00:00Z', true) === 'December 9' && S.speedDay('nope') === '');
  const good = S.speedCheck({ phones: 94, computers: 99, measured_at: '2026-12-09T18:00:00Z' });
  ok('health: the score is the title, both halves', good.title === 'Google’s speed score: 94 on phones, 99 on computers' && good.state === 'ok');
  ok('health: what it is, when it ran, and Google\'s own band', good.why === 'From Google’s free speed test of your home page on Dec 9. It runs every week and after each publish. Google calls 90 to 100 good.');
  const fair = S.speedCheck({ phones: 72, computers: 95, measured_at: '2026-12-09T18:00:00Z' });
  ok('health: 50 to 89 is fine to show, and says what usually costs points', fair.state === 'ok' && /Big photos are the usual reason for less\./.test(fair.why));
  const poor = S.speedCheck({ phones: 38, computers: 81, measured_at: '2026-12-09T18:00:00Z' });
  ok('health: under 50 on phones asks for a look', poor.state === 'attention' && /under 50 slow/.test(poor.why));
  ok('health: one half only', S.speedCheck({ phones: null, computers: 91, measured_at: '2026-12-09T18:00:00Z' }).title === 'Google’s speed score: 91 on computers');
  ok('report: the sentence', S.speedReportLine({ phones: 94, computers: 99, measured_at: '2026-12-09T18:00:00Z' }) === 'Google’s own speed test gave your home page 94 out of 100 on phones and 99 on computers on December 9. Google calls 90 and up good.');
  ok('report: nothing to say is nothing', S.speedReportLine(null) === null && S.speedReportLine({ phones: null, computers: null, measured_at: '2026-12-09T18:00:00Z' }) === null);
  const rows = [
    { phones: 80, computers: 90, measured_at: '2026-10-28T00:00:00Z' },
    { phones: 91, computers: 98, measured_at: '2026-11-20T00:00:00Z' },
    { phones: null, computers: null, measured_at: '2026-11-25T00:00:00Z' },
    { phones: 99, computers: 99, measured_at: '2026-12-02T00:00:00Z' },
  ];
  const nov = S.reportScore(rows, '2026-11-01T08:00:00Z', '2026-12-01T08:00:00Z');
  ok('report month: the newest scored run inside the month, never a later one or an empty one', nov.phones === 91 && nov.measured_at === '2026-11-20T00:00:00Z');
  ok('report month: a month with no run uses the one just before it', S.reportScore(rows.slice(0, 1), '2026-11-01T08:00:00Z', '2026-12-01T08:00:00Z').phones === 80);
  ok('report month: nothing within a month before it is nothing', S.reportScore(rows.slice(0, 1), '2027-01-01T08:00:00Z', '2027-02-01T08:00:00Z') === null);
  ok('newest: strings from the database count, empties don\'t', S.newestScore([{ phones: '88', computers: null, measured_at: '2026-12-01T00:00:00Z' }, { phones: null, computers: null, measured_at: '2026-12-05T00:00:00Z' }]).phones === 88);
}

// ═══ 4. the chore, against the stand-in Google and the in-memory database ═══
const A = '38000000-0000-4000-8000-00000000000a', B = '38000000-0000-4000-8000-00000000000b', W = '38000000-0000-4000-8000-00000000000c', X = '38000000-0000-4000-8000-00000000000d', D = '38000000-0000-4000-8000-00000000000e', OFF = '38000000-0000-4000-8000-00000000000f', NOWHERE = '38000000-0000-4000-8000-000000000010';
let calls = [], answer = () => ({ status: 200, body: PSI(93) }), clock = Date.parse('2026-12-12T20:00:00Z');
speedDeps.now = () => clock;
speedDeps.fetch = async (url) => {
  const u = new URL(url);
  calls.push({ host: u.host, path: u.pathname, url: u.searchParams.get('url'), strategy: u.searchParams.get('strategy'), key: u.searchParams.get('key') });
  const a = answer(u);
  if (a.throw) throw a.throw;
  return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'Content-Type': 'application/json' } });
};
const site = (id, over = {}) => ({ id, client_id: id, edition: 'presence', status: 'live', custom_domain: null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z', offline_at: null, ...over });
const world = (over = {}) => db.reset({
  presence_sites: [
    site(A, { custom_domain: 'marlows.example', domain_serving: 'latest' }),          // its own domain shows its latest publish
    site(B, { netlify_site_id: 'nf-b', last_published_at: null, status: 'ready' }),   // never published: nothing to test
    site(W, { edition: 'monitor', status: 'ready', last_published_at: null }),        // watched on its own host
    site(X, { edition: 'monitor', status: 'ready', last_published_at: null }),        // watched, no address known
    site(OFF, { custom_domain: 'off.example', offline_at: '2026-12-10T00:00:00Z' }),  // taken offline: a holding page
    site(NOWHERE),                                                                     // published, but no address of ours
    site(D, { custom_domain: 'paused.example', status: 'paused' }),
  ],
  presence_monitor_connections: [{ site_id: W, domain: 'www.oldsite.example', status: 'verified' }],
  presence_agency_clients: [],
  presence_speed_scores: [],
  ...over,
});
const kept = () => db.tables.presence_speed_scores;
{
  // which address is tested: only what visitors of that site really see
  const [P1, P2, P3, V1, V2, V3] = ['38000000-0000-4000-8000-000000000021', '38000000-0000-4000-8000-000000000022', '38000000-0000-4000-8000-000000000023', '38000000-0000-4000-8000-000000000024', '38000000-0000-4000-8000-000000000025', '38000000-0000-4000-8000-000000000026'];
  world({
    presence_sites: [
      site(A, { custom_domain: 'marlows.example', domain_serving: 'latest' }),
      site(P1, { custom_domain: 'parked.example', domain_serving: 'other', netlify_site_id: 'nf-p1' }),   // the domain shows a parking page
      site(P2, { custom_domain: 'oldcopy.example', domain_serving: 'old_copy' }),                     // an old copy, and no hosting name
      site(P3, { custom_domain: 'unchecked.example', domain_serving: null, netlify_site_id: 'nf-p3' }), // not checked yet
      site(V1, { edition: 'monitor', status: 'ready', last_published_at: null }),
      site(V2, { edition: 'monitor', status: 'ready', last_published_at: null }),
      site(V3, { edition: 'monitor', status: 'ready', last_published_at: null }),
    ],
    presence_monitor_connections: [
      { site_id: V1, domain: 'verified.example', status: 'verified' },
      { site_id: V2, domain: 'claimed.example', status: 'pending' },   // not verified: it may not be theirs
      { site_id: V3, domain: 'binned.example', status: 'verified' },
    ],
    presence_agency_clients: [{ site_id: V3, agency_id: 'ag', status: 'trashed' }, { site_id: V1, agency_id: 'ag', status: 'active' }],
  });
  const at = new Map((await speedSites()).map((x) => [x.id, x.url]));
  ok('address: a site\'s own domain only once it shows the latest publish', at.get(A) === 'https://marlows.example/');
  ok('address: a domain showing something else, or not checked yet, isn\'t tested: the hosting name is, which shows the latest publish', at.get(P1) === 'https://presence-380000000000.netlify.app/' && at.get(P3) === 'https://presence-380000000000.netlify.app/' && ![...at.values()].some((u) => /parked|unchecked|oldcopy/.test(u)));
  ok('address: a domain showing an old copy, with no hosting name, has nothing to test', !at.has(P2));
  ok('address: a watched site only at the address its watch verified, and never from a studio\'s Trash', at.get(V1) === 'https://verified.example/' && !at.has(V2) && !at.has(V3));
  db.failMethod.set('presence_agency_clients', 'GET');
  const blind = new Map((await speedSites()).map((x) => [x.id, x.url]));
  db.failMethod.delete('presence_agency_clients');
  ok('address: when the Trash can\'t be read, watched sites wait a run; ours are still tested', !blind.has(V1) && blind.get(A) === 'https://marlows.example/');
}
{
  // its place in the 15-minute job: after the clean-up in both chains, last of all in the default one
  const sys = Deno.readTextFileSync(new URL(`${P}/routes/system.ts`, import.meta.url));
  const chain = sys.slice(sys.indexOf('// ── The default tick'), sys.indexOf('// Terminal status reflects EVERY sweep'));
  const steps = [...chain.matchAll(/await step\('([a-z_]+)'/g)].map((m) => m[1]);
  const hygiene = sys.slice(sys.indexOf('hygiene: ['), sys.indexOf('const progress: Record<string, unknown> = { group: task };'));
  const group = [...hygiene.matchAll(/\['([a-z_]+)', \(\) =>/g)].map((m) => m[1]);
  const after = (list) => ['retention', 'upload_checks', 'media_gc', 'snapshot_gc'].every((c) => list.indexOf(c) >= 0 && list.indexOf(c) < list.indexOf('speed_scores'));
  ok('job: the default chain runs the speed test last of all, so its calls of up to 50 seconds never hold up the clean-up', steps.length > 40 && steps.at(-1) === 'speed_scores' && steps.filter((x) => x === 'speed_scores').length === 1 && after(steps), steps.slice(-6).join());
  ok('job: split mode runs it after the clean-up too', group.length > 10 && group.filter((x) => x === 'speed_scores').length === 1 && after(group), group.slice(-6).join());
}
{
  world();
  calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/presence_speed_scores') ? new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }), { status: 404 }) : realFetch(url, init));
  const before = await runSpeedScores(1);
  globalThis.fetch = realFetch;
  ok('before migration 0530: the run skips and says so, and Google is never asked', before.skipped_unmigrated === true && calls.length === 0, JSON.stringify(before));
}
{
  world();
  calls = [];
  const r = await runSpeedScores(1);
  ok('first run: one site tested, scored, kept', r.tested === 1 && r.scored === 1 && !r.failed && kept().length === 1, JSON.stringify(r));
  const row = kept()[0];
  ok('…the published site at its own domain, never tested before: "first"', row.site_id === A && row.url === 'https://marlows.example/' && row.reason === 'first');
  ok('…both halves at once, the home page as a phone and as a computer', calls.length === 2 && calls.every((c) => c.host === 'www.googleapis.com' && c.url === 'https://marlows.example/') && calls.map((c) => c.strategy).sort().join() === 'desktop,mobile');
  ok('…no key was sent, none being set', calls.every((c) => c.key === null));
  ok('…the scores and the phone\'s timings kept', row.phones === 93 && row.computers === 93 && row.phones_lcp_ms === 1850 && row.problem === '');
  calls = [];
  const r2 = await runSpeedScores(1);
  ok('second run: the watched site next, at its own address', r2.tested === 1 && kept()[1].site_id === W && kept()[1].url === 'https://www.oldsite.example/', JSON.stringify(kept()[1]));
  const r3 = await runSpeedScores(1);
  ok('third run: nothing else is due; a draft, a site taken offline, a paused one, a watched one with no address and one with no address of ours are never tested', r3.none_due === true && kept().length === 2 && !kept().some((k) => [B, X, OFF, D, NOWHERE].includes(k.site_id)), JSON.stringify(r3));

  // a publish: it waits for the pages to settle, then goes first
  clock += 3_600_000;
  db.tables.presence_sites.find((s) => s.id === A).last_published_at = new Date(clock - 60_000).toISOString();
  calls = [];
  ok('a publish a minute ago: not yet', (await runSpeedScores(1)).none_due === true && calls.length === 0);
  clock += 3 * 60_000;
  const p = await runSpeedScores(1);
  ok('…three minutes on, tested as a publish', p.tested === 1 && kept().at(-1).site_id === A && kept().at(-1).reason === 'publish');

  // a week passes: both are due, one a run, the longest untested first
  clock += 7 * 86_400_000 + 60_000;
  Deno.env.set('PSI_KEY', 'studio-key');
  calls = [];
  await runSpeedScores(1);
  ok('a week on: the one longest untested goes first (the watched site), weekly', kept().at(-1).site_id === W && kept().at(-1).reason === 'weekly');
  ok('…and with PSI_KEY set, the calls carry the studio\'s key', calls.length === 2 && calls.every((c) => c.key === 'studio-key'));
  Deno.env.delete('PSI_KEY');
  await runSpeedScores(1);
  ok('…the next run takes the other', kept().at(-1).site_id === A && kept().at(-1).reason === 'weekly');

  // Google busy: kept with its reason, not a failure of ours, tried again after six hours
  clock += 7 * 86_400_000 + 60_000;
  answer = () => ({ status: 429, body: { error: { code: 429, message: 'Quota exceeded' } } });
  const busy = await runSpeedScores(1);
  const b = kept().at(-1);
  ok('Google busy: the run is kept with no score and its reason, and the 15-minute job isn\'t marked failed', busy.tested === 1 && busy.scored === 0 && !busy.failed && b.phones === null && b.computers === null && b.problem === 'phones: Google’s test was busy; computers: Google’s test was busy', JSON.stringify(b));
  answer = () => ({ status: 200, body: PSI(97) });
  const sameSite = b.site_id, busyRuns = kept().filter((k) => k.site_id === sameSite).length;
  await runSpeedScores(2);
  ok('…the other site is still tested, but not the busy one within six hours', kept().at(-1).site_id !== sameSite && kept().filter((k) => k.site_id === sameSite).length === busyRuns);
  const n = kept().length;
  await runSpeedScores(1);
  ok('…so the next run has nothing to do', kept().length === n);
  clock += 6 * 3_600_000;
  await runSpeedScores(1);
  ok('…six hours on, the busy one is tried again, and scored', kept().at(-1).site_id === sameSite && kept().at(-1).phones === 97);

  // a call that never answers
  clock += 7 * 86_400_000 + 60_000;
  answer = () => ({ throw: Object.assign(new Error('timed out'), { name: 'TimeoutError' }) });
  await runSpeedScores(1);
  ok('a test that takes too long is kept with that reason, never thrown', /took too long/.test(kept().at(-1).problem));
  answer = () => ({ status: 200, body: PSI(93) });
}
{
  // our own trouble is a failure the 15-minute job reports
  world();
  db.failMethod.set('presence_speed_scores', 'POST');
  const f = await runSpeedScores(1);
  ok('a run that can\'t be kept is counted failed', f.failed === 1 && f.tested === 0, JSON.stringify(f));
  db.failMethod.delete('presence_speed_scores');
}
{
  // a year and more of runs: the old ones go once something is tested, never on an idle run
  world({ presence_speed_scores: [
    { site_id: W, measured_at: '2025-10-01T00:00:00Z', url: 'x', reason: 'weekly', phones: 70, computers: 80, problem: '' },
    { site_id: W, measured_at: new Date(clock - 86_400_000).toISOString(), url: 'x', reason: 'weekly', phones: 90, computers: 95, problem: '' },
  ] });
  await runSpeedScores(1);
  ok('runs older than 400 days are cleared after a test', !kept().some((k) => k.measured_at === '2025-10-01T00:00:00Z') && kept().length === 2);
  const latest = await latestScores([A, W, B]);
  ok('latest: the newest scored run of each site asked for', latest.get(A)?.phones === 93 && latest.get(W)?.phones === 90 && !latest.has(B));
}

// ═══ 5. where it shows ═══
{
  const L = (step, state) => ({ step, state });
  const base = {
    now: '2026-12-12T20:00:00Z', site_status: 'live', has_unpublished_changes: false, publish_failed: false, last_published_at: '2026-12-01T00:00:00Z',
    missing_count: 0, missing_href: null, scheduled: false, launch: [L('Website published', 'done')], connections: [], contact_form_working: false, versions_saved: true, domain: 'marlows.example',
    speed_check_href: 'https://tools.example/site-review?url=x',
  };
  const speedCat = (h) => (h.categories.find((c) => c.key === 'speed') || { checks: [] }).checks;
  const good = buildWebsiteHealth({ ...base, google_speed: { phones: 94, computers: 99, measured_at: '2026-12-09T18:00:00Z' } });
  ok('Website health: the score is a check under Speed, working', speedCat(good).length === 1 && speedCat(good)[0].title === 'Google’s speed score: 94 on phones, 99 on computers' && speedCat(good)[0].state === 'ok');
  const poor = buildWebsiteHealth({ ...base, google_speed: { phones: 31, computers: 77, measured_at: '2026-12-09T18:00:00Z' } });
  ok('Website health: a poor score is one thing to look at, with the free review that says why', poor.attention_count === 1 && speedCat(poor)[0].action_label === 'Find what slows it' && speedCat(poor)[0].action_href === base.speed_check_href);
  ok('Website health: never tested, nothing is said (no guess)', speedCat(buildWebsiteHealth({ ...base })).length === 0 && speedCat(buildWebsiteHealth({ ...base, google_speed: null })).length === 0);
  ok('Website health: a site not published yet shows no old score', speedCat(buildWebsiteHealth({ ...base, site_status: 'never_published', google_speed: { phones: 90, computers: 90, measured_at: '2026-12-09T18:00:00Z' } })).length === 0);
}
{
  const site = (id, over = {}) => ({ id, client_id: 'c-' + id, edition: 'presence', status: 'live', last_published_at: '2026-06-01T00:00:00Z', ...over });
  const base = { month: '2026-11', prior: '2026-10', nowIso: '2026-12-12T20:00:00Z', counterOff: new Set(), connected: new Set(), visits: [], visitsReady: true, clicks: [], health: [] };
  const sites = [site('live'), site('draft', { status: 'ready', last_published_at: null }), site('watch', { edition: 'monitor', status: 'ready', last_published_at: null }), site('quiet')];
  const speeds = [
    { site_id: 'live', phones: 88, computers: 97, measured_at: '2026-12-10T00:00:00Z' },
    { site_id: 'live', phones: 70, computers: 90, measured_at: '2026-12-01T00:00:00Z' },
    { site_id: 'watch', phones: 41, computers: null, measured_at: '2026-12-11T00:00:00Z' },
    { site_id: 'live', phones: null, computers: null, measured_at: '2026-12-11T12:00:00Z' },
  ];
  const out = foldSiteNumbers({ ...base, sites, speeds });
  ok('Sites: each live site\'s newest score, an empty run never hiding a scored one', JSON.stringify(out.live.speed) === JSON.stringify({ phones: 88, computers: 97, at: '2026-12-10T00:00:00Z' }) && out.live.speed_why === null);
  ok('Sites: a watched site on its own host shows its score too', out.watch.speed?.phones === 41 && out.watch.speed?.computers === null);
  ok('Sites: a draft waits until it goes live; a live site not tested yet says so', out.draft.speed_why === 'not_live' && out.quiet.speed === null && out.quiet.speed_why === 'not_checked');
  ok('Sites: before 0530, not ready; a failed read, couldn\'t read; never a zero', foldSiteNumbers({ ...base, sites, speeds: [], speedReady: false }).live.speed_why === 'not_ready' && foldSiteNumbers({ ...base, sites, speeds: null }).live.speed_why === 'unavailable');
  ok('Sites: a caller that didn\'t read speeds adds nothing', !('speed' in foldSiteNumbers({ ...base, sites }).live));
}
{
  const d = {
    month: '2026-11', monthLabel: 'November 2026', visitors: 120, pageviews: 300, truncated: false, enquiries: 3, topPages: [], publishes: 1, lastPublishedAt: '2026-11-20T00:00:00Z',
    address: 'https://marlows.example', siteName: 'Marlow’s Kitchen', priorLabel: 'October', priorVisitors: 100, search: null, followed: [], ai: null, reviews: null, health: null, speed: null,
    googleSpeed: { phones: 92, computers: 99, measured_at: '2026-11-20T18:00:00Z' }, maps: null, contacts: null, drop: null,
  };
  const r = reportHtml(d, { studioName: 'A studio', note: '' });
  ok('report: How fast it loads carries Google\'s score, though no visitor reported a speed', r.html.includes('<strong>How fast it loads</strong>') && r.html.includes('Google’s own speed test gave your home page 92 out of 100 on phones and 99 on computers on November 20.'));
  ok('report: it rides the Website health switch', !reportHtml(d, { studioName: 'A studio', note: '', off: ['health'] }).html.includes('speed test'));
  ok('report: no score, no line', !reportHtml({ ...d, googleSpeed: null }, { studioName: 'A studio', note: '' }).html.includes('How fast it loads'));
  let bytes = null;
  try { bytes = reportPdf(d, { studioName: 'A studio', clientName: null, siteName: 'Marlow’s Kitchen' }); } catch (e) { bytes = String(e); }
  ok('report PDF: drawn with the score in it', bytes instanceof Uint8Array && bytes.length > 1000, typeof bytes === 'string' ? bytes : '');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ SPEED SCORE, ITEM 380: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
