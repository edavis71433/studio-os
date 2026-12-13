// ── Builder item 602, first half: a page asks at once only for the fonts its first screen draws ──
// The Nov 30 speed test: on the plumber's home, four font files (69 kB) were fetched at the same high
// priority as the 89 kB cover photo. A page now preloads the heading font only in the face its
// headings are drawn in, and the body font regular and bold (the words, the menu, the buttons); every
// file keeps its @font-face rule, so one used further down still loads when it is drawn.
//
//   deno run --allow-read --allow-env tests/presence/font_preload_602_test.mjs
import { FONT_LIBRARY, fontStack, headingFace, firstScreenFonts } from '../../supabase/functions/presence/lib/fonts.ts';
import { devLayerFragments, renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { TEMPLATES, fixture } from './full_fixture.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const font = (id) => FONT_LIBRARY.find((f) => f.id === id);
const names = (list) => list.map(([f, w]) => `${f.id}-${w}`).join(' ');
const preloads = (html) => [...String(html).matchAll(/<link rel="preload" as="font"[^>]*href="\/fonts\/library\/([^"]+)\.woff2"/g)].map((m) => m[1]);
const faces = (html) => [...String(html).matchAll(/src:url\(\/fonts\/library\/([^)]+)\.woff2\)/g)].map((m) => m[1]);

// ═══ A. each template's headings, read from its own stylesheet ═══
// A library family has a 400 and a 700 file; browsers draw 500 or less from 400 and 600 or more from 700.
const ROOT = new URL('../../', import.meta.url);
for (const slug of TEMPLATES) {
  const css = Deno.readTextFileSync(new URL(`supabase/functions/presence/templates/${slug}/1.0.0/render.ts`, ROOT));
  const shared = /(?:^|[}\s])h1,h2,h3(?:,[^{]*)?\{[^}]*font-weight:(\d+)/.exec(css)?.[1];
  const own = /(?:^|[}\s])h1\{[^}]*font-weight:(\d+)/.exec(css)?.[1];
  const weight = Number(own || shared);
  ok(`A [${slug}]: its headings are drawn from the ${weight >= 600 ? 700 : 400} file (font-weight ${weight})`, weight > 0 && headingFace(slug) === (weight >= 600 ? 700 : 400), `found ${weight}`);
}
ok('A: a look that sets regular headings (Blush) draws them from the 400 file', headingFace('harbor', { heading_weight: '400' }) === 400 && headingFace('harbor', {}) === 700);

// ═══ B. which files a style asks for at once ═══
const pf = font('playfair-display'), inter = font('inter');
const two = { font_display: fontStack(pf), font_body: fontStack(inter) };
ok('B1: two families: the heading face, the body regular and bold, not the heading family\'s other file', names(firstScreenFonts(two, 'harbor')) === 'playfair-display-700 inter-400 inter-700', names(firstScreenFonts(two, 'harbor')));
ok('B2: on a template with regular headings, the heading family\'s regular file instead', names(firstScreenFonts(two, 'atelier')) === 'playfair-display-400 inter-400 inter-700');
ok('B3: one family for both: its two files, once each', names(firstScreenFonts({ font_display: fontStack(inter), font_body: fontStack(inter) }, 'harbor')) === 'inter-700 inter-400');
ok('B4: a heading family alone: only its heading face (the words stay in the system font)', names(firstScreenFonts({ font_display: fontStack(pf) }, 'slate')) === 'playfair-display-700');
ok('B5: a body family alone: regular and bold', names(firstScreenFonts({ font_body: fontStack(inter) }, 'meadow')) === 'inter-400 inter-700');
ok('B6: no library font, nothing to ask for', firstScreenFonts({ accent: '#23635a', font_display: 'Georgia, serif' }, 'harbor').length === 0);

// ═══ C. the style layer and a drawn page ═══
{
  const layer = devLayerFragments({ theme_tokens: two, custom_css: '', custom_html: '' }, 'harbor').style;
  ok('C1: the style layer preloads three files and still names all four', preloads(layer).join(' ') === 'playfair-display-700 inter-400 inter-700' && faces(layer).length === 4, `${preloads(layer)} / ${faces(layer)}`);
  ok('C2: without a template, headings count as bold', preloads(devLayerFragments({ theme_tokens: two, custom_css: '', custom_html: '' }).style).join(' ') === 'playfair-display-700 inter-400 inter-700');
}
for (const slug of ['harbor', 'atelier']) {
  const fx = fixture(slug);
  const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z', dev_customization: { theme_tokens: two, custom_css: '', custom_html: '' } }, { baseUrl: 'https://garden.example' });
  const home = String(files['index.html'] || ''), about = String(files['about/index.html'] || '');
  const want = slug === 'atelier' ? 'playfair-display-400 inter-400 inter-700' : 'playfair-display-700 inter-400 inter-700';
  ok(`C [${slug}]: every page preloads only its first screen's three files, each named by a font rule`, [home, about].every((h) => preloads(h).join(' ') === want && preloads(h).every((p) => faces(h).includes(p))), preloads(home).join(' '));
}

console.log(`\n════ BUILDER ITEM 602, FONTS ASKED FOR AT ONCE: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
