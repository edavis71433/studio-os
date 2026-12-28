// ── Sales item 353 and builder item 738: Send an update reaches the right people, once ──
//   deno run --allow-read --allow-env --allow-net tests/presence/broadcast_resume_738_test.mjs
// 353: the audience was read 5,000 at a time from a database that answers 1,000 at most, so past the
//      first 1,000 people were left out without a word; a big imported list crowded the studio's real
//      contacts out of "All contacts"; a picked list dropped real people past the first 1,000
//      contacts as strangers; an edit to a list removed since answered 200 and kept the old audience.
// 738: an update cut off part way stayed "sending" for good (no send, cancel or edit; the people not
//      reached never got it; it counted against every later day's limit); one waiting for a mailing
//      address was tried every 15 minutes for ever without a word to the owner; Send now mailed up to
//      300 people one after another inside the request.
// The database is the in-memory PostgREST with the real 1,000-row cut; the mail service is a fake.
// Made-up people only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T20:00:00Z', { ticking: true });   // noon in Burbank; the dated rows below are read against this day

Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest({ maxRows: 1000, unique: { presence_broadcast_sends: [['broadcast_id', 'email']], presence_plan_notices: [['client_id', 'kind', 'period']] } });

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const inner = globalThis.fetch;
const mail = [];
let breakClaim = () => '', breakLog = false;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body)); mail.push(String(Array.isArray(b.to) ? b.to[0] : b.to).toLowerCase()); return new Response(JSON.stringify({ id: `e${mail.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/presence_broadcast_sends') && init.method === 'POST') { const how = breakClaim(); if (how === 'times out') throw new DOMException('Signal timed out.', 'TimeoutError'); if (how) return new Response('{}', { status: 500 }); }
  if (breakLog && u.includes('/presence_broadcast_sends') && (init.method || 'GET') !== 'POST') return new Response('{}', { status: 500 });
  if (u.includes('/rest/v1/rpc/')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/broadcast.ts`);
const R = await import(`${P}/routes/broadcasts.ts`);
const M = await import(`${P}/lib/mailing_address.ts`);

const SITE = '73800000-0000-4000-8000-0000000000aa', OWNER = '73800000-0000-4000-8000-0000000000bb';
const BC = '73800000-0000-4000-8000-0000000000c1';
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const pad = (n) => String(n).padStart(12, '0');
const person = (i, over = {}) => ({ id: `73800000-0000-4000-8000-${pad(i)}`, site_id: SITE, email: `person${i}@example.test`, name: `Person ${i}`, deleted_at: null, created_at: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(), came_in: null, client_id: null, ...over });
const base = (over = {}) => ({
  presence_sites: [{ id: SITE, client_id: OWNER }],
  presence_identity: [{ site_id: SITE, business_name: 'Corner Bakery' }],
  presence_settings: [{ site_id: SITE, mailing_address: 'PO Box 100, Testville, CA 90000' }],
  presence_contacts: [], presence_form_submissions: [], presence_service_links: [], clients: [],
  presence_broadcasts: [], presence_broadcast_sends: [], presence_plan_notices: [],
  presence_deals: [], presence_appointments: [], presence_support_requests: [],
  suppressed_emails: [], presence_email_months: [], presence_reserved_json: [], presence_agency_clients: [],
  ...over,
});
const reset = (over) => { db.reset(base(over)); mail.length = 0; M.forgetMailing?.(); };
const req = (method, body) => new Request('https://fn.test/functions/v1/presence/broadcasts/x', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ═══ 353 · the whole audience, past the first 1,000 ═══
{
  reset({ presence_contacts: Array.from({ length: 1500 }, (_, i) => person(i + 1)) });
  const all = await B.allContactsAudience(SITE, { strict: true });
  ok('All contacts: 1,500 contacts are 1,500 people (was the first 1,000)', B.normalizeRecipients(all.rows).length === 1500, String(all.rows.length));
  ok('the audience count says 1,500 too', (await B.audienceCount(SITE, 'contacts', { strict: true })) === 1500);
  // an imported cold list of 1,200 read first, then the studio's 10 real contacts
  reset({ presence_contacts: [...Array.from({ length: 1200 }, (_, i) => person(i + 1, { came_in: 'import' })), ...Array.from({ length: 10 }, (_, i) => person(2000 + i))] });
  const warm = await B.allContactsAudience(SITE, { strict: true });
  const emails = new Set(B.normalizeRecipients(warm.rows).map((r) => r.email));
  ok('a big cold import never crowds out the real contacts: all 10 are in (was: some or none)', Array.from({ length: 10 }, (_, i) => `person${2000 + i}@example.test`).every((e) => emails.has(e)), `${emails.size} in`);
  ok('…and the 1,200 cold ones stay out, counted', warm.left_out === 1200 && emails.size === 10, `${warm.left_out} left out, ${emails.size} in`);
  // a picked list: someone past the first 1,000 contacts is still one of the studio's own people
  reset({ presence_contacts: Array.from({ length: 1300 }, (_, i) => person(i + 1)) });
  const known = await B.knownEmails(SITE);
  ok('a picked list keeps real people past the first 1,000 contacts (they were dropped as strangers)', known.has('person1250@example.test') && known.size >= 1300, String(known.size));
  reset({ presence_form_submissions: Array.from({ length: 1100 }, (_, i) => ({ id: `73800000-0000-4000-8001-${pad(i)}`, site_id: SITE, spam: false, email: `asker${i}@example.test`, name: 'Asker', created_at: new Date(Date.UTC(2026, 5, 1) + i * 1000).toISOString() })) });
  ok('All website enquiries: 1,100 enquiries are 1,100 people', (await B.audienceCount(SITE, 'enquiries', { strict: true })) === 1100);
}

// ═══ 353 · an edit to a list removed since is refused ═══
{
  reset({ presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'draft' }] });
  const r = await quiet(() => R.handleBroadcastUpdate(req('PATCH', { audience: 'list:73800000-0000-4000-8000-00000000ffff' }), site, BC, {}));
  ok('editing to a list that isn’t here answers 422 with the create route’s words (was 200, old audience kept)', r.status === 422 && /isn’t here any more/.test((await r.json()).message || ''), String(r.status));
  ok('…and the draft keeps its audience, untouched', db.tables.presence_broadcasts[0].audience === 'contacts');
}

// ═══ 738 · an update cut off part way is finished, once ═══
{
  const people = Array.from({ length: 8 }, (_, i) => person(i + 1));
  const stuckAt = new Date(Date.now() - 20 * 60_000).toISOString();
  reset({
    presence_contacts: people,
    presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'sending', updated_at: stuckAt, created_at: stuckAt, recipient_count: 8 }],
    // the run that was cut off had reached the first three
    presence_broadcast_sends: people.slice(0, 3).map((p, i) => ({ id: `73800000-0000-4000-8002-${pad(i)}`, broadcast_id: BC, site_id: SITE, email: p.email, status: 'sent' })),
  });
  ok('a stuck update no longer counts against today’s limit for good', (await B.sentInLastDay(SITE, Date.now() + 2 * 86_400_000)) === 0);
  const tick = await quiet(() => B.runScheduledBroadcasts(5));
  const row = db.tables.presence_broadcasts[0];
  ok('the next run picks up an update left "sending" 20 minutes ago (was: nothing ever looked for it)', row.status === 'sent', JSON.stringify({ status: row.status, tick }));
  ok('…the five not reached get it, and the three reached don’t get it twice', mail.length === 5 && people.slice(3).every((p) => mail.includes(p.email)) && !people.slice(0, 3).some((p) => mail.includes(p.email)), JSON.stringify(mail));
  ok('…and its figures are the whole update’s: 8 sent', row.sent_count === 8 && row.recipient_count === 8, JSON.stringify({ sent: row.sent_count, of: row.recipient_count }));
  // a fresh one still "sending" (a run going right now) is left alone
  reset({ presence_contacts: people, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'sending', updated_at: new Date().toISOString() }] });
  await quiet(() => B.runScheduledBroadcasts(5));
  ok('one still going out (moved a minute ago) is left alone', db.tables.presence_broadcasts[0].status === 'sending' && mail.length === 0);
}

// ═══ 738 · a big list goes in runs, and the rest is picked up ═══
{
  const people = Array.from({ length: 6 }, (_, i) => person(i + 1));
  reset({ presence_contacts: people, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'sending', updated_at: new Date().toISOString() }] });
  let sends = 0;
  const run = await quiet(() => B.runClaimedBroadcast({ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts' }, { sendFn: async (to) => { sends++; mail.push(to); if (sends === 2) await new Promise((r) => setTimeout(r, 30)); return true; }, deadlineMs: Date.now() + 15 }));
  const row = db.tables.presence_broadcasts[0];
  ok('a run that reaches its time stops and puts the update back in the queue, due now', run.outcome === 'more' && row.status === 'scheduled' && !!row.scheduled_at && Date.parse(row.scheduled_at) <= Date.now() && mail.length < 6, JSON.stringify({ run, status: row.status, mailed: mail.length }));
  await quiet(() => B.runScheduledBroadcasts(5));
  ok('the next run finishes it: everyone once', db.tables.presence_broadcasts[0].status === 'sent' && mail.length === 6 && new Set(mail).size === 6 && db.tables.presence_broadcasts[0].sent_count === 6, JSON.stringify({ status: db.tables.presence_broadcasts[0].status, mail }));
}

// ═══ 738 · waiting for a mailing address: back to drafts, and the owner is told once ═══
{
  reset({ presence_settings: [{ site_id: SITE, mailing_address: '' }], presence_contacts: [person(1)],
    presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'scheduled', scheduled_at: '2026-11-01T10:00:00Z' }] });
  Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
  const tick = await quiet(() => B.runScheduledBroadcasts(5));
  const row = db.tables.presence_broadcasts[0];
  const told = db.tables.presence_plan_notices.filter((n) => n.kind === 'update_held');
  ok('no mailing address: back to drafts, not tried every 15 minutes for ever', row.status === 'draft' && tick.failures === 0 && mail.length === 0, JSON.stringify({ status: row.status, tick }));
  ok('…and the owner is told why, once', told.length === 1 && /Spring hours/.test(told[0].headline) && /mailing address/.test(told[0].body), JSON.stringify(told));
}

// ═══ 738 · Send now: a list past 50 goes out after the answer, never inside it ═══
{
  const people = Array.from({ length: 60 }, (_, i) => person(i + 1));
  reset({ presence_contacts: people, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'draft' }] });
  const r = await quiet(() => R.handleBroadcastSend(req('POST', {}), site, owner, BC, {}));
  const body = await r.json();
  ok('Send now to 60: answered as going out (a list that size went one by one inside the request)', r.status === 200 && body.data?.status === 'queued', JSON.stringify(body).slice(0, 200));
  ok('…in two plain sentences (builder item 1228)', body.data?.note === 'Sending now. It goes out over the next few minutes.', body.data?.note);
  ok('…and it goes out at once, everyone once, marked sent (was: left for the next scheduled run)', db.tables.presence_broadcasts[0].status === 'sent' && mail.length === 60 && new Set(mail).size === 60, JSON.stringify({ status: db.tables.presence_broadcasts[0].status, mailed: mail.length }));
}

// ═══ PR 707 review M1: 5,000 people resolve well inside a run, with real latency on every read ═══
{
  const people = Array.from({ length: 5000 }, (_, i) => person(i + 1));
  reset({ presence_contacts: people, suppressed_emails: people.slice(0, 50).map((p) => ({ email: p.email, reason: 'bounce', scope: 'all', created_at: '2026-12-01T00:00:00Z' })) });
  const was = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = async (url, init = {}) => { if (String(url).includes('/rest/v1/suppressed_emails')) { reads++; await new Promise((r) => setTimeout(r, 20)); } return was(url, init); };
  const t0 = Date.now();
  const res = await B.resolveSendable(SITE, 'contacts');
  const ms = Date.now() - t0;
  globalThis.fetch = was;
  ok('M1: 5,000 people, 20 ms a read: one suppression read per 100 (it was one a person, 100 s and more)', reads <= 50 && res.recipients.length === 4950 && res.suppressed === 50, JSON.stringify({ reads, kept: res.recipients.length, suppressed: res.suppressed }));
  ok('M1: …and it resolves in seconds, well inside a 90-second run', ms < 20_000, `${ms} ms`);
}
// ═══ PR 707 review S2: a claim that errors leaves the person for the next run ═══
{
  const people = Array.from({ length: 4 }, (_, i) => person(i + 1));
  reset({ presence_contacts: people, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'sending', updated_at: new Date().toISOString() }] });
  let n = 0;
  const run = await quiet(() => B.runClaimedBroadcast({ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts' }, { claimFn: async () => (++n === 2 ? 'error' : { id: `s${n}` }), alreadyFn: async () => null }));
  ok('S2: a claim that errored: the update goes back in the queue for the rest (was: marked sent, that person dropped)', run.outcome === 'more' && db.tables.presence_broadcasts[0].status === 'scheduled', JSON.stringify({ run, status: db.tables.presence_broadcasts[0].status }));
}

// ═══ PR 707 review: a batch of the unsubscribe check that can't be read stops the send, nobody in it sent ═══
{
  const people = Array.from({ length: 150 }, (_, i) => person(i + 1));   // two batches of the check
  const unsub = people.slice(120, 123).map((p) => ({ email: p.email, reason: 'opt_out', scope: 'all', created_at: '2026-12-01T00:00:00Z' }));
  const breakSecond = (on) => { const was = globalThis.fetch; globalThis.fetch = async (url, init = {}) => (on && String(url).includes('/rest/v1/suppressed_emails') && decodeURIComponent(String(url)).includes(people[120].email)) ? new Response('{"message":"boom"}', { status: 500, headers: { 'Content-Type': 'application/json' } }) : was(url, init); return () => { globalThis.fetch = was; }; };
  reset({ presence_contacts: people, suppressed_emails: unsub, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'scheduled', scheduled_at: new Date(Date.now() - 60_000).toISOString() }] });
  let undo = breakSecond(true);
  const tick = await quiet(() => B.runScheduledBroadcasts(5));
  undo();
  ok('a batch of the unsubscribe check that failed: nobody is sent to, and the update waits for the next run (it waved 100 people through as "not unsubscribed")', mail.length === 0 && db.tables.presence_broadcasts[0].status === 'scheduled', JSON.stringify({ mailed: mail.length, status: db.tables.presence_broadcasts[0].status, tick }));
  await quiet(() => B.runScheduledBroadcasts(5));
  ok('…the next run, with the check readable, sends to everyone but the three who unsubscribed', db.tables.presence_broadcasts[0].status === 'sent' && mail.length === 147 && !unsub.some((u) => mail.includes(u.email)), JSON.stringify({ mailed: mail.length, status: db.tables.presence_broadcasts[0].status }));
  reset({ presence_contacts: people.slice(0, 120 + 3), suppressed_emails: unsub, presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'draft' }] });
  undo = breakSecond(true);
  const r = await quiet(() => R.handleBroadcastSend(req('POST', {}), site, owner, BC, {}));
  undo();
  const body = await r.json();
  ok('Send now with the check unreadable: 502 in plain words, nothing sent, still a draft', r.status === 502 && /nothing was sent/.test(body.message || '') && mail.length === 0 && db.tables.presence_broadcasts[0].status === 'draft', JSON.stringify(body).slice(0, 160));
}
// ═══ PR 707 review: one batch can hold more than 1,000 rows (an address on many businesses' lists): all are read ═══
{
  const people = Array.from({ length: 100 }, (_, i) => person(i + 1));
  const scopes = Array.from({ length: 11 }, (_, k) => `a${String(k).padStart(2, '0')}0000-0000-4000-8000-000000000000`);
  const rows = people.flatMap((p) => scopes.map((sc) => ({ email: p.email, reason: 'opt_in', scope: sc, created_at: '2026-12-01T00:00:00Z' })));
  const last = people.map((p) => p.email).sort().pop();
  rows.push({ email: last, reason: 'bounce', scope: 'zz', created_at: '2026-12-01T00:00:00Z' });
  reset({ presence_contacts: people, suppressed_emails: rows });
  const res = await B.resolveSendable(SITE, 'contacts');
  ok('1,101 rows for one batch of 100: the bounce in the last of them still counts (a read of 1,000 missed it)', res.suppressed === 1 && !res.recipients.some((x) => x.email === last), JSON.stringify({ suppressed: res.suppressed }));
}

// ═══ Dec 21 review · a small send that breaks partway: Delete keeps the record of who got it ═══
for (const how of ['times out', 'is refused']) {
  reset({ presence_contacts: [1, 2, 3, 4].map((i) => person(i)), presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Holiday hours', body: 'Closed Friday.', audience: 'contacts', status: 'draft', created_at: '2026-12-13T19:00:00Z', updated_at: '2026-12-13T19:00:00Z' }] });
  let n = 0; breakClaim = () => ++n === 3 ? how : '';
  const send = async () => { const r = await quiet(() => R.handleBroadcastSend(req('POST', {}), site, owner, BC, {})); return { status: r.status, body: await r.json() }; };
  const del = async () => { const r = await quiet(() => R.handleBroadcastDelete(site, BC, {})); return { status: r.status, body: await r.json() }; };
  const first = await send(); breakClaim = () => '';
  const got = [...mail];
  ok(`four people, the third ${how}: two were emailed, and it is a saved update again`, got.length === 2 && db.tables.presence_broadcasts[0]?.status === 'draft', JSON.stringify([first, got, db.tables.presence_broadcasts]));
  ok('…the answer says how many got it, and that sending again goes only to the rest', first.status === 502 && /2 people got it/.test(first.body.message) && /only to the rest/.test(first.body.message), JSON.stringify(first));
  const no = await del();
  ok('…Delete says 2 people already got it, and keeps it with the record of who', no.status === 409 && /2 people already got/.test(no.body.message) && db.tables.presence_broadcasts.length === 1 && db.tables.presence_broadcast_sends.length === 2, JSON.stringify([no, db.tables.presence_broadcast_sends]));
  const again = await send();
  ok('…sending it again reaches the other two, and nobody twice', again.status === 200 && mail.length === 4 && new Set(mail).size === 4 && db.tables.presence_broadcasts[0].status === 'sent' && db.tables.presence_broadcasts[0].sent_count === 4, JSON.stringify([again, mail]));
}
{
  reset({ presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'x', body: 'y', audience: 'contacts', status: 'draft' }] });
  breakLog = true;
  const r = await quiet(() => R.handleBroadcastDelete(site, BC, {}));
  breakLog = false;
  ok('who got it can’t be read: nothing is deleted', r.status === 503 && db.tables.presence_broadcasts.length === 1, String(r.status));
  ok('…one nobody was sent is deleted, as before', (await R.handleBroadcastDelete(site, BC, {})).status === 200 && db.tables.presence_broadcasts.length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
