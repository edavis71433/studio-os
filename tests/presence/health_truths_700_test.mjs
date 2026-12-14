// ── Builder item 700 (full review Dec 13: reports L11 #1, 11 #5, L10 #17a, L04 #7, L03 #15a) ──
//   deno run --allow-read --allow-env tests/presence/health_truths_700_test.mjs
// Website health and the coach say only what is true, on a page the owner and a client
// both see: visitor counting is on for every site the studio hosts (and for a site with
// Google Analytics connected); "sent without compression" is never said, as the server's
// own fetch unpacks every page and can't see how it travelled; a site never published is
// not "live on its Studio address"; the Google listing, review source and privacy page
// lines look at the real state, so the coach's "trust gap" and Google post ideas can come
// and go; and the polish gate's "#1" can match.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const P = '../../supabase/functions/presence';
const { PROVIDERS, runProviders } = await import(`${P}/evidence/providers.ts`);
const { OPTIMIZATION_PROVIDERS } = await import(`${P}/optimization/providers.ts`);
const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);
const { verifyPolish } = await import(`${P}/concierge/verify.ts`);
const services = await import(`${P}/routes/services.ts`);

const NOW = '2026-12-13T12:00:00Z';
const HOME = '<html lang="en"><head><title>Cedar Salon</title></head><body><main><h1>Cedar Salon</h1><a href="tel:2135550140">(213) 555-0140</a></main></body></html>';
const PRIVACY = '<html lang="en"><head><title>Privacy</title></head><body><main><h1>Privacy</h1></main></body></html>';
const input = (over = {}) => ({
  site: { id: 'site-1', custom_domain: null, netlify_site_id: 'nf-1', template_slug: 'salon-classic', template_version: 'v1', edition: 'presence' },
  now: NOW,
  draft: { identity: { business_name: 'Cedar Salon', phone: '(213) 555-0140', email: 'hi@cedar.example', story: 'Since 2019.' }, locations: [], offerings: [], faqs: [], posts: [], testimonials: [], redirects: [] },
  live: null, lastLiveAt: '2026-12-01T00:00:00Z', everPublished: true, fileMap: {}, fileMapFrom: 'live',
  pages: [{ path: '/', html: HOME }, { path: '/privacy/', html: PRIVACY }],
  mediaRows: [], usedMediaIds: [], lastOfferingChangeAt: null, lastLocationChangeAt: null, oldestUnpublishedChangeAt: null, unpublishedChangeEvents: 0,
  liveFetch: null, opt: null, connected: [], connectedPrior: [], connectedKeys: [], industry: 'salon', external: false,
  ...over,
});
const typesOf = (providers, i) => runProviders(i, providers).items.map((x) => x.type);
const ev = (names) => PROVIDERS.filter((p) => names.includes(p.name));
const opt = (names) => OPTIMIZATION_PROVIDERS.filter((p) => names.includes(p.name));

// ── L04 #7: the three lines that looked at nothing ──
{
  const drawn = typesOf(ev(['trust']), input());
  ok('a site whose /privacy/ page is drawn has no "no privacy page" line', !drawn.includes('trust.policy_page_missing'), drawn.join(','));
  const none = typesOf(ev(['trust']), input({ pages: [{ path: '/', html: HOME }] }));
  ok('…a site without one still has it', none.includes('trust.policy_page_missing'), none.join(','));
  const listing = { rating: 4.7, review_count: 31, listing_name: 'Cedar Salon' };
  const connected = typesOf(ev(['local_presence', 'reviews']), input({ connected: [listing], connectedKeys: ['google_business_profile'] }));
  ok('with the Google listing connected: no "profile not connected" line', !connected.includes('local_presence.profile_unconnected'), connected.join(','));
  ok('…and no "no review source" line', !connected.includes('reviews.source_unconnected'), connected.join(','));
  const bare = typesOf(ev(['local_presence', 'reviews']), input());
  ok('with nothing connected both lines are said', bare.includes('local_presence.profile_unconnected') && bare.includes('reviews.source_unconnected'), bare.join(','));
}

// ── 11 #5: compression can't be seen by the server's own fetch ──
{
  const probe = { url: 'https://cedar.example/', ms: 300, contentEncoding: '', cacheControl: 'public, max-age=0, must-revalidate', contentType: 'text/html; charset=UTF-8', server: 'Netlify', cdnHint: 'x-nf-request-id' };
  const perf = typesOf(opt(['performance_deep']), input({ opt: { homeProbe: probe } }));
  ok('no "pages sent without compression" line from a probe that can’t see it', !perf.includes('performance.compression_missing'), perf.join(','));
}

// ── L11 #1: visitor counting from the real state ──
{
  const hosted = typesOf(opt(['analytics']), input());
  ok('a site the studio hosts counts its own visits: no "not connected" line', !hosted.includes('analytics.not_connected'), hosted.join(','));
  const ext = { site: { ...input().site, edition: 'monitor' }, external: true };
  const away = typesOf(opt(['analytics']), input(ext));
  ok('a site hosted elsewhere with nothing connected: the line is said', away.includes('analytics.not_connected'), away.join(','));
  const ga = typesOf(opt(['analytics']), input({ ...ext, connectedKeys: ['google_analytics'] }));
  ok('…and with Google Analytics connected it is not', !ga.includes('analytics.not_connected'), ga.join(','));
  ok('the launch list: a hosted site counts visits even before evidence ran', typeof services.analyticsOn === 'function' && services.analyticsOn({ edition: 'presence', gaConnected: false, hasEvidence: false, evTypes: new Set(['analytics.not_connected']) }) === true);
  ok('…a site hosted elsewhere needs Google Analytics', typeof services.analyticsOn === 'function' && services.analyticsOn({ edition: 'monitor', gaConnected: false, hasEvidence: true, evTypes: new Set() }) === false && services.analyticsOn({ edition: 'monitor', gaConnected: true, hasEvidence: false, evTypes: new Set() }) === true);
  ok('…and when that read fails, the last evidence run says', typeof services.analyticsOn === 'function' && services.analyticsOn({ edition: 'monitor', gaConnected: null, hasEvidence: true, evTypes: new Set(['analytics.not_connected']) }) === false && services.analyticsOn({ edition: 'monitor', gaConnected: null, hasEvidence: true, evTypes: new Set() }) === true);
}

// ── L10 #17a: a site never published is not "live" anywhere ──
{
  const base = { now: NOW, has_unpublished_changes: true, publish_failed: false, last_published_at: null, missing_count: 0, missing_href: null, scheduled: false, launch: [], connections: [], contact_form_working: false, domain: null };
  const never = JSON.stringify(buildWebsiteHealth({ ...base, site_status: 'never_published' }));
  ok('never published: nothing says it is live on its Studio address', !/live on its Studio address/.test(never), never.slice(0, 300));
  const live = JSON.stringify(buildWebsiteHealth({ ...base, site_status: 'live', last_published_at: '2026-12-01T00:00:00Z' }));
  ok('…a published site still says so', /live on its Studio address/.test(live));
}

// ── L03 #15a: the polish gate's "#1" ──
{
  ok('"You are now #1 in town" is refused as an invented claim', verifyPolish('Your site is in good shape.', 'You are now #1 in town.', '').reason === 'invented_claim');
  ok('"number one" still is', verifyPolish('Your site is in good shape.', 'You are the number one salon.', '').reason === 'invented_claim');
  ok('an invented "50% more" is refused by the number rule', /^invented_number|invented_claim/.test(verifyPolish('Your site is in good shape.', 'Expect 50% more visits.', '').reason));
  ok('a percentage from the answer itself may stay', verifyPolish('Visits rose 12% this month.', 'This month visits rose 12%.', '').ok === true);
}

const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
