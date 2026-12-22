// ── Every typed amount is read one way, on the pages and by the server (builder item 996) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/typed_money_996_test.mjs
// A proposal's Discount typed "1,200" took $1 off and "$60" took nothing; a deal's value typed "5k" was $5; an imported
// "$5,000 - $10,000" was $1,000,000; an extra line typed "free" went out on the invoice as $0. Each page read its boxes
// by itself. Now one reading does it (amount.js ddsAmount), and this holds it there:
//   A  the pages: no parseFloat, number box with cents or hand-made reading of a typed amount in any shipped page, but
//      for the few named here with why. A page that brings one back fails
//   B  the reading itself: amounts, percents, and a box that takes either
//   C  the server: what isn't one amount is said in the same words and nothing is written, wherever such a box saves
// What a person sees beside each box is tests/e2e/typed-money-996.spec.ts. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('STRIPE_SECRET', 'sk_test_stub');
Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_test_stub');
for (const k of ['RESEND_KEY', 'RESEND_API_KEY', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
pinClock('2026-12-22T17:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 700) : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ═══ A. the pages ═══
const ROOT = new URL('../../', import.meta.url);
const pages = [...Deno.readDirSync(ROOT)].filter((f) => f.isFile && /\.(html|js)$/.test(f.name) && f.name !== 'admin-growth.html').map((f) => f.name).sort();   // admin-growth.html is never shipped (scripts/build-public.sh)
// what may stay, and why: none of these is an amount somebody typed
const FINE = [
  [/^parseFloat\((?:win\.|window\.)?getComputedStyle\(|^parseFloat\(\w+\.style\./, /./, 'a place or a size on the screen'],
  [/^parseFloat\((?:v|p\[3\]|cs\.\w+)\)/, /^a11y-check\.js$/, 'colors and sizes in a page’s own styles'],
  [/^parseFloat\((?:lcpMs|d\.\w+)\)/, /^audit\.html$/, 'the speeds Google’s test gives'],
  [/^parseFloat\(t\.font_scale\)/, /^developer\.html$/, 'a theme’s type size'],
  [/^parseFloat\(rt\.value\)/, /^presence-edit\.js$/, 'a star rating, 4.9'],
  [/^parseFloat\(m\[1\]/, /^inbox\.html$/, 'a notice’s headline, written by the server'],
  [/^step="0\.25"/, /^(?:crm|invoices|pipeline)\.html$/, 'a quantity: quarters of an hour'],
  [/^\.step = "0\.1"/, /^presence-edit\.js$/, 'a star rating, 4.9'],
  [/^\[\^0-9\.,\]/, /^pipeline\.html$/, 'an imported file’s cell: sheetCents, which refuses two amounts in one'],
  [/^\.value\|\|''\)\?Math\.round\(Math\.abs\(o\.value\)\*100/, /^pipeline\.html$/, 'an imported file’s own number: sheetCents'],
  [/^\.value=Math\.round\(\(\(i-1\)\+pct\/100\)\/n\*100/, /^client\.html$/, 'how far an upload has come'],
  [/^\.value-o\.prior\)\/o\.prior\*100/, /^sites\.html$/, 'a change in visits, in percent'],
];
const WAYS = [
  ['parseFloat reads "1,200" as 1 and "$60" as nothing', /parseFloat\s*\([^;\n]{0,60}/g],
  ['a number box with cents drops "$" and "free" without a word, and reads "60 to 80" as 6080', /step=\\?["'](?:0?\.\d+|any)["'\\]|\.step\s*=\s*["'](?:0?\.\d+|any)["']|step=(?:0?\.\d+|any)\b/g],
  ['keeping only the digits reads "60 to 80" as 6080', /\[\^(?:0-9|\\d)[.,\\\-]+\]|replace\(\/\[(?:\$,|,\$)[^\]]{0,4}\]/g],
  ['dollars made into cents by hand', /\.value\b[^;\n]{0,70}\*\s*100(?!\d)/g],
];
const lineAt = (s, i) => s.slice(0, i).split('\n').length;
const found = [];
for (const f of pages) {
  const s = await Deno.readTextFile(new URL(f, ROOT));
  for (const [why, re] of WAYS) for (const m of s.matchAll(re)) if (!FINE.some(([what, where]) => where.test(f) && what.test(s.slice(m.index, m.index + 120)))) found.push(`${f}:${lineAt(s, m.index)} ${why}: ${s.slice(Math.max(0, m.index - 30), m.index + 60).replace(/\s+/g, ' ')}`);
}
ok(`A: in ${pages.length} shipped pages and scripts no box for money is read by hand; ask ddsAmount (amount.js)`, pages.length > 60 && !found.length, `${found.length} found:\n        ${found.join('\n        ')}`);
{
  const loads = [];
  for (const f of pages.filter((x) => x.endsWith('.html'))) { const s = await Deno.readTextFile(new URL(f, ROOT)); if (/ddsAmount/.test(s) && !/src="\/shell-kit\.js"><\/script><script src="\/amount\.js"/.test(s)) loads.push(f); }
  ok('A: every page that asks ddsAmount loads the file it is in', !loads.length, loads.join(', '));
}

// ═══ B. the reading itself ═══
globalThis.window = globalThis;
await import('../../shell-kit.js'); await import('../../amount.js');
const M = globalThis.ddsAmount || { cents: () => 'none', percent: () => 'none', either: () => 'none', read: () => 'none', soFar: () => 'none', words: () => 'none' };
const AMOUNTS = [
  ['1,200', 120000], ['$1,200', 120000], ['$1,200.50', 120050], ['1200', 120000], ['$60', 6000], ['$ 60', 6000], [' 60 ', 6000], ['60.5', 6050], ['95.', 9500], ['.50', 50], ['0', 0], ['$0', 0],
  ['5k', 500000], ['2.5K', 250000], ['$1,234,567.89', 123456789], ['19.99', 1999], ['', null], ['   ', null],
];
const NOT_ONE = ['60 to 80', '60-80', '5-10k', 'free', '1.200,50', '1.200', '12,34', '1,2000', '1,20', '60 USD', '1 200', '$', '.', '10%', '-60', 'ten', '1.2.3', '$60 $80', '∞', '1e3'];
for (const [text, want] of AMOUNTS) ok(`B: "${text}" is ${want === null ? 'an empty box' : want + ' cents'}`, M.cents(text) === want, M.cents(text));
for (const text of NOT_ONE) ok(`B: "${text}" is not one amount`, M.cents(text) === undefined, M.cents(text));
for (const [text, want] of [['-60', -6000], ['-$1,200', -120000], ['$-60', -6000], ['−60', -6000], ['60', 6000]]) ok(`B: "${text}" on a line that can take money off is ${want} cents`, M.cents(text, true) === want, M.cents(text, true));
for (const [text, want] of [['10', 10], ['10%', 10], ['7.25', 7.25], ['8.875 %', 8.875], ['.5', 0.5], ['0', 0], ['100', 100], ['', null]]) ok(`B: "${text}" is ${want === null ? 'an empty box' : want + ' percent'}`, M.percent(text) === want, M.percent(text));
for (const text of ['8,25', '101', '-5', '$10', 'ten', '10-20', '1,200', '%']) ok(`B: "${text}" is not one percent`, M.percent(text) === undefined, M.percent(text));
for (const [text, set, want] of [['10', 'percent', { mode: 'percent', value: 10 }], ['10', 'fixed', { mode: 'fixed', value: 1000 }], ['1,200', 'fixed', { mode: 'fixed', value: 120000 }], ['10%', 'fixed', { mode: 'percent', value: 10 }],
  ['$60', 'percent', { mode: 'fixed', value: 6000 }], ['5k', 'percent', { mode: 'fixed', value: 500000 }], ['', 'fixed', null], ['1,200', 'percent', undefined], ['60 to 80', 'fixed', undefined]]) ok(`B: "${text}" in a box that takes either, set to ${set === 'fixed' ? 'an amount' : 'a percent'}, is ${want ? M.words(want) : want === null ? 'an empty box' : 'said'}`, same(M.either(text, set), want), JSON.stringify(M.either(text, set)));
const box = (value) => ({ value });
ok('B: the least and the most a box takes', M.read(box('0.49'), { least: 50, quiet: true }) === undefined && M.read(box('0.50'), { least: 50, quiet: true }) === 50 && M.read(box('1,000,000.01'), { most: 100000000, quiet: true }) === undefined && M.read(box('$1,000,000'), { most: 100000000, quiet: true }) === 100000000);
ok('B: an empty box: none, unless the box needs one', M.read(box(''), { quiet: true }) === null && M.read(box(''), { none: true, quiet: true }) === null && M.read(box(''), { need: 'Enter the amount.', quiet: true }) === undefined && M.read(box(''), { least: 50, quiet: true }) === undefined);
{ const rest = { none: 'to bill what’s left', least: 50, quiet: true };
  ok('B: where an empty box means something else ("leave blank to bill what’s left"), a 0 is not an empty box', M.read(box(''), rest) === null && M.read(box('0'), rest) === undefined && M.read(box('0.50'), rest) === 50); }
{ const b = box('1'); const seen = ['1', '1,', '1,2', '1,20', '1,200', '1,200 or', ''].map((v) => { b.value = v; return M.soFar(b); }); ok('B: a total that follows the typing keeps the last amount while "1,200" is half typed', same(seen, [100, 100, 100, 100, 120000, 120000, null]), JSON.stringify(seen)); }
{ const b = box('60 to 80'); b.defaultValue = '1500.00'; const seen = [M.soFar(b), (b.value = '', M.soFar(b)), (b.value = 'free', M.soFar(b))]; ok('B: a first text that isn’t one amount leaves the one the box was drawn with in the total; an emptied box takes it out', same(seen, [150000, null, null]), JSON.stringify(seen)); }

{ // Bookings fills a service's price in from the site's own list, whose prices are words (presence-core.js bkPriceCents)
  const core = await Deno.readTextFile(new URL('presence-core.js', ROOT)), a = core.indexOf('function bkPriceCents(');
  const listed = new Function('ddsAmount', core.slice(a, core.indexOf('\n}', a) + 2) + '\nreturn bkPriceCents;')(M);
  const slips = [
    ['$5k', 500000], ['$.50', 50], ['$75', 7500], ['65', 6500], ['$1,200.50', 120050], ['$0', 0], ['', null], [null, null],   // one amount, the way every box is read
    ['From $65', 6500], ['from $1,200, parts extra', 120000], ['$65/hour', 6500], ['Only $65.', 6500], ['From $5k', 500000], ['$ 65 each', 6500], ['$5k/mo', 500000],   // its one number, with a $
    ['Free, 30 minutes', null], ['from 65', null], ['$60 to $80', null], ['$60-80', null], ['$65 for 30 minutes', null], ['$2M', null], ['$1.200', null], ['€65', null], ['100% yours', null], ['Call us', null], ['Free', null],
  ].filter(([text, want]) => listed(text) !== want).map(([text, want]) => `${JSON.stringify(text)} is ${listed(text)}, not ${want}`);
  ok('B: a price from the site’s own list is one amount, or the one number with a $ among its words; anything else is left for the owner', !slips.length, slips.join('; ')); }

// ═══ C. the server ═══
const uuid = (n) => `99600000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = uuid(996), OWNER = uuid(2), DEAL = uuid(3), DRAFT = uuid(4), SENT = uuid(5), PAGED = uuid(6), EST = uuid(7), EST_SENT = uuid(8), CAT = uuid(9), TYPE = uuid(10), OFF = uuid(11);
const db = installFakePostgrest();
const pg = globalThis.fetch, outside = [];
globalThis.fetch = (url, init) => { const u = new URL(String(url)); if (/stripe|resend/.test(u.hostname)) { outside.push(u.pathname); return Promise.resolve(new Response('{}', { status: 200 })); } return pg(url, init); };
const srv = (p) => import(`../../supabase/functions/presence/${p}`);
const S = await srv('routes/sales.ts'), E = await srv('routes/estimates.ts'), PP = await srv('routes/proposal_pages.ts'), CT = await srv('routes/content.ts'), BK = await srv('routes/booking.ts'), SH = await srv('routes/domain_shop.ts');
const { svc } = await srv('lib/db.ts');
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const who = { kind: 'client', userId: uuid(1), tenantId: null, role: 'client', email: 'owner@example.com', jwt: 'j', requestId: 'r' };
const at = '2026-12-01T17:00:00Z', $1200 = { mode: 'fixed', value: 120000 };
const LINES = [{ label: 'Website', qty: 1, unit_cents: 600000 }], META = { __meta__: { discount: $1200, tax_pct: 9.5 } };
const doc = (id, status, extra = {}) => ({ id, site_id: SITE, deal_id: DEAL, title: 'Website', line_items: [...LINES, META], subtotal_cents: 600000, currency: 'usd', terms: '', status, version: 1, sent_at: status === 'draft' ? null : at, expires_at: null, decided_at: null, deleted_at: null, created_at: at, updated_at: at, ...extra });
const PAGE = (cents) => ({ design: 'photo', cover: { title: 'A new website' }, sections: [{ id: 's1', kind: 'price', body: '' }], price: { lines: [], packages: [{ id: 'p1', name: 'Growth', cents, starts: true }], addons: [] } });
function world() {
  db.reset({
    presence_sites: [site],
    presence_identity: [{ site_id: SITE, business_name: 'Blue Finch Studio' }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Cafe website', stage: 'proposal', contact_id: null, source: 'manual', source_submission_id: null, expected_value_cents: 600000, expected_close: null, notes: '', assigned_to: null, retainer: null, converted_client_id: null, converted_site_id: null, deleted_at: null, created_at: at, updated_at: at }],
    presence_proposals: [doc(DRAFT, 'draft'), doc(SENT, 'sent'), doc(PAGED, 'draft', { page: PAGE(600000) })],
    presence_estimates: [doc(EST, 'draft'), doc(EST_SENT, 'sent')],
    presence_sales_templates: [{ id: CAT, site_id: SITE, kind: 'proposal', name: '__services_catalog__', title: '', body: '', line_items: [{ label: 'Logo refresh', qty: 1, unit_cents: 45000 }], deleted_at: null, updated_at: at }],
    presence_invoices: [], presence_deal_events: [], presence_customer_costs: [], presence_money_returns: [], presence_contacts: [], presence_change_events: [],
    presence_settings: [{ site_id: SITE, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }],
    presence_offerings: [{ id: OFF, site_id: SITE, name: 'Water heaters', price_text: 'From $400', sort_order: 0, is_visible: true, deleted_at: null }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, offering_id: null, name: 'Bouquet class', duration_min: 30, price_cents: 6000, description: '', active: true, sort_order: 0, deposit_cents: null, deposit_refund_hours: null, deleted_at: null }],
    presence_appointments: [], presence_service_links: [],
    presence_stripe_accounts: [{ site_id: SITE, account_id: 'acct_Fake996Biz0001', charges_enabled: true, details_submitted: true, payouts_enabled: true, livemode: false, business_name: '', disabled_reason: '', disconnected_at: null, started_at: at, checked_at: at }],
  });
  outside.length = 0;
}
const req = (method, b) => new Request('https://fn.test/x', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const heard = async (p) => { const r = await p; let body = null; try { body = await r.json(); } catch { /* none */ } return { status: r.status, body }; };
const written = () => db.log.filter((c) => c.method !== 'GET' && c.method !== 'HEAD').map((c) => `${c.method} ${c.url.split('?')[0]}`);
const SAY = 'Write one amount up to $1,000,000, like 60 or 1,200.', FOR = (what) => `Write one amount for “${what}” up to $1,000,000, like 60 or 1,200.`, PCT = 'Write one percent from 0 to 100, like 10 or 7.25.';
const BAD = ['1,200', '$60', '60 to 80', 'free', '1.200,50', -500, 100000001, true];
const row = (t, id) => db.tables[t].find((r) => r.id === id);
/** Every value in `bad` is answered 422 with `words`, and nothing is written. */
async function refuses(name, bad, send, words) {
  const slips = [];
  for (const v of bad) {
    world();
    const r = await heard(send(v)).catch((e) => ({ status: 'threw', body: String(e) })), w = written();
    if (r.status !== 422 || r.body?.message !== words || w.length || outside.length) slips.push(`${JSON.stringify(v)} → ${r.status} ${JSON.stringify(r.body?.message ?? r.body?.data ?? r.body).slice(0, 160)}${w.length ? ' wrote ' + w.join(', ') : ''}${outside.length ? ' asked ' + outside.join(', ') : ''}`);
  }
  ok(`C: ${name}: said, and nothing is written (${bad.length} ways)`, !slips.length, '\n        ' + slips.join('\n        '));
}
const newDeal = (v) => S.handleSalesDeals(req('POST', { title: 'Spring menu', expected_value_cents: v }), site, who, {});
const deal = (v) => S.handleSalesDeal(req('PATCH', { expected_value_cents: v }), site, who, DEAL, {});
const services = (v) => S.handleSalesServices(req('PUT', { services: [{ name: 'Logo refresh', price_cents: v }] }), site, who, {});
const invoice = (b) => S.handleSalesInvoice(req('POST', { purpose: 'service', title: 'Website', send: false, ...b }), site, who, DEAL, {});
const plan = (v) => S.handleSalesSchedule(req('POST', { total_cents: v, stages: [{ percent: 50, label: 'Half' }, { label: 'The rest' }] }), site, who, DEAL, {});
await refuses('a new deal’s value', BAD, newDeal, SAY);
await refuses('a deal’s value, changed', BAD, deal, SAY);
await refuses('a price in the services list', BAD, services, FOR('Logo refresh'));
await refuses('an invoice’s amount', BAD, (v) => invoice({ amount_cents: v }), SAY);
await refuses('an amount on one of an invoice’s lines', ['1,200', '$60', 'free', null, 100000001], (v) => invoice({ amount_cents: 50000, lines: [{ label: 'Website', qty: 1, amount_cents: 50000 }, { label: 'Hosting', qty: 1, amount_cents: v }] }), FOR('Hosting'));
await refuses('a payment plan’s total', BAD, plan, SAY);
const docs = [
  ['a new proposal', (b) => S.handleSalesProposalCreate(req('POST', { title: 'Website', line_items: LINES, ...b }), site, who, DEAL, {})],
  ['a proposal’s draft', (b) => S.handleSalesProposalEdit(req('PATCH', b), site, who, DRAFT, {})],
  ['a proposal, revised', (b) => S.handleSalesProposalRevise(req('POST', b), site, who, SENT, {})],
  ['a new estimate', (b) => E.handleEstimateCreate(req('POST', { title: 'Website', line_items: LINES, ...b }), site, who, DEAL, {})],
  ['an estimate’s draft', (b) => E.handleEstimateEdit(req('PATCH', b), site, who, EST, {})],
  ['an estimate, revised', (b) => E.handleEstimateRevise(req('POST', b), site, who, EST_SENT, {})],
];
const page = (b, cents = 600000) => PP.handleProposalPagePut(req('PUT', { page: PAGE(cents), ...b }), site, PAGED, {});
for (const [name, send] of [...docs, ['a proposal’s page', page]]) {
  await refuses(`${name}: its discount in dollars`, BAD, (v) => send({ discount: { mode: 'fixed', value: v } }), SAY);
  await refuses(`${name}: its discount in percent`, ['ten', '10%', -5, 150], (v) => send({ discount: { mode: 'percent', value: v } }), PCT);
  await refuses(`${name}: its tax`, ['8,25', 'free', -1, 120], (v) => send({ tax_pct: v }), PCT);
}
for (const [name, send] of docs) await refuses(`${name}: a line’s price`, [...BAD, null], (v) => send({ line_items: [{ label: 'Hosting', qty: 1, unit_cents: v }] }), FOR('Hosting'));
await refuses('a package’s price on a proposal’s page', BAD, (v) => page({}, v), FOR('Growth'));
await refuses('the late fee', ['25 dollars', '$60', 'free', -500, 1000001], (v) => CT.handleSettings(req('PUT', { late_fee_mode: 'flat', late_fee_value: v }), svc, site, who, {}), 'Write one amount up to $10,000, like 60 or 1,200.');
await refuses('the studio’s price on top of a domain', ['1,200', '$5', 'free', -500, 100001, true], (v) => SH.handleShopPrice(req('PUT', { markup_cents: v }), 'PUT', site, who, {}), 'Write one amount up to $1,000, like 60 or 12.50.');

// what was right stays right: whole cents as they were sent, digits as text, and an empty box is still none
{
  const got = [];
  for (const v of [120000, '120000', 119999.99999999999, 100000000]) { world(); const r = await heard(newDeal(v)); got.push([r.status, row('presence_deals', r.body?.data?.id)?.expected_value_cents]); }
  for (const v of [null, '', undefined]) { world(); const r = await heard(newDeal(v)); got.push([r.status, row('presence_deals', r.body?.data?.id)?.expected_value_cents]); }
  ok('C: a new deal keeps the cents it is sent, up to $1,000,000, and none is $0', same(got, [[201, 120000], [201, 120000], [201, 120000], [201, 100000000], [201, 0], [201, 0], [201, 0]]), JSON.stringify(got));
  world(); await heard(deal(250000)); const a = row('presence_deals', DEAL).expected_value_cents; await heard(deal(null));
  ok('C: …and a deal’s value changes, and is taken away', a === 250000 && row('presence_deals', DEAL).expected_value_cents === 0);
  world(); let r = await heard(S.handleSalesServices(req('PUT', { services: [{ name: 'Logo refresh', price_cents: 60000 }, { name: 'A chat' }] }), site, who, {}));
  ok('C: the services list keeps its prices; one with none is $0', r.status === 200 && same(r.body.data, [{ name: 'Logo refresh', price_cents: 60000 }, { name: 'A chat', price_cents: 0 }]), JSON.stringify(r));
  world(); r = await heard(invoice({ amount_cents: 45000, lines: [{ label: 'Website', qty: 1, amount_cents: 50000 }, { label: 'Less a deposit', qty: 1, amount_cents: -5000 }] }));
  ok('C: an invoice’s line can still take money off', r.status === 201 && same(row('presence_invoices', r.body.data.id).lines, [{ label: 'Website', qty: 1, amount_cents: 50000 }, { label: 'Less a deposit', qty: 1, amount_cents: -5000 }]), JSON.stringify(r).slice(0, 400));
  world(); r = await heard(plan(''));
  ok('C: a payment plan with no total typed still takes the deal’s own', r.status === 201 && r.body.data.total_cents === 600000, JSON.stringify(r).slice(0, 300));
  const kept = [];
  const metaOf = (x) => (x?.line_items || []).find((l) => l && l.__meta__)?.__meta__ || {};
  for (const [name, send] of [...docs, ['a proposal’s page', page]]) {
    world(); r = await heard(send({ discount: { mode: 'percent', value: 12.5 }, tax_pct: '8.25' }));
    const one = metaOf(r.body?.data);
    world(); r = await heard(send({ discount: null, tax_pct: null }));
    const none = metaOf(r.body?.data);
    if (!same([one.discount, one.tax_pct], [{ mode: 'percent', value: 12.5 }, 8.25]) || none.discount || none.tax_pct) kept.push(`${name}: ${JSON.stringify([one, none])}`);
  }
  ok('C: a discount and a tax are kept as sent, and taken away', !kept.length, kept.join('; '));
}

// the rules on their own, for the boxes that record money
{
  const IB = await srv('lib/invoice_billing.ts'), IC = await srv('lib/invoice_changes.ts'), CO = await srv('routes/costs.ts'), RI = await srv('lib/recurring_invoices.ts'), RT = await srv('commerce/retainers.ts'), RC = await srv('commerce/retainer_change.ts');
  const DAY = '2026-12-22', open = { status: 'open', amount_cents: 50000, title: 'Website', due_date: null }, paid = { status: 'paid', paid_method: 'check', amount_cents: 50000 };
  const start = { title: 'Website care', every: 'month', first_on: '2027-01-05' };
  const RUNNING = { status: 'active', stripe_subscription_id: 'sub_1', amount_cents: 20000, interval: 'month' };
  const says = [
    ['a payment recorded', (v) => IB.validatePayment({ amount_cents: v, method: 'check', paid_on: DAY }, open, DAY).message, SAY],
    ['money given back', (v) => IC.validateMoneyBack({ amount_cents: v, method: 'check', on: DAY }, paid, 0, DAY).message, SAY],
    ['an invoice’s amount, changed', (v) => IC.validateInvoiceEdit({ amount_cents: v }, open, 0, DAY).message, SAY],
    ['a cost', (v) => CO.validateCost({ label: 'Domain', amount_cents: v }, DAY).message, SAY],
    ['a recurring invoice', (v) => RI.validateRecurringStart({ ...start, amount_cents: v }, DAY).error, SAY],
    ['a recurring invoice, changed', (v) => RI.validateRecurringChange({ amount_cents: v }, {}, DAY).error, SAY],
    ['a retainer', (v) => RT.validateRetainerInput(v, 'month').error, SAY],
    ['a retainer’s new amount', (v) => RC.changeProblem(RUNNING, v, '2027-02-01', DAY), 'Write one amount up to $100,000, like 60 or 1,200.'],
  ];
  for (const [name, ask, words] of says) { const slips = BAD.filter((v) => ask(v) !== words).map((v) => `${JSON.stringify(v)} → ${ask(v)}`); ok(`C: ${name}: said in the same words (${BAD.length} ways)`, !slips.length, slips.join('; ')); }
  ok('C: an empty payment is still all that is due; an empty amount elsewhere is still asked for', IB.validatePayment({ method: 'check', paid_on: DAY }, open, DAY).value?.amount_cents === 50000 && IC.validateMoneyBack({ amount_cents: null, method: 'check', on: DAY }, paid, 0, DAY).message === 'Enter the amount you gave back.'
    && CO.validateCost({ label: 'Domain', amount_cents: '' }, DAY).message === 'Enter what it cost.' && RI.validateRecurringStart({ ...start, amount_cents: null }, DAY).error === 'Enter an amount of at least $0.50.' && RT.validateRetainerInput(null, 'month').error === 'Enter a retainer amount of at least $1.00.');
}

// ═══ D. a deposit larger than the price (find 4 of Dec 22) ═══
{
  const OVER = 'The deposit can’t be more than the price.';
  const make = (b) => heard(BK.handleBookingTypeCreate(req('POST', { name: 'Leaf clearing', duration_min: 60, ...b }), site, who, {}));
  const save = (b) => heard(BK.handleBookingTypeUpdate(req('PATCH', { name: 'Bouquet class', duration_min: 30, ...b }), site, TYPE, who, {}));
  const tick = (b) => heard(BK.handleOfferingBooking(req('PUT', { bookable: true, duration_min: 60, ...b }), site, OFF, who, {}));
  const type = () => row('presence_appointment_types', TYPE), said = (r) => r.status === 422 && r.body.error === 'validation' && r.body.field === 'deposit_cents' && r.body.message === OVER && !written().length;
  world(); let r = await make({ price_cents: 6000, deposit_cents: 10000, deposit_refund: 'any' });
  ok('D: a new service at $60 with a $100 deposit: said by the deposit, nothing made', said(r), JSON.stringify([r, written()]));
  world(); r = await save({ price_cents: 6000, deposit_cents: 10000, deposit_refund: 'any' });
  ok('D: a service saved at $60 with a $100 deposit: said, nothing written', said(r), JSON.stringify([r, written()]));
  world(); type().deposit_cents = 5000; type().deposit_refund_hours = 24; r = await save({ price_cents: 4000 });
  ok('D: a price lowered under the deposit it already has: said, nothing written', said(r), JSON.stringify([r, written()]));
  world(); type().deposit_cents = 5000; db.fail.add('presence_appointment_types'); r = await save({ price_cents: 4000 }); db.fail.clear();
  ok('D: when the deposit it has can’t be read, it says to try again and writes nothing', r.status === 502 && type().price_cents === 6000, JSON.stringify([r, written()]));
  const fine = [];
  for (const [name, b, want] of [['the same as the price', { price_cents: 6000, deposit_cents: 6000 }, [6000, 6000]], ['with no price', { price_cents: null, deposit_cents: 10000 }, [null, 10000]], ['with a price of $0', { price_cents: 0, deposit_cents: 10000 }, [0, 10000]], ['under it', { price_cents: 6000, deposit_cents: 2000 }, [6000, 2000]], ['taken off', { price_cents: 6000, deposit_cents: null }, [6000, null]]]) {
    world(); if (name === 'taken off') type().deposit_cents = 9000; r = await save({ ...b, deposit_refund: 'any' }); if (r.status !== 200 || !same([type().price_cents, type().deposit_cents], want)) fine.push(`${name}: ${JSON.stringify([r, type().price_cents, type().deposit_cents])}`);
  }
  ok('D: a deposit the same as the price, under it, with no price, with a price of $0, or taken off is saved', !fine.length, fine.join('; '));
  // the services list has no box for the deposit, so it says where to change it
  const linked = (extra) => Object.assign(type(), { offering_id: OFF, name: 'Water heaters', price_cents: 40000, deposit_cents: 10000, deposit_refund_hours: 24 }, extra);
  const WHERE = 'This one has a $100 deposit to book, more than its price. Change the deposit in Bookings first.';
  world(); linked(); r = await tick({ price_cents: 6000 });
  ok('D: "Price to book online" typed under the deposit: said by the price, with where to change it, and its $400 stays', r.status === 422 && r.body.field === 'price_cents' && r.body.message === WHERE && !written().length && type().price_cents === 40000, JSON.stringify([r, written()]));
  world(); linked({ active: false }); db.tables.presence_offerings[0].price_text = '$60'; r = await tick({});
  ok('D: …and so is a plain price on the list under it', r.status === 422 && r.body.message === WHERE && type().active === false, JSON.stringify([r, written()]));
  world(); linked(); r = await tick({ price_cents: 10000 });
  ok('D: a price at the deposit is taken', r.status === 200 && type().price_cents === 10000, JSON.stringify(r));
  world(); linked(); r = await heard(BK.handleOfferingBooking(req('PUT', { bookable: false }), site, OFF, who, {}));
  ok('D: unticked, booking stops whatever the deposit', r.status === 200 && type().active === false, JSON.stringify(r));
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
