// ── lib/custom_css.ts — the Custom CSS safety boundary (Developer story, layer 1) ──
// A technical owner may restyle their OWN published marketing site with CSS. This
// sanitizer is the moat's non-negotiable safety contract: it must be IMPOSSIBLE for
// custom CSS to (a) break out of the <style> element into HTML/JS, (b) run script,
// or (c) leak a visitor's data to a third-party origin. The result is injected only
// into that owner's own single-tenant published site — worst case is a visual glitch
// on their own site, which is versioned with the snapshot and revertible. It never
// reaches the admin app or another tenant.
//
// Defense-in-depth: this runs at SAVE time AND again at RENDER time (the render
// pipeline never trusts stored values). It is the single hardened CSS-sanitizing
// path — lib/devmode.ts::sanitizeDevCss delegates here, so the render re-sanitize,
// the serializer's buildDevLayer, and the /dev/customization save all share it.
//
// Pure/deterministic given its inputs. The one environment read (the platform asset
// origin, mirroring injectAnalytics) only WIDENS what is allowed; when absent
// (tests/local) the sanitizer is strictly stricter, never less safe.

const MAX = 40_000; // ~40KB cap — hand-written site CSS never approaches this.

/** The platform's own asset/media origin (Supabase storage), reused from the same
 *  SUPABASE_URL the media pipeline (lib/media.ts) signs against. url()s to this
 *  origin are the site's own media and are allowed; everything cross-origin is
 *  blocked. Absent → only relative + data: pass (strictly safer). */
function platformOrigins(): string[] {
  let u = '';
  try { u = (typeof Deno !== 'undefined' && Deno?.env?.get('SUPABASE_URL')) || ''; } catch { /* env not granted → stricter */ }
  u = u.replace(/\/+$/, '').toLowerCase();
  return u ? [u] : [];
}

/** Is a single url() target allowed? Allowed = relative (root-relative `/…`,
 *  same-document `#…`, or schemeless `img/x.png`), a self-contained `data:` URI, or
 *  an http(s) URL on the platform's own asset origin. Blocked = protocol-relative
 *  `//host` (external), any non-data scheme (javascript:, vbscript:, file:, ftp:…),
 *  and any http(s) origin that is not ours (privacy / CSS-exfil channel). */
export function isAllowedCssUrl(rawInner: string): boolean {
  const s = String(rawInner).trim().replace(/^["']|["']$/g, '').trim();
  if (!s) return true;                       // empty url() — inert
  // Round eight, L05 #1: a browser reads `https\3a//elsewhere` as https://elsewhere. An address
  // holding an escape is refused rather than judged by how it looks before it is read.
  if (s.includes('\\')) return false;
  const low = s.toLowerCase();
  if (low.startsWith('data:')) return true;  // self-contained; makes no third-party request
  if (s.startsWith('#')) return true;        // same-document fragment (e.g. SVG filter ref)
  if (s.startsWith('//')) return false;      // protocol-relative → external origin
  if (s.startsWith('/')) return true;        // root-relative → same origin
  const scheme = low.match(/^([a-z][a-z0-9+.-]*):/);
  if (scheme) {
    if (scheme[1] === 'http' || scheme[1] === 'https') {
      return platformOrigins().some((o) => low === o || low.startsWith(o + '/'));
    }
    return false;                            // javascript:, vbscript:, file:, ftp:, mailto:, etc.
  }
  return true;                               // schemeless relative path → same origin
}

/** A CSS escape turned into the character it stands for, the way a browser reads it
 *  (CSS Syntax 3, "consume an escaped code point"): `\\75` is "u", `\\3a ` is ":", `\\r`
 *  is "r". Read once, as the browser does. Used to judge what CSS does, not to change it. */
export function decodeCssEscapes(s: string): string {
  return s.replace(/\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[\r\n\f])|([\s\S]))/g, (_m, hex, nl, ch) => {
    if (hex) {
      const cp = parseInt(hex, 16);
      return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? '\ufffd' : String.fromCodePoint(cp);
    }
    return nl ? '' : ch;   // a backslash before a line end continues a string; before anything else, it is that thing
  });
}

/** One pass of the rules below. Every replacement is shorter than what it replaces, so
 *  passes can be repeated until nothing changes. */
function cleanOnce(s: string): string {
  // 3) no external stylesheet pull
  s = s.replace(/@import[^;]*;?/gi, '');
  // 4) legacy script vectors (dead in modern engines — belt-and-suspenders for old
  //    ones). Word-boundary lookbehind so we never clip a legitimate property such
  //    as `scroll-behavior:` or an author class/name containing these substrings.
  s = s.replace(/(?<![\w-])expression\s*\(/gi, '(');
  s = s.replace(/(?<![\w-])behavior\s*:[^;}]*/gi, '');
  s = s.replace(/(?<![\w-])-moz-binding\s*:[^;}]*/gi, '');
  // 5) the functions that fetch an address written as a plain string, not in url():
  //    image-set("https://…") and its -webkit- twin, image("…"), src("…"). Round eight,
  //    L05 #1: they loaded a picture from any address. Their name goes, so the value is
  //    invalid and the browser drops it (an image-set of our own pictures goes too:
  //    write each as url(), which is checked).
  s = s.replace(/[\w-]*(?:image-set|image|src)\(/gi, '(');
  // 6) url() origin gate — blank anything that could reach a third party or execute.
  s = s.replace(/url\(\s*([^)]*)\)/gi, (full, inner) => isAllowedCssUrl(String(inner)) ? full : 'none');
  // 2) breakout prevention — no closing tag can survive, so the injected <style>
  //    element can never be closed early and turned into HTML. Global, so a `</`
  //    hidden inside a comment or a string is removed too. Last, so nothing removed
  //    above can join a `<` and a `/` (`<@import x;/style>`).
  s = s.replace(/<\//g, '').replace(/<!--/g, '').replace(/-->/g, '');
  return s;
}

/** Passes of cleanOnce until one changes nothing. Round eight, L05 #1: a single sweep that
 *  removes `</` makes a new one from `<</` (`<<//style>` came out as `</style>`), and
 *  `@im@import x;port` made an @import. Each pass that changes anything makes the text
 *  shorter, so this ends; the cap is only a guard, and past it nothing `<` is kept. */
function cleanToRest(s: string): string {
  for (let i = 0; i < 64; i++) {
    const next = cleanOnce(s);
    if (next === s) return s;
    s = next;
  }
  return cleanOnce(s.replace(/</g, ''));
}

/**
 * Sanitize raw custom CSS into inert, styling-only CSS. Rules (all case-insensitive,
 * whitespace-tolerant):
 *   1. Cap length at ~40KB (drop the rest).
 *   2. Prevent <style> breakout: remove every `</` sequence (kills `</style>`,
 *      `</script>`, etc. while preserving the child combinator `>` and the media
 *      range `<`/`<=`, which never use `</`). Strip `<!--` and `-->`. Repeated until
 *      none is left, however the input nests them.
 *   3. Strip `@import` at-rules entirely (external stylesheet pull / privacy leak).
 *   4. Neutralize legacy script vectors: `expression(`, `behavior:`, `-moz-binding:`.
 *   5. Neutralize the functions that fetch a plain string: image-set(), image(), src().
 *   6. Neutralize `url(...)`: allow only relative / data: / the platform asset host;
 *      blank any external-origin or dangerous-scheme url() (privacy + CSS-exfil).
 *   7. Escapes: CSS a browser reads with its escapes turned into letters (`\75rl(`,
 *      `url(https\3a//…)`, `@\69mport`) is judged as read. When that reading holds
 *      anything the rules remove, the read text is kept, cleaned, with no backslash
 *      left (a decoded `\5c` would otherwise start an escape of its own). Everyday
 *      escapes (`.md\:flex`, `content:"\201C"`) are kept as written.
 * Returns clean CSS (empty string for empty input). Cleaning it again changes nothing.
 */
export function sanitizeCustomCss(raw: string): string {
  let s = String(raw ?? '');
  if (!s) return '';
  // 1) length cap
  if (s.length > MAX) s = s.slice(0, MAX);
  s = cleanToRest(s);
  // 7) what a browser reads, escapes and all
  if (s.includes('\\')) {
    const read = decodeCssEscapes(s);
    if (cleanToRest(read) !== read) s = cleanToRest(read.replace(/\\/g, ''));
  }
  // the contract, checked once more on the way out: never a closing tag (nothing is kept if it fails)
  return /<\//.test(s) ? '' : s;
}
