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
import { fixture, TEMPLATES } from './full_fixture.mjs';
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
const PHOTO = { alt: 'A garden', variants: { w400: 'media/garden-400.webp', w800: 'media/garden-800.webp', w1600: 'media/garden-1600.webp' }, width: 1600, height: 1000 };
const cssOf = (files) => String(Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))?.[1] || '');

// Live checks, Dec 21: on Atelier, whose words are centred, the right half of the name and the second button
// were hard to read. The shade is a box as wide as the words now, so what it does is worked out here for each
// look: the shade over the darkest and the lightest photo there can be, and each word's colour against that.
{
  const tokens = (css) => { const out = {}; for (const m of css.matchAll(/:root\{([^}]*)\}/g)) for (const d of m[1].split(';')) { const [k, v] = d.split(/:(.*)/); if (/^--/.test(k || '')) out[k.trim()] = v.trim(); } return out; };
  const value = (t, expr) => { const m = /^var\((--[\w-]+)(?:,(.*))?\)$/.exec(expr.trim()); if (!m) return expr.trim(); return t[m[1]] !== undefined ? value(t, t[m[1]]) : m[2] !== undefined ? value(t, m[2]) : ''; };
  const rgb = (h) => { const x = h.replace('#', ''); const f = x.length === 3 ? [...x].map((c) => c + c).join('') : x; return [0, 2, 4].map((k) => parseInt(f.slice(k, k + 2), 16)); };
  const lum = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const rule = (css, sel) => { const k = css.indexOf(sel + '{'); return k < 0 ? {} : Object.fromEntries(css.slice(k + sel.length + 1, css.indexOf('}', k)).split(';').map((d) => d.split(/:(.*)/).slice(0, 2))); };
  for (const slug of TEMPLATES) {
    const fx = fixture(slug);
    fx.content.settings = { ...(fx.content.settings || {}), hero_layout: 'photo-light', cover: fx.content.settings?.cover || PHOTO };
    fx.content.identity = { ...fx.content.identity, booking_url: 'https://book.example/x' };
    const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.com' });
    const css = cssOf(files), t = tokens(css), hero = '.hero-photo.veil-light';
    const shade = rule(css, `${hero} :is(.hl-words,.hc-words)::before`), alpha = Number(shade.opacity || 0), back = rgb(value(t, shade.background || '#fff'));
    const over = (photo) => back.map((v, k) => v * alpha + photo[k] * (1 - alpha));
    const words = rgb(value(t, rule(css, `${hero} :is(.tagline,.kicker)`).color || '#777777')), name = rgb(value(t, 'var(--ink)'));
    const worst = Math.min(...[[0, 0, 0], [255, 255, 255]].flatMap((p) => [ratio(words, over(p)), ratio(name, over(p))]));
    ok(`A1: ${slug}: the name, the line and the town read on any photo (${worst.toFixed(1)} to 1 at worst)`, worst >= 4.5, JSON.stringify(shade));
    const ghost = rule(css, `${hero} .btn.ghost`), g = ratio(rgb(value(t, ghost.color || '#777777')), rgb(value(t, ghost.background || '#777777')));
    ok(`A2: ${slug}: …and so does the second button, on a ground of its own (${g.toFixed(1)} to 1)`, g >= 4.5 && value(t, ghost.background || '') !== 'transparent', JSON.stringify(ghost));
    const home = String(files['index.html']);
    ok(`A2: ${slug}: the shade is as wide as the words, and the photo has none of its own`, /<div class="(?:hl-words|hc-words)">\s*(?:<p class="kicker"|<h1)/.test(home) && css.includes(`${hero}::before{background:none}`));
  }
}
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
