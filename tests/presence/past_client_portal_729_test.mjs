// ── Builder 729 (Eric, Dec 13): what a past client's portal shows ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/past_client_portal_729_test.mjs
// After "End our work together" the portal stays open 30 days past the last day, read-only; then
// it closes. A customer the studio deleted gets the closed page at once. Drives lib/portal_closing.ts
// on the in-memory PostgREST; the page itself is in tests/e2e/portal.spec.ts.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();
const STUDIO = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', SITE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
let L = null;
try { L = await import('../../supabase/functions/presence/lib/portal_closing.ts'); } catch { L = null; }
const site = { id: SITE, client_id: CLIENT };
const has = !!L;

// ═══ the rule ═══
{
  const ph = (ending, today, deleted = false) => (has ? L.portalPhase({ ending, deleted, today }) : { state: 'missing' });
  ok('1: before and on the last day: open as ever', ph({ last_day: '2026-12-31', portal_until: '2027-01-30' }, '2026-12-31').state === 'open');
  const ro = ph({ last_day: '2026-12-31', portal_until: '2027-01-30' }, '2027-01-02');
  ok('2: after it: read-only until the day the list kept', ro.state === 'read_only' && ro.until === '2027-01-30' && ro.ended === '2026-12-31');
  ok('3: no portal day kept: 30 days past the last day', ph({ last_day: '2026-12-31', portal_until: null }, '2027-01-30').state === 'read_only' && ph({ last_day: '2026-12-31', portal_until: null }, '2027-01-31').state === 'closed');
  ok('4: past it: closed', ph({ last_day: '2026-12-31', portal_until: '2027-01-30' }, '2027-01-31').state === 'closed');
  ok('5: a deleted customer: closed at once; no ending at all: open', ph(null, '2026-12-01', true).state === 'closed' && ph(null, '2026-12-01').state === 'open');
}

// ═══ read from the database, and the gate on /client/* ═══
{
  const restore = pinClock('2027-01-10T20:00:00.000Z');
  const world = (links, endings = []) => ({ presence_service_links: links, presence_customer_endings: endings, presence_locations: [{ site_id: STUDIO, timezone: 'America/Los_Angeles' }], presence_identity: [{ site_id: STUDIO, business_name: 'Pine Studio', email: 'hello@pine.example' }] });
  const link = (status) => ({ id: 'l-' + status, agency_site_id: STUDIO, customer_client_id: CLIENT, status, created_at: '2026-06-01T00:00:00Z' });
  const phaseNow = async () => { if (!has) return 'missing'; L.forgetPortalPhases(); return (await L.portalPhaseFor(site)).phase.state; };
  const gate = async (method) => { if (!has) return null; L.forgetPortalPhases(); return await L.portalClosingRefusal(site, method); };

  db.reset(world([link('active')]));
  ok('6: a working client: open, and nothing is refused', await phaseNow() === 'open' && await gate('POST') === null);
  db.reset(world([link('active')], [{ id: 'e1', studio_site_id: STUDIO, client_id: CLIENT, last_day: '2026-12-31', portal_until: '2027-01-30', stopped_at: null }]));
  const ro = await gate('POST');
  ok('7: past their last day: a new message or upload is refused, and says until when they can still look', await phaseNow() === 'read_only' && ro?.error === 'portal_read_only' && /Saturday, January 30/.test(ro.message) && /Pine Studio/.test(ro.message), JSON.stringify(ro));
  ok('8: …and their papers still open (reads go through)', await gate('GET') === null);
  db.reset(world([link('active')], [{ id: 'e1', studio_site_id: STUDIO, client_id: CLIENT, last_day: '2026-12-31', portal_until: '2027-01-30', stopped_at: '2027-01-05T00:00:00Z' }]));
  ok('9: they’re staying after all (the ending stopped): open', await phaseNow() === 'open');
  db.reset(world([link('ended')]));
  const shut = await gate('GET');
  ok('10: a customer the studio deleted: closed at once, every read too, in plain words', await phaseNow() === 'closed' && shut?.error === 'portal_closed' && shut.message === 'This portal has closed. Ask Pine Studio for copies of anything you need.', JSON.stringify(shut));
  db.reset(world([]));
  ok('11: a business that was never a studio’s client: nothing applies', await phaseNow() === 'open');
  db.reset(world([link('active')])); db.fail.add('presence_customer_endings');
  // review of PR 705, S4: a failed read closes nothing for reading, but a write waits (it may be closed)
  ok('12: a failed read closes nothing to read; a write is held, said plainly', await phaseNow() === 'unknown' && await gate('GET') === null && (await gate('POST'))?.error === 'unavailable');
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ A PAST CLIENT'S PORTAL (builder 729): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
