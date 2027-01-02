// ── A monthly invoice and whoever its deal is with (sales items 423 and 417) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/recurring_who_423_test.mjs
//
// The day's send read the deal and the contact, and took a read that failed for the answer "none". One refused read of the deal
// ended the schedule for good, with nobody told and nothing in its history: the client was never billed again. One refused read of
// the contact paused it with "There's no client email on this deal". Start and Resume said "Add the client's email" the same way.
// And it still went by itself to somebody the studio had taken off its contact list, when its reminders no longer do.
//   A  one read of the deal or the contact refused, or never answered, or one of the round's own: the date stays, and the next run sends it, once
//   B  the deal was really removed: the schedule ends, as it did
//   C  somebody taken off the contact list: it pauses, says why with both ways on, and goes on once they are back
//   D  there really is no email: it pauses and says so, as it did
//   E  Start and Resume: a read that failed is said as one, and nothing changes; Resume on a deal in Recently deleted is refused
//   F  the pause was saved and only its answer was lost: the studio is still told; one that wasn't saved is tried again
//   G  the question before somebody is taken off the list says what stops
//   H  Stop, Pause, Skip or Change pressed after the round read its list, and before that schedule's turn: the press counts
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], email_outbox: [['id']], presence_invoices: [{ cols: ['recurring_id', 'recurring_on'], where: (r) => !!r.recurring_id }] } });
for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_key', RESEND_API_URL: 'https://resend.test/emails', SITE_URL: 'https://app.example', APPROVAL_SECRET: 'approval-secret-423', STRIPE_SECRET: 'sk_test_made_up' })) Deno.env.set(k, v);
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)) : ''}`); };
const reply = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
const mail = [];
let hurt = null;   // { table, how, left }: the next reads of that table go wrong
let pressed = null;   // what a press on another server does to the schedule just after the round read its list
let pauseSave = null;   // how the next save of a pause ends: 'lost' (done, no answer), 'late' (done, 504), 'refused'
let resendDown = false;   // the email service takes nothing
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'resend.test' && resendDown) return reply(503, { name: 'internal_server_error' });
  if (u.hostname === 'resend.test') { mail.push(JSON.parse(String(init.body))); return reply(200, { id: `em_${mail.length}` }); }
  if (u.hostname === 'api.stripe.com') return u.pathname.endsWith('/prices') ? reply(200, { id: 'price_1' }) : reply(200, { id: 'plink_1', url: 'https://pay.example/1' });
  if (u.pathname === '/rest/v1/rpc/rate_hit') return reply(200, true);
  if (pauseSave && method === 'PATCH' && u.pathname === '/rest/v1/presence_recurring_invoices' && /"paused"/.test(String(init.body))) {
    const how = pauseSave; pauseSave = null;
    if (how !== 'refused') await pg(url, init);
    if (how === 'lost') throw new TypeError('connection closed before the answer');
    return reply(how === 'late' ? 504 : 503, { message: 'upstream' });
  }
  if (hurt && method === 'GET' && u.pathname === `/rest/v1/${hurt.table}` && hurt.left > 0) { hurt.left--; if (hurt.how === 'no answer') throw new TypeError('connection closed'); return reply(503, { message: 'upstream' }); }
  const got = await pg(url, init);
  if (pressed && method === 'GET' && u.pathname === '/rest/v1/presence_recurring_invoices' && /next_on=lte/.test(u.search)) { const p = pressed; pressed = null; Object.assign(db.tables.presence_recurring_invoices[0], p); }
  return got;
};
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const RI = await import('../../supabase/functions/presence/routes/recurring_invoices.ts');
const { pauseWords } = await import('../../supabase/functions/presence/lib/recurring_invoices.ts');

const id = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = id('a'), CLIENT = id('b'), DEAL = id('c'), PERSON = id('d'), REC = id('f');
const NOW = '2026-12-03T17:30:00.000Z';   // 9:30 in the morning in Burbank, the day it goes
let restore = pinClock(NOW);
const moveTo = (t) => { restore(); restore = pinClock(t); };
const me = { kind: 'client', userId: id('7'), email: 'owner@studio.example', role: 'client' };
function world(o = {}) {
  moveTo(NOW); mail.length = 0; hurt = pauseSave = pressed = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }], clients: [{ id: CLIENT, name: 'Pine Studio', email: 'owner@studio.example' }],
    presence_identity: [{ site_id: SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }], presence_locations: [{ id: id('9'), site_id: SITE, timezone: 'America/Los_Angeles' }], presence_settings: [{ site_id: SITE }],
    presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: '', client_id: null, merged_into: null, deleted_at: null, ...o.person }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'New website', stage: 'won', contact_id: PERSON, expected_value_cents: 15000, converted_client_id: null, converted_site_id: null, source_submission_id: null, retainer: null, deleted_at: null, ...o.deal }],
    presence_recurring_invoices: o.none ? [] : [{ id: REC, site_id: SITE, deal_id: DEAL, title: 'Website care', amount_cents: 15000, currency: 'usd', every: 'month', anchor_day: 3, next_on: '2026-12-03', due_days: 14, times: null, sent_count: 0, status: 'active', paused_reason: '', resumed_at: null, taxed: false, deleted_at: null, created_at: '2026-11-20T17:00:00.000Z', updated_at: '2026-11-20T17:00:00.000Z', ...o.schedule }],
    presence_invoices: [], presence_plan_notices: [], presence_deal_events: [], email_outbox: [], suppressed_emails: [], presence_media: [], presence_publishes: [],
  });
}
const run = () => quiet(() => RI.runRecurringInvoices());
const schedule = () => db.tables.presence_recurring_invoices[0];
const told = () => db.tables.presence_plan_notices.filter((n) => n.status === 'active' && n.kind === 'deal_followup');
const press = async (what, body = {}) => { const site = { ...db.tables.presence_sites[0] }, req = new Request('https://fn.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const r = await quiet(() => (what === 'start' ? RI.handleRecurringStart(req, site, me, DEAL, {}) : RI.handleRecurringAction(req, site, me, REC, what, {}))); return { code: r.status, ...(await r.json()) }; };
const START = { title: 'Website care', amount_cents: 15000, every: 'month', first_on: '2026-12-03' };

// sales item 631: started while the email service is down: the first one waits, and the answer says so
for (const down of [true, false]) {
  world({ none: true }); resendDown = down;
  const r = await press('start', START), sent = r.data?.sent; resendDown = false;
  ok(down ? 'Start while the email service is down: the answer says the first email waits' : '…and when it went, it doesn’t', sent?.result === 'sent' && sent.emailed === true && (down ? sent.waiting === true && mail.length === 0 : !('waiting' in sent) && mail.length === 1), { sent, mails: mail.length });
}

// ═══ A. a read that failed is not an answer ═══
for (const [table, name] of [['presence_deals', 'the deal'], ['presence_contacts', 'the contact']]) for (const how of ['refused', 'no answer']) {
  world(); hurt = { table, how, left: 1 };
  const first = await run(), after = { ...schedule() };
  ok(`A: one read of ${name} ${how}: the schedule stays as it was, and the job hears of it`, after.status === 'active' && after.next_on === '2026-12-03' && !after.paused_reason && first.failed === 1, { first, after: [after.status, after.next_on, after.paused_reason] });
  ok(`A: …and the studio reads nothing that isn’t so (${name}, ${how})`, told().length === 0 && !db.tables.presence_deal_events.length, told());
  moveTo('2026-12-03T17:45:00.000Z');
  const second = await run();
  ok(`A: …the next run sends it, once (${name}, ${how})`, second.sent === 1 && mail.length === 1 && schedule().next_on === '2027-01-03', { second, mails: mail.length, next: schedule().next_on });
}
// the round's own reads: a failed one was taken for "nothing to send" (the list), "nobody to tell" (the websites) or Pacific time
for (const [table, name] of [['presence_recurring_invoices', 'the list'], ['presence_sites', 'the websites'], ['presence_locations', 'the time zones']]) {
  world(); hurt = { table, how: 'refused', left: 1 };
  const first = await run(), n = mail.length;
  ok(`A: ${name} couldn’t be read: the job hears of it, and nothing goes yet`, first.failed === 1 && n === 0 && schedule().next_on === '2026-12-03', { first, n });
  moveTo('2026-12-03T17:45:00.000Z'); const second = await run();
  ok(`A: …the next run sends it, once (${name})`, second.sent === 1 && mail.length === 1 && schedule().next_on === '2027-01-03', { second, mails: mail.length });
}
// ═══ B. the deal was really removed ═══
{
  world({ deal: { deleted_at: '2026-12-01T17:00:00.000Z' } });
  await run();
  ok('B: the deal was removed: the schedule ends and nothing goes', schedule().status === 'stopped' && schedule().next_on === null && !mail.length, [schedule().status, mail.length]);
}
// ═══ C. somebody taken off the contact list ═══
{
  world({ person: { deleted_at: '2026-12-01T17:00:00.000Z' } });
  await run();
  ok('C: they were taken off the contact list: nothing goes by itself', !mail.length && !db.tables.presence_invoices.length, mail.map((m) => m.subject));
  ok('C: …it pauses, and the studio is told why, with both ways on', schedule().status === 'paused' && schedule().paused_reason === 'removed' && told().length === 1 && /off your contact list/.test(told()[0].body) && /bring them back and resume it on the deal: Recently deleted keeps them until December 31\./.test(told()[0].body) && /Or stop it there\.$/.test(told()[0].body), [schedule().status, schedule().paused_reason, told().map((n) => n.body)]);
  ok('C: …the deal’s page and its history say the same', pauseWords('removed') === 'they’re off your contact list' && ['crm.html', 'pipeline.html'].every((p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url)).includes("r==='removed'?'they’re off your contact list'")));
  const no = await press('resume');
  ok('C: Resume says it too, and changes nothing', no.code === 422 && /Jordan Ellis is off your contact list/.test(no.message) && /First bring them back and then resume it: Recently deleted keeps them until December 31\.$/.test(no.message) && schedule().status === 'paused', no);
  db.tables.presence_contacts[0].deleted_at = null;
  const yes = await press('resume');
  ok('C: …they are back: it goes on, and its line comes down', yes.code === 200 && schedule().status === 'active' && !told().length, [yes, told()]);
  moveTo('2026-12-03T18:00:00.000Z'); await run();
  ok('C: …and today’s goes, once', mail.length === 1 && String(mail[0].to) === 'jordan@client.example', mail.map((m) => m.subject));
}
// three days ahead: never "Goes out Dec 3" about one that won't
{
  world({ person: { deleted_at: '2026-11-29T17:00:00.000Z' } }); moveTo('2026-12-01T18:00:00.000Z');
  await run();
  ok('C: …and three days before, nothing says it goes out', !db.tables.presence_plan_notices.length, db.tables.presence_plan_notices.map((n) => n.headline));
}
// ═══ C2. taken off, or back, after the line three days ahead (sales item 494) ═══
{
  const ahead = () => db.tables.presence_plan_notices.filter((n) => n.kind === 'invoice_upcoming' && n.status === 'active'), them = () => db.tables.presence_contacts[0];
  world(); moveTo('2026-12-01T18:00:00.000Z'); await run();
  ok('C2: three days ahead: “Goes out Dec 3”', ahead().length === 1 && /^Goes out Dec 3: Website care/.test(ahead()[0].headline), ahead());
  them().deleted_at = '2026-12-01T19:00:00.000Z'; moveTo('2026-12-01T20:00:00.000Z'); await run();
  ok('C2: taken off the contact list the same day: the same line says it won’t go out, why, and the way back', ahead().length === 1 && ahead()[0].headline === 'Won’t go out Dec 3: Website care — December 2026 to Jordan Ellis ($150.00)' && ahead()[0].body === 'Jordan Ellis is off your contact list, so it will pause instead. If it should go, bring them back and it goes out as planned: Recently deleted keeps them until December 31.', ahead());
  await run(); await run();
  ok('C2: …said one time, however many runs come by', db.tables.presence_plan_notices.length === 1);
  const was = JSON.stringify(ahead());
  for (const table of ['presence_deals', 'presence_contacts']) for (const how of ['refused', 'no answer']) { them().deleted_at = null; hurt = { table, how, left: 1 }; await run(); ok(`C2: …they are back, and that can’t be read (${table}, ${how}): the line waits as it is`, JSON.stringify(ahead()) === was, ahead()); }
  await run();
  ok('C2: …the next run says “Goes out Dec 3” again', ahead().length === 1 && /^Goes out Dec 3/.test(ahead()[0].headline) && /sends itself/.test(ahead()[0].body), ahead());
  ahead()[0].status = 'dismissed'; them().deleted_at = '2026-12-02T01:00:00.000Z'; moveTo('2026-12-02T18:00:00.000Z'); await run();
  ok('C2: put away, it stays away', !ahead().length && db.tables.presence_plan_notices.length === 1);
  them().deleted_at = null; db.tables.presence_plan_notices[0].status = 'active'; moveTo('2026-12-03T17:30:00.000Z'); await run();
  ok('C2: …and on the day it goes out once, and the line comes down', mail.length === 1 && !ahead().length, [mail.length, ahead()]);
}
{
  // on the list again under a new record since: they wrote, or somebody added them. The deal keeps the old one
  world({ person: { deleted_at: '2026-12-01T17:00:00.000Z' } });
  db.tables.presence_contacts.push({ ...db.tables.presence_contacts[0], id: '43230000-0000-4000-8000-0000000000aa', deleted_at: null });
  await run();
  ok('C: on the list again under a new record, it goes out on its day', mail.length === 1 && schedule().status === 'active' && !told().length, [mail.length, schedule().status, schedule().paused_reason]);
}
// ═══ D. there really is no email ═══
{
  world({ person: { email: '' } });
  await run();
  ok('D: no email on the contact: it pauses and says so, as before', schedule().status === 'paused' && schedule().paused_reason === 'no_email' && /no client email/.test(told()[0]?.body || ''), [schedule().paused_reason, told()]);
}
// ═══ E. Start and Resume ═══
for (const [table, name] of [['presence_deals', 'the deal'], ['presence_contacts', 'the contact']]) {
  world({ none: true }); hurt = { table, how: 'refused', left: 1 };
  const a = await press('start', START);
  ok(`E: Start, and ${name} can’t be read: said so, and nothing was started`, a.code === 502 && !/Add the client|no longer here/.test(a.message) && !db.tables.presence_recurring_invoices.length, a);
  const b = await press('start', START);
  ok(`E: …pressed again, it starts and the first one goes (${name})`, b.code === 201 && b.data?.sent?.result === 'sent' && mail.length === 1, b);
  world({ schedule: { status: 'paused', paused_reason: 'manual', next_on: '2027-01-03' } }); hurt = { table, how: 'refused', left: 1 };
  const c = await press('resume');
  ok(`E: Resume, and ${name} can’t be read: said so, and it stays paused`, c.code === 502 && !/Add the client|no longer here/.test(c.message) && schedule().status === 'paused', c);
}
{
  world({ deal: { deleted_at: '2026-12-01T17:00:00.000Z' }, schedule: { status: 'paused', paused_reason: 'manual', next_on: '2027-01-03' } });
  const f = await press('resume');
  ok('E: Resume from an older page, and the deal is in Recently deleted: said so, and it stays as it was, so it comes back with the deal', f.code === 404 && f.message === 'That deal is no longer here.' && schedule().status === 'paused' && schedule().next_on === '2027-01-03', { f, now: [schedule().status, schedule().next_on] });
  world({ none: true, person: { email: '' } });
  const d = await press('start', START);
  ok('E: Start with no email on the contact: asked for, as before', d.code === 422 && d.error === 'no_email', d);
}
// ═══ F. the pause itself ═══
for (const how of ['lost', 'late']) {
  world({ person: { email: '' } }); pauseSave = how;
  const r = await run();
  ok(`F: the pause was saved and its answer was ${how}: the studio is told all the same, once`, schedule().status === 'paused' && r.paused === 1 && told().length === 1 && /no client email/.test(told()[0].body) && db.tables.presence_deal_events.length === 1, { r, told: told().length, history: db.tables.presence_deal_events.length });
}
{
  world({ person: { email: '' } }); pauseSave = 'refused';
  const r = await run();
  ok('F: it couldn’t be saved: the job hears of it, and nothing is said yet', r.failed === 1 && schedule().status === 'active' && !told().length, { r, told: told().length });
  moveTo('2026-12-03T17:45:00.000Z'); const again = await run();
  ok('F: …the next run pauses it and says so', again.paused === 1 && schedule().status === 'paused' && told().length === 1, again);
}
// ═══ G. the question before somebody is taken off ═══
{
  const { summarizeAttachments, attachmentWarning } = await import('../../supabase/functions/presence/crm/contact_links.ts');
  const asks = (counts) => attachmentWarning('Jordan Ellis', summarizeAttachments(counts));
  ok('G: taking somebody with a deal off the list says that reminders stop and a monthly invoice pauses', /nothing is deleted with them\. Reminders about their invoices and papers stop, and a monthly invoice pauses\.$/.test(asks({ deals: 1, won_deals: 1, open_invoices: 1 })), asks({ deals: 1, won_deals: 1, open_invoices: 1 }));
  ok('G: …and somebody with only a booking or a review reads as before', /nothing is deleted with them\.$/.test(asks({ appointments: 2, reviews: 1 })), asks({ appointments: 2, reviews: 1 }));
}
// ═══ H. pressed after the round read its list ═══
{
  for (const [name, p] of [['Stop', { status: 'stopped', next_on: null }], ['Pause', { status: 'paused', paused_reason: 'manual' }], ['Skip', { next_on: '2027-01-03' }]]) {
    world(); pressed = p;
    const r = await run();
    ok(`H: ${name}, pressed a moment before its turn: no invoice is made and nothing goes`, !mail.length && !db.tables.presence_invoices.length && r.sent === 0 && r.failed === 0 && Object.entries(p).every(([k, v]) => schedule()[k] === v), { r, mails: mail.map((m) => m.subject), invoices: db.tables.presence_invoices.length });
  }
  world(); pressed = { amount_cents: 20000 };
  await run();
  ok('H: Change, pressed a moment before its turn: it goes for the new amount', mail.length === 1 && /\$200\.00/.test(mail[0].subject) && db.tables.presence_invoices[0]?.amount_cents === 20000, [mail.map((m) => m.subject), db.tables.presence_invoices[0]?.amount_cents]);
}
restore();
const bad = results.filter((x) => !x).length;
console.log(bad ? `\nFAILED: ${bad} of ${results.length}` : `\nAll ${results.length} passed`);
if (bad) Deno.exit(1);
