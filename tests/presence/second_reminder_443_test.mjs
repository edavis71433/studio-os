// ── Sales items 443 and 444: the email about a message nobody has marked as answered ──
//   deno run --allow-read --allow-env --allow-net tests/presence/second_reminder_443_test.mjs
//
// A message left on a website that nobody marks as answered is asked about twice at most: a day after it
// came, and once more a few days later, in words of its own that say how long it has been.
//   443: the second is counted from the first, never from the calendar. The week it was counted in turned for
//        every message at once (Wednesdays, 4 PM Pacific), so one told about on a Wednesday was told about
//        again within hours, both times "about a day ago".
//   444: the link in the email names the client's website too, so the studio's Inbox can open the message
//        (the page's own half is in tests/e2e/inbox-lead-link-444.spec.ts), and the bell's line opens it again.
// Every check runs the real sweep on the pretend database, with the clock held. Everybody here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
const OWNER = '33333333-3333-4333-8333-333333333333';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: OWNER, email: 'owner@studio.example' } }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const fake = globalThis.fetch, mail = [];
let lost = '';   // one read that gets no answer, by a part of its address
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('https://api.resend.com/emails')) { mail.push({ ...JSON.parse(String(init.body)), at: new Date().toISOString() }); return new Response('{"id":"m"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (lost && String(url).includes(lost)) return new Response('{"message":"upstream"}', { status: 503, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};
const P = '../../supabase/functions/presence';
const L = await import(`${P}/commerce/lifecycle.ts`);
const Rule = await import(`${P}/lib/commercial.ts`);
const N = await import(`${P}/lib/notice.ts`);
const Com = await import(`${P}/routes/commercial.ts`);
const W = await import(`${P}/routes/workspace.ts`);
const { forgetClientSites } = await import(`${P}/lib/sender.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 700)); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
let undo = null;
const clock = (at) => { if (undo) undo(); undo = pinClock(at); };
const pt = (s) => `${s}:00-08:00`;   // a moment in Burbank, in winter
const later = (iso, hours) => new Date(Date.parse(iso) + hours * 3_600_000).toISOString();

const STUDIO = { site: '11111111-1111-4111-8111-111111111111', client: '22222222-2222-4222-8222-222222222222' };
const OAK = { site: '11111111-1111-4111-8111-111111111112', client: '22222222-2222-4222-8222-222222222223' };
const AG = '44444444-4444-4444-8444-444444444444';
const id = (n) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;
const message = (n, at, over = {}) => ({ id: id(n), site_id: OAK.site, form_kind: 'contact', name: 'Priya Nair', email: 'priya@example.com', phone: '', message: 'Do you cater for thirty?', source_page: '/', status: 'new', spam: false, created_at: new Date(at).toISOString(), fields: {}, ...over });
function seed(messages, notices = []) {
  forgetClientSites(); mail.length = 0; db.fail.clear(); db.failMethod.clear();
  db.reset({
    presence_agency_members: [{ id: '55555555-5555-4555-8555-555555555555', agency_id: AG, email: 'owner@studio.example', role: 'owner', status: 'active', user_id: OWNER }],
    presence_agencies: [{ id: AG, name: 'Larkspur Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_agency_clients: [{ site_id: OAK.site, agency_id: AG, status: 'active' }],
    presence_sites: [{ id: STUDIO.site, client_id: STUDIO.client, custom_domain: 'studio.example', status: 'live', edition: 'presence' }, { id: OAK.site, client_id: OAK.client, custom_domain: 'oak.example', status: 'live', edition: 'presence' }],
    clients: [{ id: STUDIO.client, name: 'Larkspur Studio', email: 'owner@studio.example' }, { id: OAK.client, name: 'Oak Street Bakery', email: 'rosa@oak.example' }],
    presence_identity: [{ site_id: STUDIO.site, business_name: 'Larkspur Studio', email: 'owner@studio.example' }, { site_id: OAK.site, business_name: 'Oak Street Bakery', email: 'rosa@oak.example' }],
    presence_service_links: [], presence_settings: [], presence_deal_events: [], presence_contacts: [], presence_deals: [], presence_projects: [],
    presence_form_submissions: messages, presence_plan_notices: notices,
  });
}
const reminders = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'lead_followup' && String(n.period).startsWith('lead:'));
// the database dates a new row by the clock of the day; the pretend one counts its own, so a new reminder is dated here
const sweep = async () => { const before = new Set(reminders()); await quiet(() => L.runLeadFollowups(20)); for (const n of reminders()) if (!before.has(n)) n.created_at = new Date().toISOString(); };
const words = (m) => String(m.html).replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const agoIn = (m) => (words(m).match(/about (?:a day|\d+ days) ago/) || [''])[0];

// ═══ 1 · one message, day by day ═══
{
  // written on a Monday at 12:21 PM; the week the second one was counted in turns on Wednesday at 4 PM
  seed([message(1, pt('2026-12-21T12:21'))]);
  const said = [];
  for (const at of ['12-22T12:15', '12-22T12:30', '12-22T12:45', '12-23T12:30', '12-23T15:45', '12-23T16:00', '12-24T09:00', '12-25T12:15', '12-25T12:30', '12-25T12:45', '12-26T12:30', '12-27T12:30', '12-28T12:15', '12-28T12:30', '12-30T16:00', '12-31T12:30']) {
    clock(pt(`2026-${at}`)); await sweep();
    said.push([at, mail.length]);
  }
  eq('443: a message is asked about a day after it came, and once more three days after that', said.filter(([, n], i) => n !== (i ? said[i - 1][1] : 0)).map(([at]) => at), ['12-22T12:30', '12-25T12:30']);
  eq('443: …which is two emails in all', mail.length, 2);
  eq('443: the second says how long it has been', mail.map(agoIn), ['about a day ago', 'about 4 days ago']);
  ok('443: …and is not the first one again', mail.length === 2 && mail[0].subject !== mail[1].subject && / still /.test(mail[1].subject) && words(mail[1]).includes('still isn’t marked as answered in your Inbox'), JSON.stringify(mail.map((m) => m.subject)));
  ok('443: both name who wrote, and how to stop it', mail.every((m) => /Priya Nair/.test(words(m)) && /press I’ve dealt with it/.test(words(m))));
  eq('443: both go to the business’s own address', [...new Set(mail.map((m) => String(m.to)))], ['rosa@oak.example']);
  // the bell keeps one line for it, the newer, whose words don't go stale while it waits
  clock(pt('2026-12-26T09:00'));
  const lines = reminders();
  ok('443: what the bell keeps says no day, so it is still true when it is read later', lines.length === 2 && lines.every((n) => !/ago/.test(n.body) && /Priya Nair/.test(n.body)), JSON.stringify(lines.map((n) => n.body)));
}

// ═══ 2 · whenever it was written ═══
{
  // a message every seven hours for a week, and the sweep once an hour for sixteen days
  const from = pt('2026-12-20T05:00'), many = Array.from({ length: 24 }, (_, i) => message(100 + i, later(from, i * 7), { name: `Visitor ${i + 1}`, email: `v${i + 1}@example.com` }));
  seed(many);
  for (let h = 0; h <= 16 * 24; h++) { clock(later(from, h)); await sweep(); }
  const told = many.map((m) => mail.filter((x) => words(x).includes(`${m.name} reached out`)).map((x) => (Date.parse(x.at) - Date.parse(m.created_at)) / 3_600_000));
  ok('443: whatever the day and hour a message came, it is asked about twice, never more', told.every((t) => t.length === 2), JSON.stringify(told));
  ok('443: …first a day after it came', told.every((t) => t[0] >= 24 && t[0] < 26), JSON.stringify(told));
  ok('443: …then three days after that, before it is a week old', told.every((t) => t[1] - t[0] >= 72 && t[1] - t[0] < 74 && t[1] < 168), JSON.stringify(told));
}

// ═══ 3 · answered, or asked about before ═══
{
  seed([message(1, pt('2026-12-21T12:21')), message(2, pt('2026-12-21T12:21'), { name: 'Gus Vale', email: 'gus@example.com' })]);
  clock(pt('2026-12-22T13:00')); await sweep();
  eq('443: two messages, one reminder each', mail.length, 2);
  // Priya is phoned and marked as dealt with
  const st = await quiet(() => Com.handleFormStatus(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ status: 'replied' }) }), { id: OAK.site, client_id: OAK.client }, id(1), {}));
  clock(pt('2026-12-25T13:00')); await sweep();
  ok('443: one marked as dealt with is not asked about again; the other is', st.status === 200 && mail.length === 3 && /Gus Vale/.test(words(mail[2])), JSON.stringify(mail.map((m) => m.subject)));
  // …and marking the other one takes both of its lines out of the bell
  await quiet(() => Com.handleFormStatus(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ status: 'replied' }) }), { id: OAK.site, client_id: OAK.client }, id(2), {}));
  ok('443: marking it takes every line about it out of the bell', reminders().length === 3 && reminders().every((n) => n.status === 'dismissed'), JSON.stringify(reminders().map((n) => [n.period, n.status])));
}
{
  // told about under the key it had before: that counts, and the second still comes, three days on
  const old = (n, at, period) => ({ id: id(900 + n), site_id: OAK.site, client_id: OAK.client, kind: 'lead_followup', period, status: 'active', headline: 'A message is waiting for a reply', body: '', created_at: new Date(at).toISOString() });
  const week = N.noticeWeekBucket(Date.parse(pt('2026-12-22T12:30')));
  seed([message(1, pt('2026-12-21T12:21')), message(2, pt('2026-12-21T12:21'), { name: 'Gus Vale', email: 'gus@example.com' })],
    [old(1, pt('2026-12-22T12:30'), `lead:${id(1)}:${week}`), old(2, pt('2026-12-22T12:30'), `lead:${id(2)}:${week}`), old(3, pt('2026-12-23T16:00'), `lead:${id(2)}:${N.noticeWeekBucket(Date.parse(pt('2026-12-23T16:00')))}`)]);
  clock(pt('2026-12-24T12:30')); await sweep();
  eq('443: a reminder sent before this change counts as the first', mail.length, 0);
  clock(pt('2026-12-25T12:30')); await sweep(); clock(pt('2026-12-26T18:00')); await sweep();
  ok('443: …the second is counted from it, and one already asked about twice is left alone', mail.length === 1 && /Priya Nair/.test(words(mail[0])) && agoIn(mail[0]) === 'about 4 days ago', JSON.stringify(mail.map((m) => [m.subject, m.at])));
}
{
  // the automatic follow-ups to the visitor keep their notes on the same shelf: they are not reminders to the owner
  seed([message(1, pt('2026-12-21T12:21'))], [{ id: id(901), site_id: OAK.site, client_id: OAK.client, kind: 'lead_followup', period: `enqfollow:${id(1)}:1`, status: 'dismissed', headline: 'x', body: '', created_at: new Date(pt('2026-12-22T09:00')).toISOString() }]);
  clock(pt('2026-12-22T13:00')); await sweep();
  eq('443: a follow-up sent to the visitor is not counted as a reminder to the owner', mail.length, 1);
}

// ═══ 4 · when something goes wrong ═══
{
  seed([message(1, pt('2026-12-21T12:21'))]);
  clock(pt('2026-12-22T13:00'));
  db.failMethod.set('presence_plan_notices', 'GET');
  await sweep();
  ok('443: when what was sent can’t be read, nobody is asked on a guess', mail.length === 0 && reminders().length === 0);
  db.failMethod.clear();
  await Promise.all([sweep(), sweep()]);
  eq('443: two sweeps at the same moment send one email', mail.length, 1);
}
{
  // the first one late, because nothing ran for days: it says so, and no second follows after a week
  seed([message(1, pt('2026-12-21T12:21'))]);
  clock(pt('2026-12-26T18:00')); await sweep();
  eq('443: a first reminder that comes late says how long it has really been', mail.map(agoIn), ['about 5 days ago']);
  for (const d of ['12-27T18:00', '12-28T18:00', '12-29T18:00', '12-30T18:00']) { clock(pt(`2026-${d}`)); await sweep(); }
  eq('443: …and nothing more comes once the message is a week old', mail.length, 1);
}

// ═══ 5 · the rule by itself ═══
{
  const lead = (h, over = {}) => ({ status: 'new', spam: false, created_at: later('2026-12-26T12:00:00Z', -h), ...over }), now = '2026-12-26T12:00:00Z', h = (n) => later(now, -n);
  const step = Rule.leadFollowupStep || (() => 'no such rule');
  eq('443: the first is due from a day old to a week old', [23, 24, 100, 168, 169].map((n) => step(lead(n), [], now)), [null, 1, 1, 1, null]);
  eq('443: the second is due three days after the first', [1, 24, 71, 72, 90].map((n) => step(lead(120), [h(n)], now)), [null, null, null, 2, 2]);
  eq('443: there is no third', step(lead(160), [h(136), h(64)], now), null);
  eq('443: one that was answered, or is spam, is never due', [step(lead(100, { status: 'read' }), [], now), step(lead(100, { status: 'replied' }), [h(76)], now), step(lead(100, { spam: true }), [], now)], [null, null, null]);
  eq('443: a reminder whose time can’t be read still counts as sent', step(lead(100), [''], now), null);
}

// ═══ 6 · where the email and the bell lead ═══
{
  seed([message(1, pt('2026-12-21T12:21')), message(2, pt('2026-12-21T12:21'), { site_id: STUDIO.site, name: 'Hana Ito', email: 'hana@example.com', form_kind: 'quote' })]);
  clock(pt('2026-12-22T13:00')); await sweep();
  const href = (who) => (String(mail.find((m) => words(m).includes(who))?.html).match(/href="([^"]*inbox\.html[^"]*)"/) || ['', ''])[1].replace(/^https?:\/\/[^/]+/, '');
  eq('444: the email about a message on a client’s website names that website beside the message', href('Priya Nair'), `/inbox.html#enquiries?sel=lead:${id(1)}&amp;site=${OAK.site}`);
  eq('444: one on the studio’s own website needs no more than the message', href('Hana Ito'), `/inbox.html#enquiries?sel=lead:${id(2)}`);
  // whose website it is can't be told just now: naming it does no harm, and without it the studio's Inbox said it isn't there
  seed([message(1, pt('2026-12-21T12:21'))]); lost = `presence_agency_clients?site_id=eq.${OAK.site}&status=eq.active&select=site_id&limit=1`;
  await quiet(sweep); lost = '';
  eq('444: …named too when whether it is a client’s can’t be read', href('Priya Nair'), `/inbox.html#enquiries?sel=lead:${id(1)}&amp;site=${OAK.site}`);
  seed([message(1, pt('2026-12-21T12:21')), message(2, pt('2026-12-21T12:21'), { site_id: STUDIO.site, name: 'Hana Ito', email: 'hana@example.com', form_kind: 'quote' })]); await sweep();
  ok('444: a quote request is called one, both times', /^A quote request is waiting/.test(String(mail.find((m) => /Hana Ito/.test(words(m)))?.subject)) && (Rule.leadFollowupCopy('quote', 'Hana Ito', true).subject || '').startsWith('A quote request is still waiting'));
  // the bell's line opens the message, whatever key its reminder has
  const week = N.noticeWeekBucket(Date.now());
  eq('444: the bell’s line about a message opens that message', reminders().map((n) => W.noticeHrefFor(n)).sort(), [id(1), id(2)].map((x) => `/inbox.html#enquiries?sel=lead:${x}`));
  eq('444: …also one sent before this change', W.noticeHrefFor({ kind: 'lead_followup', period: `lead:${id(1)}:${week}` }), `/inbox.html#enquiries?sel=lead:${id(1)}`);
  eq('444: what names no message still opens the list', ['', null, 'lead:', 'lead:a b', '2026-W42', `lead:${id(1)}:x:y`].map((p) => W.noticeHrefFor({ kind: 'lead_followup', period: p })), Array(6).fill('/inbox.html#enquiries'));
}
{
  // two messages, one of them asked about already: the bell's own "new enquiry" line is about the other one
  seed([message(1, pt('2026-12-21T12:21'), { site_id: STUDIO.site }), message(2, pt('2026-12-22T11:00'), { site_id: STUDIO.site, name: 'Gus Vale', email: 'gus@example.com' })]);
  clock(pt('2026-12-22T13:00')); await sweep();
  const feed = await quiet(async () => (await (await W.handlePortalFeed('jwt-owner', { id: STUDIO.site, client_id: STUDIO.client, status: 'live', edition: 'presence', custom_domain: 'studio.example' }, { kind: 'client', userId: OWNER, email: 'owner@studio.example', jwt: 'jwt-owner', requestId: 't' }, {})).json()).data);
  const line = (feed?.notices || []).find((n) => n.id === 'new-enquiries');
  ok('444: with one message asked about and one just in, the bell names the new one', line?.headline === 'New enquiry from Gus Vale' && line?.href === `/inbox.html#enquiries?sel=lead:${id(2)}`, JSON.stringify((feed?.notices || []).map((n) => [n.kind, n.headline, n.href])));
}

if (undo) undo();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
