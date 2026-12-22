// Sales item 360: a win is dated by the day it was won, everywhere. Home and Pipeline took the deal's last edit, so a
// deal marked Won by hand in October and edited in December was "won this month" there and not on Analytics; Home's
// six-month line and Recent wins did the same. The real handlers on the shared pretend database; made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/won_day_360_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-18T20:00:00Z', { ticking: true });   // noon in Burbank
const db = installFakePostgrest();
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 400)); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}`);
const P = '../../supabase/functions/presence';
const [S, A] = await Promise.all([import(`${P}/routes/sales.ts`), import(`${P}/routes/analytics.ts`)]);

const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222';
const id = (n) => `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`;
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const deal = (n, title, cents, over) => ({ id: id(n), site_id: SITE, title, stage: 'won', expected_value_cents: cents, converted_client_id: null, converted_at: null, updated_at: '2026-12-17T20:00:00Z', deleted_at: null, ...over });
const won = (n, at) => ({ id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`, site_id: SITE, deal_id: id(n), kind: 'stage_change', from_stage: 'contract', to_stage: 'won', created_at: at });
const BOOK = {
  presence_deals: [
    deal(1, 'October by hand', 500000),                                                                           // won Oct 5, edited yesterday
    deal(2, 'December by hand', 200000),
    deal(3, 'Won in November, a customer in December', 80000, { converted_client_id: CLIENT, converted_at: '2026-12-03T18:00:00Z' }),
    deal(4, 'The last evening of November', 10000),                                                               // 9 PM Nov 30 in Burbank, Dec 1 in London
    deal(5, 'A customer, no history', 3000, { converted_client_id: CLIENT, converted_at: '2026-12-02T18:00:00Z' }),
    deal(6, 'Two years ago, never touched', 700000, { updated_at: '2024-05-01T18:00:00Z' }),
    deal(7, 'Open', 90000, { stage: 'proposal' }),
  ],
  presence_deal_events: [won(1, '2026-10-05T18:00:00Z'), won(2, '2026-12-10T18:00:00Z'), won(3, '2026-11-20T18:00:00Z'), won(4, '2026-12-01T05:00:00Z'), won(6, '2024-05-01T18:00:00Z')],
  presence_invoices: [],
};
const summary = async (q = 'today=2026-12-18&tzo=480') => (await (await S.handleSalesSummary(new Request(`https://fn.test/functions/v1/presence/sales/summary?${q}`), site, owner, {})).json()).data;

db.reset(structuredClone(BOOK));
const d = await summary();
eq('360: Won this month is what was won in December, not what was edited in it', d.won_month, { count: 2, value_cents: 203000 });
eq('360: the six months behind Home’s line, each win in the month it was won', d.won_months, [
  { month: '2026-07', value_cents: 0 }, { month: '2026-08', value_cents: 0 }, { month: '2026-09', value_cents: 0 },
  { month: '2026-10', value_cents: 500000 }, { month: '2026-11', value_cents: 90000 }, { month: '2026-12', value_cents: 203000 }]);
eq('360: Recent wins, newest first by the day each was won', (d.recent_wins || []).map((w) => [w.title, w.closed_at.slice(0, 10)]), [
  ['December by hand', '2026-12-10'], ['A customer, no history', '2026-12-02'], ['The last evening of November', '2026-12-01'], ['Won in November, a customer in December', '2026-11-20'], ['October by hand', '2026-10-05']]);
ok('360: each one says which deal it is, for its link', (d.recent_wins || []).every((w) => /^dddddddd-/.test(w.id)) && !!d.recent_wins);
eq('360: every closed deal still counts in the win rate', [d.win_rate.won, d.win_rate.lost], [6, 0]);
const reads = db.log.filter((c) => c.method === 'GET' && c.url.includes('presence_deal_events') && c.url.includes('to_stage'));
ok('360: one read for the days, and none for a win nobody has touched in months', reads.length === 1 && !reads[0].url.includes(id(6)) && !reads[0].url.includes(id(7)) && reads[0].url.includes(`site_id=eq.${SITE}`), JSON.stringify(reads.map((c) => c.url)));

const dash = (await (await A.handleAnalyticsDashboard(new Request('https://fn.test/functions/v1/presence/analytics/dashboard?period=this_month&tzo=480'), site, {})).json()).data;
eq('360: Analytics says the same month and the same wins', [dash.sales.won.this_month, dash.sales.won.last_month.value_cents, dash.sales.recent_wins], [d.won_month, 90000, d.recent_wins]);

db.reset(structuredClone(BOOK));
db.fail.add('presence_deal_events');
const f = await summary();
eq('360: when the days can’t be read, no month is made up: nothing is sent for it', [f.won_month, f.goal, f.won_months, f.recent_wins], [null, null, undefined, undefined]);
ok('360: …and the rest of the numbers still are', f.open.count === 1 && f.total === 7);

console.log(`\n════ THE DAY A DEAL WAS WON (sales 360): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
