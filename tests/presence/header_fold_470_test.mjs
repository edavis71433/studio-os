// ── Builder item 470: the menu folds whenever the header's row doesn't fit ───────────────────
// It folded only at 720 px and under, so every iPad held upright got the name, the links and the
// search box over two or three rows. A site's fold width is now worked out when it is drawn
// (template_kit foldWidth), from its own name, logo and links and its template's type sizes, and
// the same width goes into every page's first-paint rules, the stylesheet and the scripts-off rule.
// The visitor's own browser then raises it where the row still doesn't fit (the site's script;
// tests/e2e/header-fold-470.spec.ts). New sites start with the search box off.
//
//   deno run --allow-read --allow-env tests/presence/header_fold_470_test.mjs
import { foldWidth } from '../../supabase/functions/presence/lib/template_kit.ts';
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { MENU_BREAK, FOLD_ALWAYS, shellCss, shellCritical, shellNoscript, MENU_JS } from '../../supabase/functions/presence/lib/site_shell.ts';
import { TEMPLATES, fixture } from './full_fixture.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const rowOf = (slug) => {
  const m = /header: \{ link: ([\d.]+), pad: (\d+), name: ([\d.]+), max: (\d+), edge: (\d+) \}/.exec(Deno.readTextFileSync(new URL(`supabase/functions/presence/templates/${slug}/1.0.0/render.ts`, ROOT)));
  return m && { link: +m[1], pad: +m[2], name: +m[3], max: +m[4], edge: +m[5] };
};

// ═══ A. the width, on its own ═══
const ROW = { link: 9, pad: 28, name: 10, max: 1080, edge: 24 };
ok('A1: a short menu never folds wider than a phone needs', foldWidth(ROW, ['Home', 'Contact'], { name: 'Ann’s', search: false }) === MENU_BREAK);
const six = ['Home', 'Services', 'About', 'FAQ', 'Updates', 'Contact'];
const w6 = foldWidth(ROW, six, { name: 'Copper Line Plumbing', search: true });
ok('A2: six links, a name and the search button fold under about 850 px, so an iPad held upright folds', w6 > 768 && w6 < 900, String(w6));
ok('A3: the search box off gives the row its room back', foldWidth(ROW, six, { name: 'Copper Line Plumbing', search: false }) === w6 - 58);
ok('A4: a logo takes room beside the name', foldWidth(ROW, six, { name: 'Copper Line Plumbing', search: true, logo: 100 }) === w6 + 112);
ok('A5: a row too long for the widest page always folds', foldWidth(ROW, [...six, 'Pricing', 'Free Tools', 'Results', 'Reviews'], { name: 'Copper Line Plumbing and Drains', search: true }) === FOLD_ALWAYS);
ok('A6: with the name on its own row (Centered, Editorial) only the links count', foldWidth(ROW, six, { name: 'A very long business name indeed', search: true, column: true }) === MENU_BREAK);
ok('A7: bigger type (a look\'s font scale) needs more room', foldWidth(ROW, six, { name: 'Copper Line Plumbing', search: true, scale: 1.08 }) > w6);

// ═══ B. each template's numbers against the browser (Chromium, each sample with its own fonts, Dec 6 2026) ═══
// The narrowest window at which each sample's header was still one row, with its six links, its name and
// the search button. The estimate must never be under it (or the first paint would wrap), and stays
// within 12% over it (or a header that fits would fold for nothing).
const MEASURED = { atelier: 828, aurora: 772, 'business-classic': 832, harbor: 724, meadow: 816, 'restaurant-classic': 724, slate: 848 };
for (const slug of TEMPLATES) {
  const row = rowOf(slug), fx = fixture(slug);
  ok(`B [${slug}]: its header's numbers are on its own look`, !!row);
  if (!row || !MEASURED[slug]) continue;
  const labels = ['Home', slug === 'restaurant-classic' ? 'Menu' : slug === 'meadow' ? 'Products' : slug === 'slate' ? 'Classes' : 'Services', 'About', 'FAQ', 'Updates', 'Contact'];
  const w = foldWidth(row, labels, { name: fx.content.identity.business_name, search: true });
  ok(`B [${slug}]: folds at ${w}, never under the measured ${MEASURED[slug]} and within 12% of it`, w >= MEASURED[slug] && w <= MEASURED[slug] * 1.12, String(w));
}

// ═══ C. one width on every page of a drawn site ═══
const foldOf = (html) => Number(/\.site-menu\{display:contents\}[^@]*@media \(max-width:(\d+)px\)/.exec(html)?.[1] || 0);
for (const slug of TEMPLATES) {
  const fx = fixture(slug);
  const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.test' });
  const pages = Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string');
  const css = String(Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))?.[1] || '');
  const w = foldOf(pages[0][1]);
  ok(`C [${slug}]: every page folds at the same width (${w}), in its first-paint rules, the stylesheet and with scripts off`, w >= MENU_BREAK && pages.every(([, h]) => h.includes(shellCritical(w)) && h.includes(shellNoscript(w))) && css.includes(shellCss(w)), String(w));
  ok(`C [${slug}]: a phone's taps stay a phone's (44 px at 720 and under)`, css.includes(`@media (max-width:${MENU_BREAK}px){\na[href^="tel:"]`));
  const long = structuredClone(fx);
  long.content.settings = { ...(long.content.settings || {}), pages: [...(long.content.settings?.pages || []), ...['Pricing', 'Free Tools', 'Results', 'Reviews'].map((t) => ({ slug: t.toLowerCase().replace(/ /g, '-'), title: t, blocks: [] }))] };
  const lw = foldOf(String((await renderSnapshot({ ...long, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.test' }))['index.html']));
  ok(`C [${slug}]: four more pages in the menu fold it wider, or always`, lw > w || lw === FOLD_ALWAYS, `${w} → ${lw}`);
}

// ═══ D. the script ═══
ok('D1: the site\'s script measures the row and raises the fold rules it finds; it no longer waits on a fixed 720', MENU_JS.includes('dds-row') && MENU_JS.includes('mediaText=') && !MENU_JS.includes('max-width:720px'));
ok('D2: …and opens a dropdown on a tap without a mouse', MENU_JS.includes('matchMedia("(hover:hover)")'));
let parses = true; try { new Function(MENU_JS); } catch (e) { parses = String(e); }
ok('D3: the script parses and has no inline handler', parses === true && !/\bon[a-z]+=/.test(MENU_JS), String(parses));

console.log(`\n════ BUILDER ITEM 470, THE HEADER FOLDS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
