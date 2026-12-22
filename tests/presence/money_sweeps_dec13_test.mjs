// ── Money fixes from the Dec 13 2026 review, part 6: reminders and sweeps ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_sweeps_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// L03 #4  two clients' agreements ending the same day each get their reminder (the key names the agreement)
// L03 #3  the studio's "a retainer card didn't go through" email is sent before Stripe's message is answered
// 03 #1   one site's unanswered enquiries no longer silence the day-later nudge for every other site
// L03 #6  the quiet-enquiry follow-ups read only the sites that turned them on, so a busy site with the
//         switch off can't push an owed follow-up out of the read
// L05 #5  an estimate sent at 5:30 PM in Burbank is good through Dec 31 there, and every place says Dec 31
// (L04 #1 and L03 #5, the approval reminders, are proved in approval_reminders_test.mjs, parts A and C)
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13w');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
// the suite holds dates, so its clock stands still: Sunday Dec 13 2026, 10 AM in Burbank, moving on from there
const restoreClock = pinClock('2026-12-13T18:00:00Z', { ticking: true });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const world = { mail: [], mailDelay: 0, sub: null, longestNoticeRead: 0 };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname === 'api.resend.com') {
    if (world.mailDelay) await new Promise((r) => setTimeout(r, world.mailDelay));   // the mail service takes a moment
    const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject, html: b.html }); return jres(200, { id: 'm' });
  }
  if (u.hostname === 'api.stripe.com') return world.sub ? jres(200, world.sub) : jres(404, { error: { message: 'No such subscription' } });
  if (u.pathname === '/rest/v1/presence_plan_notices' && (init.method || 'GET').toUpperCase() === 'GET') world.longestNoticeRead = Math.max(world.longestNoticeRead, u.href.length);
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const L = await import(`${P}/commerce/lifecycle.ts`);
const { applyRetainerSync } = await import(`${P}/commerce/retainers.ts`);
const { estimateExpiresAt } = await import(`${P}/lib/estimates.ts`);
const { estimateDetails } = await import(`${P}/lib/documents.ts`);
const { quoteExpiryCopy } = await import(`${P}/lib/follow_ups.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const OTHER = { id: '11111111-1111-4111-8111-111111111112', client_id: '22222222-2222-4222-8222-222222222223' };
const DEAL = '33333333-3333-4333-8333-333333333333';
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }, { id: OTHER.id, client_id: OTHER.client_id }],
    clients: [{ id: STUDIO.client_id, name: 'Test Studio', email: 'owner@studio.example' }, { id: OTHER.client_id, name: 'Busy Client', email: 'owner@busy.example' }, { id: '88888888-2222-4222-8222-888888888888', name: 'Approver Co', email: 'approver@client.example' }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }, { site_id: OTHER.id, business_name: 'Busy Client', email: 'owner@busy.example' }],
    presence_locations: [{ site_id: STUDIO.id, timezone: 'America/Los_Angeles' }],
    presence_contracts: o.contracts || [], presence_deals: o.deals || [], presence_form_submissions: o.enquiries || [], presence_settings: o.settings || [],
    presence_plan_notices: o.notices || [], presence_deal_events: [], presence_contacts: [], presence_approvals: o.approvals || [],
    presence_projects: [{ id: '77777777-7777-4777-8777-777777777777', site_id: STUDIO.id, name: 'Website', client_visible: true, deleted_at: null }],   // builder item 954: nobody is chased about a project that isn't theirs to see
    presence_service_links: [{ id: crypto.randomUUID(), agency_site_id: STUDIO.id, project_id: '77777777-7777-4777-8777-777777777777', customer_client_id: '88888888-2222-4222-8222-888888888888', status: 'active', created_at: '2026-06-01T00:00:00Z' }],
  });
  Object.assign(world, { mail: [], mailDelay: 0, sub: null, longestNoticeRead: 0 });
}
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

// ═══ L03 #4 · two agreements ending the same day ═══
{
  const agreement = (id, title) => ({ id, site_id: STUDIO.id, deal_id: null, title, status: 'signed', deleted_at: null, created_at: '2026-01-05T00:00:00Z', terms_snapshot: { term_end: '2026-12-31' } });
  seed({ contracts: [agreement('44444444-4444-4444-8444-444444444441', 'Harbor Yoga care'), agreement('44444444-4444-4444-8444-444444444442', 'Corner Café care')] });
  const r = await quiet(() => L.runAgreementRenewalReminders(50));
  const lines = db.tables.presence_plan_notices.filter((n) => n.kind === 'agreement_renewal');
  ok('L03 #4: both agreements ending Dec 31 get their 30-day reminder (was one between them)', r.reminded === 2 && lines.length === 2 && lines.some((n) => /Harbor Yoga/.test(n.headline)) && lines.some((n) => /Corner Café/.test(n.headline)), JSON.stringify(lines.map((n) => n.period)));
  const again = await quiet(() => L.runAgreementRenewalReminders(50));
  ok('L03 #4: …and each once', again.reminded === 0);
}

// ═══ L03 #3 · the card-failed email is waited for ═══
{
  const META = { purpose: 'service_retainer', kind: 'service_retainer', deal_id: DEAL, site_id: STUDIO.id };
  seed({ deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Care plan', stage: 'won', retainer: { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_w', stripe_customer_id: 'cus_w', current_period_end: '2027-01-05T00:00:00.000Z', canceled_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }, deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }] });
  world.sub = { id: 'sub_w', object: 'subscription', status: 'past_due', customer: 'cus_w', metadata: META, items: { data: [{ current_period_end: 1_798_761_600, price: { unit_amount: 30000, recurring: { interval: 'month' } } }] } };
  world.mailDelay = 40;
  await quiet(() => applyRetainerSync('invoice.payment_failed', { id: 'in_w', object: 'invoice', subscription: 'sub_w', customer: 'cus_w', status: 'open', metadata: META, parent: { subscription_details: { metadata: META, subscription: 'sub_w' } } }));
  ok('L03 #3: by the time Stripe’s message is answered, the studio’s "card didn’t go through" email has gone (was started and left: a coin flip)', world.mail.some((m) => m.to.includes('owner@studio.example')), JSON.stringify(world.mail.map((m) => m.subject)));
}

// ═══ 03 #1 · one site's unanswered enquiries don't silence the others ═══
{
  const lead = (i, site, age) => ({ id: `55555555-5555-4555-8555-${String(i).padStart(12, '0')}`, site_id: site, form_kind: 'contact', name: `Person ${i}`, email: `p${i}@example.com`, status: 'new', spam: false, created_at: ago(age) });
  const busy = Array.from({ length: 25 }, (_, i) => lead(i + 1, OTHER.id, 2 + i * 0.1));   // a client who never opens their Inbox
  const mine = lead(99, STUDIO.id, 26 / 24);                                             // the studio's own enquiry, 26 hours old
  seed({ enquiries: [...busy, mine] });
  await quiet(() => L.runLeadFollowups(20));   // the first run nudges 20 of the busy site's
  const second = await quiet(() => L.runLeadFollowups(20));
  const nudgedMine = db.tables.presence_plan_notices.some((n) => n.kind === 'lead_followup' && n.period.startsWith(`lead:${mine.id}:`));
  ok('03 #1: the studio’s own 26-hour-old enquiry gets its day-later nudge although another site has 25 waiting (was never, until those aged out)', nudgedMine, JSON.stringify({ second, nudged: db.tables.presence_plan_notices.filter((n) => n.kind === 'lead_followup').length }));
  ok('03 #1: …and nobody is nudged twice in the week', db.tables.presence_plan_notices.filter((n) => n.kind === 'lead_followup').length === 26);
}

// ═══ L03 #6 · the quiet-enquiry follow-ups read only the sites that use them ═══
{
  const lead = (i, site, age) => ({ id: `66666666-6666-4666-8666-${String(i).padStart(12, '0')}`, site_id: site, form_kind: 'contact', name: `Person ${i}`, email: `q${i}@example.com`, phone: '', message: 'Hello', status: 'new', spam: false, fields: {}, created_at: ago(age) });
  const busy = Array.from({ length: 210 }, (_, i) => lead(i + 1, OTHER.id, 1.5));   // newer, on a site with the switch off
  const owed = lead(999, STUDIO.id, 4);                                             // 4 days old: its first follow-up is due
  seed({ enquiries: [...busy, owed], settings: [{ site_id: STUDIO.id, enquiry_followups: true }, { site_id: OTHER.id, enquiry_followups: false }] });
  const r = await quiet(() => L.runEnquiryFollowups(20));
  ok('L03 #6: the follow-up owed on the switched-on site goes, though 210 newer enquiries sit on a site with it off (was never read)', r.sent === 1 && world.mail.some((m) => m.to.includes('q999@example.com')), JSON.stringify({ r, mail: world.mail.map((m) => m.to) }));
}

// ═══ L05 #5 · an estimate's last day ═══
{
  const sentAt = Date.parse('2026-12-02T01:30:00Z');   // 5:30 PM on Dec 1 in Burbank
  const until = estimateExpiresAt(sentAt, 'America/Los_Angeles');
  ok('L05 #5: good through the end of Dec 31 in Burbank (was 5:30 PM on Dec 31, filed under Jan 1)', until === '2027-01-01T07:59:59.000Z', until);
  const details = estimateDetails({ status: 'sent', sent_at: '2026-12-02T01:30:00Z', expires_at: until }, 'America/Los_Angeles');
  ok('L05 #5: the page and the PDF say "Good until Dec 31, 2026" (was "Jan 1, 2027")', details.includes('Good until Dec 31, 2026'), JSON.stringify(details));
  const mail = quoteExpiryCopy('estimate', 'Spring menu photos', until, 'America/Los_Angeles');
  ok('L05 #5: the heads-up email says December 31 too, and not "a week from now" (it goes any time in the last week)', /Good until December 31/.test(mail.subject) && !/a week from now/.test(mail.line), JSON.stringify(mail));
}

// ═══ PR 696 review · 50 approvals past their last reminder can't stop the rest ═══
{
  const PROJ = '77777777-7777-4777-8777-777777777777';
  const ap = (i, due) => ({ id: `99999999-9999-4999-8999-${String(i).padStart(12, '0')}`, site_id: STUDIO.id, project_id: PROJ, title: `File ${i}`, due_date: due, last_reminded_at: null, status: 'pending', client_visible: true, deleted_at: null });
  seed({ approvals: [...Array.from({ length: 50 }, (_, i) => ap(i + 1, '2026-11-13')), ap(99, '2026-12-14')] });
  db.tables.presence_projects = [{ id: PROJ, site_id: STUDIO.id, name: 'New website', status: 'active', client_visible: true, deleted_at: null }];   // the job asks since builder item 1003
  const runs = [];
  for (let k = 0; k < 3; k++) runs.push(await quiet(() => L.runApprovalReminders(50)));
  ok('review: 50 approvals a month overdue (past their day-7 reminder) don’t fill the read: the one due tomorrow is reminded (was 0 in three runs)', runs.reduce((n, r) => n + r.reminded, 0) === 1 && world.mail.some((m) => /File 99/.test(m.subject)), JSON.stringify(runs));
}
// ═══ PR 696 review · the follow-up ledger's address stays under the limit ═══
{
  const lead = (i, age) => ({ id: `66666666-6666-4666-8666-${String(i).padStart(12, '0')}`, site_id: STUDIO.id, form_kind: 'contact', name: `Person ${i}`, email: `r${i}@example.com`, phone: '', message: 'Hello', status: 'new', spam: false, fields: {}, created_at: ago(age) });
  seed({ enquiries: Array.from({ length: 120 }, (_, i) => lead(i + 1, 4)), settings: [{ site_id: STUDIO.id, enquiry_followups: true }] });
  const r = await quiet(() => L.runEnquiryFollowups(20));
  ok('review: with 120 enquiries owed a follow-up, every ledger read stays far under the ~8 KB address limit, and 20 go', r.sent === 20 && world.longestNoticeRead > 0 && world.longestNoticeRead < 6000, JSON.stringify({ r, longest: world.longestNoticeRead }));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 6 (reminders and sweeps): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
