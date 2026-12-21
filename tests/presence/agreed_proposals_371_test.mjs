// ── Every accepted proposal on a deal adds up (sales item 371) ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/agreed_proposals_371_test.mjs
// A second, smaller proposal accepted on a deal took the first one's place: the deal's $900 became $50 and its $25 a
// month plan was lost. An accepted extra proposal adds to what was agreed and never takes its place. A proposal a
// revision replaced (Revise stamps superseded_by on it) is the one exception: the revision takes its place.
const L = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const prop = (id, cents, over = {}, meta = {}) => ({ id, status: 'accepted', deleted_at: null, ...over, line_items: [{ label: 'Work', qty: 1, unit_cents: cents }, ...(Object.keys(meta).length ? [{ __meta__: meta }] : [])] });
const first = prop('p1', 90000, {}, { recurring: { label: 'Care', cents: 2500, every: 'month' } });
const extra = prop('p2', 5000);
ok('the rule is beside dealWorth', typeof L.agreedProposals === 'function' && typeof L.agreedValue === 'function');
if (L.agreedValue) {
  const both = L.agreedValue([first, extra]);
  ok('an accepted extra proposal adds to what was agreed: $900 and $50 and a year of $25 a month', both.one_time_cents === 95000 && both.value_cents === 95000 + 30000 && both.count === 2, JSON.stringify(both));
  ok('…and the monthly plan is kept', JSON.stringify(both.plans) === JSON.stringify([{ cents: 2500, every: 'month' }]) && both.plan?.cents === 2500, JSON.stringify(both.plans));
  const revised = prop('p3', 80000, {}, { revised_from: 'p1' });
  const old = prop('p1', 90000, {}, { superseded_by: 'p3', recurring: { label: 'Care', cents: 2500, every: 'month' } });
  const r = L.agreedValue([old, revised, extra]);
  ok('a revision takes the place of the version it replaced, and the extra still adds', r.one_time_cents === 85000 && r.count === 2 && r.plans.length === 0, JSON.stringify(r));
  ok('declined, sent, draft and removed proposals never count', L.agreedValue([prop('a', 1, { status: 'declined' }), prop('b', 1, { status: 'sent' }), prop('c', 1, { status: 'draft' }), prop('d', 1, { deleted_at: '2026-12-01' })]).count === 0);
  const twoPlans = L.agreedValue([prop('m', 0, {}, { recurring: { label: 'a', cents: 2500, every: 'month' } }), prop('n', 0, {}, { recurring: { label: 'b', cents: 1000, every: 'month' } }), prop('y', 0, {}, { recurring: { label: 'c', cents: 12000, every: 'year' } })]);
  ok('plans add up by month and by year', JSON.stringify(twoPlans.plans) === JSON.stringify([{ cents: 3500, every: 'month' }, { cents: 12000, every: 'year' }]) && twoPlans.value_cents === 3500 * 12 + 12000, JSON.stringify(twoPlans));
  ok('nothing agreed is nothing', L.agreedValue([]).value_cents === 0 && L.agreedValue(null).plan === null);
}
// the deal page's own worth and plan (lib/next_step.ts), by the same rule
const N = await import('../../supabase/functions/presence/lib/next_step.ts');
const withTotals = (p) => ({ ...p, total_cents: L.proposalTotals(p.line_items).total_cents });
ok('the deal page’s worth adds every agreed proposal when the deal has no value of its own', N.dealWorth({ deal: { expected_value_cents: 0 }, proposals: [withTotals(first), withTotals(extra)], invoices: [] }) === 95000);
ok('…and its plan is every agreed proposal’s plan, added up', JSON.stringify(N.agreedPlan([first, extra, prop('p9', 0, {}, { recurring: { label: 'More', cents: 1000, every: 'month' } })])) === JSON.stringify({ cents: 3500, every: 'month' }));
ok('…without a revision’s old version', N.agreedPlan([prop('o', 0, {}, { superseded_by: 'n', recurring: { label: 'Old', cents: 2500, every: 'month' } }), prop('n', 0, {}, { revised_from: 'o', recurring: { label: 'New', cents: 3000, every: 'month' } })])?.cents === 3000);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
