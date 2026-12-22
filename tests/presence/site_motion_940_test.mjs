// ── Builder item 940 (the second grading of Dec 22 2026): the two motion styles that went wrong ──
// Scale grew a section from its middle, so a long one left a gap and jumped, and a link to it landed
// with its heading behind the header. Zoom moved the welcome photo of five openings of seven, so in
// three designs of eight a new site's photo stood still, and in the restaurant design it swelled past
// its own edges. A last section of one line never showed on a tall screen. Here the rules a visitor's
// page gets, on real sites drawn as a publish draws them: all eight designs with every opening.
// tests/e2e/site-motion-940.spec.ts measures the same in Chrome's and Safari's engines.
//
//   deno run --allow-read --allow-env tests/presence/site_motion_940_test.mjs
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const P = '../../supabase/functions/presence/lib';
const { MOTIONS, MOTION_CSS, MOTION_JS, applyMotion } = await import(`${P}/site_motion.ts`);
const { renderSnapshot } = await import(`${P}/render.ts`);
const { HERO_LAYOUTS } = await import(`${P}/template_openings.ts`);
const { TEMPLATES, fullFixture } = await import('./full_fixture.mjs');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));

// The rules of a stylesheet, media blocks and all: [selector, declarations], a keyframe's as "@keyframes name step".
const rules = (css) => [...css.replace(/@media[^{]*\{/g, '').replace(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g, (_m, name, steps) => steps.replace(/([^{}]+)\{/g, (_n, step) => `@keyframes ${name} ${step.trim()}{`))
  .matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);

// ═══ A. a waiting section keeps its place, and nothing of the motion stays on one that came in ═══
for (const m of MOTIONS) {
  const all = rules(MOTION_CSS[m]), waits = all.filter(([s]) => s.includes('.dds-rise')), comes = all.filter(([s]) => /^\.dds-up$/.test(s)), steps = all.filter(([s]) => s.startsWith('@keyframes dds-in'));
  eq(`A ${m}: a section that waits is only see-through, and never while the keyboard is in it`, waits, [['.dds-rise:not(:focus-within)', 'opacity:0']]);
  ok(`A ${m}: it comes in by a run that starts elsewhere and ends where the section is, and leaves nothing behind`, comes.length === 1 && /^animation:dds-in [\d.]+s ease backwards$/.test(comes[0][1]) && steps.length === 1 && steps[0][0] === '@keyframes dds-in from', JSON.stringify([comes, steps]));
}
{
  const from = (m) => (rules(MOTION_CSS[m]).find(([s]) => s === '@keyframes dds-in from') || ['', ''])[1];
  const [, scale, up] = /^opacity:0;scale:([\d.]+);translate:0 -([\d.]+)%$/.exec(from('scale')) || [];
  ok('A5: Scale grows with its top edge held still, however long the section: it is moved up by half of what it is short', Math.abs((1 - scale) / 2 - up / 100) < 1e-9, from('scale'));
  eq('A6: Gentle and Zoom come from a little lower', [from('gentle'), from('zoom')], Array(2).fill('opacity:0;translate:0 18px'));
}

// ═══ B. the script ═══
{
  let parses = true; try { new Function(MOTION_JS); } catch (e) { parses = String(e); }
  ok('B1: it parses, and has nothing a site’s safety rule would take for a handler', parses === true && !/\bon[a-z]+=/.test(MOTION_JS), String(parses));
  const marks = MOTION_JS.indexOf('c.add(r)'), looks = MOTION_JS.indexOf('o=new IntersectionObserver');
  ok('B2: nothing is marked to wait until the browser has looked at the page, and never the first section', marks > looks && looks > 0 && (MOTION_JS.match(/\.add\(r\)/g) || []).length === 1 && MOTION_JS.includes('q("main>section~section,[data-dds-each]>*")'));
  ok('B3: a visitor asking for less motion, or a browser that can’t watch, gets nothing marked', MOTION_JS.startsWith('(()=>{if(!window.IntersectionObserver||matchMedia("(prefers-reduced-motion: reduce)").matches)return;'));
}

// ═══ C. Zoom: the welcome photo of every design, with every opening a site can have ═══
// The photo's own frame is the element round it; the zoom has to reach the photo, and the frame has to hold it in.
{
  const css = MOTION_CSS.zoom, zooms = rules(css).filter(([, d]) => d.includes('animation:dds-zoom')).map(([sel]) => sel).join(',');
  const reach = [...zooms.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const missed = [], loose = [], still = [], size = (s) => new TextEncoder().encode(String(s)).length; let photos = 0, most = 0;
  const bare = (h) => h.replace(/<style id="dds-motion">[\s\S]*?<\/style>/, '').replace(/<script id="dds-motion-js">[\s\S]*?<\/script>/, '').replace('<style id="presence-dev">:root{--motion:zoom}</style>', '').replace(/ 'sha256-[\w+/=]+'/g, '');
  for (const slug of TEMPLATES) for (const l of HERO_LAYOUTS) {
    const s = fullFixture(slug); s.content.settings.hero_layout = l.value;
    const plain = await renderSnapshot(s, { baseUrl: 'https://shop.example' });
    s.dev_customization = { theme_tokens: { motion: 'zoom' } };
    const files = await renderSnapshot(s, { baseUrl: 'https://shop.example' });
    const page = String(files['index.html']), sheet = String(files[Object.keys(files).find((k) => /^assets\/site-.*\.css$/.test(k))]);
    const hero = /<section class="hero[\s\S]*?<\/section>/.exec(page)[0], where = `${slug}, ${l.name}`;
    const frames = [...hero.matchAll(/<div class="([^"]+)"[^>]*>(?:<picture>(?:<source[^>]*>)*)?<img /g)].map((m) => m[1]);
    if (l.value === 'type') { if (hero.includes('<img')) still.push(`${where}: words alone, yet a photo`); continue; }
    if (!frames.length || frames.length !== (hero.match(/<img /g) || []).length) still.push(`${where}: ${frames.length} frames`);
    photos += frames.length;
    for (const f of frames) {
      if (!reach.includes(f)) missed.push(`${where}: .${f}`);
      // its frame cuts off what grows past it: said by the design, the opening or the motion itself
      if (!rules(sheet + css).some(([sel, d]) => sel.split(',').some((x) => x.trim().endsWith(`.${f}`)) && /overflow:hidden/.test(d))) loose.push(`${where}: .${f}`);
    }
    // the page is the one without a motion plus its two parts (with the setting's own line and the script's name in the page's safety rule), so with no
    // script every section shows; and its stylesheet, named by what is in it, is the same: the script's words bring no section's rules along
    if (Object.keys(plain).sort().join() !== Object.keys(files).sort().join() || bare(page) !== bare(String(plain['index.html'])) || bare(page) === page) still.push(`${where}: more than the two parts differs from the page without a motion`);
    most = Math.max(most, size(page) - size(plain['index.html']));
  }
  eq('C1: every opening with a photo was drawn, in all eight designs', [TEMPLATES.length, still], [8, []]);
  eq(`C2: the zoom reaches every one of the ${photos} photos`, missed, []);
  eq('C3: and each frame holds its photo in as it grows', loose, []);
  ok('C7: on a real page it all comes to less than 2 kB', most > 0 && most < 2000, `${most} bytes`);
}
{
  // the design that narrows and rounds the photo itself: under Zoom its frame takes the photo's own numbers
  const src = read('supabase/functions/presence/templates/restaurant-classic/1.0.0/render.ts');
  const photo = /\.hero-img img\{[^}]*max-width:(\d+px);border-radius:(\d+px)[^}]*\}/.exec(src);
  const page = (template, motion = 'zoom') => String(applyMotion({ 'index.html': '<head></head><body><main><section>a</section></main></body>' }, motion, { template })['index.html']);
  ok('C4: in the restaurant design the photo’s frame has the photo’s own width and corners', !!photo && page('restaurant-classic').includes(`.hero-img{max-width:${photo[1]};border-radius:${photo[2]};margin-left:auto;margin-right:auto}`), String(photo));
  ok('C5: and in no other design or motion', TEMPLATES.filter((t) => page(t).includes('max-width:860px')).join() === 'restaurant-classic' && ['gentle', 'slide', 'scale'].every((m) => !page('restaurant-classic', m).includes('max-width:860px')));
  const others = TEMPLATES.filter((t) => t !== 'restaurant-classic' && !/\.hero-img\{[^}]*overflow:hidden/.test(read(`supabase/functions/presence/templates/${t}/1.0.0/render.ts`)));
  eq('C6: every other design frames its photo itself', others, []);
}

// ═══ D. what a page weighs, and what a site without a motion sends ═══
{
  const page = '<html><head></head><body><main><section>a</section></main></body></html>', size = (s) => new TextEncoder().encode(String(s)).length;
  const adds = MOTIONS.map((m) => size(applyMotion({ 'index.html': page }, m, { template: 'restaurant-classic' })['index.html']) - size(page));
  ok('D1: every motion adds less than 2 kB to a page', adds.every((n) => n > 0 && n < 2000), adds.join(', '));
  const map = { 'index.html': page };
  ok('D2: with no motion, or one there isn’t, the pages are the very same ones', applyMotion(map, undefined) === map && applyMotion(map, '') === map && applyMotion(map, 'bounce') === map);
  const render = read('supabase/functions/presence/lib/render.ts');
  ok('D3: this code is read only for a site that has a motion, never at a cold start', !/^import .*site_motion/m.test(render) && /!tokens\?\.motion \? drawn\s+: \(await import\('\.\/site_motion\.ts'\)\)\.applyMotion\(drawn, tokens\.motion, \{ template: snapshot\.template_slug, speed: tokens\.motion_speed, cards: tokens\.motion_cards \}\)/.test(render));
}

console.log(`\n════ BUILDER ITEM 940: MOTION, SCALE AND ZOOM: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
