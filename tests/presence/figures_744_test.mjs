// ── Builder item 744 (full review Dec 13: reports L08 #3, L10 #3, L01 #17, L15 #19g, L11 #18e,
//    L14 #10, L16 #9, L03 #15c, L10 #17g, L02 #12d): figures on the builder's screens are true ──
//   deno run --allow-read --allow-env tests/presence/figures_744_test.mjs
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T17:00:00Z');   // 9 AM Pacific on Dec 13
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

let reads = [], answer = () => null;
const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const q = decodeURIComponent(u.pathname + u.search);
  reads.push(`${(init.method || 'GET').toUpperCase()} ${q}`);
  const got = answer(q, init);
  if (got) return got;
  if ((init.method || 'GET').toUpperCase() === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/3' } });
  return reply([]);
};

const P = '../../supabase/functions/presence';
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

// ── L08 #3: bookings the website brought in ──
{
  const { readSiteAsks } = await import(`${P}/lib/site_asks.ts`);
  // every status a booking can have (migration 0383), from the website and typed in by the owner
  const appts = [
    ['website', 'pending'], ['website', 'confirmed'], ['website', 'completed'],
    ['website', 'canceled'], ['website', 'held'], ['website', 'no_show'],
    ['owner', 'confirmed'], ['owner', 'completed'],
  ].map(([source, status], i) => ({ id: `a${i}`, site_id: SITE, source, status, created_at: '2026-12-05T18:00:00Z' }));
  const keep = (row, params) => [...params.entries()].every(([k, v]) => {
    if (['select', 'limit', 'order'].includes(k)) return true;
    if (v.startsWith('eq.')) return String(row[k]) === v.slice(3);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(row[k]));
    if (v.startsWith('not.in.(')) return !v.slice(8, -1).split(',').includes(String(row[k]));
    if (v.startsWith('gte.')) return String(row[k]) >= v.slice(4);
    if (v.startsWith('lt.')) return String(row[k]) < v.slice(3);
    return true;
  });
  answer = (q, init) => {
    const u = new URL('http://stub.local' + q);
    if (u.pathname.endsWith('/presence_appointments') && (init.method || 'GET').toUpperCase() === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${appts.filter((r) => keep(r, u.searchParams)).length}` } });
    return null;
  };
  const asks = await readSiteAsks(SITE, Date.parse('2026-12-01T00:00:00Z'));
  answer = () => null;
  ok('bookings are those asked for on the website that stand: pending, confirmed, completed', asks && asks.bookings === 3, JSON.stringify(asks));
}

// ── L10 #3: each source by its own name ──
{
  const { sourceLabel } = await import(`${P}/lib/visits.ts`);
  const own = ['reddit.com', 'www.pinterest.com', 'www.theknot.com', 'www.styleseat.com', 'blogspot.com', 'www.wix.com', 'www.dropbox.com', 'www.microsoft.com'];
  ok('Reddit, Pinterest, The Knot, StyleSeat, Wix and Microsoft are never "X / Twitter"', own.every((h) => sourceLabel(h, '') !== 'X / Twitter'), own.map((h) => `${h}=${sourceLabel(h, '')}`).join(', '));
  ok('t.co, x.com and twitter.com are', ['t.co', 'x.com', 'twitter.com', 'mobile.twitter.com'].every((h) => sourceLabel(h, '') === 'X / Twitter'));
  ok('Google only for Google’s hosts', sourceLabel('www.google.com', '') === 'Google' && sourceLabel('www.google.co.uk', '') === 'Google' && sourceLabel('notgoogle.example', '') !== 'Google');
  ok('Facebook’s link hosts are Facebook', ['l.facebook.com', 'm.facebook.com', 'facebook.com'].every((h) => sourceLabel(h, '') === 'Facebook') && sourceLabel('myfb.example', '') !== 'Facebook');
  ok('Bing, DuckDuckGo, Instagram, LinkedIn and Yelp still named', sourceLabel('www.bing.com', '') === 'Bing' && sourceLabel('duckduckgo.com', '') === 'DuckDuckGo' && sourceLabel('l.instagram.com', '') === 'Instagram' && sourceLabel('www.linkedin.com', '') === 'LinkedIn' && sourceLabel('m.yelp.com', '') === 'Yelp');
}

// ── L01 #17: a site hosted elsewhere has no "unpublished changes" ──
{
  const { buildPortfolio } = await import(`${P}/agency/portfolio.ts`);
  const base = { links: [], clientNames: {}, moments: [], evidence: [], opportunities: [], plans: [], drafts: [], connections: [], reviewReports: [], brandReports: [], nowIso: '2026-12-13T18:00:00Z' };
  const rows = buildPortfolio({ ...base, sites: [{ id: 's1', edition: 'monitor', status: 'live', last_published_at: null, custom_domain: 'cedar.example' }, { id: 's2', edition: 'presence', status: 'live', last_published_at: '2026-12-01T00:00:00Z', custom_domain: null }], lastChange: { s1: '2026-12-10T00:00:00Z', s2: '2026-12-10T00:00:00Z' } });
  ok('a watched site hosted elsewhere is never marked "unpublished changes"', rows.find((r) => r.site_id === 's1')?.unpublished_changes === false, JSON.stringify(rows.find((r) => r.site_id === 's1')?.unpublished_changes));
  ok('…a hosted site with newer changes still is', rows.find((r) => r.site_id === 's2')?.unpublished_changes === true);
}

// ── L15 #19g: a failed count is never "0" ──
{
  const { handleGetSite } = await import(`${P}/routes/site.ts`);
  answer = (q, init) => ((init.method || 'GET').toUpperCase() === 'HEAD' && q.includes('presence_posts')) ? reply({ message: 'timeout' }, 503) : null;
  const db = async () => ({ ok: true, status: 200, json: [] });
  const res = await handleGetSite(db, { id: SITE, status: 'live', edition: 'presence', template_slug: 'salon-classic', template_version: 'v1', custom_domain: null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z' }, {});
  const body = await res.json();
  ok('a count that couldn’t be read comes back as unknown, not 0', body?.data?.counts && body.data.counts.posts === null, JSON.stringify(body?.data?.counts));
  ok('…the others still come back', body?.data?.counts?.offerings === 3, JSON.stringify(body?.data?.counts));
  answer = () => null;
}

// ── L11 #18e: the staff access log's "until" day is whole ──
{
  const { handleAdmin } = await import(`${P}/routes/admin.ts`);
  reads = [];
  await handleAdmin(new Request('http://stub.local/admin/scoped-access?until=2026-12-13'), '/admin/scoped-access', 'GET', { kind: 'staff', userId: 'u1', email: 'staff@example.com' }, {}).catch(() => null);
  const q = reads.find((r) => r.includes('created_at=') && /until|lte|lt\./.test(r)) || reads.join(' | ');
  ok('"until Dec 13" keeps every row from Dec 13', /created_at=lt\.2026-12-14/.test(q) && !/created_at=lte\.2026-12-13(&|$)/.test(q), q.slice(0, 300));
}

// ── L14 #10: the client's project report reads the newest event THEY can see ──
{
  const { handleProjectReport } = await import(`${P}/routes/projects.ts`);
  const PROJECT = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  answer = (q) => {
    if (q.includes('/presence_projects?')) return reply([{ id: PROJECT, site_id: SITE, name: 'Spring refresh', status: 'active', client_visible: true, start_date: '2026-11-01', target_date: '2026-12-31' }]);
    // the newest event is the studio's own note; the client's newest is older
    if (q.includes('/presence_project_events?')) return reply(q.includes('client_visible=is.true') ? [{ created_at: '2026-12-01T18:00:00Z', client_visible: true }] : [{ created_at: '2026-12-10T18:00:00Z', client_visible: false }]);
    return null;
  };
  const client = { kind: 'client', userId: 'u-client', email: 'client@cedar.example', member: { site_id: SITE, role: 'client_reviewer' } };
  const res = await handleProjectReport(new Request(`http://stub.local/projects/${PROJECT}/report`), 'jwt-client', { id: SITE }, client, PROJECT, {});
  const rep = await res.json().catch(() => null);
  answer = () => null;
  ok('the client’s report shows their own last activity when the newest event is the studio’s', res.status === 200 && JSON.stringify(rep?.data?.summary || {}).includes('2026-12-01') && !JSON.stringify(rep?.data || {}).includes('2026-12-10'), JSON.stringify(rep).slice(0, 300));
}

// ── L16 #9: a saved AI picture is recorded at its own size in bytes ──
{
  const { attachVariations } = await import(`${P}/visual/store.ts`);
  const png = new Uint8Array(4000); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 6, 0, 0, 0, 4, 0]);   // 1536 x 1024
  answer = (q) => q.startsWith('/storage/') ? reply({ Key: 'x' }) : (q.includes('presence_visual_plans') ? reply([{ id: 'p1' }]) : null);
  const vars = await attachVariations(SITE, 'p1', [png], 'gpt-image-1', 1600, 900);
  ok('the variation keeps the picture’s own size and its bytes', vars[0] && vars[0].width === 1536 && vars[0].height === 1024 && vars[0].bytes === 4000, JSON.stringify(vars[0]));
  answer = () => null;
  const { promoteToLibrary } = await import(`${P}/visual/store.ts`);
  let mediaRow = null;
  answer = (q, init) => {
    const m = (init.method || 'GET').toUpperCase();
    if (q.includes('/presence_visual_plans?') && m === 'PATCH') return reply([{ id: 'p1', site_id: SITE, status: 'approved', chosen_variation: vars[0].id, alt_text: 'The shop front', variations: vars }]);
    if (q.includes('/presence_media') && m === 'POST') { mediaRow = JSON.parse(init.body); return reply([{ id: 'm1', ...mediaRow }], 201); }
    return null;
  };
  const promoted = await promoteToLibrary(SITE, 'p1', { kind: 'client', userId: 'u1', email: 'owner@cedar.example' }).catch((e) => ({ ok: false, error: String(e) }));
  answer = () => null;
  ok('…and the library row takes those bytes, never 0', !!mediaRow && mediaRow.bytes === 4000 && mediaRow.width === 1536, JSON.stringify({ promoted, mediaRow }).slice(0, 300));
}

// ── L03 #15c: what of the read before is compared, through the real evidence provider ──
// Period figures (visitors, search clicks: each read is the last 28 days) only a whole period
// apart. Running totals (the listing's rating and review count) with whatever read is kept: the
// listing's copy is replaced before 21 days (Google's rule), so it never meets the period rule.
{
  const C = await import(`${P}/evidence/collect.ts`);
  const { runProviders, PROVIDERS } = await import(`${P}/evidence/providers.ts`);
  const connected = PROVIDERS.filter((p) => p.name === 'connected');
  const day = 86_400_000, t = Date.parse('2026-12-13T07:00:00Z');
  const pair = (data, prev, gapDays) => ({ data, prev, fetched_at: new Date(t).toISOString(), prev_fetched_at: gapDays === null ? null : new Date(t - gapDays * day).toISOString() });
  // what the evidence run makes of one kept row (evidence/collect.ts reads presence_connected_data so)
  const seen = (row) => runProviders({ site: { id: SITE }, now: '2026-12-13T18:00:00Z', connected: [row.data], connectedPrior: [C.priorForChange(row)].filter(Boolean) }, connected).items.map((x) => x.type);
  const visits = (gap) => seen(pair({ label: 'your visitor numbers', visitors: 400 }, { label: 'your visitor numbers', visitors: 250 }, gap));
  ok('traffic: two reads a day apart of the same 28 days are never "up"', !visits(1).includes('analytics.connected_traffic_up'), visits(1).join(','));
  ok('traffic: …reads a whole period apart are', visits(28).includes('analytics.connected_traffic_up'), visits(28).join(','));
  ok('traffic: …a read with no date says nothing', !visits(null).includes('analytics.connected_traffic_up'));
  const search = (gap) => seen(pair({ label: 'your Google search numbers', search_clicks: 90 }, { label: 'your Google search numbers', search_clicks: 60 }, gap));
  ok('search clicks: the same rule', !search(7).includes('seo.connected_search_up') && search(30).includes('seo.connected_search_up'), `${search(7).join(',')} / ${search(30).join(',')}`);
  // the listing: its copy before is 20 days old at most, and its totals still compare
  const listing = (gap) => seen(pair({ label: 'your Google listing', rating: 4.6, review_count: 41, calls: 30 }, { label: 'your Google listing', rating: 4.2, review_count: 30, calls: 10 }, gap));
  ok('listing: a rating up on a copy 20 days old is said', listing(20).includes('reviews.connected_rating_up'), listing(20).join(','));
  ok('listing: …and a wave of new reviews', listing(20).includes('reviews.connected_reviews_up'), listing(20).join(','));
  ok('listing: …and a day apart too: running totals don’t depend on the period', listing(1).includes('reviews.connected_rating_up') && listing(1).includes('reviews.connected_reviews_up'), listing(1).join(','));
  const mixed = C.priorForChange(pair({ label: 'your Google listing', rating: 4.6, review_count: 41, calls: 30 }, { label: 'your Google listing', rating: 4.2, review_count: 30, calls: 10 }, 20));
  ok('listing: …while its period figures (calls in the last 30 days) are left out of the compare', mixed && mixed.rating === 4.2 && !('calls' in mixed), JSON.stringify(mixed));
}

// ── L10 #17g: "why visits fell" reads each month's searches whole ──
{
  const { readVisitDrop } = await import(`${P}/lib/visit_drop.ts`);
  reads = [];
  answer = (q) => q.includes('presence_search_terms') ? reply([]) : null;
  await readVisitDrop({ id: SITE, client_id: 'cccccccc-3333-4333-8333-cccccccccccc' }, { startIso: '2026-11-01T07:00:00Z', endIso: '2026-12-01T08:00:00Z', priorStartIso: '2026-10-01T07:00:00Z', month: '2026-11', prior: '2026-10', wasLabel: 'October', now: 100, was: 300, sourcesNow: [] }).catch(() => null);
  const termReads = reads.filter((r) => r.includes('presence_search_terms'));
  ok('the two months are read apart, so one can’t push the other’s small searches out', termReads.length === 2 && termReads.some((r) => /period=eq\.2026-11/.test(r)) && termReads.some((r) => /period=eq\.2026-10/.test(r)), termReads.join(' | '));
  answer = () => null;
}

// ── L02 #12d: "last updated today" is the studio's today ──
{
  const { publishingInsight } = await import(`${P}/analytics/compose.ts`);
  const { todayIn } = await import(`${P}/lib/special_dates.ts`);
  const la = (iso) => todayIn(iso, 'America/Los_Angeles');
  // published 11 PM Pacific on Dec 12, read at 9 AM Pacific on Dec 13: yesterday, though under 24 hours
  const s = publishingInsight([], '2026-12-13T07:00:00Z', Date.parse('2026-12-13T17:00:00Z'), 'month', la).sentence;
  ok('a publish late last night was "yesterday", not "today"', /last updated yesterday/.test(s), s);
  const s2 = publishingInsight([], '2026-12-13T16:00:00Z', Date.parse('2026-12-13T17:00:00Z'), 'month', la).sentence;
  ok('…one this morning is "today"', /last updated today/.test(s2), s2);
  const { handleBusinessInsights } = await import(`${P}/routes/insights_page.ts`);
  answer = (q) => (q.includes('/presence_publishes?') ? reply([{ created_at: '2026-12-13T07:00:00Z' }]) : null);
  const ins = await handleBusinessInsights({ id: SITE, client_id: null, status: 'live', edition: 'presence', last_published_at: '2026-12-13T07:00:00Z', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null }, {});
  const insText = JSON.stringify(await ins.json().catch(() => null));
  answer = () => null;
  ok('the Insights page says a publish at 11 PM last night was yesterday', /last updated yesterday/.test(insText), insText.slice(0, 300));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
