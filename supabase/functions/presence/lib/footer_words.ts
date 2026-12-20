// ── Footer and privacy words (builder item 529) ─────────────────────────────────────────────────
// Nowhere on every page was there room for a contractor's licence number, a law office's disclaimer
// or a link to a Terms page; the copyright line had no year; and the privacy page was fixed text that
// a business could neither add to nor swap for its own. Now, on presence_settings (migration 0645):
//   footer_line    one line of the owner's own words, at the foot of every page
//   footer_links   up to three links beside Privacy and Accessibility, each its words and an address
//   privacy_words  "Your own words", drawn under the privacy text Studio OS writes
//   privacy_url    the owner's own privacy page on another website: the footer's Privacy link goes
//                  there and the written page isn't published (one of the site's own pages takes the
//                  written page's place through item 623's `serves`, lib/page_access.ts)
// An address here is a page of this site ("/terms/") or https, and nothing else: never javascript:,
// data:, http:, an email or a phone. Checked as they're saved (routes/content.ts), again as they're
// drawn (lib/template_kit.ts), and the publish check names one it can't use (lib/manifest_validate.ts).
// They reach a live site only with a publish, like every other setting. Pure; imports nothing.

export const FOOTER_LINE_MAX = 140;   // the Nov 30 lawyer packet's Draft 3: "up to 140 characters"
export const FOOTER_LINKS_MAX = 3;
export const LINK_WORDS_MAX = 40;
export const LINK_HREF_MAX = 500;
export const PRIVACY_WORDS_MAX = 4000;

export interface FooterLink { label: string; href: string }
/** What a snapshot carries, each part only when it's set. */
export interface FooterWords { line?: string; links?: FooterLink[] }
export interface PrivacyChoice { words?: string; url?: string }

/** One line: control characters and runs of space become one space. Pure. */
export function oneLine(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

/** Paragraphs as typed: line breaks kept (three or more become one blank line), every other control
 *  character dropped, spaces at a line's ends trimmed. Pure. */
export function ownParagraphs(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const OWN_PAGE = /^\/((?:[a-z0-9_-]+\/)*[a-z0-9_-]+\/?)?(#[a-z0-9_-]{1,60})?$/i;
const UNSAFE = /[\s"'<>`\\^{}|]/;

/** An https address as the site may link to it, or ''. A host with a dot (no bare names or
 *  numbers), no sign-in part, nothing that could break out of an attribute. Pure. */
export function httpsHref(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v || v.length > LINK_HREF_MAX || !/^https:\/\//i.test(v) || UNSAFE.test(v)) return '';
  let u: URL;
  try { u = new URL(v); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]$/i.test(u.hostname)) return '';
  return 'https://' + v.slice(8);
}

/** A link's address as the site may use it: one of this site's pages ("/", "/terms/", a part of one,
 *  "/about/#team") or an https address; '' for anything else. A page typed without its last slash
 *  ("/terms") gets it, and a page's address is lower case, like the site's own. Pure. */
export function linkHref(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v || v.length > LINK_HREF_MAX) return '';
  const m = OWN_PAGE.exec(v);
  if (m) return ('/' + (m[1] ? m[1].replace(/\/?$/, '/') : '')).toLowerCase() + (m[2] || '').toLowerCase();
  return httpsHref(v);
}

/** The page a site address names, without its part ("/about/#team" is "/about/"); '' for https. */
export const pageOf = (href: string): string => (href.startsWith('/') ? href.replace(/#.*$/, '') : '');

const shown = (s: string) => (s.length > 60 ? s.slice(0, 59) + '…' : s);

/** Why one footer link can't be saved, in a sentence for the owner, or null when it can. Pure. */
export function footerLinkProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'A footer link couldn’t be read. Nothing was changed.';
  const l = raw as Record<string, unknown>;
  const words = oneLine(l.label), href = typeof l.href === 'string' ? l.href.trim() : '';
  if (!words) return 'Give each footer link its words, like “Terms”.';
  if (words.length > LINK_WORDS_MAX) return `The words “${shown(words)}” are too long for a link. Keep them to ${LINK_WORDS_MAX} characters.`;
  if (!href) return `The link “${words}” needs an address: one of your pages, or one that starts with https://.`;
  if (!linkHref(href)) return `The link “${words}” can’t go to “${shown(href)}”. Use one of your pages, or an address that starts with https://.`;
  return null;
}

/** The footer's links as a save keeps them: each checked, its words on one line and its address as
 *  linkHref makes it. null for none. Or the sentence that says why the save can't take them. Pure. */
export function cleanFooterLinks(raw: unknown): { links: FooterLink[] | null; problem: string | null } {
  if (raw === null || raw === undefined) return { links: null, problem: null };
  if (!Array.isArray(raw)) return { links: null, problem: 'That couldn’t be read. Nothing was changed.' };
  if (raw.length > FOOTER_LINKS_MAX) return { links: null, problem: `Your footer holds ${FOOTER_LINKS_MAX} links at most. Take one out, then save again.` };
  const links: FooterLink[] = [];
  for (const l of raw) {
    const problem = footerLinkProblem(l);
    if (problem) return { links: null, problem };
    const x = l as Record<string, unknown>;
    links.push({ label: oneLine(x.label), href: linkHref(x.href) });
  }
  return { links: links.length ? links : null, problem: null };
}

/** The owner's own privacy page on another website as a save keeps it ('' for none), or why not. Pure. */
export function cleanPrivacyUrl(raw: unknown, hosts: Array<string | null | undefined> = []): { url: string; problem: string | null } {
  const v = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : null;
  if (v === null) return { url: '', problem: 'That couldn’t be read. Nothing was changed.' };
  if (!v) return { url: '', problem: null };
  const url = httpsHref(v);
  // on the site itself it's one of its own pages, which item 623 shows at /privacy/ (a forward there could go round)
  if (url && onSite(url, hosts)) return { url: '', problem: 'That address is on this website. To use one of your own pages, pick it from the list of your pages.' };
  if (url) return { url, problem: null };
  return { url: '', problem: OWN_PAGE.test(v)
    ? 'To use one of your own pages, pick it from the list of your pages.'
    : `Your own privacy page’s address has to start with https://, and “${shown(v)}” doesn’t work as one.` };
}

/** The footer's own line and links as a snapshot carries them, only what is set: the line on one line
 *  and cut to size, at most three links, each as it was saved (the publish check names one it can't
 *  use, and drawing leaves that one out). Pure. */
export function footerWordsOf(settings: Record<string, unknown> | null | undefined): FooterWords {
  const s = settings || {};
  const line = oneLine(s.footer_line).slice(0, FOOTER_LINE_MAX);
  const links = (Array.isArray(s.footer_links) ? s.footer_links : [])
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object' && !Array.isArray(l))
    .map((l) => ({ label: oneLine(l.label).slice(0, LINK_WORDS_MAX), href: (typeof l.href === 'string' ? l.href.trim() : '').slice(0, LINK_HREF_MAX) }))
    .filter((l) => l.label || l.href).slice(0, FOOTER_LINKS_MAX);
  return { ...(line ? { line } : {}), ...(links.length ? { links } : {}) };
}

/** The privacy page's own words and the owner's own page elsewhere, as a snapshot carries them; null
 *  when neither is set, so a site without them is drawn byte for byte as before. Pure. */
export function privacyChoiceOf(settings: Record<string, unknown> | null | undefined): PrivacyChoice | null {
  const s = settings || {};
  const words = ownParagraphs(s.privacy_words).slice(0, PRIVACY_WORDS_MAX);
  const url = (typeof s.privacy_url === 'string' ? s.privacy_url.trim() : '').slice(0, LINK_HREF_MAX);
  return words || url ? { ...(words ? { words } : {}), ...(url ? { url } : {}) } : null;
}

/** Whether an address is on the site itself: its own domain (with or without www.) or its Netlify name,
 *  `hosts`. A privacy page there is one of the site's own pages (item 623 puts it at /privacy/), and
 *  forwarding /privacy/ to it could send the page to itself. Pure. */
export function onSite(url: string, hosts: Array<string | null | undefined>): boolean {
  let h = '';
  try { h = new URL(url).hostname.toLowerCase(); } catch { return false; }
  const bare = (x: string) => x.toLowerCase().replace(/^www\./, '');
  return hosts.some((x) => !!x && bare(String(x)) === bare(h));
}

/** The owner's own privacy page elsewhere, as the site may use it: https, and not on the site itself
 *  (`hosts`); '' for none. Pure. */
export function privacyAway(privacy: PrivacyChoice | null | undefined, hosts: Array<string | null | undefined> = []): string {
  const url = httpsHref(privacy?.url);
  return url && !onSite(url, hosts) ? url : '';
}

/** Where the footer's Privacy link goes: the owner's own page elsewhere when it's one the site can
 *  link to, else the privacy page at /privacy/ (written, or one of the site's own pages in its place). */
export function privacyHref(privacy: PrivacyChoice | null | undefined, hosts: Array<string | null | undefined> = []): string {
  return privacyAway(privacy, hosts) || '/privacy/';
}

/** The addresses of the pages a site draws (and the old ones it forwards), for checking a link to one
 *  of them. `offeringPath` is the site's own page of what it offers ("/services/", "/menu/"). Pure. */
export function sitePaths(c: {
  settings?: { pages?: Array<{ slug?: string; access?: string; serves?: string }> | null; privacy?: PrivacyChoice | null } | null;
  faqs?: unknown[] | null; posts?: Array<{ slug?: string }> | null; redirects?: Array<{ from_path?: string }> | null;
}, offeringPath: string, hosts: Array<string | null | undefined> = []): Set<string> {
  const out = new Set<string>(['/', '/about/', '/contact/', '/accessibility/', '/search/', offeringPath]);
  if (!privacyAway(c.settings?.privacy, hosts)) out.add('/privacy/');
  if ((c.faqs?.length ?? 0) > 0) out.add('/faq/');
  if ((c.posts?.length ?? 0) > 0) { out.add('/updates/'); for (const p of c.posts || []) if (p?.slug) out.add(`/updates/${p.slug}/`); }
  for (const p of c.settings?.pages || []) {
    // a page that only adds sections to About or Contact (item 618) has no address of its own, and a
    // private page leaves the live site (lib/page_access.ts liveContent)
    if (!p?.slug || p.access === 'private' || p.serves === 'about' || p.serves === 'contact') continue;
    out.add(`/${p.slug}/`);
  }
  for (const r of c.redirects || []) if (typeof r?.from_path === 'string' && /^\/[^?*]*$/.test(r.from_path)) out.add(r.from_path.endsWith('/') ? r.from_path : r.from_path + '/');
  return out;
}

/** The links the footer draws: those with words and an address the site can use, and a page of this
 *  site only while the site has it. Pure. */
export function drawnFooterLinks(links: FooterLink[] | null | undefined, paths: ReadonlySet<string>): FooterLink[] {
  const out: FooterLink[] = [];
  for (const l of links || []) {
    const label = oneLine(l?.label).slice(0, LINK_WORDS_MAX), href = linkHref(l?.href);
    if (!label || !href) continue;
    if (href.startsWith('/') && !paths.has(pageOf(href))) continue;
    out.push({ label, href });
  }
  return out.slice(0, FOOTER_LINKS_MAX);
}

/** What the publish check says about the footer's links and the own privacy page: a link it can't
 *  use stops the publish (`stop`), a link to a page the site doesn't have is left out and said
 *  (`note`). Plain sentences, each naming the link. Pure. */
export function footerWordsProblems(footer: FooterWords | null | undefined, privacy: PrivacyChoice | null | undefined, paths: ReadonlySet<string>): { stop: Array<{ field: string; message: string }>; note: Array<{ field: string; message: string }> } {
  const stop: Array<{ field: string; message: string }> = [], note: Array<{ field: string; message: string }> = [];
  (footer?.links || []).forEach((l, n) => {
    const field = `settings.footer_links.${n}`;
    const problem = footerLinkProblem(l);
    if (problem) { stop.push({ field, message: `${problem} Change it in Business details, under Footer and privacy.` }); return; }
    const href = linkHref(l.href);
    if (href.startsWith('/') && !paths.has(pageOf(href))) note.push({ field, message: `The footer link “${oneLine(l.label)}” goes to ${pageOf(href)}, which isn’t a page on your site, so it’s left out of your footer. Change it in Business details, under Footer and privacy.` });
  });
  if (privacy?.url && !httpsHref(privacy.url)) stop.push({ field: 'settings.privacy_url', message: `Your own privacy page is set to “${shown(privacy.url)}”, which isn’t an address that starts with https://. Change it in Business details, under Footer and privacy, or use the privacy page we write for you.` });
  return { stop, note };
}

/** The year in the copyright line: the year the site was published, in the business's own time zone
 *  (the publish's date is the only clock a renderer reads). Pure. */
export function publishYear(at: string, timeZone?: string | null): string {
  const d = new Date(at);
  if (isNaN(d.getTime())) return '';
  if (timeZone) {
    try { return new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(d); } catch { /* an unknown zone: the UTC year */ }
  }
  return String(d.getUTCFullYear());
}

/** The owner's own words on the privacy page, as paragraphs: each blank-line part a paragraph, a
 *  single line break kept as one. `esc` escapes text for HTML. Pure. */
export function ownWordsHtml(words: string, esc: (s: string) => string): string {
  return ownParagraphs(words).split('\n\n').filter(Boolean).map((p) => `<p>${p.split('\n').map(esc).join('<br>')}</p>`).join('\n');
}
