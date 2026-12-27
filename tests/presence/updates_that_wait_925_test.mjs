// ── Notes and updates that go by themselves: only to the right people, only at the right time ──
//   deno run --allow-read --allow-env --allow-net tests/presence/updates_that_wait_925_test.mjs
// Builder items 925 and 926. Until item 905 the note that a yearly plan is about to renew, and an update set
// for later, never went at all. This holds what they must not do now that they do:
//   1 · the renewal note goes only to a plan that will really renew by itself;
//   2 · a list of people that can't be read is never "nobody": the update waits and goes on the next run;
//   3 · an update moved to another day while a run is going stays set for that day;
//   4 · the time the owner chose is never written over, so an old update can't slip past the 12-hour rule;
//   5 · an update put back in the drafts always has its owner told: if the line can't be saved, the next run
//       does both;
//   6 · a website in the Trash, paused, archived, let go or with its plan ended emails nobody; its waiting
//       updates go to the drafts. One handed to a new owner has them in the drafts too, and they are told.
// The real handlers are driven; the database and the mail are stand-ins. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-21T20:00:00.000Z';   // noon on a Monday in Burbank
pinClock(NOW, { ticking: true });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('APP_URL', 'https://app.example');
for (const k of ['PLATFORM_POSTAL_ADDRESS', 'BROADCAST_DAILY_CAP']) Deno.env.delete(k);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const LOUD = { error: console.error, warn: console.warn, log: console.log };
const quiet = async (fn) => { for (const k in LOUD) console[k] = () => {}; try { return await fn(); } finally { Object.assign(console, LOUD); } };

const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, ago = (min) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
const STUDIO = id('a', 1), CAFE = id('a', 2), OWNER = id('d', 1), CAFE_CLIENT = id('d', 2), AGENCY = id('8', 1), ME = id('9', 1), UP = id('c', 1), UP2 = id('c', 2), LIST = 'list-0001';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_broadcast_sends: [['broadcast_id', 'email']] } });
const mail = [], inner = globalThis.fetch;
let onMail = null, refuse = null, service = null; const tries = [];   // service: what the email service answers this address (a status), tries: each time it was asked   // onMail: something else that happens while the emails go out; refuse: a request the database doesn't take
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(typeof url === 'string' ? url : url.url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body)), who = [].concat(b.to || []).join(','), no = service?.(who, tries.length); tries.push({ to: who, key: new Headers(init.headers).get('Idempotency-Key'), body: String(init.body) }); if (no === 'lost') throw new TypeError('connection reset'); if (no) return js({ message: 'no' }, no); mail.push({ to: [].concat(b.to || []).join(','), subject: String(b.subject || '') }); if (onMail) await onMail(mail.length); return js({ id: `e${mail.length}` }); }
  if (u.includes('/rest/v1/rpc/')) return js(true);
  if (!u.includes('/rest/v1/') && !u.includes('/auth/v1/')) return js({ data: [] });
  if (refuse && refuse(u, init.method || 'GET', String(init.body || ''))) return js({ message: 'boom' }, 500);
  return inner(url, init);
};
const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/broadcast.ts`), R = await import(`${P}/routes/broadcasts.ts`), M = await import(`${P}/lib/mailing_address.ts`), LC = await import(`${P}/commerce/lifecycle.ts`);

const EMPTY = 'contacts presence_contacts presence_form_submissions presence_plan_notices presence_moments presence_push_subscriptions presence_activity presence_change_events presence_audit suppressed_emails presence_broadcasts presence_broadcast_sends presence_sales_templates presence_service_links presence_agency_clients presence_publishes presence_entitlements presence_email_log presence_deals presence_deal_events presence_appointments presence_media presence_site_members presence_booking_types presence_site_transfers presence_services presence_invoices'.split(' ');
const people = (n, siteId = STUDIO) => Array.from({ length: n }, (_, k) => ({ id: id('7', k + 1), site_id: siteId, client_id: null, email: `person${k + 1}@example.test`, name: `Person ${k + 1}`, came_in: null, subscribed_at: ago(9000), deleted_at: null, created_at: ago(5000 - k) }));
const update = (min, x = {}) => ({ id: UP, site_id: STUDIO, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'scheduled', scheduled_at: ago(min), updated_at: ago(500), created_at: ago(9000), ...x });
const plan = (x = {}) => ({ id: id('5', 1), client_id: OWNER, product: 'presence', plan: 'presence', status: 'active', term: 'annual', cancel_at_period_end: false, canceled_at: null, grace_until: null, trial_ends_at: null, deletion_requested_at: null, current_period_end: '2027-01-10T20:00:00.000Z', ...x });
const reset = (x = {}) => {
  db.reset({
    ...Object.fromEntries(EMPTY.map((t) => [t, []])),
    presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'draft', edition: 'presence', created_at: ago(99999) }, { id: CAFE, client_id: CAFE_CLIENT, status: 'live', edition: 'presence', last_published_at: ago(9999), created_at: ago(99999) }],
    clients: [{ id: OWNER, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null, contact_id: null }, { id: CAFE_CLIENT, name: 'Corner Cafe', email: 'cafe@client.test', contact_email: null, contact_id: null }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }, { site_id: CAFE, business_name: 'Corner Cafe', email: 'cafe@client.test' }],
    presence_settings: [{ site_id: STUDIO, mailing_address: 'PO Box 100, Testville, CA 90000' }, { site_id: CAFE, mailing_address: 'PO Box 200, Testville, CA 90000' }],
    presence_locations: [], presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', plan: 'agency', seat_limit: 5, client_limit: 25, branding: {}, home_site_id: STUDIO }],
    presence_agency_members: [{ id: id('8', 2), agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active' }],
    presence_agency_clients: [{ site_id: CAFE, agency_id: AGENCY, status: 'active' }],
    presence_contacts: people(3), ...x,
  });
  mail.length = 0; tries.length = 0; onMail = null; refuse = null; service = null; M.forgetMailing();
};
const T = (t) => db.tables[t] || [], row = (n = UP) => T('presence_broadcasts').find((b) => b.id === n);
const held = () => T('presence_plan_notices').filter((n) => n.kind === 'update_held' && n.status === 'active');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = () => quiet(() => B.runScheduledBroadcasts(5));
const site = (siteId = STUDIO) => ({ id: siteId, client_id: siteId === STUDIO ? OWNER : CAFE_CLIENT, status: 'live', edition: 'presence' }), me = { kind: 'client', userId: ME, email: 'owner@studio.test', tenantId: null, role: 'owner', jwt: 'jwt-owner', requestId: 't' };
/** The page's own Send now, or Schedule with a time. */
const press = async (n = UP, when = null, siteId = STUDIO) => { const r = await quiet(() => R.handleBroadcastSend(new Request('https://fn.test/send', { method: 'POST', body: JSON.stringify(when ? { scheduled_at: when } : {}) }), site(siteId), me, n, {})); return { status: r.status, ...(await r.json()) }; };
const THURSDAY = '2026-12-24T17:00:00.000Z';

// ═══ 1 · the renewal note ═══
{
  const told = async (list, limit) => { reset({ presence_entitlements: list }); await quiet(() => LC.runRenewalReminders(limit)); await wait(20); return [T('presence_plan_notices').filter((n) => n.kind === 'renewal_reminder').length, mail.length].join(); };
  ok('1: a yearly plan that will renew is told', (await told([plan()])) === '1,1');
  const wrong = [];
  for (const [why, x] of Object.entries({
    'canceled at once in March (the row the app keeps)': { status: 'lapsed', canceled_at: '2026-03-02T00:00:00Z' }, 'set in Stripe to end on a chosen day': { canceled_at: '2026-12-01T00:00:00Z' },
    'paused, its site in the Trash': { status: 'paused' }, 'waiting to close the account': { deletion_requested_at: ago(500) }, 'not being paid for': { grace_until: '2026-12-30' }, 'still on trial': { trial_ends_at: '2027-01-10T20:00:00Z' },
  })) if ((await told([plan(x)])) !== '0,0') wrong.push(why);
  ok('1: a plan that won’t renew by itself is never told it will', !wrong.length, wrong);
  ok('1: long-ended plans never crowd the real one out of the run', (await told([plan({ id: id('5', 2), client_id: CAFE_CLIENT, current_period_end: '2026-03-01T00:00:00Z' }), plan()], 1)) === '1,1');
}

// ═══ 2 · the list of people can't be read ═══
{
  const SENT_TO = { contacts: 'presence_contacts', subscribers: 'presence_contacts', customers: 'presence_service_links', enquiries: 'presence_form_submissions', [`list:${LIST}`]: 'presence_sales_templates' };
  const all = (audience) => ({
    presence_broadcasts: [update(5, { audience })],
    presence_form_submissions: people(3).map((p) => ({ id: p.id, site_id: STUDIO, email: p.email, name: p.name, spam: false, created_at: p.created_at })),
    presence_service_links: [{ id: id('e', 1), agency_site_id: STUDIO, customer_client_id: CAFE_CLIENT, customer_site_id: CAFE, status: 'active', created_at: ago(99999) }],
    presence_sales_templates: [{ id: id('4', 1), site_id: STUDIO, kind: 'proposal', name: '__broadcast_lists__', body: JSON.stringify([{ id: LIST, name: 'Spring offer', people: people(3).map((p) => ({ email: p.email, name: p.name })) }]), deleted_at: null, updated_at: ago(500), created_at: ago(500) }],
  });
  const lost = [], later = [];
  for (const [audience, table] of Object.entries(SENT_TO)) {
    reset(all(audience)); refuse = (u, m) => m === 'GET' && u.includes(`/${table}?`); const r = await run();
    if (row().status !== 'scheduled' || mail.length || !r.failures) lost.push([audience, row().status, mail.length, r]);
    refuse = null; await run(); if (row().status !== 'sent' || mail.length !== (audience === 'customers' ? 1 : 3)) later.push([audience, row().status, mail.length]);
  }
  ok('2: nobody can be read: the update waits, and the health check hears of it; it is never “sent” to no one', !lost.length, lost);
  ok('2: …and the next run sends it to everyone', !later.length, later);
  // three of six had it, then the list can't be read
  reset({ presence_contacts: people(6), presence_broadcasts: [update(5)], presence_broadcast_sends: people(3).map((p, k) => ({ id: id('6', k + 1), broadcast_id: UP, site_id: STUDIO, email: p.email, status: 'sent', created_at: ago(3) })) });
  refuse = (u, m) => m === 'GET' && u.includes('/presence_contacts?'); await run(); const half = [row().status, mail.length].join(); refuse = null; await run();
  ok('2: half sent, then unreadable: the other three still get it, and nobody twice', half === 'scheduled,0' && row().status === 'sent' && mail.map((m) => m.to).sort().join() === 'person4@example.test,person5@example.test,person6@example.test' && row().sent_count === 6, [half, row(), mail]);
}
{
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); refuse = (u, m) => m === 'GET' && u.includes('/presence_contacts?'); const r = await press();
  ok('2: Send now says it couldn’t check, never that everyone is unsubscribed', r.error === 'read_failed' && row().status === 'draft' && !mail.length, r);
}

// ═══ 3 · moved to another day while the run is going ═══
{
  reset({ presence_broadcasts: [update(5), update(4, { id: UP2, subject: 'Summer hours', updated_at: ago(400) })] });
  let said = null; onMail = async (n) => { if (n === 1) said = await press(UP2, THURSDAY); }; await run();
  ok('3: moved to Thursday while the first is going out: it stays set for Thursday, and nobody gets it today', said?.data?.status === 'scheduled' && row().status === 'sent' && row(UP2).status === 'scheduled' && row(UP2).scheduled_at === THURSDAY && !mail.some((m) => m.subject === 'Summer hours'), [said, row(UP2), mail]);
}

// ═══ 4 · the time the owner chose is kept ═══
{
  const OLD = 60 * 24 * 40, told = () => held().map((n) => n.headline).join(), LATE = '“Spring hours” didn’t go out on time';
  reset({ presence_broadcasts: [update(OLD)] }); refuse = (u, m, b) => m === 'PATCH' && u.includes('/presence_broadcasts?') && /"status":"draft"/.test(b); await run(); refuse = null;
  row().updated_at = ago(20); await run(); await run();   // the look for updates left “sending” finds it
  ok('4: 40 days late and the save to the drafts is refused: the next runs put it there, and it never goes out', row().status === 'draft' && mail.length === 0 && told() === LATE, [row(), mail.length, told()]);
  reset({ presence_broadcasts: [update(OLD, { status: 'sending', updated_at: ago(20) })] }); await run(); await run();
  ok('4: the run was cut off just after taking an old one: the same, and its owner is told', row().status === 'draft' && mail.length === 0 && told() === LATE, [row(), mail.length, told()]);
  reset({ presence_broadcasts: [update(60 * 24 * 7, { status: 'sending', updated_at: ago(60 * 24 * 7) })] }); await run();
  ok('4: nothing ran for a week: what was half way is read over first', row().status === 'draft' && mail.length === 0 && told() === LATE, [row(), mail.length]);
  // the day's sending limit
  const { dailySendCap } = B; const cap = dailySendCap(), full = { id: id('c', 9), site_id: STUDIO, subject: 'Other', body: 'x', audience: 'contacts', status: 'sending', recipient_count: cap, updated_at: ago(2), created_at: ago(10), scheduled_at: null };
  reset({ presence_broadcasts: [update(60), full] }); await run(); const waits = [row().status, row().scheduled_at].join();
  ok('4: the day’s limit is reached: it waits, and the page still shows the time it was set for', waits === `scheduled,${ago(60)}` && !mail.length, waits);
  row().scheduled_at = ago(60 * 22); await run();
  ok('4: …22 hours later “Open late tonight” doesn’t go out by surprise', row().status === 'draft' && !mail.length && told() === LATE, [row(), mail.length]);
  // a cut-off Send now from an old draft row that never had a time is finished, as before
  reset({ presence_broadcasts: [update(5, { status: 'sending', scheduled_at: null, updated_at: ago(20) })] }); await run();
  ok('4: one cut off with no time of its own is finished', row().status === 'sent' && mail.length === 3, [row(), mail.length]);
  // the one tried longest ago goes first, so a long list never holds up another studio's update
  reset({ presence_broadcasts: [update(60, { updated_at: ago(1) }), update(5, { id: UP2, subject: 'Summer hours', updated_at: ago(400) })] }); await run();
  ok('4: the one tried longest ago goes first', mail[0]?.subject === 'Summer hours' && mail.length === 6, mail.map((m) => m.subject));
  // a list too long for one run (the clock moves on after the first email): the rest goes in the next one
  reset({ presence_broadcasts: [update(60)] }); let back = () => {}; onMail = async (n) => { if (n === 1) back = pinClock(Date.parse(NOW) + B.SEND_RUN_MS + 60_000, { ticking: true }); }; await run(); back(); onMail = null;
  const left = [row().status, row().scheduled_at, mail.length].join(); await run();
  ok('4: a list too long for one run goes on in the next, with the time its owner chose still on it', left === `scheduled,${ago(60)},1` && row().status === 'sent' && mail.length === 3, [left, row().status, mail.length]);
  // Send now on one that was set for Thursday
  reset({ presence_broadcasts: [update(5, { scheduled_at: THURSDAY })] }); let during = null; onMail = async () => { during ??= row().scheduled_at; }; const sent = await press();
  ok('4: Send now on one set for Thursday writes its own time, so what is left of a long list never waits for Thursday', sent.data?.status === 'sent' && Date.parse(during) <= Date.now(), [sent, during]);
  reset({ presence_broadcasts: [update(5, { scheduled_at: THURSDAY })] }); refuse = (u, m) => m === 'POST' && u.includes('/presence_broadcast_sends'); const stuck = await press();
  ok('4: …one that hits a snag goes back to the drafts with no time on it', stuck.error === 'send_failed' && row().status === 'draft' && !row().scheduled_at, [stuck, row()]);
}

// ═══ 5 · put back in the drafts, its owner is always told ═══
{
  const line = (u, m) => m === 'POST' && u.includes('/presence_plan_notices'), whose = (u, m) => m === 'GET' && u.includes('/presence_sites?') && u.includes('select=client_id');
  const lost = [];
  for (const [why, no] of [['the line can’t be saved', line], ['whose site it is can’t be read', whose]]) for (const [min, box] of [[60 * 13, 'PO Box 100, Testville, CA 90000'], [5, null]]) {
    reset({ presence_broadcasts: [update(min)], presence_settings: [{ site_id: STUDIO, mailing_address: box }] }); refuse = no; await run(); const first = [row().status, row().scheduled_at, held().length].join(); refuse = null; await run();
    if (first !== `scheduled,${ago(min)},0` || row().status !== 'draft' || held().length !== 1 || mail.length) lost.push([why, min, first, row().status, held().length]);
  }
  ok('5: the line for the bell can’t be written: the update keeps its place and its own time, and the next run does both', !lost.length, lost);
  reset({ presence_broadcasts: [update(60 * 13)] }); db.tables.presence_sites[0].client_id = null; await run();
  ok('5: a site with nobody to tell: a draft all the same, not tried for ever', row().status === 'draft' && !mail.length, row());
}

// ═══ 6 · a website that is off emails nobody ═══
{
  const cafe = (min, x = {}) => update(min, { site_id: CAFE, ...x }), cafeWorld = (x = {}) => ({ presence_broadcasts: [cafe(5)], presence_contacts: people(3, CAFE), presence_entitlements: [plan({ client_id: CAFE_CLIENT }), plan({ id: id('5', 2) })], ...x });
  const words = () => held().map((n) => `${n.client_id === CAFE_CLIENT ? 'theirs' : 'WRONG'}: ${n.headline}`).join();
  const BACK = 'theirs: “Spring hours” is back in the drafts';
  // asked again at the moment of sending, whatever put it there
  const off = {
    'in the Trash': () => { db.tables.presence_agency_clients[0].status = 'trashed'; }, paused: () => { db.tables.presence_sites[1].status = 'paused'; }, archived: () => { db.tables.presence_sites[1].status = 'archived'; }, 'being let go': () => { db.tables.presence_sites[1].status = 'deleting'; },
    'its plan paused': () => { db.tables.presence_entitlements[0].status = 'paused'; }, 'its plan ended': () => { db.tables.presence_entitlements[0].status = 'lapsed'; }, 'its account closed': () => { db.tables.presence_entitlements[0].status = 'deleted'; },
  };
  const went = [], pressed = [], later = [];
  for (const [why, turnOff] of Object.entries(off)) {
    reset(cafeWorld()); turnOff(); const r = await run(); if (mail.length || row().status !== 'draft' || words() !== BACK || r.failures) went.push([why, mail.length, row().status, words(), r]);
    reset(cafeWorld({ presence_broadcasts: [cafe(5, { status: 'draft', scheduled_at: null })] })); turnOff(); const now = await press(UP, null, CAFE), then = await press(UP, THURSDAY, CAFE);
    if (now.error !== 'site_off' || then.error !== 'site_off' || mail.length || row().status !== 'draft') pressed.push([why, now, then]);
  }
  ok('6: in the Trash, paused, archived, let go, or its plan ended: nothing goes out, it is back in the drafts, and its owner is told', !went.length, went);
  ok('6: …and Send now and Schedule say so in plain words, changing nothing', !pressed.length, pressed);
  for (const [why, t] of [['the site', 'presence_sites'], ['the Trash', 'presence_agency_clients'], ['the plan', 'presence_entitlements']]) {
    reset(cafeWorld()); refuse = (u, m) => m === 'GET' && u.includes(`/${t}?`); await run(); const s = [row().status, row().scheduled_at, mail.length, held().length].join(); refuse = null; await run();
    if (s !== `scheduled,${ago(5)},0,0` || row().status !== 'sent' || mail.length !== 3) later.push([why, s, row().status, mail.length]);
  }
  ok('6: whether it is off can’t be read: it waits with its own time, and goes on the next run', !later.length, later);
  reset(cafeWorld()); await run(); const running = [row().status, mail.length].join(); reset({ presence_broadcasts: [update(5)] }); await run();
  ok('6: a site that is running sends, and so does a studio whose own site was never published or has no plan on file', running === 'sent,3' && row().status === 'sent' && mail.length === 3, [running, row().status, mail.length]);

  // the moment it goes off, not when the time comes
  const waiting = () => cafeWorld({ presence_broadcasts: [cafe(-60 * 24 * 3), cafe(-60, { id: UP2, subject: 'Summer hours', status: 'draft', scheduled_at: null })] });
  const away = () => row().status === 'draft' && !row().scheduled_at && words() === BACK && !mail.some((m) => m.subject === 'Spring hours');
  const member = { agency_id: AGENCY, member_id: id('8', 2), email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: STUDIO };
  const { trashClientSite } = await import(`${P}/agency/sites.ts`), { applyEntitlementPatch } = await import(`${P}/commerce/entitlement_sync.ts`), { handOver } = await import(`${P}/lib/site_transfer.ts`), { handleAdmin } = await import(`${P}/routes/admin.ts`);
  reset(waiting()); Object.assign(db.tables.presence_sites[1], { status: 'ready', last_published_at: null }); const t = await quiet(() => trashClientSite(CAFE, member, me, { id: STUDIO }));
  ok('6: moved to the Trash: its waiting updates go to the drafts at once, its owner told', t.ok && away(), [t, row(), words()]);
  reset(waiting()); await quiet(() => applyEntitlementPatch(CAFE_CLIENT, { status: 'lapsed' }));
  ok('6: its plan ends at Stripe: the same', away(), [row(), words()]);
  reset(waiting()); db.tables.presence_entitlements[0].grace_until = '2026-12-01'; await quiet(() => LC.runLifecycleSweep());
  ok('6: its unpaid days run out: the same', db.tables.presence_entitlements[0].status === 'lapsed' && away(), [db.tables.presence_entitlements[0], row(), words()]);
  reset(waiting()); await quiet(() => handleAdmin(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ to: 'paused' }) }), `/admin/sites/${CAFE}/lifecycle`, 'POST', { ...me, kind: 'staff' }, {}));
  ok('6: paused by the platform: the same', db.tables.presence_sites[1].status === 'paused' && away(), [db.tables.presence_sites[1], row(), words()]);

  // handed to a new owner
  const hand = async (no = null) => {
    reset({ ...waiting(), contacts: [{ id: id('2', 1), name: 'Cass', email: 'cafe@client.test', auth_user_id: id('9', 4) }], presence_site_transfers: [{ id: id('1', 1), site_id: CAFE, client_id: CAFE_CLIENT, from_email: 'cafe@client.test', to_email: 'nina@cafe.example', status: 'asked_new', keep_old: false, created_at: ago(500) }] });
    refuse = no; const got = await quiet(() => handOver({ ...T('presence_site_transfers')[0] }, { userId: id('9', 3), email: 'nina@cafe.example', name: 'Nina' }, NOW)); refuse = null; return got.ok;
  };
  ok('6: handed to a new owner: the old owner’s updates wait in the drafts, and the new one is told', (await hand()) && away() && /new owner/.test(held()[0].body) && held()[0].body.length <= 140, [row(), held()]);
  ok('6: …the line can’t be saved: they stay in the drafts all the same, since nothing would stop them later', (await hand((u, m) => m === 'POST' && u.includes('/presence_plan_notices'))) && row().status === 'draft', row());
  // half way through a long list when the site changes hands: the run that has it can't put the rest back in the queue
  await hand(); reset({ ...waiting(), presence_broadcasts: [cafe(5)], presence_contacts: people(4, CAFE) }); const { holdWaitingUpdates } = await import(`${P}/lib/update_wait.ts`);
  onMail = async (n) => { if (n === 2) { await holdWaitingUpdates(CAFE, 'owner'); refuse = (u, m) => m === 'POST' && u.includes('/presence_broadcast_sends'); } }; await run(); refuse = null; await run();
  ok('6: …handed over half way through a long list: the rest waits in the drafts too', mail.length === 2 && row().status === 'draft' && held().length === 1, [mail.length, row(), held().length]);
  // the words, where they are read
  const { newsWords } = await import(`${P}/lib/site_notify.ts`), { noticeHrefFor } = await import(`${P}/routes/workspace.ts`);
  await hand(); const n = held()[0], w = newsWords('update_held', 'Corner Cafe', 1, n), two = newsWords('update_held', 'Corner Cafe', 2, n);
  ok('6: on Home and the bell: what it is, and a press that opens the updates', w.title === 'Corner Cafe: “Spring hours” is back in the drafts' && w.link === 'Read it over' && two.sub === 'The latest: “Spring hours”' && noticeHrefFor(n) === '/broadcasts.html', [w, two]);
}

// ═══ sales item 353: the page calls it an update, so its answers do too ═══
{
  const say = async (h, ...a) => { const r = await quiet(() => h(...a)); return [r.status, (await r.json()).message]; }, put = () => new Request('https://fn.test/x', { method: 'PATCH', body: '{}' });
  reset(); const gone = [await say(R.handleBroadcastGet, site(), UP, {}), await say(R.handleBroadcastUpdate, put(), site(), UP, {}), await say(R.handleBroadcastTest, site(), me, UP, {}), await say(R.handleBroadcastSend, put(), site(), me, UP, {})];
  ok('353: one that isn’t there: “That update isn’t here.”, from every door', gone.every((g) => String(g) === '404,That update isn’t here.'), gone);
  const said = {};
  for (const status of ['sent', 'sending']) { reset({ presence_broadcasts: [update(5, { status })] }); said[status] = [await say(R.handleBroadcastSend, put(), site(), me, UP, {}), await say(R.handleBroadcastCancel, site(), UP, {})]; }
  ok('353: …one already sent, or on its way, says so in the same word', String(said.sent) === '409,This update has already been sent.,409,That update has already been sent or is sending.' && String(said.sending[0]) === '409,This update is already going out.', said);
}

// ═══ builder item 938 · the email service says no, or slow down, for a moment ═══
{
  const got = () => mail.map((m) => m.to.split('@')[0]).sort().join(), log = () => T('presence_broadcast_sends'), all3 = 'person1,person2,person3';
  // "slow down" to the second one, once: asked again after a short wait, in the same run
  reset({ presence_broadcasts: [update(5)] }); let n = 0; service = (to) => to.startsWith('person2') && n++ === 0 ? 429 : 0; await run();
  ok('938: “slow down” once: the same person is asked again a moment later, and everyone has it', got() === all3 && row().status === 'sent' && row().sent_count === 3 && row().failed_count === 0, [got(), row()]);
  for (const [what, no] of [['says slow down', 429], ['is down', 503], ['doesn’t take our key', 401], ['doesn’t answer', 'lost']]) {
    reset({ presence_broadcasts: [update(5)] }); service = () => no; await run();
    const waits = [row().status, row().scheduled_at, mail.length].join(), counted = log().filter((x) => x.status === 'sent').length; service = null; await run();
    ok(`938: the service ${what}: nobody is counted as sent, the update waits with its own time, and the next run sends it to everyone, once`, waits === `scheduled,${ago(5)},0` && counted === 0 && got() === all3 && row().status === 'sent' && row().sent_count === 3 && row().failed_count === 0, [waits, counted, got(), row()]);
    ok(`938: …with the same key and the same words each time, so one that did arrive is never doubled (${no})`, [1, 2, 3].every((k) => { const t = tries.filter((x) => x.to.startsWith(`person${k}`)); return t.length > 1 && t[0].key && new Set(t.map((x) => x.key + x.body)).size === 1; }), tries.map((t) => [t.to, t.key]));
  }
  // one of three misses it; the others don't wait for them, and aren't mailed again
  reset({ presence_broadcasts: [update(5)] }); service = (to) => to.startsWith('person2') ? 500 : 0; await run(); const first = [got(), row().status].join(' '); await run(); service = null; await run();
  ok('938: one person missed: the others have it at once, and only that one is tried again', first === 'person1,person3 scheduled' && got() === 'person1,person2,person3' && mail.length === 3 && row().status === 'sent' && row().sent_count === 3, [first, got(), row()]);
  // an address refused for good is as before: failed, not tried again
  reset({ presence_broadcasts: [update(5)] }); service = (to) => to.startsWith('person2') ? 422 : 0; await run();
  ok('938: an address refused for good fails, once, and the update is sent', row().status === 'sent' && row().sent_count === 2 && row().failed_count === 1 && tries.length === 3, [row(), tries.length]);
  // never for ever
  reset({ presence_broadcasts: [update(5)] }); service = (to) => to.startsWith('person2') ? 500 : 0; let runs = 0; while (row().status !== 'sent' && runs < 40) { await run(); runs++; }
  ok('938: one that never gets through is given up after about five hours, and the update says so', row().status === 'sent' && row().sent_count === 2 && row().failed_count === 1 && runs > 15 && runs < 25, [runs, row()]);
  // a long list in an outage: it stops asking after a few, and nobody is written down as had
  reset({ presence_contacts: people(20), presence_broadcasts: [update(5)] }); service = () => 503; await run();
  ok('938: a long list while the service is down: a few are asked, and the rest wait', tries.length < 5 && row().status === 'scheduled' && log().every((x) => x.status !== 'sent'), [tries.length, row().status]);
  service = null; await run(); ok('938: …and all 20 get it in the next run', new Set(mail.map((m) => m.to)).size === 20 && mail.length === 20 && row().sent_count === 20, [mail.length, row()]);
  // the page's Send now
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); service = (to) => to.startsWith('person2') ? 500 : 0; const r = await press();
  ok('938: Send now says who has it and that the rest go by themselves', r.status === 200 && r.data?.status === 'queued' && r.data?.sent_count === 2 && r.data?.waiting_count === 1 && /^2 people have it\. 1 more/.test(r.data?.note || '') && row().status === 'scheduled', [r, row().status]);
  service = null; await run(); ok('938: …and they do', got() === all3 && mail.length === 3 && row().status === 'sent' && row().sent_count === 3, [got(), row()]);
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); service = () => 503; const none = await press();
  ok('938: Send now while the service is down says nobody has it yet', none.data?.status === 'queued' && none.data?.sent_count === 0 && /^Nobody has it yet\./.test(none.data?.note || ''), none);
  // the reader of Dec 22, 1: in the run after a miss, who has it already can't be read
  const unread = (u, m) => m === 'GET' && u.includes('/presence_broadcast_sends?');
  for (const [what, no, had] of [['one of three was missed', (to) => to.startsWith('person2') ? 500 : 0, 2], ['all three were missed', () => 503, 0]]) {
    reset({ presence_broadcasts: [update(5)] }); service = no; await run(); const one = mail.length; service = null; refuse = unread; await run(); const two = [mail.length, row().status].join(); refuse = null; await run();
    ok(`938: ${what}, then who has it can’t be read: the update stays in the queue, and the next run reaches them, once`, one === had && two === `${had},scheduled` && got() === all3 && mail.length === 3 && row().status === 'sent' && row().sent_count === 3 && row().failed_count === 0, [one, two, got(), row()]);
  }
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); service = (to) => to.startsWith('person2') ? 500 : 0; await press(); service = null; row().status = 'draft'; refuse = unread; const again = await press(); refuse = null;
  ok('938: …Send now in that moment never says it was sent', again.error === 'send_failed' && row().status !== 'sent' && mail.length === 2, [again, row().status]);
  // the reader's 5: the update's own row says how far it got, and Cancel says who has it
  const far = () => [row().status, row().recipient_count, row().sent_count, row().failed_count].join(), cancel = async () => (await quiet(() => R.handleBroadcastCancel(site(), UP, {}))).json();
  reset({ presence_broadcasts: [update(5, { recipient_count: 0, sent_count: 0, failed_count: 0 })] }); service = (to) => to.startsWith('person2') ? 500 : 0; await run(); const swept = far(); await run();
  ok('938: back in the queue, the row says that 2 of 3 have it, run after run', swept === 'scheduled,3,2,0' && far() === swept, [swept, far()]);
  refuse = unread; service = null; await run(); const kept = far(); refuse = null;
  ok('938: …and a run that can’t read who has it leaves those figures alone', kept === swept, kept);
  let c = await cancel(); ok('938: canceled then: the answer and the row say that 2 people have it', c.data?.status === 'canceled' && c.data?.sent_count === 2 && row().status === 'canceled' && row().sent_count === 2, [c, row()]);
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); service = (to) => to.startsWith('person2') ? 500 : 0; await press();
  ok('938: Send now leaves the same figures on the row', far() === 'scheduled,3,2,0', far());
  reset({ presence_broadcasts: [update(-60)] }); c = await cancel(); ok('938: one that reached nobody is canceled with nothing more to say', c.data?.status === 'canceled' && c.data?.sent_count === 0, c);
  reset({ presence_broadcasts: [update(-60)] }); refuse = (u) => u.includes('/presence_broadcast_sends?'); c = await cancel(); refuse = null;
  ok('938: who has it can’t be read: it is canceled, and the answer doesn’t claim that nobody has it', c.data?.status === 'canceled' && c.data?.sent_count === null, c);
  // the reader's 8: five pieces that nothing noticed when they were taken away
  reset({ presence_contacts: people(6), presence_broadcasts: [update(5)] }); service = (to) => /^person[123]@/.test(to) ? 500 : 0; await run(); const held3 = got(); await run();
  ok('938: three who can’t be reached at the top of the list hold up the other three for one run, never more', held3 === '' && got() === 'person4,person5,person6', [held3, got()]);
  reset({ presence_broadcasts: [update(5)] }); service = (to) => to.startsWith('person2') ? 500 : 0; await run(); const wasLine = log().find((x) => x.email.startsWith('person2')); const marked = [wasLine.status, wasLine.reason].join(); service = null; await run();
  const line2 = log().find((x) => x.email.startsWith('person2')); ok('938: once a late person has it, their line says sent, with no reason left on it', marked === 'failed,again:1' && line2.status === 'sent' && line2.reason === '', [marked, line2]);
  reset({ presence_broadcasts: [update(5)] }); onMail = (n) => { if (n === 1) db.tables.suppressed_emails.push({ email: 'person2@example.test', reason: 'unsubscribed' }); }; await run();
  const l2 = log().find((x) => x.email.startsWith('person2')); ok('938: somebody who unsubscribes while it goes out isn’t waited for', got() === 'person1,person3' && row().status === 'sent' && !/^again/.test(l2?.reason || ''), [got(), row().status, l2]);
  Deno.env.set('BROADCAST_DAILY_CAP', '3'); reset({ presence_broadcasts: [update(5)] }); service = (to) => to.startsWith('person2') ? 500 : 0; await run(); service = null;
  T('presence_broadcast_sends').push(...[1, 2, 3].map((k) => ({ id: id('6', k), broadcast_id: UP2, site_id: STUDIO, email: `other${k}@example.test`, status: 'sent', created_at: ago(30) }))); await run(); const full = [got(), row().status].join(' '); Deno.env.delete('BROADCAST_DAILY_CAP');
  ok('938: with the day’s limit used up by another update, the one still waiting is not sent past it', full === 'person1,person3 scheduled', full);
  reset({ presence_broadcasts: [update(5, { status: 'draft', scheduled_at: null })] }); service = (to) => to.startsWith('person1') ? 500 : 0; refuse = (u, m, b) => m === 'POST' && u.includes('/presence_broadcast_sends') && b.includes('person2'); const cut = await press(); refuse = null;
  ok('938: stopped by the database with one person waiting, Send now says that it stopped, not that the email service said no', cut.error === 'send_failed' && !cut.data && row().status === 'draft', [cut, row().status]);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
