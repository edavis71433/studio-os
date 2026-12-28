// ── Sales 453: "End our work together" when several people are on a customer ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/leaving_453_test.mjs
// Oak Bakery has Dana Ortiz, who it was saved with, and Robin Helper, added later. Nobody signs in yet. Dana's plan charges
// $300 a month, and the leaving list said "No retainer.", "No recurring invoices." and "They have no deal to bill on.", all
// because a second person was on them. It names every job on the studio's pages now. A press ends what is surely the
// customer's; a job of somebody else's is named with them and ended, or left running, by a press of its own.
// Drives the real routes with stand-ins for Stripe and the mail service, so every outside call is seen. All made up.
Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('SITE_URL', 'https://app.example'); Deno.env.set('STRIPE_SECRET', 'rk_test_leaving');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-26T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), UID = id('9', 1), AG = id('8', 1), PRJ = id('5', 1);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO }, unique: {
  presence_customer_endings: [{ cols: ['studio_site_id', 'client_id'], where: (r) => r.stopped_at == null }],
  presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => /^__.*__$/.test(r.name) && !r.deleted_at }],
} });
const outside = { mails: 0, stripe: [] };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const answer = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { outside.mails++; return answer({ id: 'mail' }); }
  if (u.hostname === 'api.stripe.com') {
    const what = u.pathname.split('/').pop();
    outside.stripe.push(`${method} ${what}`);
    return answer(u.pathname.startsWith('/v1/payment_links/') ? { id: what, active: false } : { id: what, object: 'subscription', status: 'active', cancel_at_period_end: true, cancel_at: Date.parse('2027-01-05T20:00:00Z') / 1000 });
  }
  return inner(url, init);
};
const C = await import('../../supabase/functions/presence/routes/customers.ts');
const E = await import('../../supabase/functions/presence/routes/customer_ending.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 700)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };

const MADE = '2026-10-01T00:00:00Z', LATER = '2026-12-20T00:00:00Z', START = '2026-12-26T19:00:00Z', LAST = '2027-01-20';
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, client_id: OAK, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', company: 'Oak Bakery', notes: '', tags: [], custom: {}, good_to_know: '', job_title: '', phone2: '', address: {}, found_via: '', merged_into: null, came_in: '', deleted_at: null, created_at: MADE, updated_at: MADE, ...o });
const DANA = contact(1, { name: 'Dana Ortiz', email: 'dana@example.com', created_at: '2026-10-01T00:00:01Z' }), ROBIN = contact(5, { name: 'Robin Helper', email: 'robin@example.com', created_at: LATER, updated_at: LATER });
const plan = (sub, cents, o = {}) => ({ status: 'active', amount_cents: cents, interval: 'month', stripe_subscription_id: sub, current_period_end: '2027-01-05T20:00:00.000Z', created_at: MADE, updated_at: MADE, canceled_at: null, ...o });
const deal = (n, person, title, retainer = null, o = {}) => ({ id: id('e', n), site_id: STUDIO, title, stage: 'proposal', contact_id: id('d', person), converted_client_id: null, converted_site_id: null, retainer, deleted_at: null, created_at: MADE, updated_at: person === 5 ? LATER : MADE, ...o });
const CARE = deal(1, 1, 'Oak care', plan('sub_oak', 30000)), SIDE = deal(2, 5, 'Side job', plan('sub_side', 5000));
const invoice = (n, job, o = {}) => ({ id: id('f', n), site_id: STUDIO, deal_id: id('e', job), customer_client_id: null, number: 40 + n, title: 'Work ' + n, amount_cents: 5000, status: 'open', first_sent_at: '2026-12-01T00:00:00Z', stripe_url: 'https://pay.example/' + n, link_gen: 0, processing_since: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', ...o });
const recurring = (n, job, title) => ({ id: id('7', n), site_id: STUDIO, deal_id: id('e', job), title, amount_cents: 2500, currency: 'usd', every: 'month', anchor_day: 1, next_on: '2027-01-01', due_days: 14, times: null, sent_count: 3, status: 'active', paused_reason: '', created_by: 'owner@studio.test', deleted_at: null });
const seed = (o = {}) => { db.fail.clear(); db.failMethod.clear(); outside.mails = 0; outside.stripe = []; db.reset({
  presence_sites: [{ ...site }], presence_change_events: [], presence_deal_events: [], presence_plan_notices: [], presence_settings: [], presence_person_emails: [], contacts: [], presence_agency_clients: [], presence_sales_templates: [],
  clients: [{ id: OAK, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null, deleted_at: null, created_at: MADE, ...o.client }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test', contact_email: null, contact_id: null, deleted_at: null, created_at: MADE }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: null, status: 'active', deal_id: null, created_at: '2026-10-01T00:00:01Z' }],
  presence_projects: [{ id: PRJ, site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: OAK, client_visible: true, deleted_at: null, created_at: MADE }],
  presence_contacts: structuredClone(o.people || [DANA, ROBIN]), presence_deals: structuredClone(o.jobs || [CARE, SIDE]),
  presence_invoices: structuredClone(o.invoices || []), presence_recurring_invoices: structuredClone(o.recurring || []),
  presence_customer_endings: [{ id: id('4', 1), studio_site_id: STUDIO, client_id: OAK, last_day: LAST, portal_until: null, started_at: START, started_by: 'owner@studio.test', stopped_at: null, stopped_by: null, done_at: null, steps: o.steps || {}, created_at: START, updated_at: START }],
}); };
const go = async (method, more = '', b) => {
  const path = `/sales/customers/${OAK}/ending${more}`, r = await C.handleCustomerRoute(new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'x-dds-user-jwt': 'jwt-o' }, body: b ? JSON.stringify(b) : undefined }), path, method, site, owner, {});
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const step = (r, k) => (r.data?.steps || []).find((s) => s.key === k) || { words: '', buttons: [] };
const list = async (k) => step(await go('GET'), k);
const press = (k, how) => go('POST', '/' + k, how === undefined ? {} : { how });
const hows = (s) => s.buttons.map((b) => b.how);
const D1 = id('e', 1), D2 = id('e', 2), R1 = id('7', 1), R2 = id('7', 2);
const endsOf = () => db.tables.presence_deals.filter((d) => d.retainer?.ends_at).map((d) => d.title);
const runs = () => db.tables.presence_recurring_invoices.filter((r) => r.status === 'active').map((r) => r.title);
const kept = (k) => db.tables.presence_customer_endings[0].steps?.[k]?.kept;
const theMain = (person, said = true) => db.tables.presence_sales_templates.push({ id: id('3', 1), site_id: STUDIO, kind: 'proposal', name: '__main_contact__', title: '', body: JSON.stringify({ [OAK]: { main: person, said } }), created_by: '', deleted_at: null, created_at: LATER, updated_at: LATER });

// ═══ the list says what is there, whoever is on them ═══
seed({ people: [DANA], jobs: [CARE], recurring: [recurring(1, 1, 'Hosting')], invoices: [invoice(1, 1)] });
const alone = await go('GET');
ok('Dana alone: her plan is running, with one button', /^Still running: Oak care, \$300 a month\.$/.test(step(alone, 'retainer').words) && same(hows(step(alone, 'retainer')), ['end:' + D1]), step(alone, 'retainer'));
seed({ jobs: [CARE], recurring: [recurring(1, 1, 'Hosting')], invoices: [invoice(1, 1)] });
const both = await go('GET');
ok('a second person changes nothing on the list', same(both.data?.steps, alone.data?.steps) && both.data?.left === alone.data?.left, both.data?.steps?.slice(0, 3));
ok('…her plan is on it, and can be ended', /Oak care, \$300 a month/.test(step(both, 'retainer').words) && step(both, 'retainer').done === false, step(both, 'retainer'));
ok('…and her recurring invoice', /Hosting/.test(step(both, 'recurring').words) && step(both, 'recurring').done === false, step(both, 'recurring'));
ok('…and the final invoice goes on her job', step(both, 'invoice').buttons[0]?.href === `/crm.html?deal=${D1}&tab=billing&act=invoice` && /still waiting to be paid, \$50/.test(step(both, 'invoice').words), step(both, 'invoice'));
const customer = await C.handleCustomerRoute(new Request('https://fn.test/functions/v1/presence/sales/customers/' + OAK, { headers: { 'x-dds-user-jwt': 'jwt-o' } }), '/sales/customers/' + OAK, 'GET', site, owner, {}).then((r) => r.json());
ok('the record’s next step doesn’t say they have no deal to bill on', !!customer.data?.next_job && !/no deal to bill on/.test(JSON.stringify(customer.data.next_job)), customer.data?.next_job);

// ═══ a job of Robin's own is named, and has a press of its own ═══
const BOTH = { recurring: [recurring(1, 1, 'Hosting'), recurring(2, 2, 'Side hosting')], invoices: [invoice(1, 1), invoice(2, 2)] };
seed(BOTH);
let r = await list('retainer');
ok('both plans, and whose the other one is', r.words === 'Still running: Oak care, $300 a month; Robin Helper’s own, Side job, $50 a month.', r.words);
ok('…a press for theirs, and two for Robin’s', same(hows(r), ['end:' + D1, 'end:' + D2, 'keep:' + D2]) && same(r.buttons.map((b) => b.label), ['Cancel Oak care at the period’s end', 'Cancel Robin Helper’s Side job too', 'Leave Robin Helper’s Side job running']), r.buttons);
ok('…each asks first, and Robin’s says whose it is', /can’t be undone/.test(r.buttons[0]?.confirm || '') && !/Robin/.test(r.buttons[0]?.confirm || '') && /^This one is Robin Helper’s own\./.test(r.buttons[1]?.confirm || '') && /can’t be undone/.test(r.buttons[1]?.confirm || '') && !!r.buttons[2] && !r.buttons[2].confirm, r.buttons);
r = await list('recurring');
ok('both recurring invoices, and whose the other one is', r.words === '2 recurring invoices still run: Hosting; Robin Helper’s own, Side hosting.' && same(hows(r), ['stop:' + R1, 'stop:' + R2, 'keep:' + R2]) && same(r.buttons.map((b) => b.label), ['Stop Hosting', 'Stop Robin Helper’s Side hosting too', 'Leave Robin Helper’s Side hosting running']), r);
r = await list('invoice');
ok('what they owe is the whole of it, and the final invoice goes on Dana’s job', /2 invoices are still waiting to be paid, \$100/.test(r.words) && !!r.buttons[0]?.href?.includes(D1), r);
ok('looking at the list stops nothing', !outside.stripe.length && !outside.mails && !endsOf().length && runs().length === 2, outside.stripe);

let p = await press('retainer', 'end');
ok('the first press ends Dana’s plan only', p.status === 200 && same(outside.stripe, ['POST sub_oak']) && same(endsOf(), ['Oak care']), { stripe: outside.stripe, ends: endsOf(), p });
r = step(p, 'retainer');
ok('…and the step waits for Robin’s, saying what is done', r.done === false && r.words === 'Still running: Robin Helper’s own, Side job, $50 a month. Oak care ends Jan 5, then nothing more is charged.' && same(hows(r), ['end:' + D2, 'keep:' + D2]), r);
p = await press('retainer', 'keep:' + D2); r = step(p, 'retainer');
ok('Leave it running: nothing is asked of Stripe, and the step is done and says so', p.status === 200 && outside.stripe.length === 1 && same(endsOf(), ['Oak care']) && r.done && !r.buttons.length && r.words === 'Oak care ends Jan 5, then nothing more is charged. Robin Helper’s own, Side job, keeps running, as you said.', { r, stripe: outside.stripe });
ok('…it is kept, beside what the first press kept', same(kept('retainer'), [D2]) && db.tables.presence_customer_endings[0].steps.retainer.how === 'end', db.tables.presence_customer_endings[0].steps);
p = await press('recurring', 'stop'); r = step(p, 'recurring');
ok('recurring: the first press stops Dana’s only', p.status === 200 && same(runs(), ['Side hosting']) && r.done === false && same(hows(r), ['stop:' + R2, 'keep:' + R2]), { runs: runs(), r });
p = await press('recurring', 'keep:' + R2); r = step(p, 'recurring');
ok('…and left running, it never says no more go out', same(runs(), ['Side hosting']) && r.done === true && r.words === 'Stopped. Robin Helper’s own, Side hosting, keeps running, as you said.', r);

seed(BOTH);
p = await press('retainer', 'end:' + D2);
ok('Robin’s own press ends Robin’s only', p.status === 200 && same(outside.stripe, ['POST sub_side']) && same(endsOf(), ['Side job']) && step(p, 'retainer').done === false && /^Still running: Oak care, \$300 a month\./.test(step(p, 'retainer').words), { stripe: outside.stripe, r: step(p, 'retainer') });
p = await press('recurring', 'stop:' + R2);
ok('…the same for a recurring invoice', same(runs(), ['Hosting']) && step(p, 'recurring').done === false && step(p, 'recurring').words === '1 recurring invoice still runs: Hosting.' && step(p, 'recurring').buttons[0]?.label === 'Stop it', step(p, 'recurring'));

seed(BOTH);
await press('retainer');
ok('a page from before the update sends no more than “end”: only what is surely theirs', same(outside.stripe, ['POST sub_oak']) && same(endsOf(), ['Oak care']), outside.stripe);
await press('recurring');
ok('…and only theirs is stopped', same(runs(), ['Side hosting']), runs());

// left running, and then they turn out to be the main contact: it is the customer's own again, and the step asks again
seed({ ...BOTH, jobs: [SIDE], recurring: [], steps: { retainer: { at: START, by: 'owner@studio.test', how: 'keep', kept: [D2] } } });
r = await list('retainer');
ok('only Robin’s runs, and it was left: done, and it says so', r.done === true && r.none === false && r.words === 'Robin Helper’s own, Side job, keeps running, as you said.', r);
theMain(ROBIN.id);
r = await list('retainer');
ok('…Robin is their main contact now: it is the customer’s own, and the step is open again', r.done === false && same(hows(r), ['end:' + D2]) && /^Still running: Side job, \$50 a month\.$/.test(r.words), r);
p = await press('retainer', 'keep:' + D2);
ok('…and it can’t be left by an older page’s press', p.status === 200 && step(p, 'retainer').done === false && !!p.data?.said && !outside.stripe.length, p.data);

// a press for something that has changed since the page was drawn stops nothing else, and says so
seed(BOTH);
p = await press('retainer', 'end:' + id('e', 9));
ok('a press for a plan that isn’t there stops nothing, and never says that none runs', p.status === 200 && !outside.stripe.length && !endsOf().length && !!p.data?.said && !/No retainer/.test(p.data.said) && step(p, 'retainer').done === false, p.data?.said);
p = await press('recurring', 'stop:' + id('7', 9));
ok('…nor a recurring one', p.status === 200 && runs().length === 2 && !!p.data?.said && !/None was/.test(p.data.said) && step(p, 'recurring').done === false, p.data?.said);
p = await press('retainer', 'keep'); const q = await press('recurring', 'keep');
ok('…nor one that names nothing', !kept('retainer') && !kept('recurring') && !outside.stripe.length && runs().length === 2 && step(p, 'retainer').done === false && step(q, 'recurring').done === false, db.tables.presence_customer_endings[0].steps);

// ═══ who signs in ═══
seed({ ...BOTH, client: { email: 'dana@example.com' } });
r = await list('retainer');
ok('Dana signs in: the same list, and Robin’s has its own press', /Robin Helper’s own, Side job/.test(r.words) && same(hows(r), ['end:' + D1, 'end:' + D2, 'keep:' + D2]), r);
await press('retainer', 'end');
ok('…the first press ends hers only', same(outside.stripe, ['POST sub_oak']), outside.stripe);
seed({ ...BOTH, client: { email: 'robin@example.com' } });
await press('retainer', 'end');
ok('Robin signs in: the first press ends what Robin’s own portal shows, and Dana’s waits for its own', same(outside.stripe, ['POST sub_side']) && /Dana Ortiz’s own, Oak care/.test((await list('retainer')).words), outside.stripe);
seed({ ...BOTH, jobs: [CARE, { ...SIDE, stage: 'won', converted_client_id: OAK, converted_at: LATER }] });
r = await list('retainer');
ok('a job made into them is theirs, whoever it was with', r.words === 'Still running: Side job, $50 a month; Oak care, $300 a month.' && same(hows(r), [`end:${D2},${D1}`]), r);
await press('retainer', 'end');
ok('…and one press ends both', same([...outside.stripe].sort(), ['POST sub_oak', 'POST sub_side']), outside.stripe);

// ═══ a plan nobody approved yet ═══
seed({ jobs: [CARE, { ...SIDE, retainer: plan(null, 5000, { status: 'pending', stripe_payment_link_id: 'plink_side' }) }] });
r = await list('retainer');
ok('Robin’s waits for approval: its press switches the link off, and says so', same(r.buttons.map((b) => b.label), ['Cancel Oak care at the period’s end', 'Switch off the link for Robin Helper’s Side job', 'Leave Robin Helper’s Side job running']) && /^This one is Robin Helper’s own\. .*approval link stops working/.test(r.buttons[1]?.confirm || ''), r.buttons);
await press('retainer', 'end:' + D2);
ok('…only that', same(outside.stripe, ['POST plink_side']) && db.tables.presence_deals.find((d) => d.id === D2).retainer.status === 'canceled' && db.tables.presence_deals.find((d) => d.id === D1).retainer.status === 'active', outside.stripe);

// ═══ the final invoice ═══
const NOW = '2026-12-26T19:30:00Z';
seed({ invoices: [invoice(2, 2, { first_sent_at: NOW })] });
r = await list('invoice');
ok('an invoice on Robin’s own job isn’t their final one, and is still in what they owe', r.done === false && /1 invoice is still waiting to be paid, \$50/.test(r.words), r);
seed({ invoices: [invoice(2, 2, { first_sent_at: null, stripe_url: null })] });
r = await list('invoice');
ok('…and a draft on it isn’t offered as it', r.done === false && !/draft/.test(r.words) && !!r.buttons[0]?.href?.includes(D1), r);
seed({ invoices: [invoice(1, 1, { first_sent_at: NOW })] });
ok('one on Dana’s job is', (await list('invoice')).done === true, await list('invoice'));
seed({ invoices: [invoice(2, 2, { first_sent_at: NOW, customer_client_id: OAK })] });
ok('…and one in the customer’s own name, whatever job it is on', (await list('invoice')).done === true, await list('invoice'));
// nobody leads: two helpers, both added as not the main contact
const HELPERS = { people: [ROBIN, contact(6, { name: '', email: 'lee@example.com', created_at: LATER })], jobs: [SIDE, deal(3, 6, 'Late job', plan('sub_lee', 7000))] };
seed({ ...HELPERS, invoices: [invoice(2, 2, { first_sent_at: NOW })] }); theMain('', false);
r = await list('invoice');
ok('only helpers have jobs: an invoice on one of those is the final one, or the step could never be done', r.done === true, r);
r = await list('retainer');
ok('…and every plan has a press of its own; somebody with no name goes by their address', same(hows(r), ['end:' + D2, 'keep:' + D2, 'end:' + id('e', 3), 'keep:' + id('e', 3)]) && /lee@example\.com’s own, Late job, \$70 a month/.test(r.words), r);
p = await press('retainer');
ok('…so “end” alone stops nothing', !outside.stripe.length && step(p, 'retainer').done === false && !!p.data?.said && !/No retainer/.test(p.data.said), p.data?.said);
seed({ jobs: [] });
r = await list('invoice');
ok('no job at all: still no deal to bill on, and nothing to end', /^They have no deal to bill on\.$/.test(r.words) && (await list('retainer')).words === 'No retainer.' && (await list('recurring')).words === 'No recurring invoices.', r);
seed({ jobs: [{ ...SIDE, site_id: OTHER }, { ...CARE, deleted_at: MADE }] });
ok('another studio’s job, or one removed, is never on it', (await list('retainer')).words === 'No retainer.', await list('retainer'));

// ═══ what couldn't be read is never "none", and stops nothing ═══
for (const [t, what] of [['presence_contacts', 'their people'], ['presence_deals', 'their jobs'], ['clients', 'who signs in'], ['presence_sales_templates', 'who their main contact is']]) {
  seed(BOTH); db.fail.add(t);
  const g = await go('GET'), money = ['invoice', 'retainer', 'recurring'].map((k) => step(g, k));
  const pr = await press('retainer', 'end'), pk = await press('retainer', 'keep:' + D2), ps = await press('recurring', 'stop');
  ok(`${what} couldn’t be read: the money steps say so, and no press goes through`, money.every((s) => s.done === false && !s.buttons.length && /couldn’t read/.test(s.words)) && [pr, pk, ps].every((x) => x.status >= 500) && !outside.stripe.length && !endsOf().length && runs().length === 2, { money, pr, pk, ps });
}
seed({ people: [DANA], jobs: [CARE] }); db.fail.add('presence_sales_templates');
ok('one person on them, and what says they aren’t the main contact can’t be read: the list says it couldn’t read it', /couldn’t read/.test((await list('retainer')).words), await list('retainer'));
db.tables.presence_deals[0].converted_client_id = OAK;
ok('…and a job made into them is theirs without asking', /Oak care/.test((await list('retainer')).words), await list('retainer'));

// ═══ they're staying ═══
seed({ ...BOTH, recurring: [{ ...recurring(1, 1, 'Hosting'), status: 'stopped', next_on: null }, recurring(2, 2, 'Side hosting')], steps: { recurring: { at: START, how: 'stop', count: 1, kept: [R2] } } });
let stay = await go('DELETE');
ok('They’re staying: what was stopped stays stopped, said although Robin’s still goes out', stay.data?.stopped === true && (stay.data?.notes || []).some((n) => /stay stopped/.test(n)), stay.data);
seed(BOTH); await press('recurring', 'stop:' + R2);
stay = await go('DELETE');
ok('…and said when only Robin’s was stopped, though Dana’s still goes out', same(runs(), ['Hosting']) && (stay.data?.notes || []).some((n) => /stay stopped/.test(n)), stay.data);
seed({ ...BOTH, recurring: [], steps: { recurring: { at: START, how: 'keep', kept: [R2] } } });
stay = await go('DELETE');
ok('…and nothing is said to have been stopped when it was only left running', stay.data?.stopped === true && !(stay.data?.notes || []).some((n) => /stay stopped/.test(n)), stay.data);

// ═══ whose it is, when nobody ever said: found by going through people is not sure enough to stop a charge ═══
const LONG_AGO = { people: [{ ...ROBIN, created_at: '2026-11-01T00:00:00Z' }, { ...DANA, created_at: '2026-12-01T00:00:00Z' }] };
seed({ ...BOTH, ...LONG_AGO });
r = await list('retainer');
ok('two people put on later, and nobody asked: each plan is named with whose it is, and has a press of its own', same([...hows(r)].sort(), ['end:' + D1, 'end:' + D2, 'keep:' + D1, 'keep:' + D2]) && /Robin Helper’s own, Side job/.test(r.words) && /Dana Ortiz’s own, Oak care/.test(r.words), r);
await press('retainer', 'end'); await press('recurring', 'stop');
ok('…and an older page’s press, which names none, stops neither', !outside.stripe.length && !endsOf().length && runs().length === 2, [outside.stripe, runs()]);
seed({ ...BOTH, ...LONG_AGO }); theMain(ROBIN.id, false);
await press('retainer', 'end');
ok('…nor when Robin was only noted as who it seemed to be, as somebody else was added', !outside.stripe.length, outside.stripe);
theMain(DANA.id); db.tables.presence_sales_templates.shift();
r = await list('retainer');
ok('…and once the studio says it is Dana, hers is the customer’s own', /^Still running: Oak care, \$300 a month; Robin Helper’s own, Side job/.test(r.words), r.words);
// the only person on them, and the studio said they aren't their main contact
seed({ people: [ROBIN], jobs: [SIDE], recurring: [recurring(2, 2, 'Side hosting')] }); theMain('', false);
r = await list('retainer');
ok('a helper alone on them, said not to be the main contact: the plan is named as the helper’s', /Robin Helper’s own, Side job/.test(r.words) && /^This one is Robin Helper’s own\./.test(r.buttons[0]?.confirm || ''), r);
ok('…and so is the recurring invoice', /Robin Helper’s own, Side hosting/.test((await list('recurring')).words), await list('recurring'));

// ═══ a press ends what its button said, whatever changed since the list was drawn ═══
for (const [what, change] of [['somebody else was made the main contact', () => theMain(ROBIN.id)], ['somebody else signed in', () => { db.tables.clients[0].email = 'robin@example.com'; }]]) {
  seed(BOTH);
  const end = (await list('retainer')).buttons.find((b) => /^Cancel Oak care/.test(b.label)), halt = (await list('recurring')).buttons.find((b) => /^Stop Hosting/.test(b.label));
  change();
  await press('retainer', end?.how); await press('recurring', halt?.how);
  ok(`${what} since: “${end?.label}” still ends that one, and “${halt?.label}” stops that one`, same(outside.stripe, ['POST sub_oak']) && same(endsOf(), ['Oak care']) && same(runs(), ['Side hosting']), { stripe: outside.stripe, runs: runs() });
}
seed({ ...BOTH, jobs: [CARE, { ...SIDE, stage: 'won', converted_client_id: OAK, converted_at: LATER }] });
const two = (await list('retainer')).buttons[0]?.how;
db.tables.presence_deals.push(deal(4, 1, 'New plan', plan('sub_new', 9000), { converted_client_id: OAK, stage: 'won', converted_at: LATER }));
p = await press('retainer', two);
ok('one press for two plans ends those two, never one that started since', same([...outside.stripe].sort(), ['POST sub_oak', 'POST sub_side']) && step(p, 'retainer').done === false && /New plan/.test(step(p, 'retainer').words), outside.stripe);
p = await press('retainer', two);
ok('…and pressed again it ends nothing more, and says the list has changed', outside.stripe.length === 2 && /This list has changed/.test(p.data?.said || ''), p.data?.said);

// ═══ long names stay readable on a button ═══
{
  const long = 'Maximiliana Featherstonehaugh-Worthington of the Larger Oak', f = { invoices: [], bill_deal: null, retainers: [{ deal_id: D2, title: 'Quarterly photographs for the summer menu and the website', status: 'active', amount_cents: 5000, interval: 'month', ends_at: null, extras: 0, whose: long }], recurring: [], workspace: null, on_list: null, report_on: null, reminders_on: null, pack: null };
  const s = E.endingSteps({ id: 'x', last_day: LAST, started_at: START, steps: {} }, f)[1];
  ok('a long name and a long title are cut on the buttons, whole in the words', s.buttons.length === 2 && s.buttons.every((b) => b.label.length <= 80 && /…/.test(b.label)) && s.words.includes(long) && s.words.includes('summer menu and the website'), s);
}

console.log(`\n${pass} pass, ${fail} fail`);
Deno.exit(fail ? 1 : 0);
