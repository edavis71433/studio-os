// ── Sales item 214: with a second person on the team, alerts and to-dos reach the right person ──
//   deno run --allow-read --allow-env --allow-net tests/presence/alerts_owner_214_test.mjs
// Every alert email went to the business's one address whoever owned the deal or to-do; "Follow up on"
// from a deal's call log made a to-do with no owner, which landed on the business owner's list; and people
// were named by the start of their email ("info@" became "Info"). Now an alert about a teammate's own deal,
// to-do or request goes to them; the follow-up is the caller's; and each seat can carry a name.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T18:00:00Z', { ticking: true });   // 10 am Pacific

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001', MATE = 'aaaaaaaa-0000-4000-8000-000000000002', STRANGER = 'aaaaaaaa-0000-4000-8000-000000000003';
const AGENCY = 'cccccccc-0000-4000-8000-000000000001', OTHER_AGENCY = 'cccccccc-0000-4000-8000-000000000002';
const SITE = '11111111-1111-4111-8111-111111111111', OWNER_CLIENT = 'c0000000-0000-4000-8000-000000000001';
const DEAL = 'dddddddd-0000-4000-8000-000000000001';
const M1 = 'bbbbbbbb-0000-4000-8000-000000000001', M2 = 'bbbbbbbb-0000-4000-8000-000000000002', M3 = 'bbbbbbbb-0000-4000-8000-000000000003';
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_335');
Deno.env.set('VAPID_PUBLIC_KEY', 'BPtest-public-key');   // so taps are attempted: a test device's keys fail to encrypt, which counts on its row
Deno.env.set('VAPID_PRIVATE_KEY', 'test-private-key');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: OWNER, email: 'eric@studio.test' }, 'jwt-mate': { id: MATE, email: 'info@studio.test' } } });
const inner = globalThis.fetch;
const mails = [], stripe = {}, refuses = new Set(), down = new Set();
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com')) { const b = init.body ? JSON.parse(String(init.body)) : {}; mails.push({ to: [].concat(b.to || []).join(','), subject: b.subject || '', html: b.html || '' }); if (down.has([].concat(b.to || []).join(','))) return new Response(JSON.stringify({ message: 'no' }), { status: 422, headers: { 'Content-Type': 'application/json' } }); return new Response(JSON.stringify({ id: 'em' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.stripe.com/') && refuses.has(new URL(u).pathname.split('/').pop())) return new Response(JSON.stringify({ error: { message: 'down' } }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.stripe.com/')) { const o = stripe[new URL(u).pathname.split('/').pop()]; return new Response(JSON.stringify(o || { object: 'list', data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return inner(url, init);
};
const world = () => ({
  presence_sites: [{ id: SITE, client_id: OWNER_CLIENT }],
  clients: [{ id: OWNER_CLIENT, name: 'Bright Studio', email: 'eric@studio.test', contact_email: null }],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }, { id: OTHER_AGENCY, name: 'Elsewhere', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }],
  presence_agency_members: [
    { id: M1, agency_id: AGENCY, email: 'eric@studio.test', user_id: OWNER, role: 'owner', status: 'active', display_name: null, created_at: '2026-01-01T00:00:00Z' },
    { id: M2, agency_id: AGENCY, email: 'info@studio.test', user_id: MATE, role: 'account_manager', status: 'active', display_name: 'Maya Ortiz', created_at: '2026-02-01T00:00:00Z' },
    { id: M3, agency_id: OTHER_AGENCY, email: 'stranger@else.test', user_id: STRANGER, role: 'account_manager', status: 'active', display_name: null, created_at: '2026-02-01T00:00:00Z' },
  ],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'New website for Corner Café', stage: 'proposal', assigned_to: MATE, contact_id: null, converted_client_id: null, deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }],
  presence_deal_tasks: [], presence_deal_events: [], presence_plan_notices: [], presence_settings: [], suppressed_emails: [], presence_email_months: [],
});

// two phones with taps on: the owner's, filed under the studio's site (the site its person signed in to), and
// the teammate's, filed under the site they sign in to. A tap tried on one bumps its failures (test keys never
// encrypt), so failures counts the taps each phone got.
const DEV = { 'owner phone': 'd0000000-0000-4000-8000-000000000001', 'teammate phone': 'd0000000-0000-4000-8000-000000000002' };
const devices = () => [
  { id: DEV['owner phone'], site_id: SITE, user_id: OWNER, email: 'eric@studio.test', endpoint: 'https://push.example.com/a', p256dh: 'x', auth: 'y', failures: 0 },
  { id: DEV['teammate phone'], site_id: '22222222-2222-4222-8222-222222222222', user_id: MATE, email: 'info@studio.test', endpoint: 'https://push.example.com/b', p256dh: 'x', auth: 'y', failures: 0 },
];
const taps = () => Object.fromEntries(Object.entries(DEV).map(([k, id]) => [k, Number((db.tables.presence_push_subscriptions || []).find((d) => d.id === id)?.failures || 0)]));
const settle = () => new Promise((r) => setTimeout(r, 150));

const T = await import('../../supabase/functions/presence/lib/team_owner.ts');
const B = await import('../../supabase/functions/presence/lib/service_bridge.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const L = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');

// ═══ 1. whose address an alert goes to ═══
db.reset(world());
{
  ok('a teammate’s own: their address, and their name', JSON.stringify(await T.teammateAddress(SITE, MATE)) === JSON.stringify({ email: 'info@studio.test', name: 'Maya Ortiz' }));
  ok('the business owner’s own: the business’s address, as before', (await T.teammateAddress(SITE, OWNER)) === null);
  ok('someone on another studio’s team: never', (await T.teammateAddress(SITE, STRANGER)) === null);
  ok('nobody: the business’s address', (await T.teammateAddress(SITE, null)) === null);
  mails.length = 0;
  await B.emailOperator(SITE, 'Follow up on New website', '<p>x</p>', 'deal_followup', undefined, { owner: MATE });
  await B.emailOperator(SITE, 'Follow up on Old deal', '<p>x</p>', 'deal_followup', undefined, { owner: OWNER });
  await B.emailOperator(SITE, 'A support request is waiting', '<p>x</p>', 'support_aging');
  ok('an alert about the teammate’s deal goes to the teammate', mails[0] && mails[0].to === 'info@studio.test', JSON.stringify(mails));
  const WHY = /This was for <b>Maya Ortiz &lt;b&gt;<\/b>, but it couldn’t be sent to their email address/;
  ok('…with nothing said of anybody else’s address', !mails.some((m) => /This was for/.test(m.html)));
  const usual = mails.splice(0);
  db.tables.presence_agency_members[1].display_name = 'Maya Ortiz <b>'; down.add('info@studio.test');
  const went = await B.emailOperator(SITE, 'Follow up on New website', '<p>x</p>', 'deal_followup', undefined, { owner: MATE });
  db.tables.presence_agency_members[1].display_name = null;
  await B.emailOperator(SITE, 'Follow up on New website', '<p>x</p>', 'deal_followup', undefined, { owner: MATE });
  const hello = mails.filter((m) => m.to === 'hello@studio.test'), first = mails.find((m) => m.to === 'info@studio.test');
  ok('one a teammate’s address refuses goes to the business, and its first words say who it was for and where to check', went && hello.length === 2 && WHY.test(hello[0].html) && /Settings, Team/.test(hello[0].html) && hello[0].html.includes('<p>x</p>') && !/This was for/.test(first.html), JSON.stringify(mails));
  ok('…a teammate with no name on file is “a teammate”', /This was for <b>a teammate<\/b>/.test(hello[1]?.html || ''), hello[1]?.html);
  down.clear(); mails.splice(0, mails.length, ...usual); db.tables.presence_agency_members[1].display_name = 'Maya Ortiz';
  ok('the owner’s, and one nobody owns, go to the business’s address as before', mails[1]?.to === 'hello@studio.test' && mails[2]?.to === 'hello@studio.test', JSON.stringify(mails));
}

// ═══ 2. to-do reminders: one email per person, each about their own ═══
{
  db.reset(world());
  const today = '2026-12-12';
  db.tables.presence_deal_tasks = [
    { id: 'eeeeeeee-0000-4000-8000-000000000001', site_id: SITE, deal_id: DEAL, title: 'Send the revised quote', due_date: today, status: 'open', assigned_to: MATE, deleted_at: null },
    { id: 'eeeeeeee-0000-4000-8000-000000000002', site_id: SITE, deal_id: DEAL, title: 'Book the photographer', due_date: today, status: 'open', assigned_to: null, deleted_at: null },
  ];
  db.tables.presence_push_subscriptions = devices();
  mails.length = 0;
  const r = await L.runDealTaskReminders(20, Date.parse('2026-12-12T18:00:00Z'));
  await settle();
  const toMate = mails.filter((m) => m.to === 'info@studio.test'), toBiz = mails.filter((m) => m.to === 'hello@studio.test');
  ok('two to-dos due, two owners: two emails', r.nudged === 2 && mails.length === 2, JSON.stringify({ r, mails }));
  ok('…the teammate’s to-do goes to the teammate, the one nobody owns to the business', toMate.length === 1 && toBiz.length === 1, JSON.stringify(mails));
  ok('…and one tap each: the business’s list to the owner’s phone, the teammate’s to the teammate’s phone', JSON.stringify(taps()) === JSON.stringify({ 'owner phone': 1, 'teammate phone': 1 }), JSON.stringify(taps()));
}

// ═══ 2b. the owner's own and the ones nobody owns: one email, never two to the same address ═══
{
  db.reset(world());
  const today = '2026-12-12';
  const GONE = 'aaaaaaaa-0000-4000-8000-000000000009';   // someone who has left the team: no seat now
  db.tables.presence_deal_tasks = [
    { id: 'eeeeeeee-0000-4000-8000-000000000011', site_id: SITE, deal_id: DEAL, title: 'Call the printer', due_date: today, status: 'open', assigned_to: OWNER, deleted_at: null },
    { id: 'eeeeeeee-0000-4000-8000-000000000012', site_id: SITE, deal_id: DEAL, title: 'Book the photographer', due_date: today, status: 'open', assigned_to: null, deleted_at: null },
    { id: 'eeeeeeee-0000-4000-8000-000000000013', site_id: SITE, deal_id: DEAL, title: 'Send the menu proofs', due_date: today, status: 'open', assigned_to: GONE, deleted_at: null },
  ];
  db.tables.presence_push_subscriptions = devices();
  mails.length = 0;
  const r = await L.runDealTaskReminders(20, Date.parse('2026-12-12T18:00:00Z'));
  await settle();
  ok('one owned by the business owner, one by nobody and one by someone who left: one email to the business', r.nudged === 3 && mails.length === 1 && mails[0].to === 'hello@studio.test' && /3 to-dos are due/.test(mails[0].subject), JSON.stringify({ r, mails }));
  ok('…and one tap, on the owner’s phone only', JSON.stringify(taps()) === JSON.stringify({ 'owner phone': 1, 'teammate phone': 0 }), JSON.stringify(taps()));
}

// ═══ 2c. sales item 335: an alert that names its deal goes to that deal's owner; the renewal reminder and the money alerts do ═══
{
  db.reset(world());
  mails.length = 0;
  await B.emailOperator(SITE, 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: DEAL });
  await B.emailOperator('22222222-2222-4222-8222-222222222222', 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: DEAL });   // another studio's deal: its owner isn't read
  db.tables.presence_deals[0].assigned_to = OWNER;
  await B.emailOperator(SITE, 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: DEAL });
  await B.emailOperator(SITE, 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: null });
  ok('a deal’s alert goes to its owner; the business owner’s, and one on no deal, to the business', JSON.stringify(mails.map((m) => m.to)) === JSON.stringify(['info@studio.test', 'hello@studio.test', 'hello@studio.test']), JSON.stringify(mails));
  db.reset(world());
  const soon = new Date(Date.now() + 6 * 86400_000).toISOString().slice(0, 10);
  db.tables.presence_contracts = [{ id: 'eeeeeeee-0000-4000-8000-000000000021', site_id: SITE, deal_id: DEAL, title: 'Care agreement', status: 'signed', terms_snapshot: { term_end: soon }, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }];
  mails.length = 0;
  const r = await L.runAgreementRenewalReminders(20);
  ok('the agreement-renewal reminder goes to the deal’s owner', r.reminded === 1 && mails.length === 1 && mails[0].to === 'info@studio.test', JSON.stringify({ r, mails }));
  const inv = { id: 'eeeeeeee-0000-4000-8000-000000000031', site_id: SITE, deal_id: DEAL, title: 'Website', description: '', amount_cents: 50000, currency: 'usd', purpose: 'invoice', stripe_url: null, processing_since: null, payment_for: null, link_gen: 1, deleted_at: null, created_at: '2026-12-01T00:00:00Z' };
  db.reset({ ...world(), presence_invoices: [{ ...inv, status: 'paid', paid_at: new Date().toISOString(), paid_ref: 'manual' }], presence_contracts: [] });
  mails.length = 0;
  await (await import('../../supabase/functions/presence/routes/commerce.ts')).invoicePaidEcho(inv.id);
  ok('“Payment received” goes to the deal’s owner', mails.some((m) => /received/.test(m.subject) && m.to === 'info@studio.test') && !mails.some((m) => m.to === 'hello@studio.test'), JSON.stringify(mails));
  db.reset({ ...world(), presence_invoices: [{ ...inv, status: 'open' }], presence_contracts: [] });
  mails.length = 0;
  await (await import('../../supabase/functions/presence/routes/invoice_bounced.ts')).tellBounced(inv.id);
  ok('…and so does a bank payment that didn’t go through', mails.length === 1 && mails[0].to === 'info@studio.test', JSON.stringify(mails));
}

// ═══ 2d. what can only be answered in Stripe always reaches the business, whoever owns the deal ═══
{
  // a teammate has no Stripe sign-in, and a dispute has a deadline: the business hears first, the deal's owner too
  const INV = 'eeeeeeee-0000-4000-8000-000000000041', now = Math.floor(Date.now() / 1000), both = ['hello@studio.test', 'info@studio.test'];
  const paid = { id: INV, site_id: SITE, deal_id: DEAL, title: 'Website', description: '', amount_cents: 100000, currency: 'usd', purpose: 'invoice', status: 'paid', paid_ref: 'pi_test1aaaa', paid_at: new Date().toISOString(), deleted_at: null, created_at: '2026-12-01T00:00:00Z' };
  stripe.ch_test1aaaa = { id: 'ch_test1aaaa', object: 'charge', amount: 100000, amount_refunded: 0, disputed: true, currency: 'usd', payment_intent: 'pi_test1aaaa', payment_method_details: { type: 'card' }, metadata: {}, livemode: false, created: now - 86400 };
  stripe.du_test1aaaa = { id: 'du_test1aaaa', object: 'dispute', amount: 100000, charge: 'ch_test1aaaa', payment_intent: 'pi_test1aaaa', currency: 'usd', created: now, reason: 'product_not_received', status: 'needs_response', evidence_details: { due_by: now + 14 * 86400, has_evidence: false, past_due: false, submission_count: 0 }, balance_transactions: [], payment_method_details: { type: 'card', card: { brand: 'visa' } }, livemode: false, metadata: {} };
  const { syncDispute } = await import('../../supabase/functions/presence/commerce/charge_returns.ts');
  const { applyRetainerSync } = await import('../../supabase/functions/presence/commerce/retainers.ts');
  const open = async (assigned_to) => { db.reset({ ...world(), presence_invoices: [{ ...paid }], presence_money_returns: [] }); db.tables.presence_deals[0].assigned_to = assigned_to; mails.length = 0; await syncDispute('du_test1aaaa'); return mails.map((m) => m.to); };
  const mates = await open(MATE);
  ok('a dispute on a teammate’s deal goes to the business’s address, and to the teammate too', JSON.stringify(mates) === JSON.stringify(both), JSON.stringify(mails));
  const none = await open(null);
  ok('…on a deal nobody owns: the business, once', JSON.stringify(none) === JSON.stringify(['hello@studio.test']), JSON.stringify(mails));
  db.reset(world());
  db.tables.presence_deals[0].retainer = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_main', stripe_customer_id: 'cus_1' };
  mails.length = 0;
  await applyRetainerSync('customer.subscription.created', { id: 'sub_twice', object: 'subscription', status: 'active', customer: 'cus_1', metadata: { deal_id: DEAL, site_id: SITE } });
  ok('a client charged by two subscriptions: the business and the teammate', JSON.stringify(mails.map((m) => m.to)) === JSON.stringify(both), JSON.stringify(mails));
}

// ═══ 2e. a client's own cancel that leaves a second approval charging: that reaches the business too ═══
{
  const CLIENT = 'c0000000-0000-4000-8000-000000000002', HOME = '33333333-3333-4333-8333-333333333333';
  const { handleClientRetainerCancel } = await import('../../supabase/functions/presence/routes/client_retainers.ts');
  const cancel = async (extra) => {
    db.reset(world());
    Object.assign(db.tables.presence_deals[0], { converted_client_id: CLIENT, stage: 'won', retainer: { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_main', stripe_customer_id: 'cus_1', extra_subscription_ids: extra } });
    stripe.sub_main = { id: 'sub_main', status: 'canceled' };
    mails.length = 0;
    const r = await handleClientRetainerCancel(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), { id: HOME, client_id: CLIENT }, { kind: 'client', userId: STRANGER, email: 'sam@cafe.test', jwt: 'j', requestId: 't' }, DEAL, {});
    return r.status;
  };
  refuses.add('sub_twice');
  const half = await cancel(['sub_twice']);
  ok('a $300 a month retainer approved twice, and Stripe stops only one: the business hears it, and the teammate', half === 502 && JSON.stringify(mails.map((m) => m.to)) === JSON.stringify(['hello@studio.test', 'info@studio.test']), JSON.stringify([half, mails]));
  refuses.clear();
  const clean = await cancel([]);
  ok('…a cancel that stopped everything goes to the deal’s owner, as before', clean === 200 && JSON.stringify(mails.map((m) => m.to)) === JSON.stringify(['info@studio.test']), JSON.stringify([clean, mails]));
}

// ═══ 2f. a deal or money alert goes to a teammate only when their role opens deals and money ═══
{
  const inv = { id: 'eeeeeeee-0000-4000-8000-000000000051', site_id: SITE, deal_id: DEAL, title: 'Website', description: '', amount_cents: 109500, currency: 'usd', purpose: 'invoice', status: 'paid', paid_ref: 'manual', stripe_url: null, processing_since: null, payment_for: null, link_gen: 1, deleted_at: null, created_at: '2026-12-01T00:00:00Z' };
  const { invoicePaidEcho } = await import('../../supabase/functions/presence/routes/commerce.ts');
  const as = (role) => { db.tables.presence_agency_members.find((m) => m.id === M2).role = role; };
  const to = () => JSON.stringify(mails.map((m) => m.to)), biz = JSON.stringify(['hello@studio.test']), mate = JSON.stringify(['info@studio.test']);
  for (const [role, want] of [['designer', biz], ['support', biz], ['read_only', biz], ['developer', biz], ['content_strategist', biz], ['admin', mate], ['account_manager', mate]]) {
    db.reset({ ...world(), presence_invoices: [{ ...inv, paid_at: new Date().toISOString() }], presence_contracts: [] }); as(role); mails.length = 0;
    await invoicePaidEcho(inv.id);
    ok(`“Payment received, $1,095.00” on a deal a ${role.replace('_', ' ')} owns goes to ${want === biz ? 'the business' : 'them'}`, to() === want && /1,095/.test(mails[0].subject), JSON.stringify(mails));
  }
  db.reset(world()); as('designer'); mails.length = 0;
  await B.emailOperator(SITE, 'A dispute', '<p>x</p>', 'dispute_opened', undefined, { deal: DEAL, business: true });
  ok('…a dispute sends them no copy either', to() === biz, JSON.stringify(mails));
  db.reset(world()); as('designer'); mails.length = 0;
  await B.emailOperator(SITE, 'They passed on the proposal', '<p>x</p>', 'proposal_declined', undefined, { owner: MATE, deal: DEAL });
  ok('…nor does a proposal declined or signed', to() === biz, JSON.stringify(mails));
  db.reset(world()); as('designer'); mails.length = 0;
  db.tables.presence_settings = [{ site_id: SITE, deal_nudges: true, deal_nudge_days: 7 }];
  await L.runDealFollowups(20);
  ok('…and neither does “Follow up on” a quiet deal go to them', to() === biz, JSON.stringify(mails));
  db.reset(world()); as('designer'); mails.length = 0;
  db.tables.presence_deal_tasks = [{ id: 'eeeeeeee-0000-4000-8000-000000000052', site_id: SITE, deal_id: DEAL, title: 'Draw the logo', due_date: '2026-12-13', status: 'open', assigned_to: MATE, deleted_at: null }];
  await L.runDealTaskReminders(20, Date.parse('2026-12-13T20:00:00Z'));
  await B.emailOperator(SITE, 'A support request is waiting', '<p>x</p>', 'support_aging', undefined, { owner: MATE });
  ok('a to-do and a request still go to whoever they are for', to() === JSON.stringify(['info@studio.test', 'info@studio.test']), JSON.stringify(mails));
}

// ═══ 3. "Follow up on" from a deal's call log: the caller owns the to-do ═══
{
  db.reset(world());
  const mate = { kind: 'client', userId: MATE, email: 'info@studio.test', jwt: 'jwt-mate', requestId: 't' };
  const req = new Request(`https://fn.test/functions/v1/presence/sales/deals/${DEAL}/activity`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'call', body: 'Talked about the menu', follow_up: '2026-12-15', follow_up_title: 'Follow up with Sam' }) });
  const res = await S.handleSalesDealActivity(req, { id: SITE, client_id: OWNER_CLIENT }, mate, DEAL, {});
  const t = db.tables.presence_deal_tasks[0];
  ok('the follow-up to-do is the caller’s, not nobody’s', res.status === 201 && t && t.assigned_to === MATE && t.title === 'Follow up with Sam' && t.due_date === '2026-12-15', JSON.stringify(t));
}

// ═══ 4. each seat's own name ═══
{
  db.reset(world());
  const mateMember = { agency_id: AGENCY, member_id: M2, email: 'info@studio.test', role: 'support', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
  const mateP = { kind: 'client', userId: MATE, email: 'info@studio.test', jwt: 'jwt-mate', requestId: 't' };
  const patch = (id, body, who = mateMember) => A.handleAgency(new Request(`https://fn.test/functions/v1/presence/agency/members/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), `/agency/members/${id}`, 'PATCH', who, mateP, {});
  const list = await (await A.handleAgency(new Request('https://fn.test/functions/v1/presence/agency/members'), '/agency/members', 'GET', mateMember, mateP, {})).json();
  ok('the team list names each seat (or says it has no name yet)', list.data.find((m) => m.id === M2)?.name === 'Maya Ortiz' && list.data.find((m) => m.id === M1)?.name === '', JSON.stringify(list.data));
  const mine = await patch(M2, { display_name: '  Maya  O. <b>' });
  ok('anyone may name themself (cleaned)', mine.status === 200 && db.tables.presence_agency_members.find((m) => m.id === M2).display_name === 'Maya O. b', JSON.stringify(await mine.json()));
  const theirs = await patch(M1, { display_name: 'Boss' });
  ok('…but not someone else, without managing the team', theirs.status === 403 && db.tables.presence_agency_members.find((m) => m.id === M1).display_name === null);
  const role = await patch(M2, { role: 'owner' });
  const own = await patch(M2, { display_name: 'Maya Ortiz' }, { ...mateMember, member_id: M1, email: 'eric@studio.test', role: 'owner' });
  ok('an owner may set a teammate’s name (sales item 335)', own.status === 200 && db.tables.presence_agency_members.find((m) => m.id === M2).display_name === 'Maya Ortiz');
  ok('naming yourself doesn’t open your own role to change', role.status === 403);
  // builder item 935: the set-password page says whose password it sets, by the name on their own seat
  const who = async (ask, member = mateMember) => (await (await A.handleAgency(new Request('https://fn.test/functions/v1/presence/agency/me' + ask), '/agency/me', 'GET', member, mateP, {})).json()).data;
  const asked = await who('?name=1'), nameless = await who('?name=1', { ...mateMember, member_id: M1 });
  ok('who am I: the name on your own seat, when it’s asked for; "" when there is none', asked.name === 'Maya Ortiz' && asked.email === 'info@studio.test' && nameless.name === '' && !('name' in await who('')), JSON.stringify([asked, nameless]));
  const answering = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('/presence_agency_members?') ? new Response('{"message":"down"}', { status: 500 }) : answering(url, init);
  const unread = await who('?name=1');
  globalThis.fetch = answering;
  ok('…and a name that can’t be read is no name, never a refusal', unread.name === '' && unread.email === 'info@studio.test', JSON.stringify(unread));
}

console.log(`\n════ SALES 214 (alerts and to-dos to the right person, names): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
