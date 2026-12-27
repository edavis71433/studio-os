// ── Bringing in an old website (builder item 535, Nov 30 2026; polish, item 617, Dec 2026) ─────
// Nov 29 2026 whole-product check, going-live gap 1: a client moving from Squarespace, Wix or
// WordPress has 5 to 50 pages and often years of posts, all retyped by hand, and rewritten Google
// headlines are a common way rankings are lost. Only the list of old addresses could be brought
// in. First cut: read the old site's page list, and for each page bring its title, Google headline
// and description, words and photos into a draft page and Files, for the studio to tidy; posts
// keep their dates, and each old post address gets its forward by itself.
//
// Item 617 (seen bringing in davisdigitalstudio.com's 20 pages, Nov 30 and Dec 6 2026): the
// page's heading showed twice, a small label above a heading or a single figure became a section
// of its own, old buttons came in as plain words, cards, questions and numbered steps came in as
// one long text, and a page with more than twelve parts silently lost the rest (seven parts of a
// terms page). Now the page's own heading is its title only; a small label goes with the heading
// it sits on; buttons stay buttons; a row of cards, questions, steps or figures becomes a section
// of that kind; a quote stays a quote; and parts that don't fit their own section are put
// together, never left out.
//
// This file is the pure part: which old addresses are pages, posts or neither; what an old page
// holds (read from its HTML with a small tag reader, no outside package); and how those words and
// photos become this site's own sections, or a post's text. routes/site_import.ts fetches and saves.
import { RESERVED_PAGE_SLUGS, PAGE_SLUG_RE } from './page_ops.ts';
import { POST_BODY_MAX } from './blog.ts';
import { addressOf } from '../../_shared/letters.ts';

export const IMPORT_BATCH = 3;          // old pages read in one press, so a request stays short
export const PHOTOS_PER_PAGE = 6;       // photos brought in from one old page at most
export const SECTIONS_PER_PAGE = 16;    // sections one imported page holds at most (words beyond are put together)
const NODES_MAX = 4000;                 // lines and photos read from one old page at most
const SLUG_MAX = 40, POST_SLUG_MAX = 80;
export const PAGE_TITLE_MAX = 80;       // a page's title as the site keeps it (lib/serializer.ts)

export type ImportKind = 'page' | 'post' | 'skip' | 'home';
// archives, tags, carts and sign-ins are not pages of their own; neither are files
const SKIP = /^\/(?:tag|tags|category|categories|author|search|cart|checkout|account|login|signin|sign-in|my-account|feed|wp-json|wp-admin|wp-login\.php|wp-content|cdn-cgi|amp|s|store\/p\b)(?:\/|$)|\/(?:feed|amp)\/?$|\/page\/\d+\/?$|\.(?:xml|json|pdf|jpe?g|png|gif|webp|svg|zip|txt|docx?|xlsx?|pptx?|mp[34]|mov|ics|rss|css|js)$/i;
const POSTY = /^\/(?:blog|post|posts|news|articles?|journal|updates|stories|insights)\/[^/]+|^\/\d{4}\/\d{1,2}\/(?:\d{1,2}\/)?[^/]+/i;
// item 617: the old home page, under the names builders give it ("/", Squarespace's "/home", "/index.html")
const HOME = /^\/(?:home|index\.(?:html?|php)|home\.html?|default\.(?:html?|aspx?))?\/?$/i;
// builder item 878: a hand-made or a plain WordPress site names its pages after the "?" (/index.php?page=about, /?page_id=12)
const SCRIPT = /\.(?:php|aspx?|cfm|cgi|jsp|pl)$/i, NAMES_PAGE = /(?:^|&)(?:p|pg|pid|id|page|page_?id|section|content)=[^&]/i;
/** An old address as the import keeps it: its path, and what follows the "?" only where that names the page. Such a page
 *  came in as the old home page before item 878; words that only count visits (utm_source) make no page. Pure. */
export function oldAddress(path: string): string {
  const s = String(path || '').split('#')[0], at = s.indexOf('?'), p = (at < 0 ? s : s.slice(0, at)) || '/';
  if (at < 0 || !(HOME.test(p) || SCRIPT.test(p))) return p;
  const q = s.slice(at + 1).split('&').filter((x) => x && !/^(?:utm_|[a-z]*clid=)/i.test(x)).join('&');
  return NAMES_PAGE.test(q) ? `${p}?${q}` : p;
}

/** Is an old address a page, a post, the home page, or something to leave (an archive, a file)?
 *  `listName` is the sitemap file it came from, when it says (WordPress's post-sitemap.xml). Pure. */
export function classifyOldAddress(path: string, listName = ''): ImportKind {
  const at = oldAddress(path), p = at.split('?')[0];
  if (HOME.test(at)) return 'home';
  if (SKIP.test(p)) return 'skip';
  if (/post|blog|article|news/i.test(listName) && !/page/i.test(listName)) return 'post';
  if (POSTY.test(p)) return 'post';
  return 'page';
}
/** Is this old address the home page? Pure. */
export function isOldHome(path: string): boolean { return HOME.test(oldAddress(path)); }
/** One old page under any of its names, the same word for each: with a slash at its end or not, in capitals or not, and
 *  "index.html" as the folder it opens; every name of the home page is "/". Typed one way and linked another, a page came
 *  in two and three times (review of item 878). Pure. */
export function samePage(path: string): string {
  const at = oldAddress(path);
  return HOME.test(at) ? '/' : knownKey(at.includes('?') ? at : at.replace(/\/(?:index|default)\.(?:html?|php|aspx?)$/i, '/'));
}
/** The folder an address opens, whose pages lie under it: "/~smith/" for /~smith, /~smith/ and /~smith/index.html. '' for
 *  the whole website: its home page, or a page that is a file at the top (/about.html). Pure. */
export function oldFolder(path: string): string {
  const p = String(path || '').split(/[?#]/)[0] || '/';
  const dir = p.endsWith('/') ? p : /\.(?:[xs]?html?|php\d?|aspx?|cfm|cgi|jsp|pl)$/i.test(p) ? p.slice(0, p.lastIndexOf('/') + 1) : p + '/';
  return HOME.test(p) || dir === '/' ? '' : dir;
}

// ── reading an old page ───────────────────────────────────────────────────────────────────
/** One piece of an old page, in reading order. `a` is a line that is all one link (a button);
 *  `md` is the words with their links to other websites kept ([words](https://…)); `href` is
 *  where a button, or a heading that is all one link, goes; `label` is the small line that sat
 *  on a heading (set while making sections). */
export interface OldNode { kind: 'h' | 'p' | 'li' | 'img' | 'a'; text?: string; md?: string; level?: number; src?: string; alt?: string; href?: string; label?: string }
export interface OldPage { title: string; seoTitle: string; seoDescription: string; isPost: boolean; date: string | null; nodes: OldNode[]; /** it has more than NODES_MAX lines, and the rest isn't here */ cut?: true }
const DROP = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'form', 'iframe', 'template', 'aside', 'button', 'select', 'textarea', 'canvas', 'video', 'audio', 'object']);
const VOID = new Set(['img', 'br', 'hr', 'meta', 'link', 'input', 'source', 'col', 'area', 'base', 'wbr', 'embed', 'param', 'track']);
// other named characters old sites write (an arrow after "Read more", ©, ×…); one not listed stays as written
const NAMED: Record<string, string> = { rarr: '→', larr: '←', uarr: '↑', darr: '↓', harr: '↔', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷', deg: '°', bull: '•', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', sbquo: '‚', bdquo: '„', cent: '¢', pound: '£', euro: '€', yen: '¥', sect: '§', para: '¶', frac12: '½', frac14: '¼', frac34: '¾', plusmn: '±', minus: '−', check: '✓', star: '☆', hearts: '♥', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', thinsp: ' ', ensp: ' ', emsp: ' ', zwj: '', zwnj: '', shy: '' };
const decode = (s: string) => String(s || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, '\'').replace(/&#8217;|&#x2019;/gi, '’').replace(/&ldquo;|&rdquo;|&#822[01];/gi, '"').replace(/&ndash;|&#8211;/gi, '–').replace(/&mdash;|&#8212;/gi, '—').replace(/&hellip;|&#8230;/gi, '…').replace(/&middot;|&#183;/gi, '·').replace(/&([a-z]{2,8});/gi, (m, n) => NAMED[n.toLowerCase()] ?? m).replace(/&#(\d{1,6});/g, (_m, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }).replace(/&#x([0-9a-f]{1,6});/gi, (_m, h) => { const c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; });
// zero-width marks some builders leave between words are not words
const clean = (s: string) => decode(s).replace(/[​-‍⁠﻿]/g, '').replace(/\s+/g, ' ').trim();
const attrOf = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : ''; };
const metaOf = (html: string, key: RegExp) => { for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const t = m[0]; if (key.test(attrOf(t, 'name') || attrOf(t, 'property'))) return clean(attrOf(t, 'content')); } return ''; };
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

/** Builder item 626: a photo's address as the import compares it, so the same photo read from
 *  www.oldsite.com and from oldsite.com comes into Files once. Only a leading "www." on the name
 *  is set aside; anything that isn't an address stays as written. Pure. */
export function photoKey(src: string): string {
  try { const u = new URL(String(src || '')); u.hostname = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, ''); return u.href; } catch { return String(src || ''); }
}

/** Builder item 731 (review Dec 13, L09 #7): a file named for a tracking pixel, a spacer, a logo,
 *  an icon, an avatar or a badge, as a whole word of its name ("site-logo.png", "apple-touch-icon.png");
 *  "silicone-lash-lift.jpg", "blanket-fort.jpg" and "catalogo-2026.jpg" are photos. */
const NOT_A_PHOTO = /(?:^|[-_.\s])(?:pixel|spacer|blank|logo|favicon|icon|avatar|gravatar|badge)s?\d*(?=[-_.\s]|$)/i;
/** Builder item 731 (review Dec 13, L09 #5): the biggest candidate in a srcset, read as browsers read
 *  it: an address runs to the next space, so the commas inside a Wix or Cloudinary address
 *  ("…/w_1200,h_800,q_85/shop.jpg") stay in it; a comma after its size starts the next. Pure. */
export function biggestInSrcset(set: string): string {
  let best = '', w = -1, i = 0;
  const s = String(set || '');
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    let j = i; while (j < s.length && !/\s/.test(s[j])) j++;
    let url = s.slice(i, j), size = '';
    i = j;
    if (/,$/.test(url)) url = url.replace(/,+$/, '');
    else { let k = i; while (k < s.length && s[k] !== ',') k++; size = s.slice(i, k).trim(); i = k + 1; }
    if (!url) continue;
    const n = parseFloat(size) || 0;   // "1200w" or "2x"
    if (n >= w) { w = n; best = url; }
  }
  return best;
}

/** The best address for a photo tag: the biggest in its srcset, else the lazy loaders' data-src
 *  (Squarespace, WordPress), else src. Made absolute against the page. Null for none, a tiny
 *  placeholder, a tracking pixel or an icon. Pure. */
export function photoAddress(tag: string, base: string): string | null {
  const set = attrOf(tag, 'srcset') || attrOf(tag, 'data-srcset');
  const best = set ? biggestInSrcset(set) : '';
  const raw = best || attrOf(tag, 'data-src') || attrOf(tag, 'data-image') || attrOf(tag, 'data-lazy-src') || attrOf(tag, 'src');
  if (!raw || /^data:/i.test(raw) || /\.svg(\?|$)/i.test(raw) || NOT_A_PHOTO.test(raw.split(/[?#]/)[0].split('/').pop() || '')) return null;
  const width = parseInt(attrOf(tag, 'width') || '0', 10);
  if (width && width < 120) return null;
  try { const u = new URL(raw, base); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

/** Where a link on an old page goes, made a full address: a web address, an email or a phone
 *  number. '' for anything else (a script, a same-page jump with nothing after it). Pure. */
export function linkAddress(raw: string, base: string): string {
  const v = String(raw || '').trim();
  if (!v || /^(?:javascript|data|vbscript):/i.test(v)) return '';
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(v)) return v;
  if (/^tel:\+?[\d\-().\s]+$/i.test(v)) return v.replace(/\s+/g, '');
  if (/^#/.test(v)) return '';
  try { const u = new URL(v, base); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; }
}

/** A broken page read once, not over and over: an opening with no end after it, a comment's or a tag's, is not one. Each was
 *  looked for to the end of the page, so fifty thousand of them held the server for half a minute. Pure. */
const mended = (h: string): string => {
  const c = h.lastIndexOf('-->') + 1, whole = h.slice(0, c) + h.slice(c).replace(/<!--/g, ' '), t = whole.lastIndexOf('>') + 1;
  return whole.slice(0, t) + whole.slice(t).replace(/</g, '&lt;');
};
/** What the first of these tags holds, up to its end; '' when it has none. Pure. */
const inside = (h: string, tag: string): string => {
  const open = new RegExp(`<${tag}\\b[^>]*>`, 'i').exec(h); if (!open) return '';
  const rest = h.slice(open.index + open[0].length), end = rest.search(new RegExp(`</${tag}>`, 'i'));
  return end < 0 ? '' : rest.slice(0, end);
};
/** A page's tags in order, less those written inside a comment, a script or a style. Pure. */
function* pageTags(html: string): Generator<{ tag: string; close: boolean; raw: string }> {
  let unread = '';
  for (const m of mended(String(html || '').slice(0, 2_000_000)).matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g)) {
    if (!m[2]) continue;
    const close = m[1] === '/', tag = m[2].toLowerCase();
    if (unread) { if (close && tag === unread) unread = ''; continue; }   // a link written inside a script is not on the page
    if (/^(?:script|style|template|noscript)$/.test(tag)) { if (!close) unread = tag; } else yield { tag, close, raw: m[0] };
  }
}

/** Where a page's own addresses start: the folder it names (its first <base href>, as a browser takes it), else its address. Pure. */
function pageBase(html: string, url: string): string {
  for (const t of pageTags(html)) { const to = t.tag === 'base' ? attrOf(t.raw, 'href') : ''; if (to) return linkAddress(to, url) || url; }
  return url;
}

/** Builder item 878: the pages an old home page links to on its own website (with or without www), for an old site with no
 *  page list: its menu's first, then the rest of the page's, since a hand-made menu can be a plain row of links or a
 *  picture with places to press. Whole addresses, each once; the home page itself, under any of its names, isn't one. Pure. */
export function homePageLinks(html: string, url: string): string[] {
  const menu: string[] = [], rest: string[] = [];
  const base = pageBase(html, url);
  let inMenu = 0;
  for (const { tag, close, raw } of pageTags(html)) {
    if (tag === 'nav' || tag === 'header') inMenu = Math.max(0, inMenu + (close ? -1 : 1));
    else if (!close && (tag === 'a' || tag === 'area')) (inMenu ? menu : rest).push(attrOf(raw, 'href'));
  }
  const out = new Map<string, string>();
  for (const href of [...menu, ...rest]) {
    const to = linkAddress(href, base);
    if (!to || hostOf(to) !== hostOf(url)) continue;
    const u = new URL(to), at = oldAddress(u.pathname + u.search), key = knownKey(at);
    if (!HOME.test(at) && !out.has(key)) out.set(key, u.origin + at);
  }
  return [...out.values()];
}

/** The main part of a page: <main>, else <article>, else the page's body. Pure. */
function mainPart(html: string): string {
  return inside(html, 'main') || inside(html, 'article') || inside(html, 'body') || html;
}

interface Cur { kind: 'h' | 'p' | 'li'; level?: number; text: string; md: string; links: Array<{ href: string; at: number; end: number }>; out: boolean }

/** What an old page holds: its title, its Google headline and description, whether it is a post
 *  and its date, and its words and photos in reading order (headings, paragraphs, list items,
 *  buttons, photos), with the menu, header, footer, forms and scripts left out. A line that is
 *  all one link is a button (kind 'a'); links to other websites inside words are kept in `md`.
 *  Pure. */
export function readOldPage(html: string, url: string): OldPage {
  const s = mended(String(html || '').slice(0, 2_000_000));
  const seoTitle = clean(inside(s, 'title'));
  const seoDescription = metaOf(s, /^(description|og:description)$/i);
  const ogType = metaOf(s, /^og:type$/i).toLowerCase();
  const pubMeta = metaOf(s, /^article:published_time$/i);
  const ldDate = (/"datePublished"\s*:\s*"([^"]{8,40})"/.exec(s) || [])[1] || '';
  const timeTag = [...s.matchAll(/<time\b[^>]*>/gi)].map((m) => attrOf(m[0], 'datetime')).find((d) => d.length >= 8 && d.length <= 40) || '';
  const dateRaw = (pubMeta || ldDate || timeTag).trim();
  // builder item 731 (review Dec 13, L09 #8): a day with no time ("2024-03-05") was read as midnight
  // in London and drawn on the business's clock as March 4. It is kept as 8 PM in London, which is
  // noon in Los Angeles in winter (1 PM in summer): the same day in every US time zone.
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? `${dateRaw}T20:00:00Z` : dateRaw;
  const date = dayOnly && isFinite(Date.parse(dayOnly)) ? new Date(Date.parse(dayOnly)).toISOString() : null;
  const isPost = ogType === 'article' || !!pubMeta || /"@type"\s*:\s*"(?:BlogPosting|NewsArticle|Article)"/.test(s);
  const ownHost = hostOf(url), from = pageBase(s, url);
  // a link kept inside written words: another website, an email or a phone number. The old
  // site's own pages aren't: written words can't link to this site's pages, and the old
  // address may not be this site's once it moves (the button links are moved over instead).
  const wordsLink = (href: string) => /^(?:mailto|tel):/i.test(href) || (/^https:\/\//i.test(href) && hostOf(href) !== ownHost);
  // walk the main part's tags, keeping only the text that is content
  const body = mended(mainPart(s));   // cut out before its end, so an opening may have lost its own
  const nodes: OldNode[] = [];
  const stack: string[] = [], open = new Map<string, number>(), isOpen = (t: string) => (open.get(t) || 0) > 0;   // counted, not looked for: a page may leave thousands open
  let skipping = 0, cur: Cur | null = null;
  let link: { href: string; at: number } | null = null;
  // a bold lead-in and the words after it, written with no space between (<strong>Title</strong><span>Words</span>,
  // each drawn on its own line by the old site's styles), keep a space between them
  let gap = false;
  const start = (kind: Cur['kind'], level?: number) => { cur = { kind, ...(level ? { level } : {}), text: '', md: '', links: [], out: false }; if (link) link.at = 0; };
  const flush = () => {
    const c = cur as Cur | null;
    if (c) {
      if (link && c.md.length > link.at) c.links.push({ href: link.href, at: link.at, end: c.md.length });
      const text = clean(c.text);
      if (text) {
        const own = c.links.filter((l) => clean(c.md.slice(l.at, l.end)));
        const whole = own.length === 1 && !c.out;   // every word of it is one link's
        const n: OldNode = { kind: whole && own[0].href && c.kind === 'p' ? 'a' : c.kind, text };
        if (c.level) n.level = c.level;
        if (whole && own[0].href) n.href = own[0].href;
        else if (own.length) {
          let md = c.md;
          for (const l of [...own].reverse()) {
            if (!l.href || !wordsLink(l.href)) continue;
            const inner = md.slice(l.at, l.end).replace(/\s+/g, ' ').trim();
            if (!inner || /[[\]()]/.test(inner)) continue;
            md = `${md.slice(0, l.at)} [${inner}](${l.href}) ${md.slice(l.end)}`;
          }
          const m = clean(md).replace(/\s+([.,;:!?])/g, '$1');
          if (m !== text) n.md = m;
        }
        nodes.push(n);
      }
    }
    cur = null;
    if (link) link.at = 0;
  };
  const add = (t: string) => { const c = cur as Cur | null; if (!c) return; c.text += t; c.md += t; if (!link && t.trim()) c.out = true; };
  for (const m of body.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>|([^<]+)/g)) {
    if (m[0].startsWith('<!--')) continue;
    if (m[4] !== undefined) {
      if (skipping) continue;
      if (cur && gap && /^[A-Z“"(]/.test(m[4]) && /[A-Za-z0-9.!?,;:)”"]$/.test((cur as Cur).text)) add(' ');
      gap = false;
      if (cur) add(m[4]);
      else if (m[4].trim() && (link || ['div', 'section', 'span', 'td'].some(isOpen))) { start('p'); add(m[4]); }
      continue;
    }
    const close = m[1] === '/', tag = m[2].toLowerCase();
    if (close) gap = /^(strong|b|em|i|span)$/.test(tag); else if (!/^(span|strong|b|em|i)$/.test(tag)) gap = false;
    if (DROP.has(tag)) { if (close) skipping = Math.max(0, skipping - 1); else if (!/\/\s*$/.test(m[3])) skipping++; continue; }
    if (skipping) continue;
    if (tag === 'a') {
      if (close) { const c = cur as Cur | null; if (link && c && c.md.length > link.at) c.links.push({ href: link.href, at: link.at, end: c.md.length }); link = null; }
      else { const c = cur as Cur | null; link = { href: linkAddress(attrOf(m[0], 'href'), from), at: c ? c.md.length : 0 }; }
      continue;
    }
    if (close) {
      if (/^(h[1-6]|p|li|blockquote|figcaption|dt|dd)$/.test(tag)) flush();
      if (isOpen(tag)) for (let t = stack.pop(); t !== undefined; t = t === tag ? undefined : stack.pop()) open.set(t, open.get(t)! - 1);
      continue;
    }
    if (tag === 'img') { flush(); const src = photoAddress(m[0], from); if (src) nodes.push({ kind: 'img', src, alt: clean(attrOf(m[0], 'alt')).slice(0, 200) }); continue; }
    if (tag === 'br') { if (cur) add(' '); continue; }
    if (/^h[1-6]$/.test(tag)) { flush(); start('h', Number(tag[1])); }
    else if (tag === 'p' || tag === 'blockquote' || tag === 'figcaption' || tag === 'dd' || tag === 'dt') { flush(); start('p'); }
    else if (tag === 'li') { flush(); start('li'); }
    else if (/^(div|section|td|tr|table|ul|ol)$/.test(tag)) flush();
    if (!VOID.has(tag)) { stack.push(tag); open.set(tag, (open.get(tag) || 0) + 1); }
  }
  flush();
  // the same words twice in a row (a Wix title repeated for phones) are once
  const out: OldNode[] = [];
  for (const n of nodes) { const last = out[out.length - 1]; if (last && last.kind === n.kind && last.text && last.text === n.text) continue; if (n.text && n.text.length < 2) continue; out.push(n); }
  const h1 = out.find((n) => n.kind === 'h' && n.level === 1)?.text || '';
  const title = cutWords(h1 || metaOf(s, /^og:title$/i) || seoTitle.split(/\s+[|·•–—-]\s+/)[0] || '', PAGE_TITLE_MAX);
  // item 1017: a page past NODES_MAX lines says so; it used to stop at the 400th without a word
  return { title, seoTitle: seoTitle.slice(0, 120), seoDescription: seoDescription.slice(0, 320), isPost, date, nodes: out.slice(0, NODES_MAX), ...(out.length > NODES_MAX ? { cut: true } : {}) };
}

/** Words cut to fit, at the last whole word (never in the middle of one). Pure. */
export function cutWords(s: string, max: number): string {
  const t = String(s || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '');
  return cut.length >= max / 2 ? cut : t.slice(0, max);
}
/** A post's picture is often given the post's own headline for words, or "Featured image for …": a title, not what the
 *  photo shows (builder item 776). A product's photo may well be what its page is called, so this is for posts. Pure. */
export function onlyTheHeadline(alt: string, p: Pick<OldPage, 'title' | 'seoTitle'>): boolean {
  const bare = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const says = alt.trim().replace(/^(?:featured|header|cover)\s+(?:image|photo|picture)\b(?:\s+(?:for|of)\b)?[\s:]*/i, '');
  return [p.title, p.seoTitle, p.seoTitle.split(/\s+[|·•–—-]\s+/)[0]].some((t) => bare(t) === bare(says) || bare(t) === bare(cutWords(says, PAGE_TITLE_MAX)));
}

// ── turning them into this site's own ─────────────────────────────────────────────────────
const slugify = (s: string, max: number) => addressOf(String(s || '').replace(/&/g, ' and '), max);
/** An old address's last part as it reads: "/ni%C3%B1os.html" is "niños", not "ni-c3-b1os" (builder item 970). */
const lastPart = (path: string): string => {
  const last = String(path || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  let words = last; try { words = decodeURIComponent(last); } catch { /* a % of its own: as it is */ }
  return words.replace(/\.[a-z0-9]{1,5}$/i, '');
};
/** A page's address here: the old address's last part, so a link to it keeps working; one of the
 *  built-in pages' names (about, contact…) or one already taken gets "-old-site" or a number. Pure. */
export function importedPageSlug(oldPath: string, title: string, taken: ReadonlySet<string>): string {
  let base = slugify(lastPart(oldPath), SLUG_MAX) || slugify(title, SLUG_MAX) || 'page';
  if (RESERVED_PAGE_SLUGS.has(base)) base = `${base}-old-site`.slice(0, SLUG_MAX).replace(/-+$/, '');
  // builder item 731 (review Dec 13, L09 #4): the base cut for a number could end in a hyphen, so
  // every try ("…fee--2") broke the page-name rule and the loop never ended. The cut drops its
  // hyphens, a base the rule refuses starts again from "page", and the tries are counted.
  const stem = base.slice(0, SLUG_MAX - 5).replace(/-+$/, '');
  const good = (x: string) => !taken.has(x) && !RESERVED_PAGE_SLUGS.has(x) && PAGE_SLUG_RE.test(x);
  if (good(base)) return base;
  for (let n = 2; n < 1000; n++) { const slug = `${PAGE_SLUG_RE.test(stem) ? stem : 'page'}-${n}`; if (good(slug)) return slug; }
  return `page-${taken.size + 1000}`;
}
/** A post's address here (/updates/<slug>/): the old address's last part, else its title. Pure. */
export function importedPostSlug(oldPath: string, title: string, taken: ReadonlySet<string>): string {
  const base = slugify(lastPart(oldPath), POST_SLUG_MAX) || slugify(title, POST_SLUG_MAX) || 'post';
  if (!taken.has(base)) return base;
  const stem = base.slice(0, POST_SLUG_MAX - 5).replace(/-+$/, '') || 'post';   // item 731: no "--2"
  for (let n = 2; n < 1000; n++) { const slug = `${stem}-${n}`; if (!taken.has(slug)) return slug; }
  return `post-${taken.size + 1000}`;
}

// ── the old page's parts as this site's sections ─────────────────────────────────────────
/** Where a button goes on this site, given where it went on the old one. Null: it stays words. */
export type LinkMap = (href: string) => string | null;
/** A button's address kept as it is when it is a web address, an email or a phone number. */
export const keepLink: LinkMap = (href) => /^https:\/\/|^mailto:|^tel:/i.test(String(href || '')) ? String(href) : null;

const LABEL_MAX = 60;
// a small line on a heading: short, not a sentence, no link inside
const isLabel = (n: OldNode | undefined) => !!n && n.kind === 'p' && !!n.text && n.text.length <= LABEL_MAX && !/[.!?:;,"”]$/.test(n.text) && !n.md;
const isNumberLabel = (t?: string) => !!t && /^(?:step\s*)?0?\d{1,2}[.):]?$/i.test(t.trim());
const isQuote = (t?: string) => { const x = String(t || '').trim(); return x.length > 20 && /^[“"«]/.test(x) && /[”"»]$/.test(x); };
const isQuestion = (t?: string) => /\?\s*$/.test(String(t || ''));
const words = (n: OldNode) => n.kind === 'li' ? `- ${n.md || n.text}` : (n.md || n.text || '');
/** Words as one text: paragraphs apart, list items one under another, stopping before `max`. */
function joinText(ns: OldNode[], max: number): string {
  let out = '';
  for (const n of ns) {
    const line = n.kind === 'h' ? `### ${n.text}` : words(n);
    if (!line) continue;
    const glue = !out ? '' : (n.kind === 'li' && out.split('\n').pop()!.startsWith('- ')) ? '\n' : '\n\n';
    const next = out + glue + line;
    if (next.length > max) break;
    out = next;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
const plain = (ns: OldNode[]) => ns.map((n) => n.text || '').filter(Boolean).join(' ');

interface Part { label?: string; head?: OldNode; nodes: OldNode[] }
interface Item { label?: string; head: OldNode; nodes: OldNode[] }

/** An old page's words and photos as this site's sections (builder items 535 and 617). The page's
 *  own heading is its title and nowhere else. Each heading of the page's top level starts a
 *  section, with the small label above it, its words, photos and buttons. Under it, a row of
 *  smaller headings becomes one section of its kind: questions (an accordion), numbered steps,
 *  short figures, or cards with their photo and link; a quote stays a quote. Words that fit no
 *  section of their own are put together under their headings, never left out. `photoId` gives
 *  the brought-in file for a photo address (none: left out); `link` gives where a button goes
 *  here (none: its words stay as words). Pure. */
export function oldPageSections(nodes: OldNode[], photoId: (src: string) => string | null, link: LinkMap = keepLink): Array<Record<string, unknown>> {
  return pageSections(nodes, photoId, link).sections;
}
/** oldPageSections, with how many sections didn't fit on the page (0 nearly always: words that
 *  don't fit are put together first). Pure. */
export function pageSections(nodes: OldNode[], photoId: (src: string) => string | null, link: LinkMap = keepLink): { sections: Array<Record<string, unknown>>; leftOut: number } {
  // 1. a small line straight above a heading is that heading's label; between two headings of a
  //    size it is the first one's line ("4–6 weeks" over "typical build"), unless it is only a
  //    number ("02"); above a bigger heading it is that one's
  const src = nodes.filter((n) => !(n.kind === 'a' && zoomLink(n.href))).map((n) => ({ ...n }));
  const list: OldNode[] = [];
  for (let i = 0; i < src.length; i++) {
    const n = src[i], next = src[i + 1], prev = src[i - 1];
    const caption = !!prev && prev.kind === 'h' && !isNumberLabel(n.text) && !!next && (next.level || 2) >= (prev.level || 2);
    if (isLabel(n) && next && next.kind === 'h' && !caption) {
      // a label saying the same as its heading adds nothing
      src[i + 1] = String(n.text).toLowerCase() === String(next.text || '').toLowerCase() ? { ...next } : { ...next, label: n.text };
      continue;
    }
    list.push(src[i]);
  }
  // 2. the page's own heading is its title, drawn above the sections, so it isn't a section's too
  let openLabel: string | undefined;
  const h1 = list.findIndex((n) => n.kind === 'h' && n.level === 1);
  if (h1 >= 0) { openLabel = list[h1].label; list.splice(h1, 1); }
  // 3. the page's top level: its biggest headings below the title (h2, else h3)
  const levels = list.filter((n) => n.kind === 'h').map((n) => Math.max(2, n.level || 2));
  const top = levels.length ? Math.min(3, ...levels) : 2;
  const parts: Part[] = [{ label: openLabel, nodes: [] }];
  for (const n of list) {
    if (n.kind === 'h' && Math.max(2, n.level || 2) <= top) parts.push({ label: n.label, head: n, nodes: [] });
    else parts[parts.length - 1].nodes.push(n);
  }
  const pieces: Array<{ part: Part; opening: boolean }> = [];
  parts.forEach((pt, p) => splitPart(pt).forEach((pc, k) => pieces.push({ part: pc, opening: p === 0 && k === 0 })));
  const out: Array<Record<string, unknown>> = [];
  const side = { next: 'right' as 'left' | 'right' };
  let carried: OldNode[] = [];   // photos the part before left at its end, for the next one
  for (let i = 0; i < pieces.length; i++) {
    const res = partSections({ ...pieces[i].part, nodes: [...carried, ...pieces[i].part.nodes] }, photoId, link, side, pieces[i].opening);
    carried = [];
    out.push(...res.sections);
    // a photo left at the end of a set of cards belongs to the next part when it has none
    if (res.spare.length) {
      const next = pieces[i + 1];
      if (next && !next.part.nodes.some((n) => n.kind === 'img')) carried = res.spare;
      else out.push(...photoSections(res.spare, undefined, photoId));
    }
  }
  return fitSections(out.filter((s) => s && Object.keys(s).length > 1));
}

/** One part, or more when a bigger heading comes after smaller ones inside it (a quote after a
 *  row of cards): that heading starts a part of its own. Pure. */
function splitPart(part: Part): Part[] {
  const heads = part.nodes.filter((n) => n.kind === 'h');
  if (!heads.length) return [part];
  const itemLevel = heads[0].level || 4;
  const out: Part[] = [{ label: part.label, head: part.head, nodes: [] }];
  for (const n of part.nodes) {
    if (n.kind === 'h' && (n.level || 4) < itemLevel) out.push({ label: n.label, head: n, nodes: [] });
    else out[out.length - 1].nodes.push(n);
  }
  return out.length === 1 ? out : out.flatMap((x, i) => i === 0 ? [x] : splitPart(x));
}

// a link to a photo file is the old site's "click to enlarge"; the photo itself comes in
const zoomLink = (href?: string) => !!href && /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i.test(href.split('#')[0]);
const buttonOf = (n: OldNode, link: LinkMap): { label: string; url: string } | null => {
  const url = n.href && !zoomLink(n.href) ? link(n.href) : null;
  const label = cutWords(String(n.text || ''), 40);
  return url && label ? { label, url } : null;
};
// each photo asked for once, so `photoId` needn't give the same answer twice
const photoIds = (ns: OldNode[], photoId: (src: string) => string | null) =>
  ns.filter((n) => n.kind === 'img').map((n) => ({ id: photoId(n.src || ''), alt: n.alt || '', src: n.src || '' })).filter((x): x is { id: string; alt: string; src: string } => !!x.id);
function photoSections(ns: OldNode[], title: string | undefined, photoId: (src: string) => string | null, given?: Array<{ id: string; alt: string }>): Array<Record<string, unknown>> {
  const ph = given || photoIds(ns, photoId);
  if (!ph.length) return [];
  if (ph.length === 1) return [{ type: 'image', ...(title ? { title } : {}), image_id: ph[0].id, ...(ph[0].alt ? { alt: ph[0].alt.slice(0, 200) } : {}) }];
  return [{ type: 'gallery', ...(title ? { title } : {}), image_ids: ph.map((x) => x.id).slice(0, 12), captions: ph.map(() => '').slice(0, 12) }];
}
// up to three buttons in a row; more than three are a list of links, so none is left out
const buttonsSection = (bs: Array<{ label: string; url: string }>): Array<Record<string, unknown>> => !bs.length ? []
  : bs.length <= 3 ? [{ type: 'buttons', buttons: bs.map((b, i) => ({ label: b.label, url: b.url, style: i === 0 ? 'primary' : 'outline' })) }]
  : [{ type: 'link_list', links: bs.slice(0, 16).map((b) => ({ label: b.label, url: b.url })) }];
// a heading longer than a section's title stays whole, as the first line of the words under it
const TITLE_MAX = 80;
const longHead = (title: string | undefined) => !!title && title.length > TITLE_MAX;

/** The sections for one part: its own words, photos and buttons, then its row of smaller
 *  headings, then what follows the row. `spare` is photos left after the row. Pure. */
function partSections(part: Part, photoId: (src: string) => string | null, link: LinkMap, side: { next: 'left' | 'right' }, opening: boolean): { sections: Array<Record<string, unknown>>; spare: OldNode[] } {
  const title = part.head?.text || undefined;
  // the part's own pieces, then its items (each smaller heading with what follows it)
  const intro: OldNode[] = [], items: Item[] = [];
  for (const n of part.nodes) {
    if (n.kind === 'h') items.push({ label: n.label, head: n, nodes: [] });
    else if (items.length) items[items.length - 1].nodes.push(n);
    else intro.push(n);
  }
  // a photo just above most items' headings is that item's (a card's photo sits over its name)
  if (items.length >= 2) {
    const chunkOf = (i: number) => i === 0 ? intro : items[i - 1].nodes;
    const tail = (ns: OldNode[]) => { let k = ns.length; while (k > 0 && ns[k - 1].kind === 'img') k--; return ns.length - k; };
    if (items.filter((_, i) => tail(chunkOf(i)) > 0).length >= Math.max(2, Math.ceil(items.length / 2))) {
      for (let i = items.length - 1; i >= 0; i--) { const ns = chunkOf(i), k = tail(ns); if (k) items[i].nodes.unshift(...ns.splice(ns.length - k)); }
    }
  }
  // what follows the last item's button is the part's closing words, not that item's
  const outro: OldNode[] = [];
  const last = items[items.length - 1];
  if (last && items.length >= 2) { const b = last.nodes.findIndex((n) => n.kind === 'a'); if (b >= 0 && b < last.nodes.length - 1) outro.push(...last.nodes.splice(b + 1)); }
  // when the other items are alike and the last one runs on, what runs on closes the part
  // ("30 days / support included" and then the next paragraph)
  // (answers to questions run on as they like, so they keep all their words)
  const ctx: RowCtx = { photoId, link, side };
  let row: Array<Record<string, unknown>> | null = null;
  if (last && items.length >= 3) {
    const sizes = items.slice(0, -1).map((it) => it.nodes.length);
    if (sizes.every((k) => k === sizes[0]) && last.nodes.length > sizes[0]) {
      const trimmed = [...items.slice(0, -1), { ...last, nodes: last.nodes.slice(0, sizes[0]) }];
      const shaped = rowShape(trimmed, ctx);
      if (shaped && shaped[0].type !== 'accordion') { outro.unshift(...last.nodes.splice(sizes[0])); row = shaped; }
    }
  }
  if (!row) row = rowShape(items, ctx);
  const sections: Array<Record<string, unknown>> = [];
  // a. the part's own words, photos and buttons (a quote stays a quote)
  const quote = !!part.head && isQuote(part.head.text);
  let usedTitle = false;
  if (quote) sections.push(quoteSection(part.head!, part.label, intro, link));
  else { const own = ownSections(intro, title, part.label, photoId, link, side, opening, !!items.length); sections.push(...own.sections); usedTitle = own.usedTitle; }
  // b. the row of items, as one section of its kind when they share a shape
  const rowTitle = usedTitle || quote ? undefined : title;
  if (row) sections.push(...titled(row, rowTitle));
  else sections.push(...itemSections(items, rowTitle, ctx));
  // c. the closing words and buttons; a photo left at the very end may belong to the next part
  const spare: OldNode[] = [];
  while (outro.length && outro[outro.length - 1].kind === 'img') spare.unshift(outro.pop()!);
  if (outro.length) sections.push(...ownSections(outro, undefined, undefined, photoId, link, side, false, false).sections);
  return { sections, spare };
}

/** A part's own words, photos and buttons: words beside a photo, a highlighted line with its
 *  button, or words on their own, with any further buttons in a row under them. Pure. */
function ownSections(ns: OldNode[], title: string | undefined, label: string | undefined, photoId: (src: string) => string | null, link: LinkMap, side: { next: 'left' | 'right' }, opening: boolean, hasItems: boolean): { sections: Array<Record<string, unknown>>; usedTitle: boolean } {
  const textNodes = ns.filter((n) => n.kind === 'p' || n.kind === 'li' || (n.kind === 'a' && !buttonOf(n, link)));
  const buttons = ns.filter((n) => n.kind === 'a').map((n) => buttonOf(n, link)).filter((b): b is { label: string; url: string } => !!b);
  const photos = photoIds(ns, photoId);
  // the opening's small label stays, in bold, above its words (it often names the place);
  // a label with nothing under it adds nothing, and isn't a section
  const words = textNodes.map((n) => n.kind === 'a' ? { ...n, kind: 'p' as const } : n);
  const lead = opening && label && (words.length || photos.length) ? [{ kind: 'p' as const, text: label, md: `**${label}**` }] : [];
  const body0 = joinText([...lead, ...words], 100_000);
  const out: Array<Record<string, unknown>> = [];
  const spot = !!title && title.length <= 120;   // a highlighted line's heading holds 120
  if (!body0 && !photos.length) {
    if (buttons.length && buttons.length <= 3 && spot && !hasItems) { out.push({ type: 'spotlight', title, ...(label ? { eyebrow: label.slice(0, 60) } : {}), button: buttons[0] }, ...buttonsSection(buttons.slice(1))); return { sections: out, usedTitle: true }; }
    out.push(...buttonsSection(buttons));
    return { sections: out, usedTitle: false };
  }
  if (!photos.length && spot && body0.length <= 600 && buttons.length && buttons.length <= 3 && !hasItems && !body0.includes('\n- ')) {
    out.push({ type: 'spotlight', title, ...(label ? { eyebrow: label.slice(0, 60) } : {}), ...(body0 ? { body: body0 } : {}), button: buttons[0] }, ...buttonsSection(buttons.slice(1)));
    return { sections: out, usedTitle: true };
  }
  // a heading too long for a section's title leads its words instead
  const T = title && !longHead(title) ? title : undefined;
  const body = longHead(title) ? [`## ${title}`, body0].filter(Boolean).join('\n\n') : body0;
  if (photos.length && body && body.length <= 1900) {
    const st: Record<string, unknown> = { type: 'image_text', ...(T ? { title: T } : {}), image_id: photos[0].id, body, side: side.next };
    if (buttons.length === 1) st.button = buttons[0];
    side.next = side.next === 'right' ? 'left' : 'right';
    out.push(st, ...buttonsSection(buttons.length === 1 ? [] : buttons));
    out.push(...photoSections([], undefined, photoId, photos.slice(1)));
    return { sections: out, usedTitle: !!title };
  }
  if (body) out.push(...textSections(body, T));
  out.push(...buttonsSection(buttons));
  out.push(...photoSections([], body ? undefined : T, photoId, photos));
  return { sections: out, usedTitle: !!title && (!!body || photos.length > 0) };
}

/** Builder item 731 (review Dec 13, L09 #9): a paragraph longer than one section takes, in pieces:
 *  at its line breaks (a long list's items are one "paragraph"), then at a sentence's end, then at a
 *  space. A terms page's 80-item list kept 56 items before, cut with no word. Pure. */
function pieces(para: string, max: number): string[] {
  if (para.length <= max) return [para];
  const out: string[] = [];
  const lines = para.split('\n');
  if (lines.length > 1) {
    let cur = '';
    for (const p of lines.flatMap((l) => pieces(l, max))) {
      if (cur && cur.length + 1 + p.length > max) { out.push(cur); cur = ''; }
      cur = cur ? `${cur}\n${p}` : p;
    }
    if (cur) out.push(cur);
    return out;
  }
  let rest = para;
  while (rest.length > max) {
    let at = rest.lastIndexOf('. ', max - 1) + 1;
    if (at < max / 2) at = rest.lastIndexOf(' ', max);
    if (at < max / 2) at = max;
    out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Long words as text sections of at most ~3,800 characters each, split between paragraphs, and a
 *  paragraph longer than that in pieces (item 731). */
function textSections(body: string, title?: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  let chunk = '';
  for (const para of body.split(/\n\n/).flatMap((x) => pieces(x, 3800))) {
    if (chunk && (chunk.length + 2 + para.length) > 3800) { out.push({ type: 'richtext', ...(title && !out.length ? { title } : {}), body: chunk }); chunk = ''; }
    chunk = chunk ? `${chunk}\n\n${para}` : para;
  }
  if (chunk) out.push({ type: 'richtext', ...(title && !out.length ? { title } : {}), body: chunk });
  return out;
}

/** A quote stays a quote: its words set apart, then who said it (with a link to where it was
 *  said, when that is another website). Pure. */
function quoteSection(head: OldNode, label: string | undefined, ns: OldNode[], link: LinkMap): Record<string, unknown> {
  // written words link only to another website, an email or a phone number (lib/markdown.ts)
  const linked = (n: OldNode) => { const to = n.href ? link(n.href) : null; return to && /^(?:https:|mailto:|tel:)/i.test(to) ? `[${n.text}](${to})` : n.text || ''; };
  const who = ns.filter((n) => n.kind === 'p' || n.kind === 'a').map((n) => n.kind === 'a' ? linked(n) : (n.md || n.text || '')).filter(Boolean);
  const lines = [label ? `**${label}**` : '', `> ${String(head.text || '').trim()}`, ...who].filter(Boolean);
  return { type: 'richtext', body: lines.join('\n\n').slice(0, 3800) };
}

interface RowCtx { photoId: (src: string) => string | null; link: LinkMap; side: { next: 'left' | 'right' } }
const textOf = (it: Item, link: LinkMap) => joinText(it.nodes.filter((n) => n.kind === 'p' || n.kind === 'li' || (n.kind === 'a' && !buttonOf(n, link))).map((n) => n.kind === 'a' ? { ...n, kind: 'p' as const } : n), 3800);
const flatOf = (it: Item) => plain(it.nodes.filter((n) => n.kind === 'p' || n.kind === 'li'));
const btnsOf = (it: Item, link: LinkMap) => it.nodes.filter((n) => n.kind === 'a').map((n) => buttonOf(n, link)).filter((b): b is { label: string; url: string } => !!b);
/** A section that carries a row's heading: on the section itself when it fits, else on a title
 *  section of its own just before it (a title holds 120), else as the first line of words. */
function titled(secs: Array<Record<string, unknown>>, title: string | undefined): Array<Record<string, unknown>> {
  if (!title || !secs.length) return secs;
  if (!longHead(title)) return [{ ...secs[0], title }, ...secs.slice(1)];
  return [title.length <= 120 ? { type: 'title', title } : { type: 'richtext', body: `## ${title}` }, ...secs];
}

/** A row of smaller headings as one section of its kind, when they share a shape: questions
 *  (an accordion), numbered steps, short figures, cards or features. Null when they don't. Pure. */
function rowShape(items: Item[], c: RowCtx): Array<Record<string, unknown>> | null {
  const n = items.length;
  if (n < 2) return null;
  const photosOf = (it: Item) => photoIds(it.nodes, c.photoId);
  const numbered = items.every((it) => isNumberLabel(it.label));
  // quotes in a row are quotes, each
  if (items.every((it) => isQuote(it.head.text))) return items.map((it) => quoteSection(it.head, it.label, it.nodes, c.link));
  // short figures: "4–6 weeks" over "typical full build"
  if (!numbered && n <= 6 && items.every((it) => (it.head.text || '').length <= 24 && it.nodes.length === 1 && it.nodes[0].kind === 'p' && (it.nodes[0].text || '').length <= 60)) {
    return [{ type: 'stats', items: items.map((it) => ({ value: it.head.text, label: it.nodes[0].text })) }];
  }
  // questions and their answers
  if (n <= 10 && items.filter((it) => isQuestion(it.head.text)).length >= Math.ceil(n * 2 / 3) && items.every((it) => textOf(it, c.link).length <= 1500 && !photosOf(it).length)) {
    return [{ type: 'accordion', items: items.map((it) => ({ summary: cutWords(it.head.text || '', 120), body: textOf(it, c.link) || '' })).filter((x) => x.summary) }];
  }
  // numbered steps: "01" over each step's heading
  if (numbered && n <= 10 && items.every((it) => flatOf(it).length <= 300 && (it.head.text || '').length <= 80 && !photosOf(it).length)) {
    return [{ type: 'process', steps: items.map((it) => ({ step: it.head.text, ...(flatOf(it) ? { detail: flatOf(it) } : {}) })) }];
  }
  // cards: a heading, a few words, maybe a photo and a link each
  if (n <= 8 && items.every((it) => (it.label ? it.label.length + 2 : 0) + flatOf(it).length <= 240 && photosOf(it).length <= 1 && btnsOf(it, c.link).length <= 1 && (it.head.text || '').length <= 80)) {
    const withPhotos = items.some((it) => photosOf(it).length), withLinks = items.some((it) => btnsOf(it, c.link).length || it.head.href);
    const textFor = (it: Item) => [it.label, flatOf(it)].filter(Boolean).join('. ');
    if (!withPhotos && !withLinks) return [{ type: 'features', items: items.map((it) => ({ title: it.head.text, ...(textFor(it) ? { text: textFor(it) } : {}) })) }];
    return [{ type: 'cards', cards: items.map((it) => {
      const card: Record<string, unknown> = { heading: it.head.text };
      if (textFor(it)) card.text = textFor(it);
      const ph = photosOf(it)[0]; if (ph) card.image_id = ph.id;
      const b = btnsOf(it, c.link)[0] || (it.head.href ? buttonOf({ kind: 'a', text: it.head.text, href: it.head.href }, c.link) : null);
      if (b) card.link = b.url;
      return card;
    }) }];
  }
  return null;
}

/** A row of smaller headings that share no shape: each keeps its heading, beside its photo when
 *  it has one, else with the others as one text under their headings. Pure. */
function itemSections(items: Item[], title: string | undefined, c: RowCtx): Array<Record<string, unknown>> {
  if (!items.length) return [];
  const out: Array<Record<string, unknown>> = [];
  let words: OldNode[] = [];
  let first = true;
  const flushWords = () => {
    if (!words.length) return;
    const lead = first && longHead(title) ? [{ kind: 'p' as const, text: title, md: `## ${title}` }] : [];
    out.push(...textSections(joinText([...lead, ...words], 100_000), first && !longHead(title) ? title : undefined));
    first = false; words = [];
  };
  // a row that opens with a photo carries its heading on a title section of its own
  if (title && photoIds(items[0].nodes, c.photoId).length) { out.push(title.length <= 120 ? { type: 'title', title } : { type: 'richtext', body: `## ${title}` }); first = false; }
  for (const it of items) {
    if (isQuote(it.head.text)) { flushWords(); out.push(quoteSection(it.head, it.label, it.nodes, c.link)); continue; }
    const ph = photoIds(it.nodes, c.photoId), bs = btnsOf(it, c.link), text = textOf(it, c.link);
    if (ph.length && text.length <= 1900) {
      flushWords();
      const head = it.head.text || '';
      const body = [longHead(head) ? `## ${head}` : '', it.label || '', text].filter(Boolean).join('\n\n') || head;
      const st: Record<string, unknown> = { type: 'image_text', ...(longHead(head) ? {} : { title: head }), image_id: ph[0].id, body, side: c.side.next };
      if (bs.length === 1) st.button = bs[0];
      c.side.next = c.side.next === 'right' ? 'left' : 'right';
      out.push(st, ...buttonsSection(bs.length === 1 ? [] : bs), ...photoSections([], undefined, c.photoId, ph.slice(1)));
      continue;
    }
    words.push({ kind: 'h', text: [it.label, it.head.text].filter(Boolean).join(' · ') }, ...it.nodes.filter((x) => x.kind === 'p' || x.kind === 'li' || x.kind === 'a').map((x) => x.kind === 'a' ? { ...x, kind: 'p' as const } : x));
    if (ph.length) { flushWords(); out.push(...photoSections([], undefined, c.photoId, ph)); }
  }
  flushWords();
  return out;
}

/** At most SECTIONS_PER_PAGE sections: when there are more, neighbouring text sections are put
 *  together, from the end, their headings kept as headings, so words aren't left out. What still
 *  doesn't fit is counted, for the box to say. Pure. */
function fitSections(secs: Array<Record<string, unknown>>): { sections: Array<Record<string, unknown>>; leftOut: number } {
  const out = [...secs];
  for (let i = out.length - 1; i > 0 && out.length > SECTIONS_PER_PAGE; i--) {
    const a = out[i - 1], b = out[i];
    if (a.type !== 'richtext' || b.type !== 'richtext') continue;
    const joined = `${a.body}\n\n${b.title ? `## ${b.title}\n\n` : ''}${b.body}`;
    if (joined.length > 3900) continue;
    out.splice(i - 1, 2, { ...a, body: joined });
  }
  return { sections: out.slice(0, SECTIONS_PER_PAGE), leftOut: Math.max(0, out.length - SECTIONS_PER_PAGE) };
}

/** An old post's words as a post's text (markdown, headings kept), without the title it opens
 *  with; its first photo is the post's picture. Pure. */
export function oldPostText(nodes: OldNode[], title: string): { body: string; excerpt: string; firstPhoto: string | null; cut: boolean } {
  const lines: string[] = [];
  let firstPhoto: string | null = null;
  for (const n of nodes) {
    if (n.kind === 'img') { if (!firstPhoto && n.src) firstPhoto = n.src; continue; }
    if (n.kind === 'h' && n.text === title) continue;
    if (n.kind === 'a') { lines.push(n.href && keepLink(n.href) ? `[${n.text}](${n.href})` : n.text || ''); continue; }
    lines.push(n.kind === 'h' ? `${(n.level || 2) <= 2 ? '##' : '###'} ${n.text}` : words(n));
  }
  let body = '', cut = false, inList = false;
  // builder item 731 (review Dec 13, L09 #9): a post past the most one holds stops there and says so
  // (item 1017: the most is what the post editor holds; one block of words past it, an old page written with line
  // breaks alone, comes in as far as it fits, where the post was only its title)
  for (const w of lines) {
    if (!w) continue;
    const item = w.startsWith('- '), next = body ? body + (item && inList ? '\n' : '\n\n') + w : w;
    if (next.length > POST_BODY_MAX) { cut = true; if (!body) body = cutWords(w, POST_BODY_MAX); break; }
    body = next; inList = item;
  }
  const first = nodes.find((n) => n.kind === 'p' && (n.text || '').length > 40)?.text || '';
  return { body: body.trim(), excerpt: first.slice(0, 280), firstPhoto, cut };
}

// ── buttons that pointed at the old site's own pages ─────────────────────────────────────
// Built-in pages every site here has, by the name an old site most often gives them.
const BUILT_IN = new Set(['about', 'contact', 'faq', 'privacy', 'accessibility', 'services']);
/** Where a button that pointed at one of the old site's own pages goes here: Home for its home
 *  page, the built-in page for its About or Contact page, the brought-in page when that page is
 *  here (`known`: old path, lower case and without a last "/", to this site's page name), and
 *  otherwise the old address itself, which reaches the page through its forward once the address
 *  moves here. Another website, an email or a phone number stays as it is. Pure. */
export function linkHere(href: string, oldHost: string, known: ReadonlyMap<string, string>): string | null {
  const h = String(href || '');
  if (/^mailto:|^tel:/i.test(h)) return h;
  let u: URL; try { u = new URL(h); } catch { return null; }
  if (hostOf(u.href) !== String(oldHost || '').toLowerCase().replace(/^www\./, '')) return u.protocol === 'https:' ? u.href : null;
  return pathHere(u.pathname + u.search, known) || `https://${u.host}${oldAddress(u.pathname + u.search)}`;
}
/** The page here for one of the old site's addresses: Home for its home page, the built-in page
 *  for its About or Contact page (its words wait in "about-old-site" until they're moved), the
 *  brought-in page when it is here. Null when it isn't here (yet). Pure. */
export function pathHere(path: string, known: ReadonlyMap<string, string>): string | null {
  const p = knownKey(path);
  if (isOldHome(p)) return '/';
  const parts = p.split('/').filter(Boolean);
  if (parts.length === 1 && BUILT_IN.has(parts[0])) return `/${parts[0]}/`;
  const slug = known.get(p);
  return slug ? `/${slug}/` : null;
}
/** An old address, as `known` keeps it: lower case, no last "/", and the "?" part that names a page as written. Pure. */
export function knownKey(path: string): string {
  const s = oldAddress(path), at = s.indexOf('?');
  return ((at < 0 ? s : s.slice(0, at)).replace(/\/+$/, '').toLowerCase() || '/') + (at < 0 ? '' : s.slice(at));
}

/** The links in pages already brought in that pointed at an old address now here, pointed at its
 *  page here instead (`known` as for linkHere). Returns the pages, changed only where a link
 *  moved, and how many moved. Pure. */
export function relinkPages<T>(pages: T[], oldHost: string, known: ReadonlyMap<string, string>): { pages: T[]; moved: number } {
  const host = String(oldHost || '').toLowerCase().replace(/^www\./, '');
  let moved = 0;
  const fix = (v: unknown, depth: number): unknown => {
    if (depth > 8 || !v || typeof v !== 'object') return v;
    if (Array.isArray(v)) { let ch = false; const a = v.map((x) => { const y = fix(x, depth + 1); if (y !== x) ch = true; return y; }); return ch ? a : v; }
    let ch = false;
    const o: Record<string, unknown> = { ...(v as Record<string, unknown>) };
    for (const [k, x] of Object.entries(o)) {
      if (typeof x === 'string' && (k === 'url' || k === 'link')) {
        let u: URL | null = null; try { u = /^https:\/\//i.test(x) ? new URL(x) : null; } catch { u = null; }
        if (u && hostOf(u.href) === host) {
          const to = pathHere(u.pathname + u.search, known);
          if (to && to !== x) { o[k] = to; ch = true; moved++; }
        }
      } else if (x && typeof x === 'object') { const y = fix(x, depth + 1); if (y !== x) { o[k] = y; ch = true; } }
    }
    return ch ? o : v;
  };
  const out = pages.map((p) => {
    const pg = p as unknown as { blocks?: unknown };
    if (!pg || !Array.isArray(pg.blocks)) return p;
    const b = fix(pg.blocks, 0);
    return b === pg.blocks ? p : ({ ...(p as object), blocks: b } as T);
  });
  return { pages: out, moved };
}
