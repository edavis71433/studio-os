// ── Sales item 249: Home's question box knows your money and your sales (Dec 2026) ──────────
//   deno run --allow-read tests/presence/home_ask_249_test.mjs
// "Have a question?" on Home knew only the website, so "Who owes me?" or "Which proposals are still
// out?" got "I don't have anything measured on that yet" (Nov 29 review, file 09, finding 3).
// home-ask.js answers a money or sales question from the reads Home, Documents and Invoices already
// make, each answer listing its rows, each a link to that row. It only reads: everything it asks
// goes through the one read helper Home gives it, and a read a team member's role can't make is
// said so. Here the file runs as the page runs it (its whole text, with a stand-in window), against
// a stand-in for Home's read helper that keeps every path it was asked for.
// The page itself (the box, the links, nothing posted) is tests/e2e/home-ask-249.spec.ts.
const ROOT = new URL('../../', import.meta.url);
const file = Deno.readTextFileSync(new URL('home-ask.js', ROOT));
const win = {};
new Function('window', 'document', file)(win, undefined);
const HA = win.ddsHomeAsk;
const a = file.indexOf('/* home-ask-pure:start'), b = file.indexOf('/* home-ask-pure:end */');
const P = new Function(file.slice(a, b) + '\nreturn { haKind, haOwed, haOut, haYes, haDeals, haWon, haPaid, haCustomers, haMoney };')();

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

ok('home-ask.js gives Home its three parts, with a pure block', !!HA && typeof HA.kind === 'function' && typeof HA.answer === 'function' && typeof HA.paint === 'function' && a > 0 && b > a);

// ═══ 1. which questions are about money and sales ═══
const kind = (q) => { const k = P.haKind(q); return k ? k.kind + (k.late ? ':late' : '') + (k.only ? ':' + k.only : '') : null; };
eq('249: the money and sales questions an owner asks are known, in their own words', [
  'Who owes me?', 'who still owes me money', 'Which invoices are unpaid?', 'What’s outstanding?', 'Who hasn’t paid yet?', 'Any open invoices?', "What's overdue?", 'Which clients are past due?',
  'Which proposals are still out?', 'what estimates are waiting', 'Are any quotes out?', 'Which agreements haven’t been signed?', 'proposals and estimates out?', 'Which proposals were accepted this month?',
  'What’s in my pipeline?', 'How many open deals do I have?', 'How many deals did I win this month?', 'What did I sell this month?', 'How are sales?',
  'How much money came in this month?', 'How much did I make this month?', 'Who paid me this week?', 'What’s my income this month?',
  'How much came in this month?', 'What payments came in this week?', 'Have I received the money from Harbor?', 'How many dollars came in?',
  'How many customers do I have?', 'List my clients',
].map(kind), ['owed', 'owed', 'owed', 'owed', 'owed', 'owed', 'owed:late', 'owed:late',
  'out:proposal', 'out:estimate', 'out:estimate', 'out:contract', 'out', 'yes:proposal',
  'deals', 'deals', 'won', 'won', 'won',
  'paid', 'paid', 'paid', 'paid',
  'paid', 'paid', 'paid', 'paid',
  'customers', 'customers']);
// sales item 359 (review Dec 13, 03 #7): a website question is the website helper's, however it is put
eq('359: website questions get no money answer', [
  'How do I win more customers from Google?', 'Is my site closed on Sundays?', 'How can I sell more on my website?', 'What are my sales pages?',
  'How many customers found me on Google?', 'Is my pipeline page slow?', 'Has anyone not paid attention to my proposal?',
].map(kind).map((k) => k === null || k.startsWith('out') ? 'not money' : k), ['not money', 'not money', 'not money', 'not money', 'not money', 'not money', 'not money']);
// the PR 693 review: "came in", "come in" and "coming in", and "received", are money only with a money word
// (or "how much came in"); a question about customers and visits or the site is the website's
eq('249: everything else still goes to the website\'s helper', [
  'what should I do first?', 'How is my website doing?', 'Which pages get the most visits?', 'Is my site paid for?', 'Do my customers find the contact page?', 'Where do I start?', '',
  'How many enquiries came in this week?', 'How many leads came in this month?', 'Did my new photos come in?', 'How many customers visited my site?',
  'How many enquiries have I received?', 'Are more visitors coming in from Google?', 'How much traffic came in from Google?', 'How many clients saw my new page?',
].map(kind), [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]);

// ═══ 2. the answers, from the reads' own rows ═══
const x = { today: '2026-12-12', dayOf: (iso) => String(iso || '').slice(0, 10) };
const D1 = 'dddddddd-0000-4000-8000-000000000001', D2 = 'dddddddd-0000-4000-8000-000000000002', D3 = 'dddddddd-0000-4000-8000-000000000003';
const RECV = {
  items: [
    { id: 'i1', number: 51, title: 'Website build', amount_cents: 65000, due_date: '2026-12-20', state: 'upcoming', overdue: false, deal_id: D1, deal: 'Juniper website', customer: 'Juniper Floral Co.' },
    { id: 'i2', number: 48, title: 'Logo', amount_cents: 30000, due_date: '2026-12-02', state: 'overdue', overdue: true, deal_id: D2, deal: 'Harbor logo', customer: null },
    { id: 'i3', number: null, title: 'Care plan', amount_cents: 9900, due_date: null, state: 'upcoming', overdue: false, deal_id: null, deal: '', customer: null },
    { id: 'i4', number: 52, title: 'Photos', amount_cents: 12000, due_date: '2026-12-10', state: 'processing', processing_since: '2026-12-11T10:00:00Z', deal_id: D3 },
  ],
  paid: [
    { id: 'p1', title: 'Deposit', amount_cents: 50000, refunded_cents: 0, paid_at: '2026-12-03T18:00:00Z', deal_id: D1, deal: 'Juniper website' },
    { id: 'p2', title: 'Old invoice', amount_cents: 20000, refunded_cents: 0, paid_at: '2026-11-25T18:00:00Z', deal_id: D2, deal: 'Harbor logo' },
    { id: 'p3', title: 'Refunded one', amount_cents: 10000, refunded_cents: 4000, paid_at: '2026-12-05T18:00:00Z', deal_id: null, deal: '' },
  ],
  processing_cents: 12000,
};
{
  const r = P.haOwed(RECV, { kind: 'owed' }, x);
  eq('249: who owes you: how many, how much, how much of it is late, and what is on its way', r.say, '3 invoices are waiting on payment, $1,049 in all. $300 of it is overdue. $120 is on its way to you through Stripe.');
  eq('249: …each row named by its customer (else its deal), late ones first, each a link to its row', r.rows, [
    { label: 'Harbor logo', sub: '#0048 · $300 · 10 days late', href: `/pipeline.html?deal=${D2}&dtab=billing`, late: true },
    { label: 'Juniper Floral Co.', sub: '#0051 · $650 · due Dec 20', href: `/pipeline.html?deal=${D1}&dtab=billing`, late: false },
    { label: 'Care plan', sub: '$99 · due on receipt', href: '/invoices.html', late: false },
  ]);
  eq('249: …with the way to all of them and what it read', [r.more, r.from], [{ label: 'Open Invoices', href: '/invoices.html' }, ['Who owes you']]);
  const late = P.haOwed(RECV, { kind: 'owed', late: true }, x);
  eq('249: what is overdue: only the late ones', [late.say, late.rows.length], ['1 invoice is overdue, $300 in all.', 1]);
  eq('249: nobody owes you, said plainly (and never "all paid" from a read that failed: that is its own words below)', [P.haOwed({ items: [] }, { kind: 'owed' }, x).say, P.haOwed({ items: [RECV.items[0]] }, { kind: 'owed', late: true }, x).say],
    ['Nobody owes you anything right now.', 'Nothing is overdue. 1 invoice is waiting, none of them late.']);
  const many = P.haOwed({ items: Array.from({ length: 9 }, (_, i) => ({ ...RECV.items[0], id: 'm' + i })) }, { kind: 'owed' }, x);
  eq('249: a long list shows six and links to all', [many.rows.length, many.more.label], [6, 'See all 9 on Invoices']);
}
const DOCS = { partial: false, items: [
  { kind: 'proposal', id: 'pr1', deal_id: D1, deal_title: 'Juniper website', title: 'Proposal', business: 'Juniper Floral Co.', person: 'Ivy Chen', amount_cents: 320000, state: 'opened', sent_at: '2026-12-01T17:00:00Z', opened_at: '2026-12-02T17:00:00Z' },
  { kind: 'estimate', id: 'es1', deal_id: D2, deal_title: 'Harbor logo', title: 'Logo refresh', business: '', person: 'Sam Rivera', amount_cents: 45000, state: 'out', sent_at: '2026-12-10T17:00:00Z' },
  { kind: 'contract', id: 'ag1', deal_id: D3, deal_title: 'Photo day', title: 'Service agreement', business: 'Lens Co', person: '', amount_cents: 80000, state: 'signed', decided_at: '2026-12-04T17:00:00Z' },
  { kind: 'proposal', id: 'pr2', deal_id: D3, deal_title: 'Photo day', title: 'Photo day', business: 'Lens Co', person: '', amount_cents: 80000, state: 'accepted', decided_at: '2026-12-03T17:00:00Z' },
  { kind: 'proposal', id: 'pr3', deal_id: D2, deal_title: 'Harbor logo', title: 'Old draft', business: '', person: '', amount_cents: 1000, state: 'draft' },
] };
{
  const r = P.haOut(DOCS, { kind: 'out', only: '' }, x);
  eq('249: what is out with clients: how many, their worth, whether they were opened', r.say, '2 documents are out with clients, worth $3,650. 1 has been opened.');
  eq('249: …the longest waiting first, named as Documents names them, each a link to its deal\'s Billing', r.rows, [
    { label: 'Juniper website', sub: `Proposal · Juniper Floral Co. · $3,200 · sent 11 days ago, opened`, href: `/pipeline.html?deal=${D1}&dtab=billing`, late: false },
    { label: 'Logo refresh', sub: 'Estimate · Sam Rivera · $450 · sent 2 days ago, not opened yet', href: `/pipeline.html?deal=${D2}&dtab=billing`, late: false },
  ]);
  const props = P.haOut(DOCS, { kind: 'out', only: 'proposal' }, x);
  eq('249: "which proposals": the proposals, and what else is out besides', [props.say, props.rows.length], ['1 proposal is out with clients, worth $3,200. It has been opened. 1 other document is out too.', 1]);
  eq('249: nothing out, said plainly; a cut list says so', [P.haOut({ items: [] }, { kind: 'out', only: 'contract' }, x).say, P.haOut({ items: [], partial: true }, { kind: 'out', only: '' }, x).say],
    ['No agreements are out with clients right now.', 'No documents are out with clients right now. Only your newest documents were read, so this may be short.']);
  const yes = P.haYes(DOCS, { kind: 'yes', only: '' }, x);
  eq('249: what they said yes to this month, as Documents counts it (an agreement\'s yes, not its price twice)', [yes.say, yes.rows.map((r) => r.sub)], ['2 yeses this month, $800 in proposals and estimates.', ['Agreement · Lens Co · $800 · signed Dec 4', 'Proposal · Lens Co · $800 · accepted Dec 3']]);
}
const DEALS = [
  { id: D1, title: 'Juniper website', stage: 'proposal', expected_value_cents: 320000, next_step: 'Call Ivy', next_step_at: '2026-12-10' },
  { id: D2, title: 'Harbor logo', stage: 'lead', expected_value_cents: 0, next_step: '', next_step_at: null },
  { id: D3, title: 'Photo day', stage: 'won', expected_value_cents: 80000, converted_at: '2026-12-04T17:00:00Z', updated_at: '2026-12-04T17:00:00Z' },
  { id: 'dddddddd-0000-4000-8000-000000000004', title: 'Old win', stage: 'won', expected_value_cents: 10000, converted_at: '2026-10-04T17:00:00Z' },
  { id: 'dddddddd-0000-4000-8000-000000000005', title: 'Not a fit', stage: 'lost', expected_value_cents: 99900 },
];
const SUMMARY = { open: { count: 2, value_cents: 320000 }, won_month: { count: 1, value_cents: 80000 }, money_in: { cents: 46000, last_cents: 20000, last_label: 'November 2026' }, by_stage: [{ stage: 'proposal', label: 'Quote sent', count: 1 }] };
{
  const r = P.haDeals(DEALS, SUMMARY, { kind: 'deals' }, x);
  eq('249: open deals: Home\'s own count and value, the biggest first, the studio\'s own stage names, a late next step marked', [r.say, r.rows], ['You have 2 open deals, $3,200 in play.', [
    { label: 'Juniper website', sub: 'Quote sent · $3,200 · next: Call Ivy, overdue', href: `/pipeline.html?deal=${D1}`, late: true },
    { label: 'Harbor logo', sub: 'New lead · no value yet', href: `/pipeline.html?deal=${D2}`, late: false },
  ]]);
  // sales item 493: Home's count takes a deal with no value at its invoices; its line said "no value yet", under the smaller ones
  const by = P.haDeals([DEALS[0], { ...DEALS[1], invoiced_cents: 450000 }], { ...SUMMARY, open: { count: 2, value_cents: 770000 } }, { kind: 'deals' }, x);
  eq('493: a deal with no value typed is listed at what its invoices come to, in its place by size', [by.say, by.rows.map((r) => r.label + ' · ' + r.sub)],
    ['You have 2 open deals, $7,700 in play.', ['Harbor logo · New lead · $4,500', 'Juniper website · Quote sent · $3,200 · next: Call Ivy, overdue']]);
  const w = P.haWon({ ...SUMMARY, recent_wins: [{ id: D3, title: 'Photo day', value_cents: 80000, closed_at: '2026-12-04T17:00:00Z' }, { id: D1, title: 'Old win', value_cents: 10000, closed_at: '2026-10-04T17:00:00Z' }] }, { kind: 'won' }, x);
  eq('249: won this month: Home\'s Won this month, and only this month\'s wins listed', [w.say, w.rows.map((r) => r.label + ' · ' + r.sub)], ['You won 1 deal this month, $800 in all.', ['Photo day · $800 · won Dec 4']]);
  eq('249: nothing won yet, said plainly', P.haWon({ won_month: { count: 0, value_cents: 0 }, recent_wins: [] }, { kind: 'won' }, x).say, 'Nothing won yet this month.');
  eq('360: the days couldn\'t be read: said, never "nothing won"', P.haWon({ won_month: null }, { kind: 'won' }, x).say, 'I couldn’t count what you won just now. Try again in a moment.');
  const p = P.haPaid(SUMMARY, RECV, { kind: 'paid' }, x);
  eq('249: money in: Home\'s own Money in against last month, and the invoices paid this month (a refund taken off)', [p.say, p.rows.map((r) => r.label + ' · ' + r.sub)],
    ['$460 came in this month, against $200 in November. 2 invoices were paid.', ['Refunded one · $60 · paid Dec 5', 'Juniper website · $500 · paid Dec 3']]);
  eq('249: an older server with no Money in: the paid invoices\' own sum', P.haPaid({}, RECV, { kind: 'paid' }, x).say, 'Invoices paid this month come to $560. 2 invoices were paid.');
}
{
  const list = [{ client_id: 'c2', name: 'Harbor Cafe', email: 'mia@harbor.example', customer_site_id: 's2' }, { client_id: 'c1', name: 'Bakery', email: '', customer_site_id: null }, { client_id: 'c2', name: 'Harbor Cafe', customer_site_id: 's2' }];
  const r = P.haCustomers(8, list);
  eq('249: customers: Home\'s own count, each person once, by name, each a link to their record', [r.say, r.rows, r.more], ['You have 8 customers.', [
    { label: 'Bakery', sub: '', href: '/crm.html?client_id=c1', late: false },
    { label: 'Harbor Cafe', sub: 'mia@harbor.example', href: '/crm.html?client=s2', late: false },
  ], { label: 'See all 8 on Customers', href: '/customers.html' }]);
}

// ═══ 3. it only reads, through Home's helper, and a refused read is said so ═══
const reads = (answers) => {
  const asked = [];
  return { asked, get: async (path) => { asked.push(path); const k = Object.keys(answers).find((p) => path.startsWith(p)); const v = k ? answers[k] : { status: 404 }; return { ok: v.status === 200, status: v.status, body: v.body }; } };
};
const base = { recvPath: '/sales/receivables?today=2026-12-12&tzo=480', summaryPath: '/sales/summary?today=2026-12-12&tzo=480', today: '2026-12-12', dayOf: x.dayOf };
{
  const h = reads({ '/sales/receivables': { status: 200, body: { data: RECV } } });
  const r = await HA.answer('Who owes me?', { ...base, get: h.get });
  eq('249: "Who owes me?" reads Who owes you, Home\'s own read, and nothing else', [h.asked, r.say.startsWith('3 invoices are waiting')], [['/sales/receivables?today=2026-12-12&tzo=480'], true]);
  const d = reads({ '/sales/documents': { status: 200, body: { data: DOCS } } });
  await HA.answer('Which proposals are still out?', { ...base, get: d.get });
  eq('249: "Which proposals are still out?" reads the Documents page\'s own read, on Home\'s day', d.asked, ['/sales/documents?today=2026-12-12']);
  const s = reads({ '/sales/summary': { status: 200, body: { data: SUMMARY } }, '/sales/deals': { status: 200, body: { data: DEALS } } });
  await HA.answer('What did I win this month?', { ...base, get: s.get });
  eq('249: wins read Home\'s own numbers, which carry the wins', s.asked.sort(), ['/sales/summary?today=2026-12-12&tzo=480']);
  const c = reads({});
  const kept = await HA.answer('How many customers do I have?', { ...base, get: c.get, customers: () => ({ count: 2, list: [{ client_id: 'c1', name: 'Bakery' }] }) });
  eq('249: customers use the count and list Home already holds, reading nothing again', [c.asked, kept.say], [[], 'You have 2 customers.']);
  const c2 = reads({ '/studio/customers': { status: 200, body: { data: [{ client_id: 'c1', name: 'Bakery' }, { client_id: 'c3', name: 'Cafe' }] } } });
  eq('249: …and before Home has them, the Customers page\'s own read', [(await HA.answer('how many clients do I have', { ...base, get: c2.get, customers: () => null })).say, c2.asked], ['You have 2 customers.', ['/studio/customers']]);
  ok('249: a question for the website\'s helper reads nothing here', (await HA.answer('what should I do first?', { ...base, get: reads({}).get })) === null);
}
{
  const role = reads({ '/sales/receivables': { status: 403, body: { error: 'forbidden' } } });
  const r = await HA.answer('Who owes me?', { ...base, get: role.get });
  eq('249: a team member whose role doesn\'t read money is told so, and shown nothing', [r.say, r.rows, r.more], ['Your role here doesn’t include who owes you, so I can’t answer that. The studio’s owner can.', [], null]);
  const down = reads({ '/sales/summary': { status: 502 }, '/sales/deals': { status: 200, body: { data: DEALS } } });
  const r2 = await HA.answer('What’s in my pipeline?', { ...base, get: down.get });
  eq('249: a read that failed is said so, never an empty answer', r2.say, 'I couldn’t read your numbers just now. Nothing’s wrong; try again in a moment.');
  const thrown = await HA.answer('Who owes me?', { ...base, get: async () => { throw new Error('offline'); } });
  eq('249: …offline too', thrown.say, 'I couldn’t read who owes you just now. Nothing’s wrong; try again in a moment.');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
