// ── Oct 2026 benchmark, items 1 + 2: money in four states, one formula ──────
//   deno run --allow-read tests/presence/money_state_test.mjs
// Paid · Processing · Upcoming · Overdue come from ONE function,
// supabase/functions/presence/lib/money_state.ts. The four pages that render
// money (client.html, today.html, crm.html, pipeline.html) have no bundler, so
// each carries a VERBATIM JS mirror. This suite imports the module, extracts every page's
// copy, pins the copies byte-identical to each other, and runs ONE case table
// against all five — so a drift in any copy fails here, not in a client's
// Invoices tab. Structural pins lock the wiring: the routes attach `state`,
// the pay link returns to /client.html?paid=, the webhook stamps Processing
// instead of lying "paid" on an unsettled session, and the reminder sweep
// skips a settling payment.
import { moneyState, MONEY_WORD, MONEY_TONE, moneyBuckets } from '../../supabase/functions/presence/lib/money_state.ts';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ── the mirrors: extracted from each page, evaluated, compared ──
const BLOCK = /function moneyState\(i,todayYmd,pending\)\{[\s\S]*?\n\}\nconst MONEY_WORD=[^\n]*\nconst MONEY_TONE=[^\n]*\nfunction moneyBuckets\(list,todayYmd,pending\)\{[\s\S]*?\n  return b;\n\}/;
const pages = {};
for (const f of ['client.html', 'today.html', 'crm.html', 'pipeline.html']) {
  const m = BLOCK.exec(read(f));
  ok(`${f}: carries the verbatim moneyState / MONEY_WORD / MONEY_TONE / moneyBuckets mirror`, !!m);
  if (m) pages[f] = { src: m[0], fns: new Function(m[0] + ';return {moneyState,MONEY_WORD,MONEY_TONE,moneyBuckets};')() };
}
const srcs = Object.values(pages).map((p) => p.src);
ok('the four page mirrors are byte-identical to each other', srcs.length === 4 && srcs.every((s) => s === srcs[0]));
// the module's body, with its TS signatures reduced to the JS ones, must equal the page copy
const lib = read('supabase/functions/presence/lib/money_state.ts')
  .replace(/^\/\*\*[\s\S]*?\*\/\n/gm, '')   // the doc comments between the exports
  .replace(/export function moneyState\([^)]*\)[^{]*\{/, 'function moneyState(i,todayYmd,pending){')
  .replace(/export const MONEY_WORD[^=]*= ?/, 'const MONEY_WORD=')
  .replace(/export const MONEY_TONE[^=]*= ?/, 'const MONEY_TONE=')
  .replace(/export function moneyBuckets\([^)]*\)[^{]*\{/, 'function moneyBuckets(list,todayYmd,pending){')
  .replace(/const b: MoneyBuckets=/, 'const b=');
const libBlock = BLOCK.exec(lib);
ok('lib/money_state.ts: its body (types aside) IS the page mirror', !!libBlock && !!srcs[0] && libBlock[0] === srcs[0]);

// ── one case table, five implementations ──
const T = '2026-10-20';
const CASES = [
  ['null row → no state', [null, T], ''],
  ['paid wins over everything', [{ status: 'paid', due_date: '2020-01-01', processing_since: '2026-10-19T00:00:00Z' }, T], 'paid'],
  ['void → no money state', [{ status: 'void', due_date: '2020-01-01' }, T], ''],
  ['canceled → no money state', [{ status: 'canceled' }, T], ''],
  ['processing_since stamped (ACH settling) → processing, even when overdue', [{ status: 'open', due_date: '2020-01-01', processing_since: '2026-10-19T00:00:00Z' }, T], 'processing'],
  ['the browser just paid it (pending id) → processing', [{ id: 'v2', status: 'open', due_date: '2020-01-01' }, T, ['v2']], 'processing'],
  ['pending id of ANOTHER invoice → not processing', [{ id: 'v3', status: 'open', due_date: '2020-01-01' }, T, ['v2']], 'overdue'],
  ['pending matches by string (ids compare as text)', [{ id: 7, status: 'open' }, T, ['7']], 'processing'],
  ['open, due yesterday → overdue', [{ status: 'open', due_date: '2026-10-19' }, T], 'overdue'],
  ['the server marked it not sent (sales item 141) → draft, even past its date', [{ status: 'open', due_date: '2020-01-01', not_sent: true }, T], 'draft'],
  ['not_sent must be the boolean true: a string or a row without it is never a draft', [{ status: 'open', due_date: '2020-01-01', not_sent: 'true' }, T], 'overdue'],
  ['a draft that is paid is paid; one that is settling is processing', [{ status: 'open', not_sent: true, processing_since: '2026-10-19T00:00:00Z' }, T], 'processing'],
  ['open, due today → upcoming (due today is not late)', [{ status: 'open', due_date: '2026-10-20' }, T], 'upcoming'],
  ['open, due tomorrow → upcoming', [{ status: 'open', due_date: '2026-10-21' }, T], 'upcoming'],
  ['open, no due date → upcoming', [{ status: 'open', due_date: null }, T], 'upcoming'],
  ['no status at all (receivables items) → open → by date', [{ due_date: '2026-10-01' }, T], 'overdue'],
  ['a timestamp due_date compares by its date part only', [{ status: 'open', due_date: '2026-10-19T23:59:59Z' }, T], 'overdue'],
  ['junk due_date → upcoming, never overdue', [{ status: 'open', due_date: 'soon' }, T], 'upcoming'],
  ['no today → never overdue (the caller forgot its calendar)', [{ status: 'open', due_date: '2020-01-01' }, ''], 'upcoming'],
  ['the caller\'s calendar decides: due 2026-10-20 is overdue only once today is the 21st', [{ status: 'open', due_date: '2026-10-20' }, '2026-10-21'], 'overdue'],
  // sales items 126, 127: money that came back through Stripe
  ['paid, refunded in full → refunded', [{ status: 'paid', amount_cents: 100000, refunded_cents: 100000 }, T], 'refunded'],
  ['paid, part refunded → still paid (the row names what was refunded)', [{ status: 'paid', amount_cents: 100000, refunded_cents: 20000 }, T], 'paid'],
  ['paid in dollars (/client/billing), refunded in full in cents → refunded', [{ status: 'paid', amount: 1000, refunded_cents: 100000 }, T], 'refunded'],
  ['paid, nothing refunded, a $0 invoice → paid', [{ status: 'paid', amount_cents: 0, refunded_cents: 0 }, T], 'paid'],
  ['paid, a dispute open → disputed', [{ status: 'paid', amount_cents: 100000, dispute_status: 'open' }, T], 'disputed'],
  ['paid, the dispute lost → lost', [{ status: 'paid', amount_cents: 100000, dispute_status: 'lost' }, T], 'lost'],
  ['paid, the dispute won → paid again', [{ status: 'paid', amount_cents: 100000, dispute_status: 'won' }, T], 'paid'],
  ['an open dispute outranks a refund', [{ status: 'paid', amount_cents: 100000, refunded_cents: 100000, dispute_status: 'open' }, T], 'disputed'],
  ['refunded words never touch an unpaid invoice', [{ status: 'open', due_date: '2026-10-19', refunded_cents: 5000, dispute_status: 'open' }, T], 'overdue'],
  // sales item 234: paid in parts, the refund is compared with the whole invoice (the row plus its parts)
  ['paid $400 then $600, the $600 given back → still paid: $400 was kept', [{ status: 'paid', amount_cents: 60000, refunded_cents: 60000, parts_cents: 40000 }, T], 'paid'],
  ['paid in parts and every cent given back → refunded', [{ status: 'paid', amount_cents: 60000, refunded_cents: 100000, parts_cents: 40000 }, T], 'refunded'],
  ['parts_cents in dollars rows too (/client/billing)', [{ status: 'paid', amount: 600, refunded_cents: 60000, parts_cents: 40000 }, T], 'paid'],
];
for (const [name, args, want] of CASES) {
  const got = [moneyState(...args), ...Object.values(pages).map((p) => p.fns.moneyState(...args))];
  ok(`moneyState: ${name}`, got.every((g) => g === want), `want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
}
ok('MONEY_WORD: the four words, the three for money that came back, and the one for an invoice nobody sent (sales item 141), exactly', JSON.stringify(MONEY_WORD) === JSON.stringify({ paid: 'Paid', processing: 'Processing', upcoming: 'Upcoming', overdue: 'Overdue', refunded: 'Refunded', disputed: 'Disputed', lost: 'Dispute lost', draft: 'Not sent yet' })
  && Object.values(pages).every((p) => JSON.stringify(p.fns.MONEY_WORD) === JSON.stringify(MONEY_WORD)));
ok('MONEY_TONE: one colour family per state — good · info · neutral · bad', JSON.stringify(MONEY_TONE) === JSON.stringify({ paid: 'good', processing: 'info', upcoming: '', overdue: 'bad', refunded: '', disputed: 'bad', lost: 'bad', draft: '' })
  && Object.values(pages).every((p) => JSON.stringify(p.fns.MONEY_TONE) === JSON.stringify(MONEY_TONE)));

// buckets: cents or dollars in, counts + cents out; voided rows count nowhere
const LIST = [
  { id: 'a', status: 'paid', amount_cents: 120000 },
  { id: 'b', status: 'open', due_date: '2026-10-01', amount_cents: 90000 },        // overdue
  { id: 'c', status: 'open', due_date: '2026-11-01', amount: 800 },               // upcoming, dollars
  { id: 'd', status: 'open', processing_since: '2026-10-19T00:00:00Z', amount_cents: 50000 },
  { id: 'e', status: 'void', amount_cents: 999999 },
  { id: 'f', status: 'open', due_date: null, amount: 12.34 },                      // upcoming, cents rounding
];
const WANT = { paid: { count: 1, cents: 120000 }, processing: { count: 1, cents: 50000 }, upcoming: { count: 2, cents: 81234 }, overdue: { count: 1, cents: 90000 } };
ok('moneyBuckets: counts + cents per state, dollars converted, void counted nowhere — identical in the module and every page',
  JSON.stringify(moneyBuckets(LIST, T)) === JSON.stringify(WANT) && Object.values(pages).every((p) => JSON.stringify(p.fns.moneyBuckets(LIST, T)) === JSON.stringify(WANT)));
ok('moneyBuckets: the pending ids move a row to processing', moneyBuckets(LIST, T, ['b']).processing.cents === 140000 && moneyBuckets(LIST, T, ['b']).overdue.count === 0);
{
  // sales items 126, 127: part refunded counts what was kept; refunded, disputed and lost count nowhere
  const BACK = [
    { id: 'p', status: 'paid', amount_cents: 100000, refunded_cents: 20000 },
    { id: 'r', status: 'paid', amount_cents: 50000, refunded_cents: 50000 },
    { id: 'd', status: 'paid', amount_cents: 70000, dispute_status: 'open' },
    { id: 'l', status: 'paid', amount_cents: 30000, dispute_status: 'lost' },
    { id: 'w', status: 'paid', amount: 400, dispute_status: 'won' },
  ];
  const want = JSON.stringify({ paid: { count: 2, cents: 120000 }, processing: { count: 0, cents: 0 }, upcoming: { count: 0, cents: 0 }, overdue: { count: 0, cents: 0 } });
  ok('moneyBuckets: a part refund counts only what was kept, a won dispute counts again, and refunded, disputed and lost rows count nowhere, in the module and every page',
    JSON.stringify(moneyBuckets(BACK, T)) === want && Object.values(pages).every((p) => JSON.stringify(p.fns.moneyBuckets(BACK, T)) === want));
}
ok('moneyBuckets: junk in → four empty buckets', JSON.stringify(moneyBuckets(null, T)) === JSON.stringify({ paid: { count: 0, cents: 0 }, processing: { count: 0, cents: 0 }, upcoming: { count: 0, cents: 0 }, overdue: { count: 0, cents: 0 } }));

// ── structural pins: the wiring ──
const cd = read('supabase/functions/presence/routes/client_delivery.ts');
const sales = read('supabase/functions/presence/routes/sales.ts');
const stripe = read('supabase/functions/presence/commerce/stripe.ts');
const hook = read('supabase/functions/stripe-webhook/index.ts');
const life = read('supabase/functions/presence/commerce/lifecycle.ts');
const client = read('client.html');
const today = read('today.html');
const crm = read('crm.html');
const pipe = read('pipeline.html');
ok('/client/billing: imports the one formula and ships `state` per invoice', /from '\.\.\/lib\/money_state\.ts'/.test(cd) && /const state = moneyState\(\{ \.\.\.i, parts_cents: i\.paid_so_far_cents \|\| 0 \}, today\);/.test(cd) && /amount: \(Number\(i\.amount_cents\) \|\| 0\) \/ 100, status: i\.status, state,/.test(cd));
ok('/client/billing: pay_url only for the two WAITING states (never processing)', /\(state === 'upcoming' \|\| state === 'overdue'\) && i\.stripe_url\) \? i\.stripe_url : null/.test(cd));
// builder item 605: every migration the old narrower second reads guarded is applied (tidy_605_test pins the columns),
// so /client/billing reads processing_since in its one read, and a failed read is never tried again narrower
ok('/client/billing: reads processing_since in its one read, with no narrower second read', /`\$\{SEL\},processing_since,number,payment_for,paid_method/.test(cd) && !/if \(!r\.ok\) r = await svc\(`presence_invoices\?customer_client_id=eq\.\$\{me\}/.test(cd));
ok('/sales/receivables: ships state per item, the Paid window and the four buckets, with total_cents = upcoming + overdue only', /state: moneyState\(i, today\), overdue: moneyState\(i, today\) === 'overdue'/.test(sales) && /const buckets = moneyBuckets\(\[\.\.\.items, \.\.\.paid\], today\);/.test(sales) && /total_cents: buckets\.upcoming\.cents \+ buckets\.overdue\.cents, overdue_cents: buckets\.overdue\.cents, processing_cents: buckets\.processing\.cents/.test(sales) && /paid_window_days: PAID_WINDOW_DAYS/.test(sales));
// The review's finding: the Outstanding tile (/sales/summary ar) and the money
// band (/sales/receivables) must never disagree about a processing invoice —
// both totals are the SAME expression over the same buckets.
ok('/sales/summary: the AR rollup runs the one formula — outstanding = upcoming + overdue, processing its own number, tolerant select', /const b = moneyBuckets\(rows\(invR\), today\);\s*const ar = \{ outstanding_cents: b\.upcoming\.cents \+ b\.overdue\.cents, count: b\.upcoming\.count \+ b\.overdue\.count, overdue_cents: b\.overdue\.cents, overdue_count: b\.overdue\.count, processing_cents: b\.processing\.cents, processing_count: b\.processing\.count \};/.test(sales) && /status=eq\.open&select=amount_cents,due_date,processing_since&limit=1000`\); if \(!q\.ok\) q = await svc/.test(sales));
{
  // behavioural: the two routes' totals over one list of invoices are equal by construction
  const L = [{ amount_cents: 160000, due_date: '2026-10-01' }, { amount_cents: 90000, due_date: '2099-01-10' }, { amount_cents: 40000, due_date: null, processing_since: '2026-10-19T00:00:00Z' }];
  const b = moneyBuckets(L, T);
  const summaryOutstanding = b.upcoming.cents + b.overdue.cents;          // handleSalesSummary's ar.outstanding_cents
  const bandTotal = moneyBuckets([...L, ...[]], T).upcoming.cents + moneyBuckets([...L, ...[]], T).overdue.cents;   // handleSalesReceivables' total_cents
  ok('summary ar.outstanding_cents === receivables total_cents on a list with a processing invoice (250,000, not 290,000)', summaryOutstanding === 250000 && bandTotal === summaryOutstanding && b.processing.cents === 40000);
}
ok('send / void refuse a processing invoice; sign→pay never hands back a settling deposit\'s link', /if \(inv\.processing_since\) return json\(\{ error: 'processing', message: 'The client has already paid this — the payment is settling with Stripe\. Nothing to resend\.' \}, 409, cors\);/.test(sales) && /if \(inv\.status === 'open' && inv\.processing_since\) return json\(\{ error: 'processing'/.test(sales) && /purpose=eq\.deposit&status=eq\.open&processing_since=is\.null&deleted_at=is\.null/.test(sales) && /if \(!depR\.ok\) depR = await svc/.test(sales));
ok('webhook: a no_payment_required session is settled, not processing', /if \(ps !== 'paid' && ps !== 'no_payment_required'\) return await markPresenceInvoiceProcessing\(/.test(hook));
ok('today.html + pipeline.html: the Outstanding tile names the processing money instead of owing it', /pc=Number\(ar\.processing_cents\)\|\|0;const proc=pc\?money\(pc\)\+' processing':'';/.test(today) && /const arProc=\(ar\.processing_cents\|\|0\)>0\?` · \$\{money\(ar\.processing_cents\)\} processing`:'';/.test(read('pipeline.html')));
// item 110 (K6): the receivables read pages now; the first page still falls back to the pre-0132 columns, and the later pages keep what worked
ok('/sales/receivables + the deal read: processing_since with the pre-0132 fallback', /status=eq\.open&select=\$\{sel\}&order=due_date\.asc\.nullslast/.test(sales) && /let sel = `\$\{SEL\},processing_since,number,first_sent_at,link_gen`;\s*let invR = await page\(sel, 0\);\s*if \(!invR\.ok\) \{ sel = `\$\{SEL\},processing_since,number`; invR = await page\(sel, 0\); \}\s*if \(!invR\.ok\) \{ sel = `\$\{SEL\},processing_since`; invR = await page\(sel, 0\); \}\s*if \(!invR\.ok\) \{ sel = SEL; invR = await page\(sel, 0\); \}/.test(sales) && /created_at,processing_since&order=due_date\.asc\.nullsfirst,created_at\.asc`\); if \(!r\.ok\) r = await svc/.test(sales));
ok('the deal read: every invoice row carries `state`', /const invoiceRows = rows\(invoices\)\.map\(\(i: any\) => \{ const parts = partsBy\.get\(String\(i\.id\)\) \|\| 0; const row = \{ \.\.\.i, processing_since: i\.processing_since \|\| null, not_sent: invoiceNotSent\(i\), \.\.\.\(parts \? \{ parts_cents: parts \} : \{\}\), \.\.\.\(costs \? \{ cost_cents: costs\.on\.get\(String\(i\.id\)\) \|\| 0 \} : \{\}\) \}; return \{ \.\.\.row, state: moneyState\(row, invToday\) \}; \}\);/.test(sales) && /invoices: invoiceRows(?:, estimates, recurring(?:, retainer_paid(?:, returns: returned)?)?)? \}/.test(sales));
ok('item 1: the service pay link returns the payer to /client.html?paid=<invoice id> (no #fragment — client.html opens the tab)', /'after_completion\[redirect\]\[url\]': `\$\{SITE_URL\}\/client\.html\?paid=\$\{encodeURIComponent\(p\.invoiceId\)\}`/.test(stripe) && !/client\.html\?paid=[^`]*#/.test(stripe));
ok('webhook: an unsettled checkout session (payment_status ≠ paid) stamps Processing instead of flipping paid', /const ps = String\(obj\.payment_status \|\| 'paid'\);[\s\S]{0,200}?if \(ps !== 'paid' && ps !== 'no_payment_required'\) return await markPresenceInvoiceProcessing\(/.test(hook) && /const markPresenceInvoiceProcessing = async/.test(hook));
// sales item 116: both failure events now go through bouncePresenceInvoice, which clears the stamp
// the old way for a card that was merely declined (and before migration 0188)
ok('webhook: payment_intent.processing stamps; async_payment_succeeded flips paid; async_payment_failed + payment_failed clear the stamp', /type === 'payment_intent\.processing'/.test(hook) && /type === 'checkout\.session\.async_payment_succeeded'[\s\S]*?markPresenceInvoicePaid\(/.test(hook) && /type === 'checkout\.session\.async_payment_failed'[\s\S]{0,300}?bouncePresenceInvoice\(/.test(hook) && /type === 'payment_intent\.payment_failed'[\s\S]{0,500}?bouncePresenceInvoice\(/.test(hook) && /if \(!inv \|\| inv\.status !== 'open' \|\| !inv\.processing_since\) \{ await clearPresenceInvoiceProcessing\(invoiceId, via\); return true; \}/.test(hook) && /body: JSON\.stringify\(\{ processing_since: null, stripe_url: null, stripe_payment_link_id: null, link_gen: gen, updated_at: eventTime \}\)/.test(hook));
ok('webhook: the paid flip clears processing_since and retries the pre-0132 body (never a 500 that loops a payment)', /flipWith\(\{ status: 'paid', paid_at: eventTime, updated_at: eventTime, processing_since: null \}\);\s*if \(!flipped\.ok\) flipped = await flipWith\(\{ status: 'paid', paid_at: eventTime, updated_at: eventTime \}\);/.test(hook));
ok('webhook: the stamp never 500s before the migration (acknowledged + logged)', /could not stamp presence_invoice \$\{invoiceId\} processing_since \(migration 0132 applied\?\)/.test(hook) && /migration 0132/.test(read('supabase/migrations/0132_invoice_processing.sql').length ? 'migration 0132' : ''));
ok('migration 0132 adds processing_since (nullable, additive) with a rollback line', /^-- rollback: alter table public\.presence_invoices drop column if exists processing_since;/.test(read('supabase/migrations/0132_invoice_processing.sql')) && /add column if not exists processing_since timestamptz;/.test(read('supabase/migrations/0132_invoice_processing.sql')));
ok('the unpaid reminder skips a settling payment (processing_since=is.null, with the pre-0188 and pre-0132 fallbacks; item 209: a page at a time)', /or=\(stripe_url\.not\.is\.null,link_gen\.gt\.0,first_sent_at\.not\.is\.null\)&processing_since=is\.null&select=\$\{COLS\},first_sent_at,link_gen,description,currency`,/.test(life) && /`presence_invoices\?status=eq\.open&deleted_at=is\.null&stripe_url=not\.is\.null&processing_since=is\.null&select=\$\{COLS\}`,/.test(life) && /`presence_invoices\?status=eq\.open&deleted_at=is\.null&stripe_url=not\.is\.null&select=\$\{COLS\}`,/.test(life) && /while \(!q\.ok && page === 0 && read < READS\.length - 1\) q = await svc\(READS\[\+\+read\] \+ TAIL\(page\)\);/.test(life));
// the three surfaces render from the one formula — never from a raw status word
ok('client.html: the shelf’s invoice row (item 179 part four), the to-pay/Needs-you filter and the Needs-you word all run moneyState', /const st=moneyState\(i,todayYmd,pending\);/.test(client) && /shelfRows\(\(d\.b&&d\.b\.invoices\)\|\|\[\],docs,d\.snaps,reports,today,PAID_PENDING,now\)/.test(client) && /function unpaidInvoices\(b\)\{return \(\(b&&b\.invoices\)\|\|\[\]\)\.filter\(i=>\{const s=invState\(i\);return \(s==='upcoming'\|\|s==='overdue'\)&&!saidPaidOf\(i\);\}\);\}/.test(client) && /const stWord=\(MONEY_WORD\[moneyState\(i,nyToday,PAID_PENDING\)\]\|\|''\)\.toLowerCase\(\);/.test(client) && !/function invOverdue/.test(client));
ok('client.html: the chip prints MONEY_WORD in its one tone, and a processing row never offers Pay', /chip:said\?'Checking':st\?\(st==='lost'\?'Returned':MONEY_WORD\[st\]\):'Voided'/.test(client) && /const pay=!said&&\(st==='upcoming'\|\|st==='overdue'\)&&/.test(client) && /\.fst\.pr\{/.test(client));
ok('client.html item 1: ?paid= → remembered, Invoices tab, thank-you toast, polling every 5s for a minute, then the still-confirming line; signed-out → payment-success.html?paid=', /const PAID_POLL_MS=5000, PAID_POLL_LIMIT_MS=60000/.test(client) && /toast\('Thank you — we’re confirming your payment\.'\)/.test(client) && /Still confirming — it can take a few minutes, you don’t need to do anything\./.test(client) && /Paid — confirming your payment\./.test(client) && /if\(row&&row\.status==='paid'\)\{PAID_PENDING=\[\];/.test(client) && /location\.replace\('\/payment-success\.html\?paid='\+encodeURIComponent\(pp\)\)/.test(client));
ok('client.html item 1: "Paid" only when the server says so — the pending id alone never renders the paid state', Object.values(pages).every((p) => p.fns.moneyState({ id: 'z', status: 'open', due_date: '2026-10-25' }, T, ['z']) === 'processing' && p.fns.moneyState({ id: 'z', status: 'paid' }, T, []) === 'paid'));
ok('today.html: the band derives its sentence AND the four buckets from the one formula over the one list', /const b=moneyBuckets\(items\.concat\(paidRows\|\|\[\]\),today\);/.test(today) && /data-bucket="\$\{k\}"/.test(today) && /filter\(k=>k!=='paid'\|\|paidRows\)/.test(today));
ok('crm/activity.ts: the server-composed record band runs the one formula (processing/void/paid excluded, overdue is its word)', /const st = iv \? moneyState\(iv, today\) : '';\s*if \(st !== 'upcoming' && st !== 'overdue'\) continue;/.test(read('supabase/functions/presence/crm/activity.ts')) && /overdue: st === 'overdue'/.test(read('supabase/functions/presence/crm/activity.ts')) && /select=id,title,amount_cents,due_date,status,deal_id,processing_since&limit=100`\);/.test(read('supabase/functions/presence/routes/crm.ts')));
ok('pipeline.html: the drawer rows, the "Who owes you" list and the Money card run the one formula on the studio\'s local day; only a waiting row (upcoming/overdue) offers Record payment · Send · Copy link · Void (item 77)', /const invState=\(v\)=>moneyState\(v,localYmd\(\)\);/.test(pipe) && /const invWaits=\(v\)=>\{const st=invState\(v\);return st==='upcoming'\|\|st==='overdue'\|\|st==='draft';\};/.test(pipe) && /const moneyChip=\(v\)=>\{const st=invState\(v\);return st\?`<span class="stage \$\{MONEY_TONE\[st\]\}" data-money="\$\{st\}">\$\{MONEY_WORD\[st\]\}<\/span>`/.test(pipe) && /const acts=waits\?`<button class="btn ghost sm" data-pay-inv=[^\n]*?<button class="btn ghost sm" data-send-inv=/.test(pipe) && /const payBtn=waits\?/.test(pipe) && /const acts=undoBtn\+payBtn\+waiveBtn\+\(waits\?` <button class="btn ghost" data-send-inv=/.test(pipe) && /const waiveBtn=waits&&v\.late_fee_cents>0\?/.test(pipe) && /const openInv=invs\.filter\(v=>invWaits\(v\)&&invState\(v\)!=='draft'\);/.test(pipe) && /\.stage\.info\{/.test(pipe) && !/Awaiting payment/.test(pipe) && !/class="pill"/.test(pipe));
ok('crm.html: the Billing chip, the Outstanding tile and the record band run the one formula', /const st=invState\(v\);/.test(crm) && /const mb=moneyBuckets\(inv,recTodayYmd\(\)\);/.test(crm) && /for\(const iv of invWaiting\(\(DEAL&&DEAL\.invoices\)\|\|\[\]\)\)upcoming\.push/.test(crm) && /\.schip\.info\{/.test(crm));

const failed = results.filter((r) => !r.p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
