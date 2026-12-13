// ── Builder item 677, the rest: a failed read or write in the chores is never "nothing there" or "done" ──
//   deno run --allow-read --allow-env tests/presence/failed_reads_chores_677_test.mjs
//
// Round eight fixed the pattern in data-safety's files (PR 695: lib/db.ts mustRows, the run's shared
// reads, svcAll). These are the same root cause (R1 and R1b in the Dec 13 review) in the 15-minute
// run's chores and the Google reviews wall:
//   · review 22 #16, L10 #17f (F249): a leaving client's step was marked told when the studio's email
//     didn't go, so the studio never heard; now it is tried again a day later, up to three looks;
//   · review L10 #16 (F682): a deleted customer whose check hit a failed read kept the run's claim, so
//     it was never looked at again, and "removed" was counted when the delete removed nothing;
//   · review L13 #14e (F416): showing a Google review skipped the 25-review limit when the kept list
//     couldn't be read;
//   · the leaving watch, the file Trash and traffic spikes took a failed read for "not set up yet" or
//     "no sites", so the 15-minute run said ok and the watchdog never heard.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';

const NOW = '2026-12-13T20:00:00.000Z';
pinClock(NOW);
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('OPS_ALERT_EMAIL');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({});
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let resendDown = false, dnsA = '203.0.113.9';
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'dns.google') {
    const name = String(u.searchParams.get('name') || '');
    if (name === 'apex-loadbalancer.netlify.com' || name.endsWith('.netlify.app')) return json({ Status: 0, Answer: u.searchParams.get('type') === 'A' ? [{ data: '75.2.60.5' }] : [] });
    return json({ Status: 0, Answer: u.searchParams.get('type') === 'A' ? [{ data: dnsA }] : [] });
  }
  if (u.hostname === 'api.netlify.com') { const m = /^\/api\/v1\/sites\/([^/]+)$/.exec(u.pathname); return m ? json({ id: m[1], name: `presence-${m[1]}`, default_domain: `presence-${m[1]}.netlify.app` }) : json({}, 404); }
  if (u.hostname === 'api.resend.com') {
    if (resendDown) return json({ message: 'unavailable' }, 503);
    const b = JSON.parse(String(init.body || '{}')); sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, subject: String(b.subject || '') }); return json({ id: 're_' + sent.length });
  }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const SITE = uuid('a'), STUDIO = uuid('b'), CLIENT = uuid('c'), STUDIO_CLIENT = uuid('d'), AG = uuid('e');

// ═══ the leaving watch: told only when the email went ═══
{
  const { runLeavingWatch } = await import(`${P}/ops/client_leaving.ts`);
  const world = () => ({
    presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'active', leaving_until: '2026-12-30', leaving_told: {} }],
    presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nfA', status: 'live', custom_domain: 'oldbakery.example', domain_serving: null }, { id: STUDIO, client_id: STUDIO_CLIENT }],
    clients: [{ id: CLIENT, name: 'Sam Rivera', email: 'sam@bakery.test' }],
    presence_agencies: [{ id: AG, name: 'Sample Studio' }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Sample Studio', email: 'studio@studio.test' }],
    presence_service_links: [{ customer_site_id: SITE, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  });
  db.reset(world()); sent.length = 0; resendDown = true;
  const r1 = await quiet(() => runLeavingWatch(NOW));
  const told1 = db.tables.presence_agency_clients[0].leaving_told || {};
  ok('leaving: the studio\'s email didn\'t go: the step is not marked told, and the run counts a failure', !told1.moved_at && told1.moved_at_tries === 1 && r1.failures === 1 && sent.length === 0, JSON.stringify([r1, told1]));
  resendDown = false;
  const r2 = await withClock('2026-12-14T20:30:00.000Z', () => quiet(() => runLeavingWatch('2026-12-14T20:30:00.000Z')));
  const told2 = db.tables.presence_agency_clients[0].leaving_told || {};
  ok('leaving: …a day later it is tried again, goes, and only then is marked', !!told2.moved_at && r2.told === 1 && sent.filter((m) => m.to === 'studio@studio.test').length === 1, JSON.stringify([r2, told2, sent]));
  db.reset(world()); sent.length = 0; resendDown = true;
  for (const day of ['2026-12-13T20:00:00.000Z', '2026-12-14T20:30:00.000Z', '2026-12-15T21:00:00.000Z']) await withClock(day, () => quiet(() => runLeavingWatch(day)));
  const told3 = db.tables.presence_agency_clients[0].leaving_told || {};
  ok('leaving: after three looks a day apart it is marked anyway, and the card on Sites says it', !!told3.moved_at && told3.moved_at_tries === 3, JSON.stringify(told3));
  resendDown = false;
  db.reset(world());
  db.fail.add('presence_agency_clients');
  const r4 = await quiet(() => runLeavingWatch(NOW));
  db.fail.delete('presence_agency_clients');
  ok('leaving: a list that couldn\'t be read is a failed run, not "before migration 0336"', r4.failures === 1 && !r4.skipped_unmigrated, JSON.stringify(r4));
}

// ═══ the deleted-customer sweep ═══
{
  const { runCustomerTrashSweep } = await import(`${P}/ops/customer_trash.ts`);
  const old = '2026-10-01T00:00:00Z';
  db.reset({ presence_deleted_customers: [{ id: uuid('1'), client_id: CLIENT, deleted_at: old, restored_at: null, closed_at: null }], clients: [{ id: CLIENT, name: 'Mistake', email: null, contact_id: null }], presence_sites: [], presence_service_links: [], presence_invoices: [] });
  db.fail.add('presence_invoices');
  const r = await quiet(() => runCustomerTrashSweep(10));
  db.fail.delete('presence_invoices');
  ok('deleted customers: a check that hit a failed read gives the claim back and counts a failure', r.failed === 1 && r.removed === 0 && db.tables.presence_deleted_customers[0].closed_at === null && db.tables.clients.length === 1, JSON.stringify([r, db.tables.presence_deleted_customers[0]]));
  const again = await quiet(() => runCustomerTrashSweep(10));
  ok('deleted customers: …so the next run looks again and lets the bare record go', again.removed === 1 && db.tables.clients.length === 0, JSON.stringify(again));
  // an owner invited between the check and the delete: the guarded delete removes nothing
  db.reset({ presence_deleted_customers: [{ id: uuid('2'), client_id: CLIENT, deleted_at: old, restored_at: null, closed_at: null }], clients: [{ id: CLIENT, name: 'Mistake', email: null, contact_id: null }], presence_sites: [], presence_service_links: [], presence_invoices: [] });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if ((init.method || 'GET').toUpperCase() === 'DELETE' && String(url).includes('/rest/v1/clients?')) db.tables.clients[0].email = 'invited@example.com';
    return real(url, init);
  };
  const r2 = await quiet(() => runCustomerTrashSweep(10));
  globalThis.fetch = real;
  ok('deleted customers: a delete that removed nothing is not counted as removed', r2.removed === 0 && db.tables.clients.length === 1, JSON.stringify(r2));
}

// ═══ the Google reviews wall: the limit holds when the kept list can't be read ═══
{
  const { handleGoogleReviewShow } = await import(`${P}/routes/google_reviews.ts`);
  db.reset({ presence_google_reviews: [] });
  db.fail.add('presence_google_reviews');
  const req = new Request('https://x.test/reviews/google/r1/show', { method: 'POST', body: JSON.stringify({ show: true }), headers: { 'Content-Type': 'application/json' } });
  const res = await quiet(() => handleGoogleReviewShow(req, { id: SITE }, 'AbCdEf123_review', {}));
  db.fail.delete('presence_google_reviews');
  const b = await res.json();
  ok('Google reviews: showing one when the kept list can\'t be read says try again, and asks Google nothing', res.status === 503 && /Try again/.test(String(b.message || '')) && !db.log.some((l) => l.method !== 'GET'), JSON.stringify([res.status, b]));
}

// ═══ failed reads that looked like "nothing to do" ═══
{
  const { runFileTrashPurge } = await import(`${P}/ops/file_trash.ts`);
  db.reset({ presence_media: [] });
  db.fail.add('presence_media');
  const f = await quiet(() => runFileTrashPurge(10));
  db.fail.delete('presence_media');
  ok('file Trash: a list that couldn\'t be read is a failure, not "before the migration"', f.failed === 1 && !f.skipped_unavailable, JSON.stringify(f));
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/presence_media\?trashed_at/.test(decodeURIComponent(String(url))) ? json({ code: '42703', message: 'column presence_media.trash_looked_at does not exist' }, 400) : real(url, init));
  const f2 = await quiet(() => runFileTrashPurge(10));
  globalThis.fetch = real;
  ok('file Trash: …while a missing column still reads as not set up yet', f2.skipped_unavailable === true && !f2.failed, JSON.stringify(f2));
  const { runTrafficSpikes } = await import(`${P}/ops/traffic_spikes.ts`);
  db.reset({ presence_sites: [] });
  db.fail.add('presence_sites');
  const t = await quiet(() => runTrafficSpikes(10, '2026-12-13T00:20:00.000Z'));
  db.fail.delete('presence_sites');
  ok('traffic spikes: a sites read that failed is a failure the watchdog sees, not "no sites"', t.failures === 1, JSON.stringify(t));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ FAILED READS IN THE CHORES (builder item 677): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
