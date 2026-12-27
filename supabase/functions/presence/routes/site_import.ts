// ── Bringing in an old website (builder item 535, Nov 30 2026; polish, item 617, Dec 2026) ─
//   POST /import/old-site/plan  {from}         read the old site's page list; each address the home page, a page, a post or neither
//     Builder item 878: with no page list (no sitemap), the old home page and the pages it links to are the list
//   POST /import/old-site/bring {from, urls}   bring up to three of them in: words, photos, Google's words, dates
// A page becomes a draft page of this site's own (hidden from the menu until the studio places
// it), with its Google headline and description; its photos go into Files. A post becomes a post
// with its own date, its first photo its picture, and its old address forwards to its new one by
// itself. Pages wait hidden in the draft for the studio to tidy; posts go up with the next publish,
// as the box says when they come in (item 645), so the old posts' forwards never lead to a missing
// page at launch (builder item 731: this header used to say nothing was published). What came in is
// kept (reserved JSON), so nothing comes in twice: saved after each page, and merged with what
// another press saved meanwhile (item 731; two presses at once lost each other's list). Another website is read only through the
// public-address guard; this site's own address is never read as the old one.
// Item 617: the site holds 40 pages of its own (lib/site_limits.ts), not 20; the old home page
// comes in as "Old home page" for its words to go on Home, and its old address forwards to Home;
// an old address in a folder (/work/our-cafe) forwards to its page here too; a photo shown on many
// old pages comes into Files once; and a button that pointed at an old page points at that page
// here, in every page brought in, once both are in.
// Item 626: www.oldsite.com and oldsite.com are one old website. What came in was kept under the
// name typed that day and compared exactly, so the same site typed the other way offered every
// page again as new, a press brought each in a second time, and the first list was forgotten.
// The list of what came in and the photos in Files now match either way (sameSiteName, photoKey);
// links and forwards already did.
// Review of item 878 (Dec 22): only the old website's own pages, each once. What was typed may be a page, or a folder on a
// host many share (homepages.example/~smith, a shop's page on a social site): that page is read, and only what lies under
// its folder is offered. A page that sends visitors to another website is left out and says where it goes. A page is one
// whichever way its address is written, and wherever it leads on the old website (samePage). And what couldn't be read
// here, what came in before or how much room is left, stops the list or the press: it was taken for "nothing yet".
import { json } from '../../_shared/http.ts';
import { svc, svcCount } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { siteOrigin, hostedName } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { assertPublicHttpUrl, normalizeSiteUrl, guardedFetch } from '../../_shared/tools/url_guard.ts';
import { fetchPublic, ownHost, sameSite, looksLikeHtml } from '../../_shared/site_discovery.ts';
import { sitemapLocs, sitemapEntries, robotsLists, parseRedirectList, planImport, REDIRECT_CAP } from '../lib/redirect_import.ts';
import { classifyOldAddress, homePageLinks, isOldHome, oldAddress, oldFolder, samePage, readOldPage, pageSections, oldPostText, importedPageSlug, importedPostSlug, linkHere, knownKey, relinkPages, photoKey, IMPORT_BATCH, PHOTOS_PER_PAGE } from '../lib/site_import.ts';
import { sameSiteName } from '../lib/old_addresses.ts';
import { PAGES_MAX } from '../lib/site_limits.ts';
import { validateBlocks } from '../lib/site_blocks.ts';
import { importImage } from '../lib/media.ts';
import { getTemplate } from '../lib/render.ts';
import { pageAddresses } from '../lib/forwards.ts';   // builder item 963
import { siteVocab } from '../lib/industry_vocab.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { SITE_OWN_PAGES } from '../lib/site_pages.ts';
import { onlyTheHeadline } from '../lib/site_import.ts';   // builder item 776

const UA = 'Mozilla/5.0 (compatible; StudioOS-Import/1.0; +https://davisdigitalstudio.com)';
const PLAN_MAX = 300, PHOTO_BYTES = 10 * 1024 * 1024;
export const OLD_HOME_TITLE = 'Old home page';
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
const guard = (u: string) => assertPublicHttpUrl(u);
const LIST_UNREAD = { error: 'read_failed', message: 'What came in before couldn’t be read just now, so nothing was brought in. Try again in a moment.' };
const ROOM_UNREAD = { error: 'read_failed', message: 'How much room this website has couldn’t be read just now, so nothing was brought in. Try again in a moment.' };
const oldPageAt = (u: string) => fetchPublic(u, guard, { ua: UA, accept: 'text/html,*/*;q=0.5', timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 }).catch(() => null);
type Done = Record<string, { kind: string; slug: string; at: string }>;
interface ImportState { host?: string; done?: Done }
/** What came in before; undefined when it couldn't be read, which is never "nothing yet". */
const cameIn = (siteId: string) => readReservedJsonOrThrow(siteId, RESERVED_NAMES.siteImport).catch(() => undefined) as Promise<ImportState | null | undefined>;

/** The old site's origin and host, and the page or folder that was typed; refusing this site's own addresses. */
function oldOrigin(site: SiteRow, raw: unknown): { origin: string; host: string; path: string } | { error: string; message: string } {
  const o = normalizeSiteUrl(String(raw || '').slice(0, 300));
  let host = ''; try { host = o ? new URL(o).hostname.toLowerCase() : ''; } catch { host = ''; }
  if (!o || !host) return { error: 'bad_from', message: 'Type the old website’s address, like oldsite.com.' };
  const mine = [site.custom_domain || '', site.netlify_site_id ? `${hostedName(site.id)}.netlify.app` : '', (() => { try { return new URL(siteOrigin(site) || 'https://invalid.example').hostname; } catch { return ''; } })()].filter(Boolean);
  if (mine.some((h) => sameSite(h, host))) return { error: 'same_site', message: 'That’s this website’s own address. Type the old website’s address.' };
  const u = new URL(o);
  return { origin: u.origin, host, path: u.pathname + u.search };
}

/** How much room the site has left: its own pages (20), posts and files (the template's caps). Null when it couldn't be read. */
async function roomLeft(site: SiteRow): Promise<{ pages: number; posts: number; files: number; pagesNow: number } | null> {
  const t = getTemplate(site.template_slug, site.template_version);
  const [setQ, posts, files] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=pages&limit=1`).catch(() => null),
    svcCount(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null`).catch(() => null),
    svcCount(`presence_media?site_id=eq.${site.id}&deleted_at=is.null`).catch(() => null),
  ]);
  if (!setQ || !setQ.ok || posts === null || files === null) return null;
  const pagesNow = (rows(setQ)[0]?.pages || []).length;
  const postMax = t?.manifest.entities.posts?.max ?? 50, fileMax = t?.manifest.entities.media?.max ?? 100;
  return { pages: Math.max(0, PAGES_MAX - pagesNow), posts: Math.max(0, postMax - posts), files: Math.max(0, fileMax - files), pagesNow };
}

// ═══ POST /import/old-site/plan ═════════════════════════════════════════════════════
export async function handleImportPlan(req: Request, site: SiteRow, cors: Record<string, string>) {
  let b: { from?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const o = oldOrigin(site, b.from);
  if ('error' in o) return json(o, 422, cors);
  if (!(await rateAllow(`siteimport-plan:${site.id}`, 30, 3600))) return json({ error: 'rate_limited', message: 'That was read a lot just now. Try again in an hour.' }, 429, cors);
  const get = (u: string) => fetchPublic(u, guard, { ua: UA, accept: 'application/xml,text/xml,*/*;q=0.5', timeoutMs: 6000, maxBytes: 3 * 1024 * 1024 });
  const robotsAt = (at: string) => fetchPublic(at + '/robots.txt', guard, { ua: UA, accept: 'text/plain,*/*;q=0.5', timeoutMs: 5000, maxBytes: 256 * 1024 }).catch(() => null);
  // builder item 878: an old site with no padlock answers only over http; an address typed with https:// is read as typed
  const unsafe = /^\s*https?:/i.test(String(b.from || '')) ? '' : o.origin.replace(/^https:/, 'http:');
  const [safe, open] = await Promise.all([robotsAt(o.origin), unsafe ? robotsAt(unsafe) : null]);
  const robots = safe || open, origin = !safe && open ? unsafe : o.origin;
  const theirs = (u: string) => { try { return ownHost(new URL(u).hostname, o.host); } catch { return false; } };
  // what can be told when there is no list: the editor's box then takes a page's address, one at a time
  const none = async (message: string) => { const room = await roomLeft(site); return room ? json({ error: 'no_sitemap', host: o.host, origin, room, batch: IMPORT_BATCH, message }, 422, cors) : json(ROOM_UNREAD, 502, cors); };
  const moved = (u: URL) => {
    const at = u.hostname.toLowerCase(), path = oldAddress(u.pathname + u.search), top = isOldHome(path);
    return json({ error: 'moved', message: `That address sends visitors to ${top ? at : `${(at + path).slice(0, 200)}, a page on another website`}. ${top && !sameSite(at, o.host) ? 'Type that one instead.' : 'If that is the old website, type that address instead.'}` }, 422, cors);
  };
  // the page or folder that was typed, when it isn't the whole website: read first, since where it leads names its folder
  let folder = oldFolder(o.path), front: { url: string; text: string } | null = null;
  if (folder) {
    const page = await oldPageAt(origin + o.path), typed = (o.host + o.path).slice(0, 200);
    if (!page) return none(`Nothing answered at ${typed} just now. Check the address, or add its pages one at a time by address.`);
    if (!theirs(page.url)) return moved(new URL(page.url));
    if (page.status === 404 || page.status === 410) return none(`There is no page at ${typed}. Check the address, or type ${o.host} alone for the whole website.`);
    if (page.status !== 200 || !looksLikeHtml(page.text)) return none(`We couldn’t find a list of pages on ${o.host}. Its pages can be added one at a time by address.`);
    const at = new URL(page.url);
    folder = oldFolder(at.pathname + at.search); front = folder ? page : null;
  }
  const declared = robots && robots.status === 200 && theirs(robots.url) && !looksLikeHtml(robots.text) ? robotsLists(robots.text) : [];
  const tries = [...new Set([...(folder ? [origin + folder + 'sitemap.xml'] : []), ...declared.filter(theirs), origin + '/sitemap.xml'])].slice(0, folder ? 4 : 3);
  const found = new Map<string, { url: string; path: string; list: string; lastmod: string | null }>();   // each page once, by samePage
  const take = (url: string, list: string, lastmod: string | null = null, typed = false) => {
    const u = new URL(url), path = oldAddress(u.pathname + u.search), key = samePage(path);
    if ((typed || !folder || path.toLowerCase().startsWith(folder.toLowerCase())) && found.size < PLAN_MAX && !found.has(key)) found.set(key, { url: typed ? u.origin + path : u.href, path, list, lastmod });
  };
  if (front) take(front.url, '', null, true);
  const first = found.size;
  for (const url of tries) {
    const r = await get(url).catch(() => null);
    if (!r || r.status !== 200 || !theirs(r.url) || looksLikeHtml(r.text)) continue;
    const top = sitemapLocs(r.text);
    const lists = [{ name: url, xml: r.text }, ...(await Promise.all(top.children.filter(theirs).slice(0, 8).map(async (c) => ({ name: c, xml: await get(c).then((x) => (x && x.status === 200 ? x.text : '')).catch(() => '') }))))];
    for (const l of lists) {
      for (const x of sitemapEntries(l.xml)) {
        const loc = (/<loc>\s*([^<\s]+)\s*<\/loc>/i.exec(x) || [])[1]; if (!loc) continue;
        const lastmod = (/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(x) || [])[1] || null;
        const at = loc.replace(/&amp;/g, '&'); if (theirs(at)) take(at, l.name.split('/').pop() || '', lastmod);
      }
    }
    if (found.size > first) break;
  }
  const fromHome = found.size === first;
  if (fromHome && front) homePageLinks(front.text, front.url).forEach((url) => take(url, ''));
  else if (fromHome) {
    const home = await oldPageAt(origin + '/');
    if (home && !theirs(home.url)) return moved(new URL(home.url));
    if (!home || home.status !== 200 || !looksLikeHtml(home.text)) return none(home ? `We couldn’t find a list of pages on ${o.host}. Its pages can be added one at a time by address.` : `Nothing answered at ${o.host} just now. Check the address, or add its pages one at a time by address.`);
    [origin + '/', ...homePageLinks(home.text, home.url)].forEach((url) => take(url, ''));
  }
  const [room, state] = await Promise.all([roomLeft(site), cameIn(site.id)]);
  if (state === undefined) return json(LIST_UNREAD, 502, cors);
  if (!room) return json(ROOM_UNREAD, 502, cors);
  const done = (state && sameSiteName(state.host, o.host) && state.done) || {};   // item 626: with or without www
  const has = new Set(Object.keys(done).map(samePage));
  const items = [...found.values()].map((f) => ({ ...f, kind: classifyOldAddress(f.path, f.list), done: has.has(samePage(f.path)) }))
    .sort((a, b) => (a.kind === 'home' ? 0 : 1) - (b.kind === 'home' ? 0 : 1));
  return json({ data: { host: o.host, origin, ...(fromHome ? { from_home: true } : {}), ...(folder ? { under: o.host + folder.slice(0, -1) } : {}), items: items.filter((i) => i.kind !== 'skip'), left_out: items.filter((i) => i.kind === 'skip').length, room, batch: IMPORT_BATCH } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Builder item 731 (review Dec 13, L15 #9): a photo's bytes, stopping at `max`: refused at once when
 *  its stated size is over, and read with a running count when it says none. Null when too big. */
async function readCapped(r: Response, max: number): Promise<Uint8Array | null> {
  const said = Number(r.headers.get('content-length') || '');
  if (Number.isFinite(said) && said > max) { await r.body?.cancel().catch(() => {}); return null; }
  if (!r.body) return new Uint8Array(0);
  const reader = r.body.getReader(), parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** One photo from the old site into Files. Null when it isn't a photo we take, or there's no room. */
async function bringPhoto(siteId: string, src: string, alt: string, title: string, fromPage: string, headline: boolean): Promise<string | null> {
  try {
    const r = await guardedFetch(src, { headers: { 'User-Agent': UA, Accept: 'image/jpeg,image/png,image/webp;q=0.9' }, signal: AbortSignal.timeout(8000) });
    const mime = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) { await r.body?.cancel().catch(() => {}); return null; }
    const bytes = await readCapped(r, PHOTO_BYTES);
    if (!bytes || !bytes.length) return null;
    // builder item 776: the old page's title is not what a photo shows, so one with only that still needs a description;
    // what the old website itself said of it is one, unless it is only the post's headline
    const own = alt.length >= 3, words = own ? alt : title.length >= 3 ? title : 'A photo from the old website';
    const res = await importImage(siteId, bytes, mime, words.slice(0, 300), { collection: 'import', metadata: { source: 'old_site', from: src.slice(0, 500), page: fromPage.slice(0, 500), words_were: own && !headline ? 'described' : 'place' } });
    return 'error' in res ? null : String((res as { media_id?: string }).media_id || '') || null;
  } catch { return null; }
}

// ═══ POST /import/old-site/bring ════════════════════════════════════════════════════
export async function handleImportBring(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let b: { from?: unknown; urls?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const o = oldOrigin(site, b.from);
  if ('error' in o) return json(o, 422, cors);
  const urls = (Array.isArray(b.urls) ? b.urls : []).map((u) => String(u || '')).filter((u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && ownHost(x.hostname, o.host); } catch { return false; } }).slice(0, IMPORT_BATCH);
  if (!urls.length) return json({ error: 'bad_request', message: `Say which pages of ${o.host} to bring in.` }, 400, cors);
  if (!(await rateAllow(`siteimport:${site.id}`, 120, 3600))) return json({ error: 'rate_limited', message: 'A lot came in just now. Try the rest in a few minutes.' }, 429, cors);
  const [kept, left, media] = await Promise.all([cameIn(site.id), roomLeft(site), svc(`presence_media?site_id=eq.${site.id}&collection=eq.import&deleted_at=is.null&select=id,metadata&limit=1000`).catch(() => null)]);
  if (kept === undefined) return json(LIST_UNREAD, 502, cors);
  if (!left || !media || !media.ok) return json(ROOM_UNREAD, 502, cors);
  const state = kept || {};
  // item 626: the same old site typed with or without www keeps its list (it used to start again,
  // and the save below wrote over what came in before)
  const done: Done = sameSiteName(state.host, o.host) && state.done ? { ...state.done } : {};
  let room = left;
  // item 617: a photo the old site shows on many pages comes into Files once
  // (item 626: by photoKey, so www.oldsite.com/shop.jpg and oldsite.com/shop.jpg are one photo)
  const had = new Map<string, string>(rows(media).filter((m) => m && m.metadata && typeof m.metadata.from === 'string').map((m) => [photoKey(String(m.metadata.from)), String(m.id)]));
  // the old pages already here, by their old address, for the buttons that pointed at them
  const known = new Map<string, string>(Object.entries(done).filter(([, d]) => d.kind !== 'post').map(([p, d]) => [knownKey(p), d.slug]));
  const results: Array<Record<string, unknown>> = [];
  const forwards: string[] = [];
  let fwSaved = 0;
  // item 731 (L15 #8): what came in is saved after each page, merged with what is there now (another
  // press may have saved since this one read it), so a press cut off part-way keeps what it did.
  // Each save carries every page of this press, so one that fails is made good by the next, or by one more at the end
  let noted = true;
  const saveDone = async () => { noted = !!(await updateReservedJson(site.id, RESERVED_NAMES.siteImport, (cur) => {
    const c = (cur && typeof cur === 'object' ? cur : {}) as ImportState;
    return { host: o.host, done: { ...(sameSiteName(c.host, o.host) && c.done ? c.done : {}), ...done } };
  }, principal.email || principal.userId || 'studio').catch(() => null)); };
  for (const url of urls) {
    const at = new URL(url), path = oldAddress(at.pathname + at.search);
    // item 878: a page named after the "?" gets no forward: the host can't tell /?p=12 from /?p=13, so it would take both.
    // Its name here comes from its title
    const named = path.includes('?'), from = [path], forward = (to: string) => from.filter((p) => !p.includes('?') && p.replace(/\/?$/, '/') !== to).map((p) => `${p}  ${to}`);
    /** In already, under this name or another? Then it is said, with its forward. */
    const inAlready = (at: string): boolean => {
      const was = Object.keys(done).find((p) => samePage(p) === samePage(at)); if (!was) return false;
      // PR 703 review S1: a press cut off between a page's done mark and its forward left the old address
      // with none; its forward is offered again (addForwards never adds one twice)
      const d = done[was], to = d.kind === 'post' ? `/updates/${d.slug}/` : d.kind === 'home' ? '/' : `/${d.slug}/`;
      forwards.push(...forward(to));
      results.push({ url, path, state: 'already', kind: d.kind, slug: d.slug }); return true;
    };
    if (inAlready(path)) continue;
    const page = await oldPageAt(url);
    if (page && (page.status === 404 || page.status === 410)) { results.push({ url, path, state: 'unread', gone: true, message: 'There is no page at that address.' }); continue; }   // item 878: an address typed wrong
    if (!page || page.status !== 200 || !looksLikeHtml(page.text)) { results.push({ url, path, state: 'unread', message: 'That page didn’t answer just now.' }); continue; }
    // where it led: to another website, whose page isn't this one's; to the old home page, which is a page of its own; or to
    // another page of the old website, which is then the page, in already or not
    const landed = new URL(page.url || url), led = oldAddress(landed.pathname + landed.search);
    const why = !ownHost(landed.hostname, at.hostname) && !ownHost(landed.hostname, o.host) ? `sends visitors to ${landed.hostname}` : isOldHome(led) && !isOldHome(path) ? 'leads to the home page' : '';
    if (why) { results.push({ url, path, state: 'unread', gone: true, why, message: `That address ${why}.` }); continue; }
    if (samePage(led) !== samePage(path)) { if (inAlready(led)) continue; from.push(led); }
    const read = readOldPage(page.text, page.url || url);
    const ck = classifyOldAddress(path);
    const kind: 'home' | 'page' | 'post' = ck === 'home' ? 'home' : ck === 'post' || read.isPost ? 'post' : 'page';
    if (kind !== 'post' && room.pages <= 0) { results.push({ url, path, state: 'full', kind, message: `The site holds ${PAGES_MAX} pages of its own.` }); continue; }
    if (kind === 'post' && room.posts <= 0) { results.push({ url, path, state: 'full', kind, message: 'The site holds no more posts.' }); continue; }
    // its photos, into Files, while there is room (one already brought in is used again), three at a
    // time (item 731, L15 opt-2: one at a time, a press of three pages could take nearly three minutes)
    const wanted = [...new Set(read.nodes.filter((n) => n.kind === 'img' && n.src).map((n) => n.src!))].slice(0, kind === 'post' ? 1 : PHOTOS_PER_PAGE);
    const ids = new Map<string, string>();
    let photosLeftOut = 0, photosNew = 0;
    const toFetch: string[] = [];
    for (const src of wanted) {
      const key = photoKey(src);
      if (had.has(key)) { ids.set(src, had.get(key)!); continue; }
      if (toFetch.some((x) => photoKey(x) === key)) continue;
      if (room.files - toFetch.length <= 0) { photosLeftOut++; continue; }
      toFetch.push(src);
    }
    for (let i = 0; i < toFetch.length; i += 3) {
      const got = await Promise.all(toFetch.slice(i, i + 3).map((src) => {
        const alt = read.nodes.find((n) => n.kind === 'img' && n.src === src)?.alt || '';
        return bringPhoto(site.id, src, alt, read.title || '', url, kind === 'post' && onlyTheHeadline(alt, read));
      }));
      toFetch.slice(i, i + 3).forEach((src, j) => {
        const id = got[j];
        if (id) { ids.set(src, id); had.set(photoKey(src), id); photosNew++; room = { ...room, files: room.files - 1 }; } else photosLeftOut++;
      });
    }
    if (kind !== 'post') {
      const title = kind === 'home' ? OLD_HOME_TITLE : (read.title || read.seoTitle || path.split('/').filter(Boolean).pop() || 'Page').slice(0, 120);
      const saved = await addDraftPage(site.id, kind === 'home' ? '/home' : named ? '' : path, path, title, read, (src) => ids.get(src) || null, o.host, known, kind === 'home');
      if (!saved) { results.push({ url, path, state: 'failed', kind, message: 'That page didn’t save. Try it again.' }); continue; }
      // the old address forwards to its page here whenever the two differ: a folder (/work/x),
      // a capital letter, a built-in page's name taken; the old home page's to Home
      const to = kind === 'home' ? '/' : `/${saved.slug}/`;
      // PR 703 review S1: the forward is saved before the page is marked done, so a cut-off press never
      // keeps a page whose old address forwards nowhere
      if (forward(to).length) fwSaved += await addForwards(site, forward(to));
      from.forEach((p) => { done[p] = { kind, slug: saved.slug, at: new Date().toISOString() }; known.set(knownKey(p), saved.slug); });
      await saveDone();
      room = { ...room, pages: room.pages - 1 };
      results.push({ url, path, state: 'in', kind, slug: saved.slug, title, sections: saved.sections, left_out: saved.leftOut + (read.cut ? 1 : 0), photos: ids.size, photos_new: photosNew, photos_left_out: photosLeftOut });
    } else {
      const title = (read.title || read.seoTitle || path.split('/').filter(Boolean).pop() || 'Post').slice(0, 120);
      const text = oldPostText(read.nodes, title);
      const taken = new Set(rows(await svc(`presence_posts?site_id=eq.${site.id}&select=slug&limit=1000`).catch(() => null)).map((r) => String(r.slug)));
      const slug = importedPostSlug(named ? '' : path, title, taken);
      const hero = text.firstPhoto ? ids.get(text.firstPhoto) || null : null;
      const w = await svc('presence_posts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
        site_id: site.id, title, slug, body_md: text.body || title, excerpt: (read.seoDescription || text.excerpt).slice(0, 300),
        status: 'published', published_at: read.date || new Date().toISOString(), noindex: false, ...(hero ? { hero_media_id: hero } : {}),
      }) }).catch(() => null);
      if (!w || !w.ok || !rows(w)[0]) { results.push({ url, path, state: 'failed', kind, message: 'That post didn’t save. Try it again.' }); continue; }
      const fwd = forward(`/updates/${slug}/`); if (fwd.length) fwSaved += await addForwards(site, fwd);   // S1: before the done mark
      from.forEach((p) => { done[p] = { kind, slug, at: new Date().toISOString() }; });
      await saveDone();
      room = { ...room, posts: room.posts - 1 };
      // item 731 (L09 #9): a post past the most one holds says so
      results.push({ url, path, state: 'in', kind, slug, title, date: read.date, photos: ids.size, photos_new: photosNew, photos_left_out: photosLeftOut, ...(text.cut || read.cut ? { cut: true, message: `That post was very long: its first ${text.body.length.toLocaleString('en-US')} characters came in. Add the rest as a second post.` } : {}) });
    }
  }
  const fw = fwSaved + (forwards.length ? await addForwards(site, forwards) : 0);
  if (!noted) await saveDone();   // still not: the answer says so, or the page could come in twice without a word
  const pages = results.filter((r) => r.state === 'in' && r.kind !== 'post').length, posts = results.filter((r) => r.state === 'in' && r.kind === 'post').length;
  if (pages || posts) await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Brought in ${[pages ? `${pages} page${pages === 1 ? '' : 's'}` : '', posts ? `${posts} post${posts === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')} from ${o.host}`, principal, provenance: 'human', fields: ['pages', 'posts'] }).catch(() => {});
  return json({ data: { results, forwards: fw, room, ...(noted ? {} : { unnoted: true }) } }, 200, cors);
}

/** Append one draft page (hidden from the menu) with its Google headline and description, on the
 *  settings row as the editor last left it: the write names the row's updated_at, and a write in
 *  between makes it read again and try once more, so nobody's change is overwritten. The same
 *  write points the buttons in pages brought in before at this page, now it is here (item 617).
 *  `slugFrom` is the address its name here comes from ("/home" for the home page). */
async function addDraftPage(siteId: string, slugFrom: string, oldPath: string, title: string, read: ReturnType<typeof readOldPage>, photoId: (src: string) => string | null, oldHost: string, known: Map<string, string>, isHome: boolean): Promise<{ slug: string; sections: number; leftOut: number } | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const q = await svc(`presence_settings?site_id=eq.${siteId}&select=pages,page_seo,updated_at&limit=1`).catch(() => null);
    if (!q || !q.ok) return null;
    const row = rows(q)[0] || null;
    const pages = Array.isArray(row?.pages) ? row.pages : [];
    if (pages.length >= PAGES_MAX) return null;
    const slug = importedPageSlug(slugFrom, title, new Set(pages.map((p: { slug?: string }) => String(p.slug || ''))));
    const here = new Map(known); here.set(knownKey(oldPath), slug);
    // the old home page keeps its own heading, as its opening's: its page here is called "Old home page"
    const nodes = isHome ? read.nodes.map((n) => n.kind === 'h' && n.level === 1 ? { ...n, level: 2 } : n) : read.nodes;
    const made = pageSections(nodes, photoId, (href) => linkHere(href, oldHost, here));
    const blocks = validateBlocks(made.sections);
    const page = { slug, title, blocks: blocks.length ? blocks : validateBlocks([{ type: 'richtext', title, body: read.seoDescription || title }]), hideNav: true };
    const seo = { ...((row?.page_seo && typeof row.page_seo === 'object') ? row.page_seo : {}), [`page:${slug}`]: { ...(read.seoTitle ? { title: read.seoTitle } : {}), ...(read.seoDescription ? { description: read.seoDescription } : {}) } };
    const relinked = relinkPages(pages, oldHost, here).pages;
    const body = JSON.stringify({ pages: [...relinked, page], page_seo: seo });
    const w = row
      ? await svc(`presence_settings?site_id=eq.${siteId}&updated_at=eq.${encodeURIComponent(String(row.updated_at))}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body }).catch(() => null)
      : await svc('presence_settings', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: siteId, pages: [page], page_seo: seo }) }).catch(() => null);
    if (w && w.ok && rows(w).length) return { slug, sections: page.blocks.length, leftOut: made.leftOut };
  }
  return null;
}

/** Builder item 680: the addresses a forward may not come from, the built-in pages (the one list,
 *  lib/site_pages.ts; this kept six of the thirteen) and the site's own pages. Pure. */
export function importOwnPages(pages: Array<{ slug?: string }>): Set<string> {
  return new Set([...SITE_OWN_PAGES, ...pages.filter((p) => p && p.slug).map((p) => `/${p.slug}/`)]);
}

/** The old addresses' forwards, by the forwards' own rules (no chains, no page hidden, 500 at most). */
async function addForwards(site: SiteRow, lines: string[]): Promise<number> {
  const [exQ, setQ] = await Promise.all([
    svc(`presence_redirects?site_id=eq.${site.id}&select=id,from_path,to_path&limit=${REDIRECT_CAP + 1}`).catch(() => null),
    svc(`presence_settings?site_id=eq.${site.id}&select=pages,industry_key&limit=1`).catch(() => null),
  ]);
  if (!exQ || !exQ.ok) return 0;
  const set = rows(setQ)[0], own = importOwnPages((set?.pages || []) as Array<{ slug?: string }>);
  const plan = planImport({ ...parseRedirectList(lines.join('\n')), existing: rows(exQ), ownPages: own, pagesNow: pageAddresses(set?.pages, siteVocab(set?.industry_key, site.template_slug).offeringPath) });
  const save = plan.rows.filter((r) => r.verdict === 'add').map((r) => ({ site_id: site.id, from_path: r.from, to_path: r.to, source: 'import' }));
  if (!save.length) return 0;
  const w = await svc('presence_redirects?on_conflict=site_id,from_path', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(save) }).catch(() => null);
  return w && w.ok ? save.length : 0;
}
