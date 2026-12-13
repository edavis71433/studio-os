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
  const inner = String(rawInner).trim().replace(/^["']|["']$/g, '');
  // Round eight (the coordinator's review of PR 697): a browser's address reader drops tabs, line
  // ends and leading control characters, so "/\t/elsewhere" is //elsewhere. Any control character in
  // the address is refused, never judged by how it looks. A space is kept (an SVG icon's viewBox='0 0 16
  // 16', "my photo.jpg"): the reader keeps it inside, and trim() below takes it from either end.
  if (/[\u0000-\u001f\u007f]/.test(inner)) return false;
  const s = inner.trim();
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

/** Where the comment or string at i ends, or -1 if none starts there. A comment holds no escapes;
 *  in a string a backslash keeps the next character in it. */
function quotedEnd(s: string, i: number): number {
  const c = s[i];
  if (c === '/' && s[i + 1] === '*') { const end = s.indexOf('*/', i + 2); return end < 0 ? s.length : end + 2; }
  if (c !== '"' && c !== "'") return -1;
  let j = i + 1;
  while (j < s.length && s[j] !== c && s[j] !== '\n' && s[j] !== '\r' && s[j] !== '\f') j += s[j] === '\\' ? 2 : 1;
  return Math.min(s.length, j + 1);
}

const ESC = /\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?|([^\r\n\f]))/y;
/** Outside comments and strings, each escape as the character a browser reads (`\75` is "u"). For
 *  judging only. An escaped character is part of a name, never a quote, a comment mark or a new
 *  escape, so those read as "_" (review of PR 697); comments and strings stay as written. */
export function decodeCssEscapes(s: string): string {
  let out = '', i = 0;
  while (i < s.length) {
    const end = quotedEnd(s, i);
    if (end >= 0) { out += s.slice(i, end); i = end; continue; }
    if (s[i] !== '\\') { out += s[i++]; continue; }
    ESC.lastIndex = i;
    const m = ESC.exec(s);
    if (!m) { out += ' '; i++; continue; }   // before a line end (or at the end) a backslash is no escape
    const cp = m[1] ? parseInt(m[1], 16) : -1;
    const ch = cp < 0 ? m[2] : cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? '\ufffd' : String.fromCodePoint(cp);
    out += /^['"\\/*]$/.test(ch) ? '_' : ch;
    i = ESC.lastIndex;
  }
  return out;
}

const WS = /[ \t\n\r\f]/;
/** The closed url token after "url(", as a browser reads it, or null. */
function urlToken(s: string, from: number): { value: string; end: number } | null {
  let k = from;
  while (k < s.length && WS.test(s[k])) k++;
  const q = s[k];
  let j = k, value = '';
  if (q === '"' || q === "'") {
    j = k + 1;
    while (j < s.length && s[j] !== q) {
      if (s[j] === '\n' || s[j] === '\r' || s[j] === '\f') return null;
      if (s[j] === '\\') { value += s.slice(j, j + 2); j += 2; continue; }
      value += s[j]; j++;
    }
    if (s[j] !== q) return null;
    j++;
  } else {
    while (j < s.length && s[j] !== ')' && !WS.test(s[j])) {
      const c = s[j], n = c.charCodeAt(0);
      if (c === '"' || c === "'" || c === '(' || n < 0x20 || n === 0x7f) return null;
      if (c === '\\') { value += s.slice(j, j + 2); j += 2; continue; }
      value += c; j++;
    }
  }
  while (j < s.length && WS.test(s[j])) j++;
  return s[j] === ')' ? { value, end: j + 1 } : null;
}

const FETCH_FN = /(?:image-set|image|src)\(/iy;
/** What could fetch, read as a browser reads it (review of PR 697): comments and strings passed over;
 *  image-set(), image() and src() fetch a plain string (L05 #1), so their name goes, `-webkit-` ones too
 *  (use url()); a whole closed url token to an allowed address stays; any other url( becomes none. */
function gateFetches(s: string): string {
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i], end = quotedEnd(s, i);
    if (end >= 0) { out += s.slice(i, end); i = end; continue; }
    // a backslash and the character after it are one escaped character, never a quote or a comment (review of PR 697)
    if (c === '\\') { out += s.slice(i, i + 2); i += 2; continue; }
    if (c === 'i' || c === 'I' || c === 's' || c === 'S') {
      FETCH_FN.lastIndex = i;
      const fn = FETCH_FN.exec(s);
      if (fn) { out += '('; i += fn[0].length; continue; }
    }
    if ((c === 'u' || c === 'U') && /^url\(/i.test(s.slice(i, i + 4)) && !/[\w\\-]/.test(s[i - 1] || '')) {
      const tok = urlToken(s, i + 4);
      if (tok && isAllowedCssUrl(tok.value)) { out += s.slice(i, tok.end); i = tok.end; continue; }
      if (tok) { out += 'none'; i = tok.end; continue; }
      // not a closed token: what a browser reads as one bad url, to the next ")" or the end, goes too
      let j = i + 4;
      while (j < s.length && s[j] !== ')') j += s[j] === '\\' ? 2 : 1;
      out += 'none'; i = Math.min(s.length, j + 1); continue;
    }
    out += c; i++;
  }
  return out;
}

/** One pass of the rules below. Every replacement is shorter than what it replaces, so
 *  passes can be repeated until nothing changes. */
function cleanOnce(s: string): string {
  // 3) no external stylesheet pull
  s = s.replace(/@import[^;]*;?/gi, ' ');   // a space, as for every removal here: what is left either side can't join
  // 4) legacy script vectors (dead in modern engines — belt-and-suspenders for old
  //    ones). Word-boundary lookbehind so we never clip a legitimate property such
  //    as `scroll-behavior:` or an author class/name containing these substrings.
  s = s.replace(/(?<![\w-])expression\s*\(/gi, '(');
  s = s.replace(/(?<![\w-])behavior\s*:[^;}]*/gi, '');
  s = s.replace(/(?<![\w-])-moz-binding\s*:[^;}]*/gi, '');
  // 5) and 6) what could fetch, outside strings and comments: image-set(), image() and src() lose their
  //    name (words in a string, content:"see image(s)", are kept); url() only to an allowed address
  s = gateFetches(s);
  // 2) no `</` survives, so the <style> can't be closed early. Each removal leaves a space: removed to nothing,
  //    65 nested layers outlasted the passes and rebuilt @import or url( (review of PR 697)
  s = s.replace(/<\//g, ' ').replace(/<!--/g, ' ').replace(/-->/g, ' ');
  return s;
}

/** cleanOnce until nothing changes (L05 #1: one sweep made `</style>` from `<<//style>`). Each
 *  changing pass shortens the text, so it ends; past the cap no `<` is kept. */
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
  // line ends and NUL as a browser reads them before anything else: after "\" a CR LF is one line end,
  // which carries a string on, so read as two it hid the url( after it (review of PR 697)
  let s = String(raw ?? '').replace(/\r\n?|\f/g, '\n').replace(/\u0000/g, '�');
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
