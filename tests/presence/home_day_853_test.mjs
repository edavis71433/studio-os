// ── Home's one list goes by the day where the reader is, wherever it is read (builder item 853) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/home_day_853_test.mjs
// Live on Dec 21 2026 at 5:44 PM in Burbank, a client's Home said "Yesterday" for lines the studio's Home called
// "Today": it asked for the list without saying which day it is, so London's day answered. Plan my week and Sites read
// the same list the same way. The real routes run on the fake database, with the clock at 9 AM and at 5:44 PM Pacific,
// for readers in Burbank, New York and Sydney. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', AGENCY = 'cccccccc-0000-4000-8000-000000000001', SITE = '11111111-1111-4111-8111-111111111111';
const OWN = 'c0000000-0000-4000-8000-000000000000', CC = 'c0000000-0000-4000-8000-000000000001', CS = '5ee00000-0000-4000-8000-000000000001', PJ = 'b0000000-0000-4000-8000-000000000001';
const DEAL = 'd0000000-0000-4000-8000-000000000001', INV = '1e000000-0000-4000-8000-000000000001', OLD = '2026-06-01T00:00:00.000Z';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } } });
const A = await import('../../supabase/functions/presence/agency/routes.ts');
const D = await import('../../supabase/functions/presence/lib/do_next.ts');
const N = await import('../../supabase/functions/presence/agency/needs_you.ts');
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE };

// one client: wrote at `wrote`, their website last changed at `changed`, and an invoice and a deal's next step due on Dec 21
const world = ({ wrote, changed }) => ({
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE }],
  presence_agency_members: [{ id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: OLD }],
  presence_agency_clients: [{ site_id: CS, agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: OLD, portal_only: false }],
  presence_sites: [{ id: SITE, client_id: OWN, status: 'live', edition: 'presence' }, { id: CS, client_id: CC, status: 'live', edition: 'presence', last_published_at: OLD, last_change_at: changed }],
  clients: [{ id: OWN, name: 'Bright Studio', email: 'owner@studio.test' }, { id: CC, name: 'Harbor Lane Bakery', email: 'owner1@client.test' }],
  presence_service_links: [{ agency_site_id: SITE, customer_site_id: CS, customer_client_id: CC, project_id: PJ, status: 'active', created_at: OLD }],
  presence_projects: [{ id: PJ, site_id: SITE, name: 'Bakery website', client_id: CC, status: 'active', client_visible: true, deleted_at: null }],
  presence_project_events: [{ id: 'e0000000-0000-4000-8000-000000000001', site_id: SITE, project_id: PJ, kind: 'message', detail: { from: 'client' }, client_visible: true, created_at: wrote }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery care', stage: 'proposal', converted_client_id: CC, converted_site_id: CS, contact_id: null, next_step: 'Call the bakery', next_step_at: '2026-12-21', deleted_at: null, assigned_to: null, updated_at: OLD, created_at: OLD }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, number: 11, title: 'Deposit', amount_cents: 60000, currency: 'usd', purpose: 'service', status: 'open', deleted_at: null, due_date: '2026-12-21', stripe_url: 'https://pay.example.test/x', first_sent_at: OLD, link_gen: 1, processing_since: null, payment_for: null, recurring_id: null, send_on_due: false, created_at: OLD }],
  presence_settings: [{ site_id: SITE }, { site_id: CS }],
  ...Object.fromEntries(['contacts', 'presence_contacts', 'presence_identity', 'presence_approvals', 'presence_deal_tasks', 'presence_tasks', 'presence_support_requests', 'presence_support_messages', 'presence_site_members', 'presence_thread_reads', 'presence_activity_reads', 'presence_plan_notices', 'presence_moments', 'presence_publishes', 'presence_infra_plans', 'presence_connection_writes', 'presence_media', 'presence_section_comments', 'presence_item_shares', 'presence_form_submissions', 'presence_entitlements', 'presence_needs_snoozes', 'presence_connections', 'presence_scheduled_publishes', 'presence_locations', 'presence_appointments', 'presence_estimates', 'presence_recurring_invoices', 'presence_reserved', 'presence_sales_templates'].map((t) => [t, []])),
});
const call = (path, method = 'GET', body) => quiet(async () => { const r = await A.handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'x-dds-user-jwt': 'jwt-owner', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), path.split('?')[0], method, member, principal, {}); return { status: r.status, data: (await r.json().catch(() => null))?.data || {} }; });

// what a browser there sends at that moment: its own day, and its minutes behind London
const reader = (zone, at) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return `today=${day}&tzo=${Math.round((Date.parse(at) - Date.parse(`${day}T${p.hour}:${p.minute}:00Z`)) / 60_000)}`;
};
const LA = 'America/Los_Angeles', NY = 'America/New_York', SYD = 'Australia/Sydney';
const NINE = '2026-12-21T17:00:00.000Z', EVE = '2026-12-22T01:44:00.000Z', LATE = '2026-12-22T05:30:00.000Z';   // Pacific: 9 AM, 5:44 PM and 9:30 PM on Dec 21 (12:30 AM on the 22nd in New York)
ok('the readers this test makes up send what their browsers do', reader(LA, EVE) === 'today=2026-12-21&tzo=480' && reader(NY, LATE) === 'today=2026-12-22&tzo=300' && reader(SYD, NINE) === 'today=2026-12-22&tzo=-660', [reader(LA, EVE), reader(NY, LATE), reader(SYD, NINE)].join(' '));

/** The same list from every place that reads it: Home, the client's Home, the client's Home after Done, and Plan my week. */
async function lists(at, zone, facts) {
  const restore = pinClock(at), q = reader(zone, at);
  try {
    const fresh = () => { db.reset(world(facts)); A.forgetKeptNeeds?.(); };
    fresh(); const home = (await call(`/agency/needs-you?fresh=1&${q}`)).data;
    fresh(); const dn = (await call(`/agency/sites/${CS}/do-next?${q}`)).data;
    fresh(); const after = (await call(`/agency/sites/${CS}/do-next/decide?${q}`, 'POST', { key: 'reviews:pending', decision: 'done', title: 'x' })).data;
    fresh(); const week = (await call(`/agency/week?${q}`)).data;
    const mine = [...(home.rows || []), ...(home.rest || [])].filter((r) => r.site_id === CS), up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const of = (items) => Object.fromEntries((items || []).filter((i) => i.home).map((i) => [i.key.split(':')[0], `${i.title} | ${i.sub}`]));
    return { home: Object.fromEntries(mine.map((r) => [r.key.split(':')[0], `${up(r.what)} | ${r.when}`])), dn: of(dn.items), after: of(after.items), week: Object.fromEntries((week.clients || []).flatMap((c) => c.items).map((i) => [i.key.split(':')[0], up(i.what)])) };
  } finally { restore(); }
}
const said = (l, k) => `${k}: Home "${l.home[k]}", the client's Home "${l.dn[k]}", after Done "${l.after[k]}", My week "${l.week[k]}"`;

// ═══ 5:44 PM in Burbank: today's lines are today's ═══
{
  const l = await lists(EVE, LA, { wrote: '2026-12-21T23:00:00.000Z', changed: '2026-12-22T00:50:00.000Z' });   // 3 PM and 4:50 PM
  ok('5:44 PM in Burbank: a message from 3 PM reads Today on a client’s Home', /\| Today$/.test(l.dn.message || ''), said(l, 'message'));
  ok('…and still does once something there is marked done', /\| Today$/.test(l.after.message || ''), said(l, 'message'));
  ok('…a website changed at 4:50 PM reads “Last change today”', /Last change today$/.test(l.dn.publish || ''), said(l, 'publish'));
  ok('…an invoice due today is due today, not a day late', /is due today/.test(l.dn.money || ''), said(l, 'money'));
  ok('…on Plan my week too', /is due today/.test(l.week.money || '') && /is due today/.test(l.week.deal || ''), `${said(l, 'money')}; ${said(l, 'deal')}`);
  ok('…and a client’s Home says what the studio’s Home says, line for line', JSON.stringify(l.dn) === JSON.stringify(l.home) && JSON.stringify(l.after) === JSON.stringify(l.home), JSON.stringify([l.home, l.dn, l.after]));
}
// ═══ 9 AM in Burbank: last evening's lines are yesterday's ═══
{
  const l = await lists(NINE, LA, { wrote: '2026-12-21T16:00:00.000Z', changed: '2026-12-21T04:00:00.000Z' });   // 8 AM today; 8 PM last evening
  ok('9 AM in Burbank: a message from 8 AM reads Today', /\| Today$/.test(l.dn.message || ''), said(l, 'message'));
  ok('…and a website changed at 8 PM last evening reads “Last change yesterday”', /Last change yesterday$/.test(l.dn.publish || ''), said(l, 'publish'));
  ok('…the same on the studio’s Home', JSON.stringify(l.dn) === JSON.stringify(l.home), JSON.stringify([l.home, l.dn]));
}
// ═══ a business in another time zone: its own day, not Burbank's or London's ═══
{
  const facts = { wrote: '2026-12-21T23:00:00.000Z', changed: '2026-12-22T00:50:00.000Z' };
  const eve = await lists(EVE, NY, facts), ny = await lists(LATE, NY, facts), la = await lists(LATE, LA, facts);
  ok('New York at 8:44 PM: a message from 6 PM there reads Today', /\| Today$/.test(eve.dn.message || ''), said(eve, 'message'));
  ok('New York at 12:30 AM on the 22nd: it reads Yesterday, and the invoice is a day late', /\| Yesterday$/.test(ny.dn.message || '') && /overdue by 1 day/.test(ny.dn.money || ''), `${said(ny, 'message')}; ${said(ny, 'money')}`);
  ok('…while in Burbank, at that same moment, it is still Today and due today', /\| Today$/.test(la.dn.message || '') && /is due today/.test(la.dn.money || ''), `${said(la, 'message')}; ${said(la, 'money')}`);
  const syd = await lists('2026-12-21T22:00:00.000Z', SYD, { wrote: '2026-12-21T20:00:00.000Z', changed: '2026-12-21T12:00:00.000Z' });   // 9 AM on the 22nd there; 7 AM that day; 11 PM the evening before
  ok('Sydney at 9 AM on the 22nd: a message from 7 AM reads Today, a change from 11 PM the evening before reads yesterday', /\| Today$/.test(syd.dn.message || '') && /Last change yesterday$/.test(syd.dn.publish || ''), `${said(syd, 'message')}; ${said(syd, 'publish')}`);
}
// ═══ the holiday line says today and tomorrow by the same day ═══
{
  const F = { siteId: CS, needs: [], health: null, search: null, reviews: null, ai: null, ideas: [] }, at = '2026-12-25T05:30:00.000Z', title = (today) => D.composeDoNext(F, { decided: {} }, at, today).items.find((i) => i.source === 'holiday')?.title || '';
  ok('12:30 AM on Christmas Day in New York reads “is today”, and 9:30 PM on Christmas Eve in Burbank “is tomorrow”', /is today: are you open/.test(title('2026-12-25')) && /is tomorrow: are you open/.test(title('2026-12-24')), `${title('2026-12-25')} / ${title('2026-12-24')}`);
  ok('…and with no day sent it goes by Burbank’s, as before', /is tomorrow/.test(title(undefined)), title(undefined));
}
// ═══ a day or a clock that can't be is left alone, and an older page reads as before ═══
{
  const restore = pinClock(EVE);
  try {
    const ask = async (q) => { db.reset(world({ wrote: '2026-12-21T23:00:00.000Z', changed: OLD })); A.forgetKeptNeeds?.(); const r = await call(`/agency/sites/${CS}/do-next${q}`); return [r.status, (r.data.items || []).find((i) => i.key.startsWith('message:'))?.sub].join(' '); };
    ok('an older page that sends nothing is answered as before', (await ask('')) === '200 Yesterday', await ask(''));
    for (const q of ['?today=2031-01-01&tzo=480', '?today=soon&tzo=99999', '?today=2026-12-21&tzo=abc', '?today=2026-12-21&tzo=1e3']) ok(`nonsense is answered too: ${q}`, /^200 (Today|Yesterday)$/.test(await ask(q)), await ask(q));
  } finally { restore(); }
  ok('a plain date has no hour, so no clock moves it', N.ago('2026-12-21', '2026-12-21', 480) === 'today' && N.ago('2026-12-20', '2026-12-21', 480) === 'yesterday');
}
// ═══ nobody asks for this list without saying the day and the clock ═══
{
  const pages = []; for (const f of Deno.readDirSync(new URL('../../', import.meta.url))) if (f.isFile && /\.(html|js)$/.test(f.name)) pages.push(f.name);
  const asks = [], mute = [];
  for (const p of pages.sort()) {
    const t = read(p);
    for (const m of t.matchAll(/['"`]\/agency\/(?:needs-you(?![\w/])|week(?![\w/]))|\/do-next(?:\/decide)?(?=['"`?])/g)) {
      const line = t.slice(t.lastIndexOf('\n', m.index) + 1, t.indexOf('\n', m.index)), near = t.slice(m.index, m.index + 170);
      if (/^\s*(\/\/|\*|<!--)/.test(line)) continue;
      asks.push(p);
      if (!((near.includes('today=') && near.includes('tzo=')) || /\b(dayQ|bellDay)\(\)/.test(near))) mute.push(`${p}: ${near.slice(0, 80)}`);
    }
  }
  ok(`every page that reads Home’s list says its day and its clock (${asks.length} reads on ${new Set(asks).size} pages)`, asks.length >= 10 && !mute.length, mute.join(' | '));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
