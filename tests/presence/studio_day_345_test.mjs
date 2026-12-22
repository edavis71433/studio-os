// ── A moment is told as the studio's own day, in an agreement and in "Paid another way? Tell us" (sales item 345) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_day_345_test.mjs
// Live on Dec 21 2026 at 4:12 PM Pacific, an agreement for the client to sign read "in the proposal they accepted on
// Dec 22, 2026" under "Effective date: December 21, 2026": the day was cut from the accept's UTC stamp. "Tell us"
// took tomorrow's date for the same reason. The page's own code and the real route are run, at 4:12 PM and at 9 AM
// Pacific, for a studio in Burbank and one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } }); const inner = globalThis.fetch;
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
let zoneDown = false;
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url); if (url.includes('/rpc/rate_hit')) return js(true); if (zoneDown && url.includes('presence_locations')) return js({ message: 'down' }, 503); return url.includes('/rest/v1/') || url.includes('/auth/v1/') ? inner(u, i) : js({}); };
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
const { signDocToken } = await import('../../supabase/functions/presence/lib/documents.ts').then(async (m) => (m.signDocToken ? m : await import('../../supabase/functions/presence/routes/sales.ts')));
const kit = new Function(`${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn { niceDay, agreementFromProposal, docPlaceholderValues };`)();
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const at = async (iso, fn) => { const back = pinClock(iso); try { return await fn(); } finally { back(); } };
const LA = 'America/Los_Angeles', NY = 'America/New_York';
const EVENING = '2026-12-22T00:12:00+00:00', MORNING = '2026-12-21T17:00:00+00:00', LATE = '2026-12-22T06:30:00+00:00';   // 4:12 PM, 9 AM and 10:30 PM Pacific, all on Dec 21; LATE is 1:30 AM on Dec 22 in New York

// ═══ the agreement ═══
const accepted = (decided_at) => ({ id: 'p', title: 'Bakery site', status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at });
const written = (iso, tz) => at(iso.replace('+00:00', 'Z'), () => ({ on: (/they accepted on ([^;]+);/.exec(kit.agreementFromProposal(accepted(iso), tz)) || [])[1], effective: kit.docPlaceholderValues({}, {}, '', undefined, tz).today }));
for (const [name, iso, tz, short, long] of [
  ['4:12 PM Pacific, a Burbank studio', EVENING, LA, 'Dec 21, 2026', 'December 21, 2026'],
  ['9 AM Pacific, a Burbank studio', MORNING, LA, 'Dec 21, 2026', 'December 21, 2026'],
  ['4:12 PM Pacific, a New York studio', EVENING, NY, 'Dec 21, 2026', 'December 21, 2026'],
  ['10:30 PM Pacific, a Burbank studio', LATE, LA, 'Dec 21, 2026', 'December 21, 2026'],
  ['the same moment for a New York studio, where it is already the 22nd', LATE, NY, 'Dec 22, 2026', 'December 22, 2026'],
]) { const w = await written(iso, tz); ok(`accepted and drafted at ${name}: both dates in the agreement are ${short}`, w.on === short && w.effective === long, JSON.stringify(w)); }
ok('no time zone on file: Pacific, as the effective date does', kit.niceDay(EVENING) === 'Dec 21, 2026' && kit.niceDay(EVENING, '') === 'Dec 21, 2026' && kit.niceDay(EVENING, 'Not/AZone') === 'Dec 21, 2026', kit.niceDay(EVENING));
ok('a date with no time is the day it says, in any zone', [undefined, LA, NY, 'Asia/Tokyo', 'Pacific/Honolulu'].every((z) => kit.niceDay('2026-12-31', z) === 'Dec 31, 2026'));
ok('…and what isn’t a date is left as it was', kit.niceDay('', LA) === '' && kit.niceDay(null, LA) === '' && kit.niceDay('soon', LA) === 'soon');

// ═══ "Paid another way? Tell us" ═══
const SITE = 'a0000000-0000-4000-8000-000000000001', INV = 'b0000000-0000-4000-8000-000000000001', CLIENT = 'c0000000-0000-4000-8000-000000000001';
const tell = (iso, tz, on) => at(iso.replace('+00:00', 'Z'), async () => {
  db.reset({ presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }], presence_locations: tz ? [{ id: 'l1', site_id: SITE, timezone: tz, created_at: '2026-01-01T00:00:00Z' }] : [], clients: [{ id: CLIENT, name: 'Studio', email: 'owner@studio.test' }],
    presence_invoices: [{ id: INV, site_id: SITE, deal_id: null, number: 12, title: 'Logo', amount_cents: 10000, currency: 'usd', status: 'open', purpose: 'service', payment_for: null, processing_since: null, stripe_url: 'https://pay.example/i', client_says_paid: null, said_paid_refused: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z' }], presence_plan_notices: [], presence_deal_events: [] });
  const token = await signDocToken({ t: 'doc', k: 'invoice', id: INV, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
  const r = await quiet(() => C.handleSaidPaid(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ method: 'check', on }) }), token, {}));
  return { status: r.status, message: (await r.json().catch(() => null))?.message, kept: db.tables.presence_invoices[0].client_says_paid?.on || null };
});
for (const [name, iso] of [['4:12 PM', EVENING], ['9 AM', MORNING]]) {
  const no = await tell(iso, LA, '2026-12-22'), yes = await tell(iso, LA, '2026-12-21');
  ok(`${name} Pacific on Dec 21, a Burbank studio: tomorrow’s date is refused, and nothing is kept`, no.status === 422 && /hasn’t come yet/.test(no.message) && no.kept === null, JSON.stringify(no));
  ok(`…and today’s is taken`, yes.status === 200 && yes.kept === '2026-12-21', JSON.stringify(yes)); }
{ const y = await tell(LATE, NY, '2026-12-22'), n = await tell(EVENING, NY, '2026-12-22'), none = await tell(EVENING, '', '2026-12-22');
  ok('a New York studio: Dec 22 is refused at 7:12 PM there on the 21st, and taken once it is the 22nd', n.status === 422 && y.status === 200 && y.kept === '2026-12-22', JSON.stringify([n, y]));
  ok('a studio with no time zone on file: Pacific', none.status === 422, JSON.stringify(none));
  zoneDown = true; const down = await tell(EVENING, NY, '2026-12-22'); zoneDown = false;
  ok('the studio’s zone can’t be read: nobody is refused over it', down.status === 200, JSON.stringify(down)); }
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
