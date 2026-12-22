// ── The pages a version of the site draws (builder items 864 and 880, Dec 21 2026) ──
// "Usable by everyone" read Home and the owner's own pages and then said there was nothing to fix
// "on any page": Services, FAQ and Updates were never read, nor About and Contact until they had a
// section added. Look's row of pages was today's draft's whatever version was open, so a page only
// the older copy had couldn't be opened, and one added since led nowhere. Both now ask the version
// itself: GET /preview?<which version>&list=1 names its pages, and &read=0 brings them for the
// check (routes/preview.ts). The list is taken from the drawn site, so it can't name a page that
// isn't there or miss one that is. Loaded when first asked. Pure.
import type { FileMap, SnapshotContent } from './render_types.ts';
import { siteVocab } from './industry_vocab.ts';
import { categoriesWithPosts } from './blog.ts';
import { categoryPath } from './post_render.ts';

/** 'page': Home, a built-in page or one of the owner's own. 'post': an update. 'more': a list of
 *  updates past the first, or one category's. 'small': what every site carries beside them. */
export type DrawnKind = 'page' | 'post' | 'more' | 'small';
export interface DrawnPage { path: string; name: string; kind: DrawnKind; /** its own title, when the menu calls it something else */ title?: string }

const SMALL: ReadonlyArray<readonly [string, string]> = [['/privacy/', 'Privacy'], ['/accessibility/', 'Accessibility'], ['/search/', 'Search'], ['/thanks/', 'Thank you'], ['/not-sent/', 'Message not sent']];
const fileOf = (path: string): string => (path === '/' ? 'index.html' : `${path.replace(/^\/|\/$/g, '')}/index.html`);
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const plain = (html: string): string => html.replace(/<span\b[\s\S]*?<\/span>/g, '').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_m, e: string) => ENTITY[e]).trim();

/** The menu as a page draws it: each link's address and words, a dropdown's under its own. */
function menuOf(home: string): Array<[string, string]> {
  const nav = /<nav class="primary"[^>]*>([\s\S]*?)<\/nav>/.exec(home)?.[1] || '';
  return [...nav.matchAll(/<a\b[^>]*?\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [plain(m[1]), plain(m[2])]);
}

/** Every page of a drawn site a visitor can open, once each: the pages in the menu's order and
 *  words, those off the menu, the updates (newest first), their other lists, then the small pages. */
export function drawnPages(files: FileMap, content: SnapshotContent, templateSlug?: string): DrawnPage[] {
  const out: DrawnPage[] = [], seen = new Set<string>();
  const add = (kind: DrawnKind, path: string, name: string, title = name) => {
    if (seen.has(path) || typeof files[fileOf(path)] !== 'string') return;
    seen.add(path); out.push({ path, name: name || title, kind, ...(title && title !== (name || title) ? { title } : {}) });
  };
  const v = siteVocab(content.settings?.industry, templateSlug), own = content.settings?.pages || [];
  const titles = new Map<string, string>([['/', 'Home'], [v.offeringPath, v.offeringLabel], ['/about/', 'About'], ['/faq/', 'FAQ'], ['/updates/', 'Updates'], ['/contact/', 'Contact'],
    ...own.map((p): [string, string] => [`/${p.slug}/`, p.title])]);
  for (const [href, label] of menuOf(String(files['index.html'] || ''))) if (titles.has(href)) add('page', href, label, titles.get(href));
  for (const [path, title] of titles) add('page', path, title);
  // builder item 623: the owner's own privacy page is drawn at /privacy/ too; it is listed once, at its own address
  for (const p of own) if (!p.access && (p.serves === 'privacy' || p.serves === 'accessibility')) seen.add(`/${p.serves}/`);
  const posts = [...(content.posts || [])].sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));
  for (const p of posts) add('post', `/updates/${p.slug}/`, p.title);
  const lists: Array<[string, string]> = [['/updates/', 'Updates'], ...categoriesWithPosts(content.posts || []).map((c): [string, string] => [categoryPath(c), `Updates: ${c.name}`])];
  for (const [path, name] of lists) {
    add('more', path, name);
    for (let n = 2; typeof files[fileOf(`${path}page/${n}/`)] === 'string'; n++) add('more', `${path}page/${n}/`, `${name}, page ${n}`);
  }
  for (const [path, name] of SMALL) add('small', path, name);
  // a page none of these rules knows is listed by its own title, never left out
  for (const k of Object.keys(files)) if (k.endsWith('/index.html')) add('small', `/${k.slice(0, -'index.html'.length)}`, plain(/<title>([\s\S]*?)<\/title>/.exec(String(files[k]))?.[1] || '').split(' — ')[0] || k.slice(0, -'/index.html'.length));
  return out;
}

const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const URL_RE = /url\(\s*(?:"[^"]*"|'[^']*'|&quot;[\s\S]*?&quot;|&#39;[\s\S]*?&#39;|[^)'"\s]*)\s*\)/g;
const noFetch = (s: string): string => s.replace(URL_RE, (m) => (/^url\(\s*(?:["']|&quot;|&#39;)?\s*(?:data:|#)/.test(m) ? m : `url(${DOT})`));
/** A page as the check reads it: its words, marks and descriptions, with nothing left to fetch. The
 *  site's scripts never run there, and a photo stands where it was, its own size, as a blank. */
function forReading(html: string): string {
  return noFetch(html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<link\b(?![^>]*rel="stylesheet")[^>]*>\n?/g, '').replace(/<source\b[^>]*>/g, '')
    .replace(/<(img|video|audio|iframe|embed)\b[^>]*>/g, (tag, name: string) => {
      const bare = tag.replace(/\s(?:src|srcset|poster|data-src)="[^"]*"/g, '');
      return name === 'img' ? bare.replace('<img', () => `<img src="${DOT}"`) : bare;
    }));
}

/** The pages from `from` on, in the list's order, as many as fit one answer (at least one), with
 *  where to go on from, and the stylesheet they share. */
export function readBatch(files: FileMap, pages: DrawnPage[], from: number, most = 1_500_000): { css: string; html: string[]; next: number | null } {
  const css = files[Object.keys(files).find((k) => k.startsWith('assets/') && k.endsWith('.css')) || ''];
  const html: string[] = [];
  let at = Number.isInteger(from) && from > 0 ? from : 0, size = 0;
  for (; at < pages.length; at++) {
    const page = forReading(String(files[fileOf(pages[at].path)]));
    if (html.length && size + page.length > most) break;
    html.push(page); size += page.length;
  }
  return { css: noFetch(String(css || '').replace(/@font-face\s*\{[^}]*\}/g, '')), html, next: at < pages.length ? at : null };
}
