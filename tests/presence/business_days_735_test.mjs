// ── The last days and months worked out on London's clock (builder item 735) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/business_days_735_test.mjs
// From 4 PM in Burbank (5 in summer) it is already tomorrow in London, and on a month's last evening already next month.
// Each part runs the real code at 4:30 PM Pacific, on a month's last evening and across a clock change, for a business in
// Burbank and, where it matters, one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('APPROVAL_SECRET', 'business-days-secret-0123456789abcdef');
const U = (n, k = '7') => `${k.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STUDIO = U(1), OWNER = U(2), EAST = U(3), EAST_OWNER = U(4), CLIENT = U(5), SITE = U(6), DEAL = U(7), EAST_CLIENT = U(8), EAST_DEAL = U(9), PROJECT = U(10);
const db = installFakePostgrest({ unique: { presence_care_months: [['deal_id', 'month']], presence_plan_notices: [['client_id', 'kind', 'period']] } });
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const LA = 'America/Los_Angeles', NY = 'America/New_York';
const at = async (iso, fn) => { const back = pinClock(iso); try { return await fn(); } finally { back(); } };
// the moments: 4:30 PM Pacific on Dec 21, and on Dec 31, a month's last evening
const DEC21 = '2026-12-22T00:30:00Z', DEC31 = '2027-01-01T00:30:00Z';

// ═══ A · Monthly care goes by the studio's own month (review F495, F518) ═══
{
  const M = await import(`${P}/lib/care_month.ts`);
  const { handleCareBoard, handleCareSave } = await import(`${P}/routes/care.ts`);
  const ask = (id, subject, created_at, site = STUDIO, client = CLIENT) => ({ id: U(id, '8'), site_id: site, client_id: client, subject, status: 'open', created_at, deleted_at: null });
  const deal = (id, site, title, client) => ({ id, site_id: site, title, contact_id: null, converted_client_id: client, converted_site_id: null, created_project_id: null, deleted_at: null, retainer: { status: 'active', amount_cents: 30000, interval: 'month' }, updated_at: DEC21 });
  const seed = () => db.reset({
    presence_sites: [{ id: STUDIO, client_id: OWNER }, { id: EAST, client_id: EAST_OWNER }],
    presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: LA, created_at: '2026-01-01T00:00:00Z' }, { id: U(2, '9'), site_id: EAST, timezone: NY, created_at: '2026-01-01T00:00:00Z' }],
    presence_deals: [deal(DEAL, STUDIO, 'Bakery care', CLIENT), deal(EAST_DEAL, EAST, 'Diner care', EAST_CLIENT)],
    clients: [{ id: CLIENT, name: 'Corner Bakery' }, { id: EAST_CLIENT, name: 'Corner Diner' }],
    presence_support_requests: [
      ask(1, 'Asked Nov 30, 6 PM in Burbank', '2026-12-01T02:00:00Z'),
      ask(2, 'Asked Dec 10', '2026-12-10T18:00:00Z'),
      ask(3, 'Asked Dec 31, 4:15 PM in Burbank', '2027-01-01T00:15:00Z'),
    ],
    presence_care_months: [], presence_plan_notices: [],
  });
  const board = async (site, month, now) => { const r = await handleCareBoard(new Request(`https://x/sales/care${month ? '?month=' + month : ''}`), { id: site }, {}, now); return { status: r.status, ...(await r.json()) }; };
  const asked = (b) => (b.data?.rows?.[0]?.asked || []).map((a) => a.subject.replace(/^Asked /, '').replace(/ in Burbank$/, '')).join(' | ');

  seed();
  const dec = await board(STUDIO, '', DEC31);
  ok('A · 4:30 PM on Dec 31 in Burbank: this month is still December', dec.data?.month === '2026-12-01', dec);
  ok('A · …with what they asked at 4:15 that afternoon, and not what they asked on the evening of Nov 30', asked(dec) === 'Dec 31, 4:15 PM | Dec 10', asked(dec));
  const nov = await board(STUDIO, '2026-11', DEC31);
  ok('A · …which is on November’s board, across the change to winter time', asked(nov) === 'Nov 30, 6 PM', asked(nov));
  ok('A · January’s board has none of them', asked(await board(STUDIO, '2027-01', DEC31)) === '');
  ok('A · in New York it is December until midnight there, and January five minutes later', (await board(EAST, '', '2027-01-01T04:55:00Z')).data?.month === '2026-12-01' && (await board(EAST, '', '2027-01-01T05:05:00Z')).data?.month === '2027-01-01');

  // the two edges of November 2026, whose clocks go back on its first day: it starts at 7:00 UTC and ends at 8:00 UTC
  seed();
  db.tables.presence_support_requests = [
    ask(4, 'Asked Oct 31, 11:59 PM', '2026-11-01T06:59:00Z'), ask(5, 'Asked Nov 1, 12:01 AM', '2026-11-01T07:01:00Z'),
    ask(6, 'Asked Nov 30, 11:59 PM', '2026-12-01T07:59:00Z'), ask(7, 'Asked Dec 1, 12:01 AM', '2026-12-01T08:01:00Z'),
  ];
  ok('A · a month starts and ends at midnight in Burbank, summer time at one end and winter time at the other', asked(await board(STUDIO, '2026-11', DEC21)) === 'Nov 30, 11:59 PM | Nov 1, 12:01 AM', asked(await board(STUDIO, '2026-11', DEC21)));

  seed();
  const save = async (site, dealId, body, now) => { const r = await handleCareSave(new Request('https://x/c', { method: 'PUT', body: JSON.stringify(body) }), { id: site }, { email: 'studio@example.com' }, dealId, {}, now); return { status: r.status, ...(await r.json()) }; };
  const kept = await save(STUDIO, DEAL, { what_i_did: 'Fixed the menu page.' }, DEC31);
  ok('A · what was done that evening is saved under December', kept.status === 200 && db.tables.presence_care_months.length === 1 && db.tables.presence_care_months[0].month === '2026-12-01', db.tables.presence_care_months);
  ok('A · …and a month the page names is that month', (await save(STUDIO, DEAL, { month: '2026-11', what_i_did: 'Checked the forms.' }, DEC31)).status === 200 && db.tables.presence_care_months.some((c) => c.month === '2026-11-01'));

  // a studio's clock that can't be read is never a guess at the month
  seed();
  db.fail.add('presence_locations');
  const blind = await board(STUDIO, '', DEC31), blindSave = await save(STUDIO, DEAL, { what_i_did: 'Fixed the menu page.' }, DEC31);
  const named = await save(STUDIO, DEAL, { month: '2026-12', what_i_did: 'Fixed the menu page.' }, DEC31);
  db.fail.delete('presence_locations');
  ok('A · its clock can’t be read: the board asks to try again, and nothing is saved under a guessed month', blind.status === 502 && blindSave.status === 502 && named.status === 200 && db.tables.presence_care_months.length === 1, { blind, blindSave, named });

  // from the 20th, on each studio's own clock
  seed();
  const nudge = async (now) => { const r = await M.runCareNudge(now); return { ...r, periods: db.tables.presence_plan_notices.map((n) => `${n.client_id === OWNER ? 'Burbank' : 'New York'} ${n.period}`).sort().join(', ') }; };
  ok('A · 4:30 PM on Dec 19 in Burbank: nobody is asked yet', (await nudge('2026-12-20T00:30:00Z')).periods === '');
  ok('A · the 20th comes to New York first', (await nudge('2026-12-20T05:30:00Z')).periods === 'New York care:2026-12');
  ok('A · …then to Burbank, once each', (await nudge('2026-12-20T17:00:00Z')).told === 1 && (await nudge('2026-12-20T18:00:00Z')).periods === 'Burbank care:2026-12, New York care:2026-12');
  seed();
  const last = await nudge(DEC31);
  ok('A · on Dec 31 at 4:30 PM the words are still about December', last.periods === 'Burbank care:2026-12, New York care:2026-12' && db.tables.presence_plan_notices.every((n) => /for December 2026$/.test(n.headline)), { last, notices: db.tables.presence_plan_notices });
  seed();
  db.tables.presence_care_months = [{ id: U(1, 'a'), site_id: STUDIO, deal_id: DEAL, month: '2026-12-01', what_i_did: 'Done', done_at: DEC21 }];
  ok('A · …and whoever is done for December isn’t in them', (await nudge(DEC31)).periods === 'New York care:2026-12');
  seed();
  db.fail.add('presence_locations');
  const unread = await nudge(DEC31);
  db.fail.delete('presence_locations');
  ok('A · their clocks can’t be read: nobody is told, and the job says it fell short', unread.told === 0 && unread.failures > 0 && unread.periods === '', unread);
}

console.log(`\n════ DAYS AND MONTHS WHERE THE BUSINESS IS (builder item 735): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
