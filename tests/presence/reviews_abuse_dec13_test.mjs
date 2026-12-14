// ── Round eight: nobody can pour reviews into a site ───────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/reviews_abuse_dec13_test.mjs
// The sixth full review (Dec 13 2026), L14 #4: the public review send needed only a site id. It had
// no cap by the day, never checked the site (one in the Trash or being deleted took reviews), made a
// customer record from any typed name and email, and emailed the owner, marked critical, for each.
// Drives the real routes/reviews.ts on the in-memory PostgREST with a counting rate limiter and a
// clock that moves a minute between sends.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = '5e000000-0000-4000-8000-000000000001', CLIENT = 'c1000000-0000-4000-8000-000000000001';
const db = installFakePostgrest();
Deno.env.set('RESEND_KEY', 'test-resend-key');
// the clock stands still between sends, and moves on by hand (clock.mjs, the one way suites pin it)
let now = Date.parse('2026-12-14T12:00:00Z');
let unpin = pinClock(now);
const moveOn = (ms) => { unpin(); now += ms; unpin = pinClock(now); };
const hits = new Map(), mails = [];
const fake = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) {
    const b = JSON.parse(String(init.body));
    const k = `${b.p_bucket}|${b.p_window}`;
    hits.set(k, (hits.get(k) || 0) + 1);
    return new Response(JSON.stringify(hits.get(k) <= b.p_max), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.startsWith('https://api.resend.com/')) { mails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};
const R = await import('../../supabase/functions/presence/routes/reviews.ts');
const seed = (over = {}) => { db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
  presence_identity: [{ site_id: SITE, business_name: 'Corner Bakery', email: 'owner@bakery.example' }],
  presence_agency_clients: [], presence_contacts: [], presence_reviews: [], presence_plan_notices: [],
  ...over,
}); hits.clear(); mails.length = 0; };
let ip = 0;
// builder item 690: the review form's time ticket, issued a minute before the send as the page would
const { issueTicket } = await import('../../supabase/functions/presence/lib/form_check.ts');
const send = async (b = {}, from = `203.0.113.${++ip % 250}`) => {
  b = { _t: await issueTicket(SITE, Math.floor(Date.now() / 1000) - 60), ...b };
  moveOn(61_000);   // a minute later: the per-minute limits never decide here
  const r = await R.handleReviewSubmit(new Request(`https://fn.test/functions/v1/presence/reviews/${SITE}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': from, 'x-forwarded-for': from }, body: JSON.stringify({ name: 'Sam Rivera', email: 'sam@customer.example', rating: 5, body: 'Lovely bread and kind people.', ...b }) }), SITE, {});
  return { status: r.status, body: await r.json().catch(() => null) };
};
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 5)); };

// ═══ 1. the site is checked, as the review page checks it ═══
{
  seed({ presence_agency_clients: [{ site_id: SITE, agency_id: 'a1', status: 'active', trashed_at: '2026-12-01T00:00:00Z' }] });
  const trashed = await send();
  ok('a site in the Trash takes no review', trashed.status === 404 && !db.tables.presence_reviews.length, JSON.stringify(trashed));
  seed({ presence_sites: [{ id: SITE, client_id: CLIENT, status: 'deleting', edition: 'presence' }] });
  ok('…nor one being deleted', (await send()).status === 404 && !db.tables.presence_reviews.length);
  seed({ presence_sites: [] });
  ok('…nor one that is gone', (await send()).status === 404);
}
// ═══ 2. no customer record until the owner approves ═══
{
  seed();
  const r = await send();
  await settle();
  ok('a review sent: kept for the owner, and no customer made from what was typed', r.status === 200 && db.tables.presence_reviews.length === 1 && !db.tables.presence_contacts.length, JSON.stringify(db.tables.presence_contacts));
  const id = db.tables.presence_reviews[0].id;
  const a = await R.handleReviewApprove({ id: SITE, client_id: CLIENT }, id, { kind: 'client' }, {});
  const c = db.tables.presence_contacts[0];
  ok('approved: now they are a customer, linked to their review', a.status === 200 && c?.email === 'sam@customer.example' && db.tables.presence_reviews[0].contact_id === c.id, JSON.stringify({ c, r: db.tables.presence_reviews[0] }));
}
// ═══ 3. a cap by the day ═══
{
  seed();
  const answers = [];
  for (let i = 0; i < R.REVIEWS_PER_SITE_DAY + 5; i++) answers.push((await send({ email: `p${i}@customer.example` })).status);
  const taken = answers.filter((s) => s === 200).length;
  ok(`one site takes ${R.REVIEWS_PER_SITE_DAY} a day, however many addresses send them`, taken === R.REVIEWS_PER_SITE_DAY && answers.slice(-5).every((s) => s === 429) && db.tables.presence_reviews.length === R.REVIEWS_PER_SITE_DAY, `${taken} taken`);
  seed();
  const one = [];
  for (let i = 0; i < R.REVIEWS_PER_IP_DAY + 3; i++) one.push((await send({}, '198.51.100.7')).status);
  ok(`one address sends ${R.REVIEWS_PER_IP_DAY} a day`, one.filter((s) => s === 200).length === R.REVIEWS_PER_IP_DAY && one.slice(-3).every((s) => s === 429), JSON.stringify(one));
}
// ═══ 3b. the coordinator's review of PR 697: junk doesn't use up a business's day ═══
{
  seed();
  for (let i = 0; i < R.REVIEWS_PER_SITE_DAY + 5; i++) await send({ body: '' });           // fails the checks
  for (let i = 0; i < 10; i++) await send({ _hp: 'bot' });                              // the honeypot
  const real = await send({ email: 'real@customer.example' });
  await settle();   // its bell line and email finish here, not in the next section
  ok('45 posts that fail the checks and 10 bots later, a real review still gets in', real.status === 200 && db.tables.presence_reviews.length === 1, `${real.status} ${JSON.stringify(real.body)}`);
}
// ═══ 4. one email to the owner in a quiet ten minutes; the bell has each ═══
{
  seed();
  for (let i = 0; i < 3; i++) { await send({ email: `q${i}@customer.example` }); await settle(); }
  ok('three reviews in three minutes: one email to the owner', mails.length === 1, String(mails.length));
  ok('…and a line on the bell for each', db.tables.presence_plan_notices.filter((n) => n.kind === 'new_review').length === 3, JSON.stringify(db.tables.presence_plan_notices.map((n) => n.kind + ':' + n.period)));
  moveOn(11 * 60_000);
  await send({ email: 'later@customer.example' }); await settle();
  ok('…ten quiet minutes later, the next one is emailed', mails.length === 2, String(mails.length));
}

unpin();
const passed = results.filter(Boolean).length;
console.log(`\n════ REVIEWS ABUSE (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
