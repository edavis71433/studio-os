// ── Builder item 942 (the second grading of Dec 22 2026): more to choose for motion ──
// Motion had four styles and nothing else: no speed, the cards of a section all came in together, and
// a page that is one section (Services, About, FAQ, Contact, Updates) stood still, because the first
// section never moves. Now there is a speed (Slow, Normal, Quick), a switch that brings cards and
// photos in one by one, and those pages move piece by piece below the first screen. Both choices are
// style settings beside `motion` (lib/devmode.ts), so nothing changes in the database. Here: what is
// stored, and what a visitor's page gets, on real sites drawn as a publish draws them, in all eight
// designs. tests/e2e/motion-choices-942.spec.ts watches it move in Chrome's and Safari's engines.
//
//   deno run --allow-read --allow-env tests/presence/motion_choices_942_test.mjs
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const P = '../../supabase/functions/presence/lib';
const { MOTIONS, MOTION_CSS, MOTION_JS, applyMotion } = await import(`${P}/site_motion.ts`);
const { renderSnapshot, withoutMotion } = await import(`${P}/render.ts`);
const { validateThemeTokens } = await import(`${P}/devmode.ts`);
const { TEMPLATES, fullFixture, variantPages } = await import('./full_fixture.mjs');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`.slice(0, 700));
const size = (s) => new TextEncoder().encode(String(s)).length;
const html = (files) => Object.keys(files).filter((k) => k.endsWith('.html')).sort();
const drawn = new Map();
async function site(slug, tokens) {
  const key = slug + JSON.stringify(tokens); if (drawn.has(key)) return drawn.get(key);
  const s = fullFixture(slug); s.content.settings.pages = [...s.content.settings.pages, ...variantPages()];
  if (tokens) s.dev_customization = { theme_tokens: tokens };
  const files = await renderSnapshot(s, { baseUrl: 'https://shop.example' }); drawn.set(key, files); return files;
}
const styleOf = (page) => /<style id="dds-motion">([\s\S]*?)<\/style>/.exec(String(page))?.[1] ?? '';
const scriptOf = (page) => /<script id="dds-motion-js">([\s\S]*?)<\/script>/.exec(String(page))?.[1] ?? '';
// the page without its two parts, their marks and the setting's own line
const bare = (page) => String(page).replace(/<style id="dds-motion">[\s\S]*?<\/style>/, '').replace(/<script id="dds-motion-js">[\s\S]*?<\/script>/, '').replaceAll(' data-dds-each', '')
  .replace(/<style id="presence-dev">:root\{(?:--motion[\w-]*:\w+;?)+\}<\/style>/, '').replace(/ 'sha256-[\w+/=]+'/g, '');
// the boxes whose children come in one by one: [tag, class, the section they are in]
const marked = (page) => { let sec = ''; const out = []; for (const m of String(page).matchAll(/<([a-z]+)\b([^>]*)>/g)) { const c = /class="([^"]*)"/.exec(m[2])?.[1] ?? ''; if (m[1] === 'section') sec = c; if (/ data-dds-each\b/.test(m[2])) out.push([m[1], c, sec]); } return out; };

// ═══ A. kept where the motion is kept ═══
eq('A1: a speed and the switch are style settings, saved with the motion', validateThemeTokens({ motion: 'slide', motion_speed: 'slow', motion_cards: 'on' }), { tokens: { motion: 'slide', motion_speed: 'slow', motion_cards: 'on' }, rejected: [] });
eq('A2: quick is the other speed; Normal and off are no setting at all, and nothing else is taken', [validateThemeTokens({ motion_speed: 'quick' }).tokens, validateThemeTokens({ motion_speed: 'normal', motion_cards: 'off' }).rejected, validateThemeTokens({ motion_speed: '1s;}', motion_cards: 'yes' }).rejected], [{ motion_speed: 'quick' }, ['motion_speed', 'motion_cards'], ['motion_speed', 'motion_cards']]);

// ═══ B. the speed ═══
{
  const times = (css) => [...css.matchAll(/animation:(dds-\w+) ([\d.]+)s/g)].map((m) => [m[1], Number(m[2])]);
  const wrong = [], others = [];
  for (const m of MOTIONS) {
    const normal = (await site('aurora', { motion: m }))['index.html'], [slow, quick] = [(await site('aurora', { motion: m, motion_speed: 'slow' }))['index.html'], (await site('aurora', { motion: m, motion_speed: 'quick' }))['index.html']];
    const [s, n, q] = [slow, normal, quick].map((p) => times(styleOf(p)));
    if (styleOf(normal) !== MOTION_CSS[m] || !n.length || !n.every(([name, t], i) => s[i]?.[0] === name && s[i][1] > t * 1.3 && q[i]?.[0] === name && q[i][1] < t / 1.3)) wrong.push(`${m}: ${JSON.stringify([s, n, q])}`);
    const same = (p) => styleOf(p).replace(/animation:(dds-\w+) [\d.]+s/g, 'animation:$1'); if (same(slow) !== same(normal) || same(quick) !== same(normal) || bare(slow) !== bare(normal) || bare(quick) !== bare(normal) || scriptOf(slow) !== scriptOf(normal)) others.push(m);
  }
  eq('B1: in every style, Slow takes longer than Normal and Quick is over sooner, the welcome photo’s zoom too', wrong, []);
  eq('B2: and the speed changes nothing else on the page', others, []);
  ok('B3: a speed there isn’t is Normal', String(applyMotion({ 'index.html': '<head></head><body><main><section>a</section></main></body>' }, 'gentle', { speed: 'warp' })['index.html']).includes(MOTION_CSS.gentle));
}

// ═══ C. cards and photos one by one, when switched on ═══
const CARDS = ['svc-grid', 'cards', 'card-grid', 'gallery', 'cols', 'rw-grid', 'ft-grid', 'fn-list', 'pp-grid'];
{
  const home = marked((await site('aurora', { motion: 'gentle' }))['index.html']);
  eq('C1: switched off, nothing on the front page comes in by itself but its sections', home, []);
  const seen = new Set(), odd = [], missed = [];
  for (const slug of TEMPLATES) {
    const files = await site(slug, { motion: 'gentle', motion_cards: 'on' });
    for (const p of html(files)) {
      const page = String(files[p]), main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
      if (marked(page).length !== marked(main).length) odd.push(`${slug} ${p}: marked outside the page’s own sections`);
      for (const [tag, cls, sec] of marked(page)) {
        const c = cls.split(' ')[0]; seen.add(c);
        if (/^hero\b/.test(sec)) odd.push(`${slug} ${p}: .${c} in the welcome`);
        if (c === 'gallery' && /\bv-(masonry|filmstrip)\b/.test(sec)) odd.push(`${slug} ${p}: a ${sec} gallery has no rows`);
        if (![...CARDS, 'faq', 'prose', 'post-list', 'block'].includes(c)) odd.push(`${slug} ${p}: <${tag} class="${cls}">`);
      }
      // every row of cards outside the welcome is marked
      let at = ''; for (const m of main.matchAll(/<(section|div|ul|ol) class="([^"]*)"([^>]*)>/g)) { if (m[1] === 'section') { at = m[2]; continue; } const c = m[2].split(' ')[0]; if (CARDS.includes(c) && !/^hero\b/.test(at) && !(c === 'gallery' && /\bv-(masonry|filmstrip)\b/.test(at)) && !/ data-dds-each\b/.test(m[3])) missed.push(`${slug} ${p}: .${c}`); }
    }
  }
  eq('C2: switched on, every row of cards or photos is marked, in all eight designs', [missed.slice(0, 5), CARDS.filter((c) => !seen.has(c))], [[], []]);
  eq('C3: and nothing else: not the welcome, the header or the footer, nor a gallery with no rows', odd.slice(0, 5), []);
  const on = scriptOf((await site('aurora', { motion: 'gentle', motion_cards: 'on' }))['index.html']), off = scriptOf((await site('aurora', { motion: 'gentle' }))['index.html']);
  const step = (s) => Number(/Math\.min\(i-1,5\)\*(\d+)/.exec(s)?.[1] ?? 0);
  const [slow, quick] = [step(scriptOf((await site('aurora', { motion: 'gentle', motion_cards: 'on', motion_speed: 'slow' }))['index.html'])), step(scriptOf((await site('aurora', { motion: 'gentle', motion_cards: 'on', motion_speed: 'quick' }))['index.html']))];
  ok('C4: one after another by a tenth of a second, longer at Slow and shorter at Quick, and no card waits its turn for a second', off === MOTION_JS && step(off) === 0 && step(on) === 100 && slow > 100 && slow * 5 < 1000 && quick < 100 && quick > 0, [step(off), quick, step(on), slow].join());
  let parses = true; for (const s of [on, off]) try { new Function(s); } catch (e) { parses = String(e); }
  ok('C5: both scripts parse, and have nothing a site’s safety rule would take for a handler', parses === true && ![on, off].some((s) => /\bon[a-z]+=/.test(s)), String(parses));
}

// ═══ D. a page that is one section moves piece by piece, whatever the switch says ═══
{
  const want = [], quiet = [];
  for (const slug of TEMPLATES) {
    const files = await site(slug, { motion: 'gentle' });
    for (const p of html(files)) {
      const m = marked(files[p]), main = /<main[\s\S]*<\/main>/.exec(String(files[p]))[0], built = /<section class="[^"]*\bbuilt\b/.test(main);
      if (built && !m.some(([tag, c]) => tag === 'section' && /\bbuilt\b/.test(c))) want.push(`${slug} ${p}`);   // Services, About, FAQ, Contact, whatever the design calls them
      if (p === 'updates/index.html' && m.map(([, c]) => c).join() !== 'post-list') want.push(`${slug} ${p}: ${JSON.stringify(m)}`);
      if (built) for (const c of ['svc-grid', 'cards', 'faq', 'prose']) if (new RegExp(`<(?!dd)\\w+ class="${c}\\b`).test(main) && !m.some(([, x]) => x.split(' ')[0] === c)) want.push(`${slug} ${p}: .${c}`);
      if (/^(privacy|accessibility|search|thanks|not-sent)\//.test(p) || p === '404.html' || (p.startsWith('updates/') && !/^updates\/(index|category)/.test(p))) if (m.length) quiet.push(`${slug} ${p}: ${JSON.stringify(m)}`);
    }
  }
  eq('D1: Services, About, FAQ, Contact and the list of updates, in all eight designs', want.slice(0, 6), []);
  eq('D2: what is there to be read stays still: an update, privacy, accessibility, the search and the thank-you pages', quiet.slice(0, 6), []);
  const page = (body, o) => String(applyMotion({ 'our-work/index.html': `<head></head><body><header><div class="cards"></div></header><main id="main">${body}</main><footer><div class="cols"></div></footer></body>` }, 'gentle', o)['our-work/index.html']);
  const title = '<section class="hero wrap"><h1>Our work</h1><div class="cards">a</div></section>', photos = '<section class="block wrap block-gallery"><h2>Work</h2><div class="gallery"><figure class="ga"></figure></div></section>';
  eq('D3: so does an owner’s own page with one section under its title; with two, only the sections move', [marked(page(title + photos)), marked(page(title + photos + photos)), marked(page(title + photos + photos, { cards: 'on' })).length], [[['div', 'gallery', 'block wrap block-gallery']], [], 2]);
  eq('D4: long words on such a page stay still', marked(page(title + '<section class="block wrap block-richtext"><div class="prose"><p>a</p><p>b</p></div></section>')), []);
}

// ═══ E. what must stay true ═══
{
  const map = { 'index.html': '<head></head><body><main><section class="block built"><div class="cards"></div></section></main></body>' };
  ok('E1: a speed or the switch left over with no motion picked draws nothing', applyMotion(map, '', { speed: 'slow', cards: 'on' }) === map && applyMotion(map, undefined, { speed: 'slow', cards: 'on' }) === map);
  const [plain, left] = [await site('meadow', undefined), await site('meadow', { motion_speed: 'slow', motion_cards: 'on' })];
  ok('E2: so a still site’s pages are the ones it had, but for the settings’ own line', html(plain).every((p) => bare(left[p]) === bare(plain[p])) && Object.keys(left).sort().join() === Object.keys(plain).sort().join());
  const differs = [], heavy = []; let most = 0;
  for (const slug of TEMPLATES) for (const m of MOTIONS) {
    const files = await site(slug, { motion: m, motion_speed: 'slow', motion_cards: 'on' }), still = await site(slug, undefined);
    if (Object.keys(files).sort().join() !== Object.keys(still).sort().join()) differs.push(`${slug} ${m}: another style sheet`);
    for (const p of html(files)) { if (bare(files[p]) !== bare(still[p])) differs.push(`${slug} ${m} ${p}`); const more = size(files[p]) - size(still[p]); most = Math.max(most, more); if (more >= 2000) heavy.push(`${slug} ${m} ${p}: ${more}`); }
  }
  eq('E3: with everything on, a page is the still page plus its two parts and their marks, with the same style sheet', differs.slice(0, 5), []);
  ok('E4: and all of it stays under 2 kB on every page of every design', !heavy.length && most > 0, heavy.slice(0, 5).join('; '));
  console.log(`      the most any page carries: ${most} bytes`);
  const s = fullFixture('aurora'), dev = (t) => ({ ...s, dev_customization: { theme_tokens: t, custom_css: '', custom_html: '' } });
  eq('E5: the page being edited knows none of the three, so changing one never draws it again', withoutMotion(dev({ accent: '#335577', motion: 'zoom', motion_speed: 'slow', motion_cards: 'on' })).dev_customization, dev({ accent: '#335577' }).dev_customization);
}

console.log(`\n════ BUILDER ITEM 942: SPEED, CARDS ONE BY ONE, INNER PAGES: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
