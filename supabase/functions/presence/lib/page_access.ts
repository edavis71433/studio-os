// ── Who can see a page, and whether it shows the header and footer (builder list items 48 and 120, Nov 2026) ──
// An owner's own page is open to everyone (the default), needs a password, or is private:
// kept in the draft and left off the live site. It can also leave out the site's header or
// footer, which a landing page wants. The template's own pages (Home, About, the menu and the
// rest) are built from the business details and stay open with both.
//
// The header and footer go at render time, so the canvas, Preview, a shared draft and the
// live site all show the page the same way. Every template draws them as
// <header class="site"> and <footer class="site">, so one pass covers all eight.
//
// Who can see it only changes the live site. A private page leaves the site before it is
// drawn: no file, no menu link, no sitemap or search entry. A password page is drawn as
// usual, then sealed: the published file holds the page encrypted (AES-GCM, with a key made
// from the password by PBKDF2) and a small box in the site's own look that asks for the
// password and opens the page in the visitor's browser. The server never keeps the password,
// only the key made from it (presence_page_locks, migration 0158), so a password page can't
// go live without its key: one whose key is missing is kept off the site, like a private one.
//
// Everything here is pure. The password box and the sealing are in lib/page_gate.ts.
import type { FileMap, SnapshotContent } from './render_types.ts';
import { SITE_HEADER_RE, SITE_FOOTER_RE } from './page_gate.ts';
// the box and the sealing live in lib/page_gate.ts; they're here too for one import
export { LOCK_ITERATIONS, PASSWORD_MIN, PASSWORD_MAX, gatePage, lockKeyFromPassword, passwordProblem, newPageLock, sealPage, openSealedPage, lockPages } from './page_gate.ts';

export type PageAccess = 'everyone' | 'password' | 'private';
type Settings = NonNullable<SnapshotContent['settings']>;
export interface PageShow { access?: 'password' | 'private'; lock?: string; noHeader?: true; noFooter?: true; notFound?: true; lockTitle?: string; lockNote?: string; serves?: ServesKind }
/** Builder item 623: the pages every site carries that an own page can stand in for (`serves`). */
export type StandInKind = 'privacy' | 'accessibility';
export const STAND_IN_KINDS: readonly StandInKind[] = ['privacy', 'accessibility'];
/** Builder item 618: About and Contact keep their own words and take sections under them, from an own
 *  page that serves one of them (its companion: lib/template_kit.ts draws it there, at no address of its own). */
export type CompanionKind = 'about' | 'contact';
export type ServesKind = StandInKind | CompanionKind;
export const SERVES_KINDS: readonly ServesKind[] = [...STAND_IN_KINDS, 'about', 'contact'];
/** The companion of About or Contact: an own page open to everyone that serves one of them. Pure. */
export function companionKind(p: { serves?: string; access?: string } | null | undefined): CompanionKind | null {
  return p && !p.access && (p.serves === 'about' || p.serves === 'contact') ? p.serves : null;
}

/** Builder item 1244: may anyone open this page, and is it a page of its own? One of the owner's own pages, as saved or in
 *  a snapshot: not private, not behind a password, not the sections under About or Contact (item 618: no address of its
 *  own), not standing in for the privacy or accessibility page (item 623: named there), not the page a broken link shows
 *  (item 121). The one answer for a list of a site's pages: the text for AI tools asks it; the sitemap, the site search
 *  and the editor's lists of pages (items 1276 and 1269) are to ask it next. Pure. */
export function openPage(p: unknown): boolean {
  const s = pageShowFields(p);
  return !!(p as { slug?: unknown } | null)?.slug && !s.access && !s.serves && !s.notFound;
}
/** Every page of a site anyone may open, once each: the built-in ones it draws (the questions and the updates only once it
 *  has some), then the owner's own. `key` is the page's name in the settings (pages_noindex, page_seo). Posts have their own
 *  lists. `offering` is the site's page of what it offers, by its trade (lib/industry_vocab.ts siteVocab). Pure. */
export function openPages(c: { settings?: { pages?: unknown[] | null } | null; faqs?: unknown[] | null; posts?: unknown[] | null }, offering: { path: string; label: string }): Array<{ key: string; title: string; path: string }> {
  const own = (c.settings?.pages || []).filter(openPage) as Array<{ slug: string; title?: string }>;
  return [
    { key: 'home', title: 'Home', path: '/' }, { key: 'offerings', title: offering.label, path: offering.path }, { key: 'about', title: 'About', path: '/about/' },
    ...(c.faqs?.length ? [{ key: 'faq', title: 'FAQ', path: '/faq/' }] : []), ...(c.posts?.length ? [{ key: 'updates', title: 'Updates', path: '/updates/' }] : []),
    { key: 'contact', title: 'Contact', path: '/contact/' }, ...own.map((p) => ({ key: `page:${p.slug}`, title: String(p.title || p.slug), path: `/${p.slug}/` })),
  ];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The display settings a stored page carries, cleaned for the snapshot. Absent fields stay
 *  absent, so a page that never used them is byte-identical to before. Pure. */
export function pageShowFields(p: unknown): PageShow {
  const x = (p && typeof p === 'object') ? p as Record<string, unknown> : {};
  const out: PageShow = {};
  if (x.access === 'password' || x.access === 'private') out.access = x.access;
  if (typeof x.lock === 'string' && UUID.test(x.lock)) out.lock = x.lock.toLowerCase();
  if (x.noHeader === true) out.noHeader = true;
  if (x.noFooter === true) out.noFooter = true;
  // item 121: the page a broken link shows, and the words on its password box
  if (x.notFound === true) out.notFound = true;
  // builder item 623: the page that stands in for /privacy/ or /accessibility/
  if (typeof x.serves === 'string' && (SERVES_KINDS as readonly string[]).includes(x.serves)) out.serves = x.serves as ServesKind;
  const words = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const lt = words(x.lockTitle, 80), ln = words(x.lockNote, 300);
  if (lt) out.lockTitle = lt;
  if (ln) out.lockNote = ln;
  return out;
}

/** Item 121: the owner's own page as the "not found" page. The first page that asks, and only
 *  if it's open to everyone (a password or private page never answers a broken link), becomes
 *  404.html as drawn, kept out of search engines and pointing at no address of its own. Its own
 *  address still works. Without one, the template's ready-made page stays. Pure. */
export function applyNotFoundPage(fileMap: FileMap, pages: Array<{ slug: string; notFound?: true; access?: string }> | undefined): FileMap {
  const p = (pages || []).find((x) => x && x.notFound && x.slug && !x.access);
  const html = p ? fileMap[`${p.slug}/index.html`] : undefined;
  if (typeof html !== 'string') return fileMap;
  const robots = '<meta name="robots" content="noindex">';
  let page = html.replace(/<link rel="canonical"[^>]*>\n?/g, '');
  page = /<meta name="robots"[^>]*>/.test(page) ? page.replace(/<meta name="robots"[^>]*>/, robots) : page.replace('</head>', () => robots + '\n</head>');
  return { ...fileMap, '404.html': page };
}


/** Builder item 623: a studio's own words on /privacy/ and /accessibility/. Studio OS writes both
 *  pages from what the site really does (lib/legal_pages.ts); an own page can stand in for either.
 *  The first page that asks, and only if it's open to everyone, is drawn at that address as it is
 *  at its own, naming that address as its real one, so Google and every link to /privacy/ find it.
 *  Whether search engines may list it follows the written page it replaces, never the own page's
 *  own setting (a page brought in from an old site is often kept out of search until it's used).
 *  Its own address still works. Without one, the written page stays. Pure. */
export function applyStandInPages(fileMap: FileMap, pages: Array<{ slug: string; serves?: string; access?: string }> | undefined): FileMap {
  let out = fileMap;
  for (const kind of STAND_IN_KINDS) {
    const p = (pages || []).find((x) => x && x.serves === kind && x.slug && !x.access);
    const own = p ? out[`${p.slug}/index.html`] : undefined, written = out[`${kind}/index.html`];
    if (typeof own !== 'string' || typeof written !== 'string') continue;
    const robots = /<meta name="robots"[^>]*>/.exec(written)?.[0] || '';
    let page = own.replace(/<meta name="robots"[^>]*>\n?/g, '');
    if (robots) page = page.replace('</title>', () => `</title>\n${robots}`);
    // the address it names as its own: the written page's, when it names one
    const at = /<link rel="canonical" href="([^"]*)">/.exec(written)?.[1];
    if (at) page = page.replace(/(<link rel="canonical" href=")[^"]*(">)/, (_m, a, b) => a + at + b).replace(/(<meta property="og:url" content=")[^"]*(">)/, (_m, a, b) => a + at + b);
    out = { ...out, [`${kind}/index.html`]: page };
  }
  return out;
}

/** One page without the site's header and/or footer. Pure. */
export function stripSiteChrome(html: string, opts: { header?: boolean; footer?: boolean }): string {
  let out = html;
  if (opts.header) out = out.replace(SITE_HEADER_RE, '');
  if (opts.footer) out = out.replace(SITE_FOOTER_RE, '');
  return out;
}

/** The same over a rendered site: each own page that asked. Pure. */
export function applyPageChrome(fileMap: FileMap, pages: Array<{ slug: string; noHeader?: boolean; noFooter?: boolean }> | undefined): FileMap {
  const asked = (pages || []).filter((p) => p && p.slug && (p.noHeader || p.noFooter));
  if (!asked.length) return fileMap;
  const out: FileMap = { ...fileMap };
  for (const p of asked) {
    const key = `${p.slug}/index.html`;
    const html = out[key];
    if (typeof html === 'string') out[key] = stripSiteChrome(html, { header: !!p.noHeader, footer: !!p.noFooter });
  }
  return out;
}

/** Item 196 (review finding 30): a password page whose key this site doesn't hold would be left
 *  off the live site without a word (liveContent, below). A page copied from another site brings
 *  its setting but never its password, which is the usual way here. Each is one thing to finish
 *  before publishing instead. `found`: the lock ids this site holds. Pure. */
export function pageLockBlockers(c: SnapshotContent | null | undefined, found: ReadonlySet<string>): Array<{ field: string; message: string }> {
  const out: Array<{ field: string; message: string }> = [];
  for (const p of c?.settings?.pages || []) {
    if (!p || p.access !== 'password' || (p.lock && found.has(p.lock))) continue;
    const title = String(p.title || p.slug || 'A page').replace(/\s+/g, ' ').trim().slice(0, 60);
    out.push({ field: `page_lock.${p.slug}`, message: `“${title}” asks for a password, but none is set on this site yet. Set one in its page settings, or choose who can see it.` });
  }
  return out;
}

/** The lock ids a draft's password pages name. Pure. */
export function lockIdsIn(c: SnapshotContent | null | undefined): string[] {
  const ids = new Set<string>();
  for (const p of c?.settings?.pages || []) if (p && p.access === 'password' && p.lock) ids.add(p.lock);
  return [...ids];
}

/** What the live site is drawn from. Private pages leave it, and so does a password page whose
 *  key can't be found: their files, menu links, sitemap and search entries. A menu item that
 *  led to a page that left and held a dropdown leaves its dropdown in its place. Password pages
 *  stay in the menu and are kept off Google and the site's search. The draft is not changed:
 *  this is a copy. Pure. */
export function liveContent(c: SnapshotContent, usableLocks: ReadonlySet<string>): { content: SnapshotContent; sealed: Array<{ slug: string; title: string; lock: string; heading?: string; note?: string }> } {
  const was: Settings = c.settings || {};
  const pages = was.pages || [];
  const opens = (p: { access?: string; lock?: string }) => p.access !== 'private' && !(p.access === 'password' && !(p.lock && usableLocks.has(p.lock)));
  const gone = new Set(pages.filter((p) => !opens(p)).map((p) => `/${p.slug}/`));
  const sealed = pages.filter((p) => opens(p) && p.access === 'password').map((p) => ({ slug: p.slug, title: p.title, lock: p.lock as string, ...(p.lockTitle ? { heading: p.lockTitle } : {}), ...(p.lockNote ? { note: p.lockNote } : {}) }));
  if (!gone.size && !sealed.length) return { content: c, sealed };
  const settings: Settings = { ...was, pages: pages.filter(opens) };
  if (Array.isArray(was.nav)) {
    const nav: NonNullable<Settings['nav']> = [];
    for (const it of was.nav) {
      const kids = (it.children || []).filter((k) => !gone.has(k.href));
      if (gone.has(it.href)) { nav.push(...kids.map((k) => ({ label: k.label, href: k.href }))); continue; }
      if ((it as { folder?: boolean }).folder && !kids.length) continue;   // a menu folder left with nothing in it isn't drawn
      nav.push(kids.length ? { ...it, children: kids } : { label: it.label, href: it.href });
    }
    settings.nav = nav;
  }
  if (sealed.length) settings.pages_noindex = [...new Set([...(was.pages_noindex || []), ...sealed.map((p) => `page:${p.slug}`)])];
  return { content: { ...c, settings }, sealed };
}
