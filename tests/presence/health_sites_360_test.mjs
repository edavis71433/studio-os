// ── Builder item 360: the Health Center's front, one row per website ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/health_sites_360_test.mjs
//
// The front answers six questions per site (online, speed, padlock, domain, last publish, found on
// Google) from facts that already exist, lists the ones that need a look first, and leaves out
// drafts, the Trash and closing sites. Reads only. The database is fake_pgrst. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-06T18:00:00.000Z';
pinClock(NOW);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const P = '../../supabase/functions/presence';
const HS = await import(`${P}/lib/health_sites.ts`);
const ADMIN = await import(`${P}/routes/admin.ts`);
const NONE = { speed: [], failedPublishAt: null, gsc: false, clicks: null };
const base = { id: uuid('a'), name: 'Pine & Pour', edition: 'presence', status: 'live', last_published_at: '2026-12-04T17:00:00Z', uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: '2026-12-06T17:55:00Z', netlify_site_id: 'n1' };

// ═══ the six answers, one site at a time (pure) ═══
{
  const r = HS.healthSiteRow(base, NONE, NOW, 'November');
  ok('a live site on the built-in address: online with when it was checked, padlock on, its address', r.online.state === 'ok' && r.online.words === 'Live, checked every 15 minutes' && r.padlock.state === 'ok' && r.domain.state === 'off' && r.address === `https://presence-${'a'.repeat(12)}.netlify.app/`, JSON.stringify(r));
  ok('…last publish is the day, and nothing needs a look', r.publish.words === 'Dec 4' && r.attention === 0);
  // builder item 605: the round stamps a site that stays up once an hour, though it checks every 15 minutes
  const hour = HS.healthSiteRow({ ...base, uptime_checked_at: new Date(Date.parse(NOW) - 50 * 60_000).toISOString() }, NONE, NOW, 'November');
  ok('605: a stamp 50 minutes old still reads as checked every 15 minutes, not "50 minutes ago"', hour.online.state === 'ok' && hour.online.words === 'Live, checked every 15 minutes');
  const late = HS.healthSiteRow({ ...base, uptime_checked_at: new Date(Date.parse(NOW) - 3 * 3600_000).toISOString() }, NONE, NOW, 'November');
  ok('605: a stamp over 75 minutes old says when, in grey, and isn’t counted as something to fix', late.online.state === 'unknown' && late.online.words === 'Live, but last checked 3 hours ago' && late.attention === 0, JSON.stringify(late.online));
  ok('…no visits yet and no Search Console say so plainly, and count as nothing to fix', r.speed.state === 'unknown' && r.speed.words === 'No visits measured yet' && r.google.state === 'off' && r.google.words === 'Search Console not connected');

  const down = HS.healthSiteRow({ ...base, uptime_ok: false, uptime_fail_streak: 2 }, NONE, NOW, 'November');
  ok('two misses in a row: not answering, needs a look', down.online.state === 'attention' && /missed two checks in a row/.test(down.online.words) && down.attention === 1);
  const one = HS.healthSiteRow({ ...base, uptime_ok: false, uptime_fail_streak: 1 }, NONE, NOW, 'November');
  ok('one miss is not an outage (the two-misses rule)', one.online.state !== 'attention');
  ok('taken offline is said, not counted as trouble', HS.healthSiteRow({ ...base, offline_at: '2026-12-01T00:00:00Z' }, NONE, NOW, 'November').online.words === 'Taken offline');

  const slow = Array.from({ length: 24 }, () => ({ path: '/', device: 'mobile', lcp_ms: 5200 }));
  const fast = Array.from({ length: 24 }, () => ({ path: '/', device: 'mobile', lcp_ms: 1400 }));
  ok('speed: real visitors, judged as the Health check judges them', HS.healthSiteRow(base, { ...NONE, speed: fast }, NOW, 'November').speed.words === 'Fast for most visitors' && HS.healthSiteRow(base, { ...NONE, speed: slow }, NOW, 'November').speed.state === 'attention');

  const dom = { ...base, custom_domain: 'PineAndPour.example', domain_expires_at: '2026-12-18T00:00:00Z', domain_serving: 'latest', cert_expires_at: '2027-02-01T17:00:00Z' };   // 650: a morning hour, the same day in Burbank
  const d = HS.healthSiteRow(dom, NONE, NOW, 'November');
  ok('a domain expiring in 12 days needs a look and opens Domains', d.domain.state === 'attention' && d.domain.words === 'pineandpour.example: Expires in 12 days' && d.domain.href === '/domains.html', JSON.stringify(d.domain));
  ok('…its padlock is on, with its date, and the address is the domain', d.padlock.state === 'ok' && d.padlock.words === 'On, renews by itself before Feb 1' && d.address === 'https://pineandpour.example/');
  const fine = HS.healthSiteRow({ ...dom, domain_expires_at: '2027-09-01T17:00:00Z' }, NONE, NOW, 'November');
  ok('a domain in order names its renewal day', fine.domain.state === 'ok' && fine.domain.words === 'pineandpour.example, renews Sep 1');
  // builder item 650, live Dec 7: example.com's renewal at 4 AM UTC on Aug 13 read Aug 13 here and Aug 12 on Domains
  ok('650: a renewal is dated on the studio’s day, as Domains dates it', HS.healthSiteRow({ ...dom, domain_expires_at: '2027-08-13T04:00:00Z' }, NONE, NOW, 'November').domain.words === 'pineandpour.example, renews Aug 12');
  const stuck = HS.healthSiteRow({ ...dom, domain_expires_at: '2027-09-01T00:00:00Z', cert_expires_at: null, cert_pending_since: '2026-12-04T00:00:00Z' }, NONE, NOW, 'November');
  ok('a padlock stuck for over a day needs a look', stuck.padlock.state === 'attention' && stuck.padlock.words === 'Not on yet' && stuck.padlock.href === '/domains.html');
  ok('a domain showing an old copy needs a look', HS.healthSiteRow({ ...dom, domain_expires_at: '2027-09-01T00:00:00Z', domain_serving: 'old_copy' }, NONE, NOW, 'November').domain.words === 'pineandpour.example: Showing an old copy');

  const failed = HS.healthSiteRow(base, { ...NONE, failedPublishAt: '2026-12-05T10:00:00Z' }, NOW, 'November');
  ok('a publish that failed after the last good one needs a look', failed.publish.state === 'attention' && failed.publish.words === 'A publish failed Dec 5');
  ok('…an older failure doesn’t', HS.healthSiteRow(base, { ...NONE, failedPublishAt: '2026-12-01T10:00:00Z' }, NOW, 'November').publish.state === 'ok');
  ok('found on Google: last month’s clicks, as Sites shows them', HS.healthSiteRow(base, { ...NONE, gsc: true, clicks: 1 }, NOW, 'November').google.words === '1 click from Google search in November' && HS.healthSiteRow(base, { ...NONE, gsc: true, clicks: null }, NOW, 'November').google.state === 'unknown');

  const w = { id: uuid('b'), name: 'Cedar Dental', edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: 'cedar-dental.example', uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: '2026-12-06T17:50:00Z' };
  const wr = HS.healthSiteRow(w, NONE, NOW, 'November');
  ok('a watched site: answering, padlock answers securely, publish is their host’s', wr.watched && wr.online.words === 'Answering, checked 10 minutes ago' && wr.padlock.state === 'ok' && wr.publish.words === 'Hosted elsewhere' && wr.publish.state === 'off');   // builder item 657: the one live rule's word
  const noAddr = HS.healthSiteRow({ ...w, custom_domain: null }, NONE, NOW, 'November');
  ok('…with no address yet, it says to add it on its Sites card', noAddr.domain.state === 'attention' && noAddr.domain.href === '/sites.html' && noAddr.online.state === 'off');

  const sorted = HS.sortHealthRows([fine, d, { ...fine, name: 'Alder & Ash' }]);
  ok('rows: the ones that need a look first, then by name', sorted[0] === d && sorted[1].name === 'Alder & Ash');

  ok('which sites: a draft is counted, the Trash and closing sites are left out, a watched one shows', HS.onFront(base, 'active') === 'show' && HS.onFront({ ...base, status: 'ready', last_published_at: null }, 'active') === 'draft'
    && HS.onFront(base, 'trashed') === 'skip' && HS.onFront({ ...base, status: 'deleting' }, null) === 'skip' && HS.onFront(w, 'active') === 'show' && HS.onFront(base, null) === 'show');
}

// ═══ the route: one read per kind of fact, operator only ═══
{
  const S = (c, over) => ({ id: uuid(c), client_id: uuid(c === 'a' ? '1' : '2'), edition: 'presence', status: 'live', last_published_at: '2026-12-04T17:00:00Z', offline_at: null, custom_domain: null, netlify_site_id: 'n-' + c, uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: '2026-12-06T17:55:00Z', cert_expires_at: null, cert_pending_since: null, cert_state: null, domain_expires_at: null, domain_statuses: null, domain_serving: null, domain_checks: null, domain_lookup_status: null, created_at: '2026-10-01T00:00:00Z', ...over });
  db.reset({
    presence_sites: [
      S('a', {}),
      S('b', { custom_domain: 'cedar-dental.example', domain_expires_at: '2026-12-10T00:00:00Z', domain_serving: 'latest', cert_expires_at: '2027-02-01T00:00:00Z' }),
      S('c', { status: 'ready', last_published_at: null }),                          // a draft
      S('d', { edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: 'oak-and-iron.example' }),
      S('e', { edition: 'monitor', status: 'ready', last_published_at: null }),        // in the Trash
      S('f', { status: 'archived' }),
      S('g', { status: 'ready', last_published_at: null }),                          // 650: the studio's own, never published, on no list
      S('7', { edition: 'monitor', status: 'ready', last_published_at: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null }),        // 836: watched, its address only saved, not proven yet
    ],
    presence_agency_clients: [
      { site_id: uuid('a'), status: 'active' }, { site_id: uuid('b'), status: 'active' }, { site_id: uuid('c'), status: 'active' },
      { site_id: uuid('d'), status: 'active' }, { site_id: uuid('e'), status: 'trashed' }, { site_id: uuid('f'), status: 'archived' }, { site_id: uuid('7'), status: 'active' },
    ],
    presence_identity: [{ site_id: uuid('a'), business_name: 'Pine & Pour' }, { site_id: uuid('b'), business_name: 'Cedar Dental' }, { site_id: uuid('d'), business_name: 'Oak & Iron' }, { site_id: uuid('7'), business_name: 'Fig Tree' }],
    presence_monitor_connections: [{ site_id: uuid('7'), url: 'https://fig-tree.example/', domain: 'fig-tree.example', status: 'pending' }],
    presence_visits: Array.from({ length: 24 }, (_, i) => ({ site_id: uuid('a'), kind: 'leave', path: '/', device: 'mobile', lcp_ms: 1300, ts: `2026-12-0${(i % 5) + 1}T10:00:00Z` })),
    presence_publishes: [{ site_id: uuid('a'), status: 'failed', created_at: '2026-11-01T00:00:00Z' }],
    presence_connections: [{ site_id: uuid('a'), provider_key: 'google_search_console', status: 'connected' }],
    signals: [{ client_id: uuid('1'), source: 'gsc', metric: 'search_clicks', period: '2026-11', value: 42 }],
  });
  const res = await HS.handleHealthSites({}, NOW);
  const body = await res.json();
  const rows = body.data?.rows || [];
  ok('the route answers 200 with four websites: two hosted and live, two watched', res.status === 200 && rows.length === 4 && rows.map((r) => r.name).sort().join('|') === 'Cedar Dental|Fig Tree|Oak & Iron|Pine & Pour', JSON.stringify(rows.map((r) => r.name)));
  ok('…the draft is counted as left out, as Sites counts it, not the studio’s own unlisted one (650); the Trash and the archived site are not shown', body.data.drafts === 1 && !rows.some((r) => r.site_id === uuid('e') || r.site_id === uuid('f')));
  ok('…the one that needs a look comes first: a domain expiring in 4 days', rows[0].name === 'Cedar Dental' && rows[0].domain.words === 'cedar-dental.example: Expires in 4 days', JSON.stringify(rows[0].domain));
  const pine = rows.find((r) => r.name === 'Pine & Pour');
  ok('…speed from real visits, and last month’s 42 clicks from Google', pine.speed.words === 'Fast for most visitors' && pine.google.words === '42 clicks from Google search in November', JSON.stringify([pine.speed, pine.google]));
  ok('…a failure a month ago doesn’t count against today’s site', pine.publish.state === 'ok' && body.data.month_label === 'November' && body.data.partial === false);
  const oak = rows.find((r) => r.name === 'Oak & Iron');
  ok('…the watched one is on its own host, at the address the studio gave it', oak.watched === true && oak.address === 'https://oak-and-iron.example/' && oak.publish.words === 'Hosted elsewhere');
  // builder item 836: Sites shows a watched site's saved address (lib/portal_address.ts); Health read only a proven one
  const fig = rows.find((r) => r.name === 'Fig Tree');
  ok('836: …and one whose address is only saved shows it, as its Sites card does', fig && fig.address === 'https://fig-tree.example/', JSON.stringify(fig && fig.address));
  ok('836: …waiting for its first check, never "No address"', fig && fig.online.words === 'Not checked yet' && fig.padlock.words === 'Not checked yet' && fig.domain.words === 'fig-tree.example: renewal date not watched yet. On its Sites card, press Change, then Save' && fig.attention === 0, JSON.stringify(fig && [fig.online, fig.padlock, fig.domain, fig.attention]));
  ok('reads only: nothing was written', !db.log.some((l) => l.method !== 'GET'));

  db.fail.add('presence_visits');
  const part = await (await HS.handleHealthSites({}, NOW)).json();
  ok('a fact that can’t be read says so: partial, and speed not known', part.data.partial === true && part.data.rows.find((r) => r.name === 'Pine & Pour').speed.state === 'unknown');
  db.fail.delete('presence_visits');
  db.fail.add('presence_monitor_connections');
  const noAddr = await (await HS.handleHealthSites({}, NOW)).json();
  ok('836: when the saved addresses can’t be read, it says part is missing', noAddr.data.partial === true && noAddr.data.rows.length === 4);
  db.fail.delete('presence_monitor_connections');
  db.fail.add('presence_sites');
  const bad = await HS.handleHealthSites({}, NOW);
  ok('when the sites themselves can’t be read, it says so with a 503', bad.status === 503);
  db.fail.delete('presence_sites');

  // the operator's router answers it (index.ts proves the caller is staff before handleAdmin)
  const staff = { kind: 'staff', userId: 'u-ops', email: 'ops@platform.test', requestId: 't' };
  const viaRouter = await ADMIN.handleAdmin(new Request('https://fn.test/functions/v1/presence/admin/health-sites'), '/admin/health-sites', 'GET', staff, {});
  const routed = viaRouter ? await viaRouter.json() : null;
  ok('the admin router answers it, as a read', !!viaRouter && viaRouter.status === 200 && Array.isArray(routed?.data?.rows) && routed.data.rows.length === 4, JSON.stringify(routed && routed.data && routed.data.rows && routed.data.rows.length));
  const posted = await ADMIN.handleAdmin(new Request('https://fn.test/functions/v1/presence/admin/health-sites', { method: 'POST' }), '/admin/health-sites', 'POST', staff, {});
  ok('…and only as a read: a POST is not answered by it', posted === null || posted.status >= 400);
}

const passed = results.filter((x) => x.p).length;
console.log(`\n════ HEALTH FRONT, ITEM 360: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
