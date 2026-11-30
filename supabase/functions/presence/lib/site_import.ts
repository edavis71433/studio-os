// ── Bringing in an old website (builder item 535, Nov 30 2026) ───────────────────────────
// Nov 29 2026 whole-product check, going-live gap 1: a client moving from Squarespace, Wix or
// WordPress has 5 to 50 pages and often years of posts, all retyped by hand, and rewritten Google
// headlines are a common way rankings are lost. Only the list of old addresses could be brought
// in. First cut: read the old site's page list, and for each page bring its title, Google headline
// and description, words and photos into a draft page and Files, for the studio to tidy; posts
// keep their dates, and each old post address gets its forward by itself.
//
// This file is the pure part: which old addresses are pages, posts or neither; what an old page
// holds (read from its HTML with a small tag reader, no outside package); and how those words and
// photos become this site's own sections, or a post's text. routes/site_import.ts fetches and saves.
import { RESERVED_PAGE_SLUGS, PAGE_SLUG_RE } from './page_ops.ts';

export const IMPORT_BATCH = 3;          // old pages read in one press, so a request stays short
export const PHOTOS_PER_PAGE = 6;       // photos brought in from one old page at most
export const SECTIONS_PER_PAGE = 12;    // sections one imported page holds at most
const SLUG_MAX = 40, POST_SLUG_MAX = 80;

export type ImportKind = 'page' | 'post' | 'skip';
// archives, tags, carts and sign-ins are not pages of their own; neither are files
const SKIP = /^\/(?:tag|tags|category|categories|author|search|cart|checkout|account|login|signin|sign-in|my-account|feed|wp-json|wp-admin|wp-content|amp|s|store\/p\b)(?:\/|$)|\/(?:feed|amp)\/?$|\/page\/\d+\/?$|\.(?:xml|json|pdf|jpe?g|png|gif|webp|svg|zip|txt)$/i;
const POSTY = /^\/(?:blog|post|posts|news|articles?|journal|updates|stories|insights)\/[^/]+|^\/\d{4}\/\d{1,2}\/(?:\d{1,2}\/)?[^/]+/i;

/** Is an old address a page, a post, or something to leave (the home page, an archive, a file)?
 *  `listName` is the sitemap file it came from, when it says (WordPress's post-sitemap.xml). Pure. */
export function classifyOldAddress(path: string, listName = ''): ImportKind {
  const p = String(path || '').split('?')[0].split('#')[0] || '/';
  if (p === '/' || SKIP.test(p)) return 'skip';
  if (/post|blog|article|news/i.test(listName) && !/page/i.test(listName)) return 'post';
  if (POSTY.test(p)) return 'post';
  return 'page';
}

// ── reading an old page ───────────────────────────────────────────────────────────────────
export interface OldNode { kind: 'h' | 'p' | 'li' | 'img'; text?: string; level?: number; src?: string; alt?: string }
export interface OldPage { title: string; seoTitle: string; seoDescription: string; isPost: boolean; date: string | null; nodes: OldNode[] }
const DROP = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'form', 'iframe', 'template', 'aside', 'button', 'select', 'textarea', 'canvas', 'video', 'audio', 'object']);
const VOID = new Set(['img', 'br', 'hr', 'meta', 'link', 'input', 'source', 'col', 'area', 'base', 'wbr', 'embed', 'param', 'track']);
const decode = (s: string) => String(s || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, '\'').replace(/&#8217;|&#x2019;/gi, '’').replace(/&ldquo;|&rdquo;|&#822[01];/gi, '"').replace(/&ndash;|&#8211;/gi, '–').replace(/&mdash;|&#8212;/gi, '—').replace(/&hellip;|&#8230;/gi, '…').replace(/&#(\d{1,6});/g, (_m, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }).replace(/&#x([0-9a-f]{1,6});/gi, (_m, h) => { const c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; });
const clean = (s: string) => decode(s).replace(/\s+/g, ' ').trim();
const attrOf = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : ''; };
const metaOf = (html: string, key: RegExp) => { for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const t = m[0]; if (key.test(attrOf(t, 'name') || attrOf(t, 'property'))) return clean(attrOf(t, 'content')); } return ''; };

/** The best address for a photo tag: the biggest in its srcset, else the lazy loaders' data-src
 *  (Squarespace, WordPress), else src. Made absolute against the page. Null for none, a tiny
 *  placeholder, a tracking pixel or an icon. Pure. */
export function photoAddress(tag: string, base: string): string | null {
  const set = attrOf(tag, 'srcset') || attrOf(tag, 'data-srcset');
  let best = '';
  if (set) {
    let w = -1;
    for (const part of set.split(',')) { const [u, d] = part.trim().split(/\s+/); const n = parseInt(d || '0', 10) || 0; if (u && n >= w) { w = n; best = u; } }
  }
  const raw = best || attrOf(tag, 'data-src') || attrOf(tag, 'data-image') || attrOf(tag, 'data-lazy-src') || attrOf(tag, 'src');
  if (!raw || /^data:/i.test(raw) || /\.svg(\?|$)/i.test(raw) || /(pixel|spacer|blank|logo|icon|avatar|gravatar|badge)[^/]*$/i.test(raw.split('?')[0])) return null;
  const width = parseInt(attrOf(tag, 'width') || '0', 10);
  if (width && width < 120) return null;
  try { const u = new URL(raw, base); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

/** The main part of a page: <main>, else <article>, else the page's body. Pure. */
function mainPart(html: string): string {
  const pick = (re: RegExp) => { const m = re.exec(html); return m ? m[1] : ''; };
  return pick(/<main\b[^>]*>([\s\S]*?)<\/main>/i) || pick(/<article\b[^>]*>([\s\S]*?)<\/article>/i) || pick(/<body\b[^>]*>([\s\S]*?)<\/body>/i) || html;
}

/** What an old page holds: its title, its Google headline and description, whether it is a post
 *  and its date, and its words and photos in reading order (headings, paragraphs, list items,
 *  photos), with the menu, header, footer, forms and scripts left out. Pure. */
export function readOldPage(html: string, url: string): OldPage {
  const s = String(html || '').slice(0, 2_000_000);
  const seoTitle = clean((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(s) || [])[1] || '');
  const seoDescription = metaOf(s, /^(description|og:description)$/i);
  const ogType = metaOf(s, /^og:type$/i).toLowerCase();
  const pubMeta = metaOf(s, /^article:published_time$/i);
  const ldDate = (/"datePublished"\s*:\s*"([^"]{8,40})"/.exec(s) || [])[1] || '';
  const timeTag = (/<time\b[^>]*datetime\s*=\s*["']([^"']{8,40})["']/i.exec(s) || [])[1] || '';
  const dateRaw = pubMeta || ldDate || timeTag;
  const date = dateRaw && isFinite(Date.parse(dateRaw)) ? new Date(Date.parse(dateRaw)).toISOString() : null;
  const isPost = ogType === 'article' || !!pubMeta || /"@type"\s*:\s*"(?:BlogPosting|NewsArticle|Article)"/.test(s);
  // walk the main part's tags, keeping only the text that is content
  const body = mainPart(s);
  const nodes: OldNode[] = [];
  const stack: string[] = [];
  let skipping = 0, cur: OldNode | null = null;
  const flush = () => { if (cur && cur.kind !== 'img') { cur.text = clean(cur.text || ''); if (cur.text) nodes.push(cur); } cur = null; };
  for (const m of body.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>|([^<]+)/g)) {
    if (m[0].startsWith('<!--')) continue;
    if (m[4] !== undefined) { if (!skipping && cur) cur.text = (cur.text || '') + m[4]; else if (!skipping && m[4].trim() && stack.some((t) => t === 'div' || t === 'section' || t === 'span' || t === 'td')) { cur = { kind: 'p', text: m[4] }; } continue; }
    const close = m[1] === '/', tag = m[2].toLowerCase();
    if (DROP.has(tag)) { if (close) skipping = Math.max(0, skipping - 1); else if (!/\/\s*$/.test(m[3])) skipping++; continue; }
    if (skipping) continue;
    if (close) {
      if (/^(h[1-6]|p|li|blockquote|figcaption|dt|dd)$/.test(tag)) flush();
      const at = stack.lastIndexOf(tag); if (at >= 0) stack.length = at;
      continue;
    }
    if (tag === 'img') { flush(); const src = photoAddress(m[0], url); if (src) nodes.push({ kind: 'img', src, alt: clean(attrOf(m[0], 'alt')).slice(0, 200) }); continue; }
    if (tag === 'br') { if (cur) cur.text = (cur.text || '') + ' '; continue; }
    if (/^h[1-6]$/.test(tag)) { flush(); cur = { kind: 'h', level: Number(tag[1]), text: '' }; }
    else if (tag === 'p' || tag === 'blockquote' || tag === 'figcaption' || tag === 'dd' || tag === 'dt') { flush(); cur = { kind: 'p', text: '' }; }
    else if (tag === 'li') { flush(); cur = { kind: 'li', text: '' }; }
    else if (/^(div|section|td|tr|table|ul|ol)$/.test(tag)) flush();
    if (!VOID.has(tag)) stack.push(tag);
  }
  flush();
  // the same words twice in a row (a Wix title repeated for phones) are once
  const out: OldNode[] = [];
  for (const n of nodes) { const last = out[out.length - 1]; if (last && last.kind === n.kind && last.text && last.text === n.text) continue; if (n.text && n.text.length < 2) continue; out.push(n); }
  const h1 = out.find((n) => n.kind === 'h' && n.level === 1)?.text || '';
  const title = (h1 || metaOf(s, /^og:title$/i) || seoTitle.split(/\s+[|·•–—-]\s+/)[0] || '').slice(0, 120);
  return { title, seoTitle: seoTitle.slice(0, 120), seoDescription: seoDescription.slice(0, 320), isPost, date, nodes: out.slice(0, 400) };
}

// ── turning them into this site's own ─────────────────────────────────────────────────────
const slugify = (s: string, max: number) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/g, '');
/** A page's address here: the old address's last part, so a link to it keeps working; one of the
 *  built-in pages' names (about, contact…) or one already taken gets "-old-site" or a number. Pure. */
export function importedPageSlug(oldPath: string, title: string, taken: ReadonlySet<string>): string {
  const last = String(oldPath || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  let base = slugify(last.replace(/\.[a-z0-9]{1,5}$/i, ''), SLUG_MAX) || slugify(title, SLUG_MAX) || 'page';
  if (RESERVED_PAGE_SLUGS.has(base)) base = `${base}-old-site`.slice(0, SLUG_MAX);
  let slug = base, n = 2;
  while (taken.has(slug) || RESERVED_PAGE_SLUGS.has(slug) || !PAGE_SLUG_RE.test(slug)) slug = `${base.slice(0, SLUG_MAX - 4)}-${n++}`;
  return slug;
}
/** A post's address here (/updates/<slug>/): the old address's last part, else its title. Pure. */
export function importedPostSlug(oldPath: string, title: string, taken: ReadonlySet<string>): string {
  const last = String(oldPath || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  const base = slugify(last.replace(/\.[a-z0-9]{1,5}$/i, ''), POST_SLUG_MAX) || slugify(title, POST_SLUG_MAX) || 'post';
  let slug = base, n = 2;
  while (taken.has(slug)) slug = `${base.slice(0, POST_SLUG_MAX - 4)}-${n++}`;
  return slug;
}

const md = (n: OldNode) => n.kind === 'li' ? `- ${n.text}` : n.text || '';
const joinText = (ns: OldNode[], max: number) => { let out = ''; for (const n of ns) { const line = md(n); if (!line) continue; const next = out ? out + (n.kind === 'li' && out.endsWith('\n') ? '' : '\n\n') + line + (n.kind === 'li' ? '\n' : '') : line + (n.kind === 'li' ? '\n' : ''); if (next.length > max) break; out = next; } return out.replace(/\n{3,}/g, '\n\n').trim(); };
/** An old page's words and photos as this site's sections: each heading starts a section; its
 *  words become a text section, beside its first photo when it has one; more photos become a
 *  gallery. `photoId` gives the brought-in file for a photo address (none: left out). Pure. */
export function oldPageSections(nodes: OldNode[], photoId: (src: string) => string | null): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const groups: Array<{ title: string; nodes: OldNode[] }> = [{ title: '', nodes: [] }];
  for (const n of nodes) {
    if (n.kind === 'h' && (n.level || 2) <= 3) { if (n.level === 1 && !groups[0].nodes.length && !groups[0].title) continue; groups.push({ title: n.text || '', nodes: [] }); }
    else groups[groups.length - 1].nodes.push(n.kind === 'h' ? { kind: 'p', text: n.text } : n);
  }
  let side: 'left' | 'right' = 'right';
  for (const g of groups) {
    if (out.length >= SECTIONS_PER_PAGE) break;
    const words = g.nodes.filter((n) => n.kind !== 'img');
    const photos = g.nodes.filter((n) => n.kind === 'img').map((n) => ({ id: photoId(n.src || ''), alt: n.alt || '' })).filter((p): p is { id: string; alt: string } => !!p.id);
    const title = g.title.slice(0, 120);
    const body = joinText(words, 3800);
    if (!body && !photos.length) { if (title && out.length < SECTIONS_PER_PAGE) out.push({ type: 'richtext', title, body: title }); continue; }
    // a photo beside words holds 2,000 characters; longer words stand on their own, the photo after
    const beside = !!body && photos.length > 0 && body.length <= 1900;
    if (beside) { out.push({ type: 'image_text', ...(title ? { title } : {}), image_id: photos[0].id, body, side }); side = side === 'right' ? 'left' : 'right'; }
    else if (body) out.push({ type: 'richtext', ...(title ? { title } : {}), body });
    const rest = beside ? photos.slice(1) : photos;
    if (rest.length === 1 && out.length < SECTIONS_PER_PAGE) out.push({ type: 'image', ...(title && !body ? { title } : {}), image_id: rest[0].id, ...(rest[0].alt ? { alt: rest[0].alt.slice(0, 200) } : {}) });
    else if (rest.length > 1 && out.length < SECTIONS_PER_PAGE) out.push({ type: 'gallery', ...(title && !body ? { title } : {}), image_ids: rest.map((p) => p.id).slice(0, 12), captions: rest.map(() => '').slice(0, 12) });
  }
  return out.slice(0, SECTIONS_PER_PAGE);
}
/** An old post's words as a post's text (markdown, headings kept), without the title it opens
 *  with; its first photo is the post's picture. Pure. */
export function oldPostText(nodes: OldNode[], title: string): { body: string; excerpt: string; firstPhoto: string | null } {
  const words: string[] = [];
  let firstPhoto: string | null = null;
  for (const n of nodes) {
    if (n.kind === 'img') { if (!firstPhoto && n.src) firstPhoto = n.src; continue; }
    if (n.kind === 'h' && n.text === title) continue;
    words.push(n.kind === 'h' ? `${(n.level || 2) <= 2 ? '##' : '###'} ${n.text}` : md(n));
  }
  let body = '';
  for (const w of words) { const next = body ? body + (w.startsWith('- ') && body.split('\n').pop()?.startsWith('- ') ? '\n' : '\n\n') + w : w; if (next.length > 19_000) break; body = next; }
  const first = nodes.find((n) => n.kind === 'p' && (n.text || '').length > 40)?.text || '';
  return { body: body.trim(), excerpt: first.slice(0, 280), firstPhoto };
}
