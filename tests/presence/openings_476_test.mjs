// ── Builder item 476: the light photo's veil and two more header styles ─────────────────────────
// The Nov 29 review: "words over a light photo" washed the photo to fog under 72% white, with the line
// under the name in grey; and below the opening every template drew the same header. Eric picked
// version A (reports/sites-polish-dec-6/veil/): a shade behind the words only, the line in the page's ink.
// Two more header styles (the style setting nav_style): the main button at the end of the row, and the
// header over a dark welcome photo on Home.
//
//   deno run --allow-read --allow-env tests/presence/openings_476_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { SHELL_CSS, HERO_LIGHT_CSS } from '../../supabase/functions/presence/lib/site_shell.ts';
import { fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T12:00:00Z');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const draw = async (style, layout = 'photo', booking = '') => {
  const fx = fixture('harbor');
  fx.content.settings = { ...(fx.content.settings || {}), nav_style: style, hero_layout: layout };
  fx.content.identity = { ...fx.content.identity, booking_url: booking };
  return renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.com' });
};
const cssOf = (files) => String(Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))?.[1] || '');

ok('A1: the light veil is a shade from the words\' side, fading out across the photo, not 72% white over all of it', HERO_LIGHT_CSS.includes('.hero-photo.veil-light::before{background:linear-gradient(90deg,rgba(255,255,255,.9) 0%') && !HERO_LIGHT_CSS.includes('rgba(255,255,255,.72)'));
ok('A2: …the line under the name in the page\'s ink, and on a phone a band behind the words', HERO_LIGHT_CSS.includes('.hero-photo.veil-light .tagline{color:var(--ink') && HERO_LIGHT_CSS.includes('@media (max-width:640px){.hero-photo.veil-light::before{background:linear-gradient(180deg'));
{
  // the veil's rules ride only on a site drawn with the light photo, so every other page stays as light as before
  const light = cssOf(await draw('', 'photo-light')), dark = cssOf(await draw('', 'photo')), classic = cssOf(await draw('', ''));
  ok('A3: a site on "Words over a light photo" carries the veil\'s rules; one on the dark photo or Classic doesn\'t, nor does the shared shell', light.includes(HERO_LIGHT_CSS.trim()) && !dark.includes('veil-light') && !classic.includes('veil-light') && !SHELL_CSS.includes('veil-light'));
}
{
  const f = await draw('button', 'photo', 'https://book.example/copper');
  const home = String(f['index.html']), about = String(f['about/index.html']);
  ok('B1: "With your main button": the booking button ends the header row, on every page', /<\/div><a class="btn hdr-act" href="https:\/\/book.example\/copper">[^<]+<\/a>\n<\/div><\/header>/.test(home) && about.includes('class="btn hdr-act"'));
  ok('B2: …with no booking link, Contact us', String((await draw('button'))['index.html']).includes('<a class="btn hdr-act" href="/contact/">Contact us</a>'));
  ok('B3: …and on a phone the usual bar (its rule rides only on such a site)', cssOf(f).includes('@media (max-width:720px){header.site .hdr-act{display:none}}') && !cssOf(await draw('')).includes('hdr-act'));
}
{
  const f = await draw('over');
  ok('C1: "Over the welcome photo": on Home the header lies over a dark photo', String(f['index.html']).includes('<header class="site over">') && cssOf(f).includes('header.site.over{position:absolute'));
  ok('C2: …every other page keeps the usual header', !String(f['about/index.html']).includes('<header class="site over">'));
  ok('C3: …and so does a light photo, where white words wouldn\'t read', !String((await draw('over', 'photo-light'))['index.html']).includes('<header class="site over">'));
}

// ═══ the main button counts where the header's row stops fitting (builder item 470 with 476) ═══
{
  const { foldWidth } = await import('../../supabase/functions/presence/lib/template_kit.ts');
  const labels = ['Home', 'Services', 'About', 'FAQ', 'Contact'];
  const plain = foldWidth(undefined, labels, { name: 'Copper Line Plumbing', search: true }), withButton = foldWidth(undefined, labels, { name: 'Copper Line Plumbing', search: true, button: 'Book a visit' });
  ok('the header with your main button folds to the Menu button sooner, by about the button\'s width', withButton > plain && withButton - plain >= 100, `${plain} vs ${withButton}`);
}

console.log(`\n════ BUILDER ITEM 476, VEIL AND HEADERS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
