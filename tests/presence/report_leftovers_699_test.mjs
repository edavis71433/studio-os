// ── Builder items 699 and 678, what was left of them ─────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/report_leftovers_699_test.mjs
// 699 (F447): visits are deleted after six months, so a report older than that could still read "0 visits", or a part
// of them, when the copy kept as it went out was missing or couldn't be read. Not known is said as not known.
// 699 (F172): a copy of the Google listing outlives its connection by up to 21 days. The report's own suggestion, and
// the studio's list it comes from, still counted that copy's "waiting for a reply" as today's.
// 678: the platform's own copy of "a site is down" went out with nothing waiting for it, so a run that ended first cut
// it off; and it said "the studio has been told" whether it had or not.
// The real routes and rounds on the strict pretend database. What the Search tab does with an old copy:
// tests/e2e/listing-copy-699.spec.ts. Fake names only.
import { db, out, world, client, front, quiet, settled, stored, tally } from './elsewhere_world.mjs';

const S = '../../supabase/functions/presence/';
const MR = await import(S + 'ops/monthly_report.ts');
const { doNextFacts } = await import(S + 'agency/do_next.ts');
const H = await import(S + 'monitor/heartbeat.ts');
const { ok, done } = tally();
const J = (x) => JSON.stringify(x);
const T = () => db.tables;
const NOW = '2026-12-22T18:00:00Z';

// the count of the month before is a database function: what it answers, by month
let before = {};
const world0 = globalThis.fetch;
globalThis.fetch = (url, init) => String(url).includes('/rpc/presence_month_visitors')
  ? Promise.resolve(new Response(J(Object.entries(before).map(([month, visitors]) => ({ month, visitors }))), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  : world0(url, init);
const visit = (ws, ts, who, over = {}) => ({ site_id: ws, ts, kind: 'pageview', path: '/', visitor_hash: who, ref_host: '', utm_source: '', device: 'phone', country: 'US', ...over });
const REPORTS = '__monthly_report_copies__';
/** A website hosted here whose reports of these months went out. */
function salon(months, o = {}) {
  const c = client({ name: 'Cedar Salon', hosted: true, domain: 'cedar.example', report: { enabled: true, last_month: '2026-11', sent_months: months } });
  T().presence_visits = o.visits ? o.visits(c.ws) : [];
  if (o.copies) T().presence_sales_templates.push({ id: crypto.randomUUID(), site_id: c.ws, kind: 'proposal', name: REPORTS, title: '', body: J({ months: o.copies }), deleted_at: null, updated_at: '2026-12-05T00:00:00+00:00', created_by: 'monthly-report' });
  return c;
}
const pdf = (c, month) => front(() => MR.handleClientReportPdf(c.site(), month, {}));
const NOT_KNOWN = /We keep visits for six months, so how many people came in \w+ isn.{1,4}t known any more\./;   // the PDF writes its apostrophe its own way
const visitsBox = (r) => /(^| )Visits /.test(r.pdf);

// ═══ 1. An old report with no copy of its own ═══
{
  before = { '2026-02': 40 };
  world(NOW);
  const c = salon(['2026-11', '2026-03']);   // March: nine months ago, its visits long gone
  const r = await pdf(c, '2026-03');
  ok('March’s report, its visits gone: it never says 0 visits', r.status === 200 && !visitsBox(r) && !/down 100%/.test(r.pdf), r.pdf.slice(0, 500));
  ok('…it says they aren’t known, and why', NOT_KNOWN.test(r.pdf) && /March/.test(r.pdf), r.pdf.slice(0, 500));
  ok('…and the rest of the month is still there', /Enquiries/.test(r.pdf) && !/Phone and email taps/.test(r.pdf) && !/What people read most/.test(r.pdf), r.pdf.slice(0, 500));
}
{
  // June began 204 days ago, and visits of its last week are still kept: a part is no count of the month
  before = {};
  world(NOW);
  const c = salon(['2026-06'], { visits: (ws) => ['a', 'b', 'c'].map((w) => visit(ws, '2026-06-28T18:00:00+00:00', w)) });
  const r = await pdf(c, '2026-06');
  ok('a month that is half gone: what is left of it isn’t called the month', r.status === 200 && !visitsBox(r) && NOT_KNOWN.test(r.pdf), r.pdf.slice(0, 500));
  T().presence_sales_templates.find((x) => x.name === '__monthly_report__').body = J({ enabled: true, sent_months: ['2026-06'] });
  const kept = await quiet(() => MR.backfillCopies(c.site(), ['2026-06'], 'America/Los_Angeles'));
  ok('…nor kept as it, for later', kept === 0 && !stored(c.ws, REPORTS), J([kept, stored(c.ws, REPORTS)]));
}
{
  // July began 174 days ago: all of it is there. June, the month before, isn't
  before = { '2026-06': 1 };
  world(NOW);
  const c = salon(['2026-07'], { visits: (ws) => ['a', 'b', 'c', 'd'].map((w, i) => visit(ws, `2026-07-1${i}T18:00:00+00:00`, w)).concat(visit(ws, '2026-07-10T18:05:00+00:00', 'a', { kind: 'phone' }),
    // the month is the studio's own: 11:30 PM on June 30 in Burbank isn't July's, and 10 PM on July 31 is
    visit(ws, '2026-07-01T06:30:00+00:00', 'june'), visit(ws, '2026-08-01T05:00:00+00:00', 'july')) });
  const r = await pdf(c, '2026-07');
  ok('a month whose visits are all still kept: they are counted, on the studio’s clock', visitsBox(r) && /Visits 5 /.test(r.pdf) && !NOT_KNOWN.test(r.pdf), r.pdf.slice(0, 500));
  ok('…and not set against a month before that is half gone', !/new since June|on June|the same as June/.test(r.pdf), r.pdf.slice(0, 500));
}
{
  // August: its month before is whole, so the change is said as ever
  before = { '2026-07': 2 };
  world(NOW);
  const c = salon(['2026-08'], { visits: (ws) => ['a', 'b', 'c'].map((w) => visit(ws, '2026-08-12T18:00:00+00:00', w)) });
  const r = await pdf(c, '2026-08');
  ok('a month with the one before it whole: up or down, as before', /Visits 3 up 50% on July/.test(r.pdf), r.pdf.slice(0, 500));
}

// ═══ 2. The copy kept as it went out ═══
const SENT = { month: '2026-03', monthLabel: 'March 2026', visitors: 431, pageviews: 902, truncated: false, enquiries: 4, topPages: [], publishes: 2, lastPublishedAt: '2026-03-20T18:00:00.000Z', address: 'https://cedar.example',
  siteName: 'Cedar Salon', priorLabel: 'February', priorVisitors: 400, search: null, followed: [], ai: null, reviews: null, health: null, speed: null, googleSpeed: null, maps: null, contacts: null, drop: null };
{
  before = {};
  world(NOW);
  const c = salon(['2026-11', '2026-03'], { copies: { '2026-03': SENT, '2026-11': { ...SENT, month: '2026-11', monthLabel: 'November 2026', visitors: 512, priorLabel: 'October', priorVisitors: null } }, visits: (ws) => [visit(ws, '2026-11-12T18:00:00+00:00', 'a')] });
  const r = await pdf(c, '2026-03');
  ok('an old month with its copy: drawn as it went out', r.status === 200 && /Visits 431 up 8% on February/.test(r.pdf) && !NOT_KNOWN.test(r.pdf), r.pdf.slice(0, 400));
  for (const month of ['2026-03', '2026-11']) {
    out.refuse = [{ method: 'GET', has: `name=eq.${REPORTS}` }];
    const x = await pdf(c, month);
    ok(`${month}: its copy can’t be read just now: it says to try again, and draws no other numbers in its place`, x.status === 502 && x.body?.error === 'read_failed', J([x.status, x.body, x.pdf.slice(0, 300)]));
    out.refuse = [];
  }
  ok('…and a moment later it is there', /Visits 512/.test((await pdf(c, '2026-11')).pdf));
}

// ═══ 3. A copy of the Google listing whose connection has stopped ═══
{
  world(NOW);
  const c = client({ name: 'Cedar Salon', hosted: true, domain: 'cedar.example' });
  const copy = (fetched_at) => { T().presence_connected_data = [{ site_id: c.ws, provider_key: 'google_business_profile', data: { label: 'your Google listing', rating: 4.6, unreplied_reviews: 3 }, fetched_at }]; };
  const waiting = async () => (await quiet(() => doNextFacts(c.site(), async () => ({})))).reviews.googleUnreplied;
  const suggested = async () => (await quiet(() => MR.proposalFor(c.site(), MR.normalizeReportSetting({ enabled: true, propose: { mode: 'auto' } }), '2026-11', NOW, true))).options.filter((o) => o.key === 'reviews:google').length;
  copy('2026-12-21T07:00:00+00:00');
  ok('read yesterday: three reviews wait for a reply, on the studio’s list and in the report', (await waiting()) === 3 && (await suggested()) === 1, J([await waiting(), await suggested()]));
  copy('2026-12-12T07:00:00+00:00');
  ok('last read ten days ago: what waited then isn’t said to wait now', (await waiting()) === 0 && (await suggested()) === 0, J([await waiting(), await suggested()]));
  copy(null);
  ok('…nor from a copy that doesn’t say when it was read', (await waiting()) === 0, J(await waiting()));
}

// ═══ 4. The platform's own copy of "a site is down" ═══
{
  const OPS = 'ops@platform.test';
  Deno.env.set('OPS_ALERT_EMAIL', OPS);
  world(NOW);
  const c = client({ name: 'Marlow Studio', hosted: true, domain: 'marlow.example', streak: 2 });
  const down = () => quiet(() => H.notifyConfirmedDown({ ...c.site(), client_id: c.cid }, 'https://marlow.example'));
  const opsMail = () => out.mails.find((m) => m.to === OPS);
  // the email service takes the platform's copy and holds its answer: the round waits, as for the two emails before it
  let release = () => {}, over = false;
  const held = new Promise((r) => { release = r; });
  out.onMail = (m) => (m.to === OPS ? held : null);
  const round = down().then(() => { over = true; });
  await settled(() => !!opsMail());
  ok('the platform’s copy is on its way', !!opsMail(), J(out.mails.map((m) => m.to)));
  ok('…and nothing ends before it has gone', over === false);
  release(); await round;
  ok('…and then the round is over', over === true);
  ok('…it says the studio has been told, as it has', /The studio has been told/.test(opsMail().html) && out.mails.some((m) => m.to === 'owner@studio.test'), opsMail()?.html);

  world('2026-12-24T18:00:00Z');
  const lost = client({ name: 'Cedar Salon', email: 'cedar@client.test', hosted: true, domain: 'cedar.example', streak: 2 });
  const cedar = () => quiet(() => H.notifyConfirmedDown({ ...lost.site(), client_id: lost.cid }, 'https://cedar.example'));
  out.onMail = (m) => { if (m.to === 'cedar@client.test') throw new TypeError('connection refused'); };
  await cedar();
  ok('the owner’s email didn’t go: it says that, not that they were emailed', /The studio has been told; the email to the owner didn’t go;/.test(opsMail()?.html || ''), opsMail()?.html);
  world('2026-12-25T18:00:00Z');
  const heard = client({ name: 'Fern Yoga', email: 'fern@client.test', hosted: true, domain: 'fern.example', streak: 2 });
  await quiet(() => H.notifyConfirmedDown({ ...heard.site(), client_id: heard.cid }, 'https://fern.example'));
  ok('…and one that went is said as gone', /The studio has been told, and the owner was emailed;/.test(opsMail()?.html || '') && out.mails.some((m) => m.to === 'fern@client.test'), opsMail()?.html);

  world('2026-12-23T18:00:00Z');
  const lone = client({ name: 'On Their Own', hosted: true, domain: 'theirs.example', streak: 2 });
  T().presence_agency_clients = []; T().presence_service_links = [];
  await quiet(() => H.notifyConfirmedDown({ ...lone.site(), client_id: lone.cid }, 'https://theirs.example'));
  ok('nobody looks after it: the platform isn’t told that somebody knows', !!opsMail() && !/has been told/.test(opsMail().html) && /No studio could be told/.test(opsMail().html), opsMail()?.html);
  Deno.env.delete('OPS_ALERT_EMAIL');
}
done();
