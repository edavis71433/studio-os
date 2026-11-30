// ── The Styles tab and the editor's Styles panel name the look one way (builder item 457) ──
// The tab called the darker accent "Accent" (#17453F where the panel's brand colour was #23635a),
// named a type preset's font by the browser's word for it ("Your device's own font" where the
// panel said "Modern sans"), and could never tell a ready-made look. Both now take their names from
// presence-core.js: styleNow() for the tab, and the pieces it is made of (styleFontName,
// styleLookIsOn, styleBrandColour, stylePalette, fontFacesFor, lookDrawing) for the panel too.
// This runs those functions, and the panel's own that call them, out of the editor's two scripts:
// the reviewed site, every template's own look, every ready-made look, and a template that keeps
// its own colours. Each template is drawn for real to read the brand colour it draws its buttons in.
// What the tab looks like, and that it reads again after a save, is tests/e2e/website-styles-457.spec.ts.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/styles_tab_457_test.mjs
import * as acorn from 'https://cdn.jsdelivr.net/npm/acorn@8.14.0/dist/acorn.mjs';
import { STYLE_LOOKS, LOOK_CLEAR } from '../../supabase/functions/presence/lib/style_looks.ts';
import { FONT_LIBRARY, fontFaceCss, libraryFontsIn } from '../../supabase/functions/presence/lib/fonts.ts';
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { TEMPLATES, fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock();   // the templates are drawn, and they read the clock

const ROOT = new URL('../../', import.meta.url);
let pass = 0, fail = 0;
const ok = (name, cond, note = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !note ? '' : '  (' + note + ')'}`); };

// The editor's two scripts share one scope: each piece is taken out whole, by its name, and run.
const scripts = ['presence-core.js', 'presence-edit.js'].map((f) => {
  const code = Deno.readTextFileSync(new URL(f, ROOT));
  return { code, ast: acorn.parse(code, { ecmaVersion: 2023, sourceType: 'script' }) };
});
function piece(name) {
  for (const { code, ast } of scripts) for (const st of ast.body) {
    const named = (st.type === 'FunctionDeclaration' && st.id.name === name) || (st.type === 'VariableDeclaration' && st.declarations.some((d) => d.id.name === name));
    if (named) return code.slice(st.start, st.end);
  }
  throw new Error('the editor has no ' + name);
}
const SHARED = ['FONT_GENERIC', 'fontWords', 'PALETTES', 'TYPE_PRESETS', 'fontFirst', 'styleFontName', 'styleLookIsOn', 'normHexJs', 'styleBrandColour', 'stylePalette',
  'ovRgb', 'ovLum', 'ovContrast', 'lookDrawing', 'TEMPLATE_LOOK', 'FIXED_COLOR_TEMPLATES', 'styleNow', 'fontFacesFor'];
const P = new Function(SHARED.map(piece).join('\n') + `\nreturn { ${SHARED.join(', ')} };`)();
// the panel's own functions (presence-edit.js), over the state the panel keeps: the site's style, what a look clears, the library
const panel = ({ T }) => new Function(...SHARED, 'DESIGN_TOKENS', 'LOOK_CLEAR', 'DESIGN_FONTS', `${piece('lookIsOn')}\n${piece('dcFontFaces')}\nreturn { lookIsOn, dcFontFaces };`)(...SHARED.map((n) => P[n]), T, LOOK_CLEAR, FONTS);

const FONTS = FONT_LIBRARY.map(({ id, family, css, kind, weights, fallback }) => ({ id, family, css, kind, weights, fallback }));   // as GET /dev/customization sends it
const READ = (template) => ({ template, fonts: FONTS, looks: STYLE_LOOKS, clear: LOOK_CLEAR });
const REVIEWED = { accent: '#23635a', accent_dark: '#17453f', ink: '#1c2430', soft: '#5b6572', bg: '#faf6ee', font_display: 'Playfair Display, Georgia, serif', font_body: "system-ui, -apple-system, 'Segoe UI', sans-serif" };

// ═══ the reviewed site (file 12, finding 6) ═══
{
  const now = P.styleNow(REVIEWED, READ('business-classic'));
  ok('the brand colour is the one its buttons are filled with, #23635a, never its darker shade #17453f', now.colors[0].name === 'Brand color' && now.colors[0].hex === '#23635a', now.colors[0].hex);
  ok('the other colours by name: text, lighter text, background', JSON.stringify(now.colors.slice(1).map((c) => [c.name, c.hex])) === JSON.stringify([['Text', '#1c2430'], ['Lighter text', '#5b6572'], ['Background', '#faf6ee']]));
  ok('the headings’ font by the library’s name, Playfair Display, drawn in its stack', now.heading.name === 'Playfair Display' && now.heading.css === REVIEWED.font_display && !now.heading.own);
  ok('the text’s font by the type preset’s name, Modern sans, as the panel says it, not “Your device’s own font”', now.body.name === 'Modern sans');
  ok('no ready-made look is in use (the panel rings none), and the colours are the Evergreen palette’s', now.look === null && now.colorsFrom === 'Evergreen');
  const p = panel({ T: REVIEWED });
  ok('the panel rings no look either', STYLE_LOOKS.every((l) => !p.lookIsOn(l)));
  ok('the panel’s brand colour field shows the same colour, whatever its saved kit says', P.styleBrandColour(REVIEWED, '#2f5d8a', '#000000') === '#23635a');
}

// ═══ every ready-made look: the tab names the look the panel rings, in the look's own colours and fonts ═══
for (const l of STYLE_LOOKS) {
  const T = { ...l.tokens };
  const now = P.styleNow(T, READ('business-classic'));
  const p = panel({ T });
  const ringed = STYLE_LOOKS.filter((x) => p.lookIsOn(x));
  ok(`${l.name}: the tab names it, and the panel rings it alone`, now.look && now.look.key === l.key && ringed.length === 1 && ringed[0].key === l.key, JSON.stringify([now.look && now.look.key, ringed.map((x) => x.key)]));
  if (!l.key) continue;   // Original: the template's own, below
  const fam = (v) => v.split(',')[0].trim();
  ok(`${l.name}: its brand colour and page colour, and its fonts by their library names`, now.colors[0].hex === l.tokens.accent && now.colors[3].hex === l.tokens.bg
    && now.heading.name === FONTS.find((f) => f.css === fam(l.tokens.font_display)).family && now.body.name === FONTS.find((f) => f.css === fam(l.tokens.font_body)).family, JSON.stringify([now.colors[0].hex, now.heading.name, now.body.name]));
  ok(`${l.name}: its colours come from the look`, now.colorsFrom === l.name, now.colorsFrom);
  // the picture is the panel's tile drawing, in the same colours and faces
  const tile = P.lookDrawing(l), pic = now.drawing;
  ok(`${l.name}: the tab’s picture is drawn as the panel draws the look’s tile`, ['--lk-bg', '--lk-ink', '--lk-fill', '--lk-on', '--lk-display', '--lk-body', '--lk-hw', '--lk-hcase', '--lk-br', '--lk-bsh'].every((k) => tile[k] === pic[k]),
    ['--lk-bg', '--lk-fill', '--lk-on', '--lk-br'].map((k) => `${k} ${tile[k]}/${pic[k]}`).join(' '));
  // the faces the tab loads are the ones a published site carries (lib/fonts.ts), and the panel's canvas's
  const server = fontFaceCss(libraryFontsIn(T));
  ok(`${l.name}: the font faces the tab and the panel load are the published site’s`, P.fontFacesFor(T, FONTS) === server && p.dcFontFaces(T) === server && server.length > 0);
}

// ═══ every template's own look: Original, the template's brand colour as it draws it, its own fonts ═══
for (const slug of TEMPLATES) {
  const now = P.styleNow({}, READ(slug));
  const files = await renderSnapshot(fixture(slug), { baseUrl: 'https://shop.example', formEndpoint: 'https://shop.example/forms/submit', bookEndpoint: 'https://shop.example/book' });
  const css = Object.values(files).filter((v) => typeof v === 'string').join('\n');
  // the colour the template fills its buttons with: its own --accent, unless a page rule overrides it (Slate's html:root)
  const accents = [...css.matchAll(/(?:^|[;{])--accent:(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase());
  const drawn = (css.match(/html:root\{[^}]*--accent:(#[0-9a-f]{6})/i) || [])[1] || accents[0];
  ok(`[${slug}] the brand colour is the one the template fills its buttons with (${drawn})`, !!drawn && now.colors[0].hex === drawn.toLowerCase(), now.colors[0].hex);
  ok(`[${slug}] nothing set: Original, its own fonts, colours from the template`, now.look && now.look.key === '' && now.heading.name === 'Original' && now.heading.own && now.body.name === 'Original' && now.colorsFrom === 'From your template');
}

// ═══ a template that keeps its own colours (Slate): a palette or a look brings it none ═══
{
  const now = P.styleNow(REVIEWED, READ('slate'));
  ok('Slate: its own colours whatever was picked, and said to be the template’s', now.fixed && now.colors[0].hex === '#2dd4bf' && now.colors[3].hex === '#101216' && now.colorsFrom === 'From your template');
  ok('Slate: the fonts still follow what was picked', now.heading.name === 'Playfair Display' && now.body.name === 'Modern sans');
}

// ═══ the names, one at a time ═══
{
  ok('a font the browser picks is named in words (item 431)', P.styleFontName({ font_display: 'system-ui, -apple-system, sans-serif' }, 'font_display', FONTS) === 'Your device’s own font');
  ok('a font the site doesn’t set is its template’s own: Original', P.styleFontName({}, 'font_body', FONTS) === 'Original');
  ok('a named font that is neither in the library nor a preset keeps its own name', P.styleFontName({ font_body: "'Georgia', serif" }, 'font_body', []) === 'Georgia');
  ok('a library font is named by the library even when the preset list has it too', P.styleFontName({ font_display: 'Inter, system-ui, sans-serif' }, 'font_display', FONTS) === 'Inter');
  ok('the brand colour: the site’s own accent first, then the saved kit’s, then the canvas’s', P.styleBrandColour({ accent: '#B4532A' }, '#2f5d8a', '#23635a') === '#b4532a'
    && P.styleBrandColour({}, '#2f5d8a', '#23635a') === '#2f5d8a' && P.styleBrandColour({}, null, '#23635a') === '#23635a' && P.styleBrandColour({}, 'not a colour') === null);
  ok('the palette in use is found by its accent, in any case, and Original is never “in use” by name', P.stylePalette({ accent: '#23635A' }).name === 'Evergreen' && P.stylePalette({}) === null && P.stylePalette({ accent: '#123456' }) === null);
  // a server from before the one list of looks sends no "what a look clears": the tab still tells a look
  const older = P.styleNow({ ...STYLE_LOOKS.find((l) => l.key === 'garden').tokens }, { template: 'harbor', fonts: FONTS, looks: STYLE_LOOKS, clear: {} });
  ok('with no list of what a look clears, a look is still told by everything any look sets', older.look && older.look.key === 'garden');
  ok('no looks sent at all: a site that picked its own is no look, one that set nothing is still Original', P.styleNow(REVIEWED, { template: 'harbor' }).look === null
    && P.styleNow({}, { template: 'harbor' }).look.name === 'Original' && P.styleNow({ accent: '' }, { template: 'harbor' }).look.key === '');
  ok('an unknown template reads as Business Classic', P.styleNow({}, READ('no-such-template')).colors[0].hex === '#23635a');
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
