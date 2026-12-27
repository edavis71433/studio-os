// ── Dates on the pages, on the reader's own day (builder item 735) ───────────
//   deno run --allow-read --allow-env tests/presence/business_days_pages_735_test.mjs
// Four places took a day off the front of a moment's text. That text is written on London's clock, so from 4 PM in Burbank
// (5 in summer) it names tomorrow. Each part runs the page's own code (page_fns.mjs) on a computer in Burbank. Made-up names.
Deno.env.set('TZ', 'America/Los_Angeles');   // the reader's computer
import { liftFrom, pageCode } from './page_fns.mjs';
import { pinClock } from './clock.mjs';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const at = (iso, fn) => { const back = pinClock(iso); try { return fn(); } finally { back(); } };
// 4:30 PM on Dec 21, and on Dec 31, a month's last evening
const DEC21 = '2026-12-22T00:30:00Z', DEC31 = '2027-01-01T00:30:00Z';
globalThis.window = globalThis;
await import('../../shell-kit.js');
const { ddsDate } = globalThis;
ok('this computer is in Burbank', new Date(DEC21).getHours() === 16 && new Date('2026-07-01T00:00:00Z').getHours() === 17);

// ═══ 1 · Connections: when a number was read ═══
{
  const { asOfWords } = liftFrom('connections.html', ['asOfWords'], { scope: { ddsDate } });
  const said = (now, read) => at(now, () => asOfWords(read));
  ok('Connections: numbers read at 4:15 this afternoon are “as of today”', said(DEC21, '2026-12-22T00:15:00Z') === 'today', said(DEC21, '2026-12-22T00:15:00Z'));
  ok('Connections: …“yesterday” the next morning', said('2026-12-22T17:00:00Z', '2026-12-22T00:15:00Z') === 'yesterday');
  ok('Connections: …and Dec 21 a few days on', said('2026-12-26T17:00:00Z', '2026-12-22T00:15:00Z') === 'Dec 21', said('2026-12-26T17:00:00Z', '2026-12-22T00:15:00Z'));
  ok('Connections: read on the evening of Dec 31, on New Year’s Day it was yesterday, and on the 5th Dec 31, 2026', said('2027-01-01T18:00:00Z', DEC31) === 'yesterday' && said('2027-01-05T18:00:00Z', DEC31) === 'Dec 31, 2026', said('2027-01-05T18:00:00Z', DEC31));
  ok('Connections: 5:15 PM on the day the clocks go back is that day', said('2026-11-02T02:00:00Z', '2026-11-02T01:15:00Z') === 'today');
}

// ═══ 2 · The client's portal: a retainer's days ═══
{
  const { retainerCardHtml } = liftFrom('client.html', ['esc', 'fmtMoney', 'invDueLabel', 'portalTodayYmd', 'retainerCardHtml']);
  const card = (r) => at('2026-12-15T18:00:00Z', () => retainerCardHtml({ id: 'r1', name: 'Monthly care', status: 'active', interval: 'month', amount: 250, charges: [], ...r })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // set up at 5 PM on Dec 10, so Stripe charges at 5 PM on the 10th of each month
  const c = card({ next_charge: '2027-01-11T01:00:00+00:00', charges: [{ at: '2026-12-11T01:00:05+00:00', amount: 250, refunded: 250, refunded_at: '2026-12-15T00:30:00+00:00', receipt_url: 'https://pay.example/r' }] });
  ok('the portal: a retainer charged at 5 PM on the 10th says its next charge is January 10', /Next charge January 10\b/.test(c), c);
  ok('the portal: …its first charge was on December 10, and given back on the afternoon of the 14th', /December 10 Refunded December 14\b/.test(c), c);
  ok('the portal: one that ends that evening ends on January 10', /Ends January 10\. It won’t charge again\./.test(card({ ends_at: '2027-01-11T01:00:00Z' })), card({ ends_at: '2027-01-11T01:00:00Z' }));
  ok('the portal: one cancelled at 4:30 PM on Dec 31 was cancelled on December 31', /Cancelled December 31\b/.test(card({ status: 'canceled', canceled_at: DEC31 })), card({ status: 'canceled', canceled_at: DEC31 }));
  ok('the portal: a new amount’s first day is a plain day, and stays that day', /From February 1: \$300 a month/.test(card({ next_charge: '2027-01-11T01:00:00Z', next_change: { starts_on: '2027-02-01', amount: 300 } })), card({ next_charge: '2027-01-11T01:00:00Z', next_change: { starts_on: '2027-02-01', amount: 300 } }));
  ok('the portal: 5 PM in July is summer time, and still that day', /Next charge July 10\b/.test(card({ next_charge: '2026-07-11T00:00:00Z' })), card({ next_charge: '2026-07-11T00:00:00Z' }));
}

// ═══ 3 · The client's portal: the month over a project's messages ═══
{
  const { tlItemsHtml } = liftFrom('client.html', ['esc', 'rel', 'portalTodayYmd', 'tlItemsHtml'], { scope: { PTL_ICON: { message: '', system: '' } } });
  const months = (items) => [...at('2026-12-15T18:00:00Z', () => tlItemsHtml(items.map((x, i) => ({ type: 'message', title: `Message ${i}`, at: x })))).matchAll(/<div class="tl-month">([^<]*)<\/div>/g)].map((m) => m[1]).join(' | ');
  ok('the portal: a message sent at 6 PM on Nov 30 is under November', months(['2026-12-10T18:00:00Z', '2026-12-01T02:00:00Z']) === 'December 2026 | November 2026', months(['2026-12-10T18:00:00Z', '2026-12-01T02:00:00Z']));
  ok('the portal: …and all in one month still has no month over it', months(['2026-12-01T02:00:00Z', '2026-11-05T18:00:00Z']) === '', months(['2026-12-01T02:00:00Z', '2026-11-05T18:00:00Z']));
}

// ═══ 4 · The deal's page: the day a retainer ends ═══
{
  const line = pageCode('pipeline.html').split('\n').find((l) => /const ends=r\.ends_at&&/.test(l)) || '';
  const src = /const ends=(r\.ends_at&&[^;]+);/.exec(line)?.[1] || "'not found'";
  const ends = (iso) => new Function('r', `return ${src};`)({ ends_at: iso, status: 'active' });
  ok('the deal: a retainer paid up to 5 PM on Jan 10 ends on January 10, as the customer’s own page says', ends('2027-01-11T01:00:00Z') === 'January 10', ends('2027-01-11T01:00:00Z'));
}

// ═══ 5 · The editor: whether the announcement bar is on, in “On every page” (builder item 994) ═══
{
  const S = { settings: { announcement_text: 'Closed Friday' }, location: { timezone: 'America/Los_Angeles' } };
  const { siteToday } = liftFrom('presence-core.js', ['siteTz', 'siteToday'], { scope: { S } });
  const { pcEveryState } = liftFrom('presence-edit.js', ['pcEveryState'], { scope: { S, siteToday, pbNow: () => false } });
  const on = (now, day, zone) => { S.location = zone ? { timezone: zone } : null; S.settings.announcement_expires_at = day && `${day}T23:59:59+00:00`; return at(now, () => pcEveryState().annOn); };
  const LA = 'America/Los_Angeles';
  ok('the editor: at 4:30 PM on its last day, Dec 31, the bar is still on, as it is on the website', on(DEC31, '2026-12-31', LA) === true);
  ok('the editor: …until midnight there, not a minute longer', on('2027-01-01T07:59:00Z', '2026-12-31', LA) === true && on('2027-01-01T08:01:00Z', '2026-12-31', LA) === false);
  ok('the editor: a business in New York reads its own midnight on a computer in Burbank', on('2027-01-01T04:30:00Z', '2026-12-31', 'America/New_York') === true && on('2027-01-01T05:30:00Z', '2026-12-31', 'America/New_York') === false);
  ok('the editor: the night the clocks go back has its hour more', on('2026-11-02T07:30:00Z', '2026-11-01', LA) === true && on('2026-11-02T08:30:00Z', '2026-11-01', LA) === false);
  ok('the editor: no last day is on for good, and a day gone by is off', on(DEC31, null, LA) === true && on(DEC31, '2026-12-30', LA) === false);
}

console.log(`\n════ DATES ON THE PAGES (builder item 735): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
