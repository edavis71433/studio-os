// ── Sales item 422: a message that may have gone says so, and never goes twice ────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/may_have_gone_422_test.mjs
//
// When the email service took a message and only its answer was lost, three places said that nothing
// went and asked for another press, which sent it again: Remind now on an invoice, Remind on
// Documents, and a reply from the Inbox. Each says now that it may have gone, keeps that on the
// record, and goes under a key of its own: the email service remembers a key for a day and never
// sends the same email twice under it. The service here does the same. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ notNull: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key'); Deno.env.set('RESEND_API_URL', 'https://resend.test/emails'); Deno.env.set('SITE_URL', 'https://app.example'); Deno.env.set('APPROVAL_SECRET', 'approval-secret-422');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)) : ''}`); };
let deep = 0; const loud = [console.error, console.warn, console.log];
const quiet = async (fn) => { deep++; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { if (!--deep) [console.error, console.warn, console.log] = loud; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// the email service: `took` false when a message never reached it; `silent` when its answer never comes; `status` for one that says no
let mode = {}, got = [], keys = new Map();
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') {
    const key = new Headers(init.headers).get('Idempotency-Key') || '', body = String(init.body || '{}'), had = key && keys.get(key);
    if (had && had !== body && !mode.silent) return jres(409, { name: 'invalid_idempotent_request', message: 'This idempotency key was used with a different payload' });
    if (mode.took !== false && !had) { got.push({ ...JSON.parse(body), key }); if (key) keys.set(key, body); }
    if (mode.silent) throw new DOMException('Signal timed out.', 'TimeoutError');
    return mode.status ? jres(mode.status, { name: 'error', message: 'No.' }) : jres(200, { id: `em_${got.length}` });
  }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  return pg(url, init);
};
let restore = pinClock('2026-12-19T03:30:00Z');   // 7:30 PM there, so the evening run (clock.mjs) moves none of the hours below
const at = (iso) => { restore(); restore = pinClock(iso); };
const P = '../../supabase/functions/presence';
const [LC, IC, DL, CM, DA, NY] = await Promise.all(['commerce/lifecycle.ts', 'routes/invoice_changes.ts', 'routes/documents_list.ts', 'routes/commercial.ts', 'crm/deal_activity.ts', 'agency/needs_you.ts'].map((f) => import(`${P}/${f}`)));

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('c'), CONTACT = uuid('d'), INV = uuid('e'), DOC = uuid('1'), LEAD = uuid('2');
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: uuid('f'), email: 'owner@studio.example', role: 'owner', jwt: 'jwt', requestId: 't' };
const seed = (iso = '2026-12-18T17:00:00Z') => { at(iso); mode = {}; got = []; keys = new Map(); db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT }], presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }], presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
  presence_settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 3 }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: 'contract', contact_id: CONTACT, source_submission_id: LEAD, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
  presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 21, title: 'Website build', description: 'Website build', amount_cents: 120000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/first', stripe_payment_link_id: 'plink_1', link_gen: 0, first_sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z', due_date: '2026-12-18', processing_since: null, payment_for: null, deleted_at: null, late_fee_cents: 0, lines: null, client_says_paid: null, late_fee_waived_at: null }],
  presence_contracts: [{ id: DOC, site_id: SITE, deal_id: DEAL, title: 'Service agreement', status: 'sent', sent_at: '2026-12-14T18:00:00Z', first_viewed_at: null, signed_at: null, created_at: '2026-12-14T17:00:00Z', reminded_at: null, remind_count: 0, deleted_at: null }],
  presence_form_submissions: [{ id: LEAD, site_id: SITE, form_kind: 'contact', name: 'Lena Ortiz', email: 'lena@visitor.example', phone: '', message: 'Do you do logos?', status: 'new', spam: false, fields: {}, created_at: '2026-12-18T10:00:00Z' }],
  presence_proposals: [], presence_estimates: [], presence_deal_events: [], presence_plan_notices: [], email_outbox: [], suppressed_emails: [], stripe_payments: [], clients: [], presence_media: [] }); };
const T = (t) => db.tables[t] || [], ask = (path, body = {}) => new Request(`https://fn.test${path}`, { method: 'POST', body: JSON.stringify(body) });
const says = async (p) => { const r = await quiet(() => p); return { status: r.status, ...(await r.json()) }; };
// the pretend database dates a new line by a clock of its own, in November: it gets the moment it was written
const stamp = () => { for (const n of [...T('presence_plan_notices'), ...T('presence_deal_events')]) if (Date.parse(n.created_at) < Date.parse('2026-11-30')) n.created_at = new Date().toISOString(); };
const invoice = async () => { const r = await says(IC.handleInvoiceRemindNow(ask(`/sales/invoices/${INV}/remind`), site, owner, INV, {})); stamp(); return r; };
const agreement = () => says(DL.handleDocumentRemind(ask('/sales/documents/remind', { kind: 'contract', id: DOC }), site, owner, {}));
const reply = (body = 'Yes, we do. When can we talk?') => says(CM.handleFormReply(ask(`/forms/inbox/${LEAD}/reply`, { body }), 'jwt', site, owner, LEAD, {}));
const sweep = async () => { await quiet(() => LC.runInvoiceReminders(20, Date.now())); stamp(); };
const history = () => T('presence_deal_events').map((e) => (e.kind === 'invoice_reminded' ? DA.describeSystemEvent(e) : DA.dealChangeLine(e.detail)));
const replies = () => CM.leadReplies(T('presence_form_submissions')[0].fields), notices = () => T('presence_plan_notices').map((n) => `${n.period.replace(`invremind:${INV}:`, '')} ${n.status} ${n.body}`);
const LOST = [['the service took it and its answer never came', { silent: true }], ...[500, 502, 503, 504].map((status) => [`the service took it and answered ${status}`, { status }])], NEVER = [['it never got there, and nobody could say so', { silent: true, took: false }], ['a 503 that didn’t take it', { status: 503, took: false }]];
const honest = (r) => r.error === 'may_have_gone' && /may have gone/.test(r.message) && !/didn’t go|nothing (went|was sent|changed)|couldn’t be sent|couldn’t send/i.test(r.message);

try {
  // ═══ Remind now on an invoice ═══
  for (const [what, m] of [...LOST, ...NEVER]) {
    seed(); mode = m; const first = await invoice(); mode = {}; const line = history().join(), then = await invoice();
    ok(`invoice, ${what}: it says it may have gone, and so does the deal’s history`, honest(first) && /may have gone/.test(line), [first, line, notices()]);
    ok('…pressed again: one email in all, and now it says it went, once, in the history too', got.length === 1 && then.status === 200 && then.data?.sent === true && !notices().join().includes('May have gone') && history().join('|') === 'Reminder sent by hand — $1,200', [then, got.length, notices(), history()]);
    const third = await invoice(); await sweep();
    ok('…a third press and the hourly job send nothing more that day', got.length === 1 && third.error === 'already_today', [third, got.length]);
  }
  seed(); mode = { silent: true }; await invoice(); await invoice(); mode = {};
  ok('invoice, no answer twice: one email, and one line in the history', got.length === 1 && history().length === 1, [got.length, history()]);
  await sweep();
  ok('…and the hourly job leaves it alone', got.length === 1, notices());
  seed(); mode = { silent: true }; await invoice(); mode = {};
  const both = await Promise.all([invoice(), invoice()]);
  ok('…and pressed twice at the same moment after that: one email, one line in the history', got.length === 1 && both.every((x) => x.status === 200) && history().join('|') === 'Reminder sent by hand — $1,200', [both, got.length, history()]);
  seed(); mode = { silent: true }; await invoice(); mode = { status: 429, took: false }; let r = await invoice(); mode = {};
  ok('…a second press the service turns away for now still says that the first may have gone', honest(r) && /May have gone/.test(notices().join()) && history().length === 1 && (await invoice()).status === 200 && got.length === 1, [r, notices(), history()]);
  // a press that stopped in the middle: its line is there, and nobody wrote down what became of it
  const stopped = (ago) => { seed(); T('presence_plan_notices').push({ id: uuid('9'), site_id: SITE, client_id: CLIENT, kind: 'deal_followup', period: `invremind:${INV}:due`, status: 'dismissed', headline: 'Reminder sent — Website build', body: LC.BY_HAND_GOING, created_at: new Date(Date.now() - ago).toISOString(), updated_at: new Date(Date.now() - ago).toISOString() }); };
  stopped(5 * 60_000); r = await invoice();
  ok('a press that stopped in the middle can be pressed again, and goes under the same key', r.status === 200 && got.length === 1 && got[0].key === LC.reminderKey(`invremind:${INV}:due`, 'jordan@client.example') && history().length === 1, [r, got.map((g) => g.key), history()]);
  stopped(10_000); r = await invoice();
  ok('…but one still at work isn’t doubled, and nothing says it went', !got.length && r.error === 'already_today' && /may already have gone/.test(r.message), [r, got.length]);
  seed(); T('presence_plan_notices').push({ id: uuid('9'), site_id: SITE, client_id: CLIENT, kind: 'deal_followup', period: `invremind:${INV}:now:2026-12-18`, status: 'dismissed', headline: 'Reminder sent', body: 'May have gone from Drafts for your OK, press 1.', created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  r = await invoice();
  ok('one from Drafts for your OK that may have gone is left alone: it went under another key', !got.length && r.error === 'already_today' && /may already have gone/.test(r.message), [r, got.length]);
  seed(); mode = { status: 422, took: false }; r = await invoice(); mode = {};
  ok('invoice, refused by the service: it didn’t go, nothing is kept, and it can be pressed again', r.error === 'send_failed' && !notices().length && !history().length && (await invoice()).status === 200 && got.length === 1, [r, notices()]);
  seed(); mode = { status: 422, took: false }; await invoice(); T('presence_contacts')[0].email = 'jordan.ellis@client.example'; mode = {}; r = await invoice();
  ok('…also to an address put right in between', r.status === 200 && got.length === 1 && JSON.stringify(got[0].to).includes('jordan.ellis@'), [r, got]);
  await at('2026-12-19T17:00:00Z'); r = await invoice();
  ok('…and the next day’s is another email', r.status === 200 && got.length === 2 && got[0].key !== got[1].key, [r, got.map((g) => g.key)]);

  // ═══ the hourly job's own reminder ═══
  for (const [what, m] of [...LOST, ...NEVER]) {
    seed('2026-12-18T17:20:00Z'); mode = m; await sweep(); const told = notices().join(); mode = {}; at('2026-12-18T18:20:00Z'); await sweep();
    ok(`the hourly job, ${what}: the studio hears it may have gone, and an hour later there is one email in all`, /may have gone/.test(told) && !/didn’t go out/.test(told) && got.length === 1 && !T('presence_plan_notices').some((n) => n.status === 'active'), [told, got.length, notices()]);
  }
  seed('2026-12-18T17:20:00Z'); mode = { silent: true }; await sweep(); mode = {}; r = await invoice();
  ok('…and Remind now in between makes no second one', got.length === 1 && r.status === 200, [r, got.length]);

  // ═══ Home ═══
  const home = (...lines) => NY.buildNeedsYou({ clients: [], invoices: [{ id: INV, amount_cents: 120000, due_date: '2026-12-18', status: 'open', deal_id: DEAL, deal: 'Maple & Rye' }], reminders: lines.map(([slot, body]) => ({ period: `invremind:${INV}${slot}`, body, at: '2026-12-18T17:00:00Z' })), today: '2026-12-18' }).find((x) => x.kind === 'money');
  let row = home([':due', 'Automatic reminder sent (on the due date).']);
  ok('Home says that a reminder went out today when one did', /^Reminder went out today/.test(row.when) && row.verb === 'Customer details', row);
  for (const body of [LC.BY_HAND_UNSURE, LC.BY_HAND_GOING, 'May have gone from Drafts for your OK, press 1.']) { row = home([':due', body]); ok('…only that it may have gone when nobody can say, and Resend stays', /^A reminder may have gone today/.test(row.when) && row.verb === 'Resend', row); }
  for (const [slot, body] of [[':due:failed', 'Our reminder email to the client didn’t go out.'], [':latefee', 'A late fee was added.'], [':draft:2026-12-18', 'Send it?'], [':after', 'There’s no client email on this deal, so no automatic nudge went out.']]) { row = home([slot, body]); ok(`…and nothing of the kind for ${slot}`, !/eminder/.test(row.when) && row.verb === 'Resend', row); }
  row = home([':due', 'Automatic reminder sent (on the due date).'], [':now:2026-12-18', LC.BY_HAND_UNSURE]);
  ok('…and one that surely went is said as such, whatever became of another', /^Reminder went out today/.test(row.when), row);

  // ═══ Remind on Documents ═══
  for (const [what, m] of LOST) {
    seed(); mode = m; const first = await agreement(); mode = {}; const then = await agreement(), doc = T('presence_contracts')[0];
    ok(`agreement, ${what}: it says it may have gone, counts it, and the history says the same`, honest(first) && first.remind_count === 1 && !!first.next_remind_at && doc.remind_count === 1 && /may have gone/.test(history().join()), [first, doc, history()]);
    ok('…pressed again: nothing more goes', got.length === 1 && then.error === 'too_soon', [then, got.length]);
  }
  seed(); mode = { status: 422, took: false }; r = await agreement(); mode = {};
  ok('agreement, refused: it didn’t go and isn’t used up; pressed again it goes', r.error === 'not_sent' && T('presence_contracts')[0].remind_count === 0 && (await agreement()).status === 200 && got.length === 1, [r, got.length]);
  at('2026-12-26T18:00:00Z'); r = await agreement();
  ok('…and the second, a week later, is another email', r.status === 200 && got.length === 2 && got[0].key !== got[1].key, [r, got.map((g) => g.key)]);

  // ═══ the hourly job's one reminder about a document: a failed one is tried again an hour later, with a fresh link in it ═══
  for (const [what, m, later] of [...LOST, ...NEVER.filter(([, n]) => !n.silent)].map(([w, n]) => [w, n, n]).concat([['the service took it, answered 500, and was well an hour later', { status: 500 }, {}]])) {
    seed(); const papers = async (hour) => { at(`2026-12-18T${17 + hour}:00:00Z`); await quiet(() => LC.runSalesDocReminders(20)); stamp(); };
    mode = m; await papers(0); mode = later; await papers(1); await papers(2); mode = {}; await papers(3);
    const line = T('presence_plan_notices').find((n) => n.period === `remind:${DOC}`)?.headline || '', told = T('presence_plan_notices').find((n) => n.period === `remindfail:${DOC}`)?.headline || '';
    ok(`the hourly reminder about a document, ${what}: one email at most, and it isn’t called unsent when it went`, m.took === false ? got.length === 0 && /didn’t send/.test(told) : got.length === 1 && line === `Reminder ${m.silent || [502, 504].includes(m.status) ? 'may have gone' : 'sent'} — Service agreement` && !told, [got.length, line, told]);
  }
  // ═══ a reply from the Inbox ═══
  for (const [what, m] of [...LOST, ...NEVER]) {
    seed(); mode = m; const first = await reply(); mode = {}; const kept = replies(), status = T('presence_form_submissions')[0].status, then = await reply(), all = replies();
    ok(`reply, ${what}: it says it may have gone, the enquiry keeps it as unsure and still waits`, honest(first) && kept.length === 1 && kept[0].unsure === true && status === 'new', [first, kept, status]);
    ok('…sent again: one email in all, kept once, as sent, and the enquiry is answered', got.length === 1 && then.status === 200 && all.length === 1 && !all[0].unsure && T('presence_form_submissions')[0].status === 'replied' && T('presence_deal_events').length === 1, [then, got.length, all]);
  }
  await reply('Thanks!'); await reply('Thanks!');
  ok('the same words sent twice on purpose are two emails', got.length === 3 && replies().length === 3, [got.length, replies()]);
  seed(); mode = { silent: true }; await reply(); await reply(); mode = {}; r = await reply('Yes, we do. Are you free on Monday?');
  ok('no answer twice: kept once; other words are another message', r.status === 200 && got.length === 2 && replies().map((x) => !!x.unsure).join() === 'true,false', [got.length, replies()]);
  seed(); mode = { silent: true }; await reply(); mode = { status: 429, took: false }; r = await reply(); mode = {};
  ok('…a second press the service turns away for now still says that the first may have gone', honest(r) && replies().length === 1 && replies()[0].unsure === true && (await reply()).status === 200 && got.length === 1, [r, replies()]);
  seed(); mode = { silent: true }; db.failMethod.set('presence_form_submissions', 'PATCH'); r = await reply(); db.failMethod.delete('presence_form_submissions'); mode = {};
  ok('…and when that can’t be kept on the enquiry, the same words still never reach them twice', honest(r) && !replies().length && (await reply()).status === 200 && got.length === 1, [r, replies(), got.length]);
  seed(); mode = { status: 422, took: false }; r = await reply(); mode = {};
  ok('reply, refused: nothing went, nothing is kept, and it can be sent again', r.error === 'not_sent' && !replies().length && (await reply()).status === 200 && got.length === 1, [r, replies()]);

  // ═══ what is downloaded later says the same ═══
  seed(); mode = { silent: true }; await reply('Yes, we do.'); mode = {}; await reply('Are you free on Monday?');
  const kept = T('presence_form_submissions'), UNSURE = '(The email service gave no clear answer, so this one may not have arrived.)';
  const { messageRows } = await import(`${P}/routes/sales_export.ts`), { copyFiles } = await import(`${P}/lib/person_copy.ts`);
  const words = messageRows({ projectMsgs: [], supportMsgs: [], enquiries: kept, projectName: () => '', requestSubject: () => '' }).map((x) => x[3]);
  ok('the studio’s export: the reply that may not have arrived says so, the other is as it was', words.join('|') === `Yes, we do.\n\n${UNSURE}|Are you free on Monday?`, words);
  const none = Object.fromEntries('merged deletedEnquiries bookings reviews sentEmails heldEmails newsletters threads outbox timeline todos deals dealNotes surveys reviewAsks invoices agreements signing'.split(' ').map((k) => [k, []]));
  const files = Object.fromEntries(copyFiles({ ...none, business: 'Test Studio', made: '2026-12-18T17:00:00Z', name: 'Lena Ortiz', email: 'lena@visitor.example', emails: ['lena@visitor.example'], phone: '', contact: null, enquiries: kept, doNotEmail: null, more: false }).map((f) => [f.name, new TextDecoder().decode(f.data)]));
  const rows = files['emails.csv'].split('\r\n').filter((x) => /a reply to their message/.test(x));
  ok('a copy of what is kept about a person: the same, in both of its files', files['messages.csv'].includes(`Yes, we do.\n\n${UNSURE}`) && !files['messages.csv'].includes(`Monday?\n\n${UNSURE}`) && rows.length === 2 && /may not have arrived/i.test(rows[0]) && !/arrived/i.test(rows[1]), [rows, files['messages.csv']]);
} finally { restore(); }
const good = results.filter(Boolean).length;
console.log(`A message that may have gone (sales item 422): ${good} passed, ${results.length - good} failed`);
if (good !== results.length) Deno.exit(1);
