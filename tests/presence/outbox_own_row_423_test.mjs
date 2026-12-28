// ── An invoice's first email, when only the answer to writing it down was lost (sales item 423) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/outbox_own_row_423_test.mjs
//
// An invoice's first email is written in the outbox under the invoice's own id, so of two runs at the same moment one sends it.
// The row is written twice when the first try isn't answered; the second then hears "it is there already" (409) and took its own
// row for another run's: the email waited a quarter of an hour, and nobody ever wrote down that the invoice was sent. No line on
// the deal, no date on the invoice, and its reminders counted from the day it was made.
//   A  a payment part that goes by itself, its row's answer lost (never came, 504, 500): one email, at once, and written down
//   B  Send pressed: "emailed", with the line on the deal
//   C  really another run's row: this one still sends nothing, and says so
//   D  the row went an hour ago: nothing more goes
//   E  the email went, and the save of its day was refused, or done and not heard: tried once more. Without that day the
//      reminders count from the day the invoice was made, and "Coming up" went an hour after the invoice
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], email_outbox: [['id']], presence_deal_events: [['id']] } });
for (const [k, v] of Object.entries({ STRIPE_SECRET: 'sk_test_made_up', RESEND_KEY: 're_test_key', RESEND_API_URL: 'https://resend.test/emails', SITE_URL: 'https://app.example', APPROVAL_SECRET: 'approval-secret-423' })) Deno.env.set(k, v);
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)) : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const reply = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
const mail = [], keys = new Map();
let day = null;    // how the next save of the day it went ends: 'refused', 'lost' (done, no answer), 'late' (done, 504)
let lost = null;   // how the next write of the outbox answers, though it is done: 0 = never
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'resend.test') {
    const key = new Headers(init.headers).get('Idempotency-Key');
    if (key && keys.has(key)) return reply(200, { id: keys.get(key) });
    mail.push({ ...JSON.parse(String(init.body)), key }); if (key) keys.set(key, `em_${mail.length}`);
    return reply(200, { id: `em_${mail.length}` });
  }
  if (u.hostname === 'api.stripe.com') return u.pathname.endsWith('/prices') ? reply(200, { id: 'price_1' }) : reply(200, { id: 'plink_1', url: 'https://pay.example/1' });
  if (u.pathname === '/rest/v1/rpc/rate_hit') return reply(200, true);
  if (day && method === 'PATCH' && /"first_sent_at"/.test(String(init.body))) {
    const how = day; day = null;
    if (how !== 'refused') await pg(url, init);
    if (how === 'lost') throw new TypeError('connection closed before the answer');
    return reply(how === 'late' ? 504 : 503, { message: 'upstream' });
  }
  if (lost !== null && method === 'POST' && u.pathname === '/rest/v1/email_outbox') { const how = lost; lost = null; await pg(url, init); if (how) return reply(how, { message: 'upstream timed out' }); throw new TypeError('connection closed before the answer'); }
  return await pg(url, init);
};
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`), S = await import(`${P}/routes/sales.ts`), O = await import(`${P}/lib/email_outbox.ts`);
const id = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = id('a'), CLIENT = id('b'), DEAL = id('c'), PERSON = id('d'), INV = id('e');
const NOW = '2026-11-28T18:00:00.000Z';   // 10 in the morning in Burbank, three days before it is due
let restore = pinClock(NOW);
const moveTo = (t) => { restore(); restore = pinClock(t); };
const owner = { kind: 'client', userId: id('7'), email: 'owner@studio.example', role: 'owner' };
function world(byItself) {
  moveTo(NOW); mail.length = 0; keys.clear(); lost = day = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }], clients: [{ id: CLIENT, name: 'Pine Studio', email: 'owner@studio.example' }],
    presence_identity: [{ site_id: SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }], presence_locations: [{ id: id('9'), site_id: SITE, timezone: 'America/Los_Angeles' }], presence_settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2 }],
    presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: 'Maple & Rye', client_id: null, merged_into: null, deleted_at: null }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: 'won', contact_id: PERSON, expected_value_cents: 200000, converted_client_id: null, converted_site_id: null, source_submission_id: null, retainer: null, deleted_at: null }],
    presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 32, title: 'Part 2 of 4', description: 'Part 2 of 4 — Website build', amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', due_date: byItself ? '2026-12-01' : null, plan_id: id('8'), plan_part: 2, plan_parts: 4, send_on_due: byItself, stripe_url: null, stripe_payment_link: null, first_sent_at: null, link_gen: 0, link_amount_cents: null, processing_since: null, reminders_off: false, recurring_id: null, recurring_on: null, deleted_at: null, created_at: '2026-10-01T17:00:00.000Z', updated_at: '2026-10-01T17:00:00.000Z' }],
    presence_deal_events: [], presence_plan_notices: [], presence_proposals: [], presence_contracts: [], presence_recurring_invoices: [], email_outbox: [], suppressed_emails: [], presence_media: [], presence_publishes: [],
  });
}
const inv = () => db.tables.presence_invoices[0], box = () => db.tables.email_outbox;
const sentLines = () => db.tables.presence_deal_events.filter((e) => e.kind === 'invoice_sent').length;
const told = () => db.tables.presence_plan_notices.filter((n) => n.status === 'active').map((n) => n.headline);
const seen = () => ({ mails: mail.length, first: inv().first_sent_at, lines: sentLines(), box: box().map((r) => r.status), told: told() });
const run = () => quiet(() => LC.runInvoiceReminders(20, Date.now()));
const press = async () => { const r = await quiet(() => S.handleSalesInvoiceSend(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), { ...db.tables.presence_sites[0] }, owner, INV, {})); return { code: r.status, ...(await r.json()) }; };

// ═══ A. a payment part that goes by itself ═══
for (const how of [0, 504, 500]) {
  const name = how || 'never came';
  world(true); lost = how; await run();
  ok(`A (${name}): one email, at once`, mail.length === 1 && String(mail[0].to) === 'jordan@client.example' && mail[0].key === O.outboxKey(INV), seen());
  ok(`A (${name}): …and written down: the day on the invoice, the line on the deal, the outbox’s tick`, inv().first_sent_at?.slice(0, 16) === NOW.slice(0, 16) && sentLines() === 1 && box().length === 1 && box()[0].status === 'sent', seen());
  moveTo('2026-11-28T18:16:00.000Z'); await quiet(() => O.runEmailOutbox()); await run();
  ok(`A (${name}): …a quarter of an hour later nothing more goes, and nobody is told anything`, mail.length === 1 && sentLines() === 1 && !told().length, seen());
}
// ═══ B. Send pressed ═══
{
  world(false); lost = 0;
  const r = await press();
  ok('B: Send says it was emailed, with the line on the deal', r.code === 200 && r.emailed === true && !r.already_sent && mail.length === 1 && sentLines() === 1 && !!inv().first_sent_at, { r, ...seen() });
}
// ═══ C and D. a row that isn't this call's own ═══
for (const [name, at] of [['C: another run wrote it a second ago', '2026-11-28T17:59:59.000Z'], ['D: it went an hour ago', '2026-11-28T17:00:00.000Z']]) for (const answer of ['heard', 'lost']) {
  world(true);
  box().push({ id: INV, kind: 'money', to_email: 'jordan@client.example', subject: 'Part 2 of 4', site_id: SITE, payload: name[0] === 'C' ? { to: ['jordan@client.example'] } : null, status: name[0] === 'C' ? 'queued' : 'sent', tries: 1, next_try_at: '2026-11-28T18:15:00.000Z', created_at: at });
  if (answer === 'lost') lost = 0;
  const result = {};
  const went = await quiet(() => O.sendKept('money', { from: 'x', to: ['jordan@client.example'], subject: 'Part 2 of 4', html: '<p>x</p>' }, { to: 'jordan@client.example', subject: 'Part 2 of 4', siteId: SITE, about: { invoice_id: INV, status: 'open' }, once: INV, result }));
  ok(`${name} (the write’s answer ${answer}): nothing goes from here, and it says when that was`, went === true && !mail.length && Date.parse(result.before) === Date.parse(at), { went, result, mails: mail.length });
}
// ═══ E. the day it went ═══
for (const how of ['refused', 'lost', 'late']) {
  world(true); day = how; await run();
  ok(`E: the save of the day it went was ${how}: written down all the same, with its line`, mail.length === 1 && inv().first_sent_at?.slice(0, 16) === NOW.slice(0, 16) && sentLines() === 1, seen());
  moveTo('2026-11-28T19:00:00.000Z'); await run();
  ok(`E: …and no "Coming up" an hour after the invoice (${how})`, mail.length === 1, mail.map((m) => m.subject));
}
restore();
const bad = results.filter((x) => !x).length;
console.log(bad ? `\nFAILED: ${bad} of ${results.length}` : `\nAll ${results.length} passed`);
if (bad) Deno.exit(1);
