// ── The phone bar: Call, Directions, Hours and Email along the bottom of every page, on phones only (builder list item 122, Nov 2026) ──
// One choice turns it on, Light or Dark (the style setting phone_bar, lib/devmode.ts); with
// none, or Off, every page is left exactly as it was. The buttons come from the business
// details, and each shows only when there's something behind it: a number to call, an address
// to go to, opening hours to read, an email to write to. Hours opens a small tray with the
// week, and any special date still to come (builder item 432). Every page that shows the site's footer gets the bar (a page that hides its footer
// hides this too), drawn after the template, so all eight templates carry it alike. On a
// wider screen, and on paper, it isn't shown. This file imports nothing, so a browser spec
// can draw a page with it and reach only this file.
type FileMap = Record<string, string | Uint8Array>;
interface Interval { open: string; close: string }
interface Details {
  identity?: { phone?: string; email?: string } | null;
  locations?: Array<{
    address_line1?: string; address_line2?: string; city?: string; region?: string; postal_code?: string; goes_to_customers?: boolean; hours_mode?: string;
    phone?: string; timezone?: string; hours?: Array<{ day: string; closed?: boolean; intervals?: Interval[] }>;
    holiday_exceptions?: Array<{ date: string; label?: string; closed?: boolean; intervals?: Interval[] }>;
    temporarily_closed?: boolean; temporarily_closed_note?: string;
  }> | null;
}
export interface BarButton { key: 'call' | 'directions' | 'hours' | 'email'; label: string; href?: string }

export const PHONE_BARS = ['off', 'light', 'dark'] as const;
const BAR_H = 64;   // px, the bar's height above the phone's own home strip
const DAYS: Array<[string, string]> = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ICONS: Record<BarButton['key'], string> = {
  call: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  directions: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  hours: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
};

/** The setting as stored: 'light' or 'dark', else null (off). Pure. */
export function phoneBarOf(raw: unknown): 'light' | 'dark' | null {
  return raw === 'light' || raw === 'dark' ? raw : null;
}

// ── The number a Call link dials (review Dec 13, 02 #5) ──
// Every Call link once kept only the digits of the phone box, each in its own way: "(818) 555-0147
// ext. 12" dialled 818555014712 from one link and 8185550147 from another on the same site,
// "1-800-GO-PLUMB" dialled 1800, and "818.555.0147 or 818.555.0199" one 20-digit number. This is
// the one rule every Call link on a published site follows: the first number in the box. A second
// number (after "or", "and", "/", "," or ";"), an extension ("ext", "x 12", "#2") and any words after
// the number are left out; a label before it ("Tel:") is skipped; a vanity number's capital letters
// become the keypad's digits; a "+" counts only at the start. A number has 10 digits, or 11 when it
// starts with 1 or +1 (the US and Canada); with another "+", or a 0 in front, up to 15. Fewer than 7
// digits is no number. Builder item 1099 (Dec 27): a number is dialled whole or not at all. One with
// too many digits was cut to fit, so 442079460958, from abroad with no "+", rang 442-079-4609, a
// stranger; so did "24/7 818-555-0142". Now "24/7" and "24 hr" are left out, and a number we still
// can't be sure of is '': the page shows it as words, with no link. Pure.
const KEYPAD = 'ABC2DEF3GHI4JKL5MNO6PQRS7TUV8WXYZ9'.match(/[A-Z]+\d/g)!.reduce((m, g) => { for (const ch of g.slice(0, -1)) m[ch] = g.slice(-1); return m; }, {} as Record<string, string>);
const ALL_HOURS = /(?<![\d+.-])24(?:\s*[\/-]\s*7(?:\s*\/\s*365)?|[\s-]?h(?:(?:ou)?rs?)?)(?![a-z\d])/gi;
// A dot in the middle, or a bullet, is a US number's own when it stands between all its groups, spaced alike
// (818·555·0142, (818) • 555 • 0142), and so is one in a number that starts with a "+" (+61·412·345·678). Any
// other parts the number from the words beside it, as in 555-0142 • 2 locations.
const OWN_DOTS = /(?<!\d)(?:\(\d{3}\)\s?|(?:1\s?[\u00b7\u2022]\s?)?\(?\d{3}\)?(\s?)[\u00b7\u2022]\1)\d{3}(\s?)[\u00b7\u2022]\2\d{4}(?!\d)|\+\d{1,3}(?:[\u00b7\u2022]\d{2,4}){2,4}(?![\u00b7\u2022]?\d|\s?[A-Za-z])/g;
/** The text with a number's own dots as hyphens, so that a dot that is left is a mark between two things. Pure. */
export const ownDots = (s: string): string => s.replace(OWN_DOTS, (m) => m.replace(/[\u00b7\u2022]/g, '-'));
export function dialNumber(raw: unknown): string {
  // every dash a phone box may hold (en and em dashes, the non-breaking hyphen, a minus sign) is a hyphen
  // and so are a number's own dots; the marks nobody sees that a number copied from a Mac's or an
  // iPhone's Contacts comes with are left out. "24/7" is part of the number when a number has begun: (818) 24-7-HELP
  const s = ownDots(String(raw ?? '').slice(0, 100).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-'))
    .replace(ALL_HOURS, (m, i, all) => { const n = all.slice(0, i).replace(/\D/g, '').length; return n && n < 7 ? m : ' '; });
  const at = s.search(/[+\d]/);
  if (at < 0) return '';
  const plus = s[at] === '+';
  // the first number only: cut at a second one, an extension, a time (555-0142 8:30-5), or a mark that starts something else; a
  // slash cuts only with a space beside it ("818-555-0147 / 818-555-0199"), as "818/555-0147" is one number
  let one = s.slice(at + (plus ? 1 : 0)).split(/\s(?:or|and|&)\s|\s\/|\/\s|[,;|#:?!\u00b7\u2022]|(?<!\d)\d{1,2}(?=:\d\d)|(?<![A-Za-z])ext(?:n|ension)?(?![A-Za-z])|(?<![A-Za-z])x(?=\s*\.?\s*\d)/i)[0];
  // "+44 (0)20": the 0 in brackets is for calls inside that country only (Italy's is always dialled)
  if (plus || one.startsWith('00')) one = one.replace(/^((?:00)?(?!39\D)\d{1,3})\s*\(0\)/, '$1 ');
  const parts = one.split(/[\s().\-\/]+/).filter(Boolean), ends: number[] = [];
  let d = '', letters = false;
  for (const [i, part] of parts.entries()) {
    // by the first digit, which may stand in this very piece
    const first = (d || part)[0], us = first === '1' || (!plus && first !== '0'), max = !us ? 15 : first === '1' ? 11 : 10;
    const spelled = us && (d ? d.length >= 3 && (first === '1' || d.length < 7) : /^1?\d{3}[A-Z]/.test(part));   // 1-800-GO-PLUMB, not the word after 555-0142
    if (/^(?=.*\d)(?=.*O)[O\d]+$/.test(part)) return '';   // 555-O142: a letter O typed for a 0
    if (/^\d+$/.test(part)) d += part;
    else if (spelled && /^[A-Z\d]+$/.test(part)) { letters = true; d = (d + [...part].map((ch) => KEYPAD[ch] || ch).join('')).slice(0, max); }   // letters to spare aren't dialled
    else break;   // words after the number
    if (d.length > max) return '';   // too many digits to be one number: which of them to dial, nobody can say
    if (d.length === max) {
      // more digits after a whole number: it is the first of two only when it is written as one, 818 555 0142 or 1-800-GO-PLUMB
      if (/^\d/.test(parts[i + 1] || '') && !letters && !(us && ends.every((n) => (first === '1' ? [1, 4, 7] : [3, 6]).includes(n)))) return '';
      break;
    }
    ends.push(d.length);
  }
  if (d[0] === '1' && d.length < (letters ? 11 : 10)) return '';   // 1-800-GOT junk: only half of it is spelled for the keypad; 1-818-555-0142* is 1818555 up to the mark
  return d.length >= 7 ? (plus ? '+' : '') + d : '';
}
/** The page's own link to it: "tel:" and the number, or '' with none. Pure. */
export const telLink = (raw: unknown): string => { const d = dialNumber(raw); return d ? `tel:${d}` : ''; };

// The number to dial: the location's own if it has one (as the templates' footers do), else
// the main one, by the rule above. Builder item 469: the header's Call button and the menu's
// Call row dial the same number (lib/template_kit.ts).
export function dialable(c: Details | null | undefined): string {
  const loc = (c?.locations || [])[0] || {};
  return dialNumber(String(loc.phone || c?.identity?.phone || '').trim());
}

/** The bar's buttons for these business details, in order. Pure. */
export function phoneBarButtons(c: Details | null | undefined): BarButton[] {
  const out: BarButton[] = [];
  const loc = (c?.locations || [])[0] || {};
  const tel = dialable(c);
  if (tel) out.push({ key: 'call', label: 'Call', href: 'tel:' + tel });
  const line1 = String(loc.address_line1 || '').trim();
  // builder list item 334: a business that goes to its customers has nowhere to drive to
  if (line1 && loc.goes_to_customers !== true) {
    const place = [line1, loc.address_line2, loc.city, [loc.region, loc.postal_code].map((x) => String(x || '').trim()).filter(Boolean).join(' ')]
      .map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    out.push({ key: 'directions', label: 'Directions', href: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(place) });
  }
  // builder item 472: open 24 hours has hours to show; by appointment has none
  if (loc.temporarily_closed || (loc.hours_mode !== 'appointment' && (loc.hours_mode === 'always' || (loc.hours || []).some((d) => !d.closed && (d.intervals || []).length)))) out.push({ key: 'hours', label: 'Hours' });
  const email = String(c?.identity?.email || '').trim();
  if (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email)) out.push({ key: 'email', label: 'Email', href: 'mailto:' + email });
  return out;
}

// 9am, 5:30pm: the way the templates write a time
export function fmtTime(t: string): string {
  const [h, m] = String(t).split(':').map(Number);
  if (!Number.isFinite(h)) return esc(t);
  const am = h < 12 || h === 24; const hr = ((h + 11) % 12) + 1;
  return `${hr}${m ? ':' + String(m).padStart(2, '0') : ''}${am ? 'am' : 'pm'}`;
}

// Builder item 867: a day open from midnight to midnight read "12am–12am" on the page, in this bar's tray and in the
// change list. It is the whole day (so is midnight to 11:59pm), and Google wants it as 00:00 to 23:59 (item 723).
/** Pure: is this opening the whole day? Only from midnight: 9am to 9am isn't one. */
export const isAllDay = (i: Interval): boolean => i.open === '00:00' && (i.close === '00:00' || i.close === '23:59');
/** One day's openings in words: "9am–12pm, 1pm–5pm", "Open 24 hours", "Closed" with none. Pure. */
export const hoursWords = (iv: Interval[] | null | undefined): string =>
  !iv || !iv.length ? 'Closed' : iv.some(isAllDay) ? 'Open 24 hours' : iv.map((i) => `${fmtTime(i.open)}–${fmtTime(i.close)}`).join(', ');

// "Thu Nov 26", the way the templates write a special date (template_kit.ts dayDate); this file imports nothing
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dateWords(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 ? `${WEEKDAY[d.getUTCDay()]} ${MONTH[d.getUTCMonth()]} ${d.getUTCDate()}` : '';
}

// The tray behind Hours: the week, or that the business is closed for now. Under the week, each
// special date still to come (lib/special_dates.ts left out the ones gone by), its note under it.
function hoursTray(c: Details | null | undefined): string {
  const loc = (c?.locations || [])[0] || {};
  if (loc.temporarily_closed) {
    const note = String(loc.temporarily_closed_note || '').trim();
    return `<div class="dds-pb-tray"><p class="dds-pb-h">Temporarily closed</p>${note ? `<p>${esc(note)}</p>` : ''}</div>`;
  }
  const byDay = new Map((loc.hours || []).map((d) => [d.day, d]));
  const rows = DAYS.map(([k, name]) => {
    const d = byDay.get(k);
    const val = loc.hours_mode === 'always' ? 'Open 24 hours' : !d || d.closed ? 'Closed' : hoursWords(d.intervals);
    return `<tr data-day="${k}"><th scope="row">${name}</th><td>${esc(val)}</td></tr>`;
  }).join('');
  const tz = String(loc.timezone || '').trim();
  const special = (loc.holiday_exceptions || []).map((e) => {
    const when = dateWords(String(e?.date || ''));
    if (!when) return '';
    const val = e.closed ? 'Closed' : hoursWords(e.intervals);
    const note = String(e.label || '').trim();
    return `<tr data-date="${esc(e.date)}"><th scope="row">${when}${note ? `<span class="dds-pb-note">${esc(note)}</span>` : ''}</th><td>${esc(val)}</td></tr>`;
  }).join('');
  return `<div class="dds-pb-tray"${tz ? ` data-tz="${esc(tz)}"` : ''}><p class="dds-pb-h">Opening hours</p><table><tbody>${rows}</tbody></table>`
    + (special ? `<p class="dds-pb-h dds-pb-sh">Special hours</p><table class="dds-pb-sd"><tbody>${special}</tbody></table>` : '') + '</div>';
}

/** The bar's markup for these details, or '' when there's nothing to put on it. Pure. */
export function phoneBarHtml(c: Details | null | undefined): string {
  const buttons = phoneBarButtons(c);
  if (!buttons.length) return '';
  const icon = (k: BarButton['key']) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[k]}</svg>`;
  return '<div class="dds-pb-gap" aria-hidden="true"></div><nav class="dds-phonebar" aria-label="Call, find or write to us">' + buttons.map((b) =>
    b.key === 'hours'
      ? `<details class="dds-pb-hours"><summary>${icon('hours')}Hours</summary>${hoursTray(c)}</details>`
      : `<a href="${esc(b.href!)}"${b.key === 'directions' ? ' target="_blank" rel="noopener"' : ''}>${icon(b.key)}${b.label}</a>`).join('') + '</nav>';
}

// A hex colour as [r, g, b], or null. #rgb, #rgba, #rrggbb and #rrggbbaa, as the accent token allows.
function rgbOf(hex: unknown): [number, number, number] | null {
  const m = /^#([0-9a-f]{3,8})$/i.exec(String(hex || '').trim());
  if (!m || ![3, 4, 6, 8].includes(m[1].length)) return null;
  const h = m[1].length <= 4 ? m[1].slice(0, 3).split('').map((x) => x + x).join('') : m[1].slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
function contrastOnWhite(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** The light bar's icon colour: the site's accent when it reads on white (3 to 1 or better),
 *  else the bar's own dark ink. Pure. */
export function lightIconColour(accent: unknown): string {
  const rgb = rgbOf(accent);
  return rgb && contrastOnWhite(rgb) >= 3 ? '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('') : INK;
}
const INK = '#1d1b19', DARK = '#201b17';

function css(mode: 'light' | 'dark', icon: string): string {
  const bg = mode === 'dark' ? DARK : '#fff', fg = mode === 'dark' ? '#fff' : INK, line = mode === 'dark' ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.09)';
  const safe = 'env(safe-area-inset-bottom,0px)';
  return '.dds-phonebar,.dds-pb-gap{display:none}@media screen and (max-width:720px){'
    + `.dds-pb-gap{display:block;height:calc(${BAR_H}px + ${safe})}`
    + `.dds-phonebar{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;box-sizing:border-box;height:calc(${BAR_H}px + ${safe});margin:0;padding:0 4px ${safe};`
    + `background:${bg};color:${fg};border-top:1px solid ${line};box-shadow:0 -6px 20px rgba(0,0,0,.08);font-family:inherit}`
    + '.dds-phonebar>a,.dds-pb-hours{flex:1 1 0;min-width:0}'
    + `.dds-phonebar>a,.dds-pb-hours>summary{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;height:${BAR_H}px;color:inherit;`
    + 'font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;letter-spacing:.01em;text-decoration:none;cursor:pointer;list-style:none;-webkit-tap-highlight-color:transparent}'
    + '.dds-pb-hours>summary::-webkit-details-marker{display:none}'
    + '.dds-phonebar>a:active,.dds-pb-hours>summary:active{opacity:.6}'
    + '.dds-phonebar>a:focus-visible,.dds-pb-hours>summary:focus-visible{outline:2px solid currentColor;outline-offset:-6px;border-radius:12px}'
    + `.dds-phonebar svg{width:22px;height:22px;fill:none;stroke:${icon};stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}`
    + `.dds-pb-tray{position:absolute;left:8px;right:8px;bottom:calc(100% + 8px);box-sizing:border-box;padding:14px 16px;border-radius:14px;background:${bg};color:${fg};`
    + `border:1px solid ${line};box-shadow:0 10px 32px rgba(0,0,0,.18);font-size:14px;line-height:1.5;text-align:left;max-height:calc(100vh - ${BAR_H + 40}px);overflow-y:auto}`
    + '.dds-pb-tray p{margin:0 0 6px}.dds-pb-tray .dds-pb-h{font-weight:700;margin-bottom:8px}'
    + '.dds-pb-tray table{width:100%;border-collapse:collapse}.dds-pb-tray th,.dds-pb-tray td{padding:3px 0;font-weight:400;text-align:left;vertical-align:top}'
    + '.dds-pb-tray td{text-align:right}.dds-pb-tray tr[data-today] th,.dds-pb-tray tr[data-today] td{font-weight:700}'
    + '.dds-pb-tray .dds-pb-sh{margin:12px 0 6px}.dds-pb-note{display:block;font-size:13px;opacity:.8}'
    // a draft's preview banner and its comments button sit above the bar, not on it
    + `.dds-phonebar~#presence-preview-badge{bottom:calc(${BAR_H}px + ${safe})!important}`
    + `.dds-phonebar~#presence-feedback-panel{bottom:calc(${BAR_H + 60}px + ${safe})}`
    + '}@media print{.dds-phonebar,.dds-pb-gap{display:none!important}}';
}

// Closes the tray on a tap elsewhere or Escape, and marks today's row in the business's own time zone.
// Item 432: a special date gone by there is taken away (the heading with the last one), and a special
// date that is today is marked in place of its weekday.
const JS = `(function(){var d=document.querySelector('.dds-pb-hours');if(!d)return;document.addEventListener('click',function(e){if(d.open&&!d.contains(e.target))d.open=false});document.addEventListener('keydown',function(e){if(e.key==='Escape'&&d.open){d.open=false;d.querySelector('summary').focus()}});try{var t=d.querySelector('[data-tz]'),z=t&&t.getAttribute('data-tz'),o={weekday:'short'};if(z)o.timeZone=z;var k=new Intl.DateTimeFormat('en-US',o).format(new Date()).slice(0,3).toLowerCase(),r=d.querySelector('tr[data-day="'+k+'"]');if(r)r.setAttribute('data-today','');var sd=d.querySelectorAll('tr[data-date]');if(sd.length){var n=new Date(z?new Date().toLocaleString('en-US',{timeZone:z}):Date.now()),ds=n.getFullYear()+'-'+('0'+(n.getMonth()+1)).slice(-2)+'-'+('0'+n.getDate()).slice(-2),left=0;for(var i=0;i<sd.length;i++){var v=sd[i].getAttribute('data-date');if(v<ds)sd[i].hidden=true;else{left++;if(v===ds){sd[i].setAttribute('data-today','');if(r)r.removeAttribute('data-today')}}}if(!left){var a=d.querySelector('.dds-pb-sd'),h=d.querySelector('.dds-pb-sh');if(a)a.hidden=true;if(h)h.hidden=true}}}catch(e){}})();`;

/** Every page that shows the site's footer, with the bar, for this choice, these details and
 *  this accent (the site's own, for the light bar's icons). Off, or nothing to put on the bar,
 *  leaves every page exactly as it was. Pure. */
export function applyPhoneBar(fileMap: FileMap, raw: unknown, details: Details | null | undefined, accent?: unknown): FileMap {
  const mode = phoneBarOf(raw);
  if (!mode) return fileMap;
  const bar = phoneBarHtml(details);
  if (!bar) return fileMap;
  const out: FileMap = {};
  for (const [path, html] of Object.entries(fileMap)) {
    if (typeof html !== 'string' || !path.endsWith('.html') || !html.includes('<footer class="site"') || !html.includes('</body>') || html.includes('class="dds-phonebar"')) { out[path] = html; continue; }
    // the accent the page itself carries, unless the owner picked their own
    const icon = mode === 'light' ? lightIconColour(rgbOf(accent) ? accent : (/--accent:\s*(#[0-9a-f]{3,8})\b/i.exec(html) || [])[1]) : '#fff';
    const style = `<style id="dds-phonebar-css">${css(mode, icon)}</style>`;
    const tail = bar + (bar.includes('dds-pb-hours') ? `<script id="dds-phonebar-js">${JS}</script>` : '');
    // replaced through a function, so a $ in an email or a note is never read as a pattern
    out[path] = (html.includes('</head>') ? html.replace('</head>', () => style + '</head>') : style + html).replace('</body>', () => tail + '</body>');
  }
  return out;
}
