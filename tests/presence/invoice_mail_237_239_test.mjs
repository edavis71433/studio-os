// ── Sales items 237 and 239: invoice emails that waited are checked again; reminders in your words ──
//   deno run --allow-read --allow-env --allow-net tests/presence/invoice_mail_237_239_test.mjs
//
// 237  a money email the sending service didn't take waits in the outbox (builder item 393). It is
//      now written with what it says about its invoice, and before a later try the invoice is read
//      again: paid, voided, or settling meanwhile, it is dropped; its link replaced or its amount
//      changed, it is dropped and the studio is told; still true, it goes with its key. A receipt
//      goes only while the invoice is still paid. Reminders are no longer kept: one that doesn't go
//      comes off, and the next sweep sends a fresh one. Before APPLY-0451, as before.
// 239  each of the four invoice reminders can be in the studio's own words (Settings, Automations),
//      the automatic ones and Remind now alike; the amount, the button and a late fee go either way.
// The sending service, Stripe and the database are stand-ins. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const ROOT = new URL('../../', import.meta.url);
// the outbox's check lists, from its migrations, so the stand-in refuses what the table refuses
const m0268 = Deno.readTextFileSync(new URL('supabase/migrations/0268_email_outbox.sql', ROOT));
const m0451 = Deno.readTextFileSync(new URL('supabase/migrations/0451_invoice_mail.sql', ROOT));
const KINDS = [...(/kind text not null check \(kind in \(([^)]*)\)\)/.exec(m0268) || ['', ''])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const STATUSES = [...(/email_outbox_status_check check \(status in \(([^)]*)\)\)/.exec(m0451) || ['', ''])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const db = installFakePostgrest({ notNull: true,   /* builder item 681: the database's NOT NULL rules */ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] }, strict: { email_outbox: { uuid: ['site_id'], check: { kind: KINDS, status: STATUSES } } } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_mail');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-mail');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// the sending service, which remembers keys as the real one does; Stripe, which makes links
const resend = { mode: 'ok', deliveries: [], byKey: new Map() };
const world = { refuseAbout: false };
let linkN = 0;
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'resend.test') {
    const key = new Headers(init.headers).get('Idempotency-Key');
    const body = String(init.body || '');
    if (key && resend.byKey.has(key)) return jres(200, { id: resend.byKey.get(key) });
    if (resend.mode === 'down') return jres(503, { name: 'internal_server_error' });
    const id = `em_${resend.deliveries.length + 1}`;
    resend.deliveries.push({ key, ...JSON.parse(body) });
    if (key) resend.byKey.set(key, id);
    return jres(200, { id });
  }
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_${linkN}`, url: `https://pay.example/l${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN}` });
    if (method === 'POST' && path.startsWith('payment_links/')) return jres(200, { id: path.split('/')[1], active: false });
    return jres(200, { object: 'list', data: [] });
  }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  // a database before APPLY-0451: the outbox has no `about` column (PostgREST answers 400 PGRST204 / 42703)
  if (world.refuseAbout && u.pathname.endsWith('/email_outbox')) {
    if (method === 'POST' && String(init.body || '').includes('"about"')) return jres(400, { code: 'PGRST204', message: "Could not find the 'about' column of 'email_outbox' in the schema cache" });
    if (method === 'GET' && decodeURIComponent(u.search).includes('about')) return jres(400, { code: '42703', message: 'column email_outbox.about does not exist' });
  }
  return pg(url, init);
};

const T0 = '2026-11-20T18:00:00Z';   // 10 am in Burbank
let restore = pinClock(T0);
const moveTo = (iso) => { restore(); restore = pinClock(iso); };
const minutes = (n) => new Date(Date.parse(T0) + n * 60_000).toISOString();

const P = '../../supabase/functions/presence';
const O = await import(`${P}/lib/email_outbox.ts`);
const S = await import(`${P}/routes/sales.ts`);
const C = await import(`${P}/routes/invoice_changes.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`);
const CM = await import(`${P}/routes/commerce.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { svc } = await import(`${P}/lib/db.ts`);

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('c'), CONTACT = uuid('d'), INV = uuid('e');
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: uuid('f'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const invoice = (over = {}) => ({ id: INV, site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 21, title: 'Website build', description: 'Website build', amount_cents: 120000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/first', stripe_payment_link_id: 'plink_first', processing_since: null, paid_at: null, paid_method: '', paid_note: '', payment_for: null, link_gen: 0, first_sent_at: '2026-11-06T18:00:00Z', due_date: '2026-11-20', lines: null, refunded_cents: 0, dispute_status: null, client_says_paid: null, late_fee_cents: 0, late_fee_waived_at: null, said_paid_refused: 0, paid_ref: '', receipt_sent_at: null, deleted_at: null, created_at: '2026-11-06T18:00:00Z', updated_at: '2026-11-06T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: 'won', contact_id: CONTACT, expected_value_cents: 120000, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_settings: o.settings || [],
    presence_invoices: o.invoices || [invoice()],
    presence_deal_events: [], presence_plan_notices: [], presence_money_returns: [], presence_stripe_checks: [],
    email_outbox: [], suppressed_emails: [], stripe_payments: [], clients: [], presence_media: [],
  });
  resend.mode = 'ok'; resend.deliveries = []; resend.byKey = new Map(); world.refuseAbout = false;
  moveTo(T0);
}
const outbox = () => db.tables.email_outbox;
const inv = () => db.tables.presence_invoices.find((x) => x.id === INV);
const notices = (pred = () => true) => db.tables.presence_plan_notices.filter(pred);
const later = async () => { moveTo(minutes(16)); return await quiet(() => O.runEmailOutbox()); };

// ═══ 237. an invoice email that waited goes only while what it says is still true ═══
{
  seed();
  resend.mode = 'down';
  const kept = await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  const row = outbox()[0];
  ok('237: the service down, the invoice email is kept with what it says: the invoice, open, its link and its amount', kept === true && !!row && row.status === 'queued' && JSON.stringify(row.about) === JSON.stringify({ invoice_id: INV, status: 'open', url: 'https://pay.example/first', amount_cents: 120000 }), JSON.stringify(row && row.about));
  // still true: it goes, with its key
  resend.mode = 'ok';
  let out = await later();
  ok('237: still true at the next try, it goes, once, and is ticked sent', out.sent === 1 && resend.deliveries.length === 1 && outbox()[0].status === 'sent' && resend.deliveries[0].key === O.outboxKey(row.id), JSON.stringify(out));

  // paid meanwhile: dropped, never sent, nobody needs telling
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  inv().status = 'paid'; inv().paid_at = minutes(5);
  resend.mode = 'ok';
  out = await later();
  ok('237: paid while it waited: dropped, not sent', out.dropped === 1 && out.sent === 0 && resend.deliveries.length === 0 && outbox()[0].status === 'dropped' && outbox()[0].payload === null && /paid/.test(outbox()[0].last_error), JSON.stringify({ out, row: outbox()[0] }));
  ok('237: …and the studio hears nothing about it (there is nothing to do)', notices((n) => n.kind === 'email_not_sent').length === 0);

  // voided meanwhile
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  inv().status = 'void';
  resend.mode = 'ok'; out = await later();
  ok('237: voided while it waited: dropped', out.dropped === 1 && resend.deliveries.length === 0 && /voided/.test(outbox()[0].last_error));

  // the link replaced meanwhile (a late fee, a part payment, a change): dropped, and the studio is told
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  inv().stripe_url = 'https://pay.example/second';
  resend.mode = 'ok'; out = await later();
  const told = notices((n) => n.kind === 'email_not_sent')[0];
  ok('237: its pay link replaced while it waited: dropped, never sent with the switched-off link', out.dropped === 1 && resend.deliveries.length === 0 && /link/.test(outbox()[0].last_error));
  ok('237: …and the studio is told, with what to do', !!told && told.period === `outbox:${outbox()[0].id}` && /its pay link was replaced/.test(told.body) && /Press Resend on the invoice/.test(told.body) && told.body.includes('jordan@client.example'), JSON.stringify(told));
  await later();
  ok('237: told once', notices((n) => n.kind === 'email_not_sent').length === 1);

  // the amount changed meanwhile
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  inv().amount_cents = 95000;
  resend.mode = 'ok'; out = await later();
  ok('237: its amount changed while it waited: dropped and the studio told', out.dropped === 1 && resend.deliveries.length === 0 && /its amount changed/.test(notices((n) => n.kind === 'email_not_sent')[0]?.body || ''));

  // a bank payment started meanwhile
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  inv().processing_since = minutes(3);
  resend.mode = 'ok'; out = await later();
  ok('237: a payment settling meanwhile: dropped, nobody told', out.dropped === 1 && resend.deliveries.length === 0 && notices((n) => n.kind === 'email_not_sent').length === 0);

  // the invoice couldn't be read: it waits, neither sent nor dropped
  seed(); resend.mode = 'down';
  await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  resend.mode = 'ok';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const u = new URL(typeof url === 'string' ? url : url.url); if (u.pathname.endsWith('/presence_invoices') && (init.method || 'GET') === 'GET') return jres(503, { message: 'down' }); return realFetch(url, init); };
  out = await later();
  globalThis.fetch = realFetch;
  ok('237: when the invoice can’t be read, the email waits for the next try', out.waiting === 1 && out.sent === 0 && out.dropped === 0 && outbox()[0].status === 'queued' && resend.deliveries.length === 0, JSON.stringify(out));
  moveTo(minutes(40));
  out = await quiet(() => O.runEmailOutbox());
  ok('237: …and goes once it can be, still true', out.sent === 1 && resend.deliveries.length === 1);
}

// ═══ 237. a receipt goes only while the invoice is paid ═══
{
  seed({ invoices: [invoice({ status: 'paid', paid_at: '2026-11-20T17:00:00Z', paid_ref: 'pi_1' })] });
  resend.mode = 'down';
  await quiet(() => CM.invoicePaidEcho(INV));
  const receipt = outbox().find((r) => /Payment received/.test(r.subject));
  ok('237: a receipt kept while the service is down says the invoice must still be paid', !!receipt && JSON.stringify(receipt.about) === JSON.stringify({ invoice_id: INV, status: 'paid' }), JSON.stringify(outbox().map((r) => [r.subject, r.about])));
  // undone meanwhile (a payment recorded by mistake): dropped
  inv().status = 'open'; inv().paid_at = null;
  resend.mode = 'ok';
  const out = await later();
  ok('237: the payment undone while it waited: the receipt is dropped, never sent', resend.deliveries.filter((d) => /Payment received/.test(d.subject)).length === 0 && outbox().find((r) => r.id === receipt.id).status === 'dropped', JSON.stringify(out));
  ok('237: outboxStillTrue: a receipt while paid, a request while open with the same link and amount', O.outboxStillTrue({ invoice_id: INV, status: 'paid' }, { status: 'paid' }).ok && O.outboxStillTrue({ invoice_id: INV, status: 'open', url: 'u', amount_cents: 5 }, { status: 'open', stripe_url: 'u', amount_cents: 5 }).ok && !O.outboxStillTrue({ invoice_id: INV, status: 'open' }, null).ok && !O.outboxStillTrue({ invoice_id: INV, status: 'open' }, { status: 'open', deleted_at: '2026-11-20T00:00:00Z' }).ok);
}

// ═══ 237. reminders are not kept ═══
{
  const settings = [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2 }];
  seed({ settings });
  resend.mode = 'down';
  const out = await quiet(() => LC.runInvoiceReminders(20, Date.parse(T0)));
  const failedLine = notices((n) => n.period === LC.invoiceReminderFailedPeriod(INV, 'due'))[0];
  ok('237: the due-date reminder with the service down is not kept in the outbox', outbox().length === 0, JSON.stringify(outbox()));
  ok('237: …its claim comes off and the studio hears it didn’t send, as for any failed reminder', out.reminded === 0 && !notices((n) => n.period === LC.invoiceReminderPeriod(INV, 'due')).length && !!failedLine, JSON.stringify(notices()));
  resend.mode = 'ok';
  moveTo(minutes(16));
  const again = await quiet(() => LC.runInvoiceReminders(20, Date.parse(minutes(16))));
  ok('237: the next sweep sends a fresh one, once', again.reminded === 1 && resend.deliveries.length === 1 && /Due today/.test(resend.deliveries[0].subject) && outbox().length === 0);
  // Remind now, the service down: it says so, and nothing waits
  seed({ settings });
  resend.mode = 'down';
  const r = await quiet(() => C.handleInvoiceRemindNow(new Request(`https://fn.test/functions/v1/presence/sales/invoices/${INV}/remind?today=2026-11-20`, { method: 'POST', body: '{}' }), site, owner, INV, {}));
  ok('237: Remind now with the service down answers that it didn’t go, and keeps nothing', r.status === 502 && outbox().length === 0);
}

// ═══ 237. before APPLY-0451: as before ═══
{
  seed();
  world.refuseAbout = true;
  resend.mode = 'down';
  const kept = await quiet(() => S.emailInvoice(SITE, DEAL, 'Website build', 'https://pay.example/first', 120000, INV));
  ok('237: before APPLY-0451 the invoice email is still kept, without what it says', kept === true && outbox().length === 1 && !('about' in outbox()[0]), JSON.stringify(outbox()));
  resend.mode = 'ok';
  const out = await later();
  ok('237: …and the outbox still tries it, as before', out.sent === 1 && resend.deliveries.length === 1, JSON.stringify(out));
}

// ═══ 239. the four reminders in the studio's own words ═══
{
  const amount = '$1,200.00';
  const words = { before: 'Hi! Your invoice comes due next week.', due: 'Today is the day.\nThanks so much!', after: 'Just checking <b>in</b> & seeing how things are going.', again: 'One more note from us.' };
  const each = ['before', 'due', 'after', 'again'].map((slot) => LC.invoiceReminderCopy(slot, 'invoice', amount, 'Website build', false, 0, words));
  ok('239: each reminder uses the studio’s own words for its leg', each[0].line === 'Hi! Your invoice comes due next week.' && each[1].line === 'Today is the day.<br>Thanks so much!' && each[3].line === 'One more note from us.', JSON.stringify(each));
  ok('239: their words are escaped, never HTML', each[2].line === 'Just checking &lt;b&gt;in&lt;/b&gt; &amp; seeing how things are going.');
  ok('239: the subjects stay ours, with the amount', each[1].subject === 'Due today — Website build ($1,200.00)' && each[2].subject === 'A gentle reminder — Website build ($1,200.00)');
  ok('239: a late fee is still named after their words', LC.invoiceReminderCopy('after', 'invoice', amount, 'Website build', false, 2500, words).line === 'Just checking &lt;b&gt;in&lt;/b&gt; &amp; seeing how things are going. A late fee of $25.00 was added, as agreed, so the amount now includes it.');
  ok('239: an invoice with no due date gets our words on its first nudge', /we sent last week is still open/.test(LC.invoiceReminderCopy('due', 'invoice', amount, 'Website build', true, 0, words).line));
  ok('239: blank words keep ours, word for word', LC.invoiceReminderCopy('due', 'invoice', amount, 'Website build', false, 0, { due: '   ' }).line === LC.invoiceReminderCopy('due', 'invoice', amount, 'Website build').line && LC.invoiceReminderCopy('before', 'invoice', amount, 'Website build', false, 0, null).line === LC.invoiceReminderCopy('before', 'invoice', amount, 'Website build').line);
  ok('239: the settings read them, made sane, and none means ours', JSON.stringify(LC.automationSettings({ invoice_reminder_due_message: '  Today!  ', invoice_reminder_after_message: 'x'.repeat(1300) }).invoice_reminder_words) === JSON.stringify({ before: '', due: 'Today!', after: 'x'.repeat(1200), again: '' }) && JSON.stringify(LC.automationSettings(null).invoice_reminder_words) === JSON.stringify({ before: '', due: '', after: '', again: '' }));

  // the automatic reminder goes in their words
  seed({ settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2, invoice_reminder_due_message: 'Today is the day, Jordan & co.' }] });
  await quiet(() => LC.runInvoiceReminders(20, Date.parse(T0)));
  const sent = resend.deliveries[0];
  ok('239: the due-date reminder goes in the studio’s words, with the button and the amount', !!sent && sent.html.includes('Today is the day, Jordan &amp; co.') && !sent.html.includes('Just a friendly nudge') && sent.html.includes('Pay $1,200.00 securely') && sent.html.includes('https://pay.example/first'), sent && sent.html.slice(0, 500));
  // Remind now too
  seed({ settings: [{ site_id: SITE, invoice_reminder_due_message: 'Today is the day, Jordan & co.' }] });
  const r = await quiet(() => C.handleInvoiceRemindNow(new Request(`https://fn.test/functions/v1/presence/sales/invoices/${INV}/remind?today=2026-11-20`, { method: 'POST', body: '{}' }), site, owner, INV, {}));
  ok('239: Remind now uses them too', r.status === 200 && resend.deliveries.length === 1 && resend.deliveries[0].html.includes('Today is the day, Jordan &amp; co.'), String(r.status));
  // a database before APPLY-0451: the read steps down and ours go
  seed({ settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2 }] });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const u = new URL(typeof url === 'string' ? url : url.url); if (u.pathname.endsWith('/presence_settings') && decodeURIComponent(u.search).includes('invoice_reminder_due_message')) return jres(400, { code: '42703', message: 'column does not exist' }); return realFetch(url, init); };
  await quiet(() => LC.runInvoiceReminders(20, Date.parse(T0)));
  globalThis.fetch = realFetch;
  ok('239: before APPLY-0451 the reminders still go, in our words', resend.deliveries.length === 1 && resend.deliveries[0].html.includes('is due today'));

  // Settings saves them, and refuses more than 1,200 characters
  seed({ settings: [{ site_id: SITE }] });
  const put = async (b) => { const res = await handleSettings(new Request('https://x/settings', { method: 'PUT', body: JSON.stringify(b) }), svc, site, owner, {}); return { status: res.status, body: await res.json().catch(() => null) }; };
  const saved = await put({ invoice_reminder_before_message: 'Due next week.', invoice_reminder_due_message: 'Due today.', invoice_reminder_after_message: 'Overdue now.', invoice_reminder_again_message: 'Last note.' });
  const row = db.tables.presence_settings.find((x) => x.site_id === SITE) || {};
  ok('239: Settings saves the four boxes', saved.status === 200 && row.invoice_reminder_before_message === 'Due next week.' && row.invoice_reminder_due_message === 'Due today.' && row.invoice_reminder_after_message === 'Overdue now.' && row.invoice_reminder_again_message === 'Last note.', JSON.stringify(saved));
  const long = await put({ invoice_reminder_after_message: 'x'.repeat(1201) });
  ok('239: …and refuses more than 1,200 characters', long.status === 422, JSON.stringify(long));
}

restore();
const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED:'); for (const r of results.filter((x) => !x.p)) console.log('  ' + r.n); Deno.exit(1); }
