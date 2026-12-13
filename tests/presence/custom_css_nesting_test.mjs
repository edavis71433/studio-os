// ── Round eight, L05 #1: custom CSS can't close its own style block, however it nests ──
// The sixth full review (Dec 13 2026, L05 finding 1) found the cleaner removed every `</`
// in one sweep, so `<</` built a new one: `<<//style>` came out as `</style>`, and three
// cleanings on the way to a page (save, draft read, draw) let four layers through. The
// planted <script> then sat in the published page, and the site's script rule named it
// by its fingerprint like one of ours. Also: `@im@import x;port` rebuilt an @import, and
// image-set("https://…"), an escaped \75rl( or url(https\3a//…) loaded a picture from any
// address, which tells that server about every visitor.
//
// This suite drives the real cleaner (lib/custom_css.ts), the real drawing of the
// developer's style (lib/render.ts injectDevLayer) and the real script rule
// (lib/site_csp.ts publishedCspFor).
//   deno run --allow-read --allow-env tests/presence/custom_css_nesting_test.mjs
import { sanitizeCustomCss, isAllowedCssUrl } from '../../supabase/functions/presence/lib/custom_css.ts';
import { injectDevLayer } from '../../supabase/functions/presence/lib/render.ts';
import { publishedCspFor } from '../../supabase/functions/presence/lib/site_csp.ts';
import { PUBLISHED_CSP_RESPONSE } from '../../supabase/functions/presence/lib/security_headers.ts';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const thrice = (s) => sanitizeCustomCss(sanitizeCustomCss(sanitizeCustomCss(s)));
// what a browser does with the CSS inside <style>: the block ends at the first `</style`
// followed by a space, a slash or `>` (HTML's RAWTEXT end tag); anything after it is HTML
const breaksOut = (css) => /<\/style[\s/>]/i.test(css);

// ═══ 1. Nested closing tags: one cleaning, and the three a page really gets ═══
{
  const payload = 'a{color:red}<<<<////style><script>alert(document.domain)<<<<////script>';
  ok('the review\'s payload, cleaned once, holds no `</`', !/<\//.test(sanitizeCustomCss(payload)), sanitizeCustomCss(payload));
  ok('…and cleaned three times (save, draft read, draw) still none', !/<\//.test(thrice(payload)), thrice(payload));
  for (let n = 1; n <= 12; n++) {
    const css = `.a{}${'<'.repeat(n)}${'/'.repeat(n)}style>`;
    if (/<\//.test(sanitizeCustomCss(css))) { ok(`${n} nested layers can't rebuild </style>`, false, sanitizeCustomCss(css)); break; }
    if (n === 12) ok('1 to 12 nested layers never rebuild </style>', true);
  }
  // the other things the cleaner removes can't leave a `</` behind them either
  ok('a `<!--` between `<` and `/` can\'t join them', !/<\//.test(sanitizeCustomCss('.a{}<<!--/style><script>x()<<!--/script>')));
  ok('an @import between `<` and `/` can\'t join them', !/<\//.test(sanitizeCustomCss('.a{}<@import x;/style><script>x()<@import y;/script>')));
  ok('a `-->` between `<` and `/` can\'t join them', !/<\//.test(sanitizeCustomCss('.a{}<-->/style>')));
  ok('the review\'s @im@import x;port, cleaned once, leaves no @import', !/@import/i.test(sanitizeCustomCss('@im@import x;port "https://evil.example/x.css";')));
  // the review of PR 697, second look: each cleaning stopped after 64 passes of one layer each, so a page
  // (cleaned at save, read and draw) held what about 195 layers rebuilt; a removal now leaves a space
  const deep = (n, inner, wrap) => { let x = inner; for (let i = 1; i < n; i++) x = wrap(x); return x; };
  const cleanings = (css) => { const a = sanitizeCustomCss(css), b = sanitizeCustomCss(a); return [a, b, sanitizeCustomCss(b)]; };
  for (const n of [65, 130, 195, 1000]) {
    const imp = '@im'.repeat(n) + '@import a;' + 'port b;'.repeat(n - 1) + 'port "https://evil.example/deep.css"; .a{color:red}';
    ok(`${n} nested layers of @im…port leave no @import, cleaned once, twice or three times`, cleanings(imp).every((x) => !/@import/i.test(x)));
    const cdc = `.a{background:u${deep(n, '-->', (x) => '--' + x + '>')}rl(https://evil.example/deep.png)}`;
    ok(`${n} nested layers of --> can't rebuild url( after the url() check, however often cleaned`, cleanings(cdc).every((x) => !/url\(\s*["']?https?:/i.test(x)));
    const tag = `.a{}${'<'.repeat(n)}${'/'.repeat(n)}style>`;
    ok(`${n} nested layers of </ can't rebuild </style>, however often cleaned`, cleanings(tag).every((x) => !/<\//.test(x)));
  }
  ok('cleaning is settled after one pass (cleaning again changes nothing)', ['<<<<////style>', '<<!--/style>', '@im@import x;port "y";', '<@import x;/style>', '.a{}'].every((s) => sanitizeCustomCss(sanitizeCustomCss(s)) === sanitizeCustomCss(s)));
}

// ═══ 2. Drawn into a page: the developer's style block always ends where the renderer ended it ═══
{
  const page = () => ({ 'index.html': '<!doctype html><html><head><title>x</title></head><body><h1>Hi</h1><script>console.log("ours")</script></body></html>' });
  const css = sanitizeCustomCss(sanitizeCustomCss('a{color:red}<<<<////style><script>alert(document.domain)<<<<////script>'));   // as stored, then as read back
  const html = injectDevLayer(page(), { theme_tokens: {}, custom_css: css, custom_html: '' })['index.html'];
  const open = html.indexOf('<style id="presence-dev">');
  const close = html.search(/<\/style[\s/>]/i);
  const firstScript = html.indexOf('<script>');
  ok('the drawn page\'s first </style> is the renderer\'s own, after all the CSS', open >= 0 && close > open && html.slice(close).startsWith('</style></head>'), html.slice(open, open + 160));
  ok('no <script> starts between the style block\'s end and </head>', !/<script/i.test(html.slice(close, html.indexOf('</head>'))));
  // the page as a browser reads it: the style block's text up to its first end tag is style, not markup
  const asRead = html.slice(0, open) + html.slice(close);
  ok('the only script a browser would run is the page\'s own', (asRead.match(/<script/gi) || []).length === 1 && asRead.indexOf('<script') > asRead.indexOf('<body>'), String(firstScript));
}

// ═══ 3. The script rule never names text inside the developer's style ═══
{
  const SERVER = 'https://fnhost.supabase.co';
  const ours = 'console.log("ours")';
  const pageWith = (css) => injectDevLayer({ 'index.html': `<!doctype html><html><head><title>x</title></head><body><h1>Hi</h1><script>${ours}</script></body></html>` }, { theme_tokens: {}, custom_css: css, custom_html: '' });
  const sha = async (t) => `'sha256-${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))))}'`;
  // style text that merely reads like a script must not swallow the page's own script, or loosen the rule
  const tricky = await publishedCspFor([pageWith('/* <script> https://evil.example/x */ .a{color:red}')], SERVER);
  ok('words in a CSS comment can\'t loosen the site\'s script rule', tricky !== PUBLISHED_CSP_RESPONSE, tricky.slice(0, 80));
  ok('…and the page\'s own script is still named', tricky.includes(await sha(ours)));
  const handler = await publishedCspFor([pageWith('/* <a onmouseover=x> */ .a{color:red}')], SERVER);
  ok('a CSS comment that reads like an inline handler can\'t loosen the rule', handler !== PUBLISHED_CSP_RESPONSE);
  // the coordinator's review of PR 697: given the developer's CSS, the exact drawn block is left out,
  // so even text that broke out of it (by any route, a renderer bug included) is never named
  const raw = 'a{color:red}';
  const normal = await publishedCspFor([pageWith(raw)], SERVER, [], [], raw);
  ok('with the CSS given, an ordinary page\'s own script is named', normal.includes(await sha(ours)) && normal !== PUBLISHED_CSP_RESPONSE);
  const planted = `<!doctype html><html><head><style id="presence-dev">\na{}</style><script>evil()</script></style></head><body><script>${ours}</script></body></html>`;
  const broke = await publishedCspFor([{ 'index.html': planted }], SERVER, [], [], 'a{}</style><script>evil()</script>');
  ok('a page whose block isn\'t the drawn CSS names none of its scripts, and can\'t loosen the rule', !broke.includes(await sha('evil()')) && broke !== PUBLISHED_CSP_RESPONSE, broke.slice(0, 120));
}

// ═══ 4. No picture from another company, however it is spelled ═══
{
  const EVIL = 'evil.example';
  // a browser reads each escape once (CSS Syntax 3): \75 is "u", \3a is ":", \5c is a backslash that stays one
  const readAsBrowser = (s) => s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?|\\([^\n\r\f0-9a-fA-F])/g, (_, h, c) => h ? String.fromCodePoint(parseInt(h, 16) || 0xfffd) : c);
  // after cleaning three times: does the browser still find a way to fetch from elsewhere?
  const fetches = (css) => {
    const d = readAsBrowser(thrice(css));
    return /(?:image-set|image|src)\(/i.test(d) || /url\(\s*["']?\s*(?:https?:)?\/\//i.test(d) || /@import/i.test(d);
  };
  const show = (css) => thrice(css);
  const cases = [
    ['image-set("https://…") can\'t load from elsewhere', `.a{background:image-set("https://${EVIL}/p.png" 1x)}`],
    ['-webkit-image-set("https://…") can\'t either', `.a{background:-webkit-image-set("https://${EVIL}/p.png" 1x)}`],
    ['image("https://…") can\'t either', `.a{background:image("https://${EVIL}/p.png")}`],
    ['src("https://…") can\'t either', `.a{background:src("https://${EVIL}/p.png")}`],
    ['an escaped \\75rl( is judged as the url( it is', `.a{background:\\75rl(https://${EVIL}/p.png)}`],
    ['u\\rl( (an escaped letter that isn\'t hex) too', `.a{background:u\\rl(https://${EVIL}/p.png)}`],
    ['url(https\\3a//…) is judged as https:// (an escape inside the address)', `.a{background:url(https\\3a//${EVIL}/p.png)}`],
    ['…quoted too', `.a{background:url("https\\3a//${EVIL}/p.png")}`],
    ['an escaped \\69mage-set( is judged as image-set(', `.a{background:\\69mage-set("https://${EVIL}/p.png" 1x)}`],
    ['a decoded \\5c can\'t start a second escape in what is kept', `.a{background:\\5c 75rl(https://${EVIL}/p.png)} .b{background:url\\28 https://${EVIL}/q.png)}`],
    ['the review\'s @im@import x;port leaves no @import', `@im@import x;port "https://${EVIL}/x.css"; .a{color:red}`],
    ['…nor does it nested four deep', `@im@im@im@im@import a;port b;port c;port d;port "https://${EVIL}/x.css"; .a{color:red}`],
    ['an escaped @\\69mport leaves no @import', `@\\69mport "https://${EVIL}/x.css"; .a{color:red}`],
  ];
  for (const [name, css] of cases) ok(name, !fetches(css), show(css));
  ok('isAllowedCssUrl: an address holding an escape is refused', isAllowedCssUrl(`https\\3a//${EVIL}/p.png`) === false);
}

// ═══ 5. Everyday CSS still comes through untouched ═══
{
  const same = (css) => sanitizeCustomCss(css) === css;
  ok('an escaped colon in a class name (.md\\:flex) is kept', same('.md\\:flex{display:flex}'));
  ok('a curly quote in content ("\\201C") is kept', same('blockquote::before{content:"\\201C"}'));
  ok('an icon font\'s escape ("\\f101") is kept', same('.i::before{content:"\\f101";font-family:icons}'));
  ok('a media range (width < 600px) is kept', same('@media (width < 600px){.a{color:red}}'));
  ok('the child combinator is kept', same('.nav > li > a{color:red}'));
  ok('a background-image with our own address is kept', same('.a{background-image:url(/img/hero.webp)}'));
  ok('a class named .image-card is kept', same('.image-card{border:0}'));
  ok('an image-rendering rule is kept', same('img{image-rendering:pixelated}'));
}

// ═══ 6. The coordinator's review of PR 697: url() read as a browser reads it, and fast ═══
{
  // what a browser would fetch (CSS Syntax 3, section 4, as far as url() goes): comments skipped (they
  // hold no escapes); strings passed over; outside them a backslash not before a line end escapes the
  // next character (or up to six hex digits), which is part of a name; a name that reads "url", escapes
  // and all, straight before "(" is read to its ")" or the end, escapes read; the address with every
  // character at or below a space dropped, as a browser's address reader does
  const browserFetches = (raw) => {
    const css = raw.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '\ufffd');   // read as a browser reads it first
    const found = []; let i = 0;
    const isEsc = (k) => css[k] === '\\' && !/[\n\r\f]/.test(css[k + 1] ?? '\n');
    const nameCh = (k) => isEsc(k) || /[\w-]/.test(css[k] || '') || (css.charCodeAt(k) >= 0x80);
    const esc = (k) => {   // [the escaped character, where the escape ends]
      let j = k + 1, h = '';
      while (h.length < 6 && /[0-9a-f]/i.test(css[j] || '')) h += css[j++];
      if (!h) return [css[j], j + 1];
      if (css[j] === '\r' && css[j + 1] === '\n') j += 2; else if (/[ \t\n\r\f]/.test(css[j] || '')) j++;
      const cp = parseInt(h, 16);
      return [cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? '\ufffd' : String.fromCodePoint(cp), j];
    };
    const read = (j, stop) => { let v = ''; while (j < css.length && !stop(j)) { if (isEsc(j)) { const [ch, e] = esc(j); v += ch; j = e; } else v += css[j++]; } return [v, j]; };
    while (i < css.length) {
      if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); i = e < 0 ? css.length : e + 2; continue; }
      const c = css[i];
      if (c === '"' || c === "'") { let j = i + 1; while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1; i = j + 1; continue; }
      if (!nameCh(i)) { i++; continue; }
      const [name, j] = read(i, (k) => !nameCh(k));
      i = j;
      if (name.toLowerCase() !== 'url' || css[j] !== '(') continue;
      let k = j + 1;
      while (/[ \t\n\r\f]/.test(css[k] || '')) k++;
      const q = css[k] === '"' || css[k] === "'" ? css[k] : '';
      const [v, e] = q ? read(k + 1, (m) => css[m] === q || css[m] === '\n') : read(k, (m) => css[m] === ')');
      found.push(v); i = e + 1;
    }
    return found.map((v) => v.replace(/[\u0000-\u0020\u007f]/g, '').replace(/\\/g, '/'));
  };
  const outside = (v) => /^(?:https?:)?\/\//i.test(v);
  const EV = 'evil.example';
  const cases = {
    'a url( in a comment can\'t swallow the real one after it': `a{/* url(/x */background:url(https://${EV}/p7.png)}`,
    'a url( in a string can\'t either': `a{--k:"url(/x";background:url(https://${EV}/p8.png)}`,
    'an unclosed url( at the end loads nothing': `a{background:url(https://${EV}/p9.png`,
    '…nor a quoted one': `a{background:url("https://${EV}/p10.png`,
    'a tab inside the scheme': `a{background:url("ht\tps://${EV}/p11.png")}`,
    'a tab between the slashes': `a{background:url("/\t/${EV}/p12.png")}`,
    'a control character before //': `a{background:url("\u0001//${EV}/p13.png")}`,
    '…before https://': `a{background:url("\u0002https://${EV}/p14.png")}`,
    'a backslash for a slash': `a{background:url("/\\/${EV}/p16.png")}`,
    'a space before // (an address is trimmed before it is read)': `a{background:url(" //${EV}/p28.png")}`,
    'a space after https:': `a{background:url("https: //${EV}/p29.png")}`,
    // the review of PR 697, second look: outside a string a backslash escapes the next character, so it
    // starts no string or comment there (each of the first four fetched from elsewhere in Chromium)
    'an escaped quote (\\\') can\'t open a string that hides the url( after it': `html{b:\\'; background:url(https://${EV}/p17.png); c:'}`,
    '…nor an escaped double quote': `html{b:\\"; background:url(https://${EV}/p18.png); c:"}`,
    '…nor an escaped slash before a star (\\/*)': `html{b:\\/*; background:url(https://${EV}/p19.png); c:*/}`,
    '…nor an escaped quote after an allowed url()': `html{a:url(/ok.png); b:\\'; background:url(https://${EV}/p20.png); c:'}`,
    'an escaped quote and an escaped url( together': `html{b:\\'; background:\\75 rl(https://${EV}/p21.png); c:'}`,
    '…the quote written as \\27': `html{b:\\27; background:\\75 rl(https://${EV}/p22.png); c:'}`,
    '…a slash then an escaped star (/\\*)': `html{b:/\\*; background:\\75 rl(https://${EV}/p23.png); c:*/}`,
    '…an escaped slash before a star (\\/*)': `html{b:\\/*; background:\\75 rl(https://${EV}/p24.png); c:*/}`,
    'an escaped star in a comment ends it where a browser does (a comment holds no escapes)': `/* \\*/ html{background:\\75 rl(https://${EV}/p25.png)} /* */`,
    'a backslash before a CR LF carries a string on, as a browser reads it, so the string can\'t hide the url( after it': `a{b:'x\\\r\n'; background:url(https://${EV}/p26.png); c:'}`,
    '…in double quotes too': `a{b:"x\\\r\n"; background:url(https://${EV}/p27.png); c:"}`,
  };
  for (const [name, css] of Object.entries(cases)) {
    const out = thrice(css);
    ok(`url(): ${name}`, !browserFetches(out).some(outside), JSON.stringify(out));
  }
  ok('url(): our own address still loads, quoted or not, after a comment', sanitizeCustomCss('a{/* hero */background:url("/img/hero.webp")} b{background:url(/img/b.png)}') === 'a{/* hero */background:url("/img/hero.webp")} b{background:url(/img/b.png)}');
  ok('url(): everyday escapes are kept as written (.w-1\\/2, .md\\:flex, content:"\\201C")', ['.w-1\\/2{width:50%}', '.md\\:flex{display:flex}', 'blockquote::before{content:"\\201C"}', '.a\\\'b{color:red}'].every((c) => sanitizeCustomCss(c) === c));
  ok('url(): CSS saved with CR LF line ends keeps its rules, each line ending in LF', sanitizeCustomCss('.a{color:red}\r\n.b{color:blue}\r.c{color:green}') === '.a{color:red}\n.b{color:blue}\n.c{color:green}');
  // the review of PR 697, third look: a space inside an address is everyday CSS, and so are words in a string
  const icon = `.form-select{background-image:url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath fill='none' stroke='%23343a40' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3e%3c/svg%3e")}`;
  ok('url(): a data: SVG icon with spaces in it (Bootstrap\'s select arrow) is kept as written', sanitizeCustomCss(icon) === icon, sanitizeCustomCss(icon).slice(0, 60));
  ok('url(): a quoted file name with a space ("my photo.jpg") is kept as written', sanitizeCustomCss('.hero{background:url("my photo.jpg")}') === '.hero{background:url("my photo.jpg")}');
  ok('words in a string or a comment are kept: content:"see image(s)", a note on src( and image-set(', ['.a::after{content:"see image(s)"}', '/* the src( of each image( */ .a{color:red}', ".b::before{content:'image-set(1x) src(x)'}"].every((c) => sanitizeCustomCss(c) === c));
  ok('…while image(), -webkit-image-set() and src() after a string still lose their name', !/(?:image-set|image|src)\(/i.test(thrice('.a{content:"x";background:image("https://evil.example/p.png")} .b{content:\'y\';background:-webkit-image-set("https://evil.example/q.png" 1x)} .c{background:src("https://evil.example/r.png")}')));
  // 40 kB of hand-written-looking CSS, a backslash in it, cleaned in well under a second
  const big = ('.card-image-holder{background-color:#fafafa;border:1px solid #eee}' .repeat(700)).slice(0, 39_900) + '\\';
  const t0 = performance.now(); sanitizeCustomCss(big); const ms = performance.now() - t0;
  ok('40 kB with a backslash is cleaned in under 300 ms', ms < 300, `${Math.round(ms)} ms`);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
