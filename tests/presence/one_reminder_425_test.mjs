// ── Sales item 425: one reminder a day, whoever sends it, and the studio's own day ────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/one_reminder_425_test.mjs
//
// Remind now at 8:50 and the automatic reminder at 9:20 both went: the same words, half an hour
// apart. A reminder by hand stands for the automatic one of that day now: it takes that one's own
// line in the ledger, so only one of the two can go, also in the very same second.
// And a day was read in London: from 4 PM in Burbank an invoice sent on its due day was taken for
// sent tomorrow, so its first reminder came a day late, and a deal whose next step was planned for
// today counted as quiet. The email service and the database are stand-ins; every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ notNull: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key'); Deno.env.set('RESEND_API_URL', 'https://resend.test/emails'); Deno.env.set('SITE_URL', 'https://app.example'); Deno.env.set('APPROVAL_SECRET', 'approval-secret-425');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)) : ''}`); };
// two at once each silence the console: the last to finish gives it back
let deep = 0; const said3 = [console.error, console.warn, console.log];
const quiet = async (fn) => { deep++; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { if (!--deep) [console.error, console.warn, console.log] = said3; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let mails = [], refuse = 0, blind = null;
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') { if (refuse) return jres(refuse, { name: 'validation_error', message: 'Invalid `to` field.' }); mails.push(JSON.parse(String(init.body || '{}'))); return jres(200, { id: `em_${mails.length}` }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  if (blind && blind(decodeURIComponent(String(u)), init)) return jres(503, { message: 'no answer' });
  return pg(url, init);
};
let restore = pinClock('2026-12-19T03:30:00Z');   // 7:30 PM there: the hours below are meant as they stand, so the evening run (clock.mjs) moves none
const at = (iso) => { restore(); restore = pinClock(iso); };
const [LC, C] = await Promise.all([import('../../supabase/functions/presence/commerce/lifecycle.ts'), import('../../supabase/functions/presence/routes/invoice_changes.ts')]);

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('c'), CONTACT = uuid('d'), INV = uuid('e');
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: uuid('f'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
// sent on Dec 1, due on Dec 18; reminders at 7 days before, on the day, and 3 days after
const seed = ({ inv = {}, settings = {}, tz = 'America/Los_Angeles', email = 'jordan@client.example' } = {}) => { mails = []; refuse = 0; blind = null; db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: 'won', contact_id: CONTACT, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
  presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Jordan Ellis', email, phone: '', company: 'Maple & Rye', deleted_at: null }],
  presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }], presence_locations: [{ site_id: SITE, timezone: tz }],
  presence_settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 3, ...settings }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 21, title: 'Website build', description: 'Website build', amount_cents: 120000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/first', stripe_payment_link_id: 'plink_1', link_gen: 0, first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z', due_date: '2026-12-18', processing_since: null, payment_for: null, deleted_at: null, late_fee_cents: 0, lines: null, client_says_paid: null, late_fee_waived_at: null, ...inv }],
  presence_deal_events: [], presence_plan_notices: [], email_outbox: [], suppressed_emails: [], stripe_payments: [], clients: [], presence_media: [] }); };
const sweep = () => quiet(() => LC.runInvoiceReminders(20, Date.now()));
const press = (q = '') => quiet(() => C.handleInvoiceRemindNow(new Request(`https://fn.test/sales/invoices/${INV}/remind${q}`, { method: 'POST', body: '{}' }), site, owner, INV, {})).then(async (r) => ({ status: r.status, body: await r.json() }));
const lines = () => db.tables.presence_plan_notices.map((n) => `${n.period.replace(`invremind:${INV}:`, '')} ${n.status}`);
const subjects = () => mails.map((m) => m.subject);
// the stand-in's rows say November; these were written now
const stamp = () => { for (const n of db.tables.presence_plan_notices) if (Date.parse(n.created_at) < Date.parse('2026-11-30')) n.created_at = new Date().toISOString(); };
const pressAt = async (iso, q) => { at(iso); const r = await press(q); stamp(); return r; }, sweepAt = async (iso) => { at(iso); await sweep(); stamp(); };

try {
  // ═══ by hand first, the automatic one half an hour later ═══
  for (const [what, day, over, settings] of [['a week before', '2026-12-11', {}, {}], ['on the due day', '2026-12-18', {}, {}], ['three days late', '2026-12-21', {}, {}]]) {
    seed({ inv: over, settings }); const r = await pressAt(`${day}T16:50:00Z`); await sweepAt(`${day}T17:20:00Z`);
    ok(`${what}: Remind now at 8:50, the hourly job at 9:20: one email`, r.status === 200 && mails.length === 1, [r, subjects(), lines()]);
    const next = new Date(Date.parse(`${day}T17:20:00Z`) + 86_400_000).toISOString(); await sweepAt(next);
    ok('…and not the same one again the next morning', mails.length === 1, [subjects(), lines()]);
  }
  seed(); await pressAt('2026-12-18T16:50:00Z'); await sweepAt('2026-12-21T17:20:00Z');
  ok('…the next one goes on its own day', mails.length === 2 && /gentle reminder/i.test(mails[1].subject), [subjects(), lines()]);
  seed({ settings: { invoice_overdue_repeat: true } }); await sweepAt('2026-12-21T17:20:00Z'); await pressAt('2026-12-28T16:50:00Z'); await sweepAt('2026-12-28T17:20:00Z');
  ok('the second reminder a week later: by hand at 8:50, so the job sends none at 9:20', mails.length === 2, [subjects(), lines()]);
  await sweepAt('2027-01-04T17:20:00Z');
  ok('…and it was the last', mails.length === 2, [subjects(), lines()]);

  // the studio still sees that it is late
  seed(); await pressAt('2026-12-21T16:50:00Z');
  const late = db.tables.presence_plan_notices[0];
  ok('three days late, by hand: the studio’s "Still unpaid" line comes up as it would have, and says it was by hand', db.tables.presence_plan_notices.length === 1 && late.status === 'active' && late.headline === 'Still unpaid — Website build ($1,200.00)' && /by hand/.test(late.body) && !/automatic reminder and the last/.test(late.body), db.tables.presence_plan_notices);
  seed({ settings: { invoice_reminders: false } }); await pressAt('2026-12-21T16:50:00Z');
  ok('…but not for a studio with the reminders off', db.tables.presence_plan_notices.every((n) => n.status === 'dismissed'), lines());
  db.tables.presence_settings[0].invoice_reminders = true; await sweepAt('2026-12-21T18:20:00Z');
  ok('…and switched on an hour later, the job sends no second one that day', mails.length === 1, [subjects(), lines()]);

  // ═══ the automatic one first ═══
  seed(); await sweepAt('2026-12-18T17:20:00Z'); let r = await pressAt('2026-12-18T17:40:00Z');
  ok('the job at 9:20, Remind now at 9:40: refused, and it says why', mails.length === 1 && r.status === 409 && r.body.error === 'already_today' && /already went to them today/.test(r.body.message), [r, subjects()]);
  r = await pressAt('2026-12-19T17:40:00Z');
  ok('…the next day Remind now goes', mails.length === 2 && r.status === 200, [r, subjects()]);
  r = await pressAt('2026-12-19T19:40:00Z');
  ok('…and a second one that day is refused', mails.length === 2 && r.status === 409, [r, subjects()]);

  // ═══ in the very same second ═══
  for (const [who, both] of [['the press first', () => [press(), sweep()]], ['the job first', () => [sweep(), press()]], ['two presses and the job', () => [press(), sweep(), press()]], ['two jobs and a press', () => [sweep(), sweep(), press()]]]) {
    seed(); at('2026-12-18T17:20:00Z'); const got = await Promise.all(both()); stamp(); const said = got.filter((x) => x && x.status);
    ok(`in the very same second (${who}): one email`, mails.length === 1 && said.every((x) => x.status === 200 || x.body.error === 'already_today') && said.filter((x) => x.status === 200).length <= 1, [subjects(), said, lines()]);
    await sweepAt('2026-12-18T18:20:00Z');
    ok('…and nothing more that day', mails.length === 1, [subjects(), lines()]);
  }

  // ═══ a reminder that didn't go leaves the day as it was ═══
  seed(); refuse = 422; r = await pressAt('2026-12-18T16:50:00Z'); refuse = 0;
  ok('Remind now is refused by the email service: it says so, and nothing stays in the ledger', r.status === 502 && mails.length === 0 && db.tables.presence_plan_notices.length === 0, [r, lines()]);
  await sweepAt('2026-12-18T17:20:00Z');
  ok('…so the automatic one still goes', mails.length === 1, subjects());
  seed({ email: '' }); await sweepAt('2026-12-21T17:20:00Z'); db.tables.presence_contacts[0].email = 'jordan@client.example'; r = await pressAt('2026-12-21T19:00:00Z');
  ok('the job found no email for them and said so; it is added, and Remind now goes the same day', mails.length === 1 && r.status === 200, [r, lines()]);
  ok('…and the studio’s line no longer says there is no email', /by hand/.test(db.tables.presence_plan_notices.find((n) => n.period.endsWith(':after')).body), db.tables.presence_plan_notices);
  seed(); blind = (u, i) => (i.method || 'GET') === 'GET' && u.includes('/presence_plan_notices'); r = await pressAt('2026-12-18T16:50:00Z'); blind = null;
  ok('when we can’t read what they were already sent, nothing goes and it says so', mails.length === 0 && r.status === 502 && r.body.error === 'read_failed' && /nothing was sent/i.test(r.body.message), r);

  seed(); blind = (u, i) => (i.method || 'GET') === 'GET' && u.includes('/presence_settings'); r = await pressAt('2026-12-18T16:50:00Z'); blind = null;
  ok('…the same when its settings can’t be read: which reminder this stands for isn’t known', mails.length === 0 && r.status === 502 && r.body.error === 'read_failed', r);
  seed(); blind = (u, i) => i.method === 'POST' && u.includes('/presence_plan_notices'); r = await pressAt('2026-12-18T16:50:00Z'); blind = null;
  ok('…and when it can’t be written down, nothing goes, and it doesn’t say one went today', mails.length === 0 && r.status === 502 && r.body.error === 'write_failed' && /nothing was sent/.test(r.body.message), r);

  // the job couldn't send, and told the studio; the studio sends it by hand
  seed(); refuse = 422; await sweepAt('2026-12-18T17:20:00Z'); refuse = 0; const told = lines().join(); r = await pressAt('2026-12-18T17:40:00Z');
  ok('the job’s reminder didn’t go and the studio was told; Remind now goes, and that line comes down', told === 'due:failed active' && r.status === 200 && mails.length === 1 && lines().join() === 'due:failed dismissed,due dismissed', [told, r, lines()]);
  await sweepAt('2026-12-18T18:20:00Z');
  ok('…and the job doesn’t try it again', mails.length === 1, [subjects(), lines()]);

  // a deposit that waited for its agreement: its week counts from the signing, for both
  const K = uuid('9');
  seed({ inv: { purpose: 'deposit', due_date: null, mint_key: `agreement-deposit:${K}` } }); db.tables.presence_contracts = [{ id: K, site_id: SITE, deal_id: DEAL, status: 'signed', signed_at: '2026-12-11T18:00:00Z', created_at: '2026-12-01T17:00:00Z', deleted_at: null }];
  r = await pressAt('2026-12-18T16:50:00Z'); await sweepAt('2026-12-18T17:20:00Z'); const both = mails.length; await sweepAt('2026-12-19T17:20:00Z');
  ok('a deposit a week after they signed: by hand at 8:50, so nothing at 9:20 or the next morning', r.status === 200 && both === 1 && mails.length === 1 && lines().join() === 'due dismissed', [r, subjects(), lines()]);

  // ═══ the studio's own day ═══
  seed(); r = await pressAt('2026-12-19T01:00:00Z', '?today=2026-12-19');
  ok('Remind now at 5 PM on the due day says "due today", though the page says tomorrow’s date', r.status === 200 && r.body.data.slot === 'due' && /^Due today/.test(mails[0].subject), [r, subjects()]);
  r = await pressAt('2026-12-19T17:00:00Z', '?today=2026-12-19');
  ok('…and the next morning it can be pressed again', r.status === 200 && mails.length === 2, [r, subjects()]);
  const sentAt = (iso) => ({ first_sent_at: iso, created_at: iso });
  seed({ inv: sentAt('2026-12-19T01:00:00Z') }); await sweepAt('2026-12-19T17:20:00Z');
  ok('sent at 5 PM in Burbank on its due day: the next morning it says it was due yesterday', mails.length === 1 && /^Was due yesterday/.test(mails[0].subject), [subjects(), lines()]);
  seed({ inv: { ...sentAt('2026-12-19T01:00:00Z'), due_date: null } }); await sweepAt('2026-12-24T17:20:00Z'); const thursday = mails.length; await sweepAt('2026-12-25T17:20:00Z');
  ok('sent at 5 PM on a Friday with no due date: nothing on Thursday, and its first nudge on Friday, a week after', thursday === 0 && mails.length === 1, [thursday, subjects(), lines()]);
  // Auckland is 13 hours ahead of London in December: 8 AM on Dec 18 there is 7 PM on Dec 17 in London
  seed({ tz: 'Pacific/Auckland', inv: sentAt('2026-12-17T19:00:00Z') }); await sweepAt('2026-12-17T21:20:00Z');
  ok('sent at 8 AM in Auckland on its due day: no reminder at 10:20 the same day', mails.length === 0, subjects());
  await sweepAt('2026-12-18T21:20:00Z');
  ok('…the next morning there, one', mails.length === 1 && /^Was due yesterday/.test(mails[0].subject), subjects());

  // ═══ a deal with a next step planned for today isn't quiet ═══
  const deal = (next) => ({ id: DEAL, site_id: SITE, title: 'New site for Maple & Rye', stage: 'proposal', contact_id: CONTACT, converted_client_id: null, assigned_to: null, next_step_at: next, updated_at: '2026-12-10T18:00:00Z', created_at: '2026-11-01T00:00:00Z', deleted_at: null });
  const nudge = async (iso, next, tz) => { seed({ tz, settings: { deal_nudges: true, deal_nudge_days: 3, invoice_reminders: false } }); db.tables.presence_deals = [deal(next)]; at(iso); await quiet(() => LC.runDealNudges ? LC.runDealNudges() : LC.runDealFollowups()); return db.tables.presence_plan_notices.filter((n) => n.period.startsWith(`deal:${DEAL}`)).length; };
  ok('its next step is today: no nudge at 5 PM in Burbank, when it is tomorrow in London', await nudge('2026-12-19T01:00:00Z', '2026-12-18') === 0);
  ok('…the next morning, when that day has passed, there is one', await nudge('2026-12-19T17:00:00Z', '2026-12-18') === 1);
  ok('…and in Auckland a step planned for yesterday is past at 9 AM', await nudge('2026-12-18T20:00:00Z', '2026-12-18', 'Pacific/Auckland') === 1);
} finally { restore(); }
const good = results.filter((r) => r.p).length;
console.log(`One reminder a day, on the studio's own day (sales item 425): ${good} passed, ${results.length - good} failed`);
if (good !== results.length) Deno.exit(1);
