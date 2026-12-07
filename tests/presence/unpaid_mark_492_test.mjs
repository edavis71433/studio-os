// ── Builder item 492: a client who owes the studio says so on their Sites card ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/unpaid_mark_492_test.mjs
//
// Getting paid never touched the client's site: a past-due retainer only raised a notice. The
// card now carries `unpaid` (how many invoices past due, how much, since when), by the one money
// rule (lib/money_state.ts). A draft nobody sent, a payment under way, a paid or void invoice is
// never unpaid, and nothing is ever taken down by itself. Fake names only.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const { unpaidBySite } = await import('../../supabase/functions/presence/agency/sites.ts');
const TODAY = '2026-12-06';
const inv = (over) => ({ customer_site_id: 's1', status: 'open', due_date: '2026-11-03', amount_cents: 30000, stripe_url: 'https://pay.example/1', first_sent_at: '2026-10-20T10:00:00Z', link_gen: 1, processing_since: null, dispute_status: null, ...over });
{
  const m = unpaidBySite([inv({}), inv({ due_date: '2026-11-20', amount_cents: 15000 }), inv({ customer_site_id: 's2', due_date: '2026-12-10' })], TODAY);
  const s1 = m.get('s1');
  ok('two invoices past due: how many, how much, and the oldest due day', s1 && s1.count === 2 && s1.cents === 45000 && s1.since === '2026-11-03', JSON.stringify(s1));
  ok('one not yet due is not unpaid', !m.has('s2'));
  const none = unpaidBySite([
    inv({ status: 'paid' }), inv({ status: 'void' }),
    inv({ processing_since: '2026-12-05T10:00:00Z' }),                                         // a payment under way
    inv({ stripe_url: null, first_sent_at: null, link_gen: 0 }),                              // a draft nobody sent
    inv({ due_date: TODAY }),                                                                  // due today is not past due
    inv({ customer_site_id: null }),
  ], TODAY);
  ok('paid, void, processing, a draft, due today, or no client site: never unpaid', none.size === 0, JSON.stringify([...none]));
  ok('an empty or missing list is nothing', unpaidBySite([], TODAY).size === 0 && unpaidBySite(null, TODAY).size === 0);
}
const failed = results.filter((r) => !r.p);
console.log(`\n════ UNPAID MARK, ITEM 492: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
