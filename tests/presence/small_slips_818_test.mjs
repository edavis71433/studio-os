// ── Builder item 818: the small slips from the Dec 20 2026 live checks ────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/small_slips_818_test.mjs
// One word for each thing. This suite drives the code behind five of the eight:
//   1  an invoice nobody sent is one sentence on Home, Plan my week, the bell and the Inbox
//      (it read three ways), and the Inbox's older rows read it too
//   2  a client's name finds their invoices in Search, not only the client and their deal
//   3  a client's Home says how many of its Do next rows are Home's own (do_next.ts `needs`)
//   4  the Proposal step's tips are the ones for writing a proposal, on a deal still at New lead
//   8  the client portal's quick answers are found by everyday words
// The pages' halves (the header line, Your menu, the invoice row's menu, the deal's Start building)
// are tests/e2e/small-slips-818.spec.ts and money-signature-212.spec.ts. Every name is made up.
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret-0123456789abcdef');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { liftFrom } from './page_fns.mjs';
pinClock('2026-12-20T18:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const S = uuid('1'), CLIENT = uuid('2'), U = uuid('3'), AG = uuid('4');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': S } });
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const WEEK = await import('../../supabase/functions/presence/lib/week_plan.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const FEED = await import('../../supabase/functions/presence/lib/inbox_feed.ts');
const CRM = await import('../../supabase/functions/presence/routes/crm.ts');
const NEXT = await import('../../supabase/functions/presence/lib/next_step.ts');
const DO = await import('../../supabase/functions/presence/lib/do_next.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

// ═══ 1. one sentence for an invoice nobody sent ═══
{
  const INV = uuid('5');
  const unsent = { id: INV, title: 'Week of Dec 7 to 11', amount_cents: 260000, due_date: '2026-12-23', deal_id: uuid('6'), created_at: '2026-12-15T18:00:00Z', status: 'open', stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, recurring_id: null, send_on_due: false, customer_client_id: null, customer_site_id: null, contact_name: 'Harbor Labs' };
  const rowsOf = (over = {}) => { const p = NY.needsYouPayload({ nowIso: '2026-12-20T18:00:00Z', today: '2026-12-20', links: [], clientNames: {}, namesByClient: {}, sites: [], unsent: [{ ...unsent, ...over }] }); return [...(p.rows || []), ...(p.rest || [])]; };
  const row = rowsOf()[0];
  eq('Home: the invoice, that it isn’t sent, and its day', [row?.name, row?.what, row?.verb], ['Harbor Labs', 'send your invoice: $2,600, Week of Dec 7 to 11, written but not sent yet, due Dec 23', 'Send']);
  eq('Home: one with no date says no day', rowsOf({ due_date: null, title: 'Invoice' })[0]?.what, 'send your invoice: $2,600, written but not sent yet');
  const thing = WEEK.thingsFromNeeds([row], { invoiceDue: {}, stepDue: {} }, '2026-12-20')[0];
  eq('Plan my week: the same row, and the card’s line in the same words', [thing?.what, thing?.short], [row?.what, 'an invoice not sent yet']);
  const copy = LC.draftNudgeCopy(unsent.title, '$2,600', unsent.due_date, '2026-12-20');
  eq('the Inbox: the same sentence, naming the invoice, since the row doesn’t say whose it is', copy.headline, 'Send your invoice: $2,600, Week of Dec 7 to 11, written but not sent yet, due Dec 23');
  eq('…a plain “Invoice” names nothing', LC.draftNudgeCopy('Invoice', '$2,600', unsent.due_date, '2026-12-20').headline, 'Send your invoice: $2,600, written but not sent yet, due Dec 23');
  const old = { kind: 'deal_followup', period: `invremind:${INV}:draft:2026-12-23`, headline: 'Week of Dec 7 to 11 is due Wednesday. Send it?', body: 'Week of Dec 7 to 11 ($2,600.00) was never sent: it has no pay link and the client hasn’t seen it. Open the deal and press Send on it, or void it if it isn’t needed.' };
  eq('…and a row raised before this reads the same', FEED.noticeHeadline(old), copy.headline);
  eq('…with its cents, when it has any', FEED.noticeHeadline({ ...old, body: old.body.replace('$2,600.00', '$1,249.50') }), 'Send your invoice: $1,249.50, Week of Dec 7 to 11, written but not sent yet, due Dec 23');
  eq('…so does one raised with its name first, so the amount is never the part a row cuts off (live check Dec 21)', FEED.noticeHeadline({ ...old, headline: 'Send your invoice: Week of Dec 7 to 11, $2,600, written but not sent yet, due Dec 23' }), copy.headline);
  eq('Home, Plan my week and the Inbox say the same words, name and amount', [row?.what, thing?.what].map((w) => w.charAt(0).toUpperCase() + w.slice(1)), [copy.headline, copy.headline]);
  eq('…a new one is left as it was raised', FEED.noticeHeadline({ ...old, headline: copy.headline, body: copy.body }), copy.headline);
  eq('…and so is every other notice', ['Paid — Website ($1,000.00) from Ana', 'Still unpaid: Deposit $1,600', ''].map((h) => FEED.noticeHeadline({ kind: 'deal_followup', period: `invremind:${INV}:due`, headline: h, body: 'It was never sent' })), ['Paid — Website ($1,000.00) from Ana', 'Still unpaid: Deposit $1,600', '']);
  eq('a signed agreement’s row names the step: Start building', FEED.noticeHeadline({ kind: 'deal_signed', period: `signed:${uuid('6')}`, headline: 'Agreement signed — ready to convert Harbor site', body: 'The client signed.' }), 'Agreement signed — ready to start building Harbor site');
}

// ═══ 2. a client's name finds their invoices ═══
{
  const HARBOR = uuid('7'), HSITE = uuid('8'), DEAL = uuid('9'), DEAL2 = uuid('a'), CT = uuid('b');
  const inv = (n, over) => ({ id: `cccccccc-0000-4000-8000-00000000000${n}`, site_id: S, title: 'Invoice', amount_cents: 10000, status: 'open', deal_id: null, number: null, payment_for: null, stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, customer_client_id: null, deleted_at: null, created_at: `2026-12-0${n}T10:00:00Z`, ...over });
  const world = (over = {}) => db.reset({
    presence_agency_members: [{ id: uuid('d'), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: U }],
    presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_agency_clients: [{ site_id: HSITE, agency_id: AG, status: 'active' }],
    presence_sites: [{ id: S, client_id: CLIENT, status: 'live', edition: 'presence' }, { id: HSITE, client_id: HARBOR, status: 'draft', edition: 'presence' }],
    presence_identity: [], clients: [{ id: HARBOR, name: 'Harbor Labs', email: 'office@harbor.example' }],
    presence_service_links: [{ agency_site_id: S, customer_client_id: HARBOR, customer_site_id: HSITE, status: 'active', project_id: null }],
    presence_contacts: [{ id: CT, site_id: S, name: 'Rhea Stone', email: 'rhea@harbor.example', phone: '', company: 'Harbor Labs', notes: '', deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }],
    presence_deals: [
      { id: DEAL, site_id: S, title: 'December weekly work', stage: 'proposal', notes: '', contact_id: CT, converted_client_id: null, deleted_at: null, updated_at: '2026-12-15T00:00:00Z' },
      { id: DEAL2, site_id: S, title: 'Quill Books site', stage: 'lead', notes: '', contact_id: null, converted_client_id: null, deleted_at: null, updated_at: '2026-12-15T00:00:00Z' },
    ],
    presence_projects: [], presence_form_submissions: [], presence_proposals: [], presence_estimates: [], presence_contracts: [], presence_deal_tasks: [], presence_tasks: [], presence_support_requests: [], presence_support_messages: [],
    presence_project_messages: [], presence_deal_events: [], presence_person_events: [], presence_relationship_notes: [], presence_sales_templates: [], presence_entitlements: [],
    presence_invoices: [
      inv(1, { title: 'Week of Dec 7 to 11', amount_cents: 260000, deal_id: DEAL }),
      inv(2, { title: 'Logo', amount_cents: 50000, status: 'paid', customer_client_id: HARBOR, number: 12, stripe_url: 'https://pay.example.test/12', first_sent_at: '2026-12-02T10:00:00Z' }),
      inv(3, { title: 'Bookmarks', amount_cents: 9000, deal_id: DEAL2 }),
      inv(4, { title: 'Withdrawn one', deal_id: DEAL, status: 'void' }),
      inv(5, { title: 'Someone else’s', deal_id: DEAL, site_id: uuid('e') }),
    ],
    ...over,
  });
  const site = { id: S, client_id: CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const search = async (q) => { const r = await CRM.handleCrmSearch(new Request(`https://fn.test/functions/v1/presence/crm/search?q=${encodeURIComponent(q)}`), 'jwt-owner', site, owner, {}); const b = await r.json(); return { status: r.status, partial: b?.data?.partial, money: (b?.data?.results || []).filter((x) => x.group === 'money') }; };
  world();
  let r = await search('harbor');
  eq('Search: the client’s name finds the invoice on their deal, not sent yet, before the paid one, each saying whose', r.money.map((x) => [x.label, x.sub]), [['Week of Dec 7 to 11 — $2,600', 'Invoice · Not sent yet · Harbor Labs'], ['Logo — $500', 'Invoice #0012 · paid · Harbor Labs']]);
  ok('…it opens on its deal, where Send is', r.money[0]?.href === `/crm.html?deal=${DEAL}&tab=billing` && r.partial === false, JSON.stringify(r));
  eq('…the person’s own name finds it too', (await search('rhea')).money.map((x) => x.sub), ['Invoice · Not sent yet · Rhea Stone']);
  eq('…and a deal’s name finds its own invoice', (await search('quill')).money.map((x) => [x.label, x.sub]), [['Bookmarks — $90', 'Invoice · Not sent yet · Quill Books site']]);
  ok('…never a voided one, nor another studio’s', !JSON.stringify(r).includes('Withdrawn') && !JSON.stringify(r).includes('Someone else'));
  world(); r = await search('week of');
  eq('an invoice found by its own title shows once, as before', r.money.map((x) => x.label), ['Week of Dec 7 to 11 — $2,600']);
  world({ presence_invoices: [1, 2, 3, 4, 5, 6].map((n) => inv(n, { title: `Part ${n}`, deal_id: DEAL, status: n < 6 ? 'paid' : 'open' })) });
  eq('three at most, the one still open first', (await search('harbor')).money.map((x) => x.label.split(' —')[0]), ['Part 6', 'Part 5', 'Part 4']);
  world(); db.log.length = 0; await search('zz-nobody');
  ok('a search that finds nobody reads no more invoices', db.reads('presence_invoices?').length === 1, String(db.reads('presence_invoices?').length));
}

// ═══ sales item 324: a website in the Trash is no way to open its customer ═══
{
  const DELIVERY = await import('../../supabase/functions/presence/routes/client_delivery.ts');
  const HARBOR = uuid('7'), HSITE = uuid('8'), QUILL = uuid('9'), QSITE = uuid('a');
  const world = (status) => db.reset({
    presence_agency_members: [{ id: uuid('d'), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: U }],
    presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_agency_clients: [{ site_id: HSITE, agency_id: AG, status, portal_only: false }, { site_id: QSITE, agency_id: AG, status: 'active', portal_only: false }],
    presence_sites: [{ id: S, client_id: CLIENT, status: 'live', edition: 'presence' }, { id: HSITE, client_id: HARBOR, status: 'live', edition: 'presence', last_published_at: '2026-11-01T00:00:00Z', custom_domain: null }, { id: QSITE, client_id: QUILL, status: 'live', edition: 'presence', last_published_at: '2026-11-01T00:00:00Z', custom_domain: null }],
    clients: [{ id: HARBOR, name: 'Harbor Labs', email: 'office@harbor.example' }, { id: QUILL, name: 'Quill Books', email: 'hi@quill.example' }],
    presence_service_links: [{ agency_site_id: S, customer_client_id: HARBOR, customer_site_id: HSITE, status: 'active', project_id: null, created_at: '2026-10-01T00:00:00Z' }, { agency_site_id: S, customer_client_id: QUILL, customer_site_id: QSITE, status: 'active', project_id: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_identity: [], presence_contacts: [], presence_deals: [], presence_projects: [], presence_support_requests: [], presence_reserved: [], presence_form_submissions: [], presence_proposals: [], presence_estimates: [], presence_contracts: [], presence_deal_tasks: [], presence_tasks: [],
    presence_support_messages: [], presence_project_messages: [], presence_deal_events: [], presence_person_events: [], presence_relationship_notes: [], presence_sales_templates: [], presence_entitlements: [], presence_invoices: [],
  });
  const site = { id: S, client_id: CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const rows = async () => (await (await DELIVERY.handleStudioCustomers(new Request('https://fn.test/functions/v1/presence/studio/customers'), 'jwt-owner', site, owner, {})).json()).data;
  const roster = async () => (await (await DELIVERY.handleStudioCustomers(new Request('https://fn.test/functions/v1/presence/studio/customers'), 'jwt-owner', site, owner, {})).json()).data.map((c) => [c.name, c.customer_site_id, c.site_words]);
  const found = async (q) => { const r = await CRM.handleCrmSearch(new Request(`https://fn.test/functions/v1/presence/crm/search?q=${q}`), 'jwt-owner', site, owner, {}); return ((await r.json()).data.results || []).filter((x) => x.kind === 'customer').map((x) => x.href); };
  world('trashed');
  eq('Customers: one whose website is in the Trash has none to open, and says where it is; the others are as before', (await roster()).sort(), [['Harbor Labs', null, 'In the Trash'], ['Quill Books', QSITE, 'Live']]);
  eq('…and which website that was, so Home leaves them off its list as before', (await rows()).map((c) => [c.name, c.trashed_site_id || null]).sort(), [['Harbor Labs', HSITE], ['Quill Books', null]]);
  eq('Search opens them by their own page', [await found('harbor'), await found('quill')], [[`/crm.html?client_id=${HARBOR}`], [`/crm.html?client=${QSITE}`]]);
  world('active');
  eq('out of the Trash: as every other customer', [(await roster()).find((c) => c[0] === 'Harbor Labs'), await found('harbor')], [['Harbor Labs', HSITE, 'Live'], [`/crm.html?client=${HSITE}`]]);
}

// ═══ 3. how many of a client's Do next rows are Home's own ═══
{
  const need = (n) => ({ key: `message:${n}`, what: 'sent you a message', when: 'Today', verb: 'Reply', href: '/inbox.html' });
  const facts = (needs) => ({ siteId: S, needs, health: [{ type: 'no_contact', severity: 'critical', n: 1 }], search: null, reviews: null, ai: null, ideas: [], special: ['2026-12-25', '2027-01-01'] });
  const list = (n) => DO.composeDoNext(facts(Array.from({ length: n }, (_, i) => need(i))), { decided: {} }, '2026-12-20T18:00:00Z');
  eq('two of Home’s rows and a health one: two need you', [list(2).items.length, list(2).needs], [3, 2]);
  eq('…none of Home’s: none', list(0).needs, 0);
  eq('…more than the list shows are counted too', [list(10).items.length, list(10).needs], [8, 10]);
}

// ═══ 4. the Proposal step's tips ═══
{
  const at = (stage, over = {}) => NEXT.nextStep({ deal: { id: uuid('9'), stage }, proposals: [], contracts: [], invoices: [], today: '2026-12-20', ...over });
  const lead = at('lead');
  eq('a new lead with nothing to answer: Write the proposal, with the tips for writing one', [lead.step, lead.button?.act, lead.note_stage], ['proposal', 'write_proposal', 'qualified']);
  eq('one that wrote in and waits: Reply, with the New lead tips', [at('lead', { awaiting_reply: true }).step, at('lead', { awaiting_reply: true }).note_stage], ['enquiry', 'lead']);
}

// ═══ 8. the portal's quick answers, by everyday words ═══
{
  const { faqFound, STARTER_FAQ } = liftFrom('client.html', ['FAQ_STOP', 'FAQ_SAME', 'faqWords', 'faqFound', 'STARTER_FAQ'], {});
  const items = STARTER_FAQ.map(([q, a]) => ({ q, a })), ask = (t) => { const f = faqFound(items, t); return f && f.map((i) => items[i].q); };
  const PAY = 'How do I pay an invoice?', FILE = 'How do I send my studio a file?', CHANGE = 'How do I ask for a change to my website?', PERSON = 'How do I add someone to my account?', PASS = 'How do I change my password?';
  for (const [t, want] of [['where do I see unpaid invoices', PAY], ['I need to pay my bill', PAY], ['how much do I owe', PAY], ['send my logo', FILE], ['upload pictures', FILE], ['change my opening hours', CHANGE], ['fix a typo on my site', CHANGE], ['add my partner', PERSON], ['invite my assistant', PERSON], ['I can’t sign in', PASS], ['forgot my login', PASS], ['approve the design', 'How do I approve something?'], ['book a call', 'How do I ask for something new?']]) eq(`“${t}” finds “${want}”, and only it`, ask(t), [want]);
  eq('the words of an answer, as typed, still find it', ask('stripe'), [PAY]);
  eq('nothing typed: every answer', faqFound(items, '  '), null);
  eq('something no answer covers: none, so it says so', ask('zebra'), []);
  eq('only filler: what holds it, as before', ask('how do i')?.length, STARTER_FAQ.length);
  const own = [{ q: 'When will my site go live?', a: 'We aim for the first week of the month.' }, { q: 'What are your hours?', a: 'Nine to five, Monday to Friday.' }];
  eq('a studio’s own answers are found the same way', [faqFound(own, 'what hours do you keep'), faqFound(own, 'launch week')], [[1], [0]]);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
