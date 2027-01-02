// ── Sales item 631: the same invoice email doesn't go out twice after Resend ──
//   deno run --allow-read --allow-env --allow-net tests/presence/invoice_email_once_631_test.mjs
// The email service is down for a few minutes when Send is pressed, so the email is kept to try again. The
// client says nothing came, Resend is pressed and that one goes; minutes later the kept one went too, and the
// client had two alike. Now one about an invoice that went drops any still waiting about the same invoice.
// Every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ unique: { email_outbox: [['id']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_631');
const pg = globalThis.fetch;
let down = false, went = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('https://api.stripe.com/')) return new Response('{"id":"pl_1","url":"https://pay.example/new","active":false}', { status: 200 });
  if (!String(url).startsWith('https://resend.test/')) return pg(url, init);
  if (down) return new Response('{"name":"internal_server_error"}', { status: 503 });
  went.push(JSON.parse(String(init.body)).subject);
  return new Response('{"id":"em_1"}', { status: 200 });
};
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), INV = uuid('1'), OTHER = uuid('2'), T0 = Date.parse('2026-12-01T18:00:00Z');
let restore = pinClock(new Date(T0).toISOString());
const min = (n) => { restore(); restore = pinClock(new Date(T0 + n * 60_000).toISOString()); };
const { sendEmail } = await import('../../supabase/functions/presence/commerce/account.ts');
const O = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const fresh = () => {
  min(0); down = false; went = [];
  const inv = (id) => ({ id, site_id: SITE, deal_id: null, status: 'open', amount_cents: 120000, stripe_url: 'https://pay.example/' + id, deleted_at: null, processing_since: null });
  db.reset({ presence_sites: [{ id: SITE, client_id: uuid('b') }], presence_invoices: [inv(INV), inv(OTHER)], email_outbox: [], suppressed_emails: [], presence_plan_notices: [] });
};
const mail = (id = INV, more = {}) => sendEmail('pat@client.example', id === INV ? 'Website, second half #0042 — $1,200.00' : 'Logo #0043 — $1,200.00', '<p>Your invoice.</p>', undefined, { critical: true, asBusiness: true, siteId: SITE, keep: 'money', about: { invoice_id: id, status: more.status || 'open', url: 'https://pay.example/' + id, amount_cents: 120000 }, ...more });
const states = () => (db.tables.email_outbox || []).map((r) => r.status).sort().join(' ');

try {
  fresh(); down = true;
  const result = {};
  ok('the email service is down when Send is pressed: kept, and it says it waits', (await mail(INV, { result })) === true && result.state === 'queued' && states() === 'queued');
  min(3); down = false;
  ok('Resend goes', (await mail()) === true && went.length === 1);
  ok('…and the one still waiting about the same invoice is dropped, its message cleared', states() === 'dropped sent' && (db.tables.email_outbox || []).every((r) => r.payload === null), JSON.stringify(db.tables.email_outbox));
  min(16); await O.runEmailOutbox();
  ok('the next run sends nothing more: the client has one email', went.length === 1, went.join(' | '));

  fresh(); down = true; await mail(); min(3); await mail(); down = false; min(20); await O.runEmailOutbox();
  ok('Send and Resend both while it is down: one goes when it is back, and the other is dropped', went.length === 1 && states() === 'dropped sent', `${went.length} ${states()}`);

  fresh(); down = true; await mail(); await mail(OTHER); down = false; min(3); await mail(); min(20); await O.runEmailOutbox();
  ok('an email waiting about another invoice still goes', went.length === 2 && went.includes('Logo #0043 — $1,200.00'), went.join(' | '));

  fresh(); db.tables.presence_invoices[0].status = 'paid'; down = true; await mail(INV, { status: 'paid' }); db.tables.presence_invoices[0].status = 'open'; down = false; await mail(); db.tables.presence_invoices[0].status = 'paid'; min(20); await O.runEmailOutbox();
  ok('a receipt that waits isn’t dropped by an email that asks to pay', went.length === 2, went.join(' | '));

  // the first email of an invoice goes one time only, under the invoice's own id: dropped for another is not "didn't go"
  fresh(); down = true; await mail(INV, { once: INV }); down = false; min(3); await mail(); min(5);
  const again = {};
  ok('a schedule that asks later about its one-time email hears that it went, and sends no second', (await mail(INV, { once: INV, result: again })) === true && went.length === 1 && again.state === 'sent' && !!again.before, JSON.stringify(again));
  // the other presses that send an invoice: a payment plan's first payment, a corrected invoice, and a late fee taken off
  const S = await import('../../supabase/functions/presence/routes/sales.ts'), C = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
  const site = { id: SITE, client_id: uuid('b'), status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: uuid('c'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' }, DEAL = uuid('d');
  const asks = (method, b) => new Request('https://fn.test/functions/v1/presence/sales', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const world = (off, more = {}) => {
    fresh(); down = off;
    Object.assign(db.tables.presence_invoices[0], { deal_id: DEAL, title: 'Website', number: 42, purpose: 'service', first_sent_at: new Date(T0 - 9 * 86_400_000).toISOString(), created_at: new Date(T0 - 9 * 86_400_000).toISOString(), ...more });
    Object.assign(db.tables, { presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website', stage: 'won', contact_id: uuid('e'), expected_value_cents: 300000, converted_client_id: null, retainer: null, deleted_at: null }], presence_contacts: [{ id: uuid('e'), site_id: SITE, name: 'Pat Reed', email: 'pat@client.example', deleted_at: null }], presence_deal_events: [] });
  };
  const PRESSES = [
    ['a payment plan’s first payment', 'emailed', { deal_id: null }, async () => { const r = await (await S.handleSalesSchedule(asks('POST', { total_cents: 300000, stages: [{ percent: 50 }, { label: 'Balance' }] }), site, owner, DEAL, {})).json(); return r.data || r; }],
    ['a corrected invoice', 'resent', {}, async () => (await C.handleInvoiceEdit(asks('PATCH', { title: 'Website, second half' }), site, owner, INV, {})).json()],
    ['an invoice whose late fee was taken off', 'resent', { late_fee_cents: 1500, late_fee_at: new Date(T0 - 86_400_000).toISOString(), amount_cents: 121500 }, async () => (await C.handleInvoiceWaiveLateFee(asks('POST', { resend: true }), site, owner, INV, {})).json()],
  ];
  for (const [called, key, more, press] of PRESSES) {
    world(true, more); let b = await press();
    ok(`${called}, with the email service down: the answer says it waits`, b?.[key] === true && b.waiting === true && went.length === 0 && /queued/.test(states()), JSON.stringify([b, states()]));
    world(false, more); b = await press();
    ok('…and when it went, it doesn’t', b?.[key] === true && !('waiting' in b) && went.length === 1, JSON.stringify([b, states()]));
  }
} catch (e) { ok('the run finished', false, String(e?.stack || e)); } finally { restore(); }

const passed = results.filter(Boolean).length;
console.log(`\n════ ONE INVOICE EMAIL (631): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
