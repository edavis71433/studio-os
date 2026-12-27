// ── Builder items 486 and 489 (Dec 6 2026): the portal's look, the addresses it shows ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_look_486_test.mjs
// Drives the real routes on the in-memory PostgREST:
//   · GET /client/website-stats: a site hosted elsewhere carries the address the studio recorded
//     for it, never the host's own (a .netlify.app name left from before); a site we host says
//     whether its address is still the host's own ("temporary") or the client's domain.
//   · GET /agency/portal/overview: the studio this app's address belongs to shows the bare /portal
//     as its portal's address; a studio with a short name its /portal/<name>; any other the long one.
// The page itself (the two columns, the words, the type floor, the studio's colour) is driven in
// tests/e2e/portal-look-486.spec.ts.
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const SITE = '33333333-3333-4333-8333-333333333333', CLIENT = '44444444-4444-4444-8444-444444444444';
const UID = '55555555-5555-4555-8555-555555555555';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' }, 'jwt-other': { id: crypto.randomUUID(), email: 'other@studio.test' } }, ownSite: { 'jwt-owner': STUDIO, 'jwt-other': OTHER } });
Deno.env.set('AGENCY_SITE_ID', STUDIO);   // the studio this app's address belongs to (routes/studio_brand.ts defaultStudioSiteId)

const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const P = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };

// ═══ PART A — the address a website shows its client ═══
{
  ok('A1: a recorded address, bare or full, comes back as the site’s https origin', CD.elsewhereUrlOf('bakery.example', null) === 'https://bakery.example' && CD.elsewhereUrlOf('http://www.Bakery.example/menu?x=1', null) === 'https://www.bakery.example');
  ok('A2: no recorded address: the domain on file', CD.elsewhereUrlOf('', 'bakery.example') === 'https://bakery.example' && CD.elsewhereUrlOf(null, 'bakery.example') === 'https://bakery.example');
  ok('A3: never the host’s own address, never junk', CD.elsewhereUrlOf('presence-ab12cd34ef56.netlify.app', null) === '' && CD.elsewhereUrlOf('https://presence-ab12cd34ef56.netlify.app', 'presence-cd34ef56ab12.netlify.app') === '' && CD.elsewhereUrlOf('bakery.netlify.app', '') === 'https://bakery.netlify.app' && CD.elsewhereUrlOf('not an address', '') === '' && CD.elsewhereUrlOf('', '') === '');

  const stats = async (site) => { db.tables.presence_sites = [{ ...site }]; const r = await CD.handleClientWebsiteStats(new Request('https://x/client/website-stats'), site, P, {}); return (await r.json()).data; };
  db.tables.presence_monitor_connections = [{ id: 'm1', site_id: SITE, domain: 'bakery.example', url: 'https://bakery.example' }];
  const away = await stats({ id: SITE, client_id: CLIENT, edition: 'monitor', status: 'live', custom_domain: null, netlify_site_id: 'nf-old', last_published_at: null });
  ok('A4: hosted elsewhere: live, with the address the studio recorded', away.published === true && away.elsewhere === true && away.site.url === 'https://bakery.example');
  db.tables.presence_monitor_connections = [];
  const awayOld = await stats({ id: SITE, client_id: CLIENT, edition: 'monitor', status: 'live', custom_domain: null, netlify_site_id: 'nf-old', last_published_at: null });
  ok('A5: hosted elsewhere with only an old host name on file: no address at all, never the host’s own', awayOld.elsewhere === true && awayOld.site.url === null);

  // builder 696 (review 05 #1): a workspace made only for a customer's portal (Invite to their portal, no website
  // anywhere) is a watched one too. Three cases: nothing on file is not live; an address or a domain is.
  const bare = { id: SITE, client_id: CLIENT, edition: 'monitor', status: 'ready', custom_domain: null, netlify_site_id: null, last_published_at: null };
  db.tables.presence_monitor_connections = [];
  const none = await stats(bare);
  ok('A5a: no address, no domain, never hosted here: not live (their portal says it’s on its way)', none.published === false && !none.elsewhere, JSON.stringify(none));
  db.tables.presence_monitor_connections = [{ id: 'm2', site_id: SITE, domain: 'pine.example', url: null }];
  const withAddr = await stats(bare);
  ok('A5b: …an address on file: live elsewhere, at that address', withAddr.published === true && withAddr.elsewhere === true && withAddr.site.url === 'https://pine.example');
  db.tables.presence_monitor_connections = [];
  const withDomain = await stats({ ...bare, custom_domain: 'pine.example' });
  ok('A5c: …a domain of its own: live elsewhere, at the domain', withDomain.published === true && withDomain.elsewhere === true && withDomain.site.url === 'https://pine.example');
  db.failMethod.set('presence_monitor_connections', 'GET');
  const unread = await CD.handleClientWebsiteStats(new Request('https://x/client/website-stats'), bare, P, {});
  db.failMethod.delete('presence_monitor_connections');
  ok('A5d: …and a failed read of the address is said, never "no website"', unread.status === 502);

  const ours = await stats({ id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', custom_domain: null, netlify_site_id: 'nf-1', last_published_at: '2026-11-29T18:00:00Z' });
  ok('A6: a site we host on the host’s own address: the address, marked temporary', ours.published === true && /\.netlify\.app$/.test(ours.site.url) && ours.site.temporary === true);
  const named = await stats({ id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', custom_domain: 'greenway.example', netlify_site_id: 'nf-1', last_published_at: '2026-11-29T18:00:00Z' });
  ok('A7: …and on the client’s own domain: that address, not temporary', named.site.url === 'https://greenway.example' && named.site.temporary === false);
}

// ═══ PART B — the portal's address on the Client portal page ═══
{
  db.tables.presence_sites = [
    { id: STUDIO, client_id: crypto.randomUUID(), status: 'live', edition: 'presence', portal_slug: null },
    { id: OTHER, client_id: crypto.randomUUID(), status: 'live', edition: 'presence', portal_slug: null },
  ];
  const member = (agency) => ({ agency_id: agency, agency_name: 'Bright Studio', role: 'owner', email: 'owner@studio.test', member_id: 'm1', plan: 'studio', seat_limit: 5, client_limit: 25, branding: {} });
  const overview = async (jwt, agency) => {
    const r = await handleAgency(new Request('https://x/functions/v1/presence/agency/portal/overview', { headers: { 'x-dds-user-jwt': jwt } }), '/agency/portal/overview', 'GET', { ...member(agency), home_site_id: jwt === 'jwt-other' ? OTHER : STUDIO }, { ...P, jwt }, {});   // privacy-r10: the studio's home on record (APPLY-0610)
    return { status: r.status, body: await r.json() };
  };
  const home = await overview('jwt-owner', 'ag-1');
  ok('B1: the studio this app’s address belongs to: the bare /portal, its sign-in page carries its name', home.status === 200 && home.body.data.address === 'https://app.test/portal', JSON.stringify(home.body).slice(0, 200));
  const other = await overview('jwt-other', 'ag-2');
  ok('B2: any other studio without a short name: the long address, which still works', other.status === 200 && other.body.data.address === `https://app.test/portal.html?studio=${OTHER}`);
  // the setting may name the studio's public website instead (the move's Launch step 8): the studio still has /portal
  Deno.env.set('AGENCY_SITE_ID', '66666666-6666-4666-8666-666666666666');
  db.tables.presence_service_links = [{ id: 'l1', agency_site_id: STUDIO, customer_client_id: CLIENT, status: 'active', created_at: '2026-01-01T00:00:00Z' }];
  const moved = await overview('jwt-owner', 'ag-1');
  ok('B2a: AGENCY_SITE_ID naming another site: the first studio with clients keeps the bare /portal', moved.body.data.address === 'https://app.test/portal');
  Deno.env.set('AGENCY_SITE_ID', STUDIO);
  db.tables.presence_sites[0].portal_slug = 'davis-studio';
  const slugged = await overview('jwt-owner', 'ag-1');
  ok('B3: a studio that chose a short name: /portal/<name>', slugged.body.data.address === 'https://app.test/portal/davis-studio' && slugged.body.data.slug === 'davis-studio');
}

console.log(`\n════ PORTAL LOOK AND ADDRESSES (builder items 486, 489): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
