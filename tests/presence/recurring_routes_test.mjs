// ── Recurring invoices (sales review item 47, Nov 2026): the real routes ─────
// A fresh invoice with its own pay link on a schedule, which the client pays
// themselves (a retainer charges a card; both stay). As Eric chose it on Nov 8:
// Start on the deal (a first date of today goes out right away); each one goes
// on its own around 9 am the studio's time, due 14 days later, named for its
// month; a heads-up under Updates three days before; Pause, Resume, Skip this
// one, Change and Stop; it pauses itself, in Needs you, when the last two are
// unpaid or the contact has no email. Nothing is ever billed or emailed twice.
// Real handlers against the shared in-memory PostgREST, Stripe and Resend faked;
// all names are made up.
//   deno run --allow-read --allow-env --allow-net tests/presence/recurring_routes_test.mjs
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.set('RESEND_INBOUND_DOMAIN', 'reply.example.com');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake');
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), S1 = uuid('6'), S2 = uuid('7'), CUST = uuid('8'), CUST_SITE = uuid('9'), OTHER = uuid('a');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE },
  unique: { presence_invoices: [{ cols: ['recurring_id', 'recurring_on'], where: (r) => !!r.recurring_id }], email_outbox: [['id']] } });   // email_outbox: its primary key
// the outside world: Resend and Stripe answer, and keep what they were given
const pg = globalThis.fetch;
const mail = [], stripe = [];
let stripeDown = false, mailDown = false, onLink = null, linkRefused = false;   // onLink: something else that happens while Stripe is making the link
// sales item 423: lost(url, init) picks a write that is done but whose answer never comes (or says it failed); away: the database answers nothing
// from now on, as when it is gone or the run is stopped there; onMail: what happens right after the service took an email; seen: its memory of keys
let lost = null, lostSays = 0, away = false, onMail = null;
const seen = new Map(), keys = [];
const savesLink = (url, init) => init.method === 'PATCH' && String(url).includes('/presence_invoices?') && String(init.body).includes('"stripe_url":"');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const j = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  // builder item 393: a refusal for good (422) is "not sent", as it always was; a service having a bad hour (500) keeps the email in the outbox
  if (u.hostname === 'api.resend.com' && mailDown) return mailDown === 'hour' ? j({ message: 'Resend is having a moment' }, 500) : j({ name: 'validation_error', message: 'Invalid `to` field.' }, 422);
  if (u.hostname === 'api.resend.com') {   // a key it has seen gets the first answer again, and nothing more is sent
    const key = new Headers(init.headers).get('Idempotency-Key') || ''; keys.push(key);
    if (key && seen.has(key)) return seen.get(key).body === String(init.body) ? j({ id: seen.get(key).id }) : j({ statusCode: 409, name: 'invalid_idempotent_request', message: 'Same idempotency key used with a different request payload.' }, 409);
    mail.push(JSON.parse(String(init.body || '{}'))); if (key) seen.set(key, { id: `em_${mail.length}`, body: String(init.body) });
    if (onMail) onMail();
    return j({ id: `em_${mail.length}` });
  }
  if (u.hostname === 'api.stripe.com') {
    const p = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    stripe.push({ path: u.pathname, params: p, idem: new Headers(init.headers).get('Idempotency-Key') });
    if (stripeDown) return j({ error: { message: 'Stripe is having a moment' } }, 500);
    if (u.pathname === '/v1/prices') return j({ id: `price_${stripe.length}` });
    if (u.pathname === '/v1/payment_links' && onLink) onLink(p['metadata[presence_invoice_id]']);
    if (u.pathname === '/v1/payment_links') return j({ id: `plink_${p['metadata[presence_invoice_id]']}`, url: `https://pay.example.test/${p['metadata[presence_invoice_id]']}` });
    return j({});
  }
  if (linkRefused && init.method === 'PATCH' && String(url).includes('/presence_invoices?') && String(init.body).includes('stripe_url')) return new Response('{"message":"no"}', { status: 500 });   // the database refuses to save the link
  if (away) throw new TypeError('connection refused');
  if (lost && lost(url, init)) { await pg(url, init); if (lostSays) return j({ message: 'upstream request timeout' }, lostSays); throw new TypeError('connection closed before message completed'); }
  return pg(url, init);
};
const RI = await import('../../supabase/functions/presence/routes/recurring_invoices.ts');
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');
const R = await import('../../supabase/functions/presence/lib/recurring_invoices.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const TODAY = R.localClock('', Date.now()).ymd;   // the studio has no location row → Pacific, like the routes
const day = (n) => R.addDays(TODAY, n);
const events = (kind) => (db.tables.presence_deal_events || []).filter((e) => !kind || e.kind === kind);
const recEvents = (action) => events('recurring_invoice').filter((e) => !action || e.detail.action === action);
const notices = (kind) => (db.tables.presence_plan_notices || []).filter((n) => !kind || n.kind === kind);
const invoices = () => db.tables.presence_invoices || [];
const sched = (id = S1) => (db.tables.presence_recurring_invoices || []).find((s) => s.id === id);
const schedule = (over = {}) => ({ id: S1, site_id: SITE, deal_id: DEAL, title: 'Website care', amount_cents: 50000, currency: 'usd', every: 'month', anchor_day: Number(day(-1).slice(8)), next_on: day(-1), due_days: 14, times: null, sent_count: 0, status: 'active', paused_reason: '', resumed_at: null, deleted_at: null, ...over });
const world = (extra = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Blue Finch Café website', stage: 'won', contact_id: CT, expected_value_cents: 600000, converted_client_id: CUST, converted_site_id: CUST_SITE, deleted_at: null }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: 'riley@example.org', company: 'Blue Finch Café' }],
    ...extra,
  });
  mail.length = 0; stripe.length = 0; stripeDown = false; keys.length = 0; seen.clear();
};
const before0145 = (fn) => async (...a) => {
  const fake = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (/\/rest\/v1\/presence_recurring_invoices/.test(decodeURIComponent(String(url)))) return new Response(JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.presence_recurring_invoices' in the schema cache" }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return fake(url, init);
  };
  try { return await fn(...a); } finally { globalThis.fetch = fake; }
};
const start = (body) => RI.handleRecurringStart(req('POST', `/sales/deals/${DEAL}/recurring`, body), site, owner, DEAL, cors).then(res);
const act = (id, a) => RI.handleRecurringAction(req('POST', `/sales/recurring/${id}/${a}`, {}), site, owner, id, a, cors).then(res);
const change = (id, body) => RI.handleRecurringChange(req('PATCH', `/sales/recurring/${id}`, body), site, owner, id, cors).then(res);

// ═══ 1. Start, with a first date ahead ═══
{
  world();
  const r = await start({ title: 'Website care', amount_cents: 50000, every: 'month', first_on: day(10), times: '' });
  const s = (db.tables.presence_recurring_invoices || [])[0];
  ok('1: started: active, its first date, the day it repeats on, due in 14 days', r.status === 201 && s && s.status === 'active' && s.next_on === day(10) && s.anchor_day === Number(day(10).slice(8)) && s.due_days === 14 && s.times === null && s.sent_count === 0 && s.amount_cents === 50000 && s.every === 'month', JSON.stringify(r.body));
  ok('1: on this studio and deal, with who started it', s.site_id === SITE && s.deal_id === DEAL && s.created_by === 'owner@example.com');
  ok('1: the deal says so', recEvents('started').length === 1 && recEvents('started')[0].detail.title === 'Website care' && recEvents('started')[0].detail.on === day(10) && recEvents('started')[0].detail.amount_cents === 50000);
  ok('1: nothing billed or emailed yet', invoices().length === 0 && mail.length === 0 && stripe.length === 0 && r.body.data.sent === null);
  const twin = await start({ title: 'Website care', amount_cents: 50000, every: 'month', first_on: day(12) });
  ok('1: the same one twice (a double-tap) is refused', twin.status === 409 && twin.body.error === 'exists' && db.tables.presence_recurring_invoices.length === 1);
  const second = await start({ title: 'Hosting', amount_cents: 3000, every: 'year', first_on: day(20), times: 3 });
  ok('1: a different one on the same deal is fine (hosting beside care)', second.status === 201 && db.tables.presence_recurring_invoices.length === 2 && second.body.data.recurring.times === 3);
  const bad = await start({ title: '', amount_cents: 50000, every: 'month', first_on: day(10) });
  ok('1: what it\'s for is needed', bad.status === 422 && /what it’s for/.test(bad.body.message));
  const past = await start({ title: 'Care', amount_cents: 50000, every: 'month', first_on: day(-1) });
  ok('1: a first date in the past is refused', past.status === 422 && /from today on/.test(past.body.message));
  world({ presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: '', company: 'Blue Finch Café' }] });
  const noEmail = await start({ title: 'Care', amount_cents: 50000, every: 'month', first_on: day(10) });
  ok('1: no client email on the deal → it says to add one first', noEmail.status === 422 && noEmail.body.error === 'no_email' && !(db.tables.presence_recurring_invoices || []).length);
  world();
  const early = await before0145(() => start({ title: 'Care', amount_cents: 50000, every: 'month', first_on: day(10) }))();
  ok('1: before the database step it says so, plainly', early.status === 503 && /one-time database update/.test(early.body.message), JSON.stringify(early.body));
}

// ═══ 2. Start with today: the first one goes right away ═══
{
  world();
  const r = await start({ title: 'Website care', amount_cents: 50000, every: 'month', first_on: TODAY });
  const v = invoices()[0];
  const s = db.tables.presence_recurring_invoices[0];
  ok('2: the first invoice went out at once', r.status === 201 && r.body.data.sent?.result === 'sent' && r.body.data.sent?.emailed === true && invoices().length === 1, JSON.stringify(r.body));
  ok('2: named for its month, the amount, open, due in 14 days', v.title === R.recurringInvoiceTitle('Website care', TODAY) && v.amount_cents === 50000 && v.status === 'open' && v.purpose === 'service' && v.due_date === day(14));
  ok('2: it belongs to the schedule and the date (the send-once key)', v.recurring_id === s.id && v.recurring_on === TODAY);
  ok('2: their portal shows it (a customer\'s deal)', v.customer_client_id === CUST && v.customer_site_id === CUST_SITE);
  ok('2: its own pay link, for this invoice', v.stripe_url === `https://pay.example.test/${v.id}` && stripe.filter((x) => x.path === '/v1/payment_links').length === 1 && stripe.find((x) => x.path === '/v1/payment_links').idem === `plink-${v.id}`);
  const m = mail[0];
  ok('2: one email to the client, the usual invoice email', mail.length === 1 && m.to === 'riley@example.org' && m.subject === `${v.title} — $500.00` && /Pay \$500\.00 securely/.test(m.html) && m.html.includes(`https://pay.example.test/${v.id}`));
  ok('2: the first line keeps the month\'s capital ("an invoice (Website care — December 2026)", sales item 81)', m.html.includes(`(${v.title}) for`) && /— [A-Z][a-z]+ \d{4}\) for/.test(m.html), m.html.slice(0, 300));
  ok('2: it says which invoice it is and when it\'s due', m.html.includes(`This is your monthly invoice for Website care. It’s due ${R.dayLabel(day(14))}.`), m.html.slice(0, 400));
  ok('2: their reply comes back to the Inbox', m.reply_to === `${SITE}@reply.example.com`);
  const sent = events('invoice_sent')[0];
  ok('2: the deal says "Recurring invoice sent"', sent && sent.detail.recurring_id === s.id && sent.detail.amount_cents === 50000 && sent.detail.period === R.monthLabel(TODAY) && sent.actor_kind === 'system');
  ok('2: the schedule moved to next month, same day', s.next_on === R.nextOccurrence(TODAY, Number(TODAY.slice(8)), 'month') && s.sent_count === 1 && s.status === 'active');
}

// ═══ 3. the sweep ═══
{
  world({ presence_recurring_invoices: [schedule(), schedule({ id: S2, title: 'Hosting', amount_cents: 3000, next_on: day(2), anchor_day: Number(day(2).slice(8)) })] });
  const out = await RI.runRecurringInvoices(20);
  ok('3: a date that went by is sent; one three days or less out gets its heads-up', out.sent === 1 && out.heads_up === 1 && out.paused === 0 && out.failed === 0, JSON.stringify(out));
  ok('3: one invoice, one email, for the due one only', invoices().length === 1 && invoices()[0].recurring_id === S1 && mail.length === 1);
  const h = notices('invoice_upcoming')[0];
  ok('3: the heads-up names the date, what, who and how much', h && h.period === `recurnext:${DEAL}:${S2}:${day(2)}` && h.status === 'active' && h.client_id === OWNER && h.headline === R.headsUpCopy({ title: 'Hosting', on: day(2), amount_cents: 3000, who: 'Blue Finch Café' }).headline, JSON.stringify(h));
  const again = await RI.runRecurringInvoices(20);
  ok('3: the next tick sends nothing twice and raises no second heads-up', again.sent === 0 && again.heads_up === 0 && invoices().length === 1 && mail.length === 1 && notices('invoice_upcoming').length === 1);
  world({ presence_recurring_invoices: [schedule({ status: 'paused', paused_reason: 'manual' }), schedule({ id: S2, status: 'stopped', next_on: null })] });
  const quiet = await RI.runRecurringInvoices(20);
  ok('3: paused and stopped ones are left alone', quiet.sent === 0 && quiet.heads_up === 0 && invoices().length === 0);
  world({ presence_recurring_invoices: [schedule({ next_on: day(5) })] });
  ok('3: a date further out is left alone', (await RI.runRecurringInvoices(20)).heads_up === 0 && notices().length === 0);
  world({ presence_recurring_invoices: [schedule()] });
  const early = await before0145(() => RI.runRecurringInvoices(20))();
  ok('3: before the database step the sweep is a clean no-op', JSON.stringify(early) === JSON.stringify({ sent: 0, paused: 0, heads_up: 0, failed: 0 }) && invoices().length === 0);
}

// ═══ 4. nothing is ever billed or emailed twice ═══
{
  // a: the invoice was made but its link wasn't (a crash): the next tick finishes it
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [{ id: uuid('b'), site_id: SITE, deal_id: DEAL, title: 'Website care — X', description: 'd', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: day(-1), due_date: day(13), stripe_url: null }] });
  await RI.runRecurringInvoices(20);
  ok('4a: it finishes THAT invoice — link, one email — and moves on', invoices().length === 1 && invoices()[0].stripe_url && mail.length === 1 && sched().next_on > TODAY && sched().sent_count === 1);
  // b: it was sent but the schedule didn't move: only the move happens
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [{ id: uuid('b'), site_id: SITE, deal_id: DEAL, title: 'Website care — X', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: day(-1), due_date: day(13), stripe_url: 'https://pay.example.test/b', first_sent_at: new Date().toISOString() }] });
  await RI.runRecurringInvoices(20);
  ok('4b: already sent → no second email, no second link, just the next date', mail.length === 0 && stripe.length === 0 && invoices().length === 1 && sched().next_on > TODAY);
  // c: two ticks race: one's read misses the invoice the other just made
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [{ id: uuid('b'), site_id: SITE, deal_id: DEAL, title: 'Website care — X', description: 'd', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: day(-1), due_date: day(13), stripe_url: null }] });
  const fake = globalThis.fetch; let missed = false;
  globalThis.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    if (!missed && (init.method || 'GET') === 'GET' && /presence_invoices\?recurring_id=eq\./.test(u) && /order=recurring_on/.test(u)) { missed = true; return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    return fake(url, init);
  };
  try { await RI.runRecurringInvoices(20); } finally { globalThis.fetch = fake; }
  ok('4c: the database\'s one-per-date rule wins: still one invoice, one email', missed && invoices().length === 1 && mail.length === 1 && sched().sent_count === 1);
  // d: Stripe is down: nothing is emailed, the date waits, the next tick sends it once
  world({ presence_recurring_invoices: [schedule()] });
  stripeDown = true;
  const down = await RI.runRecurringInvoices(20);
  ok('4d: Stripe down → the invoice waits for its link, nobody is emailed, the date stays', down.failed === 1 && invoices().length === 1 && !invoices()[0].stripe_url && mail.length === 0 && sched().next_on === day(-1));
  stripeDown = false;
  const up = await RI.runRecurringInvoices(20);
  ok('4d: …and the next tick sends that same invoice, once', up.sent === 1 && invoices().length === 1 && invoices()[0].stripe_url && mail.length === 1 && sched().next_on > TODAY);
  // e: two sweeps at the very same moment (overlapping ticks): one invoice, one email
  world({ presence_recurring_invoices: [schedule()] });
  const s0 = { ...sched() };
  const both = await Promise.all([RI.sendRecurringNow({ ...s0 }, { localYmd: TODAY, clientId: OWNER }), RI.sendRecurringNow({ ...s0 }, { localYmd: TODAY, clientId: OWNER })]);
  ok('4e: two at once → one invoice, one email, one history line, moved once', invoices().length === 1 && mail.length === 1 && events('invoice_sent').length === 1 && sched().sent_count === 1, JSON.stringify(both) + ' mails=' + mail.length);
}

// ═══ 5. it pauses itself ═══
{
  const owed = (on, over = {}) => ({ id: crypto.randomUUID(), site_id: SITE, deal_id: DEAL, title: 'Website care', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: on, due_date: R.addDays(on, 14), stripe_url: 'https://pay.example.test/x', created_at: on + 'T17:00:00.000Z', ...over });
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [owed(day(-62)), owed(day(-31))] });
  const out = await RI.runRecurringInvoices(20);
  const s = sched();
  ok('5: the last two still unpaid → paused, nothing new billed', out.paused === 1 && out.sent === 0 && s.status === 'paused' && s.paused_reason === 'unpaid' && invoices().length === 2 && mail.length === 0);
  const n = notices('deal_followup')[0];
  ok('5: …with a Needs-you line that says why and opens the deal', n && n.status === 'active' && n.period === `recurpause:${DEAL}:${S1}:${day(-1)}` && n.headline === 'Recurring invoice paused — Blue Finch Café website' && /last two invoices are still unpaid/.test(n.body));
  ok('5: …and a line on the deal', recEvents('paused').length === 1 && recEvents('paused')[0].detail.reason === 'unpaid');
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [owed(day(-62)), owed(day(-31), { status: 'paid' })] });
  ok('5: one of them paid → it keeps going', (await RI.runRecurringInvoices(20)).sent === 1 && sched().status === 'active');
  world({ presence_recurring_invoices: [schedule({ resumed_at: new Date(Date.now() - 3600_000).toISOString() })], presence_invoices: [owed(day(-62)), owed(day(-31))] });
  ok('5: after Resume, the ones before don\'t count', (await RI.runRecurringInvoices(20)).sent === 1);
  world({ presence_recurring_invoices: [schedule()], presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: '', company: 'Blue Finch Café' }] });
  await RI.runRecurringInvoices(20);
  ok('5: the contact lost their email → paused, saying so', sched().status === 'paused' && sched().paused_reason === 'no_email' && /no client email/.test(notices('deal_followup')[0]?.body || '') && invoices().length === 0);
  world({ presence_recurring_invoices: [schedule()], presence_deals: [] });
  await RI.runRecurringInvoices(20);
  ok('5: the deal was removed → the schedule ends, nothing billed', sched().status === 'stopped' && sched().next_on === null && invoices().length === 0);
}

// ═══ 6. a set number of times ═══
{
  world({ presence_recurring_invoices: [schedule({ times: 2, sent_count: 1 })] });
  await RI.runRecurringInvoices(20);
  ok('6: the last one goes out, then it\'s finished', invoices().length === 1 && mail.length === 1 && sched().status === 'finished' && sched().next_on === null && sched().sent_count === 2 && recEvents('finished').length === 1);
  ok('6: a finished one never sends again', (await RI.runRecurringInvoices(20)).sent === 0 && invoices().length === 1);
}

// ═══ 7. Pause · Resume · Skip this one · Change · Stop ═══
{
  const heads = (on) => ({ id: crypto.randomUUID(), client_id: OWNER, site_id: SITE, kind: 'invoice_upcoming', period: `recurnext:${DEAL}:${S1}:${on}`, status: 'active', headline: 'Goes out …' });
  const pauseRow = (on) => ({ id: crypto.randomUUID(), client_id: OWNER, site_id: SITE, kind: 'deal_followup', period: `recurpause:${DEAL}:${S1}:${on}`, status: 'active', headline: 'Recurring invoice paused — x' });
  world({ presence_recurring_invoices: [schedule({ next_on: day(2) })], presence_plan_notices: [heads(day(2))] });
  const p = await act(S1, 'pause');
  ok('7: Pause → paused by you, and its heads-up goes', p.status === 200 && sched().status === 'paused' && sched().paused_reason === 'manual' && notices('invoice_upcoming').length === 0 && recEvents('paused')[0].detail.reason === 'manual');
  ok('7: Pause twice changes nothing', (await act(S1, 'pause')).body.already === true && recEvents('paused').length === 1);
  await act(S1, 'resume');
  const back = await RI.runRecurringInvoices(20);
  ok('7: Pause then Resume with the date still ahead → the heads-up comes back', back.heads_up === 1 && notices('invoice_upcoming').length === 1 && notices('invoice_upcoming')[0].status === 'active');

  world({ presence_recurring_invoices: [schedule({ status: 'paused', paused_reason: 'unpaid', next_on: day(-5) })], presence_plan_notices: [pauseRow(day(-5)), { ...pauseRow(day(-36)), period: `recurpause:${DEAL}:${S1}:${day(-36)}` }, { ...pauseRow(day(-5)), period: `recurpause:${DEAL}:${S2}:${day(-5)}` }] });
  const r = await act(S1, 'resume');
  ok('7: Resume → active again; a date that went by goes today', r.status === 200 && sched().status === 'active' && sched().next_on === TODAY && sched().paused_reason === '' && !!sched().resumed_at && recEvents('resumed')[0].detail.on === TODAY);
  ok('7: …and its pause lines go (only this schedule\'s)', notices('deal_followup').filter((n) => n.period.includes(S1)).every((n) => n.status === 'dismissed') && notices('deal_followup').find((n) => n.period.includes(S2)).status === 'active');
  world({ presence_recurring_invoices: [schedule({ status: 'paused', paused_reason: 'manual', next_on: day(9) })] });
  await act(S1, 'resume');
  ok('7: Resume keeps a date still ahead', sched().next_on === day(9));
  world({ presence_recurring_invoices: [schedule({ status: 'paused', paused_reason: 'no_email' })], presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: '' }] });
  const stillNo = await act(S1, 'resume');
  ok('7: Resume with still no email says what\'s missing, and stays paused', stillNo.status === 422 && /Add the client’s email/.test(stillNo.body.message) && sched().status === 'paused');

  world({ presence_recurring_invoices: [schedule({ next_on: '2026-12-31', anchor_day: 31 })], presence_plan_notices: [{ ...heads('2026-12-31') }] });
  const sk = await act(S1, 'skip');
  ok('7: Skip this one → the one after, on the usual day (Dec 31 → Jan 31)', sk.status === 200 && sched().next_on === '2027-01-31' && sk.body.skipped === '2026-12-31' && recEvents('skipped')[0].detail.on === '2026-12-31');
  ok('7: …its heads-up goes, nothing is billed', notices('invoice_upcoming').length === 0 && invoices().length === 0 && mail.length === 0);
  world({ presence_recurring_invoices: [schedule()], presence_invoices: [{ id: uuid('b'), site_id: SITE, deal_id: DEAL, title: 'Website care — X', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: day(-1), stripe_url: null, deleted_at: null }, { id: uuid('c'), site_id: SITE, deal_id: DEAL, title: 'Website care — Y', amount_cents: 50000, status: 'open', purpose: 'service', recurring_id: S1, recurring_on: day(-32), stripe_url: 'https://pay.example.test/c', deleted_at: null }] });
  await act(S1, 'skip');
  ok('7: Skip takes down that date\'s invoice if its pay link never came, and leaves sent ones alone', !!invoices().find((v) => v.id === uuid('b')).deleted_at && !invoices().find((v) => v.id === uuid('c')).deleted_at);

  world({ presence_recurring_invoices: [schedule({ next_on: day(10), sent_count: 3 })], presence_plan_notices: [heads(day(10))] });
  const c = await change(S1, { amount_cents: 60000, next_on: day(12), title: 'Care plan' });
  ok('7: Change → the new amount, name and date; the day moves with the date', c.status === 200 && sched().amount_cents === 60000 && sched().title === 'Care plan' && sched().next_on === day(12) && sched().anchor_day === Number(day(12).slice(8)));
  ok('7: …the old heads-up goes, and the deal says so', notices('invoice_upcoming').length === 0 && recEvents('changed')[0].detail.amount_cents === 60000 && recEvents('changed')[0].detail.on === day(12));
  ok('7: Change can\'t set fewer times than have gone out', (await change(S1, { times: 2 })).status === 422);
  ok('7: Change to a past date is refused', (await change(S1, { next_on: day(-1) })).status === 422);

  world({ presence_recurring_invoices: [schedule({ status: 'paused', paused_reason: 'unpaid' })], presence_plan_notices: [pauseRow(day(-1)), heads(day(-1))] });
  const st = await act(S1, 'stop');
  ok('7: Stop → stopped, no next date, every line about it goes', st.status === 200 && sched().status === 'stopped' && sched().next_on === null && notices().every((n) => n.status === 'dismissed') && recEvents('stopped').length === 1);
  ok('7: Stop twice changes nothing', (await act(S1, 'stop')).body.already === true && recEvents('stopped').length === 1);
  ok('7: a stopped one never starts again by itself — not by Resume, Change or Skip', (await act(S1, 'resume')).status === 409 && (await change(S1, { amount_cents: 1000 })).status === 409 && (await act(S1, 'skip')).status === 409 && sched().status === 'stopped');
  ok('7: …and the sweep never touches it', (await RI.runRecurringInvoices(20)).sent === 0 && invoices().length === 0);

  world({ presence_recurring_invoices: [schedule({ site_id: OTHER })] });
  ok('7: another studio\'s schedule isn\'t here', (await act(S1, 'stop')).status === 404 && (await change(S1, { amount_cents: 1000 })).status === 404 && sched().status === 'active');
}

// ═══ 8. the email didn't go out (full review Nov 10, F1) ═══
// The invoice and its link are real, so the schedule moves on; but "invoice sent"
// is never written, the deal says what happened, and Needs you asks for a resend.
{
  world({ presence_recurring_invoices: [schedule()] });
  mailDown = true;
  const r = await RI.runRecurringInvoices(20);
  mailDown = false;
  const inv = invoices()[0];
  ok('8: the invoice and its link exist, but it is not written as sent', r.failed === 1 && r.sent === 0 && invoices().length === 1 && !!inv?.stripe_url && events('invoice_sent').length === 0, JSON.stringify(r));
  ok('8: the deal says the email didn’t go out', events('recurring_invoice').some((e) => e.detail?.action === 'email_failed' && e.detail?.invoice_id === inv?.id), JSON.stringify(events('recurring_invoice')));
  ok('8: Needs you asks to send it again', (db.tables.presence_plan_notices || []).some((n) => n.kind === 'deal_followup' && /didn’t reach/.test(String(n.headline))), JSON.stringify(db.tables.presence_plan_notices));
  ok('8: the date moved on, so next month is not billed twice', sched().next_on > TODAY && sched().sent_count === 1, sched().next_on);
  ok('8: the next tick leaves it alone', (await RI.runRecurringInvoices(20)).sent === 0 && invoices().length === 1 && mail.length === 0);
}
// builder item 393: the sending service having a bad hour isn't a lost invoice any more: the email
// waits in the outbox (tried again every 15 minutes for a day), so the invoice is written as sent
{
  world({ presence_recurring_invoices: [schedule()] });
  mailDown = 'hour';
  const r = await RI.runRecurringInvoices(20);
  mailDown = false;
  const kept = (db.tables.email_outbox || []).filter((x) => x.status === 'queued' && x.kind === 'money');
  ok('8b: the service down for a while: the invoice email waits in the outbox, and the invoice is written as sent', r.sent === 1 && r.failed === 0 && kept.length === 1 && !!kept[0].payload && events('invoice_sent').length === 1, JSON.stringify(r));
  ok('8b: …and Needs you doesn\'t ask for a resend that is already on its way', !(db.tables.presence_plan_notices || []).some((n) => n.kind === 'deal_followup' && /didn’t reach/.test(String(n.headline))));
}

// ═══ 9. sales item 409: a link the invoice never took is switched off ═══
{
  const off = () => stripe.filter((x) => /^\/v1\/payment_links\/plink_/.test(x.path) && x.params.active === 'false').length;
  world({ presence_recurring_invoices: [schedule()] });
  onLink = (id) => { const v = invoices().find((x) => x.id === id); v.amount_cents = 30000; };   // the studio changes $500.00 to $300.00 in that second
  await RI.runRecurringInvoices(); onLink = null;
  ok('9: the amount changed while Stripe was making the link: the $500.00 link is switched off, and nobody is sent it', off() === 1 && !invoices()[0].stripe_url && mail.length === 0, JSON.stringify([stripe.map((x) => [x.path, x.params.active]), invoices()[0], mail.length]));
  // that month isn't lost: the date stays, and the next run sends the same invoice, once, for the new amount
  const sentNext = async () => { const kept = sched().next_on === day(-1), r = await RI.runRecurringInvoices(); await RI.runRecurringInvoices(); return kept && r.sent === 1 && invoices().length === 1 && !!invoices()[0].stripe_url && mail.length === 1 && sched().next_on > TODAY; };
  ok('9: …and the next run sends that month’s invoice for $300.00, once', await sentNext() && /\$300\.00/.test(mail[0].subject), JSON.stringify([sched(), invoices()[0], mail.map((m) => m.subject)]));
  world({ presence_recurring_invoices: [schedule()] });
  linkRefused = true; const refused = await RI.runRecurringInvoices(); linkRefused = false;
  ok('9: the database refuses to save the link: that run counts as failed, nobody is mailed, and the next run sends it, once', refused.failed === 1 && refused.sent === 0 && mail.length === 0 && await sentNext(), JSON.stringify([refused, sched(), invoices()[0], mail.map((m) => m.subject)]));
  world({ presence_recurring_invoices: [schedule()] });
  onLink = (id) => Object.assign(invoices().find((x) => x.id === id), { stripe_url: `https://pay.example.test/${id}`, stripe_payment_link_id: `plink_${id}` });   // another run was given the same link and saved it first
  await RI.runRecurringInvoices(); onLink = null;
  ok('9: another run saved that very link first: it stays on', off() === 0 && !!invoices()[0].stripe_url, JSON.stringify(stripe.map((x) => x.path)));
}

// ═══ 10. its payment link can't be made or kept: the studio is told, once ═══
{
  const told = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'deal_followup' && String(n.period).startsWith('recurlink:'));
  const run = () => RI.runRecurringInvoices();
  for (const [what, off] of [['the database refuses the link', (v) => { linkRefused = v; }], ['Stripe is down', (v) => { stripeDown = v; }]]) {
    world({ presence_recurring_invoices: [schedule()] });
    off(true); await run();
    ok(`10: ${what}, once: nobody is told, the next run may well send it`, told().length === 0);
    await run(); await run(); await run(); off(false);
    const n = told()[0];
    ok(`10: ${what}, again and again: one line in Needs you, which opens that deal's Billing`, told().length === 1 && n.status === 'active' && n.period === `recurlink:${DEAL}:${S1}:${day(-1)}` && /hasn’t gone out to Blue Finch Café/.test(n.headline) && WS.noticeHrefFor(n) === `/pipeline.html?deal=${DEAL}&dtab=billing`, JSON.stringify(told()));
    ok(`10: ${what}: still one invoice, its date kept, nothing emailed`, invoices().length === 1 && sched().next_on === day(-1) && mail.length === 0);
    const r = await run();
    ok(`10: ${what}, then it works: the same invoice goes out once and the line goes`, r.sent === 1 && invoices().length === 1 && mail.length === 1 && told().length === 0 && sched().next_on > TODAY, JSON.stringify([r, told()]));
  }
  for (const a of ['skip', 'stop', 'pause']) {
    world({ presence_recurring_invoices: [schedule()] });
    linkRefused = true; await run(); await run(); linkRefused = false;
    const before = told().length; await act(S1, a);
    ok(`10: ${a} takes the line down`, before === 1 && told().length === 0, JSON.stringify([before, told()]));
  }
  // the studio's own Send on that invoice: the schedule moves on, nothing goes twice, and the line goes
  world({ presence_recurring_invoices: [schedule()] });
  linkRefused = true; await run(); await run(); linkRefused = false;
  Object.assign(invoices()[0], { stripe_url: 'https://pay.example.test/own', stripe_payment_link_id: 'plink_own', first_sent_at: new Date().toISOString() }); await run();
  ok('10: sent by hand meanwhile: no second email, the schedule moves on and the line goes', mail.length === 0 && invoices().length === 1 && sched().next_on > TODAY && told().length === 0);
  ok('10: an invoice email that didn’t go out opens that deal’s Billing too, where Send is', WS.noticeHrefFor({ kind: 'deal_followup', period: `recuremail:${DEAL}:${S1}:${day(-1)}` }) === `/pipeline.html?deal=${DEAL}&dtab=billing`);
}

// ═══ 11. sales item 423: the link was saved, and the database's answer never came ═══
// That month was taken for done: no email went and nobody was told. A date is done only when its invoice went out, or
// needs no sending, or its address refused it for good. Whoever finds one that never went sends it, and only one can.
{
  const S = await import('../../supabase/functions/presence/routes/sales.ts');
  const run = () => RI.runRecurringInvoices();
  const press = () => S.handleSalesInvoiceSend(req('POST', `/sales/invoices/${inv().id}/send`, {}), site, owner, inv().id, cors).then(res);
  const inv = () => invoices()[0];
  const outbox = () => db.tables.email_outbox || [];
  const iso = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const later = (min = 61) => { for (const x of [...invoices(), ...outbox()]) Object.assign(x, { created_at: iso(min), ...(x.updated_at ? { updated_at: iso(min) } : {}) }); };
  const stays = () => sched().next_on === day(-1) && (sched().sent_count || 0) === 0;
  const movedOn = () => sched().next_on > TODAY && sched().sent_count === 1;
  const wentOnce = (cents = '$500.00') => invoices().length === 1 && mail.length === 1 && mail[0].subject.includes(cents) && mail[0].html.includes(inv().stripe_url) && events('invoice_sent').length === 1 && !!inv().first_sent_at;
  const once = (cents) => wentOnce(cents) && movedOn();
  const say = () => JSON.stringify([mail.length, keys, events('invoice_sent').length, sched(), inv(), outbox().map((o) => [o.id, o.status])]);
  const noLinkYet = async () => { world({ presence_recurring_invoices: [schedule()] }); stripeDown = true; await run(); stripeDown = false; later(); };
  const thenAway = (url, init) => { if (savesLink(url, init)) { away = true; return true; } return false; };   // saved, and then nothing answers any more

  for (const [what, says] of [['no answer comes', 0], ['the answer says it failed', 504]]) {
    world({ presence_recurring_invoices: [schedule()] }); lostSays = says; let n = 0; lost = (u, i) => savesLink(u, i) && !n++;
    const r = await run(); lost = null; lostSays = 0;
    ok(`11: the link is saved and ${what}: the run looks again and sends it, once`, r.sent === 1 && once(), say());
    later(); await run(); await run();
    ok(`11: ${what}: and nothing more after that`, once(), say());
  }
  const lose = async () => { world({ presence_recurring_invoices: [schedule()] }); lost = thenAway; const r = await run(); lost = null; away = false; return r; };
  const r0 = await lose();
  ok('11: the link is saved and the database is gone: nobody was emailed, so that date stays', !!inv().stripe_url && mail.length === 0 && r0.sent === 0 && r0.failed === 1 && stays(), say());
  later(); const next = await run();
  ok('11: …the next run sends that same invoice, once, and the schedule moves on', next.sent === 1 && once(), say());
  later(); await run(); await run();
  ok('11: …and nothing more after that', once(), say());

  // two runs, or a run and a press on Send, at the very same moment
  await lose(); later(); await Promise.all([run(), run()]);
  ok('11: two next runs at the same moment: one email, one line in the history, the schedule moves once', once(), say());
  world({ presence_recurring_invoices: [schedule()] }); await Promise.all([run(), run(), run()]);
  ok('11: three runs at the same moment with nothing made yet: one invoice, one email, one line', once(), say());
  world({ presence_recurring_invoices: [schedule()] }); { let n = 0; lost = (u, i) => savesLink(u, i) && !n++; } await Promise.all([run(), run()]); lost = null;
  ok('11: two at once, and the one that saved the link never hears so: one email all the same', once(), say());
  for (const [what, make] of [['has no link yet', noLinkYet], ['has its link and never went', lose]]) for (const first of ['the run', 'the press']) {
    await make(); later(); const both = first === 'the run' ? [run(), press()] : [press(), run()]; const r = (await Promise.all(both))[first === 'the run' ? 1 : 0];
    ok(`11: Send is pressed on one that ${what} in the second the job runs (${first} first): one email, one line, and the press is answered`, wentOnce() && r.status === 200 && (r.body.emailed === true || r.body.double_tap === true), JSON.stringify(r.body) + say());
    later(); await run(); await run();
    ok('11: …the schedule moves on once, and nothing more goes', once(), say());
  }
  await noLinkYet(); Object.assign(inv(), { stripe_url: `https://pay.example.test/${inv().id}`, stripe_payment_link_id: `plink_${inv().id}` }); await run();
  ok('11: a press on Send that stopped between its link and its email: the next run sends it, once', once(), say());

  // the run is stopped right after the email went: written down by the next one, never sent again
  world({ presence_recurring_invoices: [schedule()] }); onMail = () => { away = true; }; await run(); away = false; onMail = null;
  ok('11: stopped right after the email went: nothing is written down yet', mail.length === 1 && stays() && !inv().first_sent_at && events('invoice_sent').length === 0, say());
  await run();
  ok('11: …a run a moment later leaves it, in case the first is still at it', stays() && mail.length === 1, say());
  later(90); await Promise.all([run(), run()]);
  ok('11: …the next runs write it down, from the time it went, and send nothing', once() && Math.abs(Date.parse(inv().first_sent_at) - Date.parse(iso(90))) < 60_000, say());

  // it is changed and sent again before the next run finds it: that was its email
  const C = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
  await lose(); later(); { const r = await C.handleInvoiceEdit(req('PATCH', `/sales/invoices/${inv().id}`, { title: 'Website care, December' }), site, owner, inv().id, cors).then(res);
    ok('11: changed, and sent again as corrected, before the next run: that is written down as its first day', r.status === 200 && r.body.resent === true && mail.length === 1 && !!inv().first_sent_at, JSON.stringify(r.body) + say()); }
  later(); await run(); await run();
  ok('11: …so the next runs send nothing more, and the schedule moves on once', mail.length === 1 && movedOn(), say());

  // whatever else became of it meanwhile
  for (const [what, over] of [['the studio sent it by hand', { first_sent_at: iso(30) }], ['it was paid', { status: 'paid' }], ['it was withdrawn', { status: 'void' }], ['their bank payment is on its way', { processing_since: iso(20) }]]) {
    await lose(); later(); Object.assign(inv(), over); await run();
    ok(`11: ${what} meanwhile: no email, and the schedule moves on`, mail.length === 0 && movedOn(), say());
  }
  // its amount changes while the email is being written: the next run sends it for what it asks now
  world({ presence_recurring_invoices: [schedule()] }); { const was = globalThis.fetch; let n = 0; globalThis.fetch = async (u, i = {}) => { const r = await was(u, i); if (savesLink(u, i) && !n++) Object.assign(inv(), { amount_cents: 30000, stripe_url: null, stripe_payment_link_id: null, link_gen: 1 }); return r; }; await run(); globalThis.fetch = was; }
  ok('11: changed to $300.00 while its email was being written: that date stays, and nobody is told to send it again', mail.length === 0 && stays() && !notices('deal_followup').length, say() + JSON.stringify(notices('deal_followup')));
  later(); await run();
  ok('11: …and the next run sends it for $300.00, once', once('$300.00'), say());

  // neither the outbox nor the service answers: nobody can tell, so it is tried again under the same key, and said the second time
  world({ presence_recurring_invoices: [schedule()] });
  { const was = globalThis.fetch; let on = true;
    globalThis.fetch = async (u, i = {}) => { if (on && i.method === 'POST' && String(u).includes('/email_outbox')) throw new TypeError('no answer'); if (on && String(u).includes('api.resend.com')) { keys.push(new Headers(i.headers).get('Idempotency-Key') || ''); throw new TypeError('no answer'); } return was(u, i); };
    await run(); const first = [stays(), notices('deal_followup').length]; later(); await run(); const told = notices('deal_followup').map((n) => [n.period, n.headline, n.body]);
    ok('11: nobody can tell whether it went: that date stays, and nobody is told anything yet', first[0] && first[1] === 0 && mail.length === 0, JSON.stringify(first) + say());
    ok('11: …the second time it is said once in Needs you, and the words are about the email', stays() && told.length === 1 && told[0][0] === `recurlink:${DEAL}:${S1}:${day(-1)}` && /^We can’t tell yet if .* reached Blue Finch Café$/.test(told[0][1]) && /email/.test(told[0][2]) && !/payment link/.test(told[0][2]), JSON.stringify(told) + say());
    on = false; later(); await run(); globalThis.fetch = was;
    ok('11: …then it works: it goes once, under the same key as the tries before it, and the line goes', once() && keys.length === 3 && !!keys[0] && new Set(keys).size === 1 && !notices('deal_followup').length, say() + JSON.stringify(notices('deal_followup')));
  }
}

// ═══ 12. sales item 441: what the client reads never holds the deal's own title ═══
// The deal's title is the studio's private label ("likes to haggle"). The client reads the invoice's name and the work's own
// name, the headline of their proposal, as on every other invoice (sales item 273).
{
  const D = await import('../../supabase/functions/presence/lib/documents.ts');
  const { handleClientBilling } = await import('../../supabase/functions/presence/routes/client_delivery.ts');
  const PRIVATE = 'Blue Finch, likes to haggle', WORK = 'A new website for Blue Finch Café', month = R.recurringInvoiceTitle('Website care', day(-1));
  const deals = [{ id: DEAL, site_id: SITE, title: PRIVATE, stage: 'won', contact_id: CT, converted_client_id: CUST, converted_site_id: CUST_SITE, deleted_at: null }];
  const accepted = { id: uuid('d'), site_id: SITE, deal_id: DEAL, title: 'Proposal', status: 'accepted', page: { cover: { title: WORK } }, line_items: [], created_at: '2026-01-05T00:00:00Z', deleted_at: null };
  const atStripe = () => stripe.filter((x) => x.path === '/v1/prices').map((x) => x.params['product_data[name]']);
  const paper = (v) => D.renderInvoiceDocument(v, { name: 'Example Studio', accent: '#5b3fa0' }, { forWhat: '' });
  const portal = async () => JSON.stringify((await handleClientBilling(new Request('https://fn.test/x'), { id: CUST_SITE, client_id: CUST, status: 'live', edition: 'presence' }, { kind: 'client', userId: uuid('e'), email: 'riley@example.org', jwt: 'j', requestId: 't' }, cors).then(res)).body);
  for (const [what, proposals, words] of [['no proposal of theirs to name it by', [], month], ['the headline of the proposal they accepted', [accepted], `${month} — ${WORK}`]]) {
    world({ presence_deals: deals, presence_proposals: proposals, presence_recurring_invoices: [schedule()] });
    await RI.runRecurringInvoices(20);
    const v = invoices()[0], reads = { paper: paper(v), 'Stripe’s page': JSON.stringify(stripe), email: JSON.stringify(mail), portal: await portal() };
    ok(`12: ${what}: the invoice is kept under "${words}"`, v?.title === month && v.description === words, JSON.stringify(v));
    ok(`12: ${what}: Stripe's page and the paper say that too`, atStripe().join() === words && reads.paper.includes(words), JSON.stringify(atStripe()));
    ok(`12: ${what}: the deal's own title is on nothing the client gets`, mail.length === 1 && reads.portal.includes(month) && !Object.values(reads).some((x) => x.includes('haggle')), Object.keys(reads).filter((k) => reads[k].includes('haggle')).join(', '));
  }
  // one that went out under the old words stays as the client has it; the next one is right by itself
  const sent = { id: uuid('b'), site_id: SITE, deal_id: DEAL, title: 'Website care — X', description: `Website care — X — ${PRIVATE}`, amount_cents: 50000, status: 'paid', purpose: 'service', recurring_id: S1, recurring_on: day(-31), due_date: day(-17), stripe_url: 'https://pay.example.test/b', stripe_payment_link_id: 'plink_b', deleted_at: null };
  world({ presence_deals: deals, presence_proposals: [accepted], presence_recurring_invoices: [schedule()], presence_invoices: [{ ...sent }] });
  await RI.runRecurringInvoices(20);
  const was = invoices().find((v) => v.id === sent.id), next = invoices().find((v) => v.id !== sent.id);
  ok('12: one sent before keeps its words and its link, and the next one has the client’s name for the work', Object.keys(sent).every((k) => was[k] === sent[k]) && next?.description === `${month} — ${WORK}` && atStripe().join() === next.description, JSON.stringify([was, next?.description, atStripe()]));
  // asked for twice, it is asked for in the same words: Stripe refuses a key it has seen with others
  world({ presence_deals: deals, presence_recurring_invoices: [schedule()] });
  stripeDown = true; await RI.runRecurringInvoices(20); stripeDown = false;
  db.tables.presence_proposals = [{ ...accepted }]; await RI.runRecurringInvoices(20);
  ok('12: Stripe down, a proposal accepted meanwhile, then it works: the same words both times', invoices().length === 1 && mail.length === 1 && atStripe().length === 2 && atStripe().every((x) => x === month), JSON.stringify(atStripe()));
}

console.log(`\n════ RECURRING INVOICES (routes + sweep): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
