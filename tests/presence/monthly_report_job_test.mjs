// ── Nov 2026 review: the monthly report job, run against a stubbed database ──
//   deno run --allow-read --allow-env tests/presence/monthly_report_job_test.mjs
// One send per client per month even when two runs overlap; the month is claimed
// before the send and only the month mark is written, so a switch flipped during
// the send stays flipped; a client who can't be emailed is skipped once, with the
// reason, and is not a failure; a send that fails is tried again, three times at
// most; replies go to the studio's site; the busy-day check runs once a day and
// says nothing when its read fails or is cut off. No Supabase, no email leaves.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example', RESEND_KEY: 're_test_unused', RESEND_INBOUND_DOMAIN: 'reply.example.com' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const CLIENT_SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const STUDIO_SITE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const CLIENT_ID = 'cccccccc-3333-4333-8333-cccccccccccc';
const NAME = '__monthly_report__';

// ── the world ──
let row, clientEmail, suppressed, resendOk, sends, onSend, visitsPages, visitsFail;
let siteOver = {}, clientReads = 0;   // item 200: the client site as stored, and how often the client's record was read
let zone = null; const visitReads = [];   // D7: the client site's own clock (null: no row, the default), and the visit windows read
let clock = 0;
const stamp = () => new Date(Date.UTC(2026, 10, 1, 0, 0, 0, ++clock)).toISOString();
function reset(setting) {
  row = { id: 'row-1', site_id: CLIENT_SITE, body: JSON.stringify(setting), updated_at: stamp() };
  clientEmail = 'owner@client.example'; suppressed = null; resendOk = true; sends = []; onSend = null; visitsPages = []; visitsFail = false;
  siteOver = {}; clientReads = 0;
}
const stored = () => JSON.parse(row.body);
const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.resend.com') {
    const body = JSON.parse(init.body);
    sends.push(body);
    if (onSend) onSend();
    return resendOk ? reply({ id: 'em_1' }) : reply({ message: 'down' }, 500);
  }
  if (u.hostname !== 'stub.local') return reply({}, 404);
  const table = u.pathname.replace('/rest/v1/', '');
  const q = decodeURIComponent(u.search);
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
  if (table === 'presence_sales_templates') {
    if (method === 'GET') return reply(q.includes(`name=eq.${NAME}`) ? [row] : []);
    if (method === 'PATCH') {
      const want = u.searchParams.get('updated_at');   // the compare-and-swap reserved_store uses
      if (want && want !== `eq.${row.updated_at}`) return reply([]);
      const b = JSON.parse(init.body); row = { ...row, body: b.body, updated_at: stamp() };
      return reply([{ id: row.id }]);
    }
    return reply([]);
  }
  if (table === 'presence_sites') return reply([{ id: CLIENT_SITE, client_id: CLIENT_ID, status: 'live', edition: 'presence', custom_domain: 'client.example', ...siteOver }]);
  if (table === 'clients') { clientReads++; return reply([{ email: clientEmail, name: 'A client' }]); }
  if (table === 'suppressed_emails') return reply(suppressed ? [{ reason: suppressed }] : []);
  if (table === 'presence_service_links') return reply([{ agency_site_id: STUDIO_SITE }]);
  if (table === 'presence_identity') return reply([{ business_name: 'The Studio' }]);
  if (table === 'presence_locations') return reply(zone ? [{ site_id: CLIENT_SITE, timezone: zone }] : []);
  if (table === 'presence_visits') {
    visitReads.push(q);
    if (visitsFail) return reply({ message: 'boom' }, 500);
    const off = Number(u.searchParams.get('offset') || 0), lim = Number(u.searchParams.get('limit') || 1000);
    return reply(visitsPages.slice(off, off + lim));
  }
  return reply([]);
};

const P = '../../supabase/functions/presence';
const { withClock } = await import('./clock.mjs');
const { runMonthlyReports } = await import(`${P}/ops/monthly_report.ts`);
const { runTrafficSpikes } = await import(`${P}/ops/traffic_spikes.ts`);
const { svcPages } = await import(`${P}/lib/db.ts`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const DEC2 = '2026-12-05T18:00:00.000Z';   // November's report is due (item 266: the 4th to 6th; ten in the morning in Los Angeles, builder item 751)

// one send, replies to the studio
reset({ enabled: true, note: 'Thanks', last_month: '2026-10' });
{
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  const s = stored();
  ok('a due report is sent once', r.sent === 1 && sends.length === 1, JSON.stringify(r));
  ok('…and recorded as sent for November, the gate set', s.last_month === '2026-11' && s.last_result?.status === 'sent' && s.last_result?.month === '2026-11');
  ok('…and November joins the months the client’s shelf lists (item 179)', JSON.stringify(s.sent_months) === JSON.stringify(['2026-11']), JSON.stringify(s.sent_months));
  ok('replies go to the studio’s site, not the client’s', sends[0].reply_to === `${STUDIO_SITE}@reply.example.com`, String(sends[0].reply_to));
  ok('the next run sends nothing', (await quiet(() => runMonthlyReports(20, DEC2))).sent === 0 && sends.length === 1);
}

// two runs at once
reset({ enabled: true, note: '', last_month: '2026-10' });
{
  const [a, b] = await quiet(() => Promise.all([runMonthlyReports(20, DEC2), runMonthlyReports(20, DEC2)]));
  ok('two overlapping runs send one email', sends.length === 1 && a.sent + b.sent === 1, `${sends.length} ${a.sent} ${b.sent}`);
}

// the studio switches it off while the email is going
reset({ enabled: true, note: 'Old line', last_month: '2026-10' });
onSend = () => { const s = stored(); row = { ...row, body: JSON.stringify({ ...s, enabled: false, note: 'New line' }), updated_at: stamp() }; };
await quiet(() => runMonthlyReports(20, DEC2));
{
  const s = stored();
  ok('a switch flipped during the send stays flipped, and the new line stays', s.enabled === false && s.note === 'New line', JSON.stringify(s));
  ok('…and the send is still recorded', s.last_result?.status === 'sent' && s.last_month === '2026-11');
}

// switched off before the run: claimed nothing, sent nothing
reset({ enabled: true, note: '', last_month: '2026-10' });
{
  // the list read sees "on", but by the claim the studio has switched it off
  const listed = row;
  row = { ...row, body: JSON.stringify({ enabled: false, note: '', last_month: '2026-10' }), updated_at: stamp() };
  const realRow = row; row = listed;
  const origFetch = globalThis.fetch; let first = true;
  globalThis.fetch = async (url, init) => { const r = await origFetch(url, init); if (first && String(url).includes(`name=eq.${NAME}`) && String(url).includes('select=site_id,body')) { first = false; row = realRow; } return r; };
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  globalThis.fetch = origFetch;
  ok('a report switched off before the claim is not sent', r.sent === 0 && sends.length === 0 && stored().enabled === false, JSON.stringify(r));
}

// no email on their record
reset({ enabled: true, note: '', last_month: '2026-10' });
clientEmail = null;
{
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  const s = stored();
  ok('a client with no email is skipped, not a failure', r.failures === 0 && r.unreachable === 1 && sends.length === 0, JSON.stringify(r));
  ok('…with the reason saved for the card', s.last_result?.status === 'skipped' && s.last_result?.reason === 'no_email' && s.last_month === '2026-11');
  ok('…and a skipped month never reaches the client’s shelf', !(s.sent_months || []).length);
  ok('…and not tried again every tick', (await quiet(() => runMonthlyReports(20, DEC2))).unreachable === 0);
}

// ── item 200 (review file 06, finding 60): the report waits until the website is live ──
reset({ enabled: true, note: '', last_month: '2026-10' });
siteOver = { status: 'ready', last_published_at: null, custom_domain: null }; visitReads.length = 0;
{
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  const s = stored();
  ok('a site that isn’t live yet gets no report', sends.length === 0 && r.sent === 0 && r.failures === 0 && r.waiting === 1, JSON.stringify(r));
  ok('…the month is marked skipped with the reason, for the card', s.last_month === '2026-11' && s.last_result?.status === 'skipped' && s.last_result?.reason === 'not_live', JSON.stringify(s.last_result));
  ok('…nothing else is read for it, not even the client’s record', clientReads === 0 && visitReads.length === 0, `${clientReads} ${visitReads.length}`);
  ok('…it stays on, so the first report goes the month after it goes live', s.enabled === true && !(s.sent_months || []).length);
  ok('…and the next run does nothing', JSON.stringify(await quiet(() => runMonthlyReports(20, DEC2))) === JSON.stringify({ sent: 0, skipped: 1, unreachable: 0, failures: 0 }) && sends.length === 0);
  // live since: the next month's report goes as usual
  siteOver = { status: 'live', last_published_at: '2026-12-10T18:00:00.000Z' };
  const jan = await quiet(() => runMonthlyReports(20, '2027-01-05T18:00:00.000Z'));
  ok('once live, the next month’s report goes out', jan.sent === 1 && sends.length === 1 && stored().last_result?.status === 'sent' && stored().last_month === '2026-12', JSON.stringify(jan));
}
for (const [what, over] of [['a site on the client’s own host (watched, never published here)', { edition: 'monitor', status: 'ready', last_published_at: null }], ['a site published before and paused since', { status: 'paused', last_published_at: '2026-06-01T00:00:00.000Z' }]]) {
  reset({ enabled: true, note: '', last_month: '2026-10' });
  siteOver = over;
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  ok(`${what} counts as live and gets its report`, r.sent === 1 && sends.length === 1 && !r.waiting, JSON.stringify(r));
}
{
  const { reportSiteLive } = await import(`${P}/ops/monthly_report.ts`);
  ok('live: published, a live status, or on its own host; not: a draft, a ready site, nothing', reportSiteLive({ status: 'live' }) && reportSiteLive({ status: 'ready', last_published_at: '2026-01-01T00:00:00Z' }) && reportSiteLive({ edition: 'monitor', status: 'provisioning' })
    && !reportSiteLive({ status: 'draft' }) && !reportSiteLive({ status: 'ready', last_published_at: null, edition: 'presence' }) && !reportSiteLive(null));
}

// unsubscribed, bounced
for (const [reason, word] of [['opt_out', 'unsubscribed'], ['bounce', 'bounced']]) {
  reset({ enabled: true, note: '', last_month: '2026-10' });
  suppressed = reason;
  const r = await quiet(() => runMonthlyReports(20, DEC2));
  ok(`a client on the do-not-send list (${reason}) is skipped as "${word}"`, r.failures === 0 && sends.length === 0 && stored().last_result?.reason === word, JSON.stringify(r));
}

// a send that fails
reset({ enabled: true, note: '', last_month: '2026-10' });
resendOk = false;
{
  const r1 = await quiet(() => runMonthlyReports(20, DEC2));
  ok('a failed send counts as a failure and lets the month go again', r1.failures === 1 && stored().last_month === '2026-10' && stored().tries?.count === 1, JSON.stringify(stored()));
  await quiet(() => runMonthlyReports(20, DEC2));
  const r3 = await quiet(() => runMonthlyReports(20, DEC2));
  const s = stored();
  ok('after three tries the month is given up, said so', r3.failures === 1 && s.last_month === '2026-11' && s.last_result?.status === 'failed' && sends.length === 3, JSON.stringify(s));
  ok('…and the fourth run does nothing', (await quiet(() => runMonthlyReports(20, DEC2))).failures === 0 && sends.length === 3);
}
reset({ enabled: true, note: '', last_month: '2026-10' });
resendOk = false;
await quiet(() => runMonthlyReports(20, DEC2));
resendOk = true;
await quiet(() => runMonthlyReports(20, DEC2));
ok('a send that works on the second try is recorded as sent, the tries cleared', stored().last_result?.status === 'sent' && stored().tries === null && sends.length === 2);

// not the first days of the month
reset({ enabled: true, note: '', last_month: '2026-10' });
// D7: midnight UTC on the 4th is still the 3rd west of London (Los Angeles is 4pm on the 3rd), so the
// day after the first days everywhere is the 5th: twelve hours behind UTC is then the 4th. The day after the 6th is read too,
// for a month that was tried and not finished (builder item 701)
ok('after the 7th nothing is read or sent', (await quiet(() => runMonthlyReports(20, '2026-12-09T00:00:00.000Z'))).not_due === true && sends.length === 0);

// ── D7 (Nov 10): the month turns on the client site's own clock, not London's ──
{
  zone = 'America/Los_Angeles';
  reset({ enabled: true, note: '', last_month: '2026-10' });
  const early = await quiet(() => runMonthlyReports(20, '2026-12-04T05:00:00.000Z'));   // 9pm on December 3 in Los Angeles
  ok('D7: on the evening of November 30 in Los Angeles nothing goes out, though London is in December', early.sent === 0 && sends.length === 0 && stored().last_month === '2026-10', JSON.stringify(early));
  visitReads.length = 0;
  const night = await quiet(() => runMonthlyReports(20, '2026-12-04T09:00:00.000Z'));   // 1am on December 4 there
  ok('751 (F273): nothing goes out in the night, though the 4th has come there', night.sent === 0 && sends.length === 0 && stored().last_month === '2026-10', JSON.stringify(night));
  const due = await quiet(() => runMonthlyReports(20, '2026-12-04T17:00:00.000Z'));   // 9am there
  ok('D7: …from nine that morning, November’s report goes out', due.sent === 1 && stored().last_month === '2026-11', JSON.stringify(due));
  ok('D7: …counting November on that clock: midnight to midnight in Los Angeles (summer time to winter time)', visitReads.some((q) => q.includes('ts=gte.2026-11-01T07:00:00.000Z') && q.includes('ts=lt.2026-12-01T08:00:00.000Z')), visitReads[0]);
  zone = 'Pacific/Auckland';
  reset({ enabled: true, note: '', last_month: '2026-10' });
  const nz = await quiet(() => runMonthlyReports(20, '2026-12-03T20:00:00.000Z'));   // 9am on December 4 in Auckland, still December 3 in London
  ok('D7: in Auckland the report goes out on their December 4th, a day the UTC clock still calls December 3', nz.sent === 1 && stored().last_month === '2026-11', JSON.stringify(nz));
  zone = 'Not/A_Zone';
  reset({ enabled: true, note: '', last_month: '2026-10' });
  ok('D7: a zone the clock does not know is read as Los Angeles', (await quiet(() => runMonthlyReports(20, '2026-12-04T05:00:00.000Z'))).sent === 0 && (await quiet(() => runMonthlyReports(20, '2026-12-04T17:00:00.000Z'))).sent === 1);
  zone = null;
}

// the paged read
visitsPages = Array.from({ length: 2500 }, (_, i) => ({ i }));
{
  const all = await svcPages('presence_visits?site_id=eq.x', 'ts', 1000, 50);
  ok('a paged read gets every row across pages', all && all.rows.length === 2500 && all.truncated === false);
  const cut = await svcPages('presence_visits?site_id=eq.x', 'ts', 1000, 2);
  ok('…and says when it reached its bound', cut && cut.truncated === true && cut.rows.length === 2000);
  visitsFail = true;
  ok('…and answers nothing when a page fails, never a part', (await quiet(() => svcPages('presence_visits?site_id=eq.x', 'ts', 1000, 50))) === null);
  visitsFail = false;
}

// ── item 179: the client's own reports, for the Documents shelf ──
reset({ enabled: true, note: '', last_month: '2026-10', sent_months: ['2026-10', '2026-09'] });
resendOk = false;
await quiet(() => runMonthlyReports(20, DEC2));
ok('a send that fails adds nothing to the shelf', JSON.stringify(stored().sent_months) === JSON.stringify(['2026-10', '2026-09']));
resendOk = true;
reset({ enabled: true, note: '', last_month: '2026-10', sent_months: ['2026-10', '2026-09'] });
await quiet(() => runMonthlyReports(20, DEC2));
ok('a sent month goes on top of the earlier ones', JSON.stringify(stored().sent_months) === JSON.stringify(['2026-11', '2026-10', '2026-09']), JSON.stringify(stored().sent_months));
{
  const MR = await import(`${P}/ops/monthly_report.ts`);
  const SITE = { id: CLIENT_SITE, client_id: CLIENT_ID, status: 'live', edition: 'presence' };
  const list = await quiet(() => MR.handleClientReports(SITE, {}));
  const lb = await list.json();
  ok('the client’s list is exactly the months that went out, newest first, named', list.status === 200 && JSON.stringify(lb.data.reports) === JSON.stringify([{ month: '2026-11', label: 'November 2026' }, { month: '2026-10', label: 'October 2026' }, { month: '2026-09', label: 'September 2026' }]), JSON.stringify(lb));
  zone = 'America/New_York'; visitReads.length = 0;
  // drawn on the day the runs above are on: visits are kept 180 days, and a month older than that isn't read any more (item 699)
  const pdf = await quiet(() => withClock(DEC2, () => MR.handleClientReportPdf(SITE, '2026-10', {})));
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  ok('a listed month comes back as its PDF, named for download', pdf.status === 200 && pdf.headers.get('Content-Type') === 'application/pdf' && /attachment; filename=".+\.pdf"/.test(pdf.headers.get('Content-Disposition') || '') && /Content-Disposition/.test(pdf.headers.get('Access-Control-Expose-Headers') || '') && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-');
  ok('…drawn from October on the site’s own clock', visitReads.some((q) => q.includes('2026-10-01T04:00:00.000Z') && q.includes('2026-11-01T04:00:00.000Z')), visitReads.join(' | ').slice(0, 300));
  zone = null;
  const notSent = await quiet(() => MR.handleClientReportPdf(SITE, '2026-08', {}));
  ok('a month that never went out is not drawn (404) — the shelf is no way to make new reports', notSent.status === 404);
  const bad = await quiet(() => MR.handleClientReportPdf(SITE, '2026-13', {}));
  ok('something that isn’t a month is refused (400)', bad.status === 400);
}

// the busy-day check
ok('the busy-day check runs only in the first hour of the UTC day', (await quiet(() => runTrafficSpikes(200, '2026-11-10T05:00:00.000Z'))).skipped_not_due === true);
visitsFail = true;
{
  const r = await quiet(() => runTrafficSpikes(200, '2026-11-10T00:15:00.000Z'));
  ok('…and says nothing when its read fails, counting the read as a failure for the watchdog', r.spikes === 0 && r.failures === 1, JSON.stringify(r));
}
visitsFail = false;

const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
