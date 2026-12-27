// ── Builder item 554: an outside tool the studio names for one site ─────────────
// Nothing from another company loads on a client's site by itself. Some businesses still need
// their own outside tool on the page: a salon's booking (Vagaro, Square, Booksy, GlossGenius),
// a restaurant's tables (Resy, Tock), a gym's class timetable, a donation box. The studio names
// a tool for one site (its name and the address its maker gives for showing it on a page), and
// an Outside tool section shows it there: a button first, and the tool itself only once the
// visitor presses it. Only the studio names them (routes/content.ts); an owner picks among them.
//
// ── Builder item 290: the short list, and videos ──
// Calendly, OpenTable and a Google map need no naming: an owner pastes the link and the section
// works (shortListTool). A YouTube or Vimeo link plays in the page the same way (playableVideo):
// the site's own picture first, the player only once the visitor presses it. One script does every
// press on a page (PRESS_JS), and the address to open rides on the link (data-open), so with
// scripts off, or when the frame can't load, the link still opens the video or the tool on its own site.
// Each address joins the site's own safety rule (frame-src, lib/site_csp.ts) only when a page
// uses it, and the privacy page names it (lib/legal_pages.ts).
//
// Pure: no I/O, no clock.
import type { FileMap } from './render_types.ts';
import { cutAt } from './cut_at.ts';

/** One tool the studio named for this site. */
export interface OutsideTool { id: string; name: string; url: string }
/** The most tools one site may name. */
export const MAX_TOOLS = 6;

const s = (x: unknown, n: number) => cutAt(String(x ?? '').replace(/\s+/g, ' ').trim(), n);
const slug = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);

/** A tool's address, made safe: https only, a real host name (no address in numbers, no
 *  user or password), at most 500 characters; null when it can't be one. */
export function toolUrl(raw: unknown): string | null {
  const v = s(raw, 500);
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[0-9.]+$/.test(host) || host.endsWith('.local') || host === 'localhost') return null;
  return u.href;
}

/** The stored list, made safe: each with a name and a good address, ids unique, at most six. */
export function normalizeTools(raw: unknown): OutsideTool[] {
  const out: OutsideTool[] = [];
  const ids = new Set<string>();
  for (const t of Array.isArray(raw) ? raw : []) {
    if (!t || typeof t !== 'object' || out.length >= MAX_TOOLS) continue;
    const name = s((t as { name?: unknown }).name, 40), url = toolUrl((t as { url?: unknown }).url);
    if (!name || !url) continue;
    let id = slug((t as { id?: unknown }).id) || slug(name) || 'tool';
    for (let n = 2; ids.has(id); n++) id = `${slug((t as { id?: unknown }).id) || slug(name) || 'tool'}-${n}`;
    ids.add(id);
    out.push({ id, name, url });
  }
  return out;
}

/** The origins the site's safety rule lets a page frame: one for each named tool. */
export function toolOrigins(tools: unknown): string[] {
  return [...new Set(normalizeTools(tools).map((t) => new URL(t.url).origin))].sort();
}

/** The button's words when the owner wrote none. */
export const openWords = (name: string) => `Open ${name}`;
/** The line under the button: what pressing it does, and whose rules apply. */
export const toolNote = (name: string) => `Pressing it shows ${name} here, from ${name}’s own website. ${name}’s own privacy policy applies to what you do in it.`;

// ── Item 290 · videos ──

/** A video that can play in the page. */
export interface PlayableVideo {
  /** which video it is: "youtube:aqz-KE-bpKQ", "vimeo:76979871" (an unlisted one's code after a slash) */
  key: string;
  name: 'YouTube' | 'Vimeo';
  /** the player's address: YouTube's no-cookie player, or Vimeo's told not to track */
  player: string;
  /** the video's own page, when the link given is a bare player's (from a company's code for a page) */
  page?: string;
  /** an upright video (a YouTube Short) */
  tall?: true;
}

/** As long as a link may be here: as long as browsers and other sites take (a map with several stops is a long
 *  one). One that reaches it may have been cut, and a link cut short leads nowhere, so it isn't opened in the page. */
const LONGEST = 2000;
const webUrl = (raw: unknown): URL | null => {
  const v = s(raw, LONGEST);
  if (v.length >= LONGEST) return null;
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port ? u : null; } catch { return null; }
};
/** "90", "90s" or "1m30s" in seconds; 0 for anything else, or past a day. */
const seconds = (raw: string | null): number => {
  const m = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,5})s?)?$/.exec(raw || '');
  const n = m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : 0;
  return n <= 86_400 ? n : 0;
};

/** The YouTube or Vimeo video a link goes to, or null: a playlist, a channel, a video held anywhere
 *  else or a file stays a link out to its own site. */
export function playableVideo(raw: unknown): PlayableVideo | null {
  const u = webUrl(raw);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(?:www|m|music)\./, ''), path = u.pathname.split('/').filter(Boolean), q = u.searchParams;
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const kind = host === 'youtu.be' ? 'share' : path[0] || '';
    const id = kind === 'share' ? path[0] : kind === 'watch' ? q.get('v') : ['embed', 'shorts', 'live', 'v'].includes(kind) ? path[1] : '';
    // eleven letters long too, and not a video: a playlist's player, and a channel's live one
    if (!id || !/^[\w-]{11}$/.test(id) || id === 'videoseries' || id === 'live_stream') return null;
    const from = seconds(q.get('t') || q.get('start') || (/^#t=(.+)$/.exec(u.hash) || [])[1] || null);
    return { key: `youtube:${id}`, name: 'YouTube', player: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0${from ? `&start=${from}` : ''}`,
      ...(kind === 'embed' || kind === 'v' ? { page: `https://www.youtube.com/watch?v=${id}${from ? `&t=${from}s` : ''}` } : {}), ...(kind === 'shorts' ? { tall: true as const } : {}) };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // vimeo.com/ID, /ID/CODE (unlisted), /channels/NAME/ID, /groups/NAME/videos/ID, /showcase/N/video/ID, player.vimeo.com/video/ID?h=CODE
    const m = /^\/(?:video\/|videos\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/|(?:album|showcase)\/\d+\/video\/|manage\/videos\/)?(\d{1,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(u.pathname);
    if (!m) return null;
    const code = m[2] || (/^[0-9a-f]{6,20}$/.exec(q.get('h') || '') || [])[0] || '', from = seconds((/^#t=(.+)$/.exec(u.hash) || [])[1] || null);
    const which = `${m[1]}${code ? `/${code}` : ''}`, at = from ? `#t=${from}s` : '';
    return { key: `vimeo:${which}`, name: 'Vimeo', player: `https://player.vimeo.com/video/${m[1]}?${code ? `h=${code}&` : ''}dnt=1&autoplay=1${at}`, ...(host === 'player.vimeo.com' ? { page: `https://vimeo.com/${which}${at}` } : {}) };
  }
  return null;
}

/** Whether anything being saved may hold such a video: the quick look before the file that brings its own
 *  picture in is loaded (lib/video_picture.ts). */
export const mayHoldVideo = (saving: unknown): boolean => /youtu|vimeo/i.test(JSON.stringify(saving ?? ''));

// ── Item 290 · the short list of tools ──

/** A tool any owner may add by pasting its link. */
export interface ShortListTool {
  name: string;
  /** opens the tool on its own site: with scripts off, or when it can't show in the page */
  link: string;
  /** what a press shows in the page; null when this link can only open on the tool's own site */
  open: string | null;
}

/** The heading and the button's words for each, when the owner wrote none: what a visitor wants, not whose tool it is. */
export const SHORT_LIST_WORDS: Record<string, { heading: string; button: string }> = {
  Calendly: { heading: 'Book a time', button: 'See open times' },
  OpenTable: { heading: 'Reserve a table', button: 'Find a table' },
  'Google Maps': { heading: 'Find us', button: 'Show the map' },
};

// Calendly's own screens for the person who runs the calendar: never a page a visitor can book on
const CALENDLY_OWN = new Set(['app', 'login', 'signup', 'event_types', 'users', 'organization', 'integrations', 'scheduled_events', 'admin', 'oauth', 'help', 'pricing', 'blog', 'legal']);
const OPENTABLE = /^(?:www\.)?opentable\.(com|co\.uk|ca|com\.au|com\.mx|de|es|ie|it|nl|jp|hk|sg|ae)$/;

/** A page here only ever links to https://, so an older http:// link goes there too, as a browser takes it today. */
const secure = (at: string) => at.replace(/^(?:http:)?\/\//i, 'https://');
/** The address in what an owner pasted: a link (its https:// put back when it was left off), or the one inside a
 *  company's own code for a page (YouTube's or Google's iframe, Calendly's data-url or the url its pop-up opens,
 *  OpenTable's script). Nobody else's script is read: what it holds is computer code, not a page (TikTok's,
 *  Instagram's, Wistia's). The editor's forms read a paste the same way (presence-edit.js pastedLink). */
export function pastedAddress(raw: unknown): string {
  const text = String(raw ?? '').slice(0, 4000).trim();
  if (!/<[a-z!]/i.test(text)) return s(/^(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be|vimeo\.com|calendly\.com|opentable\.[a-z.]{2,6})\//i.test(text) ? `https://${text}` : secure(text), LONGEST);
  const m = /\sdata-url\s*=\s*["']([^"']+)["']/i.exec(text) || /\burl\s*:\s*["'](https:\/\/calendly\.com\/[^"']+)["']/i.exec(text)
    || /<iframe\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i.exec(text)
    || /<script\b[^>]*?\ssrc\s*=\s*["']((?:https?:)?\/\/(?:www\.)?opentable\.[a-z.]{2,6}\/[^"']+)["']/i.exec(text);
  return m ? s(secure(m[1].replace(/&amp;/g, '&')), LONGEST) : '';
}

/** The tool on the short list a link belongs to, or null. */
export function shortListTool(raw: unknown): ShortListTool | null {
  const u = webUrl(raw);
  if (!u) return null;
  const host = u.hostname.toLowerCase(), path = u.pathname.split('/').filter(Boolean), q = u.searchParams;
  if (host === 'calendly.com' || host === 'www.calendly.com') {
    if (!path[0] || CALENDLY_OWN.has(path[0].toLowerCase())) return null;
    const at = `https://calendly.com${u.pathname}${u.search}`;
    return { name: 'Calendly', link: at, open: at };
  }
  const land = (OPENTABLE.exec(host) || [])[1];
  if (land) {
    const rid = (/^\d{1,9}$/.exec(q.get('rid') || q.get('restref') || '') || [])[0], at = `https://www.opentable.${land}`;
    // no restaurant number in the link: OpenTable shows that page only on its own site
    if (!rid) return path.length ? { name: 'OpenTable', link: at + u.pathname, open: null } : null;
    const lang = (/^[a-z]{2}-[a-z]{2}$/i.exec(q.get('lang') || '') || [])[0] || 'en-US';
    return { name: 'OpenTable', link: `${at}/restref/client/?rid=${rid}&restref=${rid}&lang=${lang}`,
      open: `${at}/widget/reservation/canvas?rid=${rid}&type=standard&theme=standard&overlay=false&domain=${land.replace('.', '')}&lang=${lang}&newtab=false` };
  }
  if (/^(?:www\.|maps\.)?google\.com$/.test(host) && /^\/maps\/embed\/?$/.test(u.pathname)) {
    // Google's own "Embed a map" code. It only shows inside a page, so the link opens the same spot on Google Maps
    const pb = q.get('pb') || '', lon = (/!2d(-?\d{1,3}(?:\.\d+)?)!/.exec(pb) || [])[1], lat = (/!3d(-?\d{1,2}(?:\.\d+)?)!/.exec(pb) || [])[1];
    const open = `https://www.google.com/maps/embed?pb=${encodeURIComponent(pb)}`;
    if (!/^!1m\d+!/.test(pb) || !lat || !lon || open.length >= LONGEST) return null;
    return { name: 'Google Maps', link: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`, open };
  }
  return null;
}

// ── What a site's safety rule allows ──

const PLAYERS = new Set(['https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://calendly.com']);
/** What the site's safety rule allows for an address a press on one of its pages opens: a tool the
 *  studio named for the site (`named`, their origins), or one on the built-in list; null for any other. */
export function frameSource(address: string, named: readonly string[]): string | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (named.includes(u.origin) || PLAYERS.has(u.origin) || (OPENTABLE.test(u.hostname) && !u.port)) return u.origin;
  return u.origin === 'https://www.google.com' && u.pathname === '/maps/embed' ? 'https://www.google.com/maps/' : null;   // its maps, nothing else of Google's
}

// ── The press ──

/** What a press on a cover or a tool's button does, on a published page. One copy a page, for every
 *  video and tool on it. The address rides on the link (data-open), never in here, so the site's
 *  script rule can name this by its hash. A press meant for a new tab (Ctrl, Command, Shift) is left
 *  alone. The link stays under the frame, as the way out when the frame can't load.
 *  A tool's frame may run its own scripts and forms and open its own windows, but never move the
 *  page. A video keeps its cover behind the player while that loads, cropped at the same spot (the
 *  photo's marked point), so the picture doesn't jump. Under a cover taller than the player (one the
 *  owner chose shows whole) the player is as tall as it was, with the video in its middle, where the
 *  press was: a shorter one could be off a phone's screen. A tall video keeps its own shape, 360 pixels wide at most, so under a
 *  big cover its player stands above the press, or runs past the foot of a phone: the page goes to it. One video plays at a time:
 *  a second press puts the first video's cover back (YouTube's own rule, and two would talk over each other). */
export const PRESS_JS = "(function(){var back;document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[data-open]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();"
  + "var n=a.dataset.from,u=a.dataset.open,t=/tall/.test(a.className),w=(a.getAttribute('aria-label')||'').replace(/^Watch[^:]*:? ?/,''),b=a.closest('.tool-box'),i=a.querySelector('img'),p=a.parentNode,h=a.cloneNode(true),f=document.createElement('iframe'),s=function(k,v){f.setAttribute(k,v)};s('referrerpolicy','strict-origin-when-cross-origin');f.src=u;"
  + "if(b){f.className='tool-frame';s('title',n);s('sandbox','allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');s('allow','payment');b.insertBefore(f,b.firstChild);b.classList.add('tool-on');a.textContent='Not showing? Open '+n+' in a new tab'}"
  + "else{if(back)back();f.className=a.className.replace('v-link','vid-frame');if(i&&i.height*16>i.width*9&&!t)f.style.aspectRatio=i.width+'/'+i.height;s('title',n+' video'+(w?': '+w:''));s('allow','autoplay; encrypted-media; picture-in-picture');s('allowfullscreen','');if(i&&i.currentSrc)f.style.background='#000 url(\"'+i.currentSrc+'\") '+getComputedStyle(i).objectPosition+'/cover';p.replaceChild(f,a);p.appendChild(a);a.textContent='Not playing? Watch it on '+n;back=function(){p.replaceChild(h,f);p.removeChild(a)}}"
  + "a.className='way-out';delete a.dataset.open;a.removeAttribute('aria-label');f.focus({preventScroll:true});if(t)f.scrollIntoView({block:'nearest'})})})();";

/** The press's script on every page that has a video or a tool to open in place, once. */
export function injectPress(files: FileMap): FileMap {
  const out: FileMap = {};
  for (const [path, contents] of Object.entries(files)) {
    out[path] = typeof contents === 'string' && path.endsWith('.html') && contents.includes(' data-open="') && contents.includes('</body>')
      ? contents.replace('</body>', () => `<script>${PRESS_JS}</script></body>`) : contents;
  }
  return out;
}
