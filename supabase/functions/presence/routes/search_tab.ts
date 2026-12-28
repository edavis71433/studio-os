// ── The Search tab's new parts (builder list items 124 and 181, Nov 2026) ──────
//   GET /visibility            adds: tools (the row of tools), tasks (the ranked
//                              to-do list) and movers (the pages that moved most)
//   GET /visibility/follow     the searches this site follows, month by month, and
//                              suggestions from what people searched last month
//   PUT /visibility/follow     { terms: [...] } follow up to ten; a new one gets its
//                              last six months from Search Console after the answer
//   GET /visibility/llms-draft a first llms.txt from the business details
//   GET /visibility/phrases    the two or three phrases the business wants to be found for
//   PUT /visibility/phrases    { phrases: [...] } (builder list item 160); GET /visibility adds
//                              them too, each with the page headline it's in, and ideas
//   GET /visibility            (builder list item 219) adds near_miss: the searches Google
//                              showed the site for at places 8 to 20, each with its page and
//                              one thing to fix there; and drop: why last month's visits fell
//   GET /visibility            (builder list item 384) adds seen_little: the pages Google
//                              showed at least 100 times last month that few people picked
// Under /visibility for the reason routes/visibility.ts gives: search works whoever
// hosts the site, and the /search segment is closed to a watch-only plan. Each read
// here is best-effort and leaves its own part out when it fails.
import { json } from '../../_shared/http.ts';
import { svc, svcCount } from '../lib/db.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { runAfterResponse } from '../lib/after_response.ts';
import { siteHosts, siteOrigin, type SiteRow } from '../lib/site.ts';
import { openPages } from '../lib/page_access.ts';
import { readSearchPages } from './analytics.ts';
import { photosNeedingWords } from './photo_words.ts';
import { searchTasks, pageMovers, normalizeFollowed, applyFollow, followedSeries, draftLlmsTxt, FOLLOW_MAX, LLMS_TXT_MAX, type SearchTask } from '../lib/search_tools.ts';
import { applyPhrases, normalizePhrases, pageHeadlines, phraseFoundIn, phraseIdeas, PHRASES_MAX } from '../lib/search_phrases.ts';
import { phraseTasks } from '../lib/search_tools.ts';
import { nearMisses, type NearMiss } from '../lib/near_miss.ts';
import { seenLittleClicked } from '../lib/seen_little.ts';
import { readVisitDrop, lastWholeMonths, type VisitDrop } from '../lib/visit_drop.ts';
import { siteVocab, vocabFor } from '../lib/industry_vocab.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: unknown): any[] => { const j = (r as { json?: unknown } | null)?.json; return Array.isArray(j) ? j : []; };
const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
const fresh = (r: unknown) => !!(r && (r as { ok?: boolean }).ok);

/** The month before a 'YYYY-MM'. Pure. */
export function monthBefore(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The settings the tools row reads. Before migration 0171 the two new columns 400
 *  the read, so it asks again without them and the two tools say they aren't ready. */
async function searchSettings(siteId: string): Promise<{ row: Record<string, any>; ready: boolean }> {
  const base = 'google_site_verification,bing_site_verification';
  const a = await safe(svc(`presence_settings?site_id=eq.${siteId}&select=${base},search_hidden,llms_txt&limit=1`));
  if (fresh(a)) return { row: rows(a)[0] || {}, ready: true };
  const b = await safe(svc(`presence_settings?site_id=eq.${siteId}&select=${base}&limit=1`));
  return { row: rows(b)[0] || {}, ready: false };
}

/** The phrases the business wants to be found for (item 160), each with the page headline
 *  it's in or null, and ideas from its services and area. Best-effort reads. */
export async function phrasesView(site: SiteRow, stored?: unknown) {
  const [raw, identQ, setQ, locQ, offQ] = await Promise.all([
    stored !== undefined ? Promise.resolve(stored) : safe(readReservedJson(site.id, RESERVED_NAMES.searchPhrases)),
    safe(svc(`presence_identity?site_id=eq.${site.id}&select=business_name,seo_title,service_area&limit=1`)),
    safe(svc(`presence_settings?site_id=eq.${site.id}&select=page_seo,pages,pages_noindex,industry_key&limit=1`)),
    safe(svc(`presence_locations?site_id=eq.${site.id}&select=city&limit=1`)),
    safe(svc(`presence_offerings?site_id=eq.${site.id}&deleted_at=is.null&is_visible=is.true&select=name,category&limit=60`)),
  ]);
  const ident = rows(identQ)[0] || {}, set = rows(setQ)[0] || {}, loc = rows(locQ)[0] || {};
  const { phrases } = normalizePhrases(raw);
  const headlines = pageHeadlines({ name: String(ident.business_name || ''), seoTitle: ident.seo_title, industry: set.industry_key, pageSeo: set.page_seo, pages: set.pages, hidden: Array.isArray(set.pages_noindex) ? set.pages_noindex.map(String) : [] });
  const list = phrases.map((phrase) => { const h = phraseFoundIn(phrase, headlines); return { phrase, found: h ? { key: h.key, label: h.label, title: h.title } : null }; });
  return {
    max: PHRASES_MAX,
    list,
    ideas: phraseIdeas({ industry: set.industry_key, offerings: rows(offQ), city: loc.city, serviceArea: ident.service_area, chosen: phrases }),
    pages: headlines,   // every page's search headline now, for "Which page is about it?"
    tasks: phraseTasks(list.map((p) => ({ phrase: p.phrase, found: !!p.found }))),
  };
}

/** GET /visibility/phrases: the phrases view on its own, read again after a headline changes. */
export async function handlePhrasesGet(site: SiteRow, cors: Record<string, string>) {
  return json({ data: await phrasesView(site) }, 200, cors);
}

/** What GET /visibility adds for the new Search tab. A website on its own host has no tools and no phrases here (builder
 *  item 1120): both work on the pages, and nothing here can change a page we don't host. */
export async function searchTabExtras(site: SiteRow, i: { address: { url: string } | null; unread?: boolean; consoleConnected: boolean; listingConnected: boolean; period: string | null; review: { issues?: Array<{ title: string; priority: string; fix?: string }> } | null }) {
  const hosted = site.edition !== 'monitor';
  const [set, identQ, redirQ, followRaw, healthQ, nowPages, priorPages, phrases, nearMiss, drop, seenPages, wordless] = await Promise.all([
    searchSettings(site.id),
    safe(svc(`presence_identity?site_id=eq.${site.id}&select=seo_title,seo_description&limit=1`)),
    safe(svcCount(`presence_redirects?site_id=eq.${site.id}`)),   // item 732: the real count (a read of 50 said "50 forwarded")
    safe(readReservedJson(site.id, RESERVED_NAMES.followedSearches)),
    safe(svc(`presence_health_days?site_id=eq.${site.id}&select=day,issues&order=day.desc&limit=1`)),
    i.period ? safe(readSearchPages(site.client_id, i.period, 25)) : Promise.resolve(null),
    i.period ? safe(readSearchPages(site.client_id, monthBefore(i.period), 25)) : Promise.resolve(null),
    hosted ? phrasesView(site) : null,
    i.period ? safe(nearMissView(site, i.period, i.address ? i.address.url : '')) : Promise.resolve(null),
    safe(dropView(site)),
    i.period ? safe(readSearchPages(site.client_id, i.period, 50, 'impressions')) : Promise.resolve(null),
    hosted ? safe(photosNeedingWords(site.id)) : Promise.resolve(null),   // item 776
  ]);
  const s = set.row, ident = rows(identQ)[0] || {};
  const followed = normalizeFollowed(followRaw).terms;
  const issues = fresh(healthQ) && rows(healthQ)[0] && Array.isArray(rows(healthQ)[0].issues) ? rows(healthQ)[0].issues : null;
  const hidden = s.search_hidden === true, llms = String(s.llms_txt || '').trim();
  const tasks: SearchTask[] = searchTasks({
    edition: site.edition, live: !hosted ? !!i.address || !!i.unread : !!site.last_published_at || site.status === 'live',
    customDomain: !!site.custom_domain, hidden, console: i.consoleConnected, listing: i.listingConnected,
    title: !!String(ident.seo_title || '').trim(), description: !!String(ident.seo_description || '').trim(),
    llms: !!llms, followed: followed.length, issues, review: i.review?.issues || null,
    phrases: (phrases?.list || []).map((p) => ({ phrase: p.phrase, found: !!p.found })),
    photos: wordless ? wordless.size : null,
  });
  const movers = i.period && nowPages && priorPages && priorPages.length ? { period: i.period, prior_period: monthBefore(i.period), ...pageMovers(nowPages, priorPages) } : null;
  const origin = i.address ? i.address.url.replace(/\/$/, '') : '';
  return {
    tools: !hosted ? null : {
      ready: set.ready,
      redirects: typeof redirQ === 'number' ? redirQ : null,
      verification: { google: !!String(s.google_site_verification || '').trim(), bing: !!String(s.bing_site_verification || '').trim() },
      sitemap: origin ? `${origin}/sitemap.xml` : null,
      llms: { set: !!llms, chars: llms.length, url: origin ? `${origin}/llms.txt` : null, max: LLMS_TXT_MAX },
      hidden,
    },
    tasks,
    movers,
    follow: { count: followed.length, max: FOLLOW_MAX },
    phrases,
    near_miss: nearMiss,
    drop,
    // item 384: null when the month's pages couldn't be read, so the list waits instead of saying "none"
    seen_little: i.period && seenPages ? { period: i.period, list: seenLittleClicked(seenPages) } : null,
  };
}

/** Builder list item 219: the searches just off page one in the month Search Console last
 *  kept, from the search-and-page pairs the sync keeps (0220), each checked against the
 *  page's own search headline. Null when no pairs are kept yet (before 0220, or before the
 *  first sync after it), so the card waits instead of saying "none". */
export async function nearMissView(site: SiteRow, period: string, origin: string): Promise<{ period: string; list: NearMiss[]; from: number; to: number } | null> {
  const cid = encodeURIComponent(String(site.client_id || ''));
  const hosted = site.edition !== 'monitor';
  const [pairQ, identQ, setQ] = await Promise.all([
    safe(svc(`presence_search_terms?client_id=eq.${cid}&dimension=eq.query_page&period=in.(${period},${monthBefore(period)})&select=key,period,clicks,impressions,position&order=impressions.desc&limit=600`)),
    hosted ? safe(svc(`presence_identity?site_id=eq.${site.id}&select=business_name,seo_title,seo_description&limit=1`)) : Promise.resolve(null),
    hosted ? safe(svc(`presence_settings?site_id=eq.${site.id}&select=page_seo,pages,pages_noindex,industry_key&limit=1`)) : Promise.resolve(null),
  ]);
  if (!fresh(pairQ)) return null;
  const all = rows(pairQ), now = all.filter((r) => r.period === period);
  if (!now.length) return null;
  const ident = rows(identQ)[0] || {}, set = rows(setQ)[0] || {};
  const readable = hosted && fresh(identQ) && fresh(setQ);
  const seo = set.page_seo && typeof set.page_seo === 'object' ? set.page_seo as Record<string, { description?: string }> : {};
  const hidden = Array.isArray(set.pages_noindex) ? set.pages_noindex.map(String) : [];
  const own = Object.entries(seo).filter(([, v]) => String(v?.description || '').trim()).map(([k]) => k);
  if (String(ident.seo_description || '').trim()) own.push('home');
  const headlines = readable ? pageHeadlines({ name: String(ident.business_name || ''), seoTitle: ident.seo_title, industry: set.industry_key, pageSeo: set.page_seo, pages: set.pages, hidden }) : null;
  const list = nearMisses({ pairs: now, prior: all.filter((r) => r.period !== period), origin: origin || siteOrigin(site), headlines, hidden, ownDescriptions: own, offeringPath: vocabFor(String(set.industry_key || 'generic')).offeringPath });
  return { period, list, from: 8, to: 20 };
}

/** Builder list item 219: why last month's visits fell against the month before, when they
 *  fell enough to say (lib/visit_drop.ts). The whole UTC months, as the Sites table counts. */
export async function dropView(site: SiteRow, nowIso = new Date().toISOString()): Promise<(VisitDrop & { month: string; prior: string; month_label: string; prior_label: string }) | null> {
  if (site.edition === 'monitor') return null;   // no visit counter on a site hosted elsewhere
  const m = lastWholeMonths(nowIso);
  const nameQ = await safe(svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`));
  const d = await readVisitDrop(site, { startIso: m.startIso, endIso: m.endIso, priorStartIso: m.priorStartIso, month: m.month, prior: m.prior, wasLabel: m.priorLabel, name: rows(nameQ)[0]?.business_name || null });
  return d ? { ...d, month: m.month, prior: m.prior, month_label: m.label, prior_label: m.priorLabel } : null;
}

/** PUT /visibility/phrases { phrases }: the two or three phrases, as asked (item 160). A new
 *  one is also followed on Google when there's room, so the month-by-month place shows. */
export async function handlePhrasesPut(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: 'bad_json', message: 'That didn’t read right. Nothing changed.' }, 400, cors); }
  const asked = applyPhrases(body?.phrases);
  if ('error' in asked) return json({ error: 'validation', message: asked.error }, 422, cors);
  const who = principal.email || principal.userId || 'owner';
  const before = normalizePhrases(await safe(readReservedJson(site.id, RESERVED_NAMES.searchPhrases))).phrases;
  const saved = await updateReservedJson(site.id, RESERVED_NAMES.searchPhrases, () => ({ phrases: asked.phrases }), who);
  if (!saved) return json({ error: 'write_failed', message: 'That didn’t save. Nothing changed; try again.' }, 502, cors);
  const fresh = asked.phrases.filter((p) => !before.includes(p));
  if (fresh.length) {
    let added: string[] = [];
    await safe(updateReservedJson(site.id, RESERVED_NAMES.followedSearches, (cur) => {
      const now = normalizeFollowed(cur);
      const want = [...now.terms.map((t) => t.term), ...fresh.filter((p) => !now.terms.some((t) => t.term === p))].slice(0, FOLLOW_MAX);
      const next = applyFollow(now, want, who, new Date().toISOString());
      if ('error' in next) return cur;
      added = next.added;
      return { terms: next.terms };
    }, who));
    if (added.length) runAfterResponse(import('../ops/gsc_sync.ts').then((m) => m.backfillFollowed(site, added)).catch(() => 0));
  }
  return json({ data: await phrasesView(site, { phrases: asked.phrases }) }, 200, cors);
}

/** GET /visibility/follow: each followed search's months and its last two compared,
 *  with suggestions from last month's searches not followed yet. */
export async function handleFollowGet(site: SiteRow, cors: Record<string, string>) {
  return json({ data: await followData(site) }, 200, cors);
}
async function followData(site: SiteRow, override?: ReturnType<typeof normalizeFollowed>['terms']) {
  const [raw, gscQ, connQ] = await Promise.all([
    override ? Promise.resolve(null) : safe(readReservedJson(site.id, RESERVED_NAMES.followedSearches)),
    safe(svc(`signals?client_id=eq.${encodeURIComponent(site.client_id)}&source=eq.gsc&metric=eq.search_clicks&select=period&order=period.desc&limit=1`)),
    safe(svc(`presence_connections?site_id=eq.${site.id}&provider_key=eq.google_search_console&select=status&limit=1`)),
  ]);
  const terms = override || normalizeFollowed(raw).terms;
  const month = String(rows(gscQ)[0]?.period || ''), prior = month ? monthBefore(month) : '';
  const since = month ? (() => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 6, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; })() : '';
  const list = terms.map((t) => encodeURIComponent(`"${t.term.replace(/"/g, '')}"`)).join(',');
  const [termQ, topQ] = await Promise.all([
    terms.length && month ? safe(svc(`presence_search_terms?client_id=eq.${encodeURIComponent(site.client_id)}&dimension=eq.query&key=in.(${list})&period=gte.${since}&select=key,period,clicks,impressions,position&limit=200`)) : Promise.resolve(null),
    month ? safe(svc(`presence_search_terms?client_id=eq.${encodeURIComponent(site.client_id)}&dimension=eq.query&period=eq.${month}&select=key,clicks,impressions&order=impressions.desc&limit=25`)) : Promise.resolve(null),
  ]);
  const followedSet = new Set(terms.map((t) => t.term));
  return {
    terms: followedSeries(terms, rows(termQ), month, prior),
    suggestions: rows(topQ).filter((r) => !followedSet.has(String(r.key))).slice(0, 8).map((r) => ({ term: String(r.key), clicks: Number(r.clicks) || 0, impressions: Number(r.impressions) || 0 })),
    max: FOLLOW_MAX, month: month || null, prior: prior || null,
    connected: rows(connQ)[0]?.status === 'connected',
  };
}

/** PUT /visibility/follow { terms }: the list as asked, ten at most. A search followed
 *  for the first time gets its last six months from Search Console after the answer. */
export async function handleFollowPut(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let b: { terms?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  let added: string[] = [], refused = '';
  const saved = await updateReservedJson(site.id, RESERVED_NAMES.followedSearches, (cur) => {
    const r = applyFollow(normalizeFollowed(cur), b.terms, principal.email || null, new Date().toISOString());
    if ('error' in r) { refused = r.error; throw new Error('refused'); }
    added = r.added;
    return { terms: r.terms };
  }, principal.email || 'search').catch(() => null);
  if (refused) return json({ error: 'bad_request', message: refused }, 400, cors);
  if (!saved) return json({ error: 'write_failed', message: 'That didn’t save. Nothing changed; try again.' }, 502, cors);
  if (added.length) {
    runAfterResponse(import('../ops/gsc_sync.ts').then((m) => m.backfillFollowed(site, added)).catch(() => 0));
  }
  return json({ data: { ...(await followData(site, normalizeFollowed(saved).terms)), added } }, 200, cors);
}

/** GET /visibility/llms-draft: a first llms.txt from the business details and pages. Builder item 1244: it names the pages
 *  anyone may open and Google may list (lib/page_access.ts openPages), each by the menu's own word for it; a read that failed
 *  is said, never a text with pages left out. `note`: what the saved text links to that not everyone can open. */
export async function handleLlmsDraft(site: SiteRow, cors: Record<string, string>) {
  const of = (table: string, more: string) => safe(svc(`${table}?site_id=eq.${site.id}&${more}`));
  const reads = await Promise.all([
    of('presence_identity', 'select=*&limit=1'),   // * so the short description is there once 0182 is
    of('presence_locations', 'select=address_line1,city,region,postal_code,phone&limit=1'),
    of('presence_settings', 'select=*&limit=1'),
    of('presence_faqs', 'deleted_at=is.null&is_visible=is.true&select=id&limit=1'),
    of('presence_posts', 'deleted_at=is.null&status=eq.published&select=slug&order=published_at.desc'),
    of('presence_redirects', 'select=from_path'),
  ]);
  if (!reads.every(fresh)) return json({ error: 'read_failed', message: 'Your details and pages couldn’t be read just now. Nothing was changed. Try again in a minute.' }, 502, cors);
  const [ident = {}, loc = {}, set = {}] = reads.slice(0, 3).map((r) => rows(r)[0]), [faqs, posts, redirects] = reads.slice(3).map(rows);
  const c = { settings: { pages: Array.isArray(set.pages) ? set.pages : [], privacy: set.privacy_url ? { url: String(set.privacy_url) } : null }, faqs, posts, redirects };
  const v = siteVocab(set.industry_key, site.template_slug), offGoogle = new Set(Array.isArray(set.pages_noindex) ? set.pages_noindex.map(String) : []);
  const menu = new Map<string, string>();
  for (const it of Array.isArray(set.nav) ? set.nav : []) for (const x of [it, ...(Array.isArray(it?.children) ? it.children : [])]) if (x?.label && !menu.has(String(x.href))) menu.set(String(x.href), String(x.label));
  const text = draftLlmsTxt({
    // builder list item 127: the short description is the line written for AI tools to quote, so it leads
    name: String(ident.business_name || ''), origin: siteOrigin(site), description: ident.short_description || ident.seo_description || ident.tagline || ident.description || null,
    city: loc.city, region: loc.region, phone: ident.phone || loc.phone, email: ident.email, street: loc.address_line1, postal: loc.postal_code,
    pages: openPages(c, { path: v.offeringPath, label: v.offeringLabel }).filter((p) => !offGoogle.has(p.key)).map((p) => ({ title: menu.get(p.path) || p.title, path: p.path })),
  });
  const { closedLinks, closedLinkWords } = await import('../lib/footer_words.ts');
  const closed = closedLinkWords(closedLinks(set.llms_txt, c, v.offeringPath, siteHosts(site)));
  return json({ data: { text, max: LLMS_TXT_MAX, ...(closed ? { note: `This text ${closed}` } : {}) } }, 200, cors);
}
