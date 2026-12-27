// ── Two notices nobody ever got (builder item 905) ─────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/notice_kinds_905_test.mjs
// The server tells the owner when an update went back to their drafts for want of a mailing address at its
// foot ('update_held', item 738), and when the emails about their to-dos couldn't be sent
// ('reminder_email_failed', sales item 359). The database's list of kinds had neither, so it refused every
// one, and nobody was ever told. This holds
//   A · the list (change 0705): the two are on it, every kind that was there still is, one that another
//       change put there first too; and every kind the server raises is on it, so the next can't be missed;
//   B · where each opens, and that it asks for the owner and can be marked done;
//   C · an update held: told once, in words that fit the phone and Home, told again when it is held again,
//       gone once it is sent, scheduled, canceled or deleted, or once there is an address for its foot,
//       wherever that comes from; on a client's site, in Home's news with that site's name; and that an
//       update set for later goes at its time at all: the run that looks for the ones due never asked for
//       the time, refused every row without one, and so none ever went and none was ever held. One found
//       more than 12 hours late goes back to the drafts, its owner told, rather than out by surprise;
//   D · the emails about to-dos: one line for each person, the newest day's, gone when an email gets
//       through or the address in Settings changes; a teammate's says whose and opens Team;
//   E · the note that a yearly plan is about to renew: the same fault as the updates set for later. The run
//       never asked for the plan's term, took every plan for a monthly one, and so none was ever told.
// The real handlers are driven; the database, the mail and the phone are stand-ins. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { allowedLists, schemaFromSql } from './schema_from_migrations.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-21T20:00:00.000Z', TODAY = '2026-12-21';   // noon on a Monday in Burbank
pinClock(NOW, { ticking: true });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('VAPID_PUBLIC_KEY', 'BPtest-public-key');   // so a phone is tried: a test phone's keys never encrypt, which counts on its row
Deno.env.set('VAPID_PRIVATE_KEY', 'test-private-key');
Deno.env.delete('PLATFORM_POSTAL_ADDRESS');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const LOUD = { error: console.error, warn: console.warn, log: console.log };
const quiet = async (fn) => { for (const k in LOUD) console[k] = () => {}; try { return await fn(); } finally { Object.assign(console, LOUD); } };

// ═══ A · the list ═══
const ROOT = new URL('../../', import.meta.url), MIGRATIONS = new URL('supabase/migrations/', ROOT);
const TWO = ['reminder_email_failed', 'update_held'];
{
  const files = [...Deno.readDirSync(MIGRATIONS)].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n) && !/^000[345]_/.test(n)).sort().map((n) => [n, Deno.readTextFileSync(new URL(n, MIGRATIONS))]);
  const ours = files.filter(([n]) => n.startsWith('0705_')), kinds = (...sql) => allowedLists(schemaFromSql(sql).tables)['presence_plan_notices.kind'] || [];
  // the 48 the database had on Dec 21 2026
  const WERE = ('account_lapsed agreement_renewal apex_drift approval_decided approval_overdue auto_reply_ceiling booking_followup booking_reminder capacity care_month client_approval client_message client_request ' +
    'client_said_paid client_upload connection_expired deal_followup deal_signed deal_task_due deletion_requested domain_expiry domain_spend email_auth email_not_sent invoice_paid invoice_upcoming invoice_void_paid ' +
    'lead_followup new_booking new_review payment_trouble publish_failed renewal_reminder retainer_status search_setup site_down site_published studio_published support_aging traffic_spike trial_ended trial_ending ' +
    'upload_refused upload_warning website_enquiry welcome_back win_back winddown_reminder').split(' ');
  const before = kinds(...files.filter(([n]) => n < '0705')), after = kinds(...files.filter(([n]) => n < '0705'), ...ours), now = kinds(...files);
  ok('change 0705 puts both kinds on the notices’ list, and changes nothing else on it', ours.length === 1 && JSON.stringify(after) === JSON.stringify([...new Set([...before, ...TWO])].sort()) && !TWO.some((k) => before.includes(k)), JSON.stringify(after.filter((k) => !before.includes(k))));
  // its undo: deploy.yml ships main and nothing else, so an earlier release goes back through "Rollback Functions"
  const undo = [Deno.readTextFileSync(new URL('../../docs/presence/APPLY-0705-prod.sql', import.meta.url)), ours[0]?.[1] || ''].map((t) => t.slice(t.search(/rollback \(/i)).replace(/\n--\s*/g, ' ')), flow = Deno.readTextFileSync(new URL('../../.github/workflows/rollback.yml', import.meta.url));
  ok('…its undo puts the old server back with the workflow that can, asked the way it asks', /^name: Rollback Functions$/m.test(flow) && flow.includes('"$CONFIRM" != "rollback-production"') && undo.every((t) => ['Rollback Functions', 'rollback.yml', 'commit of the release before', 'rollback-production', 'heck it is live', 'where number = 705;'].every((w) => t.includes(w)) && !t.includes('deploy.yml')), undo.map((t) => t.slice(0, 200)).join(' | '));
  ok('…all 48 that were there still are, and after every later change', WERE.length === 48 && WERE.every((k) => after.includes(k) && now.includes(k)) && TWO.every((k) => now.includes(k)), JSON.stringify(WERE.concat(TWO).filter((k) => !now.includes(k))));
  // it adds to the list it finds, so a kind another change put there first stays, whatever is in its name
  const found = ['x.sql', `create table presence_plan_notices (kind text not null constraint presence_plan_notices_kind_check check (kind in ('capacity', 'pack_looked', 'Made-2nd')));`];
  const want = ['Made-2nd', 'capacity', 'pack_looked', ...TWO].sort();
  ok('…it adds to whatever list is there: a kind another change put in first stays, one with a number, a capital or a hyphen in it too', JSON.stringify(kinds(found, ...ours)) === JSON.stringify(want), JSON.stringify(kinds(found, ...ours)));
  ok('…and run twice it is the same', JSON.stringify(kinds(found, ...ours, ...ours)) === JSON.stringify(want));

  // every kind the server raises: raiseNotice's own calls, and the few rows written without it
  const raised = new Map(), walk = (d) => { for (const e of Deno.readDirSync(d)) { const u = new URL(e.name + (e.isDirectory ? '/' : ''), d); if (e.isDirectory) walk(u); else if (e.name.endsWith('.ts')) look(u); } };
  const look = (u) => { const s = Deno.readTextFileSync(u); for (const m of s.matchAll(/raiseNotice(?:Detailed|Again)?\(\{|'presence_plan_notices(?:\?on_conflict=client_id,kind,period)?', (?:'POST', )?\{/g)) { const k = /\bkind:\s*'([^']+)'/.exec(s.slice(m.index, m.index + 700))?.[1]; if (k) raised.set(k, u.pathname.split('/functions/')[1]); } };
  walk(new URL('supabase/functions/', ROOT));
  const off = [...raised].filter(([k]) => !now.includes(k));
  ok(`every kind of notice the server raises is on the database’s list (${raised.size} of them)`, raised.size >= 35 && off.length === 0, off.map(([k, f]) => `${k} (${f}) would be refused every time: add it to the list in a migration`).join('; '));
}

// ═══ the world: a studio, a teammate, and a client's site it looks after ═══
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, ago = (min) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
const STUDIO = id('a', 1), CAFE = id('a', 2), OWNER = id('d', 1), CAFE_CLIENT = id('d', 2), AGENCY = id('8', 1), ME = id('9', 1), PAT = id('9', 2), PROJECT = id('b', 9), PHONE = id('f', 1);
const UP = id('c', 1), UP2 = id('c', 2);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const mail = [], inner = globalThis.fetch;
let mailDown = '';   // refuse mail to this address
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(typeof url === 'string' ? url : url.url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body)), to = [].concat(b.to || []).join(','); if (mailDown && to.includes(mailDown)) return js({ message: 'down' }, 500); mail.push({ to, subject: String(b.subject || ''), html: String(b.html || '') }); return js({ id: `e${mail.length}` }); }
  if (u.includes('/rest/v1/rpc/')) return js(true);
  if (!u.includes('/rest/v1/') && !u.includes('/auth/v1/')) return js({ data: [] });
  return inner(url, init);
};
const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/broadcast.ts`), M = await import(`${P}/lib/mailing_address.ts`), W = await import(`${P}/routes/workspace.ts`), A = await import(`${P}/agency/routes.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`), I = await import(`${P}/routes/identity.ts`), F = await import(`${P}/lib/inbox_feed.ts`), D = await import(`${P}/lib/db.ts`);

const BOX = 'PO Box 100, Testville, CA 90000', EMPTY = 'contacts presence_contacts presence_projects presence_project_events presence_deals presence_deal_tasks presence_deal_events presence_tasks presence_invoices presence_estimates presence_recurring_invoices presence_support_requests presence_support_messages presence_site_members presence_thread_reads presence_activity_reads presence_plan_notices presence_moments presence_publishes presence_infra_plans presence_connection_writes presence_connections presence_media presence_section_comments presence_item_shares presence_form_submissions presence_entitlements presence_needs_snoozes presence_scheduled_publishes presence_appointments presence_reserved presence_broadcasts presence_broadcast_sends presence_email_months suppressed_emails'.split(' ');
const world = (x = {}) => ({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence' }, { id: CAFE, client_id: CAFE_CLIENT, status: 'live', edition: 'presence', last_published_at: ago(9999) }],
  clients: [{ id: OWNER, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null, contact_id: null }, { id: CAFE_CLIENT, name: 'Corner Cafe', email: 'cafe@client.test', contact_email: null, contact_id: null }],
  presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }, { site_id: CAFE, business_name: 'Corner Cafe', email: 'cafe@client.test' }],
  presence_settings: [{ site_id: STUDIO, mailing_address: null }, { site_id: CAFE, mailing_address: null }],
  presence_locations: [{ site_id: STUDIO, timezone: 'America/Los_Angeles', address_line1: null, address_line2: null, city: 'Testville', region: 'CA', postal_code: null }],
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', plan: 'agency', seat_limit: 5, client_limit: 25, branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: id('8', 2), agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', display_name: null, created_at: ago(99999) }, { id: id('8', 3), agency_id: AGENCY, email: 'pat@studio.test', user_id: PAT, role: 'admin', status: 'active', display_name: 'Pat Reed', created_at: ago(9999) }],
  presence_agency_clients: [{ site_id: CAFE, agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: ago(99999), portal_only: false }],
  presence_service_links: [{ id: id('e', 1), agency_site_id: STUDIO, customer_site_id: CAFE, customer_client_id: CAFE_CLIENT, project_id: PROJECT, status: 'active', created_at: ago(99999) }],
  presence_push_subscriptions: [{ id: PHONE, site_id: STUDIO, user_id: ME, email: 'owner@studio.test', endpoint: 'https://push.example.com/a', p256dh: 'x', auth: 'y', failures: 0 }],
  presence_contacts: [{ id: id('7', 1), site_id: STUDIO, client_id: null, email: 'ana@example.test', name: 'Ana', company: null, deleted_at: null, came_in: null, created_at: ago(5000) }],
  ...x,
});
const reset = (x) => { db.reset(world(x)); mail.length = 0; mailDown = ''; M.forgetMailing(); A.forgetKeptNeeds?.(); };
const notices = (kind) => (db.tables.presence_plan_notices || []).filter((n) => n.kind === kind);
const active = (kind) => notices(kind).filter((n) => n.status === 'active');
const site = { id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence' }, me = () => ({ kind: 'client', userId: ME, email: 'owner@studio.test', tenantId: null, role: 'owner', jwt: 'jwt-owner', requestId: 't' });
// the stand-in's own clock stamps new rows weeks back; the database stamps them now
const stamp = () => { for (const n of db.tables.presence_plan_notices || []) if (String(n.created_at) < ago(60 * 24 * 20)) n.created_at = new Date().toISOString(); };
/** The bell's own list, as every page asks for it. */
const bell = async (s = site) => (await quiet(() => W.buildPortalFeed('jwt-owner', s, me()))).notices.filter((n) => TWO.includes(n.kind));
/** Home, as the studio opens it. */
const member = { agency_id: AGENCY, member_id: id('8', 2), email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: STUDIO };
const home = async () => { A.forgetKeptNeeds?.(); const r = await quiet(() => A.handleAgency(new Request(`https://fn.test/functions/v1/presence/agency/needs-you?fresh=1&today=${TODAY}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/needs-you', 'GET', member, me(), {})); const d = (await r.json()).data || {}; return { rows: [...(d.rows || []), ...(d.rest || [])], news: d.news || [] }; };
const tapped = () => Number(db.tables.presence_push_subscriptions[0].failures || 0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// the tap goes out behind the answer: wait for the count to get there (up to 3 s), then a moment more for one too many
const taps = async (want = 0) => { for (let k = 0; k < 150 && tapped() < want; k++) await wait(20); await wait(80); return tapped(); };

// ═══ B · where each opens ═══
{
  ok('an update held opens the mailing address in Settings', W.noticeHrefFor({ kind: 'update_held', period: `update:${UP}` }) === '/settings.html#mailing', W.noticeHrefFor({ kind: 'update_held', period: `update:${UP}` }));
  ok('to-do emails that couldn’t go open the email address in Settings, not the switches for other alerts', W.noticeHrefFor({ kind: 'reminder_email_failed', period: 'x' }) === '/settings.html#email', W.noticeHrefFor({ kind: 'reminder_email_failed', period: 'x' }));
  ok('both ask for the owner, can be marked done, and are neither money nor the account’s own', TWO.every((k) => F.noticeTier(k) === 'needs_you' && F.noticeDismissible(k, 'x') && !F.noticePriority(k, 'x') && !F.NOTICE_ACCOUNT_KINDS.has(k)));
}

// ═══ C · an update that was held ═══
const update = (siteId = STUDIO, x = {}) => ({ id: UP, site_id: siteId, subject: 'Spring hours', body: 'We open at 8.', audience: 'contacts', status: 'scheduled', scheduled_at: ago(5), updated_at: ago(5), created_at: ago(500), ...x });
const send = async () => { const r = await quiet(() => B.runScheduledBroadcasts(5)); stamp(); return r; };
const row = (n = UP) => db.tables.presence_broadcasts.find((b) => b.id === n);
{
  reset({ presence_broadcasts: [update()] }); await send();
  const n = active('update_held');
  ok('an update with no address for its foot goes back to the drafts, and its owner is told, once', row().status === 'draft' && n.length === 1 && n[0].headline === '“Spring hours” didn’t go out', JSON.stringify([row().status, n]));
  ok('…on their phone too, in words that fit it', (await taps(1)) === 1 && n[0]?.headline.length <= 80 && n[0]?.body.length <= 140, `${tapped()} taps, ${n[0]?.body.length} letters`);
  ok('…why, what to do and where, for the owner or a studio looking at a client’s', n[0]?.body === 'It needs a mailing address at its foot: the law asks every update for one. Add it in Settings, then send the update again.', n[0]?.body);
  const b = await bell(), h = (await home()).rows.filter((r) => r.name === '“Spring hours” didn’t go out');
  ok('…the bell lists it, and a press opens the address', b.length === 1 && b[0].href === '/settings.html#mailing' && b[0].dismissible === true, JSON.stringify(b));
  ok('…and so does Home, in a whole sentence', h.length === 1 && h[0].name === '“Spring hours” didn’t go out' && h[0].what === 'it needs a mailing address at its foot: the law asks every update for one' && h[0].href === '/settings.html#mailing', JSON.stringify(h));
  await send(); await send();
  ok('…later runs say nothing more: one line, one tap', notices('update_held').length === 1 && (await taps(1)) === 1);

  // set again, and still no address: it is news again
  Object.assign(n[0] || {}, { status: 'dismissed', created_at: ago(3000) }); Object.assign(row(), { status: 'scheduled', scheduled_at: ago(1) });
  await send(); const again = notices('update_held');
  ok('set to go again and held again: the same line comes back, as of now, with another tap', again.length === 1 && again[0].status === 'active' && again[0].created_at > ago(5) && (await taps(2)) === 2, JSON.stringify([again.map((x) => [x.status, x.created_at]), tapped()]));

  // the write that puts it back can land and its answer get lost: the owner still hears
  reset({ presence_broadcasts: [update(STUDIO, { status: 'sending' })] });
  const mine = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const r = await mine(url, init); return String(url).includes('presence_broadcasts?id=eq.') && init.method === 'PATCH' ? js({ message: 'lost' }, 503) : r; };
  await quiet(() => B.runClaimedBroadcast(update())); globalThis.fetch = mine;
  ok('an answer lost on the way back to the drafts never makes it silent', row().status === 'draft' && active('update_held').length === 1, JSON.stringify([row().status, notices('update_held').length]));
}
{
  const told = async (x = {}, w = {}) => { reset({ presence_broadcasts: [update()], ...w }); await send(); Object.assign(row(), x); return active('update_held').length; };   // how many lines there were
  for (const [status, words] of [['scheduled', 'set to go again'], ['sending', 'going out'], ['sent', 'sent'], ['canceled', 'canceled']]) {
    const was = await told({ status }), b = await bell();
    ok(`once the update is ${words}, the line is gone for good`, was === 1 && b.length === 0 && active('update_held').length === 0, JSON.stringify([was, b, notices('update_held').map((n) => n.status)]));
  }
  const was = await told(); db.tables.presence_broadcasts = [];
  ok('…and once it is deleted', was === 1 && (await bell()).length === 0 && active('update_held').length === 0);
  await told({}, { presence_broadcasts: [update(), update(STUDIO, { id: UP2, subject: 'Summer hours' })] }); Object.assign(row(UP2), { status: 'sent' });
  ok('…only that update’s: another still waiting keeps its line', (await bell()).map((n) => n.headline).join() === '“Spring hours” didn’t go out', JSON.stringify(await bell()));
  await told(); await bell();
  ok('still a draft with no address: the line stays, however often it is looked at', (await bell()).length === 1 && active('update_held').length === 1);
  for (const t of ['presence_broadcasts', 'presence_settings', 'presence_locations']) { await told(); db.fail.add(t); const b = await bell(); ok(`…and when ${t} can’t be read`, b.length === 1 && active('update_held').length === 1, JSON.stringify(b)); }
}
{
  // the address it waited for, from each place one can come from; asked again at once, though "none" was the answer a moment ago
  const FULL = { address_line1: '1 Example St', address_line2: null, city: 'Testville', region: 'CA', postal_code: '90001' };
  const cafe = { id: CAFE, client_id: CAFE_CLIENT, status: 'live', edition: 'presence' };
  for (const [where, s, add] of [
    ['its own mailing address', site, () => { db.tables.presence_settings[0].mailing_address = BOX; }],
    ['a full address in Business details', site, () => Object.assign(db.tables.presence_locations[0], FULL)],
    ['the address of the studio that looks after it', cafe, () => { db.tables.presence_settings[0].mailing_address = BOX; }],
    ['the platform’s own', site, () => Deno.env.set('PLATFORM_POSTAL_ADDRESS', `Example Studio LLC, ${BOX}`)],
  ]) {
    reset({ presence_broadcasts: [update(s.id)] }); await send(); const before = (await bell(s)).length;
    add(); const after = await bell(s); Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
    ok(`once there is an address (${where}), the line goes at the next look`, before === 1 && after.length === 0 && active('update_held').length === 0, JSON.stringify([before, after]));
  }
  reset({ presence_broadcasts: [update()] }); db.tables.presence_settings[0].mailing_address = 'Testville, CA'; await send();
  ok('a town alone is no address: the line stays', (await bell()).length === 1);

  // saved a second before the update goes: it goes, rather than being held while its line vanishes
  reset({ presence_broadcasts: [update()] }); const none = await M.mailingAddressOf(STUDIO); db.tables.presence_settings[0].mailing_address = BOX; await send();
  ok('an address saved a moment before the update goes is found, and it goes', none?.from === 'none' && row().status === 'sent' && mail.length === 1 && mail[0].html.includes(BOX) && notices('update_held').length === 0, JSON.stringify([none, row().status, mail.length]));
}
{
  // a client's site: the studio hears, in Home's news for that site; the client's phone doesn't
  reset({ presence_broadcasts: [update(CAFE)], presence_push_subscriptions: [{ id: PHONE, site_id: CAFE, user_id: id('9', 9), email: 'cafe@client.test', endpoint: 'https://push.example.com/b', p256dh: 'x', auth: 'y', failures: 0 }] }); await send();
  let news = (await home()).news;
  ok('a client’s update that was held is in Home’s news, by the client’s name, and opens their mailing address', news.length === 1 && news[0].title === 'Corner Cafe: “Spring hours” didn’t go out' && news[0].link === 'Add the address' && news[0].href === `/settings.html?client=${CAFE}#mailing`, JSON.stringify(news));
  ok('…the client’s own phone isn’t tapped about the studio’s set-up', (await taps()) === 0, String(tapped()));
  db.tables.presence_broadcasts.push(update(CAFE, { id: UP2, subject: 'Summer hours' })); await send(); news = (await home()).news;
  ok('…two on one site are one line that counts them', news.length === 1 && news[0].title === '2 updates on Corner Cafe didn’t go out' && news[0].sub === 'The latest: “Summer hours”' && news[0].link === 'Add the address', JSON.stringify(news.map((n) => [n.title, n.sub])));
  Object.assign(row(UP2), { status: 'sent' }); news = (await home()).news;
  ok('…one of them sent: only the other is left, and the sent one’s line is put away', news.length === 1 && news[0].title.includes('Spring hours') && active('update_held').length === 1, JSON.stringify(news.map((n) => n.title)));
  db.fail.add('presence_broadcasts'); ok('…the updates can’t be read: the line stays', (await home()).news.length === 1); db.fail.clear();
  const was = active('update_held').length; db.tables.presence_settings[0].mailing_address = BOX; news = (await home()).news;
  ok('…the studio adds its address, which their updates use too: gone, and put away', was === 1 && news.length === 0 && active('update_held').length === 0, JSON.stringify([was, news.map((n) => n.title)]));
}

// ═══ C2 · an update set for later goes at its time, and one found long after it doesn't ═══
{
  const set = (min, x = {}) => update(STUDIO, { scheduled_at: ago(min), ...x }), box = { presence_settings: [{ site_id: STUDIO, mailing_address: BOX }] };
  reset({ ...box, presence_broadcasts: [set(5), set(-60, { id: UP2, subject: 'Summer hours' })] });
  let r = await send();
  ok('an update set for later goes out at its time, and one whose time hasn’t come waits', r.dispatched === 1 && row().status === 'sent' && mail.map((m) => m.subject).join() === 'Spring hours' && row(UP2).status === 'scheduled', JSON.stringify([r, row().status, mail.length]));
  reset({ ...box, presence_broadcasts: [set(0, { status: 'sending', updated_at: ago(20) })] }); r = await send();
  ok('…one cut off part way is picked up and finished', r.released === 1 && row().status === 'sent' && mail.length === 1, JSON.stringify([r, row().status]));
  reset({ ...box, presence_broadcasts: [set(60 * 11)] }); await send();
  ok('eleven hours late (the run was down for a morning): it still goes', row().status === 'sent' && mail.length === 1 && notices('update_held').length === 0);

  reset({ ...box, presence_broadcasts: [set(60 * 13)] }); r = await send(); let n = active('update_held');
  ok('more than twelve hours late: it doesn’t go out by surprise; back to the drafts, and its owner told', mail.length === 0 && r.failures === 0 && row().status === 'draft' && !row().scheduled_at && n.length === 1 && n[0].headline === '“Spring hours” didn’t go out on time' && n[0].body === 'It’s back in your drafts, so nothing old goes out by surprise. Read it over, then send it again.', JSON.stringify([mail.length, row().status, n]));
  ok('…on their phone too, in words that fit it', (await taps(1)) === 1 && n[0]?.headline.length <= 80 && n[0]?.body.length <= 140);
  let b = await bell(); await bell(); const h = (await home()).rows.filter((x) => x.name === '“Spring hours” didn’t go out on time');
  ok('…it stays while it is a draft, though there is an address, and a press opens the updates', b.length === 1 && b[0].href === '/broadcasts.html' && active('update_held').length === 1 && h.length === 1 && h[0].href === '/broadcasts.html' && h[0].what === 'it’s back in your drafts, so nothing old goes out by surprise', JSON.stringify([b, h]));
  Object.assign(row(), { status: 'scheduled', scheduled_at: ago(1) }); await send(); b = await bell();
  ok('…sent again, it goes, and so does the line', row().status === 'sent' && mail.length === 1 && b.length === 0 && active('update_held').length === 0, JSON.stringify([row().status, b]));

  // late, and no address for its foot either: the address is what it needs first; one line, whichever came first
  reset({ presence_broadcasts: [set(60 * 13)] }); await send(); b = await bell();
  ok('late with no address too: the line is about the address', b.length === 1 && b[0].href === '/settings.html#mailing' && b[0].headline === '“Spring hours” didn’t go out', JSON.stringify(b));
  db.tables.presence_settings[0].mailing_address = BOX; Object.assign(row(), { status: 'scheduled', scheduled_at: ago(60 * 13) }); await send(); b = await bell();
  ok('…held for one reason, then the other: still one line', b.length === 1 && b[0].href === '/broadcasts.html' && active('update_held').length === 1, JSON.stringify([b, active('update_held').map((x) => x.period)]));
  reset({ ...box, presence_broadcasts: [set(60 * 13, { subject: 'A very long subject line about everything we are doing this spring and summer' })] }); await send(); n = active('update_held');
  ok('a long subject is cut, so a phone still says what happened to it', n.length === 1 && n[0].headline.length <= 80 && n[0].headline.startsWith('“A very long subject') && n[0].headline.endsWith('…” didn’t go out on time'), n[0]?.headline);
  reset({ ...box, presence_broadcasts: [{ ...set(60 * 13), site_id: CAFE }] }); await send(); const news = (await home()).news;
  ok('a client’s, late: Home’s news says so and opens their updates', news.length === 1 && news[0].title === 'Corner Cafe: “Spring hours” didn’t go out on time' && news[0].link === 'Read it over' && news[0].href === `/broadcasts.html?client=${CAFE}`, JSON.stringify(news));
  // Send now is the owner's own press: an old time on the row never holds it
  reset({ ...box, presence_broadcasts: [set(60 * 24 * 40, { status: 'sending' })] }); await quiet(() => B.runClaimedBroadcast(row()));
  ok('Send now goes, however long ago it was first set for', row().status === 'sent' && mail.length === 1, JSON.stringify([row().status, mail.length]));
}

// ═══ D · the emails about to-dos ═══
const todo = (n, x = {}) => ({ id: id('6', n), site_id: STUDIO, deal_id: null, contact_id: null, client_id: null, title: `Call number ${n}`, due_date: '2026-12-20', status: 'open', assigned_to: null, deleted_at: null, created_at: ago(9999), ...x });
const DAY = 86_400_000;
const remind = async (times = 1, day = 0) => { for (let k = 0; k < times; k++) await quiet(() => LC.runDealTaskReminders(20, Date.parse(NOW) + day * DAY)); };   // the sweep runs every 15 minutes; an email is tried three times
{
  reset({ presence_deal_tasks: [todo(1)] }); mailDown = 'hello@studio.test'; await remind(3); stamp();
  const n = active('reminder_email_failed');
  ok('the emails about your to-dos can’t be sent: one line, once they are given up on', n.length === 1 && n[0].headline === 'Your to-do reminders couldn’t be emailed' && n[0].body === 'Check the email address in Settings. The to-dos themselves are on your To-dos page.', JSON.stringify(n));
  const b = await bell(), h = (await home()).rows.filter((r) => r.name === 'Your to-do reminders couldn’t be emailed');
  ok('…on the bell and on Home, opening the address they go to', b.length === 1 && b[0].href === '/settings.html#email' && h.length === 1 && h[0].what === 'check the email address in Settings' && h[0].href === '/settings.html#email', JSON.stringify([b, h]));
  db.tables.presence_deal_tasks.push(todo(2, { due_date: '2026-12-21' })); await remind(3, 1); stamp();
  const later = await bell();
  ok('the next day too: still one line, the newest', notices('reminder_email_failed').length === 2 && later.length === 1 && later[0].period.endsWith('2026-12-22') && active('reminder_email_failed').length === 1, JSON.stringify([later, notices('reminder_email_failed').map((x) => [x.period, x.status])]));
  mailDown = ''; db.tables.presence_deal_tasks.push(todo(3, { due_date: '2026-12-22' })); await remind(1, 2);
  ok('an email gets through: the line goes by itself', later.length === 1 && mail.length === 1 && active('reminder_email_failed').length === 0 && (await bell()).length === 0, JSON.stringify([mail.length, active('reminder_email_failed')]));
}
{
  // the address changed in Settings, or in Business details: both save it here
  reset({ presence_deal_tasks: [todo(1)] }); mailDown = 'hello@studio.test'; await remind(3);
  const save = (body) => quiet(() => I.handlePutIdentity(new Request('https://fn.test/functions/v1/presence/identity', { method: 'PUT', body: JSON.stringify(body) }), D.svc, site, me(), {}));
  const phone = await save({ phone: '555-0100' }), kept = active('reminder_email_failed').length;
  const email = await save({ email: 'new@studio.test' });
  ok('changing the email address takes the line away; changing the phone number doesn’t', phone.status === 200 && kept === 1 && email.status === 200 && active('reminder_email_failed').length === 0, JSON.stringify([phone.status, kept, email.status, active('reminder_email_failed').length]));
}
{
  // a teammate's own go to them. The business's address is refused here too: an email theirs refuses may go there instead
  const theirs = (x = {}) => todo(1, { assigned_to: PAT, ...x });
  reset({ presence_deal_tasks: [theirs()] }); mailDown = 'studio.test'; await remind(3); stamp();
  let b = await bell();
  ok('a teammate’s couldn’t be sent: it says whose, and opens Team', b.length === 1 && b[0].headline === 'Pat Reed’s to-do reminders couldn’t be emailed' && b[0].body === 'Check their email address in Settings, Team. The to-dos themselves are on the To-dos page.' && b[0].href === '/settings.html#team', JSON.stringify(b));
  mailDown = 'pat@studio.test'; db.tables.presence_deal_tasks.push(todo(2)); await remind(1);
  ok('…your own getting through doesn’t take theirs away', mail.length === 1 && mail[0].to.includes('hello@studio.test') && active('reminder_email_failed').length === 1, JSON.stringify([mail.map((m) => m.to), active('reminder_email_failed').length]));
  mailDown = 'studio.test'; db.tables.presence_deal_tasks.push(todo(3)); await remind(3); stamp(); b = await bell();
  ok('…both failing on one day are two lines, one each', b.map((n) => n.headline).sort().join(' | ') === 'Pat Reed’s to-do reminders couldn’t be emailed | Your to-do reminders couldn’t be emailed', JSON.stringify(b.map((n) => n.headline)));
  mailDown = 'hello@studio.test'; db.tables.presence_deal_tasks.push(theirs({ id: id('6', 4) })); await remind(1); b = await bell();
  ok('…theirs getting through takes away theirs alone', b.map((n) => n.headline).join() === 'Your to-do reminders couldn’t be emailed', JSON.stringify(b.map((n) => n.headline)));
  reset({ presence_deal_tasks: [theirs()] }); db.tables.presence_agency_members[1].display_name = null; mailDown = 'studio.test'; await remind(3); b = await bell();
  ok('…a teammate with no name on file is “A teammate”, never an empty name', b.length === 1 && b[0].headline === 'A teammate’s to-do reminders couldn’t be emailed', JSON.stringify(b));
}

// ═══ E · a yearly plan about to renew ═══
{
  const plan = (x = {}) => ({ id: id('5', 1), client_id: OWNER, product: 'presence', plan: 'presence', status: 'active', term: 'annual', cancel_at_period_end: false, current_period_end: '2027-01-10T20:00:00.000Z', ...x });
  const look = async (times = 1) => { for (let k = 0; k < times; k++) { await quiet(() => LC.runRenewalReminders()); await wait(20); } return [notices('renewal_reminder').length, mail.length]; };
  reset({ presence_entitlements: [plan()] }); const first = await look(3), n = notices('renewal_reminder')[0], m = mail[0];
  ok('a yearly plan that renews in 20 days: one line and one email, however often the run looks', first.join() === '1,1' && n.headline.endsWith('plan renews January 10, 2027') && m.to.includes('hello@studio.test') && m.subject === n.headline, JSON.stringify([first, n, m?.subject]));
  // builder item 928: eight more lines about the plan opened the website's Business details, and three opened Today
  const PLAN = ['capacity', 'trial_ending', 'trial_ended', 'payment_trouble', 'account_lapsed', 'winddown_reminder', 'win_back', 'deletion_requested'];
  ok('928: every line about the plan opens Settings, Your plan', PLAN.every((k) => W.noticeHref(k) === '/settings.html#billing'), JSON.stringify(PLAN.map((k) => [k, W.noticeHref(k)])));
  ok('928: “says they paid” opens the invoices, where Confirm is; an agreement about to end, the documents; a retainer’s line with no deal in it, the Pipeline', W.noticeHref('client_said_paid') === '/invoices.html' && W.noticeHref('agreement_renewal') === '/documents.html' && W.noticeHref('retainer_status') === '/pipeline.html', JSON.stringify(['client_said_paid', 'agreement_renewal', 'retainer_status'].map((k) => W.noticeHref(k))));
  ok('…both open the plan in Settings, not Today or the page a studio’s clients sign in at', W.noticeHref('renewal_reminder') === '/settings.html#billing' && /href="[^"]*\/settings\.html#billing"/.test(m?.html || '') && !/portal\.html/.test(m?.html || ''), JSON.stringify([W.noticeHref('renewal_reminder'), /href="[^"]*"[^>]*>Review/.exec(m?.html || '')?.[0]]));
  pinClock('2027-01-05T20:00:00.000Z', { ticking: true }); const last = await look(2); pinClock(NOW, { ticking: true });
  ok('…and once more in its last week', last.join() === '2,2' && mail[1].subject.endsWith('plan renews on January 10, 2027'), JSON.stringify([last, mail.map((x) => x.subject)]));
  const none = []; for (const x of [{ term: 'monthly' }, { term: null }, { cancel_at_period_end: true }, { current_period_end: '2027-02-10T20:00:00.000Z' }]) { reset({ presence_entitlements: [plan(x)] }); none.push((await look()).join()); }
  ok('a monthly plan, one on trial, one set to end and one more than a month off are left alone', none.every((x) => x === '0,0'), JSON.stringify(none));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
