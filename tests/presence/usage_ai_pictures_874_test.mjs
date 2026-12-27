// ── Builder item 874: Usage counts the pictures AI made, beside the words ───────────────────
// The month's AI row keeps three numbers, the tokens in, the tokens out and `images`, and the
// monthly limit counts all three (commerce/metering.ts). Usage read the first two, so a client
// whose pictures were made in Visual Studio cost nothing there. Now:
//   · each client's month carries the pictures made and what they cost, beside the words, and
//     both are in the client's total and the studio's;
//   · one price list, commerce/pricing.ts, the limit's own: a picture costs here what it costs
//     there, and words cost what the model they run on costs. They were priced as the sales AI's,
//     a model twenty times dearer than the one a client's words run on (item 409);
//   · a part that couldn't be read is null and says so, and the page says numbers are missing. The
//     AI row failing alone used to read as a month with no AI in it.
// Fake names only.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/usage_ai_pictures_874_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-21T19:00:00.000Z';
pinClock(NOW, { ticking: true });
const db = installFakePostgrest({ users: { 'jwt-owner': { id: 'u-owner', email: 'owner@studio.example' } } });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const P = '../../supabase/functions/presence';
const { foldCosts, handleUsage } = await import(`${P}/agency/usage.ts`);
const { checkAiCeiling, recordImageUsage, recordUsage } = await import(`${P}/commerce/metering.ts`);
const { IMAGE_PRICE_PER_IMAGE, MODEL_PRICES } = await import(`${P}/commerce/pricing.ts`);
const { SMALL_MODEL } = await import('../../supabase/functions/_shared/ai_model.ts');
const round = (n) => Math.round(n * 1000) / 1000;

const PICTURE = round(IMAGE_PRICE_PER_IMAGE * 100);   // 4 cents
const wordsCents = (i, o) => round((i * MODEL_PRICES[SMALL_MODEL].inputPerM + o * MODEL_PRICES[SMALL_MODEL].outputPerM) / 1e6 * 100);

// ═══ 1. the sums: words only, pictures only, both, and neither ═══
const usage = (over = {}) => ({ publishes: 1, cost_cents: 10, asks: { count: 0, cost_cents: 0 }, ...over });
const reads = (over = {}) => ({
  sites: [{ id: 'w', client_id: 'cw' }, { id: 'p', client_id: 'cp' }, { id: 'b', client_id: 'cb' }, { id: 'n', client_id: 'cn' }],
  usage: { w: usage(), p: usage(), b: usage(), n: usage() },
  ai: [
    { client_id: 'cw', input_tokens: 1_000_000, output_tokens: 100_000, images: 0 },
    { client_id: 'cp', input_tokens: 0, output_tokens: 0, images: 12 },
    { client_id: 'cb', input_tokens: 2_000_000, output_tokens: 200_000, images: 3 },
  ],
  checks: [], scans: [], emails: [], emailsReady: true, deals: [], recurring: [], ...over,
});
{
  const c = foldCosts(reads());
  const w = c.get('w'), p = c.get('p'), b = c.get('b'), n = c.get('n');
  const words = wordsCents(1_000_000, 100_000);
  ok('words only: what the words cost, at the price of the model they run on, and no pictures', words === 15 && w.ai.cents === words && w.ai.pictures?.count === 0 && w.ai.pictures?.cents === 0, JSON.stringify(w.ai));
  ok('pictures only: twelve made, four cents each', PICTURE === 4 && p.ai.pictures?.count === 12 && p.ai.pictures?.cents === 48 && p.ai.cents === 48, JSON.stringify(p.ai));
  ok('both: the words and the pictures, each with its own cost, and the AI part is the two together', b.ai.pictures?.count === 3 && b.ai.pictures?.cents === 12 && b.ai.cents === round(wordsCents(2_000_000, 200_000) + 12), JSON.stringify(b.ai));
  ok('neither: a month with no AI in it is a true zero', n.ai && n.ai.cents === 0 && n.ai.pictures?.count === 0, JSON.stringify(n.ai));
  ok('each client’s month counts the pictures', w.total_cents === 25 && p.total_cents === 58 && b.total_cents === round(10 + wordsCents(2_000_000, 200_000) + 12) && n.total_cents === 10, [w, p, b, n].map((x) => x.total_cents).join(' '));
  const withMore = foldCosts(reads({ checks: [{ site_id: 'p', cost_usd: 0.42 }], usage: { w: usage(), p: usage({ asks: { count: 2, cost_cents: 2 } }), b: usage(), n: usage() } })).get('p');
  ok('the monthly AI check and the portal’s questions stay with the words, never with the pictures', withMore.ai.pictures?.cents === 48 && withMore.ai.cents === 92, JSON.stringify(withMore.ai));
  const odd = foldCosts(reads({ ai: [{ client_id: 'cw', input_tokens: null, output_tokens: 'x', images: null }, { client_id: 'cp', images: -4 }, { client_id: 'cb', images: '3' }] }));
  ok('an empty or odd number in the row is none, never a minus or a "not a number"', odd.get('w').ai.cents === 0 && odd.get('p').ai.cents === 0 && odd.get('p').ai.pictures?.count === 0 && odd.get('b').ai.pictures?.count === 3 && odd.get('b').ai.cents === 12, JSON.stringify([...odd.values()].map((x) => x.ai)));
}

// ═══ 2. a part that couldn't be read says so, and is never a zero ═══
{
  const known = { checks: [{ site_id: 'p', cost_usd: 0.42 }] };
  const noRow = foldCosts(reads({ ...known, ai: null })).get('p');
  ok('the AI row couldn’t be read: the AI part says so, though the monthly check could be read', noRow.ai === null && noRow.ai_why === 'unavailable', JSON.stringify(noRow));
  ok('…and the total is only what was read', noRow.total_cents === 10, String(noRow.total_cents));
  const noChecks = foldCosts(reads({ checks: null })).get('p');
  ok('the monthly AI check couldn’t be read: the AI part says so too', noChecks.ai === null && noChecks.ai_why === 'unavailable', JSON.stringify(noChecks.ai));
  const noAsks = foldCosts(reads({ usage: { w: usage(), p: { publishes: 1, cost_cents: 10 }, b: usage(), n: usage() }, asksRead: false })).get('p');
  ok('the portal’s questions couldn’t be read: the AI part says so too', noAsks.ai === null && noAsks.ai_why === 'unavailable', JSON.stringify(noAsks.ai));
  const all = foldCosts(reads()).get('p');
  ok('the shape the page reads (tests/e2e/usage-pictures-874.spec.ts answers with the same)', JSON.stringify(Object.keys(all)) === JSON.stringify(['publishes_cents', 'ai', 'ai_why', 'scans', 'emails', 'emails_why', 'total_cents', 'retainer', 'retainer_why']) && JSON.stringify(Object.keys(all.ai)) === '["cents","pictures"]' && JSON.stringify(Object.keys(all.ai.pictures)) === '["count","cents"]', JSON.stringify(all));
  ok('when every read worked nothing is said to be missing', all.ai_why === null && all.emails_why === null && all.retainer_why === null, JSON.stringify(all));
  const noDeals = foldCosts(reads({ deals: null })).get('p'), noRec = foldCosts(reads({ recurring: null })).get('p');
  ok('a retainer that couldn’t be read is not "none set up"', noDeals.retainer === null && noDeals.retainer_why === 'unavailable' && noRec.retainer === null && noRec.retainer_why === 'unavailable', JSON.stringify([noDeals.retainer_why, noRec.retainer_why]));
}

// ═══ 3. the page's answer, against the database ═══
const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
const id = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const [W, PIC, BOTH, OTHER] = ['1', '2', '3', '4'].map(id);
const [CW, CP, CB, CO] = ['a', 'b', 'c', 'd'].map(id);
const DEAL = id('e');
const member = { agency_id: AG, role: 'owner', user_id: 'u-owner', email: 'owner@studio.example' };
const site = (sid, client_id) => ({ id: sid, client_id, edition: 'presence', status: 'live', last_published_at: '2026-12-02T09:00:00Z' });
const world = () => db.reset({
  presence_agency_clients: [W, PIC, BOTH].map((s) => ({ agency_id: AG, site_id: s, status: 'active' })).concat([{ agency_id: id('f'), site_id: OTHER, status: 'active' }]),
  presence_sites: [site(W, CW), site(PIC, CP), site(BOTH, CB), site(OTHER, CO)],
  presence_publishes: [], presence_ai_checks: [], presence_rank_grid_scans: [], presence_portal_asks: [], presence_email_site_months: [],
  presence_deals: [{ id: DEAL, converted_site_id: PIC }],
  presence_recurring_invoices: [{ deal_id: DEAL, amount_cents: 25000, every: 'month', currency: 'usd', status: 'active', deleted_at: null }],
  presence_ai_usage: [
    { client_id: CW, period: '2026-12', input_tokens: 1_000_000, output_tokens: 100_000, images: 0 },
    { client_id: CP, period: '2026-12', input_tokens: 0, output_tokens: 0, images: 12 },
    { client_id: CP, period: '2026-11', input_tokens: 0, output_tokens: 0, images: 5 },
    { client_id: CB, period: '2026-12', input_tokens: 2_000_000, output_tokens: 200_000, images: 3 },
    { client_id: CO, period: '2026-12', input_tokens: 0, output_tokens: 0, images: 900 },
  ],
  presence_entitlements: [CW, CP, CB].map((c) => ({ client_id: c, product: 'presence', plan: 'presence', founder: false })),
});
const real = globalThis.fetch;
/** Ask the page's route, with `broken(path)` naming the reads that get no answer ('throw') or a bad one ('500'). */
const ask = async (month = '', broken = () => '') => {
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    // the files are counted, so a healthy answer is a whole one and "some numbers are missing" means something here
    if (u.pathname === '/rest/v1/rpc/presence_media_usage') return new Response(JSON.stringify([{ files: 2, bytes: 1000 }]), { status: 200 });
    if (u.pathname.startsWith('/rest/v1/rpc/')) return new Response(JSON.stringify([]), { status: 200 });
    const how = broken(u.pathname.replace('/rest/v1/', ''));
    if (how === 'throw') throw new TypeError('connection reset');
    if (how === '500') return new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    return real(url, init);
  };
  try {
    const r = await quiet(() => handleUsage(new Request('http://x/agency/usage' + (month ? '?month=' + month : '')), '/agency/usage', 'GET', member, {}, NOW));
    return await r.json();
  } finally { globalThis.fetch = real; }
};
{
  world();
  const body = await ask();
  const w = body.data[W].cost, p = body.data[PIC].cost, b = body.data[BOTH].cost;
  ok('route, words only: their cost and no pictures', w.ai.cents === 15 && w.ai.pictures?.count === 0, JSON.stringify(w.ai));
  ok('route, pictures only: this month’s twelve, never last month’s', p.ai.pictures?.count === 12 && p.ai.pictures?.cents === 48 && p.total_cents === 48, JSON.stringify(p));
  ok('route, both: each with its own cost', b.ai.pictures?.count === 3 && b.ai.pictures?.cents === 12 && b.ai.cents === 42, JSON.stringify(b.ai));
  ok('route: the studio’s total counts them, and another studio’s pictures never', body.cost_totals.cost_cents === 15 + 48 + 42 && !body.data[OTHER], JSON.stringify(body.cost_totals));
  ok('route: nothing is said to be missing when every read worked', body.partial === false && w.ai_why === null && w.retainer_why === null, JSON.stringify([body.partial, w]));
  const last = await ask('2026-11');
  ok('route: last month shows last month’s pictures', last.data[PIC].cost.ai.pictures?.count === 5 && last.data[PIC].cost.ai.pictures?.cents === 20 && last.data[W].cost.ai.cents === 0, JSON.stringify(last.data[PIC].cost.ai));

  // the limit reads the same row: a picture costs a client here what it costs them there
  const limit = await quiet(() => checkAiCeiling(CP, new Date(NOW)));
  ok('the monthly limit and Usage put the same price on the same pictures', round(limit.spent_usd * 100) === p.ai.pictures?.cents, JSON.stringify([limit, p.ai]));
}

// ═══ 4. a read that failed ═══
for (const how of ['500', 'throw']) {
  const say = how === 'throw' ? 'no answer' : 'a bad answer';
  world();
  const whole = await ask();
  const ai = await ask('', (t) => t === 'presence_ai_usage' ? how : '');
  ok(`${say} for the month’s AI: every client says so, and the numbers are marked as missing some`, [W, PIC, BOTH].every((s) => ai.data[s].cost.ai === null && ai.data[s].cost.ai_why === 'unavailable') && ai.partial === true && whole.partial === false && whole.data[PIC].cost.ai !== null, JSON.stringify([ai.partial, ai.data[PIC].cost]));
  const checks = await ask('', (t) => t === 'presence_ai_checks' ? how : '');
  ok(`${say} for the monthly AI check: the AI part says so too`, checks.data[PIC].cost.ai === null && checks.partial === true, JSON.stringify([checks.partial, checks.data[PIC].cost.ai]));
  const asks = await ask('', (t) => t === 'presence_portal_asks' ? how : '');
  ok(`${say} for the portal’s questions: the AI part says so too`, asks.data[PIC].cost.ai === null && asks.partial === true, JSON.stringify([asks.partial, asks.data[PIC].cost.ai]));
  const scans = await ask('', (t) => t === 'presence_rank_grid_scans' ? how : '');
  ok(`${say} for the map scans: marked as missing, the AI part is still whole`, scans.data[PIC].cost.scans === null && scans.data[PIC].cost.ai.cents === 48 && scans.partial === true, JSON.stringify([scans.partial, scans.data[PIC].cost]));
  const mail = await ask('', (t) => t === 'presence_email_site_months' ? how : '');
  ok(`${say} for the emails: marked as missing`, mail.data[PIC].cost.emails === null && mail.data[PIC].cost.emails_why === 'unavailable' && mail.partial === true, JSON.stringify([mail.partial, mail.data[PIC].cost.emails_why]));
  for (const t0 of ['presence_deals', 'presence_recurring_invoices']) {
    const r = await ask('', (t) => t === t0 ? how : '');
    ok(`${say} for ${t0 === 'presence_deals' ? 'the deals' : 'the recurring invoices'}: the retainer couldn’t be read, it isn’t "none"`, r.data[PIC].cost.retainer === null && r.data[PIC].cost.retainer_why === 'unavailable' && r.partial === true, JSON.stringify([r.partial, r.data[PIC].cost.retainer_why]));
  }
}
{
  // a studio with no deals at all has no retainers, and that is a true "none"
  world();
  db.tables.presence_deals = []; db.tables.presence_recurring_invoices = [];
  const none = await ask();
  ok('no deals at all: no retainer, and nothing is said to be missing', none.data[PIC].cost.retainer === null && none.data[PIC].cost.retainer_why === null, JSON.stringify(none.data[PIC].cost));
}

// ═══ builder item 1013: the month the AI is counted in turns at the studio's midnight, not at 4 PM ═══
{
  const was = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, init = {}) => { seen.push(init.body ? JSON.parse(String(init.body)).p_period : new URL(String(url)).searchParams.get('period')?.slice(3)); return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  const at = async (iso) => {
    seen.length = 0; const now = new Date(iso), who = { siteId: 's1', clientId: 'c1', agent: 'visual' };
    await recordImageUsage(who, 'm', 3, now); await recordUsage(who, 'm', 10, 10, now); await checkAiCeiling('c1', now);
    return [...new Set(seen.filter(Boolean))].join();
  };
  // …and by whoever reads the count for the operator: the cost list in Admin, and Health when its database function is missing
  const { handleAdmin } = await import(`${P}/routes/admin.ts`), { readHealthCounts } = await import(`${P}/routes/system.ts`);
  const kept = globalThis.fetch, readers = async (iso) => {
    const want = Date.parse(iso); pinClock(want); const off = Date.now() - want; if (off) pinClock(want - off);   // the evening run moves every pin
    const got = [];
    globalThis.fetch = async (url) => {
      const u = new URL(String(url)); if (u.pathname.endsWith('/presence_ai_usage')) got.push(u.searchParams.get('period')?.slice(3));
      return /presence_health_counts/.test(u.pathname) ? new Response('{}', { status: 404 }) : new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '*/0' } });
    };
    await handleAdmin(new Request('http://stub.local/admin/ai-usage'), '/admin/ai-usage', 'GET', {}, {}); const list = got.splice(0).join();
    await readHealthCounts(want); globalThis.fetch = kept; pinClock(NOW, { ticking: true });
    return [list, [...new Set(got)].join()];
  };
  const operator = await readers('2027-01-01T01:25:00Z'), next = await readers('2027-01-01T08:05:00Z');
  ok('1013: the operator’s two reads of that evening ask for December too, and for January after midnight', operator.join() === '2026-12,2026-12' && next.join() === '2027-01,2027-01', JSON.stringify([operator, next]));
  const evening = await at('2027-01-01T01:25:00Z'), after = await at('2027-01-01T08:05:00Z'), summer = await at('2026-07-01T06:30:00Z');
  globalThis.fetch = was;
  ok('1013: pictures and words made on Dec 31 at 5:25 PM are December’s, and so is the limit (was: January’s)', evening === '2026-12', evening);
  ok('1013: …and the new month starts at midnight, in summer as in winter', after === '2027-01' && summer === '2026-06', JSON.stringify([after, summer]));
  // the page: "Last month" is the one before the month the server calls this one
  const { liftFrom } = await import('./page_fns.mjs');
  const last = (thisMonth) => liftFrom('usage.html', ['monthOf'], { scope: { NOW_MONTH: thisMonth } }).monthOf('last');
  ok('1013: “Last month” in Usage is the month before the studio’s own (was: the one still running, after 4 PM on its last day)', last('2026-12') === '2026-11' && last('2027-01') === '2026-12', JSON.stringify([last('2026-12'), last('2027-01')]));
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ AI PICTURES ON USAGE (builder item 874): ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
