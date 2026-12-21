// ── Builder items 458 and 459: one truth about live (full review, Nov 29 2026) ──
//   deno run --allow-read --allow-env tests/presence/one_truth_live_458_459_test.mjs
// 458: Home's roster, the customer's record and the Overview's Website tile say the one live rule's
// words (lib/site_live.ts), as Sites does: a site taken offline is Offline, one missing its uptime
// checks is Not answering, and a site never published is never "down" (the probe leaves it alone,
// Website health says it isn't published yet, and an old outage mark is put back quietly).
// 459: a "Published" notice is old news once a newer publish or a newer change exists.
// Everything here drives the real code; the database is tests/presence/fake_pgrst.mjs.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ service: 'svc-key' });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const P = '../../supabase/functions/presence';
const { buildPortfolio } = await import(`${P}/agency/portfolio.ts`);
const { stalePublishedNotices } = await import(`${P}/lib/inbox_feed.ts`);
const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);
const HB = await import(`${P}/monitor/heartbeat.ts`);
const { loadProfile } = await import(`${P}/crm/store.ts`);
const { relationshipSummary } = await import(`${P}/crm/contract.ts`);
const { handleCustomerRead } = await import(`${P}/routes/customers.ts`);

const NOW = '2026-11-30T12:00:00.000Z';
const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

// ── 1. Home's roster carries the one rule's words (item 458) ──
{
  const site = (n, over = {}) => ({ id: id(n), edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', custom_domain: null, ...over });
  const sites = [
    site(1),
    site(2, { offline_at: '2026-11-20T00:00:00Z' }),                     // taken offline: status stays live
    site(3, { uptime_fail_streak: 2 }),                                  // missed two checks in a row
    site(4, { status: 'ready', last_published_at: null, uptime_fail_streak: 9 }),   // never published: never "down"
    site(5, { edition: 'monitor', status: 'ready', last_published_at: null }),
    site(6, { status: 'paused' }),
    site(7, { edition: 'monitor', status: 'ready', last_published_at: null, uptime_fail_streak: 2 }),   // builder item 652: watched, and down
    site(8, { edition: 'monitor', status: 'ready', last_published_at: null, uptime_fail_streak: 1 }),   // …one miss is not an outage
  ];
  const rows = buildPortfolio({ sites, links: sites.map((s) => ({ site_id: s.id, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: NOW })), clientNames: {},
    moments: [], evidence: [], opportunities: [], plans: [], drafts: [], connections: [], reviewReports: [], brandReports: [], lastChange: {}, nowIso: NOW });
  eq('roster: each row says the state Sites says', rows.map((r) => r.state_words), ['Live', 'Offline', 'Not answering', 'Not live yet', 'Hosted elsewhere', 'Paused', 'Not answering, hosted elsewhere', 'Hosted elsewhere']);
  eq('roster: and its key, for the pill’s colour', rows.map((r) => r.state), ['live', 'offline', 'down', 'not_live', 'elsewhere', 'paused', 'elsewhere', 'elsewhere']);
  // 652: the key stays 'elsewhere', so nothing offers to publish it, take it offline or draw it; `down` says the outage
  eq('roster: only the watched site that missed two checks is marked down', rows.filter((r) => r.down).map((r) => r.site_id), [id(7)]);
}

// ── 2. a Published notice is old news once something newer exists (item 459) ──
{
  const S1 = 's1', S2 = 's2';
  const n = (site, at, kind = 'site_published') => ({ site_id: site, kind, created_at: at, period: `pub:${at}` });
  const rows = [n(S1, '2026-11-20T10:00:00Z'), n(S1, '2026-11-22T10:00:00Z'), n(S1, '2026-11-21T10:00:00Z'), n(S2, '2026-11-25T10:00:00Z'), n(S1, '2026-11-01T00:00:00Z', 'new_booking')];
  const stale = stalePublishedNotices(rows, {});
  eq('published: of one site’s five, only the newest stays', rows.filter((r) => !stale.has(r) && r.kind === 'site_published').map((r) => r.created_at), ['2026-11-22T10:00:00Z', '2026-11-25T10:00:00Z']);
  ok('published: other kinds are never touched', !stale.has(rows[4]));
  const edited = stalePublishedNotices(rows, { [S2]: '2026-11-26T09:00:00Z' });
  ok('published: a change after it makes it old news ("Changes waiting" over "live with the latest changes")', edited.has(rows[3]));
  const before = stalePublishedNotices(rows, { [S2]: '2026-11-24T09:00:00Z' });
  ok('published: a change before it leaves it', !before.has(rows[3]));
}

// ── 3. Website health never calls a site that was never published "not responding" (item 458) ──
{
  const base = { now: NOW, has_unpublished_changes: true, publish_failed: false, last_published_at: null, missing_count: 0, missing_href: null, scheduled: false,
    launch: [], connections: [], contact_form_working: false, versions_saved: false, domain: null };
  const draft = buildWebsiteHealth({ ...base, site_status: 'never_published', online_now: false, uptime_checked_at: NOW, uptime_30d: { days: 30, checks: 200, ok_checks: 0 } });
  const titles = draft.categories.flatMap((c) => c.checks.map((x) => x.title));
  ok('health: no "isn’t responding" before a first publish', !titles.some((t) => /responding/.test(t)), titles.join(' | '));
  ok('health: it says it isn’t published yet', titles.includes('Your website isn’t published yet'));
  ok('health: no "online N% of the last 30 days" from before it went live', !titles.some((t) => /^Online /.test(t)));
  const live = buildWebsiteHealth({ ...base, site_status: 'live', last_published_at: '2026-11-01T00:00:00Z', online_now: false, uptime_checked_at: NOW });
  ok('health: a published site that doesn’t answer still says so', live.categories.flatMap((c) => c.checks.map((x) => x.title)).includes('Your website isn’t responding right now'));
}

// ── 4. the uptime probe leaves a never-published site alone, and puts back an old mark (item 458) ──
{
  const DRAFT = id(1), LIVE = id(2), FRESH = id(3), CLIENT = id(4);
  db.tables.presence_sites = [
    { id: DRAFT, client_id: CLIENT, edition: 'presence', status: 'ready', last_published_at: null, netlify_site_id: 'nf-a', custom_domain: null, uptime_ok: false, uptime_fail_streak: 9, uptime_checked_at: '2026-11-11T00:00:00Z' },
    { id: LIVE, client_id: id(5), edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: null, custom_domain: null, uptime_ok: false, uptime_fail_streak: 3, uptime_checked_at: '2026-11-29T00:00:00Z' },
    { id: FRESH, client_id: id(6), edition: 'presence', status: 'ready', last_published_at: null, netlify_site_id: 'nf-c', custom_domain: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null },
  ];
  db.tables.presence_plan_notices = [
    { id: id(7), client_id: CLIENT, site_id: DRAFT, kind: 'site_down', period: `site:${DRAFT}:2026-11-11`, status: 'active' },
    { id: id(8), client_id: id(5), site_id: LIVE, kind: 'site_down', period: `site:${LIVE}:2026-11-29`, status: 'active' },
  ];
  const cleared = await HB.clearNeverPublishedDown();
  eq('probe: one never-published site had an old "down" mark', cleared, 1);
  const s = Object.fromEntries(db.tables.presence_sites.map((r) => [r.id, r]));
  eq('probe: its marks are put back', [s[DRAFT].uptime_ok, s[DRAFT].uptime_fail_streak], [null, 0]);
  eq('probe: a published site that is down keeps its marks', [s[LIVE].uptime_ok, s[LIVE].uptime_fail_streak], [false, 3]);
  eq('probe: the never-published site’s outage notice is taken down; the live one’s stays', db.tables.presence_plan_notices.map((r) => r.status), ['dismissed', 'active']);
  // the sweep asks only for published sites: with only never-published ones on file, nothing is probed
  db.tables.presence_sites = db.tables.presence_sites.filter((r) => !r.last_published_at);
  const r = await HB.runUptimeHeartbeat(25);
  eq('probe: never-published sites aren’t probed', r.checked, 0);
  ok('probe: nor stamped as checked', db.tables.presence_sites.every((x) => x.id !== FRESH || x.uptime_checked_at === null));
}

// ── 5. the record says the one rule's words (item 458) ──
{
  const SITE = id(1), CLIENT = id(2);
  db.tables.presence_sites = [{ id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', offline_at: '2026-11-25T00:00:00Z', uptime_fail_streak: 0 }];
  db.tables.presence_identity = [{ site_id: SITE, business_name: 'Test Plumbing' }];
  const siteRow = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-11-01T00:00:00Z', template_slug: 't', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
  const p = await loadProfile(siteRow, NOW);
  eq('record: a site taken offline reads Offline, not Live', [p.state, p.state_words, p.live], ['offline', 'Offline', false]);
  ok('record: its summary doesn’t call it live', /isn’t live right now/.test(relationshipSummary(p, null, NOW)));
  db.tables.presence_sites[0].offline_at = null; db.tables.presence_sites[0].uptime_fail_streak = 2;
  const q = await loadProfile(siteRow, NOW);
  eq('record: one that missed two checks reads Not answering', [q.state_words, q.live], ['Not answering', false]);
  db.tables.presence_sites[0].uptime_fail_streak = 0;
  eq('record: a site answering reads Live', (await loadProfile(siteRow, NOW)).state_words, 'Live');
}

// ── 6. the customer's record card says the same (item 458) ──
{
  const STUDIO = id(1), CLIENT = id(2), SITE = id(3);
  db.tables.presence_service_links = [{ id: id(4), agency_site_id: STUDIO, customer_client_id: CLIENT, customer_site_id: SITE, project_id: id(5), status: 'active', created_at: NOW }];
  db.tables.clients = [{ id: CLIENT, name: 'Test Plumbing', email: null, contact_email: null, contact_id: null }];
  db.tables.presence_contacts = [];
  db.tables.presence_sites = [{ id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', custom_domain: null, netlify_site_id: 'nf', offline_at: null, uptime_fail_streak: 4 }];
  const studio = { id: STUDIO, client_id: id(6), status: 'live', last_published_at: null, template_slug: 't', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
  const r = await handleCustomerRead(studio, { kind: 'user', userId: 'u1', email: 'owner@studio.example' }, CLIENT, {});
  const j = await r.json();
  eq('customer: their website says Not answering, as Sites does', [r.status, j.data.website.state_words, j.data.website.live], [200, 'Not answering', true]);
}

const failed = results.filter((r) => !r.p).length;
console.log(`one truth about live (458, 459): ${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
