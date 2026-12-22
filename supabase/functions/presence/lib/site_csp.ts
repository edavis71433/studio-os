// ── Item 144: the content rule each published site actually needs ────────────
// A module of its own so routes/publish.ts can call it from one new import line.
import { PUBLISHED_CSP_RESPONSE } from './security_headers.ts';
import { hostedName } from './site.ts';
import { sanitizeDevCss } from './devmode.ts';
import { frameSource } from './outside_tools.ts';

// PUBLISHED_CSP lets any script from any secure address run, and any script written
// into the page. Our pages need none of that: every script on a published site is one
// the renderer wrote into the page itself (the opening-hours line, the header, the
// forms, booking, the visit counter, a password page's lock), and they talk only to
// our server. So at publish each of those scripts is named by its fingerprint (a
// SHA-256 hash), and nothing else may run: a script slipped into a page later, by a
// bad embed or an edited file, is refused by the browser. Pictures may still come
// from any secure address (a developer block may show one); styles stay as they are.
//
// The pages keep their <meta> rule (unchanged bytes, unchanged canvas); the browser
// applies both, so the tighter header decides. A site whose pages load code from
// anywhere else (an ad tag the owner added, an outside script) or carry an inline
// event handler keeps PUBLISHED_CSP_RESPONSE as before, so nothing that works breaks.
type FileMap = Record<string, string | Uint8Array>;
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const isJs = (attrs: string) => {
  const t = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
  return t === '' || t === 'module' || /^(text|application)\/(java|ecma)script$/.test(t);
};
// Round eight, L05 #1: the developer's own CSS (lib/custom_css.ts) is drawn inside
// <style id="presence-dev"> (lib/render.ts). Whatever words it holds are style text to a
// browser, never a script or a handler: the block runs to its first `</style` end tag.
// Read as markup, a CSS comment holding `<script> https://…` swallowed the page's own next
// script (so it was never named) and loosened the whole site to PUBLISHED_CSP_RESPONSE,
// and `<a onmouseover=…>` in a comment did the same. So the scan reads each page without it.
const DEV_STYLE_RE = /<style id="presence-dev">[\s\S]*?(?:<\/style(?=[\s/>])|$)/gi;
const DEV_OPEN = '<style id="presence-dev">';
/** The page without the developer's block: exactly the drawn CSS when given (null when the block
 *  isn't it: nothing on that page is named), else as a browser reads it. */
function withoutDevStyle(html: string, css: string): string | null {
  const at = html.indexOf(DEV_OPEN);
  if (at < 0 || !css) return html.replace(DEV_STYLE_RE, '');
  const tail = `\n${css}</style>`;
  const end = html.indexOf(tail, at);
  const browserEnd = html.slice(at).search(/<\/style(?=[\s/>])/i);
  if (end < 0 || browserEnd < 0 || at + browserEnd !== end + tail.length - '</style>'.length) return null;
  return html.slice(0, at) + html.slice(end + tail.length);
}
/** Does any tag carry an on…= attribute? Each tag is read with its quoted values taken out. Pure. */
export function hasInlineHandler(html: string): boolean {
  for (const m of html.matchAll(/<[a-z][a-z0-9-]*\b[^>]*>/gi)) {
    if (/\son[a-z]+\s*=/i.test(m[0].replace(/"[^"]*"|'[^']*'/g, '""'))) return true;
  }
  return false;
}
/** Round eight, review L09 #15: did this site get the loose rule (its pages need outside code)?
 *  For Website health to say so. Pure. */
export const cspIsLoose = (csp: string): boolean => csp === PUBLISHED_CSP_RESPONSE;
async function sha256(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let s = ''; for (const b of d) s += String.fromCharCode(b);
  return btoa(s);
}

/** The rule for a site, from every page it ships. `frames` (builder item 554): the origins of the outside
 *  tools the studio names for the site (lib/outside_tools.ts toolOrigins). Builder item 290: a frame may load
 *  only from an address a press on one of these pages opens (its data-open), and only when that's one of those
 *  or on the built-in list (frameSource); a site whose pages open nothing gets no such place. `maps` holds the drawn pages and, when
 *  some are sealed behind a password, the sealed ones too: a sealed page's scripts run
 *  once it is opened, so they are named from its drawn copy. `server` is our functions'
 *  origin; `homes` the addresses the site answers on (a form's answer sends the visitor
 *  back to one of them). Returns PUBLISHED_CSP_RESPONSE when the pages need more. */
export async function publishedCspFor(maps: FileMap[], server: string, homes: string[] = [], frames: string[] = [], devCss: string | null = null): Promise<string> {
  const serverHost = server ? new URL(server).hostname : '';
  const hashes = new Set<string>(), places = new Set<string>();
  const css = devCss ? sanitizeDevCss(devCss) : '';   // the same cleaning the renderer gives it
  for (const map of maps) {
    for (const [path, drawn] of Object.entries(map)) {
      if (typeof drawn !== 'string' || !path.endsWith('.html')) continue;
      const contents = withoutDevStyle(drawn, css);
      if (contents === null) continue;   // never named, and never loosening the rule either
      // an inline handler (onclick=…) or a javascript: address can't be named by a hash. Round eight,
      // review L09 #15: looked for in each tag with its quoted values taken out, so words in a value
      // (alt="Buy one = get one") don't read as a handler and loosen the whole site's rule
      if (hasInlineHandler(contents) || /\b(href|src|action)\s*=\s*["']?\s*javascript:/i.test(contents)) return PUBLISHED_CSP_RESPONSE;
      for (const m of contents.matchAll(/\sdata-open="([^"]+)"/g)) { const at = frameSource(m[1].replace(/&amp;/g, '&'), frames); if (at) places.add(at); }
      for (const m of contents.matchAll(SCRIPT_RE)) {
        if (!isJs(m[1])) continue;   // JSON-LD and data blocks never run
        if (/\bsrc\s*=/i.test(m[1])) {
          const src = /\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1] ?? '';
          if (/^(https?:)?\/\//i.test(src)) return PUBLISHED_CSP_RESPONSE;   // a script from elsewhere
          continue;   // the site's own file: 'self'
        }
        const code = m[2].replace(/\r\n?/g, '\n');   // the browser reads line ends as \n
        for (const u of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) if (u[1].toLowerCase() !== serverHost) return PUBLISHED_CSP_RESPONSE;
        if (code.trim()) hashes.add(`'sha256-${await sha256(code)}'`);
      }
    }
  }
  const talk = [...new Set([server, ...homes].filter(Boolean))].join(' ');
  return [
    "default-src 'self'",
    `script-src 'self'${hashes.size ? ' ' + [...hashes].sort().join(' ') : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${server ? ' ' + server : ''}`,
    `form-action 'self'${talk ? ' ' + talk : ''}`,
    // builder items 554, 290: the videos and outside tools its pages can show, once pressed
    ...(places.size ? [`frame-src ${[...places].sort().join(' ')}`] : []),
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The addresses a site answers on, where a form's answer may send the visitor back:
 *  its own domain with and without www, and its Netlify address. */
export function siteHomes(site: { id?: string | null; custom_domain?: string | null; netlify_site_id?: string | null }): string[] {
  const out: string[] = [];
  const d = String(site?.custom_domain || '').toLowerCase();
  if (d) out.push(`https://${d}`, d.startsWith('www.') ? `https://${d.slice(4)}` : `https://www.${d}`);
  if (site?.id && site.netlify_site_id) out.push(`https://${hostedName(site.id)}.netlify.app`);
  return out;
}
