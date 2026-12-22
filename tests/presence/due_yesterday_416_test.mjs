// ── Sales item 416: the due day's reminder says the day it is ─────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/due_yesterday_416_test.mjs
//
// No reminder goes on the day an invoice went out. So for one sent on the day it was due, the due
// day's reminder went the next morning, and still said "is due today". The same when reminders were
// switched on a few days late, or a pay link was made late. After the due day it says when the
// invoice was due ("was due yesterday", "was due on December 18"), the studio's own words for "On the
// day it's due" stay out of it, and the ledger's line says it went after that day.
// The day is the studio's own. The email service and the database are stand-ins; every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ notNull: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-416');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mails = [];
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') { mails.push(JSON.parse(String(init.body || '{}'))); return jres(200, { id: `em_${mails.length}` }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  return pg(url, init);
};

let restore = pinClock('2026-12-18T18:00:00Z');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('c'), CONTACT = uuid('d'), INV = uuid('e');
const invoice = (over = {}) => ({ id: INV, site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 21, title: 'Website build', description: 'Website build', amount_cents: 120000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/first', stripe_payment_link_id: 'plink_first', processing_since: null, paid_at: null, payment_for: null, link_gen: 0, first_sent_at: '2026-12-18T20:00:00Z', due_date: '2026-12-18', lines: null, client_says_paid: null, late_fee_cents: 0, late_fee_waived_at: null, deleted_at: null, created_at: '2026-12-18T19:00:00Z', ...over });
/** One studio, one deal, one invoice; the sweep at `at`. */
async function run(at, { inv = {}, settings = {}, tz = 'America/Los_Angeles', keep = false } = {}) {
  restore(); restore = pinClock(at);
  mails.length = 0;
  if (!keep) db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: 'won', contact_id: CONTACT, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: SITE, timezone: tz }],
    presence_settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2, ...settings }],
    presence_invoices: [invoice(inv)],
    presence_deal_events: [], presence_plan_notices: [], email_outbox: [], suppressed_emails: [], stripe_payments: [], clients: [], presence_media: [],
  });
  await quiet(() => LC.runInvoiceReminders(20, Date.parse(at)));
  const m = mails[0];
  return { n: mails.length, subject: m?.subject || '', text: String(m?.html || '').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&rsquo;|&#39;/g, '’').replace(/\s+/g, ' ') };
}
const line = (slot) => db.tables.presence_plan_notices.find((x) => x.period === `invremind:${INV}:${slot}`);

// ═══ sent on its due day, reminded the next morning ═══
{
  const day = await run('2026-12-19T01:00:00Z');   // 5 pm on the 18th in Burbank, the 19th in UTC: it went out today
  ok('nothing goes on the day it was sent', day.n === 0, JSON.stringify(day));
  const m = await run('2026-12-19T18:00:00Z');     // 10 am on the 19th
  ok('sent on its due day, the reminder goes the next morning', m.n === 1, String(m.n));
  ok('it never says "due today" the day after', m.n === 1 && !/due today/i.test(m.subject + ' ' + m.text), m.subject + ' | ' + m.text.slice(0, 260));
  ok('it says the invoice was due yesterday, in the subject and in the email', /was due yesterday/i.test(m.subject) && /the invoice for \$1,200\.00 was due yesterday\./.test(m.text), m.subject + ' | ' + m.text.slice(0, 260));
  ok('with the name and the amount in the subject, and no dash', m.subject.includes('Website build') && m.subject.includes('$1,200.00') && !/[—–]/.test(m.subject), m.subject);
  ok('the ledger’s line is the due day’s, once, and doesn’t say it went on the due date', !!line('due') && !/on the due date/.test(line('due').body) && /after the due date/.test(line('due').body), JSON.stringify(line('due')));
  const again = await run('2026-12-19T19:00:00Z', { keep: true });
  ok('an hour later it doesn’t go again', again.n === 0, String(again.n));
  const next = await run('2026-12-20T18:00:00Z', { keep: true });
  ok('the overdue one goes on its own day, as before', next.n === 1 && /is still open/.test(next.text), next.subject);
}

// ═══ reminders switched on days after the due date ═══
{
  const m = await run('2026-12-22T18:00:00Z', { inv: { first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z' }, settings: { invoice_remind_after_days: 14 } });
  ok('four days after the due date it names the day', m.n === 1 && /was due on December 18\./.test(m.text) && /was due on December 18/i.test(m.subject) && !/today|yesterday/i.test(m.subject + m.text), m.subject + ' | ' + m.text.slice(0, 260));
  const y = await run('2027-01-02T18:00:00Z', { inv: { due_date: '2026-12-30', first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z' }, settings: { invoice_remind_after_days: 14 } });
  ok('across the new year too', y.n === 1 && /was due on December 30\./.test(y.text), y.text.slice(0, 260));
  const d = await run('2026-12-19T18:00:00Z', { inv: { purpose: 'deposit', title: 'Deposit' } });
  ok('a deposit is called a deposit', d.n === 1 && /the deposit for \$1,200\.00 was due yesterday\./.test(d.text), d.text.slice(0, 260));
}

// ═══ the due day itself is as it was, on the studio's own day ═══
{
  const early = { first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z' };
  const m = await run('2026-12-18T18:00:00Z', { inv: early });
  ok('on the due day it says "due today"', m.n === 1 && /^Due today/.test(m.subject) && /is due today\./.test(m.text) && /on the due date/.test(line('due')?.body || ''), m.subject);
  const evening = await run('2026-12-19T01:00:00Z', { inv: early });
  ok('on the evening of the due day in Burbank, the 19th in UTC, it is still today', evening.n === 1 && /is due today\./.test(evening.text), evening.text.slice(0, 200));
  const nz = await run('2026-12-18T21:00:00Z', { inv: early, tz: 'Pacific/Auckland' });
  ok('at the same time it is the 19th in Auckland, and it says yesterday', nz.n === 1 && /was due yesterday\./.test(nz.text), nz.text.slice(0, 200));
}

// ═══ the studio's own words for the day it's due ═══
{
  const own = { invoice_reminder_due_message: 'It’s due today, thank you so much!' };
  const early = { first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z' };
  const m = await run('2026-12-18T18:00:00Z', { inv: early, settings: own });
  ok('on the due day the studio’s own words go', m.n === 1 && /It’s due today, thank you so much!/.test(m.text), m.text.slice(0, 200));
  const late = await run('2026-12-19T18:00:00Z', { settings: own });
  ok('the day after, ours go: theirs are about the day it’s due', late.n === 1 && !/thank you so much/.test(late.text) && /was due yesterday\./.test(late.text), late.text.slice(0, 200));
}

// ═══ no due date: no day is named, as before ═══
{
  const m = await run('2026-12-22T18:00:00Z', { inv: { due_date: null, first_sent_at: '2026-12-14T18:00:00Z', created_at: '2026-12-14T18:00:00Z' } });
  ok('an invoice with no due date still says "we sent last week"', m.n === 1 && /we sent last week is still open/.test(m.text) && !/\bdue\b/i.test(m.subject + m.text.split('Pay ')[0]), m.subject + ' | ' + m.text.slice(0, 200));
}

restore();
const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED: ' + results.filter((r) => !r.p).map((r) => r.n).join(' | ')); Deno.exit(1); }
