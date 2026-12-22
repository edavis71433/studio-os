// ── Reading a stranger's page, once, from start to end (review 2 of Prospects, Dec 21 2026) ─────────
// The quick look (routes/prospects.ts) judged a page with patterns that began again at every "<": broken code that
// never closes a tag took time that grew with its square, and froze the server that answers everyone. This walks the
// page once: every step moves on, and a tag, script or comment that never closes ends the walk. Pure.
import { onSharedHost } from './prospect_keys.ts';

export interface PageRead {
  title: string | null;            // null: the page has no title
  words: string; links: number;    // what it shows with no script run
  metas: string[]; tags: string[]; // its <meta> tags; its <link> and <a> tags with an address
  scripts: string[]; framed: boolean;
  headRead: boolean;               // its head was read whole (or it has none, and its body began)
}
const TAG_MAX = 2000, SCRIPT_MAX = 20_000, WORDS_MAX = 20_000;
const HELD = new Set(['script', 'style', 'noscript', 'template', 'title', 'textarea']);   // read as text, up to their own end

export function readPage(html: string): PageRead {
  const low = html.replace(/[A-Z]+/g, (s) => s.toLowerCase());   // the same length, so one place is the same place in both
  const out: PageRead = { title: null, words: '', links: 0, metas: [], tags: [], scripts: [], framed: false, headRead: false };
  const said: string[] = []; let size = 0, inHead = false, scriptRoom = SCRIPT_MAX;
  const say = (s: string) => { if (!inHead && size < WORDS_MAX && s) { const x = s.slice(0, WORDS_MAX - size); said.push(x); size += x.length; } };
  for (let i = 0; i < html.length;) {
    const lt = low.indexOf('<', i);
    say(html.slice(i, lt < 0 ? undefined : lt));
    if (lt < 0) break;
    if (low.startsWith('<!--', lt)) { const e = low.indexOf('-->', lt + 4); if (e < 0) break; i = e + 3; continue; }
    const m = /^<(\/?)([a-z][a-z0-9]{0,15})(?![a-z0-9])/.exec(low.slice(lt, lt + 20));
    if (!m && !/^<[/!?a-z]/.test(low.slice(lt, lt + 2))) { say('<'); i = lt + 1; continue; }   // "2 < 3"
    const gt = low.indexOf('>', lt);
    if (gt < 0) break;
    i = gt + 1;
    said.push(' ');
    if (!m) continue;
    const name = m[2], tag = html.slice(lt, Math.min(gt + 1, lt + TAG_MAX));
    if (m[1]) { if (name === 'head') { inHead = false; out.headRead = true; } continue; }
    if (name === 'head') inHead = true;
    else if (name === 'body') { inHead = false; out.headRead = true; }
    else if (name === 'meta') out.metas.push(tag);
    else if (name === 'link') out.tags.push(tag);
    else if (name === 'a' && /\shref\s*=/i.test(tag)) { out.links++; out.tags.push(tag); }
    else if (name === 'frame' || name === 'iframe' || name === 'frameset') out.framed = true;
    if (!HELD.has(name)) continue;
    const end = low.indexOf(`</${name}`, i), held = html.slice(i, end < 0 ? undefined : end);
    if (name === 'title') { if (out.title === null) out.title = held.slice(0, 300).replace(/\s+/g, ' ').trim(); }
    else if (name === 'script' && scriptRoom > 0) { const s = held.slice(0, scriptRoom); scriptRoom -= s.length; out.scripts.push(s); }
    else if (name === 'noscript' && /viewport/i.test(held.slice(0, TAG_MAX))) out.metas.push(held.slice(0, TAG_MAX));
    if (end < 0) break;
    i = end;
  }
  out.words = said.join('').replace(/&#?\w{1,10};/g, ' ').replace(/\s+/g, ' ').trim();
  return out;
}

/** An attribute of a tag, or ''. Pure. */
export function attr(tag: string, name: string): string {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return (m ? m[1] ?? m[2] ?? m[3] ?? '' : '').replace(/&amp;/g, '&').trim();
}

const BY_DEVICE = /iphone|ipod|android|blackberry|mobi|user-?agent|screen\.width|innerwidth|matchmedia|touch/i;
const GOES = /location(?:\.href)?\s{0,9}(?:=|\.(?:replace|assign)\()\s{0,9}["']([^"'\s]{1,500})["']/i;

/** Where a front page that only forwards goes: a refresh, or a script on a page with nothing else on it. One that
 *  forwards only some devices is no forward. Pure. */
export function forwardsTo(p: PageRead, at: string): string {
  const tag = p.metas.find((m) => /http-equiv\s*=\s*["']?refresh/i.test(m)) || '';
  let to = /^\s*\d*(?:\.\d*)?\s*[;,]\s*url\s*=\s*["']?([^"']+)/i.exec(attr(tag, 'content'))?.[1] || '';
  if (!to && p.words.length < 100 && p.links < 2) for (const s of p.scripts) { const m = BY_DEVICE.test(s) ? null : GOES.exec(s); if (m) { to = m[1]; break; } }
  if (!to.trim()) return '';
  try { const u = new URL(to.trim(), at); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch { return ''; }
}

/** Is it set up for phones, as far as its code says? A page that names a phone version of its own, or sends phones to
 *  one, counts: a phone doesn't show the page we read. Pure. */
export function phoneReady(p: PageRead): boolean {
  return p.metas.some((m) => /viewport/i.test(m)) || p.scripts.some((s) => /viewport/i.test(s) && /meta/i.test(s))
    || p.tags.some((t) => /^<link/i.test(t) && /alternate/i.test(attr(t, 'rel')) && /max-(?:device-)?width|handheld/i.test(attr(t, 'media')))
    || p.tags.some((t) => { const h = attr(t, 'href'); return /^(?:https?:)?\/\/(?:m|mobile|mobi|wap)\./i.test(h) ? !onSharedHost(h.replace(/^\/\//, 'https://')) : /^\/?mobile(?:\/|\.html?|$)|mobile-?(?:site|version)/i.test(h); })
    || p.scripts.some((s) => BY_DEVICE.test(s) && GOES.test(s));
}

// Pages that answer "ok" and are not the business's own: a robot check, a host's notice, an empty server, an address for sale.
const STARTS = /^(?:just a (?:moment|second)|one moment|attention required|access (?:denied|to this)|please wait|checking your browser|robot challenge|(?:are|verify(?:ing)?|prove|confirm) (?:that )?you|security (?:check|verification)|verifying|human (?:check|verification)|ddos protection|please verify|index of \/|(?:error )?(?:40[13469]|429|50[0-4])\b|forbidden|not found|page not found|service unavailable|bad gateway|test page|iis\b|it works|captcha|challenge validation|request (?:rejected|blocked))/i;
const HAS = /bot (?:verification|check|detection)|client challenge|captcha|security checkpoint|not a robot|(?:account|website|web site|site|hosting|domain|domain name|page) (?:has been |has |is |was |temporarily )*(?:suspended|disabled|parked|expired|not published|not configured|unavailable)|(?:domain|web address|website address)(?: name)? (?:\S+ )?(?:is |may be |could be )?(?:for sale|available)|is (?:for sale|parked)\b|buy this domain|hugedomains|welcome to nginx|apache2? .{0,30}default page|test page for|default (?:web ?site|web|server|plesk|cpanel) page|web server.s default page|iis windows|site not (?:published|found|installed)/i;
/** Is this page somebody else's words in front of theirs? The title says so, or a page with little else on it does. Pure. */
export function notTheirs(p: PageRead): boolean {
  const t = p.title || '';
  return STARTS.test(t) || HAS.test(t) || (p.words.length < 600 && (HAS.test(p.words) || /^(?:it works!?$|just a moment|checking (?:your browser|if the site)|forbidden|access denied)/i.test(p.words)));
}

const COMPANY = new Set(['the', 'and', 'inc', 'llc', 'ltd', 'co', 'corp', 'company', 'pllc', 'llp', 'pc', 'of']);
const plain = (s: string) => ` ${s.normalize('NFKD').replace(/\p{M}|['\u2018\u2019]/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Does the page name this business, in words? "JoesDiner.com is for sale" doesn't. Pure. */
export function namesBusiness(p: PageRead, name: string): boolean {
  const w = plain(name).trim().split(' ').filter((x) => x && !COMPANY.has(x));
  if (!w.length || w.join('').length < 4) return false;
  const text = plain(`${p.title || ''} ${p.metas.filter((m) => /og:site_name|og:title/i.test(m)).map((m) => attr(m, 'content')).join(' ')} ${p.words}`.replace(/(?:[\w-]{1,63}\.){1,4}[a-z]{2,10}\b/gi, ' '))
    .split(' ').filter((x) => !COMPANY.has(x)).join(' ');
  return ` ${text} `.includes(` ${w.join(' ')} `);
}
