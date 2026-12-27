// ── Builder item 981: the ring round what the keyboard is on can be seen wherever it is drawn ──
//   deno run --allow-read --allow-env tests/presence/focus_ring_981_test.mjs
// Somebody who moves through a site with the keyboard follows a ring. It was drawn in the design's accent
// everywhere, so on a section in that colour it was 1.0 to 2.3 to 1 in seven of the eight designs, and under
// 3 to 1 on a dark one in six. This reads the ring of everything the keyboard can land on, as a browser
// settles it (style_cascade.mjs), against what is behind it: every design, every section, on a plain, a
// tinted, an accent and a dark ground, under every palette and look, and with colours a studio picks itself.
// The photos behind words are measured in a browser (tests/e2e/focus-ring-981.spec.ts).
import { renderSnapshot, devLayerFragments, FIXED_COLOR_TEMPLATES } from '../../supabase/functions/presence/lib/render.ts';
import { BLOCK_CSS, DESIGN_CSS, sectionStyles } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { buttonStyle, siteColours, hex6 } from '../../supabase/functions/presence/lib/site_buttons.ts';
import { lookStyle } from '../../supabase/functions/presence/lib/site_looks.ts';
const { ringStyle } = await import('../../supabase/functions/presence/lib/site_ring.ts').catch(() => ({}));   // so this still runs, and fails, on the code from before
import { describeChanges } from '../../supabase/functions/presence/lib/diff.ts';
import { SAMPLE_BLOCKS } from '../../scripts/thumbnails/samples.ts';
import { fullFixture } from './full_fixture.mjs';
import { SITE, DESIGNS, LINK, FORM, GROUNDS, EVERY_PAGES, FEW_PAGES, OWN_PAGES, CHOICES, allChoicesRead, styleOf, on, pages } from './every_section.mjs';
import { parseHtml, elementsIn, sheetsOf, cascade, contrastOf, hexOf } from './style_cascade.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
async function draw(design, own, tokens, settings = {}) {
  const s = fullFixture(design);
  Object.assign(s.content.settings, settings, { pages: own });
  s.content.settings.announcement = { text: 'Open late this Friday', url: 'https://example.com/friday' };
  if (tokens) s.dev_customization = { theme_tokens: tokens, custom_css: '', custom_html: '' };
  return await renderSnapshot(s, SITE, { allSectionStyles: true });
}

// ── the keyboard on everything at once: a rule for what has it is a rule for the mark data-f ──
const HELD = new Map();
const held = (css) => { if (!HELD.has(css)) HELD.set(css, css.replace(/:focus-visible/g, '[data-f]').replace(/:focus(?![-\w])/g, '[data-f]')
  .replace(/outline:(\d+px) solid ([^;}]+)/g, 'outline-width:$1;outline-style:solid;outline-color:$2').replace(/outline:(?:none|0)(?=[;}])/g, 'outline-style:none')); return HELD.get(css); };
// the slideshow's arrows and dots, as its script makes them (lib/site_block_scripts.ts)
const NAV = '<div class="cr-nav"><button type="button" class="cr-prev">‹</button><div class="cr-dots"><button type="button" class="cr-dot"></button></div><button type="button" class="cr-next">›</button></div>';
const LANDS = (e) => (e.tag === 'a' && 'href' in e.attrs) || ['button', 'select', 'textarea', 'summary'].includes(e.tag) || (e.tag === 'input' && e.attrs.type !== 'hidden') || e.attrs.tabindex === '0';
const within = (e, ...names) => { for (let n = e; n && n.tag !== '#document'; n = n.parent) if (names.some((c) => n.classes.has(c))) return n; return null; };
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function readPage(html, files) {
  const doc = parseHtml(html.replace(/(<div class="cr-track">[\s\S]*?<\/figure>\s*<\/div>)(\s*<\/div>)/g, (_, a, b) => a + NAV + b));
  const lands = [...elementsIn(doc)].filter(LANDS).filter((e) => !within(e, 'sitesearch', 'subnav', 'skip'));   // the search box's ring is round the whole box, the others are out of sight until used
  for (const e of lands) e.attrs['data-f'] = '';
  return { doc, lands, sheets: sheetsOf(doc, files).map((css) => (css === null ? null : held(css))) };
}
/** Every ring on a page: where it is, on what, in what colour, against what, and how plain it is to see. */
function rings(p, extra = { root: {}, rules: '' }) {
  const c = cascade(p.doc, [...p.sheets, ...(extra.rules ? [held(extra.rules)] : [])], { width: 1280, height: 900, later: true, root: extra.root });
  const out = [];
  for (const e of p.lands) {
    const tabs = e.classes.has('tab-radio') && within(e, 'block-tabs');
    if (!tabs && !c.drawn(e)) continue;
    let ringed = e;   // a tab's own mark is out of sight: its ring is drawn round the tab's name
    if (tabs) { const all = [...elementsIn(tabs)]; ringed = all.filter((n) => n.classes.has('tab-label'))[all.filter((n) => n.classes.has('tab-radio')).indexOf(e)]; }
    const raw = (c.computedRaw(ringed, 'outline-color') || '').trim(), solid = c.computedRaw(ringed, 'outline-style') === 'solid';
    const ring = /^currentcolor$/i.test(raw) ? hexOf(c.colourOf(ringed)) : hex6(raw), ground = c.behind(ringed.parent).colour;
    // a ring of two colours, white with near-black round it, shows as much as the plainer of the two
    const round = [...(c.computedRaw(ringed, 'box-shadow') || '').matchAll(/(?:^|,)\s*0 0 0 \d+px (#[0-9a-f]{6})/g)].map((m) => m[1]);
    const ratio = !ring || !solid ? 0 : Math.max(...[ring, ...round.filter((h) => contrastOf(rgbOf(h), rgbOf(ring)) >= 3)].map((h) => contrastOf(rgbOf(h), ground)));
    const sec = within(e, 'block'), place = within(e, 'lb') ? 'a zoomed photo' : sec ? [...sec.classes].find((x) => /^block-[a-z]/.test(x)) : within(e, 'strip') ? 'the strip' : within(e, 'annbar') ? 'the announcement' : within(e, 'site')?.tag === 'footer' ? 'the footer' : within(e, 'hero') ? 'the opening' : 'the page';
    const own = sec?.attrs.style ? ` (${sec.attrs.style.replace(/;?--dds-ring:.*/, '')})` : '';
    out.push({ place, what: `${e.tag}${e.classes.size ? '.' + [...e.classes][0] : ''}`, ground: ['tint', 'accent', 'dark'].find((g) => sec?.classes.has(`block--bg-${g}`)) || 'plain', own, ring, on: hexOf(ground), ratio });
  }
  return { out, unread: [...c.unread] };
}
const say = (w) => `${w.ratio.toFixed(2)} ${w.place} ${w.what}, ${w.ground}${w.own}${w.why || ''}: ${w.ring || 'no ring'} on ${w.on}`;
/** The four things the item names, and all the rest, each at 3 to 1 or better. */
const NAMED = { 'a link': (w) => w.place === 'block-richtext' && w.what === 'a', 'a button': (w) => w.what === 'a.btn' && w.place === 'block-buttons', 'a form’s box': (w) => /^(input|textarea|select)/.test(w.what) && w.place === 'block-form', 'the slideshow’s arrow': (w) => /cr-(prev|next)/.test(w.what) };
function check(name, found, only = Object.keys(NAMED)) {
  for (const what of only) {
    const list = found.filter(NAMED[what]), worst = list.reduce((a, w) => (w.ratio < a.ratio ? w : a), { ratio: Infinity });
    ok(`${name}: ${what} shows where the keyboard is, 3 to 1 or better`, list.length > 0 && worst.ratio >= 3, list.length ? say(worst) : 'none drawn');
  }
  const low = new Map(); for (const w of found) if (w.ratio < 3) { const k = `${w.place} ${w.what} ${w.ring} ${w.on}`; if (!low.has(k)) low.set(k, w); }
  ok(`${name}: …and so does everything else the keyboard lands on (${found.length})`, found.length > 0 && low.size === 0, `${low.size} kinds under: ` + [...low.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 5).map(say).join(' | '));
}

ok('the palettes and looks this reads are the ones Styles offers', allChoicesRead, `${CHOICES.length} read`);
for (const design of DESIGNS) {
  const fixed = FIXED_COLOR_TEMPLATES.has(design), files = await draw(design, [...EVERY_PAGES, ...FEW_PAGES, ...OWN_PAGES]);
  const read = (slug) => readPage(String(files[slug ? `${slug}/index.html` : 'index.html']), files);

  // ═══ A. the design's own colours: every section on four grounds, and the site's own dark bars ═══
  const every = EVERY_PAGES.map((p) => rings(read(p.slug))), unread = every.flatMap((r) => r.unread);
  ok(`${design}: every colour and rule on the page is one this check reads`, unread.length === 0, unread.slice(0, 4).join(' | '));
  for (const [ground, key] of [['plain', 'plain'], ['tinted', 'tint'], ['accent', 'accent'], ['dark', 'dark']]) check(`${design}, a ${ground} section`, every.flatMap((r) => r.out).filter((w) => w.ground === key && /^block-|zoomed/.test(w.place)));
  const home = rings(read('')).out;
  for (const place of ['the announcement', 'the strip', 'the footer']) { const l = home.filter((w) => w.place === place), low = l.filter((w) => w.ratio < 3); ok(`${design}: ${place} shows it too`, l.length > 0 && !low.length, low.slice(0, 2).map(say).join(' | ') || 'nothing to land on'); }

  // a header that lies over a dark welcome photo has white words, and a white ring; its sub-menu is a light sheet
  const over = await draw(design, [], null, { nav_style: 'over', hero_layout: 'photo', nav: [{ label: 'About', href: '/about/' }, { label: 'More', children: [{ label: 'Contact', href: '/contact/' }] }] });
  const lying = readPage(String(over['index.html']), over), links = [...elementsIn(lying.doc)].filter((e) => e.tag === 'a' && within(e, 'over'));
  for (const e of links) e.attrs['data-f'] = '';
  const l = cascade(lying.doc, lying.sheets, { width: 1280, height: 900, later: true }), ringOf = (e) => hex6(l.computedRaw(e, 'outline-color') || '') || '#7f7f7f';
  const [sheet, bar] = [links.filter((e) => within(e, 'subnav')), links.filter((e) => !within(e, 'subnav'))];
  ok(`${design}: the menu over a welcome photo shows it in white, and its sub-menu on its own light sheet`, bar.length > 1 && sheet.length > 0 && bar.every((e) => ringOf(e) === '#ffffff') && sheet.every((e) => contrastOf(rgbOf(ringOf(e)), l.behind(e.parent).colour) >= 3), [...bar, ...sheet].map((e) => `${e.text.trim()} ${ringOf(e)} on ${hexOf(l.behind(e.parent).colour)}`).join(', '));

  // ═══ B. every palette and ready-made look, and a site's own form boxes ═══
  const few = FEW_PAGES.map((p) => read(p.slug)), css = String(files[Object.keys(files).find((k) => /^assets\/.*\.css$/.test(k))]), found = [];
  for (const choice of [{ name: 'its own colours', tokens: {} }, ...(fixed ? [] : CHOICES)]) for (const form of [null, 'line']) {
    const dev = styleOf(devLayerFragments({ theme_tokens: choice.tokens, custom_css: '', custom_html: '' }).style), boxes = styleOf(buttonStyle(null, form, siteColours(css, fixed ? null : choice.tokens)));
    const look = lookStyle(choice.tokens, { fixed, template: design }).replace(/^<style[^>]*>|<\/style>$/g, '');
    for (const w of few.flatMap((p) => rings(p, { root: { ...boxes.root, ...dev.root }, rules: boxes.rules + look }).out)) found.push({ ...w, why: ` (${choice.name}${form ? ', Line boxes' : ''})` });
  }
  check(`${design} under ${fixed ? 'its own colours' : 'every palette and look'}`, found);

  // ═══ C. colours a studio picks itself: a section's own background and accent, and the site's own accent ═══
  check(`${design}, a section in colours of its own`, OWN_PAGES.flatMap((p) => rings(read(p.slug)).out.filter((w) => /^block-/.test(w.place))));
  const own = [];
  for (const tokens of [{ accent: '#ffe45c' }, { accent: '#ffe45c', accent_dark: '#ffd400', forms: 'round' }, { accent: '#f7f7f7', accent_dark: '#eeeeee', hero_band: 'on' }, { bg: '#101216', card: '#161a21', wash: '#14171d', ink: '#eef1f5', soft: '#c3c9d4', accent: '#1b2a4a', accent_dark: '#12203a' }]) {
    const f = await draw(design, FEW_PAGES, tokens);
    for (const w of FEW_PAGES.flatMap((p) => rings(readPage(String(f[`${p.slug}/index.html`]), f)).out)) {
      // Restaurant Classic's tinted sections stay light on a page made dark by hand, so nothing on them can be read, the words first
      if (tokens.bg && design === 'restaurant-classic' && w.ground === 'tint') continue;
      if (/^block-|announcement|strip|footer/.test(w.place)) own.push({ ...w, why: ` (${JSON.stringify(tokens)})` });
    }
  }
  check(`${design} with an accent of the site’s own`, own);
  // the small extra style is for a colour that hides the ring: no palette and no look has one
  const added = fixed ? [] : CHOICES.filter((c) => ringStyle?.(css + lookStyle(c.tokens, { template: design }).replace(/<\/?style[^>]*>/g, ''), c.tokens));
  ok(`${design}: no style is added for the design’s own colours, a palette or a look`, !/id="dds-ring"/.test(String(files['index.html'])) && !added.length, added.map((c) => c.name).join(', '));
}

// ═══ D. what the rule is, and what it leaves alone ═══
// a rule that names a ring's colour itself is one that a coloured ground can hide again
const bare = [...(BLOCK_CSS + DESIGN_CSS).matchAll(/([^{}]*:focus[^{}]*)\{([^}]*outline:[^}]*)\}/g)].filter((m) => !/var\(--dds-ring/.test(m[2])).map((m) => m[1].trim().slice(0, 60));
ok('every ring in the sections’ styles follows its ground (the slideshow’s arrows by a rule of their own, further down)', bare.length === 1 && /cr-prev/.test(bare[0]) && /\.block-carousel \.cr-nav :focus-visible\{outline-color:var\(--dds-ring/.test(BLOCK_CSS), bare.join(' | '));
const ships = (...classes) => (sectionStyles(new Set(['block', ...classes])).match(/--dds-ring:[^};]+/g) || []).join(' ');
ok('a published site keeps the rule of the bands it has, and of no other', ships('block--bg-accent') === '--dds-ring:#fff' && ships('block--bg-dark') === '--dds-ring:#f2eef8' && ships('block--bg-tint') === '', [ships('block--bg-accent'), ships('block--bg-dark'), ships('block--bg-tint')].join(' | '));
// the publish list compares what is on the site, never how it is drawn: nobody is asked to publish for a new ring
const content = fullFixture('aurora').content;
ok('the publish list has nothing to say about it', describeChanges(structuredClone(content), content, { template: 'aurora' }).count === 0);
ok('…because it never draws the site', !/renderSnapshot|renderForBuilder/.test(Deno.readTextFileSync(new URL('../../supabase/functions/presence/routes/room.ts', import.meta.url))));

// ═══ E. two pages for the browser test, tests/e2e/focus-ring-981.spec.ts, with the stylesheet a site ships ═══
//   deno run --allow-read --allow-env --allow-write tests/presence/focus_ring_981_test.mjs --update-fixtures
const BANDS = pages('ring', [GROUNDS.plain, GROUNDS.accent, GROUNDS.dark].flatMap((g) => on([LINK, SAMPLE_BLOCKS.buttons, FORM, SAMPLE_BLOCKS.carousel], g)));
for (const [name, design, tokens] of [['harbor', 'harbor', {}], ['aurora-own-accent', 'aurora', { accent: '#ffe45c' }]]) {
  const s = fullFixture(design); s.content.settings.pages = BANDS; s.dev_customization = { theme_tokens: tokens, custom_css: '', custom_html: '' };
  const files = await renderSnapshot(s, SITE), sheet = Object.keys(files).find((k) => /^assets\/.*\.css$/.test(k)), url = new URL(`../e2e/fixtures/focus-ring-981/${name}.html`, import.meta.url);
  const html = String(files['ring-0/index.html']).replace(`<link rel="stylesheet" href="/${sheet}">`, () => `<style>${files[sheet]}</style>`).replace(/<script src="\/assets\/site-[0-9a-f]+\.js" defer><\/script>\n?/, '');
  ok(`${name}: the page the browser test opens has its own stylesheet, and the extra style only for a colour that needs it`, html.includes(':focus-visible{') && !html.includes('/assets/site-') && html.includes('id="dds-ring"') === !!tokens.accent);
  if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(new URL('.', url), { recursive: true }); Deno.writeTextFileSync(url, html); }
  let kept = ''; try { kept = Deno.readTextFileSync(url); } catch { /* missing */ }
  ok(`${name}: …and is what the renderer draws today (regenerate: --update-fixtures)`, kept === html);
}

const failed = results.filter((r) => !r.p).length;
console.log(`════ BUILDER ITEM 981: THE KEYBOARD’S RING: ${results.length - failed}/${results.length} PASSED ════`);
if (failed) Deno.exit(1);
