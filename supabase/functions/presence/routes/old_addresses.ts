// ── The old addresses of a website that moved here, and the move itself (builder items 522 and 524) ──
//   GET  /move                        the move's steps, for a site with an old website on file
//   GET  /redirects/old               the old site's kept page list, each with where it goes now
//   POST /redirects/old {from}        read the old site's page list and keep it (and what its home page carries)
//   POST /redirects/old/check {paths} ask the live site for up to 25 kept addresses, one by one
//   GET  /redirects/missed            the addresses people tried last week that aren't here
// Nov 29 2026 whole-product check, going-live gaps 2 and 4. The old page list was read live
// and never kept, so after the switch it could no longer be read; nothing asked each old
// address "do you land on a real page now?"; and nothing listed the addresses visitors tried
// that weren't there. The pure rules are lib/old_addresses.ts; this file reads and writes.
// Reading another website goes through the public-address guard (routes/search.ts).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { siteOrigin, hostedName } from '../lib/site.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { vocabFor } from '../lib/industry_vocab.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { fewAtATime } from '../lib/few_at_a_time.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { guardedFetch, assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';
import { fetchPublic } from '../../_shared/site_discovery.ts';
import { detectPlatform } from '../monitor/adapters.ts';
import { suggestTargets, IMPORT_MAX_LINES } from '../lib/redirect_import.ts';
import { studioZone } from '../lib/studio_clock.ts';   // builder item 735
import { tableMissing as missingTable } from '../lib/table_missing.ts';
import { keptAddress, paperState, checkVerdict, missedAddresses, oldHomeFacts, moveSteps, outsideSteps, sameSiteName, foldFolders, OLD_PAGES_MAX, CHECK_BATCH, MISSED_DAYS } from '../lib/old_addresses.ts';
import { readZone, bareDomain, notRead } from '../platform/dns.ts';   // builder item 525: where the mailboxes live
import { emailFacts } from '../platform/email_providers.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import type { Hop, CheckState } from '../lib/old_addresses.ts';

const DAY_MS = 86_400_000;
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
const one = (r: { ok?: boolean; json?: unknown } | null | undefined): any => rows(r)[0] || null;
// before migration 0327 the two tables aren't there (missingTable): say so plainly, and save nothing
const notReady = (cors: Record<string, string>) => json({ error: 'needs_database_step', message: 'Keeping the old page list needs one database step first. Your forwards work as before.' }, 503, cors);
const UA = 'Mozilla/5.0 (compatible; StudioOS-Forwards/1.0; +https://davisdigitalstudio.com)';

/** The addresses this site answers on: its domain (and the "www." twin), and its built-in one. */
function ownHosts(site: SiteRow): string[] {
  const d = String(site.custom_domain || '').toLowerCase();
  const twin = d ? (d.startsWith('www.') ? d.slice(4) : 'www.' + d) : '';
  return [d, twin, site.netlify_site_id ? `${hostedName(site.id)}.netlify.app` : ''].filter(Boolean);
}

/** The site's own page addresses as the host serves them: the home page, its built-in pages,
 *  its own pages and its published posts. What "on paper" compares an old address with. */
export async function sitePagesNow(site: SiteRow): Promise<Set<string>> {
  const [setQ, postQ, faqQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=pages,nav,industry_key&limit=1`).catch(() => null),
    svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&status=eq.published&select=slug&limit=1000`).catch(() => null),
    svc(`presence_faqs?site_id=eq.${site.id}&deleted_at=is.null&is_visible=is.true&select=id&limit=1`).catch(() => null),
  ]);
  const st = one(setQ) || {};
  const posts = rows(postQ);
  const own = new Set<string>(['/', '/about/', '/contact/', '/privacy/', '/accessibility/', '/search/', vocabFor(st.industry_key).offeringPath]);
  if (posts.length) own.add('/updates/');
  if (rows(faqQ).length) own.add('/faq/');
  for (const p of (Array.isArray(st.pages) ? st.pages : [])) if (p && p.slug) own.add(`/${String(p.slug).toLowerCase()}/`);
  for (const p of posts) if (p && p.slug) own.add(`/updates/${String(p.slug).toLowerCase()}/`);
  return own;
}
/** Builder item 732 (review Dec 13, L13 #3): the kept list read 1,000 at a time (the database answers
 *  1,000 at most, so a list of up to OLD_PAGES_MAX showed, checked and counted only the first 1,000).
 *  One answer as the callers read it before: the rows, or the first page that failed, as it came. */
async function keptPages(siteId: string, select: string): Promise<{ ok: boolean; status?: number; text?: string; json?: unknown } | null> {
  const all: unknown[] = [];
  for (let p = 0; p * 1000 <= OLD_PAGES_MAX; p++) {
    const r = await svc(`presence_old_pages?site_id=eq.${siteId}&select=${select}&order=path.asc&limit=1000&offset=${p * 1000}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return r;
    all.push(...r.json);
    if (r.json.length < 1000) break;
  }
  return { ok: true, status: 200, json: all };
}
async function forwardsOf(siteId: string): Promise<Array<{ from_path: string; to_path: string }> | null> {
  const r = await svc(`presence_redirects?site_id=eq.${siteId}&select=from_path,to_path&limit=1000`).catch(() => null);
  return r && r.ok ? rows(r).map((x) => ({ from_path: String(x.from_path), to_path: String(x.to_path) })) : null;
}

/** Keep old page addresses (never twice, never past OLD_PAGES_MAX): what the old site's page
 *  list or a pasted list named. Best-effort for a pasted list; the answer says how many are new. */
export async function keepOldAddresses(siteId: string, host: string, addresses: string[], source: 'sitemap' | 'list'): Promise<{ ok: boolean; added: number; total: number; ready: boolean }> {
  const had = await keptPages(siteId, 'path');
  if (missingTable(had)) return { ok: false, added: 0, total: 0, ready: false };
  if (!had || !had.ok) return { ok: false, added: 0, total: 0, ready: true };
  const known = new Set(rows(had).map((r) => String(r.path)));
  const fresh = [...new Set(addresses.map((a) => keptAddress(a)).filter((a): a is string => !!a && !a.includes('*')))].filter((a) => !known.has(a));
  const room = Math.max(0, OLD_PAGES_MAX - known.size);
  const add = fresh.slice(0, room).map((path) => ({ site_id: siteId, path, from_host: host.slice(0, 253), source }));
  if (add.length) {
    const w = await svc('presence_old_pages?on_conflict=site_id,path', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(add) }).catch(() => null);
    if (!w || !w.ok) return { ok: false, added: 0, total: known.size, ready: !missingTable(w) };
  }
  return { ok: true, added: add.length, total: known.size + add.length, ready: true };
}

/** The old site's address on file: the address a Hosted elsewhere client's workspace kept
 *  (presence_monitor_connections), or the host the page list was read from. */
async function oldSiteOf(site: SiteRow): Promise<{ host: string; address: string; read_at: string | null; pages: number; facts: Record<string, unknown>; ready: boolean }> {
  const [connQ, oldQ] = await Promise.all([
    svc(`presence_monitor_connections?site_id=eq.${site.id}&select=domain,url&limit=1`).catch(() => null),
    svc(`presence_old_sites?site_id=eq.${site.id}&select=host,read_at,pages,facts&limit=1`).catch(() => null),
  ]);
  const conn = one(connQ), old = one(oldQ);
  const host = String(old?.host || conn?.domain || '').toLowerCase();
  return { host, address: String(conn?.url || (host ? `https://${host}` : '')), read_at: old?.read_at || null, pages: Number(old?.pages) || 0, facts: (old?.facts && typeof old.facts === 'object') ? old.facts : {}, ready: !missingTable(oldQ) };
}

// ═══ GET /redirects/old ═══════════════════════════════════════════════════════════
export async function handleOldPagesList(site: SiteRow, cors: Record<string, string>) {
  const [q, old, own, fw] = await Promise.all([
    keptPages(site.id, 'path,from_host,source,kept_at,checked_at,check_state,lands_at'),
    oldSiteOf(site), sitePagesNow(site), forwardsOf(site.id),
  ]);
  if (missingTable(q)) return json({ data: { ready: false, host: old.host || null, total: 0, pages: [] } }, 200, cors);
  if (!q || !q.ok || !fw) return json({ error: 'read_failed', message: 'The old page list couldn’t be read just now.' }, 502, cors);
  const counts = { page: 0, forward: 0, none: 0 }, checked = { page: 0, forwards: 0, missing: 0, error: 0 };
  let checkedAt = '';
  const pages = rows(q).map((r) => {
    const p = paperState(String(r.path), own, fw);
    counts[p.state]++;
    if (r.check_state && r.check_state in checked) { checked[r.check_state as CheckState]++; if (String(r.checked_at || '') > checkedAt) checkedAt = String(r.checked_at); }
    return { path: String(r.path), source: r.source, now: p.state, to: p.to, checked_at: r.checked_at || null, check: r.check_state || null, lands_at: r.lands_at || '' };
  });
  return json({ data: { ready: true, host: old.host || null, read_at: old.read_at, total: pages.length, counts, checked: { ...checked, at: checkedAt || null }, live: !!site.last_published_at, address: siteOrigin(site) || null, pages } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

// ═══ POST /redirects/old {from} ════════════════════════════════════════════════════
/** Read the old site's page list, keep it, and keep what its home page carries (Google's and
 *  Bing's proof codes, the analytics tags, which builder it was made with), then answer with
 *  the same suggestions as Read its pages. Refused for this site's own address: after the
 *  switch the old domain shows this site, and reading it would keep the wrong list. */
export async function handleOldPagesRead(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let b: { from?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const old = await oldSiteOf(site);
  const raw = String(b.from || old.address || old.host || '').trim().slice(0, 300);
  if (!raw) return json({ error: 'bad_from', message: 'Type the old website’s address, like oldsite.com.' }, 422, cors);
  if (!(await rateAllow(`oldpages:${site.id}`, 20, 3600))) return json({ error: 'rate_limited', message: 'That was read a lot just now. Try again in an hour.' }, 429, cors);
  const { readOldPages, ownPageList } = await import('./search.ts');
  const read = await readOldPages(site, raw);
  if (!read.ok) return json({ error: read.error, message: read.message }, read.status, cors);
  const kept = await keepOldAddresses(site.id, read.host, read.pages, 'sitemap');
  if (!kept.ready) return notReady(cors);
  // the old home page, while it still shows the old site
  const home = await fetchPublic(read.origin + '/', (u: string) => assertPublicHttpUrl(u), { ua: UA, accept: 'text/html,*/*;q=0.5', timeoutMs: 6000, maxBytes: 1024 * 1024 }).catch(() => null);
  const facts = home && home.status === 200 ? { ...oldHomeFacts(home.text), platform: detectPlatform(home.text) } : null;
  await svc('presence_old_sites?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: site.id, host: read.host.toLowerCase().slice(0, 253), read_at: new Date().toISOString(), pages: kept.total, ...(facts ? { facts } : {}) }) }).catch(() => null);
  if (kept.added) await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Kept ${kept.added} page address${kept.added === 1 ? '' : 'es'} of ${read.host}`, principal, provenance: 'human', fields: ['old_pages'] }).catch(() => {});
  const own = await ownPageList(site);
  const lines = foldFolders(suggestTargets(read.pages, own), new Set(own.map((p) => p.path))).slice(0, IMPORT_MAX_LINES);
  return json({ data: { host: read.host, found: read.pages.length, ...(read.from_home ? { from_home: true } : {}), kept_now: kept.added, kept: kept.total, lines, sure: lines.filter((l) => l.sure).length, facts } }, 200, cors);
}

// ═══ POST /redirects/old/check {paths} ════════════════════════════════════════════
/** Ask the live site for each of up to 25 kept old addresses, the way a visitor's browser
 *  would: no redirect is followed past this site's own addresses, and another website is never
 *  fetched. Each answer is kept on the address. The page sends the list in batches. */
export async function handleOldPagesCheck(req: Request, site: SiteRow, cors: Record<string, string>) {
  let b: { paths?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const want = Array.isArray(b.paths) ? [...new Set(b.paths.map((p) => String(p || '')).filter(Boolean))].slice(0, CHECK_BATCH) : [];
  if (!want.length) return json({ error: 'bad_request', message: 'Say which old addresses to check.' }, 400, cors);
  const origin = siteOrigin(site);
  if (!site.last_published_at || !origin) return json({ error: 'not_live', message: 'Publish first: the check asks the live site for each old address.' }, 409, cors);
  if (!(await rateAllow(`oldcheck:${site.id}`, 120, 3600))) return json({ error: 'rate_limited', message: 'Checked a lot just now. Try again in a few minutes.' }, 429, cors);
  // only addresses on the kept list are asked for (the whole list is small: at most 2,000)
  const q = await keptPages(site.id, 'path');
  if (missingTable(q)) return notReady(cors);
  const onList = new Set(rows(q).map((r) => String(r.path)));
  const kept = want.filter((p) => onList.has(p));
  if (!kept.length) return json({ error: 'not_found', message: 'Those addresses aren’t on the kept list. Keep the old page list first.' }, 404, cors);
  const hosts = ownHosts(site);
  const at = new Date().toISOString();
  const results = await fewAtATime(kept, 5, async (path) => {
    const hops: Hop[] = [];
    let url = origin + path;
    try {
      for (let i = 0; i < 5; i++) {
        const host = new URL(url).hostname.toLowerCase();
        if (!hosts.includes(host)) break;   // a forward to another website: that's where it lands, unread
        const r = await guardedFetch(url, { method: 'GET', headers: { 'User-Agent': 'StudioOS-OldAddressCheck/1.0', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(6000) }, { follow: false });
        await r.body?.cancel().catch(() => {});
        const location = r.headers.get('location');
        hops.push({ url, status: r.status, location });
        if (!(r.status >= 300 && r.status < 400 && location)) break;
        url = new URL(location, url).href;
      }
    } catch { /* what was answered so far is the answer */ }
    const v = checkVerdict(hops, hosts);
    return { path, check: v.state, lands_at: v.lands_at.slice(0, 300), checked_at: at };
  });
  await svc('presence_old_pages?on_conflict=site_id,path', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(results.map((r) => ({ site_id: site.id, path: r.path, checked_at: r.checked_at, check_state: r.check, lands_at: r.lands_at }))) }).catch(() => null);
  return json({ data: { checked: results, at } }, 200, cors);
}

// ═══ GET /redirects/missed ══════════════════════════════════════════════════════════
/** The addresses people tried last week that aren't here (visits to the "not found" page),
 *  each with a suggested page to forward it to. */
export async function handleMissedAddresses(site: SiteRow, cors: Record<string, string>) {
  const since = new Date(Date.now() - MISSED_DAYS * DAY_MS).toISOString();
  const [q, own, fw] = await Promise.all([
    svc(`presence_visits?site_id=eq.${site.id}&kind=eq.missing&ts=gte.${encodeURIComponent(since)}&select=path,visitor_hash,ts&order=ts.desc&limit=5000`).catch(() => null),
    sitePagesNow(site), forwardsOf(site.id),
  ]);
  if (!q || !q.ok || !fw) return json({ error: 'read_failed', message: 'The addresses people tried couldn’t be read just now.' }, 502, cors);
  const list = missedAddresses(rows(q) as Array<{ path: string; visitor_hash?: string | null; ts: string }>, own, fw);
  const { ownPageList } = await import('./search.ts');
  const suggest = new Map(suggestTargets(list.map((m) => m.path), await ownPageList(site)).map((s) => [s.from, s.to]));
  const { normalizeOldPath } = await import('../lib/redirect_import.ts');
  return json({ data: { days: MISSED_DAYS, rows: list.map((m) => { const n = normalizeOldPath(m.path); return { ...m, suggest: n.ok ? suggest.get(n.path) || '/' : '/' }; }) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

// ═══ GET /move ═════════════════════════════════════════════════════════════════════
/** The move's steps, for a site with an old website on file: a Hosted elsewhere client moved
 *  here (item 522), or a site whose old page list was kept. A site with neither answers
 *  { moving: false } and the card stays away. */
export async function handleMove(site: SiteRow, cors: Record<string, string>) {
  if (site.edition === 'monitor') return json({ data: { moving: false } }, 200, cors);
  const old = await oldSiteOf(site);
  if (!old.host) return json({ data: { moving: false } }, 200, cors);
  const since = new Date(Date.now() - MISSED_DAYS * DAY_MS).toISOString();
  const [keptQ, own, fw, domEv, missQ, tz] = await Promise.all([
    keptPages(site.id, 'path,checked_at,check_state,kept_at'),
    sitePagesNow(site), forwardsOf(site.id),
    site.custom_domain ? svc(`presence_change_events?site_id=eq.${site.id}&entity_type=eq.domain&action=in.(create,update)&select=created_at&order=created_at.desc&limit=1`).catch(() => null) : Promise.resolve(null),
    site.custom_domain ? svc(`presence_visits?site_id=eq.${site.id}&kind=eq.missing&ts=gte.${encodeURIComponent(since)}&select=path,visitor_hash,ts&limit=5000`).catch(() => null) : Promise.resolve(null),
    studioZone(site.id).catch(() => ''),
  ]);
  const kept = rows(keptQ);
  const switched = sameSiteName(site.custom_domain, old.host);
  let checkedAt = '', checkMissing = 0, keptAt = '';
  for (const r of kept) {
    if (String(r.checked_at || '') > checkedAt) checkedAt = String(r.checked_at);
    if (r.check_state === 'missing') checkMissing++;
    if (!keptAt || String(r.kept_at || '') < keptAt) keptAt = String(r.kept_at || '');
  }
  const switchedAt = String(one(domEv)?.created_at || '');
  const plan = moveSteps({
    tz,
    host: old.host, kept: kept.length, keptAt: old.read_at || keptAt || null,
    paperNone: fw ? kept.filter((r) => paperState(String(r.path), own, fw).state === 'none').length : 0,
    published: !!site.last_published_at, domain: site.custom_domain || null, switched,
    checkedAt: checkedAt || null, checkMissing, checkedAfterSwitch: !!checkedAt && !!switchedAt && checkedAt > switchedAt,
    missedWeek: switched && fw ? missedAddresses(rows(missQ) as Array<{ path: string; visitor_hash?: string | null; ts: string }>, own, fw).length : 0,
  });
  // builder item 525: the five lines outside the site, after the move's own steps
  const outside = outsideSteps({ ...(await outsideFacts(site, old, switched, switchedAt || null)), tz });
  const steps = [...plan.steps, ...outside];
  const done = steps.filter((s) => s.state === 'done').length;
  return json({ data: { moving: true, ready: old.ready && !missingTable(keptQ), host: old.host, address: old.address, switched, domain: site.custom_domain || null, facts: old.facts, steps, done, total: steps.length } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Builder item 525: what the five outside lines are worked out from, each read best-effort:
 *  the Google listing's website link, the codes and tag this site carries, the old home page's,
 *  the studio's marks, the domain's mail records, and who keeps the domain's records. */
async function outsideFacts(site: SiteRow, old: { host: string; read_at: string | null; facts: Record<string, unknown> }, switched: boolean, switchedAt: string | null) {
  const domain = site.custom_domain || old.host;
  const [setQ, tagQ, connQ, dataQ, regQ, marks, zone] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=google_site_verification,bing_site_verification&limit=1`).catch(() => null),
    svc(`presence_settings?site_id=eq.${site.id}&select=google_tag_id&limit=1`).catch(() => null),   // 0155's column; it asked for "ad_tags", which was never one, so the tag never read as moved (found with builder item 822)
    svc(`presence_connections?site_id=eq.${site.id}&provider_key=eq.google_business_profile&select=status&limit=1`).catch(() => null),
    svc(`presence_connected_data?site_id=eq.${site.id}&provider_key=eq.google_business_profile&select=data&limit=1`).catch(() => null),
    svc(`presence_sites?id=eq.${site.id}&select=domain_dns_host&limit=1`).catch(() => null),
    readReservedJson(site.id, RESERVED_NAMES.moveMarks).catch(() => null) as Promise<{ sitemap?: string | null; cancel?: string | null } | null>,
    domain ? readZone(bareDomain(domain), new Date().toISOString()).catch(() => null) : Promise.resolve(null),
  ]);
  const st = one(setQ) || {}, f = old.facts || {};
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const data = one(dataQ)?.data || {};
  const bare = domain ? bareDomain(domain) : '';
  const mail = zone && !notRead(zone, { type: 'MX', name: bare }) ? emailFacts(zone.records || [], bare) : null;   // null: couldn't be read (builder item 677)
  return {
    host: old.host, domain: site.custom_domain || null, switched, switchedAt, nowIso: new Date().toISOString(),
    listing: { connected: one(connQ)?.status === 'connected', website: String(data?.location?.website || data?.website || '') || null },
    old: { read: !!old.read_at, google: strs(f.google), bing: strs(f.bing), tags: strs(f.tags), platform: String(f.platform || '') },
    codes: { google: String(st.google_site_verification || ''), bing: String(st.bing_site_verification || ''), tag: String(one(tagQ)?.google_tag_id || '') },
    marks: { sitemap: marks?.sitemap || null, cancel: marks?.cancel || null },
    mail: mail ? { has: mail.hasMail, provider: mail.provider ? mail.provider.name : null, mx: (zone?.records || []).filter((r) => r.type === 'MX').map((r) => String(r.value)) } : null,
    recordsAt: String(one(regQ)?.domain_dns_host || ''),
  };
}

// ═══ POST /move/mark {key, done} ═══════════════════════════════════════════════════
/** Builder item 525: the studio marks an outside step done that nothing here can see happen:
 *  the sitemap handed to Google and Bing, the old plan cancelled. done:false takes the mark off. */
export async function handleMoveMark(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let b: { key?: unknown; done?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const key = b.key === 'sitemap' || b.key === 'cancel' ? b.key : '';
  if (!key || typeof b.done !== 'boolean') return json({ error: 'bad_request', message: 'Say which step, and whether it is done.' }, 400, cors);
  const at = new Date().toISOString();
  const saved = await updateReservedJson(site.id, RESERVED_NAMES.moveMarks, (cur) => ({ ...((cur && typeof cur === 'object') ? cur as Record<string, unknown> : {}), [key]: b.done ? at : null }), principal.email || principal.userId || 'studio').catch(() => null);
  if (!saved) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  return json({ data: { key, done: b.done, at: b.done ? at : null } }, 200, cors);
}
