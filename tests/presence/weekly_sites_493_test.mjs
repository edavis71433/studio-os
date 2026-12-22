// ── Builder item 493: the Monday email says what changed across the studio's client websites ──
//   deno run --allow-read --allow-env --allow-net tests/presence/weekly_sites_493_test.mjs
//
// The weekly email told the owner about the platform and their own business, and nothing about
// the clients' websites. It now lists each one that had anything this week, from the events the
// bell counts (enquiries, bookings, new reviews, publishes, and 15-minute checks it didn't answer),
// busiest first, and counts the quiet ones. The email is captured by fake_pgrst, never sent.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-07T17:00:00.000Z';   // a Monday, nine in the morning in Burbank: when the email goes (builder item 751)
pinClock(NOW);
Deno.env.set('RESEND_KEY', 're_test');   // read when the mail module loads: captured, never sent
Deno.env.set('OPS_ALERT_EMAIL', 'owner@studio.test');
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const L = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

// ═══ 1. the pure fold ═══
{
  const sites = [{ id: 'a', name: 'Bluebird Bakery' }, { id: 'b', name: 'Pine & Pour' }, { id: 'c', name: 'Harbor Dental' }, { id: 'd', name: 'Oak & Iron' }];
  const w = L.weekAcrossSites(sites, { publishes: ['a', 'a'], enquiries: ['a', 'a', 'a', 'b'], bookings: ['b'], reviews: ['a'], missed: [{ site_id: 'c', missed: 3 }, { site_id: 'd', missed: 1 }] });
  ok('a website that missed checks goes first, then the busiest', w.lines[0] === 'Harbor Dental: didn’t answer 3 of the 15-minute checks.' && w.lines[1] === 'Bluebird Bakery: 3 enquiries, 1 new review, 2 publishes.' && w.lines[2] === 'Pine & Pour: 1 enquiry, 1 booking.', JSON.stringify(w.lines));
  ok('one missed check is a blip, so that website counts as quiet', w.lines.length === 3 && w.quiet === 1);
  const none = L.weekAcrossSites(sites, { publishes: [], enquiries: [], bookings: [], reviews: [], missed: [] });
  ok('a quiet week lists nothing and counts every website', none.lines.length === 0 && none.quiet === 4);
}

// ═══ 2. the Monday email ═══
{
  const A = 'aaaaaaaa-0000-4000-8000-000000000001', OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';
  const S1 = '11111111-1111-4111-8111-111111111111', S2 = '22222222-2222-4222-8222-222222222222', S3 = '33333333-3333-4333-8333-333333333333', THEIRS = '44444444-4444-4444-8444-444444444444', PORTAL = '55555555-5555-4555-8555-555555555555';
  const recent = '2026-12-05T10:00:00Z', old = '2026-11-20T10:00:00Z';
  const world = () => ({
    presence_ops_state: [{ id: 1, last_digest_at: null }],
    presence_agency_members: [{ agency_id: A, email: 'owner@studio.test', role: 'owner', status: 'active' }, { agency_id: OTHER, email: 'someone@else.test', role: 'owner', status: 'active' }],
    presence_agency_clients: [
      { agency_id: A, site_id: S1, status: 'active', portal_only: false }, { agency_id: A, site_id: S2, status: 'active', portal_only: false },
      { agency_id: A, site_id: S3, status: 'trashed', portal_only: false }, { agency_id: A, site_id: PORTAL, status: 'active', portal_only: true },
      { agency_id: OTHER, site_id: THEIRS, status: 'active', portal_only: false },
    ],
    presence_identity: [{ site_id: S1, business_name: 'Bread & Butter' }, { site_id: S2, business_name: 'Pine & Pour' }, { site_id: THEIRS, business_name: 'Another Studio’s Client' }],
    presence_publishes: [{ site_id: S1, status: 'live', created_at: recent }, { site_id: S1, status: 'failed', created_at: recent }, { site_id: S1, status: 'live', created_at: old }, { site_id: THEIRS, status: 'live', created_at: recent }],
    presence_form_submissions: [{ site_id: S1, spam: false, status: 'new', created_at: recent }, { site_id: S1, spam: true, status: 'new', created_at: recent }],
    presence_appointments: [{ site_id: S1, created_at: recent }],
    presence_reviews: [],
    presence_uptime_days: [{ site_id: S2, day: '2026-12-03', checks: 96, ok_checks: 96 }],
    presence_entitlements: [], presence_deals: [], presence_invoices: [], presence_deal_events: [], presence_money_returns: [],
  });
  const mail = () => db.log.filter((c) => c.method === 'POST' && c.url.startsWith('/emails')).map((c) => String(c.body?.html || '')).pop() || '';
  db.reset(world());
  await L.runWeeklyDigest();
  const html = mail();
  ok('the email has the block, for this studio’s client websites only', html.includes('Your clients’ websites this week') && html.includes('Bread &amp; Butter: 1 enquiry, 1 booking, 1 publish.') && !html.includes('Another Studio'), html.slice(html.indexOf('Your clients'), html.indexOf('Your clients') + 300));
  ok('…never a spam enquiry, a failed or older publish, a website in the Trash or a portal-only workspace', !html.includes('2 enquiries') && !html.includes('2 publishes') && /One other website was quiet\./.test(html));
  db.reset(world()); db.fail.add('presence_appointments');
  await L.runWeeklyDigest();
  ok('a read that failed leaves the block out, never a week that reads quiet', mail().length > 0 && !mail().includes('Your clients’ websites this week') && !mail().includes('quiet'));
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ THE MONDAY EMAIL'S WEBSITES, ITEM 493: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
