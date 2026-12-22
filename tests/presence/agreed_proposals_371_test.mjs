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
// an extra proposal's own page: what was asked before it went out was for the earlier work
{ const A = { id: 'A', status: 'accepted', decided_at: '2026-11-21T18:00:00Z', sent_at: '2026-11-20T18:00:00Z', line_items: [] };
  const B = { id: 'B', status: 'sent', sent_at: '2026-11-25T18:00:00Z', line_items: [] };
  ok('an extra sent after other work was agreed: the time it went out', L.extraSentAt([A, B], B) === '2026-11-25T18:00:00.000Z');
  ok('…still once it is accepted itself', L.extraSentAt([A, { ...B, status: 'accepted', decided_at: '2026-11-26T18:00:00Z' }], { ...B, status: 'accepted' }) === '2026-11-25T18:00:00.000Z');
  ok('the first proposal is no extra, though another was accepted after it', L.extraSentAt([A, { ...B, status: 'accepted', decided_at: '2026-11-26T18:00:00Z' }], A) === null);
  const B1 = { id: 'B1', status: 'sent', sent_at: '2026-11-22T18:00:00Z', line_items: [{ __meta__: { superseded_by: 'B2' } }] };
  const B2 = { id: 'B2', status: 'sent', sent_at: '2026-11-28T18:00:00Z', line_items: [{ __meta__: { revised_from: 'B1' } }] };
  ok('a revised extra counts from when its first version went out', L.extraSentAt([A, B1, B2], B2) === '2026-11-22T18:00:00.000Z');
  const R2 = { id: 'R2', status: 'sent', sent_at: '2026-11-28T18:00:00Z', line_items: [{ __meta__: { revised_from: 'A' } }] };
  ok('a revision of the agreed work is no extra: its old version is its own', L.extraSentAt([{ ...A, line_items: [{ __meta__: { superseded_by: 'R2' } }] }, R2], R2) === null);
  ok('another proposal only sent, declined or removed makes no extra', L.extraSentAt([{ ...A, status: 'sent' }, B], B) === null && L.extraSentAt([{ ...A, status: 'declined' }, B], B) === null && L.extraSentAt([{ ...A, deleted_at: '2026-11-22T00:00:00Z' }, B], B) === null);
  ok('times that can’t be read make no extra', L.extraSentAt([A, { ...B, sent_at: null }], { ...B, sent_at: null }) === null && L.extraSentAt([], null) === null); }
// the record page's own copy (crm.html): "All paid up", what's left to bill and the plan, by the same rule.
// Live on Dec 21: with $300 of $600 paid, accepting a $50 extra made the tile read "All paid up".
const crm = Deno.readTextFileSync(new URL('../../crm.html', import.meta.url));
const fnSrc = (src, name) => { const i = src.indexOf(`\nfunction ${name}(`); if (i < 0) return ''; let depth = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) { const ch = src[k]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return src.slice(i + 1, k + 1); } return ''; };
const pageSrc = (crm.match(/\nconst propReplaced=.*\n/) || [''])[0] + ['agreedProps', 'leftOfProposal', 'planOnDeal'].map((n) => fnSrc(crm, n)).join('\n');
const page = (deal, billed) => new Function('DEAL', 'billedOnDeal', 'fmtC', pageSrc + '\nreturn { left: leftOfProposal(), plan: planOnDeal() };')(deal, () => billed, (c) => '$' + c / 100);
const D = { deal: {}, proposals: [
  { id: 'a', status: 'accepted', total_cents: 60000, plan: { cents: 2500, every: 'month' }, decided_at: '2026-11-01T00:00:00Z', line_items: [] },
  { id: 'b', status: 'accepted', total_cents: 5000, plan: null, decided_at: '2026-11-20T00:00:00Z', line_items: [] },
  { id: 'o', status: 'accepted', total_cents: 99900, plan: { cents: 9900, every: 'month' }, decided_at: '2026-10-01T00:00:00Z', line_items: [{ __meta__: { superseded_by: 'a' } }] },
  { id: 'x', status: 'accepted', total_cents: 77700, deleted_at: '2026-11-21T00:00:00Z', line_items: [] },
  { id: 'd', status: 'declined', total_cents: 12300, line_items: [] }] };
const pg = page(D, 30000);
ok('the record page: $300 billed of $600 and $50 agreed leaves $350 to bill, so never "All paid up"', !!pg.left && pg.left.total === 65000 && pg.left.left === 35000, JSON.stringify(pg.left));
ok('…and its plan is the $25 a month agreed (a revision’s old version and a removed proposal left out)', !!pg.plan && pg.plan.cents === 2500 && pg.plan.every === 'month', JSON.stringify(pg.plan));
ok('…with nothing agreed there is nothing to bill and no plan', page({ deal: {}, proposals: [D.proposals[4]] }, 0).left === null && page({ deal: {}, proposals: [] }, 0).plan === null);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
