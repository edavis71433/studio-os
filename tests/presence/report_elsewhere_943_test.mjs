// ── Builder item 943: the monthly report for a client whose website we don't host ──
//   deno run --allow-read --allow-env --allow-net tests/presence/report_elsewhere_943_test.mjs
// Nothing is counted on a website on somebody else's host, so the report gave its owner made-up
// numbers: "Visits 0", "Enquiries 0", "A quiet month for visitors", "nothing was published". A
// customer with no website at all could be sent one as well, and "Switch on everyone who can get
// it" took them in. Here the real job, the preview, the PDF and the two cards' answers run on the
// strict in-memory database:
//   · it says what is watched (the days it answered, the padlock, the day the domain renews) and
//     nothing that isn't counted; one that couldn't be read is not known, never 0;
//   · no website at all: no report, said once for the month, and it can't be switched on;
//   · an address that couldn't be read is never "no website": that round leaves them alone;
//   · a website we host gets the report it always got.
import { db, out, world, client, monthOf, stored, setting, words, front, req, quiet, owner, member, tally } from './elsewhere_world.mjs';

const P = '../../supabase/functions/presence';
const MR = await import(`${P}/ops/monthly_report.ts`);
const { handleMonthlyReports } = await import(`${P}/agency/monthly_reports.ts`);
const { ok, done } = tally();
const J = JSON.stringify, T = () => db.tables;

const DEC5 = '2026-12-05T18:00:00.000Z';   // 10 AM in Burbank: November's reports are going out
const ON = { enabled: true, note: '', last_month: '2026-10' };
const FACTS = { domain_expires_at: '2027-01-10T20:00:00+00:00', domain_registrar: 'Registrar B, Inc.', domain_lookup_status: 'ok', domain_checked_at: '2026-12-05T09:00:00+00:00' };
const run = () => quiet(() => MR.runMonthlyReports(20, DEC5));
const mailTo = (c) => out.mails.find((m) => m.to === c.email);
const MADE_UP = /\bVisits\b|Enquir|quiet month|published|visitors|viewed|What changed|What people read|Phone and email taps|we couldn’t read the visit/i;
const card = async (c) => (await front(() => MR.handleReportGet(c.site(), owner, {}))).body?.data;
const put = (c, b) => front(() => MR.handleReportPut(req('PUT', '/report/monthly', b), c.site(), owner, {}));
const list = async () => (await front(() => handleMonthlyReports('/agency/monthly-reports', 'GET', member, {}))).body?.data?.rows || [];

// ═══ 1. What it says: what is watched, and nothing that isn't counted ═══
{
  world(DEC5);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: [...monthOf('2026-10'), ...monthOf('2026-11', { bad: { 12: 60, 20: 95 } }), ...monthOf('2026-12', { to: 5, checks: 40 })], report: { ...ON, quiet_min: 30 }, row: FACTS });
  const r = await run(), m = mailTo(c), html = words(m?.html);
  ok('1: the client gets it, a number of visits to skip a quiet month or not (nothing counts them)', r.sent === 1 && !!m && stored(c.ws).last_result?.status === 'sent', J({ r, mails: out.mails.map((x) => x.to), s: stored(c.ws)?.last_result }));
  ok('1: nothing in the email that isn’t counted there (was: Visits 0, Enquiries 0, a quiet month)', !!m && !MADE_UP.test(html), html);
  ok('1: the days it answered: 29 of November’s 30, a single missed look being a blip', /29 of 30 days/.test(html) && /On 1 day it missed/.test(html), html);
  ok('1: …and the share of the looks it answered, never rounded up: 2,843 of 2,880', /2,843 of our 2,880 checks/.test(html) && /98\.7%/.test(html), html);
  ok('1: its padlock is on', /Padlock On\b/.test(html) || /Padlock .{0,90}\bOn\b/.test(html), html);
  ok('1: when the domain renews, and with whom', /Jan 10, 2027/.test(html) && /harborbakery\.example, at Registrar B, Inc\.(?!\.)/.test(html), html);
  ok('1: the address it is about is theirs', /href="https:\/\/harborbakery\.example"/.test(m?.html || ''), html.slice(0, 200));
  const pdf = m?.files[0]?.words || '';
  ok('1: the PDF on it says the same', /29 of 30 days/.test(pdf) && /Jan 10, 2027/.test(pdf) && /What we watched/.test(pdf) && !MADE_UP.test(pdf), pdf);
  // the client's own shelf draws the month from the kept copy
  const shelf = await front(() => MR.handleClientReportPdf(c.site(), '2026-11', {}));
  ok('1: the copy on their shelf says what the email said', /29 of 30 days/.test(shelf.pdf) && !MADE_UP.test(shelf.pdf), shelf.pdf);
  ok('1: the shelf says what kind of report it is', (await front(() => MR.handleClientReports(c.site(), {}))).body?.data?.watched === true);
}
{
  // typed on the customer's own page instead, and the month cut short: watched from the 20th
  world(DEC5);
  const c = client({ name: 'Hill Florist', record: 'hillflorist.example', days: monthOf('2026-11', { from: 20 }), report: ON });
  await run();
  const html = words(mailTo(c)?.html);
  ok('1: an address typed on the customer’s page counts the same', /hillflorist\.example/.test(html) && /11 of 11 days/.test(html) && /every one of our 1,056 checks/.test(html), html);
  ok('1: …the days it was looked at are said when they aren’t the whole month', /11 of the month’s 30 days/.test(html), html);
  ok('1: a renewal date nobody has read is not known', /Domain renews .*Not known/.test(html) && !MADE_UP.test(html), html);
}
{
  world(DEC5);
  const c = client({ name: 'Mill Cafe', domain: 'millcafe.example', days: monthOf('2026-11', { bad: { 28: 0, 29: 0, 30: 0 } }), report: ON, row: { ...FACTS, domain_expires_at: '2026-12-02T20:00:00+00:00' } });
  await run();
  const html = words(mailTo(c)?.html);
  ok('1: down when the month ended: its padlock is not known, never “on”', /27 of 30 days/.test(html) && /Padlock .{0,90}Not known/.test(html), html);
  ok('1: a domain that has run out says so', /ran out/.test(html) && /Dec 2, 2026/.test(html), html);
}

// ═══ 2. A number that couldn't be read is not known, never 0 ═══
{
  world(DEC5);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), report: ON, row: FACTS });
  out.refuse = [{ has: 'presence_uptime_days' }];
  await run();
  const m = mailTo(c), html = words(m?.html);
  ok('2: the checks couldn’t be read: how often it answered is not known', !!m && /Answered .*Not known/.test(html) && !/\b0 (of|days)\b/.test(html) && !MADE_UP.test(html), html);
  ok('2: …and the renewal date, which could, is there', /Jan 10, 2027/.test(html), html);
}
{
  world(DEC5);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', report: ON, row: FACTS });
  await run();
  const html = words(mailTo(c)?.html);
  ok('2: not looked at that month: said so, never “0 days”', /We didn’t check it in November/.test(html) && !/\b0 (of|days)\b/.test(html), html);
}

// ═══ 3. No website at all: no report ═══
{
  world(DEC5);
  const none = client({ name: 'Pat Logo', portalOnly: true, report: ON }), c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), report: ON });
  const r = await run();
  ok('3: a customer with no website is sent none (was: Visits 0), the others get theirs', !mailTo(none) && !!mailTo(c) && r.sent === 1, J({ r, mails: out.mails.map((x) => x.to) }));
  const s = stored(none.ws);
  ok('3: …said once for the month, with its reason', s.last_month === '2026-11' && s.last_result?.status === 'skipped' && s.last_result?.reason === 'no_website', J(s));
  const again = await run();
  ok('3: …and nothing more is done about it that month', again.sent === 0 && out.mails.length === 1, J(again));
}
{
  world(DEC5);
  const c = client({ name: 'Hill Florist', record: 'hillflorist.example', days: monthOf('2026-11'), report: ON });
  out.refuse = [{ has: 'presence_monitor_connections' }];
  const r = await run();
  ok('3: an address that couldn’t be read is not “no website”: nothing is sent, and nothing is marked', !out.mails.length && r.sent === 0 && stored(c.ws).last_month === '2026-10' && !stored(c.ws).last_result, J({ r, s: stored(c.ws) }));
  out.refuse = [];
  await run();
  ok('3: …and the next round sends it', !!mailTo(c));
}

// ═══ 4. The card in the client's settings, and the studio's list ═══
{
  world(DEC5);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), row: FACTS }), none = client({ name: 'Pat Logo', portalOnly: true });
  const hosted = client({ name: 'Corner Books', hosted: true, domain: 'cornerbooks.example' });
  const d = await card(c), keys = (d?.parts || []).map((p) => p.key);
  ok('4: their card offers the parts such a report can have', keys[0] === 'watched' && !['visits', 'enquiries', 'pages', 'changes'].some((k) => keys.includes(k)) && d.parts[0].words === 'What we watched', J(keys));
  ok('4: …and knows the website is only watched', d?.watched === true && !d?.blocked, J({ w: d?.watched, b: d?.blocked }));
  const h = await card(hosted), hk = (h?.parts || []).map((p) => p.key);
  ok('4: a hosted client’s card is as it was', J(hk) === J(['visits', 'enquiries', 'google', 'maps', 'ai', 'reviews', 'health', 'pages', 'changes']) && !h?.watched, J(hk));
  const all = await put(c, { parts_off: ['watched', 'google'] });
  ok('4: with everything else possibly empty, what is watched can’t be left out', all.status === 400 && /Leave “What we watched” in/.test(all.body?.message || ''), J(all));
  const n = await card(none);
  ok('4: no website: the card says why it can’t go', n?.blocked === 'no_website', J(n?.blocked));
  const no = await put(none, { enabled: true });
  ok('4: …and it can’t be switched on', no.status === 409 && no.body?.blocked === 'no_website' && /no website address/.test(no.body?.message || '') && !stored(none.ws)?.enabled, J(no));
  const rows = await list(), of = (x) => rows.find((r) => r.site_id === x.ws);
  ok('4: the studio’s list leaves them out of “everyone who can get it”', of(none)?.blocked === 'no_website' && of(c)?.blocked === null && of(hosted)?.blocked === null, J(rows.map((r) => [r.name, r.blocked])));
  const on = await put(c, { enabled: true });
  ok('4: a watched client can be switched on', on.status === 200 && stored(c.ws).enabled === true && stored(c.ws).last_month === '2026-11', J(on));
  out.refuse = [{ has: 'presence_monitor_connections' }];
  const later = client({ name: 'Hill Florist', record: 'hillflorist.example' });
  const unsure = await put(later, { enabled: true });
  ok('4: an address that couldn’t be read: it says to try again, never “no website”', unsure.status === 502 && !unsure.body?.blocked && !stored(later.ws)?.enabled, J(unsure));
  ok('4: …and the list doesn’t call it none either', (await list()).find((r) => r.site_id === later.ws)?.blocked === null);
}

// ═══ 5. The preview and the PDF, any day ═══
{
  world(DEC5);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), row: FACTS }), none = client({ name: 'Pat Logo', portalOnly: true });
  const r = await front(() => MR.handleReportPreview(c.site(), owner, {}));
  const html = words(out.mails[0]?.html);
  ok('5: the preview is the email they would get', r.status === 200 && /^\[Preview\] /.test(out.mails[0]?.subject || '') && /30 of 30 days/.test(html) && /every one of our 2,880 checks/.test(html) && !MADE_UP.test(html), html);
  const f = await front(() => MR.handleReportPdf(c.site(), {}));
  ok('5: so is the PDF to download', f.status === 200 && /30 of 30 days/.test(f.pdf) && !MADE_UP.test(f.pdf), f.pdf);
  out.mails = [];
  const p = await front(() => MR.handleReportPreview(none.site(), owner, {})), q = await front(() => MR.handleReportPdf(none.site(), {}));
  ok('5: no website: neither is made, and it says why', p.status === 409 && q.status === 409 && /no website address/.test(p.body?.message || '') && !out.mails.length, J([p, q]));
}

// ═══ 6. The parts that are real for it stay, and what came from the draft here goes ═══
{
  world(DEC5);
  const issues = [{ type: 'trust.contact_missing', severity: 'warning', n: 1 }];
  const day = (d) => ({ day: `2026-11-${d}`, score: 60, critical: 1, warning: 8, issues, fingerprints: [], run_id: null });
  const plain = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', days: monthOf('2026-11'), report: { ...ON, propose: { mode: 'auto' } } });
  const proven = client({ name: 'Hill Florist', record: 'hillflorist.example', proof: 'verified', days: monthOf('2026-11'), report: ON });
  T().presence_health_days = [{ site_id: plain.ws, ...day('29') }, { site_id: proven.ws, ...day('29') }];
  T().presence_growth_opportunities = [{ id: crypto.randomUUID(), site_id: plain.ws, status: 'open', opportunity: 'Add photos to the home page', suggested_next_step: 'Pick three', timing_phrase: '', created_at: '2026-11-28T00:00:00Z' }];
  T().signals = [{ client_id: plain.cid, source: 'gsc', metric: 'search_clicks', period: '2026-11', value: 12, observed_at: '2026-12-04T07:00:00Z' }, { client_id: plain.cid, source: 'gsc', metric: 'search_impressions', period: '2026-11', value: 340, observed_at: '2026-12-04T07:00:00Z' }];
  await run();
  const a = words(mailTo(plain)?.html), b = words(mailTo(proven)?.html);
  ok('6: Google’s own numbers are real when it is connected, so they are in', /12 clicks to your site and 340 times seen/.test(a), a);
  ok('6: with no Google, no word of it', !/On Google/.test(b), b);
  ok('6: a count of problems read from the empty draft here, not from their website, is left out', !/Website health/.test(a), a);
  ok('6: …and one read at their own proven address is in', /Website health 9 things to look at/.test(b), b);
  ok('6: nothing is suggested to them from checks of that draft (was: “Add photos to the home page”)', !/Fix something on your website|Add photos|What we suggest next/.test(a), a);
}

// ═══ 7. A website we host gets the report it always got ═══
{
  world(DEC5);
  const h = client({ name: 'Corner Books', hosted: true, domain: 'cornerbooks.example', days: monthOf('2026-11'), report: ON });
  await run();
  const html = words(mailTo(h)?.html);
  ok('7: visits, enquiries and what changed, as before', /Visits 0/.test(html) && /Enquiries 0/.test(html) && /What changed/.test(html) && !/What we watched|Padlock/.test(html), html);
}

done();
