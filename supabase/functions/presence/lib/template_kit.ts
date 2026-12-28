// ── The eight built-in templates, drawn once (builder list item 103) ──────────
// Every built-in template is this one drawing with its own look. This file holds the
// page shell (head, header, menu, footer), the home page's section order, every page
// the site carries, the helpers (photos, hours, contact lines, JSON-LD) and the site
// files (sitemap, feed, robots, forwards). A template's own file holds only what makes
// it itself: its stylesheet, its first-paint rules, its favicon, its post cover frame,
// and the few named choices in TemplateLook below. So a change to how sites draw is
// made here, once, and every template has it. Before item 103 each template carried
// its own copy of all of this, and the copies had started to drift.
//
// The same laws as ever: snapshot in, FileMap out; no network, no clock (snapshot
// timestamps only), no randomness, no JavaScript beyond the first-party search, the
// tag filter and the Open now line. Every interpolation is escaped, markdown goes
// through the sanitizer, links through safeHref. The site's kind of business picks
// the words, paths and schema.org types (lib/industry_vocab.ts).
import { siteZone, barEnd } from './content_window.ts';   // builder items 851, 735, 1007
import { todayIn } from './special_dates.ts';
import { withinLimits } from './site_limits.ts';   // builder item 527: lists drawn to their limits
import { esc, attr, safeHref, renderMarkdown, SHORT_FROM } from './markdown.ts';
import { siteLink } from './section_links.ts';
// review Dec 13 (report 11 #6): the booking and ordering buttons may go to a page of this site ("/book-a-visit/"), as a
// section's buttons may (item 225); everything else is still safeHref's call
const linkHref = (u: string): string | null => safeHref(u) ?? siteLink(u);
import { normalizeSnapshotContent } from './render_types.ts';
import { vocabFor, beingUpdated, type IndustryVocab } from './industry_vocab.ts';
import { fitHeadline, headFace, nameWidth, LONG_HEADLINE, type HeadFace } from './head_fit.ts';
import { SOCIAL_LABELS, renderSiteBlocks, reviewsSchema, plainPrice, cellWords, BLOCK_JS, type RenderedBlock } from './site_blocks.ts';
import { renderNavList, NAV_DROPDOWN_CSS } from './site_nav.ts';
import { seoHead } from './seo_emit.ts';
import { closedWords } from './closed_words.ts';
import { privacyBody, accessibilityBody, legalFooterLinks, notSentInner } from './legal_pages.ts';
import { searchBoxHtml, searchPageBody, searchClientScript, searchIndexJson, normalizeTags } from './search_index.ts';
import { postListBody, postPageBody, postLd, postCategories, categoryPath, postPageCount, postListPath, POST_CSS, type PostDraw } from './post_render.ts';
import { contactPlace, footerPlace, ldPlaces, ldTimes, PLACE_CSS } from './place_render.ts';
import { townLine } from './second_location.ts';
import { shellCss, shellCritical, shellNoscript, MENU_JS, MENU_BREAK, FOLD_ALWAYS, menuButtonHtml, callButtonHtml, menuCallHtml, onceStyles, HERO_LIGHT_CSS, LONG_NAME_CSS, stackAt, stackCss } from './site_shell.ts';
import { dialable, dialNumber, fmtTime, hoursWords, isAllDay } from './phone_bar.ts';
import { isNewOpening, openingCss, PANEL_LEFT_CSS, type OpeningKind } from './template_openings.ts';
import { HERO_CARD_CSS, TODAY_JS } from './hero_cards.ts';
import { shareCard, CARD_W, CARD_H, SHARE_CARD_VERSION } from './share_card.ts';
import { BOOKING_FILES } from './site_send.ts';
import { normHex } from './brand_kit.ts';
import { isHealthPractice, HEALTH_LINE, CALL_BACK_ID, CALL_TIMES, withoutTreatmentNames } from './health_practice.ts';   // builder item 555
import { forwardLine, orderForwards } from './redirect_import.ts';   // builder item 524: "?" forwards and folder rules
import { drawnFooterLinks, sitePaths, privacyAway, publishYear, footerLinksHtml, withOwnWords, YEAR_JS, type FooterLink } from './footer_words.ts';   // builder items 529 and 838

/** The site's script file: the phone menu (lib/site_shell.ts), the gallery and carousel (lib/site_blocks.ts), and the
 *  copyright year kept current (builder item 838, lib/footer_words.ts). */
export const SITE_JS = `${MENU_JS}\n${BLOCK_JS}\n${YEAR_JS}`;
export const SITE_JS_PATH = `/assets/site-${fnv(SITE_JS)}.js`;
import type { PostCategory } from './blog.ts';
import type { FileMap, HolidayException, HoursDay, LocationContent, MediaRef, RenderFn, Snapshot, SnapshotContent, SiteConfig, SiteBlock } from './render_types.ts';
import { capAtTwice, photoSteps, veiledSizes } from './photo_files.ts';
import { companionKind } from './page_access.ts';   // builder item 618

type Offering = SnapshotContent['offerings'][number];

/** What makes a template itself. Everything not named here is drawn the same for all eight. */
export interface TemplateLook {
  /** The template's stylesheet: its own rules, with BLOCK_CSS and SEARCH_CSS inside it. */
  css: string;
  /** The first-paint rules every page carries in its head. */
  critical: string;
  /** The favicon around the business name's first letter (already escaped). */
  favicon: (letter: string) => string;
  /** The frame around an update's cover photo. */
  postFrame: string;
  /** How offerings draw: cards (the default), name-and-price lines with a dotted leader
   *  (Atelier), or a printed menu (Restaurant Classic). */
  offerings?: 'cards' | 'lines' | 'menu';
  /** Harbor: the welcome text sits beside an "At a glance" panel, the strip under it lists
   *  the email too, and each simple page's heading band holds its own inner wrap. */
  hero?: 'stacked' | 'panel';
  /** The words a template says its own way. */
  words?: Partial<Words>;
  /** Restaurant Classic: always a restaurant, whatever kind of business the site says. */
  vocab?: IndustryVocab;
  /** Restaurant Classic's own older choices, kept so its sites draw exactly as before. */
  classic?: Classic;
  /** Builder item 470: how the template sets its header's row, for where it stops fitting. */
  header?: HeaderRow;
}

/** Builder item 470: a template's header row, measured in a browser with its own fonts (Dec 6 2026,
 *  the eight samples): a menu link's px per letter, and per link its padding and the gap after it;
 *  the business name's px per letter (0 where the name has a row of its own, as on Editorial); the
 *  page's widest content and its side padding. */
export interface HeaderRow { link: number; pad: number; name: number; max: number; edge: number }
const HEADER_ROW: HeaderRow = { link: 9.6, pad: 30, name: 10.6, max: 1080, edge: 24 };
/** Builder item 470: the width at and under which a site's menu folds: where its header row, the
 *  name (or logo), every link and the search box's round button, needs more room than the page
 *  gives it. Worked out from letters, not drawn, so it allows 4% for another font; the site's
 *  script raises it on the visitor's screen if the row still doesn't fit (lib/site_shell.ts
 *  MENU_JS). Never under a phone's width; FOLD_ALWAYS for a row too long for the widest page. Pure. */
export function foldWidth(row: HeaderRow | undefined, labels: string[], o: { name?: string; logo?: number; search?: boolean; column?: boolean; scale?: number; button?: string } = {}): number {
  const r = row || HEADER_ROW;
  const k = 1.04 * (o.scale && o.scale > 0 ? o.scale : 1);
  const links = labels.reduce((w, l) => w + [...l].length * r.link * k + r.pad, 0);
  const named = !o.column && (r.name > 0 || !!o.logo) ? (o.logo ? o.logo + 12 : 0) + (o.name ? [...o.name].length * r.name * k : 0) : 0;
  // builder item 476: the 'button' header style ends the row with the main button (its words, 18px each side, 4px apart)
  const button = o.button ? [...o.button].length * r.link * k + 40 : 0;
  const content = (named ? named + 16 : 0) + links + button + (o.search && !o.column ? 16 + 42 : 0);
  const need = Math.ceil(content + 2 * r.edge + 12);
  return need > r.max ? FOLD_ALWAYS : Math.max(MENU_BREAK, need);
}

/** Restaurant Classic was the first template; these are the places it still differs. */
export interface Classic {
  /** The welcome section shows no service-area line above the name, and no Contact us
   *  button beside the booking or ordering one. */
  plainWelcome: true;
  /** The welcome photo's sizes hint. */
  heroPhotoSizes: string;
  /** The contact form styles its fields inline, with a line break after each label. */
  inlineForm: true;
  /** The business JSON-LD names acceptsReservations and leaves out areaServed. */
  reservations: true;
  /** Site files: robots.txt asks no page to be skipped, a _headers file of its own, no
   *  meta-refresh page for a forward, sitemap lines indented, and this letter on the
   *  favicon of a site with no name yet. */
  files: { headers: string; initial: string };
}

/** The words a template can say its own way, with Business Classic's as the default. */
export interface Words {
  /** The home page's reviews heading. */
  reviews: string;
  /** About page: the heading over the service area. */
  where: string;
  /** Contact page: the first card's heading. */
  reach: string;
  /** Contact page: its description for search engines. */
  contactDescription: (name: string) => string;
  /** The offerings page's description for search engines. */
  offeringsDescription: (label: string, name: string) => string;
  /** The button to the offerings page when there is no booking or ordering link. */
  seeOfferings: (label: string) => string;
}
const WORDS: Words = {
  reviews: 'What customers say',
  where: 'Where we work',
  reach: 'Reach us',
  contactDescription: (name) => `Address, phone, and hours for ${name}.`,
  offeringsDescription: (label, name) => `${label} from ${name}.`,
  seeOfferings: (label) => `See our ${label.toLowerCase()}`,
};

// ═════════ helpers ═════════

const loc0 = (c: SnapshotContent): LocationContent | null => c.locations?.[0] ?? null;
/** Builder list item 334: the business goes to its customers, so no street address and no
 *  directions are drawn; the areas it serves (identity.service_area) stand where they were. */
const goesOut = (c: SnapshotContent): boolean => loc0(c)?.goes_to_customers === true;
/** "We come to you" and the areas served, as one block of lines ('' when there's nothing to say). */
function areaBlock(c: SnapshotContent, heading: string): string {
  const area = (c.identity.service_area || '').trim();
  return goesOut(c) && area ? `<p class="area"${pr('identity.service_area')}><strong>${esc(heading)}</strong><br>${esc(area)}</p>` : '';
}
/** Region marker (reconciliation R3): a stable attribute tying a drawn region to the content
 *  it shows, so the builder can outline it. Deterministic and invisible. */
const pr = (region: string): string => ` data-pr="${attr(region)}"`;
/** Entity region marker: kind + row id, e.g. data-pr="offering" data-pr-id="…". */
const prE = (kind: string, id: string): string => ` data-pr="${attr(kind)}" data-pr-id="${attr(id)}"`;

/** Category names in the site's chosen order, then in the order they first appear. */
function orderedCats(c: SnapshotContent): string[] {
  const encounter: string[] = [];
  for (const o of bySort(c.offerings)) if (!encounter.includes(o.category)) encounter.push(o.category);
  const chosen = (c.settings?.category_order || []).filter((x) => encounter.includes(x));
  return [...chosen, ...encounter.filter((x) => !chosen.includes(x))];
}

/** A deterministic content hash (fnv1a-64) for the stylesheet's file name. */
export function fnv(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0xcbf29ce4;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = (h1 ^ c) >>> 0; h1 = (h1 * 0x01000193) >>> 0;
    h2 = (h2 ^ ((c << 1) + 1)) >>> 0; h2 = (h2 * 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

const DAY_LABEL: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// builder item 740: a tie keeps the order the list was read in, which the serializer reads as the editor does
// (order, then created, then id); an id order here drew two services tied at 0 the other way round from the editor
const bySort = <T extends { sort_order?: number; id?: string }>(arr: T[]): T[] =>
  [...arr].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

// AVIF variants sit beside WebP at the same widths (self-hosted; the path differs
// only by extension — see serializer.variantPath), so derive the AVIF srcset here.
const avifOf = (webpPath: string): string => webpPath.replace(/\.webp$/, '.avif');
/** The welcome photo behind the words fills a box at least 60% of a phone's height (more with a
 *  card on it), so a landscape photo is drawn wider than the screen. Say how wide, or a phone takes a
 *  file too small to be sharp there (Nov 30 speed test): 130vw per unit of width over height is that
 *  60% on a phone about 2.16 times as tall as it is wide. Pure. */
export function coverSizes(m: MediaRef | null | undefined): string {
  const ar = m?.width && m?.height ? m.width / m.height : 0;
  const phone = Math.round(130 * ar);
  return phone > 100 ? `(max-width:640px) ${phone}vw, 100vw` : '100vw';
}
function img(m: MediaRef | null | undefined, sizes: string, lazy = true, cls = '', focal = false): string {
  if (!m || !m.variants) return '';
  // item 293: the welcome photo is cropped to a shape, so the focal point the owner set keeps its place
  const fx = Number(m.focal?.x), fy = Number(m.focal?.y);
  const pos = focal && m.focal && Number.isFinite(fx) && Number.isFinite(fy) ? ` style="object-position:${Math.min(100, Math.max(0, fx))}% ${Math.min(100, Math.max(0, fy))}%"` : '';
  const v = m.variants;
  const order = photoSteps(v, m.width);   // review Dec 13, 02 #6: each file at the width it really is
  const srcset = order.map(([k, w]) => `${attr(v[k])} ${w}w`).join(', ');
  const src = v.w800 || v.w400 || Object.values(v)[0];
  if (!src) return '';
  const dims = m.width && m.height ? ` width="${m.width}" height="${m.height}"` : '';
  const imgTag = `<img src="${attr(src)}"${srcset ? ` srcset="${srcset}" sizes="${attr(sizes)}"` : ''} alt="${attr(m.alt)}"${dims}${lazy ? ' loading="lazy" decoding="async"' : ' fetchpriority="high"'}${cls ? ` class="${cls}"` : ''}${pos}>`;
  if (!srcset) return imgTag;   // single variant: nothing to choose between formats
  // <picture>: AVIF first (browser picks the first it supports), WebP next, the
  // <img> is the ultimate fallback. Self-hosted variants only — zero external origins.
  const avifSrcset = order.map(([k, w]) => `${attr(avifOf(v[k]))} ${w}w`).join(', ');
  // the Nov 30 speed test: a phone at three pixels a point is sent photos for two (the <img>'s own
  // list is read only by a browser that shows neither format, so it stays as it was)
  const sz = ` sizes="${attr(capAtTwice(sizes))}"`;
  return `<picture><source type="image/avif" srcset="${avifSrcset}"${sz}><source type="image/webp" srcset="${srcset}"${sz}>${imgTag}</picture>`;
}

// The tiny static Open now script: it reads a JSON data island in the browser (the
// renderer itself never touches a clock). Under 2 KB. Item 446: it reads yesterday's hours
// as well as today's, each day's special date first, so a bar open Friday 6pm to 2am is open
// at 1am Saturday, and Saturday's own late hours never open a place at 1am that was shut on
// Friday. Item 469: closed, it says when the business next opens, from the coming week's hours
// and special dates ("Closed now · Opens tomorrow at 9am"). Exported for the hours test
// (special_dates_432_test.mjs); the string starts on its own line, as SPECIAL_JS's does, so no
// quoted word sits on the export line.
export const OPEN_NOW_JS =
  `(function(){var el=document.getElementById('open-now'),d=document.getElementById('hours-data');if(!el||!d)return;try{var cfg=JSON.parse(d.textContent);if(!cfg.days||!Object.keys(cfg.days).length)return;var now=new Date(new Date().toLocaleString('en-US',{timeZone:cfg.tz})),ds=['sun','mon','tue','wed','thu','fri','sat'],p=function(n){return String(n).padStart(2,'0')},m=now.getHours()*60+now.getMinutes(),open=false,next='',day=function(k){var t=new Date(now.getFullYear(),now.getMonth(),now.getDate()+k,12),h=(cfg.ex||{})[t.getFullYear()+'-'+p(t.getMonth()+1)+'-'+p(t.getDate())]||cfg.days[ds[t.getDay()]];return[t,h&&!h.closed?h.iv:[]]};[0,-1].forEach(function(k){day(k)[1].forEach(function(v){var a=v[0],b=v[1],at=m-k*1440;if(b<=a)b+=1440;if(at>=a&&at<b)open=true})});for(var k=0;!open&&!next&&k<8;k++){var o=day(k),s=o[1].map(function(v){return v[0]}).filter(function(a){return k||a>m}).sort(function(x,y){return x-y})[0];if(s!=null){var h=Math.floor(s/60),n=s%60;next=' \\u00b7 Opens '+(k?(k<2?'tomorrow':['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][o[0].getDay()])+' ':'')+'at '+((h+11)%12+1)+(n?':'+p(n):'')+(h<12?'am':'pm')}}var tr=document.querySelector('table.hours tr[data-day="'+ds[now.getDay()]+'"]');if(tr)tr.setAttribute('data-today','');el.textContent=(open?'Open now':'Closed now')+next;el.className='open-now '+(open?'yes':'no')}catch(e){el.textContent=''}})();`;

function hoursData(c: SnapshotContent): string {
  const loc = loc0(c)!;
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  // midnight to 11:59 PM is the whole day here too: at 11:59 the line said "Closed now", over "Open 24 hours"
  const spans = (iv: Array<{ open: string; close: string }> | null | undefined) => (iv || []).map((i) => (isAllDay(i) ? [0, 1440] : [toMin(i.open), toMin(i.close)]));
  const days: Record<string, { closed: boolean; iv: number[][] }> = {};
  // builder item 472: open 24 hours is open all of every day (a closed special date still closes one)
  if (loc.hours_mode === 'always') for (const k of ORDER) days[k] = { closed: false, iv: [[0, 1440]] };
  else for (const d of loc.hours) days[d.day] = { closed: !!d.closed, iv: spans(d.intervals) };
  const ex: Record<string, { closed: boolean; iv: number[][] }> = {};
  for (const e of loc.holiday_exceptions || []) ex[e.date] = { closed: !!e.closed, iv: spans(e.intervals) };
  return JSON.stringify({ tz: loc.timezone, days, ex });
}

// Item 303: a holiday's date in words, the way posts and events print theirs: "Thu Nov 26".
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime()) || d.getUTCMonth() !== Number(m[2]) - 1) return String(ymd);
  return `${DAYS_SHORT[d.getUTCDay()]} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function hoursTable(c: SnapshotContent, caption: string): string {
  const loc = loc0(c)!;
  const byDay = new Map(loc.hours.map((d) => [d.day, d]));
  const rows = ORDER.map((k) => {
    const d = byDay.get(k) as HoursDay | undefined;
    const val = !d || d.closed ? 'Closed' : hoursWords(d.intervals);   // builder item 867: midnight to midnight is "Open 24 hours"
    return `<tr data-day="${k}"><th scope="row">${DAY_LABEL[k]}</th><td>${esc(val)}</td></tr>`;
  }).join('');
  // Item 432: each special date still to come (lib/special_dates.ts left out the ones gone by), the
  // date and its hours first and the owner's note on its own line; SPECIAL_JS takes one away once it's over
  const special = (loc.holiday_exceptions || []).map((e: HolidayException) => {
    const val = e.closed ? 'Closed' : hoursWords(e.intervals);
    return `<li><time datetime="${attr(e.date)}">${esc(dayDate(e.date))}</time>: ${esc(val)}${e.label ? `<br>${esc(e.label)}` : ''}</li>`;
  }).join('');
  // builder item 472: by appointment, or open 24 hours, the week is one line in place of the table
  const phone = (loc.phone || c.identity.phone || '').trim();
  const dial = dialNumber(phone);   // review Dec 13, 02 #5: the one rule for every Call link (lib/phone_bar.ts)
  const call = /\d/.test(phone) ? ` Call ${dial ? `<a href="tel:${attr(dial)}">${esc(phone)}</a>` : esc(phone)} to book.` : '';
  const table = loc.hours_mode === 'appointment' ? `<div class="hours hours-line"${pr('location.hours')}><p><strong>${esc(caption)}</strong></p><p>By appointment.${call}</p></div>`
    : loc.hours_mode === 'always' ? `<div class="hours hours-line"${pr('location.hours')}><p><strong>${esc(caption)}</strong></p><p>Open 24 hours, every day.</p></div>`
    : `<table class="hours"${pr('location.hours')}><caption>${esc(caption)}</caption><tbody>${rows}</tbody></table>`;
  return table +
    (special ? `<div class="holiday" data-tz="${attr(loc.timezone || 'America/Los_Angeles')}"><strong>Special hours</strong><ul role="list">${special}</ul></div>` : '');
}
// Item 432: a special date on a page published before it was over goes away once the day is over in
// the business's own time zone, and the list goes with its last date. Kept small, since every page
// that shows the list carries it (lib/page_weight.ts): 'sv' writes a day as 2026-11-26, the way each
// date's <time datetime> holds it, and a date still to come counts itself in k. It opens like the
// renderer's other scripts, "(function(){", which render_test.mjs's hostile-words check knows as ours.
// (The string starts on its own line: `supabase functions serve` reads a quoted '.holiday' on an
// export line as a file to load; tests/workflows/isolation_scope_test.mjs holds that.)
export const SPECIAL_JS =
  `(function(){try{document.querySelectorAll('.holiday').forEach(b=>{let t=new Date().toLocaleDateString('sv',{timeZone:b.dataset.tz}),k=0;b.querySelectorAll('time').forEach(e=>e.parentNode.hidden=e.dateTime<t||!++k);b.hidden=!k})}catch(e){}})()`;

/** The words of a link or button that is a row of its own (site_shell.ts): a long email or name in it may wrap where cellWords
 *  says, so it never runs off a small phone (builder item 968), and the span keeps the words one line of text. */
const rowWords = (t: string): string => { const w = cellWords(t, esc); return w === esc(t) ? w : `<span>${w}</span>`; };
function contactBits(c: SnapshotContent): { addr: string; tel: string; mail: string } {
  const l = loc0(c); const i = c.identity;
  const addr = l && !goesOut(c) ? [l.address_line1, l.address_line2, townLine(l)].filter(Boolean).map(esc).join('<br>') : '';
  const phone = (l?.phone || i.phone || '').trim();
  const dial = dialNumber(phone);   // review Dec 13, 02 #5: the number as typed, dialling the first number in it
  const tel = dial ? `<a href="tel:${attr(dial)}">${esc(phone)}</a>` : phone ? esc(phone) : '';
  const mail = i.email ? `<a href="mailto:${attr(i.email)}">${rowWords(i.email)}</a>` : '';
  return { addr, tel, mail };
}

/** Builder item 472: whether the site has hours to say "Open now" about: a week with an open day, or
 *  open 24 hours; never by appointment. Pure. */
export const hasOpenHours = (c: SnapshotContent): boolean => {
  const l = loc0(c);
  if (!l || l.hours_mode === 'appointment') return false;
  return l.hours_mode === 'always' || (l.hours || []).some((d) => !d.closed && (d.intervals || []).length > 0);
};

/** The place the page's script writes "Open now" or "Closed now" into. A business that is closed for now has the
 *  words there from the start and no id, so the script leaves them alone: the banner over it said "temporarily
 *  closed" while the line said "Open now", by the week's hours (builder item 1251). Pure. */
const openNowSpan = (c: SnapshotContent): string => closedWords(loc0(c)) ? '<span class="open-now no">Temporarily closed</span>'
  : '<span id="open-now" class="open-now" aria-live="polite"></span>';

/** Builder item 469: a trade's emergency line for the strip beside Open now ("Burst pipe? Call
 *  (818) 555-0199, day or night"), each phone number in it a tap to call; '' when there's none. Pure. */
export function emergencyLine(c: SnapshotContent): string {
  const t = String(c.identity.emergency_line || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  let out = '', at = 0;
  for (const m of t.matchAll(/(?<!\b24\/)\+?\(?\d[\d\s().-]{5,}\d/g)) {   // "24/7 818-555-0142": the 7 is not the number's
    const dial = dialNumber(m[0]);
    if (!dial) continue;
    out += esc(t.slice(at, m.index)) + `<a href="tel:${attr(dial)}">${esc(m[0])}</a>`;
    at = m.index! + m[0].length;
  }
  return `<span class="em-line">${out}${esc(t.slice(at))}</span>`;
}

function mapsHref(c: SnapshotContent): string | null {
  // builder item 772 (review Dec 13, 25 #14): no street, no directions; a site made with only its town had a
  // "Get directions" link to a search for the business name and a comma
  const l = loc0(c); if (!l || goesOut(c) || !String(l.address_line1 || '').trim()) return null;
  const q = encodeURIComponent(`${c.identity.business_name}, ${l.address_line1}, ${l.city}, ${l.region} ${l.postal_code}`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

// ═════════ JSON-LD (industry-correct: the business's own schema.org type) ═════════

/** Item 379: the town a default title and the share card name ("Burbank, CA"), from the main location. */
export const townOf = (c: SnapshotContent): string => { const l = loc0(c); return l?.city ? [l.city, l.region].filter(Boolean).join(', ') : ''; };

/** Item 383: the business's map point, from the owner's own Google Maps link (on the site's links
 *  or a Map section): the place's pin, or the middle of a place page's map. A business that goes to
 *  its customers gives none, as its base may be a home. Pure. */
export function mapPoint(c: SnapshotContent): { '@type': 'GeoCoordinates'; latitude: number; longitude: number } | undefined {
  if (!loc0(c) || goesOut(c)) return undefined;
  const maps = (c.settings?.blocks || []).filter((b) => b.type === 'map').map((b) => String((b as { directions_url?: string }).directions_url || ''));
  for (const u of [String(c.identity.social?.google_maps || ''), ...maps]) {
    if (!/^https:\/\/(?:www\.)?google\.[a-z.]{2,6}\/maps\//i.test(u)) continue;
    const m = /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/.exec(u) || (/\/maps\/place\//.test(u) ? /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/.exec(u) : null);
    if (!m) continue;
    const lat = Number(m[1]), lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)) return { '@type': 'GeoCoordinates', latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6 };
  }
  return undefined;
}

/** Item 383: the range of the prices the site lists ("$45-$120"), from prices written with a
 *  currency sign, all in one currency. None listed, none told. Pure. */
export function priceRange(c: SnapshotContent): string | undefined {
  const found: Array<{ sign: string; n: number; t: string }> = [];
  for (const o of c.offerings || []) {
    const m = /([$£€])\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/.exec(String(o.price_text || ''));
    if (m) found.push({ sign: m[1], n: Number((m[2] + (m[3] || '')).replace(/,/g, '')), t: m[2] + (m[3] || '') });
  }
  if (!found.length || found.some((f) => f.sign !== found[0].sign)) return undefined;
  found.sort((a, b) => a.n - b.n);
  const lo = found[0], hi = found[found.length - 1];
  return lo.n === hi.n ? `${lo.sign}${lo.t}` : `${lo.sign}${lo.t}-${hi.sign}${hi.t}`;
}

/** Builder item 584: the places a business serves, as Google wants them: "Serving Burbank, CA" (the words the
 *  opening's small line says) is "Burbank, CA". Pure. */
export function areaServedOf(area: unknown): string {
  return String(area ?? '').replace(/\s+/g, ' ').trim().replace(/^(?:proudly\s+)?(?:serving|we\s+serve|we\s+work\s+in|covering)\s+(?:the\s+)?/i, '').trim();
}
function ldBusiness(c: SnapshotContent, site: SiteConfig, v: IndustryVocab, reservations: boolean, picture = ''): object {
  const l = loc0(c);   // may be null on a brand-new/empty draft — must not crash the render
  // builder item 472: open 24 hours is every day from 00:00 to 23:59, as Google reads it; by appointment, no hours
  const spec = l?.hours_mode === 'always' ? ORDER.map((k) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: DAY_LABEL[k], opens: '00:00', closes: '23:59' }))
    : l?.hours_mode === 'appointment' ? []
    : (l?.hours || []).filter((d) => !d.closed && d.intervals?.length).flatMap((d) =>
      d.intervals.map((i) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: DAY_LABEL[d.day], ...ldTimes(i) })));
  // item 447: one entry for each opening of a special date (9 to 12 and 2 to 5 is two), so Google
  // doesn't read the first as the whole day; a date closed, or with no time left, is 00:00 to 00:00
  const special = (l?.holiday_exceptions || []).flatMap((e) => e.closed || !(e.intervals || []).length
    ? [{ '@type': 'OpeningHoursSpecification', validFrom: e.date, validThrough: e.date, opens: '00:00', closes: '00:00' }]
    : (e.intervals || []).map((i) => ({ '@type': 'OpeningHoursSpecification', validFrom: e.date, validThrough: e.date, ...ldTimes(i) })));
  return {
    '@context': 'https://schema.org', '@type': v.schemaType,
    name: c.identity.business_name, description: c.identity.short_description || c.identity.description, url: site.baseUrl,
    image: picture ? site.baseUrl + picture : undefined,   // item 383: the site's own photo (or logo), never the plain card
    telephone: l?.phone || c.identity.phone || undefined, email: c.identity.email || undefined,
    // item 334: a business that goes to its customers shows no street; its town and state, when kept, still place it
    address: l && !goesOut(c) ? { '@type': 'PostalAddress', streetAddress: [l.address_line1, l.address_line2].filter(Boolean).join(', '), addressLocality: l.city, addressRegion: l.region, postalCode: l.postal_code, addressCountry: l.country }
      : l && (l.city || l.region) ? { '@type': 'PostalAddress', addressLocality: l.city || undefined, addressRegion: l.region || undefined, addressCountry: l.country } : undefined,
    geo: mapPoint(c),
    priceRange: priceRange(c),
    openingHoursSpecification: spec, specialOpeningHoursSpecification: special.length ? special : undefined,
    areaServed: reservations ? undefined : areaServedOf(c.identity.service_area) || undefined,   // builder item 584: the places alone
    menu: v.isMenu ? `${site.baseUrl}${v.offeringPath}` : undefined,
    acceptsReservations: reservations ? (String(c.identity.booking_url || '').startsWith('/') ? site.baseUrl + c.identity.booking_url : c.identity.booking_url || undefined) : undefined,   // a page of the site, whole
    sameAs: Object.values(c.identity.social || {}).filter(Boolean),
  };
}

/** Item 447: an offering's Offer for Google, only when its price words are one plain price. */
const offerOf = (t?: string | null): object | undefined => { const p = plainPrice(t); return p ? { '@type': 'Offer', ...p } : undefined; };

/** Offerings schema: Menu family for food; ItemList of the industry's item type otherwise. */
function ldOfferings(c: SnapshotContent, site: SiteConfig, v: IndustryVocab): object {
  if (v.isMenu) {
    return {
      '@context': 'https://schema.org', '@type': 'Menu', name: `${c.identity.business_name} Menu`, url: `${site.baseUrl}${v.offeringPath}`,
      hasMenuSection: orderedCats(c).map((cat) => ({
        '@type': 'MenuSection', name: cat,
        hasMenuItem: bySort(c.offerings).filter((o) => o.category === cat).map((o) => ({ '@type': 'MenuItem', name: o.name, description: o.description || undefined, offers: offerOf(o.price_text) })),
      })),
    };
  }
  return {
    '@context': 'https://schema.org', '@type': 'ItemList', name: `${c.identity.business_name} ${v.offeringLabel}`, url: `${site.baseUrl}${v.offeringPath}`,
    itemListElement: bySort(c.offerings).map((o, idx) => ({
      '@type': 'ListItem', position: idx + 1,
      item: { '@type': v.offeringItemSchema, name: o.name, description: o.description || undefined, offers: offerOf(o.price_text) },
    })),
  };
}
const ldFaq = (c: SnapshotContent) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: bySort(c.faqs).map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
});
const ldCrumbs = (site: SiteConfig, trail: Array<[string, string]>) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${site.baseUrl}${path}` })),
});
const ldSite = (c: SnapshotContent, site: SiteConfig) => ({ '@context': 'https://schema.org', '@type': 'WebSite', name: c.identity.business_name, url: site.baseUrl });

// ═════════ item 379: words and pictures a page shares ═════════
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' };
/** Plain words from the owner's text (written with formatting or not), cut at a word near 155 characters. */
export function plainWords(md: string | undefined, max = 155): string {
  const text = renderMarkdown(String(md || '').slice(0, SHORT_FROM)).replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_m, e: string) => ENTITY[e])
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n))).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();   // builder item 475: "**rumbles**," was "rumbles ,"; plain words carry no markup, even decoded
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1), sp = cut.lastIndexOf(' ');
  return `${(sp > max / 2 ? cut.slice(0, sp) : text.slice(0, max)).replace(/[\s,;:.!?-]+$/, '')}…`;
}
const WORD_KEYS = ['body', 'text', 'intro', 'subtitle', 'subtext', 'description', 'content', 'answer'];
/** An owner's page's own words: the first text of 20 characters or more in its sections. */
export function pageWords(v: unknown, depth = 0): string {
  if (!v || typeof v !== 'object' || depth > 5) return '';
  if (Array.isArray(v)) { for (const x of v) { const w = pageWords(x, depth + 1); if (w) return w; } return ''; }
  const o = v as Record<string, unknown>;
  for (const k of WORD_KEYS) { const w = typeof o[k] === 'string' ? plainWords(o[k] as string) : ''; if (w.length >= 20) return w; }
  for (const x of Object.values(o)) { const w = pageWords(x, depth + 1); if (w) return w; }
  return '';
}
/** Builder item 475: a post's first words, for its description when it has no summary; words that read like
 *  code (an = sign, angle brackets: a post that quotes markup) aren't used, and the site's own description
 *  stands in. Pure. */
export function postWords(md: string | undefined): string {
  const w = plainWords(md);
  return /[=<>]/.test(w) ? '' : w;
}
// Builder item 475: a page described itself with a form's or a widget's own words ("Choose a service and a
// time. You'll get a confirmation by email." on a page with a booking section); those sections are passed over.
const WIDGET_SECTIONS = new Set(['booking', 'newsletter', 'appointment', 'tool', 'form', 'partners', 'social', 'map', 'reviews_wall', 'download']);
/** An owner's page's sections that say something of their own: no form, widget or strip of logos. Pure. */
export const ownWords = (blocks: unknown): unknown[] => (Array.isArray(blocks) ? blocks.filter((b) => !(b && typeof b === 'object' && WIDGET_SECTIONS.has(String((b as { type?: unknown }).type)))) : []);
/** The first photo on an owner's page, for its share picture: never a partner's logo or a map. */
export function firstPhoto(v: unknown, depth = 0): string {
  if (!v || typeof v !== 'object' || depth > 6) return '';
  if (Array.isArray(v)) { for (const x of v) { const f = firstPhoto(x, depth + 1); if (f) return f; } return ''; }
  const o = v as Record<string, unknown>;
  if (depth <= 1 && (o.type === 'partners' || o.type === 'map')) return '';
  const w = (o.variants as Record<string, unknown> | undefined)?.w1600;
  if (typeof w === 'string' && w) return w;
  for (const x of Object.values(o)) { const f = firstPhoto(x, depth + 1); if (f) return f; }
  return '';
}

// Builder item 622: the footer's own columns of links (up to three, lib/footer_columns.ts made them
// safe), under the business's details; their few rules ride only on a site that has some.
const FOOT_COLS_CSS = `
footer.site .foot-cols{margin-top:30px;padding-top:26px;border-top:1px solid rgba(127,127,127,.28)}
footer.site .foot-col ul{list-style:none;margin:8px 0 0;padding:0}
footer.site .foot-col li{margin:0 0 7px}`;
function footColumns(c: SnapshotContent): string {
  const cols = c.settings?.footer?.columns || [];
  if (!cols.length) return '';
  return `\n  <div class="cols foot-cols">${cols.map((col, n) => `<nav class="foot-col" aria-label="${attr(col.title || `More links ${n + 1}`)}">${col.title ? `<h2>${esc(col.title)}</h2>` : ''}<ul>${col.links.map((l) => `<li><a href="${attr(l.href)}"${/^https:/i.test(l.href) ? ' rel="noopener"' : ''}>${esc(l.label)}</a></li>`).join('')}</ul></nav>`).join('')}</div>`;
}

// Builder item 529: the owner's own line at the foot of every page (a licence number, a disclaimer), on a line
// of its own above the copyright row, in the footer's own colour; its rule rides only on a site that has one.
const FOOT_LINE_CSS = `
footer.site .foot-line{margin:24px 0 0;max-width:72ch;font-size:.9rem;line-height:1.55}`;

// ═════════ the page shell ═════════

// Builder item 476: below the opening every template drew the same header. Two more styles, as the
// style setting nav_style: the main button at the end of the row, and the header over the welcome photo.
// Their few rules ride only on a site that picked one. On a phone both are the usual bar.
const HEADER_BUTTON_CSS = `
header.site .hdr-act{flex:none;white-space:nowrap;padding:10px 18px;margin-left:4px}
@media (max-width:720px){header.site .hdr-act{display:none}}`;
// Builder item 1248: folded, on a computer too, the Menu button is white on the photo like the name, and the sheet that
// opens under it is on the page's own ground, so its links keep the page's ink (white on white before). That rule sits
// in a (max-width) block that names .site-menu, so the script that moves the fold on the visitor's screen moves it too.
const headerOverCss = (fold: number): string => `
@media (min-width:721px){
header.site.over{position:absolute;left:0;right:0;top:auto;background:linear-gradient(180deg,rgba(0,0,0,.45),rgba(0,0,0,0));border:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;z-index:20}
header.site.over .brand,header.site.over nav.primary a,header.site.over .menu-btn{color:#fff}
header.site.over .menu-btn{border-color:rgba(255,255,255,.75)}
header.site.over nav.primary a[aria-current="page"]{color:#fff;background:rgba(255,255,255,.16);border-color:transparent}
header.site.over+main .hero-photo{padding-top:96px}
header.site.over{--dds-ring:#fff}header.site.over ul.subnav{--dds-ring:var(--ink)}
}
@media (max-width:${fold}px){header.site.over .site-menu{color:var(--ink);--dds-ring:var(--ink)}header.site.over .site-menu nav.primary a,header.site.over .site-menu nav.primary a[aria-current="page"]{color:var(--ink);background:transparent}}`;

interface PageOpts { path: string; title: string; description: string; ld: object[]; ogImage?: string; ogImageSize?: [number, number]; shareTitle?: string; shareDescription?: string; shareImage?: string; active: string; body: string; ogType?: 'article'; published?: string; feed?: boolean }
interface Extras { announce: string; icon: string; nav: Array<[string, string, string]>; tokens: Record<string, string>; fold: number;
  /** builder item 529: the copyright line's year, where Privacy goes, and the owner's own links and line */
  foot: { year: string; privacyAt: string; links: FooterLink[]; line: string } }

function shell(look: TemplateLook, c: SnapshotContent, site: SiteConfig, cssPath: string, o: PageOpts, x: Extras, jsPath = SITE_JS_PATH): string {
  const i = c.identity;
  const logo = c.settings?.logo || null;   // the logo sits in the brand slot
  const { addr, tel, mail } = contactBits(c);
  const social = Object.entries(i.social || {}).map(([k, v]) => {
    const href = safeHref(v); if (!href) return '';
    const label = SOCIAL_LABELS[k] || k[0].toUpperCase() + k.slice(1);   // builder item 1191: LinkedIn, not Linkedin
    return `<a href="${attr(href)}" rel="noopener">${esc(label)}</a>`;
  }).filter(Boolean).join(' · ');
  const closed = closedWords(loc0(c)), closedNotice = closed ? `<div class="notice" role="status">${esc(closed)}</div>` : '';   // builder item 1092: the booking form says the same words
  const credit = site.brand?.credit ? `<span>${esc(site.brand.credit)}</span>` : '';
  // Item 296: the header shows the logo and the name, the logo alone (the name stays as its alt text,
  // so a screen reader still hears it), or the name alone; the logo's height is the owner's choice.
  const hasLogo = !!logo?.variants?.w400;
  const brandMode = hasLogo && x.tokens.header_brand === 'logo' ? 'logo' : x.tokens.header_brand === 'name' ? 'name' : 'both';
  const logoH = /^\d{2}$/.test(x.tokens.logo_height || '') ? Number(x.tokens.logo_height) : 0;
  const logoImg = hasLogo && brandMode !== 'name'
    ? `<img src="${attr(logo!.variants!.w400)}" alt="${brandMode === 'logo' ? attr(i.business_name) : ''}" class="brandlogo"${logo!.width && logo!.height ? ` width="${logo!.width}" height="${logo!.height}"` : ''}>` : '';
  const brand = `<a class="brand${brandMode === 'logo' ? ' brand-logo-only' : ''}" href="/"${logoH ? ` style="--logo-h:${logoH}px"` : ''}>${logoImg}${brandMode === 'logo' ? '' : `<span class="brand-name">${cellWords(i.business_name, esc)}</span>`}</a>`;   // item 430: the name has its own box, so a phone can hold it to two lines
  // Item 469: on a phone, a Call button beside Menu and a Call row at the top of the menu, whenever
  // there's a number to dial, unless the owner turned the style setting call_button off
  const dial = x.tokens.call_button === 'off' ? '' : dialable(c);
  const shownTel = (loc0(c)?.phone || i.phone || '').trim();
  // builder item 773 (review Dec 13, 02 #15): the Contact page lists the hours in its body, so its footer doesn't
  // again; keyed on that page itself (PR 703 review S2: Thanks and Not-sent share its menu mark, not its hours)
  const footHours = (c.settings?.footer?.hours !== false) && loc0(c) && o.path !== '/contact/' ? hoursTable(c, 'Hours') : '';
  // Builder item 476: two more header styles. 'button': the site's main action at the end of the row (on a phone
  // the Call button and the menu stand in); 'over': on Home, the header lies over a dark welcome photo
  const style = c.settings?.nav_style;
  const main = [headerActionWords(c, look), linkHref(i.booking_url || '') || '/contact/'];
  const act = style === 'button' ? `<a class="btn hdr-act" href="${attr(main[1])}">${esc(main[0])}</a>` : '';
  const over = style === 'over' && o.path === '/' && o.body.includes('class="hero hero-photo veil-dark"');
  const special = (footHours + o.body).includes('<div class="holiday" data-tz=');   // item 432

  // item 462: a style the page already carries (the forms' own, with two forms on a page) is drawn once
  return onceStyles(`${seoHead(o, site, c, x, look.critical + shellCritical(x.fold), cssPath).replace('</head>', () => `${shellNoscript(x.fold)}\n</head>`)}
<body>
<a class="skip" href="#main">Skip to main content</a>
${x.announce}
${closedNotice}
<header class="site${over ? ' over' : ''}"><div class="wrap nav${c.settings?.nav_style === 'centered' ? ' centered' : ''}">
  ${brand}
  ${dial ? callButtonHtml(attr(dial)) : ''}${menuButtonHtml()}
  <div class="site-menu" id="site-menu"><nav class="primary" aria-label="Main"><ul>${dial ? menuCallHtml(attr(dial), esc(shownTel)) : ''}${
    c.settings?.nav?.length
      ? renderNavList(c.settings.nav, o.path, esc, attr)
      : x.nav.map(([p, label, key]) => `<li><a href="${attr(p)}"${o.active === key ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`).join('')
  }</ul></nav>
  ${x.tokens.site_search === 'off' ? '' : searchBoxHtml()}</div>${act}
</div></header>
<main id="main">
${o.body}
</main>
<footer class="site"><div class="wrap">
  <div class="cols">
    <div><h2>${cellWords(i.business_name, esc)}</h2>${addr ? `<address>${addr}</address>` : ''}${areaBlock(c, 'We come to you')}<p>${[tel, mail].filter(Boolean).join('<br>')}</p>${footerPlace(c)}${(c.settings?.footer?.social !== false) && social ? `<p>${social}</p>` : ''}</div>
    <div>${footHours}</div>
  </div>${footColumns(c)}${x.foot.line ? `
  <p class="foot-line">${esc(x.foot.line)}</p>` : ''}
  <div class="credit"><span>© ${x.foot.year ? `<span class="credit-year">${esc(x.foot.year)}</span> ` : ''}${esc(i.business_name)}</span><span>${footerLinksHtml(legalFooterLinks(), x.foot.privacyAt, x.foot.links, esc)}</span>${credit}</div>
</div></footer>
${o.body.includes('id="open-now"') || o.body.includes('id="hc_today"') ? `<script id="hours-data" type="application/json">${loc0(c) ? hoursData(c).replaceAll('<', '\\u003c') : '{}'}</script>
<script>${OPEN_NOW_JS}</script>
` : ''}${o.body.includes('id="hc_today"') ? `<script>${TODAY_JS}</script>
` : ''}${special ? `<script>${SPECIAL_JS}</script>
` : ''}<script src="${attr(jsPath)}" defer></script>
</body>
</html>`);
}


/** A simple page's heading band: the thanks, not-sent, 404 and owner's pages. */
const band = (look: TemplateLook, inner: string): string =>
  look.hero === 'panel' ? `<section class="hero"><div class="wrap">${inner}</div></section>` : `<section class="hero wrap">${inner}</section>`;

// ═════════ offerings, in the template's own presentation ═════════

/** Atelier's line: the name, a dotted leader and the price, the description under it. */
function offeringLine(o: Offering, withImg = false): string {
  return `<div class="svc"${prE('offering', o.id)}><div class="svc-line"><span class="nm">${esc(o.name)}</span>${o.price_text ? `<span class="lead" aria-hidden="true"></span><span class="pr">${esc(o.price_text)}</span>` : ''}</div>${o.description ? `<div class="ds">${esc(o.description)}</div>` : ''}${withImg && o.media ? img(o.media, '(max-width:640px) 100vw, 420px') : ''}</div>`;
}

/** One offering, as the home page (photo false) or the offerings page (photo true) shows it. */
function offeringItem(look: TemplateLook, o: Offering, photo: boolean): string {
  if (look.offerings === 'lines') return offeringLine(o, photo);
  if (look.offerings === 'menu') {
    return `<li class="item"${prE('offering', o.id)}><div><div class="nm">${esc(o.name)}</div>${o.description ? `<div class="ds">${esc(o.description)}</div>` : ''}${photo && o.media ? img(o.media, '(max-width:560px) 100vw, 400px') : ''}</div><div class="dots" aria-hidden="true"></div>${o.price_text ? `<div class="pr">${esc(o.price_text)}</div>` : ''}</li>`;
  }
  return `<div class="svc"${prE('offering', o.id)}><div class="nm">${esc(o.name)}</div>${o.description ? `<div class="ds">${esc(o.description)}</div>` : ''}${photo && o.media ? img(o.media, '(max-width:640px) 100vw, 320px') : ''}${o.price_text ? `<div class="pr">${esc(o.price_text)}</div>` : ''}</div>`;
}

/** The home page's offerings section, inside its band. */
function featuredOfferings(look: TemplateLook, featured: Offering[], v: IndustryVocab): string {
  const items = featured.map((o) => `
  ${offeringItem(look, o, false)}`).join('');
  if (look.offerings === 'menu') return `<h2>From the menu</h2><ul class="items">${items}
</ul><p style="margin-top:18px"><a class="btn ghost" href="${attr(v.offeringPath)}">Full menu</a></p>`;
  return `<h2>${esc(v.offeringLabel)}</h2><div class="svc-grid">${items}
</div><p style="margin-top:${look.offerings === 'lines' ? 26 : 22}px"><a class="btn ghost" href="${attr(v.offeringPath)}">All ${esc(v.offeringLabel.toLowerCase())}</a></p>`;
}

function offeringsBody(look: TemplateLook, c: SnapshotContent, v: IndustryVocab): string {
  const cats = orderedCats(c);
  const menu = look.offerings === 'menu';
  const items = (cat: string) => bySort(c.offerings).filter((o) => o.category === cat).map((o) => `
  ${offeringItem(look, o, true)}`).join('');
  // Builder item 464: one group named like the page itself ("Services" on the Services page)
  // would say the page's name twice, so it draws without its own heading
  const lone = cats.length === 1 && cats[0].trim().toLowerCase() === v.offeringLabel.trim().toLowerCase();
  return `<section class="block wrap built"><h1>${esc(v.offeringLabel)}</h1>
${cats.map((cat) => (menu
    ? `<div class="menu-cat">${lone ? '' : `<h2>${esc(cat)}</h2>`}<ul class="items">${items(cat)}
</ul></div>`
    : `<div>${lone ? '' : `<h2 class="cat-h">${esc(cat)}</h2>`}<div class="svc-grid">${items(cat)}
</div></div>`)).join('')}
${cats.length === 0 ? (menu ? '<p>Our menu is being updated — check back soon.</p>' : `<p>${esc(beingUpdated(v))} — check back soon.</p>`) : ''}${endAction(c, v)}</section>`;   // builder item 474: it ends with the site's main action
}

// ═════════ the home page ═════════

// Harbor's "At a glance" panel beside the welcome text: a checklist of the first offerings,
// a few honest counts and how to reach the business, all from content; with nothing to
// show the panel disappears and the welcome text takes the whole width.
function heroPanel(c: SnapshotContent, v: IndustryVocab): string {
  const items = bySort(c.offerings).slice(0, 4);
  const cats = orderedCats(c);
  const { tel, mail } = contactBits(c);
  const stats: Array<[string, string]> = [];
  if (c.offerings.length) stats.push([String(c.offerings.length), v.offeringLabel]);
  if (cats.length > 1) stats.push([String(cats.length), 'Categories']);
  if (c.testimonials.length) stats.push([String(c.testimonials.length), 'Client reviews']);
  // The label's class is hp-lb: plain `lb` is the gallery's full-screen photo viewer (site_blocks
  // BLOCK_CSS), and `.hp-stats .lb` outranked its display:none, laying a dark sheet over the page.
  const rows = [
    items.length ? `<ul class="checklist">${items.map((o) => `<li>${esc(o.name)}</li>`).join('')}</ul>` : '',
    stats.length ? `<div class="hp-stats">${stats.map(([n, l]) => `<div class="stat"><span class="num">${esc(n)}</span><span class="hp-lb">${esc(l)}</span></div>`).join('')}</div>` : '',
    (tel || mail) ? `<p class="hp-contact">${[tel, mail].filter(Boolean).join('<br>')}</p>` : '',
  ].filter(Boolean).join('');
  return rows ? `<aside class="hero-panel" aria-label="At a glance"><p class="hp-title">At a glance</p>${rows}</aside>` : '';
}

/** The welcome photo: the owner's cover first, then the first offering or update photo. A logo
 *  never stands in for it. */
const welcomePhoto = (c: SnapshotContent): MediaRef | null =>
  c.settings?.cover || bySort(c.offerings).find((o) => o.media)?.media || c.posts.find((p) => p.hero)?.hero || null;

// ═════════ a card on the welcome photo (lib/hero_cards.ts), for the openings per kind of business ═════════
// The style setting hero_card: 'estimate', a short form that asks for an estimate, or 'today',
// today's hours with the booking button and the ordering link. Drawn only over a welcome photo the
// home page shows ("Words over the photo", dark or light), and a 'today' card only with hours, a
// booking link or an ordering link to show. Its ids carry an underscore, which no section's link
// name or heading id can (lib/section_links.ts), so nothing on the page shares them.
export type HeroCardKind = 'estimate' | 'today';
/** The card a site asked for, as it can be drawn, or null. Pure. */
export function heroCardOf(c: SnapshotContent, tokens: Record<string, string> | null | undefined): HeroCardKind | null {
  const want = tokens?.hero_card;
  if (want !== 'estimate' && want !== 'today') return null;
  const layout = c.settings?.hero_layout;
  if ((layout !== 'photo' && layout !== 'photo-light') || !welcomePhoto(c)?.variants) return null;
  if (new Set(c.settings?.sections?.hidden || []).has('hero')) return null;
  if (want === 'today' && !todayHours(c) && !linkHref(c.identity.booking_url || '') && !linkHref(c.identity.ordering_url || '')) return null;
  return want;
}
/** Builder item 619: the words on the booking button, the site's own when it set them, else the
 *  kind of business's ("Get in touch", "Book", "Reserve a table"). Pure. */
/** Builder item 476: the words on the header's main button ('button' header style): the booking
 *  words when there's a booking link, else Contact us. The fold estimate counts them too. Pure. */
function headerActionWords(c: SnapshotContent, look: TemplateLook): string {
  return linkHref(c.identity.booking_url || '') ? bookWords(c, look.vocab || vocabFor(c.settings?.industry)) : 'Contact us';
}
function bookWords(c: SnapshotContent, v: IndustryVocab): string {
  // review Dec 13, 25 #4: a booking word of its own where the kind's main action isn't one ("Order", "Shop"…)
  return (c.identity.booking_label || '').trim() || v.bookAction || v.primaryAction;
}
/** Each day's line and each holiday's, every one hidden until the page's script shows today's
 *  (lib/hero_cards.ts TODAY_JS); '' for a site with no opening hours. */
function todayHours(c: SnapshotContent): string {
  const l = loc0(c);
  if (!l || !hasOpenHours(c)) return '';   // builder item 472: not by appointment
  if (closedWords(l)) return '<p class="hc-when">Temporarily closed</p>';   // builder item 1251: whatever the day
  const span = (iv: Array<{ open: string; close: string }>) => iv.some(isAllDay) ? '24 hours' : iv.map((i) => `${fmtTime(i.open)} to ${fmtTime(i.close)}`).join(' and ');
  const byDay = new Map(l.hours.map((d) => [d.day, d]));
  const days = ORDER.map((k) => {
    const d = byDay.get(k) as HoursDay | undefined;
    if (l.hours_mode === 'always') return `<p class="hc-when" data-day="${k}" hidden>Open 24 hours</p>`;
    return `<p class="hc-when" data-day="${k}" hidden>${!d || d.closed || !d.intervals?.length ? 'Closed today' : `Open ${esc(span(d.intervals))}`}</p>`;
  }).join('');
  // item 432: the day's state first, then the owner's note ("Closed for Thanksgiving") on its own line
  const holidays = (l.holiday_exceptions || []).map((e: HolidayException) =>
    `<p class="hc-when" data-date="${attr(e.date)}" hidden>${e.closed || !e.intervals?.length ? 'Closed today' : `Open ${esc(span(e.intervals))}`}${e.label ? `<br>${esc(e.label)}` : ''}</p>`).join('');
  return days + holidays;
}
function heroCard(kind: HeroCardKind, c: SnapshotContent, v: IndustryVocab, site: SiteConfig): string {
  if (kind === 'estimate' && isHealthPractice(c.settings?.industry)) {
    // builder item 555: a health practice's card asks for a call back: a name and a phone, no box to type in
    const action = site.formEndpoint ? ` action="${attr(site.formEndpoint)}"` : '';
    return `<aside class="hero-card hc-estimate" aria-labelledby="hc_h"><h2 class="hc-h" id="hc_h">Request a call back</h2>`
      + '<p class="hc-sub">Leave your name and number and we’ll call you back.</p>'
      + `<form class="hc-form" method="post"${action}><input type="hidden" name="form_id" value="${CALL_BACK_ID}"><input type="hidden" name="form_kind" value="contact"><input type="hidden" name="source_page" value="/">`
      + '<p class="hp" aria-hidden="true"><label for="hc_hp">Leave this field empty</label><input id="hc_hp" name="_hp" tabindex="-1" autocomplete="off"></p>'
      + '<p><label for="hc_name">Your name</label><input id="hc_name" name="name" required maxlength="120" autocomplete="name"></p>'
      + '<p><label for="hc_phone">Phone</label><input id="hc_phone" type="tel" name="phone" required maxlength="40" autocomplete="tel" inputmode="tel"></p>'
      + `<p class="hc-sub">${HEALTH_LINE}</p>`
      + '<button class="btn" type="submit">Call me back</button><noscript><p class="hc-note">Please call us; this form needs scripts turned on.</p></noscript></form></aside>';
  }
  if (kind === 'estimate') {
    // the Contact page's form address, spam check and inbox; a quote request. Builder item 474: the Contact form's two
    // boxes, an email or a phone (either one does), each with its own keyboard and autofill
    const action = site.formEndpoint ? ` action="${attr(site.formEndpoint)}"` : '';
    return `<aside class="hero-card hc-estimate" aria-labelledby="hc_h"><h2 class="hc-h" id="hc_h">Get an estimate</h2>`
      + '<p class="hc-sub">Tell us what you need and we’ll get back to you.</p>'
      + `<form class="hc-form" method="post"${action} data-one-of="email phone"><input type="hidden" name="form_kind" value="quote"><input type="hidden" name="source_page" value="/">`
      + '<p class="hp" aria-hidden="true"><label for="hc_hp">Leave this field empty</label><input id="hc_hp" name="_hp" tabindex="-1" autocomplete="off"></p>'
      + '<p><label for="hc_name">Your name</label><input id="hc_name" name="name" required maxlength="120" autocomplete="name"></p>'
      + '<p class="hc-sub" id="hc_one">An email or a phone number, so we can reply.</p>'
      + '<p><label for="hc_email">Email</label><input id="hc_email" type="email" name="email" maxlength="254" autocomplete="email" inputmode="email" aria-describedby="hc_one"></p>'
      + '<p><label for="hc_phone">Phone</label><input id="hc_phone" type="tel" name="phone" maxlength="40" autocomplete="tel" inputmode="tel" aria-describedby="hc_one"></p>'
      + '<p><label for="hc_msg">What do you need done?</label><textarea id="hc_msg" name="message" rows="3" maxlength="2000"></textarea></p>'
      + '<button class="btn" type="submit">Send</button><noscript><p class="hc-note">Please call or email us; this form needs scripts turned on.</p></noscript></form></aside>';
  }
  const hours = todayHours(c), book = linkHref(c.identity.booking_url || ''), order = linkHref(c.identity.ordering_url || '');
  return `<aside class="hero-card hc-today" aria-labelledby="hc_h"><h2 class="hc-h" id="hc_h">Today</h2>`
    + (hours ? `<div class="hc-days"${closedWords(loc0(c)) ? '' : ' id="hc_today"'}>${hours}</div><p class="hc-all"><a href="/contact/">See all hours</a></p>` : '')
    + (book ? `<p class="hc-go"><a class="btn" href="${attr(book)}" rel="noopener">${esc(bookWords(c, v))}</a></p>` : '')
    + (order ? `<p class="hc-go"><a class="hc-link" href="${attr(order)}" rel="noopener">Order online <span aria-hidden="true">→</span></a></p>` : '')
    + '</aside>';
}

// ═════════ the three openings builder item 330 adds (lib/template_openings.ts) ═════════
// 'panel': two halves, the words on a soft tint of the accent, the photo running to the
// page's edge (a phone shows the words first, then the photo). 'editorial': a big centred
// headline and line, the buttons, then up to three photos in a row. 'type': big words on a
// band of the accent with a row of facts. In all three the headline is the tagline when there
// is one (the business name stays in the header and the page title), else the name; the line
// under it is the short description. 'panel' and 'editorial' need a photo: without one they
// open as 'type', so no empty photo box is ever drawn. Every fact is one the site really has:
// the places it serves, its phone, today's open-or-closed line (the strip's own script fills
// it) and, when the home page shows its reviews, their average and count. Nothing is made up.

export interface Opening { kind: OpeningKind; photos: MediaRef[] }
/** How an opening sits (two style settings): the colour panel's photo on the left, Type only on the page. */
interface OpeningSides { left: boolean; page: boolean; face?: HeadFace }
const NO_SIDES: OpeningSides = { left: false, page: false };
const drawable = (m: MediaRef | null | undefined): m is MediaRef =>
  !!m && !!m.variants && !!(m.variants.w800 || m.variants.w400 || Object.values(m.variants)[0]);

/** The opening a site asked for, as it can be drawn: its photos (the cover, then the offerings'
 *  and the updates' photos, each once, three at most). Null for every other layout. Pure. */
export function openingOf(c: SnapshotContent): Opening | null {
  const want = c.settings?.hero_layout;
  if (!isNewOpening(want)) return null;
  const photos: MediaRef[] = [], seen = new Set<string>();
  for (const m of [c.settings?.cover, ...bySort(c.offerings).map((o) => o.media), ...c.posts.map((p) => p.hero)]) {
    if (!drawable(m)) continue;
    const key = String(m.variants.w800 || m.variants.w400 || Object.values(m.variants)[0]);
    if (seen.has(key)) continue;
    seen.add(key); photos.push(m);
    if (photos.length === 3) break;
  }
  if (want === 'panel' && photos.length) return { kind: 'panel', photos: photos.slice(0, 1) };
  if (want === 'editorial' && photos.length) return { kind: 'editorial', photos };
  return { kind: 'type', photos: [] };
}

/** The welcome section of a new opening, and the strip under it (which leaves out what the
 *  opening already shows: the open-or-closed line, and the phone in 'type'). */
function openingWelcome(op: Opening, c: SnapshotContent, v: IndustryVocab, words: Words, blocks: RenderedBlock[], strip: string, showMail: boolean, sides: OpeningSides = NO_SIDES, openNowShown = true): { welcome: string; strip: string } {
  const i = c.identity, l = loc0(c);
  const { tel, mail } = contactBits(c);
  const maps = mapsHref(c);
  const tagline = (i.tagline || '').trim();
  const headline = tagline || i.business_name;
  const head = fitHeadline(headline, esc(headline), sides.face);   // a word wider than a phone shrinks to it (builder item 968)
  const h1 = `<h1${[...headline].length > LONG_HEADLINE ? ' class="op-long"' : ''}${pr(tagline ? 'identity.tagline' : 'identity.business_name')}${head.on}>${head.words}</h1>`;
  const short = (i.short_description || '').trim();
  // builder item 619: a second line under it, when the site has one
  const more = (i.opening_more || '').trim();
  const line = (short ? `<p class="op-line"${pr('identity.short_description')}>${esc(short)}</p>` : '')
    + (more ? `<p class="op-line op-more"${pr('identity.opening_more')}>${esc(more)}</p>` : '');
  const area = (i.service_area || '').trim();
  const kicker = area ? `<p class="kicker"${pr('identity.service_area')}>${esc(area)}</p>` : '';
  const book = linkHref(i.booking_url || ''), order = linkHref(i.ordering_url || '');
  const ctas = `<div class="cta-row">${[
    book ? `<a class="btn" href="${attr(book)}" rel="noopener">${esc(bookWords(c, v))}</a>` : '',
    order ? `<a class="btn${book ? ' ghost' : ''}" href="${attr(order)}" rel="noopener">Order online</a>` : '',
    !book && !order ? `<a class="btn" href="${attr(v.offeringPath)}">${esc(words.seeOfferings(v.offeringLabel))}</a>` : '',
    book || order ? '<a class="btn ghost" href="/contact/">Contact us</a>' : '',
  ].join('')}</div>`;
  // today's open-or-closed line: only for a site with opening hours, and only in one place on the page.
  // Builder item 620: a site can keep its hours to the footer (the style setting open_now: off).
  const hours = openNowShown && hasOpenHours(c);   // builder item 472: never by appointment
  const openNow = openNowSpan(c);
  // the reviews: only when the home page shows its reviews wall, the honest average and count of the approved ones
  const wall = blocks.find((b) => b.type === 'reviews_wall');
  const agg = wall && homeSectionOrder(c, blocks.map((b) => b.key)).includes(wall.key)
    ? ((c.settings?.blocks || []).find((b) => b.type === 'reviews_wall') as { aggregate?: { count?: unknown; average?: unknown } } | undefined)?.aggregate : undefined;
  const count = Math.trunc(Number(agg?.count)), average = Number(agg?.average);
  const rated = count >= 1 && Number.isFinite(average) && average > 0 && average <= 5;
  const avg = rated ? (average % 1 === 0 ? String(average) : average.toFixed(1)) : '';
  const fromReviews = `out of 5 from ${count} review${count === 1 ? '' : 's'}`;
  const stripOf = (withTel: boolean) => {
    const items = [
      emergencyLine(c),
      l && !goesOut(c) && l.address_line1 ? `<span${pr('location.address')}>${esc(l.address_line1)}${l.city ? `, ${esc(l.city)}` : ''}</span>` : '',
      withTel && tel ? `<span>${tel}</span>` : '',
      showMail && mail ? `<span>${mail}</span>` : '',
      maps ? `<span><a href="${attr(maps)}" rel="noopener">Get directions</a></span>` : '',
    ].filter(Boolean);
    return items.length ? `<div class="strip"><div class="wrap">${items.join('')}</div></div>` : '';
  };
  const core = 'data-dds-core="hero" data-dds-movable';
  if (op.kind === 'panel') {
    const proof = [rated ? `<span><span aria-hidden="true">★ </span>${esc(avg)} ${fromReviews}</span>` : '', hours ? openNow : ''].join('');
    return {
      welcome: `<section class="hero op op-panel${sides.left ? ' op-left' : ''}" ${core}><div class="op-words"><div class="op-in">${kicker}${h1}${line}${ctas}${proof ? `<p class="op-proof">${proof}</p>` : ''}</div></div><div class="op-photo">${img(op.photos[0], '(max-width:760px) 100vw, 50vw', false, '', true)}</div></section>`,
      strip: stripOf(true),
    };
  }
  if (op.kind === 'editorial') {
    const n = op.photos.length;
    const sizes = (k: number) => n === 1 ? '(max-width:1100px) 100vw, 1080px' : n === 2 ? '(max-width:640px) 50vw, 540px' : k === 0 ? '(max-width:640px) 100vw, 360px' : '(max-width:640px) 50vw, 360px';
    const photos = op.photos.map((m, k) => `<div class="op-ph">${img(m, sizes(k), k > 0, '', true)}</div>`).join('');
    return { welcome: `<section class="hero op op-editorial" ${core}><div class="wrap op-words">${kicker}${h1}${line}${ctas}</div><div class="wrap op-photos n${n}">${photos}</div></section>`, strip };
  }
  // 'type': the places it serves sit in the facts, so there is no line above the headline
  const fact = (big: string, label: string, region = '', small = false) => `<li class="op-fact"${region}><span class="op-big${small ? ' op-s' : ''}">${big}</span><span class="op-lb">${label}</span></li>`;
  const facts = [
    rated ? fact(esc(avg), fromReviews) : '',
    hours ? fact(openNow, '<a href="/contact/">See all hours</a>') : '',
    tel ? fact(tel, 'Call us') : '',
    area ? fact(esc(area), 'Places we serve', pr('identity.service_area'), [...area].length > 22) : '',
  ].join('');
  return {
    welcome: `<section class="hero op op-type${sides.page ? ' op-page' : ''}" ${core}><div class="wrap op-words">${h1}${line}${ctas}${facts ? `<ul class="op-facts">${facts}</ul>` : ''}</div></section>`,
    strip: stripOf(false),
  };
}

// Phase CP-2 (DS-2): home sections — owner-chosen order + visibility, structured.
// Phase T-BLOCKS: enabled structured blocks (block_<type>) join the same order/
// visibility machinery — they default after the core sections, reorderable/hideable.
// The welcome section ('hero') takes part here too: it moves like the others, and
// stays first until a saved order names it, so an order saved before it could
// move never shifts it. The builder reads data-dds-movable to know it can move.
const HOME_SECTIONS = ['hero', 'about', 'offerings', 'testimonials', 'faqs'];
export function homeSectionOrder(c: SnapshotContent, blockKeys: string[] = []): string[] {
  const all = [...HOME_SECTIONS, ...blockKeys];
  const hidden = new Set(c.settings?.sections?.hidden || []);
  const chosen = (c.settings?.sections?.order || []).filter((k) => all.includes(k));
  const lead = chosen.includes('hero') ? [] : ['hero'];
  const rest = all.filter((k) => !chosen.includes(k) && !lead.includes(k));
  return [...lead, ...chosen, ...rest].filter((k) => !hidden.has(k));
}

function homeBody(look: TemplateLook, c: SnapshotContent, v: IndustryVocab, words: Words, blocks: RenderedBlock[] = [], op: Opening | null = null, card = '', sides: OpeningSides = NO_SIDES, openNowShown = true): string {
  const i = c.identity;
  const panel = look.hero === 'panel', plain = !!look.classic?.plainWelcome;
  // The welcome photo: the owner's cover first, then the first offering or update photo.
  // A logo never stands in for it.
  const hero = welcomePhoto(c);
  const featured = bySort(c.offerings).slice(0, 6);
  const tst = bySort(c.testimonials).slice(0, 3);
  const faqs = bySort(c.faqs).slice(0, 4);
  const { tel, mail } = contactBits(c);
  const maps = mapsHref(c);
  const book = linkHref(i.booking_url || '');
  const order = linkHref(i.ordering_url || '');
  const head = fitHeadline(i.business_name, esc(i.business_name), sides.face);   // builder item 968
  const heroText = `${plain ? '' : `
  ${i.service_area ? `<p class="kicker"${pr('identity.service_area')}>${esc(i.service_area)}</p>` : ''}`}
  <h1${pr('identity.business_name')}${head.on}>${head.words}</h1>
  ${i.tagline ? `<p class="tagline"${pr('identity.tagline')}>${esc(i.tagline)}</p>` : ''}${(i.opening_more || '').trim() ? `
  <p class="tagline tagline-more"${pr('identity.opening_more')}>${esc((i.opening_more || '').trim())}</p>` : ''}
  <div class="cta-row">
    ${book ? `<a class="btn" href="${attr(book)}" rel="noopener">${esc(bookWords(c, v))}</a>` : ''}
    ${order ? `<a class="btn${book ? ' ghost' : ''}" href="${attr(order)}" rel="noopener">Order online</a>` : ''}
    ${!book && !order ? `<a class="btn" href="${attr(v.offeringPath)}">${esc(words.seeOfferings(v.offeringLabel))}</a>` : ''}${plain ? '' : `
    ${(book || order) ? `<a class="btn ghost" href="/contact/">Contact us</a>` : ''}`}
  </div>`;
  // DS-6 split layout — the first CROPPING presentation, so the focal point (DS-5) drives it
  const useSplit = c.settings?.hero_layout === 'split' && !!hero;
  // Item 292: words over the photo, under a dark veil (hero_layout "photo") or a light one ("photo-light")
  const usePhoto = !useSplit && (c.settings?.hero_layout === 'photo' || c.settings?.hero_layout === 'photo-light') && !!hero?.variants;
  const photoVeil = c.settings?.hero_layout === 'photo-light' ? 'veil-light' : 'veil-dark';
  const focalStyle = hero?.focal ? ` style="object-position:${hero.focal.x}% ${hero.focal.y}%"` : '';
  const splitSteps = hero?.variants ? photoSteps(hero.variants, hero.width) : [];   // review Dec 13, 02 #6: each file at the width it really is
  const splitImg = useSplit && hero?.variants
    ? `<div class="split-img"><img src="${attr(hero.variants.w800 || hero.variants.w400 || '')}"${splitSteps.length > 1 ? ` srcset="${splitSteps.map(([k, w]) => `${attr(hero.variants[k])} ${w}w`).join(', ')}" sizes="${capAtTwice(panel ? '(max-width:860px) 100vw, 42vw' : '(max-width:760px) 100vw, 45vw')}"` : ''} alt="${attr(hero.alt)}" fetchpriority="high"${focalStyle}></div>`
    : '';
  const heroOff = new Set(c.settings?.sections?.hidden || []).has('hero');   // hero is removable from the canvas
  // The address strip belongs under the welcome section and moves with it; with
  // the welcome section removed it keeps its old place at the top.
  const showMail = panel && !!mail;
  const strip = (loc0(c) || tel || maps || showMail) ? `<div class="strip"><div class="wrap">
  ${openNowShown && (!loc0(c) || loc0(c)!.hours_mode !== 'appointment') ? openNowSpan(c) : ''}${emergencyLine(c)}
  ${loc0(c) && !goesOut(c) && String(loc0(c)!.address_line1 || '').trim() ? `<span${pr('location.address')}>${esc(loc0(c)!.address_line1)}${loc0(c)!.city ? `, ${esc(loc0(c)!.city)}` : ''}</span>` : ''}${goesOut(c) && plain && i.service_area ? `<span${pr('identity.service_area')}>${esc(i.service_area)}</span>` : ''}
  ${tel ? `<span>${tel}</span>` : ''}${panel ? `
  ${mail ? `<span>${mail}</span>` : ''}` : ''}
  ${maps ? `<span><a href="${attr(maps)}" rel="noopener">Get directions</a></span>` : ''}
</div></div>` : '';
  const photoSizes = look.classic?.heroPhotoSizes || '(max-width: 1000px) 100vw, 960px';
  let welcome: string;
  let heroStrip = strip;   // item 330: a new opening keeps what it shows itself out of the strip under it
  if (op) {
    ({ welcome, strip: heroStrip } = openingWelcome(op, c, v, words, blocks, strip, showMail, sides, openNowShown));
  } else if (usePhoto) {
    // the openings per kind of business: a card beside the words (heroCard); without one, as before
    const copy = card ? `<div class="wrap hero-copy hc-with"><div class="hc-words">${heroText}</div>${card}</div>` : photoVeil === 'veil-light' ? `<div class="wrap hero-copy"><div class="hl-words">${heroText}</div></div>`   // item 476: the shade is as wide as the words
      : `<div class="wrap hero-copy">${heroText}</div>`;
    welcome = `<section class="hero hero-photo ${photoVeil}" data-dds-core="hero" data-dds-movable><div class="hero-bg" aria-hidden="true">${img(hero, veiledSizes(coverSizes(hero)), false, '', true)}</div>${copy}
</section>`;
  } else if (panel) {
    const right = useSplit ? splitImg : heroPanel(c, v);
    welcome = `<section class="hero" data-dds-core="hero" data-dds-movable><div class="wrap hero-grid${right ? '' : ' solo'}"><div class="hero-copy">${heroText}</div>${right}</div>
${hero && !useSplit ? `<div class="wrap"><div class="hero-img">${img(hero, photoSizes, false, '', true)}</div></div>` : ''}
</section>`;
  } else {
    welcome = `<section class="hero wrap" data-dds-core="hero" data-dds-movable>${useSplit ? `<div class="hero-split"><div>${heroText}</div>${splitImg}</div>` : `${heroText}
  ${hero ? `<div class="hero-img">${img(hero, photoSizes, false, '', true)}</div>` : ''}`}
</section>`;
  }
  return `${heroOff ? strip : ''}
${(() => {
  const parts: Record<string, string> = {
    hero: `
${welcome}
${heroStrip}`,
    about: i.description ? `<section class="block wrap" data-dds-core="about"><h2>About us</h2><p${pr('identity.description')}>${esc(i.description)}</p></section>` : '',   // no description, no lone "About us" heading
    offerings: featured.length ? `<section class="block alt" data-dds-core="offerings"><div class="wrap">${featuredOfferings(look, featured, v)}</div></section>` : '',
    testimonials: tst.length ? `<section class="block wrap" data-dds-core="testimonials"><h2>${esc(words.reviews)}</h2><div class="cards">${tst.map((t) => `
  <div class="card"${prE('testimonial', t.id)}><blockquote class="t"><p>“${esc(t.quote)}”</p><footer>— ${esc(t.author)}${t.source ? `, ${esc(t.source)}` : ''}</footer></blockquote></div>`).join('')}
</div></section>` : '',
    faqs: faqs.length ? `<section class="block alt" data-dds-core="faqs"><div class="wrap"><h2>Good to know</h2><dl class="faq">${faqs.map((f) =>
  `<dt${prE('faq', f.id)}>${esc(f.question)}</dt><dd class="prose">${renderMarkdown(f.answer)}</dd>`).join('')}
</dl><p style="margin-top:18px"><a href="/faq/">All questions →</a></p></div></section>` : '',
  };
  for (const b of blocks) parts[b.key] = b.html;   // Phase T-BLOCKS: enabled structured blocks
  return homeSectionOrder(c, blocks.map((b) => b.key)).map((k) => parts[k] || '').join('');
})()}`;
}

// ═════════ the other pages ═════════

/** Builder item 471: a page whose first section is headed with the page's own name says it once, in the
 *  page's heading: the "Book a visit" page said BOOK A VISIT twice, and on a phone its form began at the foot
 *  of the first screen. The section keeps everything else (its line under the heading too). Pure. */
export function onceNamed(html: string, title: string): string {
  const name = esc(title).trim().toLowerCase();
  return name ? html.replace(/<h2\b[^>]*>([^<]*)<\/h2>/, (h2, words: string) => (words.trim().toLowerCase() === name ? '' : h2)) : html;
}

/** Builder item 474: the site's main action where a reader is done reading (the end of a post and of the
 *  services list), as the top of Home has it: the booking or ordering link; else the site's own page that
 *  takes bookings, by its own name; else Contact. With a number to dial, a Call button beside it. Pure. */
export function endAction(c: SnapshotContent, v: IndustryVocab): string {
  const i = c.identity;
  const book = linkHref(i.booking_url || ''), order = linkHref(i.ordering_url || '');
  const own = (c.settings?.pages || []).find((p) => !companionKind(p) && (p.blocks || []).some((b) => (b as { type?: string })?.type === 'booking'));
  const [label, href, away] = book ? [bookWords(c, v), book, true] : order ? ['Order online', order, true] : own ? [own.title, `/${own.slug}/`, false] : ['Get in touch', '/contact/', false];
  const dial = dialable(c), shown = (loc0(c)?.phone || i.phone || '').trim();
  return `<div class="cta-row end-act" style="margin-top:32px"><a class="btn" href="${attr(href)}"${away ? ' rel="noopener"' : ''}>${esc(label)}</a>${dial ? `<a class="btn ghost" href="tel:${attr(dial)}">Call ${esc(shown)}</a>` : ''}</div>`;
}

function aboutBody(c: SnapshotContent, words: Words, face?: HeadFace): string {
  const i = c.identity;
  // builder item 314: the description and the area carry their stamps, so they can be typed on the page in the builder
  const head = fitHeadline(`About ${i.business_name}`, `About ${esc(i.business_name)}`, face);   // builder item 968
  return `<section class="block wrap built"><h1${head.on}>${head.words}</h1>
<p${pr('identity.description')}>${esc(i.description)}</p>
${i.story ? `<div class="prose">${renderMarkdown(i.story)}</div>` : ''}
${aboutWhere(c, words)}</section>`;
}
/** Builder item 772 (review Dec 13, 11 #17): a shop with a street says "Find us" and where it is; "Where we work:
 *  Burbank, CA" is for a business that goes to its customers, or one with no street on file. Pure. */
function aboutWhere(c: SnapshotContent, words: Words): string {
  const i = c.identity, l = loc0(c), area = String(i.service_area || '').trim();
  const areaPart = area ? `<h2>${esc(words.where)}</h2><p${pr('identity.service_area')}>${esc(area)}</p>` : '';
  if (!l || goesOut(c) || !String(l.address_line1 || '').trim()) return areaPart;
  // only the town again ("Burbank, CA", as + New site writes it) says nothing the address doesn't
  const town = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!area || town(area) === town([l.city, l.region].filter(Boolean).join(' ')) || town(area) === town(String(l.city || ''))) {
    const at = [l.address_line1, [l.city, [l.region, l.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
    return `<h2>Find us</h2><p${pr('location.address')}>${esc(at)}</p>`;
  }
  return areaPart;
}

function faqBody(c: SnapshotContent): string {
  return `<section class="block wrap built"><h1>Frequently asked questions</h1><dl class="faq">${bySort(c.faqs).map((f) =>
    `<dt${prE('faq', f.id)}>${esc(f.question)}</dt><dd class="prose">${renderMarkdown(f.answer)}</dd>`).join('')}</dl>
${c.faqs.length === 0 ? '<p>Questions? Get in touch — we answer fast.</p>' : ''}</section>`;
}

// Builder item 555: the Contact page's form on a health practice's site: a name, a phone and the best
// time to call, with no box to type in, and "Please don't include medical details" (lib/health_practice.ts).
// It posts as the built-in call back form (lib/forms.ts CALL_BACK_FORM), which the form route checks it against.
// Drawn like the page's usual form, so each template's own field styles fit it; the times are radio buttons,
// as a template styles no select box, in the rounded box a form's choices sit in (lib/forms.ts .ff-group, builder item 867).
function callBackForm(endpoint: string, br: string, fs: string): string {
  const times = CALL_TIMES.map((t, i) => `<label for="f-time-${i}" style="display:inline-flex;align-items:center;gap:6px;margin:6px 16px 0 0;font-weight:400"><input type="radio" id="f-time-${i}" name="best_time" value="${attr(t)}" style="width:auto;margin:0"> ${esc(t)}</label>`).join('');
  return `<form method="post" action="${attr(endpoint)}" class="card presence-form" style="margin-top:24px">
<h2>Request a call back</h2>
<input type="hidden" name="form_id" value="${CALL_BACK_ID}">
<input type="hidden" name="form_kind" value="contact">
<input type="hidden" name="source_page" value="/contact/">
<p class="hp" aria-hidden="true"><label for="f-hp">Leave this field empty</label><input id="f-hp" name="_hp" tabindex="-1" autocomplete="off"></p>
<p>Leave your name and number and we’ll call you back.</p>
<p><label for="f-name">Your name</label>${br}<input id="f-name" name="name" required maxlength="120" autocomplete="name"${fs}></p>
<p><label for="f-phone">Phone</label>${br}<input id="f-phone" type="tel" name="phone" required maxlength="40" autocomplete="tel" inputmode="tel"${fs}></p>
<fieldset style="border:1px solid var(--line,#ddd);border-radius:9px;padding:12px 14px;margin:0 0 14px"><legend style="font-weight:600;font-size:.94rem;padding:0 6px">Best time to call <span class="f-opt">(optional)</span></legend>${times}</fieldset>
<p style="font-size:.85rem;color:var(--soft)">${HEALTH_LINE}</p>
<button class="btn" type="submit">Call me back</button>
<noscript><p class="ff-noscript">Please call us; this form needs scripts turned on.</p></noscript></form>`;
}

function contactBody(look: TemplateLook, c: SnapshotContent, site: SiteConfig, words: Words, mapHtml = ''): string {
  const { addr, tel, mail } = contactBits(c);
  const maps = mapsHref(c);
  const i = c.identity;
  // Restaurant Classic styles its fields inline, with a line break after each label.
  const inline = !!look.classic?.inlineForm;
  const br = inline ? '<br>' : '', fs = inline ? ' style="width:100%;padding:10px;border:1px solid var(--line);border-radius:var(--radius,var(--field-radius,8px));background:var(--card,#fff);color:var(--ink)"' : '';   // builder item 473: the same field as every form's
  // builder item 555: a health practice's page asks for a call back (callBackForm, above), never a message.
  // Builder item 828 (live check, Dec 21): either form looked unlike the site's other forms; both wear the forms' own
  // class, so the stylesheet's field rules for forms (lib/site_blocks.ts) draw their boxes as a Form section's are.
  // Not the forms' inline style block: it would take the Contact page past its page weight (builder item 211).
  const form = site.formEndpoint && isHealthPractice(c.settings?.industry)
    ? callBackForm(site.formEndpoint, br, fs)
    : site.formEndpoint
    ? `<form method="post" action="${attr(site.formEndpoint)}" class="card presence-form" style="margin-top:24px" data-one-of="email phone">
<h2>Send us a message</h2>
<input type="hidden" name="form_kind" value="contact">
<input type="hidden" name="source_page" value="/contact/">
<p class="hp" aria-hidden="true"><label for="f-hp">Leave this field empty</label><input id="f-hp" name="_hp" tabindex="-1" autocomplete="off"></p>
<p><label for="f-name">Your name</label>${br}<input id="f-name" name="name" required maxlength="120"${fs}></p>
<p class="f-one" id="f-one">Leave an email or a phone number, so we can reply.</p>
<p><label for="f-email">Email</label>${br}<input id="f-email" type="email" name="email" maxlength="254" autocomplete="email" inputmode="email" aria-describedby="f-one"${fs}></p>
<p><label for="f-phone">Phone</label>${br}<input id="f-phone" type="tel" name="phone" maxlength="40" autocomplete="tel" inputmode="tel" aria-describedby="f-one"${fs}></p>
<p><label for="f-msg">Message</label>${br}<textarea id="f-msg" name="message" required maxlength="2000" rows="5"${fs}></textarea></p>
<p style="font-size:.85rem;color:var(--soft)">Please don’t include sensitive personal, financial, or medical information.</p>
<button class="btn" type="submit">Send</button>
<noscript><p class="ff-noscript">Please call or email us; this form needs scripts turned on.</p></noscript></form>`
    : (mail ? `<p style="margin-top:18px"><a class="btn" href="mailto:${attr(i.email)}">Email us</a></p>` : '');
  return `<section class="block wrap built"><h1>Contact &amp; hours</h1>
<div class="cards"${inline ? '' : ' style="margin-top:8px"'}>
  <div class="card"><h2>${esc(words.reach)}</h2>${addr ? `<address>${addr}</address>` : ''}${areaBlock(c, words.where)}<p>${[tel, mail].filter(Boolean).join('<br>')}</p>${emergencyLine(c) ? `<p class="em-contact">${emergencyLine(c)}</p>` : ''}${maps ? `<p><a href="${attr(maps)}" rel="noopener">Get directions</a></p>` : ''}</div>
  <div class="card">${loc0(c) ? hoursTable(c, 'Hours') : ''}</div>${contactPlace(c, hoursTable)}
</div>${mapHtml}${form}</section>`;
}

/** "Nov 29, 2026": the day a post went out, on the business's own clock. Builder item 561: it was
 *  the day in London, so in California every post published after 4 PM showed tomorrow's date.
 *  The zone is the business's (its location's, Pacific when it has none, as its hours use); a zone
 *  the clock doesn't know gives the day in UTC, as before. Exported for its test. */
export function postDate(iso: string, zone?: string | null): string {
  const d = new Date(iso);
  let y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: String(zone || '').trim() || 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    if (get('year') && get('month') && get('day')) { y = get('year'); m = get('month') - 1; day = get('day'); }
  } catch { /* an unknown zone: the UTC day */ }
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m]} ${day}, ${y}`;
}

// Builder list item 40: the list, a page per category and the post are drawn once for every
// template (lib/post_render.ts); the template brings its photos, its dates and its cover's frame.
// Item 561: the dates are on the business's own day.
const postDraw = (look: TemplateLook, zone?: string | null, end = ''): PostDraw => ({ img, date: (iso: string) => postDate(iso, zone), prE, frame: look.postFrame, end });

// ═════════ the render function (the contract) ═════════

/** A template's render function: this drawing in the template's own look. */
export function makeRender(look: TemplateLook): RenderFn {
  const words: Words = { ...WORDS, ...(look.words || {}) };
  const classic = look.classic;
  return (snapshot: Snapshot, manifest, site: SiteConfig): FileMap => {
    // builder item 527: each list drawn to its limit (the first ones, the newest updates), so one
    // long list never stops a publish; the snapshot keeps every item (lib/site_limits.ts)
    const c = withinLimits(normalizeSnapshotContent(snapshot.content), manifest);
    const i = c.identity;
    const v = look.vocab || vocabFor(c.settings?.industry);   // THE industry realization
    const files: FileMap = {};

    // Append the dropdown-nav CSS only when the owner set a custom nav → sites without
    // one keep the exact same stylesheet + hash (byte-identical).
    // Item 330: the same for the three new openings: their rules ride only on a site drawn with one.
    const op = openingOf(c);
    // The openings per kind of business (lib/kind_openings.ts): a card on the welcome photo, the
    // colour panel's photo on the left, Type only on the page. Style settings; the first two's
    // rules ride only on a site drawn with them (the page's are Type only's own).
    const styleTokens: Record<string, string> = { ...((snapshot.dev_customization?.theme_tokens as Record<string, string> | undefined) || {}) };
    const cardKind = heroCardOf(c, styleTokens), left = op?.kind === 'panel' && styleTokens.hero_photo === 'left';
    const sides: OpeningSides = { left, page: op?.kind === 'type' && styleTokens.hero_band === 'off', face: headFace(snapshot.template_slug, styleTokens, op?.kind, snapshot.dev_customization?.custom_css) };
    // Item 297: the FAQ page and the Updates page exist only once they have something on them;
    // until then they are out of the menu (the owner's own menu too), the sitemap and the site.
    const hasFaq = c.faqs.length > 0, hasUpdates = c.posts.length > 0;
    const emptyPaths = new Set([...(hasFaq ? [] : ['/faq/']), ...(hasUpdates ? [] : ['/updates/'])]);
    const nav: Array<[string, string, string]> = [
      ['/', 'Home', 'home'], [v.offeringPath, v.offeringLabel, 'offerings'], ['/about/', 'About', 'about'],
      ...(hasFaq ? [['/faq/', 'FAQ', 'faq'] as [string, string, string]] : []), ...(hasUpdates ? [['/updates/', 'Updates', 'updates'] as [string, string, string]] : []), ['/contact/', 'Contact', 'contact'],
    ];
    if (emptyPaths.size && c.settings?.nav?.length) {
      const kept = c.settings.nav.map((it) => ({ ...it, ...(Array.isArray(it.children) ? { children: it.children.filter((k) => !emptyPaths.has(k.href)) } : {}) }))
        .filter((it) => !emptyPaths.has(it.href) && !(it.folder && !(it.children || []).length));
      c.settings.nav = kept.length ? kept : undefined;
    }
    // Multi-page: the owner's own pages join the main nav (after Contact), unless hidden.
    // (builder item 618: About's and Contact's companion page is drawn on them, at no address of its own)
    for (const cp of (c.settings?.pages || [])) { if (!cp.hideNav && !companionKind(cp)) nav.push([`/${cp.slug}/`, cp.title, `page:${cp.slug}`]); }
    // Builder item 470: where this site's header row stops fitting, from its own name, logo and links
    const logo = c.settings?.logo, brandMode = logo?.variants?.w400 && styleTokens.header_brand === 'logo' ? 'logo' : styleTokens.header_brand === 'name' ? 'name' : 'both';
    const logoH = /^\d{2}$/.test(styleTokens.logo_height || '') ? Number(styleTokens.logo_height) : 36;
    const logoW = logo?.variants?.w400 && brandMode !== 'name' ? Math.round(logoH * (logo.width && logo.height ? logo.width / logo.height : 3)) : 0;
    const labels = c.settings?.nav?.length ? c.settings.nav.map((it) => `${it.label || ''}${Array.isArray(it.children) && it.children.length ? ' ▾' : ''}`) : nav.map(([, label]) => label);
    const fold = foldWidth(look.header, labels, { name: brandMode === 'logo' ? '' : i.business_name, logo: logoW, search: styleTokens.site_search !== 'off', column: c.settings?.nav_style === 'centered', scale: Number(styleTokens.font_scale) || 1,
      button: c.settings?.nav_style === 'button' ? headerActionWords(c, look) : '' });   // builder item 476: the main button ends the row
    const longName = brandMode !== 'logo' && cellWords(i.business_name, esc) !== esc(i.business_name);   // builder item 968
    // builder item 1264: on a phone the logo is 44 high at most, and there a name without room beside it goes under it
    const stack = brandMode === 'both' && logoW ? stackAt(nameWidth(i.business_name, sides.face), { logo: Math.round(logoW * Math.min(1, 44 / logoH)), call: styleTokens.call_button !== 'off' && !!dialable(c), edge: (look.header || HEADER_ROW).edge, scale: Number(styleTokens.font_scale) || 1 }) : 0;
    const effCss = look.css + POST_CSS + PLACE_CSS + shellCss(fold) + (longName ? LONG_NAME_CSS : '') + stackCss(stack) + (c.settings?.nav?.length ? '\n' + NAV_DROPDOWN_CSS : '') + (op ? '\n' + openingCss(op.kind) : '')
      + (left ? PANEL_LEFT_CSS : '') + (cardKind ? HERO_CARD_CSS : '') + (c.settings?.footer?.columns?.length ? FOOT_COLS_CSS : '')   // builder item 622
      + (c.settings?.footer?.line ? FOOT_LINE_CSS : '')   // builder item 529
      + (c.settings?.nav_style === 'button' ? HEADER_BUTTON_CSS : c.settings?.nav_style === 'over' ? headerOverCss(fold) : '')   // builder item 476
      + (c.settings?.hero_layout === 'photo-light' ? HERO_LIGHT_CSS : '');   // builder item 476: the light veil's rules, only where drawn
    const cssPath = `/assets/site-${fnv(effCss)}.css`;
    files[`assets/site-${fnv(effCss)}.css`] = effCss;
    // Items 288 and 298: the site's one script file (the phone menu and the header's height, the
    // gallery's zoom view and the carousel's arrows), named by its hash like the stylesheet
    files[SITE_JS_PATH.slice(1)] = SITE_JS;

    // Item 379: a default title names the town, and a page describes itself in its own words
    const town = townOf(c);
    const siteTitle = i.seo_title || (town ? `${i.business_name} | ${town}` : i.business_name);
    const siteDesc = i.seo_description || i.short_description || i.description;   // item 127
    // The owner's chosen share image wins; then the cover (item 67), offerings, posts; then the logo
    const ogImg = c.settings?.og_image?.variants?.w1600
      || c.settings?.cover?.variants?.w1600
      || (bySort(c.offerings).find((o) => o.media)?.media?.variants?.w1600)
      || (c.posts.find((p) => p.hero)?.hero?.variants?.w1600)
      || c.settings?.logo?.variants?.w1600;
    // Item 379: every page carries a share picture: a page's own photo (a post's cover, the first
    // photo on an owner's page), else the site's above, else, for a site with no photo or logo at
    // all, a plain card in its colours with its name and town (lib/share_card.ts), named by what it
    // shows, so a new name is a new file. Slate keeps its own colours (render.ts FIXED_COLOR_TEMPLATES).
    let shareImg = ogImg || '';
    if (!shareImg) {
      const accent = (snapshot.template_slug !== 'slate' && normHex(styleTokens.accent)) || normHex(/--accent:\s*(#[0-9a-fA-F]{3,6})\b/.exec(look.critical + look.css)?.[1]);
      shareImg = `/assets/share-${fnv(`${SHARE_CARD_VERSION}|${i.business_name}|${town}|${accent}`)}.png`;
      files[shareImg.slice(1)] = shareCard({ name: i.business_name, town, accent });
    }

    // The announcement bar, with its expiry read against the snapshot's own time
    // …and up through the whole of its last day where the business is (builder item 735: it came off at 4 PM in Burbank)
    const ann = c.settings?.announcement, annEnds = barEnd(ann, c.locations);   // item 1007: the job that sends a site again reads the same moment
    const annLive = ann && ann.text && (!annEnds || annEnds > snapshot.created_at);
    const annHref = annLive && ann!.url ? safeHref(ann!.url) : '';
    const announce = annLive
      ? `<div class="annbar" role="status">${annHref ? `<a href="${attr(annHref)}">${esc(ann!.text)}</a>` : esc(ann!.text)}</div>` : '';
    const icon = c.settings?.logo?.variants?.w400 || '';   // the logo becomes the favicon when present
    // Items 295 and 296: the header's own choices live with the style settings (lib/devmode.ts)
    // Builder item 529: the copyright line says the year of this publish, in the business's own time zone;
    // Privacy goes to the owner's own page when it's on another website; the owner's own line and links follow
    // (a link to a page this site doesn't draw is left out, and the publish check says so)
    // (an address on this very site is none: forwarding /privacy/ there could send it round to itself)
    const hosts = (() => { try { return [new URL(site.baseUrl).hostname]; } catch { return []; } })();
    const ownPrivacy = privacyAway(c.settings?.privacy, hosts);
    const foot = { year: publishYear(snapshot.created_at, loc0(c)?.timezone), privacyAt: ownPrivacy || '/privacy/', links: drawnFooterLinks(c.settings?.footer?.links, sitePaths(c, v.offeringPath, hosts)), line: c.settings?.footer?.line || '' };
    const extras: Extras = { announce, icon, nav, tokens: styleTokens, fold, foot };

    // Phase SD: "Show this page on Google?" — noindex + sitemap exclusion per page,
    // and per-page search headline/description overrides. Plain choices, our plumbing.
    const noidx = new Set(c.settings?.pages_noindex || []);
    const healthSite = isHealthPractice(c.settings?.industry);   // builder item 555: its pages name no treatment
    // Builder item 695 (live check, Dec 21): a page hidden from Google takes what is under it along. With Updates
    // hidden, its posts and category pages leave the sitemap and the feed and say noindex too; visitors still read them.
    const postsOnGoogle = noidx.has('updates') ? [] : c.posts.filter((p) => !p.noindex);
    const pseo = c.settings?.page_seo || {};
    // Wave-1 G7: the same page_seo map now carries optional SHARE overrides — they
    // feed the og:/twitter: tags via the ONE shared seoHead; absent = same bytes.
    const seoOv = (key: string, title: string, description: string) => ({
      title: (pseo[key]?.title || '').trim() || title,
      description: (pseo[key]?.description || '').trim() || description,
      ...((pseo[key]?.share_title || '').trim() ? { shareTitle: String(pseo[key]?.share_title).trim() } : {}),
      ...((pseo[key]?.share_description || '').trim() ? { shareDescription: String(pseo[key]?.share_description).trim() } : {}),
      ...(pseo[key]?.share_image ? { shareImage: String(pseo[key]?.share_image) } : {}),
    });
    const markNoindex = (file: string) => { files[file] = (files[file] as string).replace('</title>', '</title>\n<meta name="robots" content="noindex">'); };

    const page = (path: string, opts: Omit<PageOpts, 'path'>) => {
      // Item 308: the first photo on a page is the main thing it paints; the publish asks for it at
      // once (lib/photo_files.ts eagerFirstPhoto). Drawn here it stays lazy, as the editor's canvas
      // draws each section on its own.
      const og = opts.ogImage || shareImg;   // item 379
      const html = shell(look, c, site, cssPath, { path, ...opts, ogImage: og, ...(!ogImg && og === shareImg ? { ogImageSize: [CARD_W, CARD_H] as [number, number] } : {}) }, extras);
      const file = path === '/' ? 'index.html' : `${path.replace(/^\/|\/$/g, '')}/index.html`;
      files[file] = html;
    };
    const postIndexBody = (cat: PostCategory | null = null) => postListBody(c, postDraw(look, loc0(c)?.timezone), cat);

    // Builder item 589: a quote form's "What do you need?" offers these (lib/forms.ts withServiceChoices)
    const services = bySort(c.offerings).map((o) => o.name);
    // Item 299: an event happens at the business's address unless it names its own place
    const l0 = loc0(c);
    // item 334: a business that goes to its customers lends no address to an event that has no place of its own
    // builder item 749: the map drawn of that address (lib/place_map.ts), for the Contact page and Map sections
    const placeMap = !goesOut(c) ? c.settings?.place_map?.image || undefined : undefined;
    const place = l0 && l0.address_line1 && !goesOut(c) ? { name: i.business_name, address: [l0.address_line1, l0.address_line2, l0.city, [l0.region, l0.postal_code].filter(Boolean).join(' ')].map((x) => String(x || '').trim()).filter(Boolean).join(', ') } : undefined;
    const blocks = renderSiteBlocks(withoutTreatmentNames(c.settings?.blocks, healthSite), { esc, attr, safeHref, formEndpoint: site.formEndpoint, bookEndpoint: site.bookEndpoint, services, now: snapshot.created_at, tz: siteZone(c.locations), src: c.settings?.blocks_src, place, placeMap });   // Phase T-BLOCKS (+ FB form blocks + BK booking + EXP window)
    const ldBiz = ldBusiness(c, site, v, !!classic?.reservations, ogImg || '');
    // Phase RV: fold the HONEST reviews schema (AggregateRating + Review, approved rows
    // only) onto the ONE business node — home only, where the reviews_wall is visible.
    const rSchema = reviewsSchema(c.settings?.blocks, snapshot.created_at, siteZone(c.locations));
    const ldBizHome = rSchema ? { ...ldBiz, ...rSchema } : ldBiz;
    page('/', { title: siteTitle, description: siteDesc, ...(i.short_description ? { shareDescription: i.short_description } : {}), ld: [ldBizHome, ...ldPlaces(c, site, v.schemaType), ldSite(c, site), ...blocks.flatMap((b) => (b.ld ? [b.ld] : []))], ogImage: ogImg, active: 'home', body: homeBody(look, c, v, words, blocks, op, cardKind ? heroCard(cardKind, c, v, site) : '', sides, styleTokens.open_now !== 'off') });
    page(v.offeringPath, { ...seoOv('offerings', `${v.offeringLabel} — ${i.business_name}${town ? `, ${town}` : ''}`, words.offeringsDescription(v.offeringLabel, i.business_name)), ld: [ldOfferings(c, site, v)], ogImage: ogImg, active: 'offerings', body: offeringsBody(look, c, v) });
    if (noidx.has('offerings')) markNoindex(`${v.offeringPath.replace(/^\/|\/$/g, '')}/index.html`);
    // Builder item 618: About and Contact keep their own words and take sections under them, from the
    // own page that serves each (its companion), drawn with the same engine and stamps as any page's.
    const more = (kind: 'about' | 'contact') => {
      const cp = (c.settings?.pages || []).find((p) => companionKind(p) === kind);
      const bl = cp ? renderSiteBlocks(withoutTreatmentNames(cp.blocks, healthSite), { esc, attr, safeHref, formEndpoint: site.formEndpoint, bookEndpoint: site.bookEndpoint, services, now: snapshot.created_at, tz: siteZone(c.locations), src: cp.blocks_src, place, placeMap }) : [];
      return { html: bl.map((b) => b.html).join(''), ld: bl.flatMap((b) => (b.ld ? [b.ld] : [])) };
    };
    const aboutMore = more('about'), contactMore = more('contact');
    // builder item 749 (review Dec 13, 11 #9): the Contact page shows the map of the address, under the
    // address and hours, unless its own sections already hold a map
    const contactHasMap = (c.settings?.pages || []).some((p) => companionKind(p) === 'contact' && (p.blocks || []).some((b) => b && b.type === 'map'));
    const contactMap = placeMap && place && !contactHasMap
      ? (renderSiteBlocks([{ type: 'map', title: 'Find us', image: null } as SiteBlock], { esc, attr, safeHref, place, placeMap, noDds: true })[0]?.html || '')
        .replace(/^<section\b[^>]*>/, '<div class="block-map ct-map" style="margin-top:24px">').replace(/<\/section>$/, '</div>')   // the space above it that the form has
      : '';
    page('/about/', { ...seoOv('about', `About — ${i.business_name}`, plainWords(i.story) || plainWords(`${i.business_name}${town ? ` in ${town}` : ''}. ${i.description || ''}`)), ld: [ldCrumbs(site, [[i.business_name, '/'], ['About', '/about/']]), ...aboutMore.ld], active: 'about', body: aboutBody(c, words, headFace(snapshot.template_slug, styleTokens, '', snapshot.dev_customization?.custom_css)) + aboutMore.html });
    if (noidx.has('about')) markNoindex('about/index.html');
    if (hasFaq) {
      page('/faq/', { ...seoOv('faq', `FAQ — ${i.business_name}`, `Answers to common questions about ${i.business_name}.`), ld: [ldFaq(c)], active: 'faq', body: faqBody(c) });
      if (noidx.has('faq')) markNoindex('faq/index.html');
    }
    page('/contact/', { ...seoOv('contact', `Contact & Hours — ${i.business_name}`, goesOut(c) ? `Phone, hours and the places ${i.business_name} serves.` : words.contactDescription(i.business_name)), ld: [ldBiz, ...ldPlaces(c, site, v.schemaType), ...contactMore.ld], active: 'contact', body: contactBody(look, c, site, words, contactMap) + contactMore.html });
    if (noidx.has('contact')) markNoindex('contact/index.html');
    page('/thanks/', { title: `Thank you — ${i.business_name}`, description: `Your message to ${i.business_name} was sent.`, ld: [], active: 'contact', body: band(look, `<h1>Thank you — your message was sent.</h1><p class="tagline">${esc(i.business_name)} will get back to you soon.</p><div class="cta-row"><a class="btn" href="/">Back to the site</a></div>`) });
    files['thanks/index.html'] = (files['thanks/index.html'] as string).replace('</title>', '</title>\n<meta name="robots" content="noindex">');
    // item 62: where a message that didn't send lands — it says why and goes back to the form with the words kept
    page('/not-sent/', { title: `Not sent — ${i.business_name}`, description: `Your message to ${i.business_name} didn’t send.`, ld: [], active: 'contact', body: band(look, notSentInner()) });
    files['not-sent/index.html'] = (files['not-sent/index.html'] as string).replace('</title>', '</title>\n<meta name="robots" content="noindex">');
    // Phase Q (FD-M3): the generated legal foundation — facts-true, the owner never writes legal HTML
    // builder item 529: not when the owner's own privacy page is on another website; /privacy/ forwards there (below)
    // and the owner's own words at the written page's end
    if (!ownPrivacy) page('/privacy/', { title: `Privacy — ${i.business_name}`, description: `How ${i.business_name} handles your information.`, ld: [], active: '', body: withOwnWords(privacyBody(c, todayIn(snapshot.created_at, siteZone(c.locations)) || snapshot.created_at.slice(0, 10), site), c.settings?.privacy?.words, esc) });
    page('/accessibility/', { title: `Accessibility — ${i.business_name}`, description: `Accessibility at ${i.business_name}.`,   /* builder item 475: "Golden Hour Events’s" */ ld: [], active: '', body: accessibilityBody(c) });
    // Item 300: the list pages at 20 (/updates/page/2/ …), every list page names the feed, and a
    // post shares as an article. Item 297: no Updates pages at all until there is a post.
    const listPages: string[] = [];
    const listPage = (cat: PostCategory | null, n: number, total: number) => {
      const path = postListPath(cat, n);
      const suffix = n > 1 ? ` (page ${n} of ${total})` : '';
      page(path, cat
        ? { title: `${cat.name}${suffix} — ${i.business_name}`, description: `${cat.name}: news and updates from ${i.business_name}.`, ld: [ldCrumbs(site, [[i.business_name, '/'], ['Updates', '/updates/'], [cat.name, categoryPath(cat)]])], active: 'updates', feed: true, body: postListBody(c, postDraw(look, loc0(c)?.timezone), cat, n) }
        : { ...seoOv('updates', `Updates${suffix} — ${i.business_name}`, `News and updates from ${i.business_name}.`), ld: [], active: 'updates', feed: true, body: postListBody(c, postDraw(look, loc0(c)?.timezone), null, n) });
      if (noidx.has('updates')) markNoindex(`${path.slice(1)}index.html`);
      listPages.push(path);
    };
    if (hasUpdates) {
      const total = postPageCount(c.posts.length);
      for (let n = 1; n <= total; n++) listPage(null, n, total);
      for (const p of c.posts) {
        page(`/updates/${p.slug}/`, {
          title: `${p.title} — ${i.business_name}`, description: p.excerpt || postWords(p.body_md) || siteDesc,   // builder item 475: a post's own words, not the home page's
          ld: [ldCrumbs(site, [[i.business_name, '/'], ['Updates', '/updates/'], [p.title, `/updates/${p.slug}/`]]), postLd(site, i.business_name, p, ogImg)],
          ogImage: p.hero?.variants?.w1600, active: 'updates', ogType: 'article', published: p.published_at, feed: true, body: postPageBody(c, p, postDraw(look, loc0(c)?.timezone, endAction(c, v))),   // builder item 474: a post ends with the site's main action
        });
        if (p.noindex || noidx.has('updates')) markNoindex(`updates/${p.slug}/index.html`);
      }
      // Builder list item 40: a page per category, listed like the Updates page
      for (const cat of postCategories(c)) {
        const total = postPageCount(c.posts.filter((p) => p.category?.id === cat.id).length);
        for (let n = 1; n <= total; n++) listPage(cat, n, total);
      }
    }

    // Multi-page: the owner's own pages, each rendered with the SAME shell/nav/footer
    // and the shared block engine — so a custom page is a first-class page of the site.
    // (Their slugs never take a built-in page's: lib/page_ops.ts RESERVED_PAGE_SLUGS.)
    // builder item 747 (review Dec 13, 25 #20i): a reviews wall on a page of its own (the ready-made
    // Reviews page) told Google nothing, since only the home page's was read. With none on the home
    // page, the first own page with one carries the business with its reviews.
    let reviewsShown = !!rSchema;
    for (const cp of (c.settings?.pages || [])) {
      if (companionKind(cp)) continue;   // builder item 618: drawn on About or Contact, above
      const cblocks = renderSiteBlocks(withoutTreatmentNames(cp.blocks, healthSite), { esc, attr, safeHref, formEndpoint: site.formEndpoint, bookEndpoint: site.bookEndpoint, services, now: snapshot.created_at, tz: siteZone(c.locations), src: cp.blocks_src, place, placeMap });
      const cpReviews = reviewsShown ? null : reviewsSchema(cp.blocks, snapshot.created_at, siteZone(c.locations));
      if (cpReviews) reviewsShown = true;
      page(`/${cp.slug}/`, {
        ...seoOv(`page:${cp.slug}`, `${cp.title} — ${i.business_name}`, pageWords(ownWords(cp.blocks)) || `${cp.title} at ${i.business_name}${town ? ` in ${town}` : ''}.`),
        ogImage: firstPhoto(cp.blocks),
        ld: [ldCrumbs(site, [[i.business_name, '/'], [cp.title, `/${cp.slug}/`]]), ...(cpReviews ? [{ ...ldBiz, ...cpReviews }] : []), ...cblocks.flatMap((b) => (b.ld ? [b.ld] : []))],
        active: `page:${cp.slug}`,
        body: `${band(look, `<h1>${esc(cp.title)}</h1>`)}${cblocks.map((b, k) => (k ? b.html : onceNamed(b.html, cp.title))).join('')}`,
      });
      if (noidx.has(`page:${cp.slug}`)) markNoindex(`${cp.slug}/index.html`);
    }

    // Phase SEARCH: static, privacy-safe on-site search — the site's own content
    // index (zero external origins, no outside trackers) + a calm results page whose
    // first-party inline script filters it client-side. Kept out of the sitemap +
    // noindexed (a thin utility page).
    files['search-index.json'] = searchIndexJson(c, { offeringPath: v.offeringPath, offeringLabel: v.offeringLabel });
    page('/search/', { title: `Search — ${i.business_name}`, description: `Search ${i.business_name}.`, ld: [], active: '', body: searchPageBody(esc, { offeringPath: v.offeringPath, offeringLabel: v.offeringLabel, faqPage: hasFaq, updatesPage: hasUpdates }) + searchClientScript() });
    markNoindex('search/index.html');

    files['404.html'] = shell(look, c, site, cssPath, {
      path: '/404.html', title: `Page not found — ${i.business_name}`, description: siteDesc, ld: [], active: '',
      body: band(look, `<h1>That page isn’t here</h1><p class="tagline">The page you’re after may have moved.</p><div class="cta-row"><a class="btn" href="/">${rowWords(`Back to ${i.business_name}`)}</a><a class="btn ghost" href="${attr(v.offeringPath)}">${esc(words.seeOfferings(v.offeringLabel))}</a></div>`),
    }, extras);

    // Item 291: a site that takes bookings ships the month its widget loads at the "pick a day" step
    if (Object.values(files).some((h) => typeof h === 'string' && h.includes('<div class="booking-widget" data-book='))) for (const [path, js] of Object.entries(BOOKING_FILES)) files[path.slice(1)] = js;   // builder item 471: the widget's script and its month file

    const initial = classic?.files.initial || 'B';
    const letter = (i.business_name || initial).trim()[0]?.toUpperCase() || initial;
    files['favicon.svg'] = look.favicon(esc(letter));

    // item 99: no page records when it last changed, so only a post (its own date) carries one
    const lastmod = '';
    const KEY_PATHS: Array<[string, string]> = [['offerings', v.offeringPath], ['about', '/about/'], ...(hasFaq ? [['faq', '/faq/'] as [string, string]] : []), ['contact', '/contact/']];
    const urls: Array<{ loc: string; lastmod: string }> = [{ loc: '/', lastmod }, ...KEY_PATHS.filter(([k]) => !noidx.has(k)).map(([, p]) => ({ loc: p, lastmod })), ...(noidx.has('updates') ? [] : listPages.map((p) => ({ loc: p, lastmod }))), ...(ownPrivacy ? [] : [{ loc: '/privacy/', lastmod }]), { loc: '/accessibility/', lastmod }, ...postsOnGoogle.map((p) => ({ loc: `/updates/${p.slug}/`, lastmod: String(p.published_at || snapshot.created_at).slice(0, 10) })), ...(c.settings?.pages || []).filter((cp) => !noidx.has(`page:${cp.slug}`) && !companionKind(cp)).map((cp) => ({ loc: `/${cp.slug}/`, lastmod }))];
    const indent = classic ? '  ' : '';
    files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `${indent}<url><loc>${esc(site.baseUrl + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
    files['robots.txt'] = classic ? `User-agent: *\nAllow: /\n\nSitemap: ${site.baseUrl}/sitemap.xml\n` : `User-agent: *\nAllow: /\nDisallow: /thanks/\nDisallow: /not-sent/\n\nSitemap: ${site.baseUrl}/sitemap.xml\n`;
    // RSS feed for /updates/ — subscribers + SEO (a WordPress default the SMB builders lack)
    {
      const feedItems = postsOnGoogle.slice(0, 20).map((p) => {
        const link = esc(site.baseUrl + `/updates/${p.slug}/`);
        const pub = p.published_at ? `<pubDate>${new Date(p.published_at).toUTCString()}</pubDate>` : '';
        const desc = p.excerpt ? `<description>${esc(p.excerpt)}</description>` : '';
        const cats = [...(p.category ? [p.category.name] : []), ...normalizeTags(p.tags)].map((t) => `<category>${esc(t)}</category>`).join('');
        return `<item><title>${esc(p.title || 'Update')}</title><link>${link}</link><guid>${link}</guid>${pub}${cats}${desc}</item>`;
      }).join('');
      files['feed.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(i.business_name)} — Updates</title><link>${esc(site.baseUrl + '/updates/')}</link><description>${esc('Latest updates from ' + i.business_name)}</description>${feedItems}</channel></rss>\n`;
    }

    // Item 270: real 301s on Netlify, forced (the `!`), so the forward answers even where a file
    // sits at the old address. Until Nov 22 2026 seven templates also wrote a small refresh page at
    // the old address; Netlify serves a file over an unforced rule, so that page could answer in
    // place of the 301. No refresh page is written any more.
    // Builder item 524: a "?" forward names the words after the "?", a folder rule sends a whole
    // old folder on, and the host reads the lines in order (the first match wins): "?" forwards,
    // then plain ones, then folders. A plain forward is the same line as before.
    // Builder item 529: with the owner's own privacy page on another website, the old address forwards there,
    // first, so a link to /privacy/ (the cookie notice's, an old email's, Google's) still finds a privacy page
    // (without a #part, which a forward file could read as the start of a note)
    const _redir = [...(ownPrivacy ? [forwardLine('/privacy/', ownPrivacy.replace(/#.*$/, ''))] : []), ...orderForwards(c.redirects || []).map((r) => forwardLine(r.from_path, r.to_path))].join('\n');
    files['_redirects'] = _redir ? _redir + '\n' : '';
    if (classic) files['_headers'] = classic.files.headers;

    return files;
  };
}
