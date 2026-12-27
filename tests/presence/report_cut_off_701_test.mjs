// ── A month that was taken and then cut off (builder item 701: F210 the monthly report, F320 the AI check) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/report_cut_off_701_test.mjs
//
// Both monthly jobs take the month before they do the work, so two runs can't both do it. A run that was cut off
// in between left the month taken for good: no report, no AI check, and nothing said so. Now a run writes down when
// it took the month. Taken half an hour ago with nothing to show for it, the month is due again, and nobody gets
// two: the second try carries the first one's key, and the email service sends a key once. When it can't be told
// whether an email went, the card and the studio's list say that.
// The database, the email service and Claude are stand-ins. Every name is made up.
import { client, clock, cutOff, db, member, monthOf, out, owner, quiet, req, front, setting, stored, STUDIO, tally, world } from './elsewhere_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const M = await import(`${P}/ops/monthly_report.ts`);
const AI = await import(`${P}/ops/ai_checks.ts`);
const CARDS = await import(`${P}/agency/monthly_reports.ts`);

// Saturday Dec 5, 10 in the morning in Burbank: November's reports are going out
const DEC5 = '2026-12-05T18:00:00.000Z', after = (min, from = DEC5) => new Date(Date.parse(from) + min * 60_000).toISOString();
const run = async (iso) => { clock(iso); return await quiet(() => M.runMonthlyReports(20, iso)); };
const bakery = (o = {}) => client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), report: { enabled: true, last_month: '2026-10', ...(o.report || {}) }, ...(o.client || {}) });
const mailsTo = (who) => out.mails.filter((m) => m.to === who).length;
const card = async (c) => (await front(() => M.handleReportGet(c.site(), { email: 'owner@studio.test' }, {}))).body.data;
const listed = async (c) => (await front(() => CARDS.handleMonthlyReports('/agency/monthly-reports', 'GET', member, {}))).body.data.rows.find((r) => r.site_id === c.ws);
const SAVES_RESULT = { method: 'PATCH', has: 'presence_sales_templates', body: 'sent_months\\":[\\"2026-11' };   // the month's result, on its way to the database

// ═══ cut off before anything was sent ═══
{
  world(DEC5);
  const c = bakery();
  ok('the run is cut off while it reads the month’s numbers', await cutOff(() => M.runMonthlyReports(20, DEC5), { has: 'presence_uptime_days' }));
  ok('…the month was taken, and nothing was sent', stored(c.ws).last_month === '2026-11' && !out.mails.length);
  await run(after(15));
  ok('a quarter of an hour later nobody else takes it: that run may still be at work', !out.mails.length);
  const r = await run(after(45));
  ok('three quarters of an hour later the report goes, once', r.sent === 1 && mailsTo(c.email) === 1, JSON.stringify({ r, s: stored(c.ws) }));
  ok('…and the month is written down as sent', stored(c.ws).last_result?.status === 'sent' && stored(c.ws).last_month === '2026-11' && stored(c.ws).sent_months[0] === '2026-11', JSON.stringify(stored(c.ws)));
  await run(after(60)); await run(after(600));
  ok('…and not again', mailsTo(c.email) === 1);
}

// ═══ cut off after the email went, before that was written down ═══
{
  world(DEC5);
  const c = bakery({ report: { cc: ['partner@people.example'], copy_to: 'owner@studio.test' } });
  ok('the run is cut off as it writes the result down', await cutOff(() => M.runMonthlyReports(20, DEC5), SAVES_RESULT));
  ok('…with the client, their partner and the studio all written to', mailsTo(c.email) === 1 && mailsTo('partner@people.example') === 1 && mailsTo('owner@studio.test') === 1 && !stored(c.ws).last_result);
  await run(after(45));
  ok('the next try writes it down as sent', stored(c.ws).last_result?.status === 'sent' && stored(c.ws).last_result.month === '2026-11' && stored(c.ws).last_result.cc === 1, JSON.stringify(stored(c.ws)));
  ok('…and nobody gets two', mailsTo(c.email) === 1 && mailsTo('partner@people.example') === 1 && mailsTo('owner@studio.test') === 1, JSON.stringify(out.mails.map((m) => m.to)));
}
{
  world(DEC5);
  const c = bakery({ report: { cc: ['partner@people.example'] } });
  ok('the run is cut off between the client’s email and their partner’s', await cutOff(() => M.runMonthlyReports(20, DEC5), { method: 'POST', has: 'api.resend.com', answered: true }));
  await run(after(45));
  ok('the next try sends the partner’s, and not the client’s again', mailsTo(c.email) === 1 && mailsTo('partner@people.example') === 1 && stored(c.ws).last_result?.status === 'sent', JSON.stringify({ to: out.mails.map((m) => m.to), s: stored(c.ws).last_result }));
}
{
  world(DEC5);
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, DEC5), SAVES_RESULT);
  db.tables.presence_uptime_days.find((d) => d.site_id === c.ws && d.day === '2026-11-10').ok_checks = 40;   // a day's count put right since, so the second try says something else
  await run(after(45));
  ok('with other words in the second try, still one email, and the month is written down as sent', mailsTo(c.email) === 1 && out.repeats.length === 1 && stored(c.ws).last_result?.status === 'sent', JSON.stringify({ n: out.mails.length, repeats: out.repeats, s: stored(c.ws).last_result }));
}

// ═══ the email service took it, and its answer never came ═══
{
  world(DEC5);
  const c = bakery();
  out.mailLost = 1;
  const r = await run(DEC5);
  ok('no answer from the email service: the month isn’t written down as sent', r.failures === 1 && !stored(c.ws).last_result);
  await run(after(15));
  ok('…the next round asks again under the same key: written down as sent, one email', mailsTo(c.email) === 1 && stored(c.ws).last_result?.status === 'sent', JSON.stringify({ n: out.mails.length, s: stored(c.ws) }));
}

// ═══ refused by the email service: today's rule, tried again at once, three times at most ═══
{
  world(DEC5);
  const c = bakery();
  out.mailDown = 422;
  await run(DEC5); await run(after(15));
  ok('refused twice: the month is still to come', stored(c.ws).last_month === '2026-10' && stored(c.ws).tries?.count === 2 && !stored(c.ws).last_result, JSON.stringify(stored(c.ws)));
  await run(after(30));
  ok('refused a third time: said as not sent, and it surely wasn’t', stored(c.ws).last_result?.status === 'failed' && stored(c.ws).last_result.reason === 'send_failed' && !out.mails.length, JSON.stringify(stored(c.ws).last_result));
  out.mailDown = false;
  await run(after(45));
  ok('…and it isn’t tried a fourth time', !out.mails.length);
}

// ═══ cut off every time ═══
{
  world(DEC5);
  const c = bakery();
  let n = 0;
  for (const min of [0, 45, 90, 135, 180, 225]) { clock(after(min)); if (await cutOff(() => M.runMonthlyReports(20, after(min)), { has: 'presence_uptime_days' })) n++; }
  ok('a month whose run is cut off every time is tried three times, not for ever', n === 3, n);
  const s = stored(c.ws);
  ok('…then it is said, as not known', s.last_result?.status === 'failed' && s.last_result.reason === 'not_known' && s.last_result.month === '2026-11', JSON.stringify(s));
  ok('…on their card and on the studio’s list', (await card(c)).last_result?.reason === 'not_known' && (await listed(c)).last?.reason === 'not_known');
}

// ═══ at the end of the send days ═══
{
  const LATE = '2026-12-07T07:50:00.000Z';   // 11:50 at night on the 6th in Burbank
  world(LATE);
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, LATE), { has: 'presence_uptime_days' });
  ok('cut off late on the last send day: nothing more is said yet, a try is still to come', (await card(c)).last_result === null);
  await run(after(45, LATE));
  ok('…not after midnight, while they sleep (builder item 751)', mailsTo(c.email) === 0);
  const r = await run(after(9 * 60 + 20, LATE));
  ok('…it goes at nine in the morning of the 7th', r.sent === 1 && mailsTo(c.email) === 1 && stored(c.ws).last_result?.status === 'sent', JSON.stringify({ r, s: stored(c.ws) }));
  // a client whose month was never tried in its days doesn't get it on the 7th
  const other = bakery({ client: { name: 'Late Bakery', domain: 'latebakery.example' } });
  await run(after(9 * 60 + 40, LATE));
  ok('…and on the 7th no month is started that wasn’t', mailsTo(other.email) === 0);
}
{
  const LATE = '2026-12-07T07:50:00.000Z';
  world(LATE);
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, LATE), { has: 'presence_uptime_days' });
  const DEC9 = '2026-12-09T18:00:00.000Z';
  await run(DEC9);
  ok('the job never ran again in time: nothing goes days late', !out.mails.length);
  const seen = await card(c), row = await listed(c);
  ok('…and the card and the list say that month isn’t known', seen.last_result?.reason === 'not_known' && seen.last_result.month === '2026-11' && row.last?.reason === 'not_known', JSON.stringify({ card: seen.last_result, row: row.last }));
}
{
  world('2026-12-04T17:00:00.000Z');
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, '2026-12-04T17:00:00.000Z'), SAVES_RESULT);
  await run('2026-12-05T18:00:00.000Z');   // the email service forgets a key after a day
  ok('a day on, when the email service has forgotten the first try, it isn’t sent again: said as not known', mailsTo(c.email) === 1 && stored(c.ws).last_result?.reason === 'not_known', JSON.stringify({ n: out.mails.length, s: stored(c.ws) }));
}

// ═══ two rounds at once ═══
{
  world(DEC5);
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, DEC5), { has: 'presence_uptime_days' });
  clock(after(45));
  const [a, b] = await quiet(() => Promise.all([M.runMonthlyReports(20, after(45)), M.runMonthlyReports(20, after(45))]));
  ok('two rounds at once on a month that was cut off: one of them sends it', a.sent + b.sent === 1 && mailsTo(c.email) === 1, JSON.stringify({ a, b, n: out.mails.length }));
}

// ═══ switched off and on again after a cut-off ═══
{
  world(DEC5);
  const c = bakery();
  await cutOff(() => M.runMonthlyReports(20, DEC5), { has: 'presence_uptime_days' });
  clock(after(40));
  const put = (b) => front(() => M.handleReportPut(req('PUT', '/report/monthly', b), c.site(), owner, {}));
  await put({ enabled: false });
  await run(after(45));
  ok('switched off after a cut-off: nothing goes', !out.mails.length);
  await put({ enabled: true });
  await run(after(60)); await run(after(120));
  ok('…switched on again: the first report is next month’s, as the card says', !out.mails.length && stored(c.ws).last_month === '2026-11', JSON.stringify(stored(c.ws)));
}

// ═══ the words on the pages ═══
{
  const page = Deno.readTextFileSync(new URL('../../settings.html', import.meta.url));
  const take = (from, to) => page.slice(page.indexOf(from), page.indexOf(to));
  const words = new Function(`const REPORT_BLOCK_WORDS = {}, CC_BLOCK_WORDS = {};
    ${take('function monthWords(ym)', '// Item 101 (C16')} ${take('function reportStatusLine(d)', 'function monthBefore(ym)')} ${take('function lastWords(row)', 'function paintReports()')}
    return { reportStatusLine, aiStatusLine, lastWords };`)();
  const unknown = { month: '2026-11', status: 'failed', reason: 'not_known' }, refused = { month: '2026-11', status: 'failed', reason: 'send_failed' };
  const said = words.reportStatusLine({ enabled: true, next_month: '2026-11', last_result: unknown }), later = words.reportStatusLine({ enabled: true, next_month: '2026-12', last_result: unknown });
  ok('the card says when it can’t tell whether the report arrived, and what to do', /can’t tell/.test(said) && /November 2026/.test(said) && /download last month’s PDF/.test(said), said);
  ok('…and a month later it doesn’t send anyone to another month’s PDF', /can’t tell/.test(later) && !/PDF/.test(later), later);
  ok('…and keeps its words for one that didn’t go out', /didn’t go out/.test(words.reportStatusLine({ enabled: true, last_result: refused })) && !/can’t tell/.test(words.reportStatusLine({ enabled: true, last_result: refused })));
  ok('the studio’s list says it too', words.lastWords({ email: 'a@b.example', enabled: true, last: unknown })[0] === 'November · may not have arrived' && words.lastWords({ email: 'a@b.example', enabled: true, last: refused })[0] === 'November · didn’t go out', JSON.stringify(words.lastWords({ email: 'a@b.example', enabled: true, last: unknown })));
}

// ═══ F320: the monthly AI check ═══
Deno.env.set('ANTHROPIC_API_KEY', 'test-key-701');
AI.aiCheckDeps.guard = async (raw) => new URL(raw);
AI.aiCheckDeps.siteFetch = async () => new Response('<html><head><title>Harbor</title></head><body>Harbor Bakery</body></html>', { status: 200 });
let asked = 0;
const inner = globalThis.fetch;
globalThis.fetch = (url, init = {}) => {
  const json = (b, s = 200) => Promise.resolve(new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } }));
  if (String(url).includes('/rpc/tool_spend_today')) return json(0);
  if (new URL(String(url)).hostname !== 'api.anthropic.com') return inner(url, init);
  const b = JSON.parse(init.body), text = (o) => json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 800, output_tokens: 200 } });
  if (b.tools) { asked++; return json({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Try Harbor Bakery.', citations: [] }], usage: { input_tokens: 5000, output_tokens: 600, server_tool_use: { web_search_requests: 1 } } }); }
  if (String(b.system || '').startsWith('You read one answer')) return text({ businesses_mentioned: [{ name: 'Harbor Bakery', city: null }], target_mentioned: true, target_description: '', knows_business: 'yes', described_correctly: true, accuracy_flags: [] });
  return text({ summary: 'x', findings: [], top_three: [] });
};
const watchedOne = () => {
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', report: { enabled: false, ai_checks: true, ai_month: '2026-11' } });
  Object.assign(db.tables, { presence_ai_checks: [], tool_reports: [], tool_usage_log: [] });
  db.tables.presence_locations.push({ site_id: c.ws, city: 'Burbank', region: 'CA', timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00+00:00' });
  asked = 0;
  return c;
};
const check = async (iso) => { clock(iso); return await quiet(() => AI.runAiChecks(1, iso)); };
{
  world(DEC5);
  const c = watchedOne();
  ok('the AI check is cut off before its answers are kept', await cutOff(() => AI.runAiChecks(1, DEC5), { method: 'POST', has: 'presence_ai_checks' }));
  const first = asked;
  ok('…the month was taken', stored(c.ws).ai_month === '2026-12' && first > 0 && !stored(c.ws).ai_result);
  await check(after(15));
  ok('…a quarter of an hour later nobody pays again: that run may still be at work', asked === first);
  const r = await check(after(45));
  ok('three quarters of an hour later the check is done', r.checked === 1 && asked === 2 * first && db.tables.presence_ai_checks.length === 1 && stored(c.ws).ai_result?.status === 'checked', JSON.stringify({ r, asked, s: stored(c.ws) }));
  await check(after(60)); await check(after(600));
  ok('…and not paid for again that month', asked === 2 * first);
}
{
  world(DEC5);
  const c = watchedOne();
  ok('the AI check is cut off after its answers were kept', await cutOff(() => AI.runAiChecks(1, DEC5), { method: 'PATCH', has: 'presence_sales_templates', body: 'status\\":\\"checked' }));
  const first = asked;
  await check(after(45));
  ok('…the next round finds them: the month is done, and nothing is paid twice', asked === first && stored(c.ws).ai_result?.status === 'checked' && db.tables.presence_ai_checks.length === 1, JSON.stringify({ asked, first, s: stored(c.ws) }));
}
{
  world(DEC5);
  const c = watchedOne();
  let n = 0;
  for (const min of [0, 45, 90, 135, 180]) { clock(after(min)); if (await cutOff(() => AI.runAiChecks(1, after(min)), { method: 'POST', has: 'presence_ai_checks' })) n++; }
  ok('an AI check that is cut off every time is tried three times, not for ever, and said', n === 3 && stored(c.ws).ai_result?.status === 'failed', JSON.stringify({ n, s: stored(c.ws) }));
}
// The month is the client's own (builder item 735), Pacific here: November ends at 08:00 in Greenwich, not at midnight there
for (const [cut, then] of [['2026-11-30T23:50:00.000Z', '2026-12-01T00:25:00.000Z'], ['2026-12-01T07:50:00.000Z', '2026-12-01T08:25:00.000Z']]) {
  world(cut);
  const c = watchedOne(), over = then > '2026-12-01T08';
  Object.assign(db.tables.presence_sales_templates.find((r) => r.site_id === c.ws), { body: JSON.stringify({ enabled: false, ai_checks: true, ai_month: '2026-10' }) });
  await cutOff(() => AI.runAiChecks(1, cut), { method: 'POST', has: 'presence_ai_checks' });
  clock(then);
  const said = (await card(c)).ai_result;
  ok(over ? 'cut off as the month ends: the card says that month’s check didn’t finish' : 'cut off as Greenwich’s month ends: theirs isn’t over, so nothing is said to have failed',
    over ? said?.status === 'failed' && said.month === '2026-11' : said === null, JSON.stringify(said));
  await check(then);
  ok(over ? '…and the new month has its own' : '…and that month’s check is done after all', stored(c.ws).ai_month === (over ? '2026-12' : '2026-11') && stored(c.ws).ai_result?.status === 'checked', JSON.stringify(stored(c.ws)));
}
globalThis.fetch = inner;
void setting; void STUDIO;
done();
