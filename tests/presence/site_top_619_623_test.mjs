// ── The top of Home, the header and the two legal pages (builder items 619, 620, 621, 623) ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_top_619_623_test.mjs
// Gaps the studio's own site found when it was rebuilt on Studio OS (Dec 6 2026):
//   619  the top of Home held one line under the headline (the third sentence of the opening was
//        left out), and its main button could only say "Get in touch". Now a second line, and the
//        button's own words (migration 0400).
//   620  setting hours always put "Open now" at the top of Home. A business that goes to its
//        customers may keep its hours to the footer (the style setting open_now: off).
//   621  with seven menu items the search box dropped to a second row (the rules here; the rows
//        are measured in a browser in tests/e2e/site-top-619-623.spec.ts).
//   623  a site couldn't put its own words on /privacy/ or /accessibility/. Now one of its own
//        pages can stand in for either.
// Drawn with the real renderer from the Harbor fixture. Every business here is made up.
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-06T12:00:00Z');   // the fixture's day; Open now's script reads none of it
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { validateIdentity } = await import('../../supabase/functions/presence/lib/validate.ts');
const { validateThemeTokens } = await import('../../supabase/functions/presence/lib/devmode.ts');
const { pageShowFields, applyStandInPages } = await import('../../supabase/functions/presence/lib/page_access.ts');
const { SEARCH_CSS, SEARCH_ROW_CSS } = await import('../../supabase/functions/presence/lib/search_index.ts');
const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
const { handlePutIdentity, identityRead, EDITOR_IDENTITY_COLS } = await import('../../supabase/functions/presence/routes/identity.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

const fx = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/fixture.json', import.meta.url)));
const draw = async (edit = (c) => c, tokens = null, slug = 'harbor') => {
  const f = slug === 'harbor' ? fx : JSON.parse(Deno.readTextFileSync(new URL(`../../supabase/functions/presence/templates/${slug}/1.0.0/fixture.json`, import.meta.url)));
  const content = edit(structuredClone(f.content));
  return renderSnapshot({ content, content_contract_version: f.content_contract_version, template_slug: slug, template_version: '1.0.0', created_at: '2026-12-06T12:00:00Z', dev_customization: tokens ? { theme_tokens: tokens, custom_css: '', custom_html: '' } : null }, { baseUrl: 'https://copper.example' });
};
const home = (files) => String(files['index.html']);
const css = (files) => String(Object.entries(files).find(([k]) => k.startsWith('assets/site-') && k.endsWith('.css'))?.[1] || '');
const withLayout = (layout, more = {}) => (c) => { c.settings = { ...(c.settings || {}), hero_layout: layout }; Object.assign(c.identity, more); return c; };
const MORE = 'Same-day repairs across Glendale and Burbank, with the price agreed before any work starts.';

// ═══ 619: a second line, and the button's own words ═══
{
  ok('619 A1: the two fields save at their sizes', validateIdentity({ opening_more: 'x'.repeat(300), booking_label: 'Book a free call' }).ok);
  const long = validateIdentity({ opening_more: 'x'.repeat(301), booking_label: 'y'.repeat(41) });
  ok('619 A2: …and refuse anything longer, each by name', !long.ok && long.errors.map((e) => e.field).sort().join() === 'booking_label,opening_more');
  for (const layout of ['', 'panel', 'editorial', 'type']) {
    const h = home(await draw(withLayout(layout, { opening_more: MORE, booking_label: 'Book a free call' })));
    const name = layout || 'classic';
    ok(`619 B (${name}): the second line shows at the top of Home, typed on the canvas as its own field`, h.includes(`data-pr="identity.opening_more">${MORE.replace('agreed', 'agreed')}</p>`), h.slice(h.indexOf('<main'), h.indexOf('<main') + 1400));
    ok(`619 C (${name}): the main button says the site's own words`, /<a class="btn" href="https:\/\/book\.example\/copper-line" rel="noopener">Book a free call<\/a>/.test(h) && !h.includes('>Get in touch</a>'));
  }
  const plain = home(await draw(withLayout('panel')));
  ok('619 D: without them, Home is as before: no second line, and a plumber\'s button says a plumber\'s words', !plain.includes('identity.opening_more') && plain.includes('<a class="btn" href="https://book.example/copper-line" rel="noopener">Get a quote</a>') && !plain.includes('Book a free call'));
  const card = home(await draw(withLayout('photo', { booking_label: 'Book a free call' }), { hero_card: 'today' }));
  ok('619 E: the card on the welcome photo says them too', card.includes('<p class="hc-go"><a class="btn" href="https://book.example/copper-line" rel="noopener">Book a free call</a></p>'));
  const said = describeChanges({ ...fx.content, identity: { ...fx.content.identity, opening_more: MORE, booking_label: 'Book a free call' } }, fx.content).changes.map((c) => c.sentence).join(' | ');
  ok('619 F: Publish says what changed, in words', said.includes('The second line at the top of your home page is updated.') && said.includes('Your booking button says “Book a free call”.'), said);
}

// the business details read and save before APPLY-0400, as before every pack
{
  let lacking = [];
  const SAVED = { business_name: 'Copper Line', story: 'One van in 2009.', emergency_line: 'Burst pipe? Call 555-0100', opening_more: MORE, booking_label: 'Book a free call' };
  const sent = [];
  const db = async (path, init) => {
    if (init?.method === 'POST') { sent.push(path); if (lacking.some((col) => path.includes(col))) return { ok: false, status: 400, json: { code: '42703' } }; return { ok: true, status: 201, json: [{ site_id: 's', ...JSON.parse(init.body) }] }; }
    if (lacking.some((col) => path.includes(col))) return { ok: false, status: 400, json: { code: '42703' } };
    const cols = decodeURIComponent((path.match(/select=([^&]+)/) || [])[1] || '').split(',');
    return { ok: true, status: 200, json: [Object.fromEntries(cols.filter((c) => c in SAVED).map((c) => [c, SAVED[c]]))] };
  };
  const all = await identityRead(db, 's', EDITOR_IDENTITY_COLS);
  ok('619 G1: the editor reads both new details', all.ok && all.fields.includes('opening_more') && all.fields.includes('booking_label') && all.json[0].booking_label === 'Book a free call');
  lacking = ['opening_more', 'booking_label'];
  const before = await identityRead(db, 's', EDITOR_IDENTITY_COLS);
  ok('619 G2: before APPLY-0400 it steps down past them and keeps every other detail, the emergency line too', before.ok && !before.fields.includes('opening_more') && before.fields.includes('emergency_line') && before.json[0].story === 'One van in 2009.');
  const site = { id: '61961961-9619-4619-8619-619619619619' };
  const put = (body) => handlePutIdentity(new Request('https://fn.test/identity', { method: 'PUT', body: JSON.stringify(body) }), db, site, { kind: 'client', userId: 'u1' }, {});
  const r1 = await put({ booking_label: 'Book a free call' });
  ok('619 G3: before the pack, the new words can\'t be saved, and the answer says so plainly', r1.status === 409 && (await r1.json()).message.includes('can’t be saved just yet'));
  const r2 = await put({ tagline: 'Plumbers who answer the phone' });
  ok('619 G4: …while any other detail saves as before', r2.status === 200, String(r2.status));
}

// ═══ 620: Open now at the top of Home, or the hours kept to the footer ═══
{
  ok('620 A: the style setting takes on and off, nothing else', validateThemeTokens({ open_now: 'off' }).tokens.open_now === 'off' && validateThemeTokens({ open_now: 'on' }).tokens.open_now === 'on' && validateThemeTokens({ open_now: 'hidden' }).rejected.includes('open_now'));
  for (const layout of ['', 'panel', 'type']) {
    const name = layout || 'classic';
    const on = await draw(withLayout(layout)), off = await draw(withLayout(layout), { open_now: 'off' });
    ok(`620 B (${name}): a site with hours says Open now at the top of Home, as before`, home(on).includes('id="open-now"') && home(on).includes('id="hours-data"'));
    ok(`620 C (${name}): kept to the footer, Home draws no Open now line and carries no script for it`, !home(off).includes('id="open-now"') && !home(off).includes('id="hours-data"'));
    ok(`620 D (${name}): …and the hours stay in the footer and on Contact`, home(off).includes('<table class="hours"') && String(off['contact/index.html']).includes('<table class="hours"'));
  }
}

// ═══ 621: the header keeps to one row ═══
{
  ok('621 A: the search box takes what room the row has left, from a round button up', SEARCH_ROW_CSS.includes('header.site .nav:not(.centered) .sitesearch{flex:1 1 42px;min-width:42px') && SEARCH_ROW_CSS.includes('container:ss/inline-size'));
  ok('621 B: …on a computer only; the phone menu keeps its full box', /@media \(min-width:721px\)\{/.test(SEARCH_ROW_CSS) && !SEARCH_CSS.includes('container:ss'));
  for (const slug of ['harbor', 'atelier', 'aurora', 'meadow', 'slate', 'business-classic', 'restaurant-classic']) {
    ok(`621 C (${slug}): a row header carries the rules`, css(await draw((c) => c, null, slug)).includes(SEARCH_ROW_CSS.trim()));
  }
  ok('621 D: Editorial, whose header stacks its parts, leaves them out', !css(await draw((c) => c, null, 'editorial')).includes('container:ss/inline-size'));
  ok('621 E: the box itself is unchanged: a form that searches the site', home(await draw()).includes('<form class="sitesearch" role="search" action="/search/" method="get">'));
}

// ═══ 623: an own page on /privacy/ and /accessibility/ ═══
{
  ok('623 A: a page keeps which legal page it stands in for, and nothing else', pageShowFields({ serves: 'privacy' }).serves === 'privacy' && pageShowFields({ serves: 'accessibility' }).serves === 'accessibility' && !('serves' in pageShowFields({ serves: 'terms' })));
  const OWN = 'Our privacy promise, written with our lawyer.';
  const own = (extra = {}) => (c) => {
    c.settings = { ...(c.settings || {}), pages: [
      { slug: 'privacy-old-site', title: 'Privacy', hideNav: true, blocks: [{ type: 'richtext', title: 'Privacy', body: OWN }], ...extra },
      { slug: 'access-statement', title: 'Accessibility', hideNav: true, blocks: [{ type: 'richtext', title: 'Accessibility', body: 'We test with screen readers every quarter.' }], serves: 'accessibility' },
    ], pages_noindex: ['page:privacy-old-site'] };
    return c;
  };
  const written = await draw();
  const picked = await draw(own({ serves: 'privacy' }));
  const p = String(picked['privacy/index.html']);
  ok('623 B: /privacy/ shows the studio\'s own page', p.includes(OWN) && !p.includes(String(written['privacy/index.html']).match(/<h1[^>]*>[^<]*<\/h1>/)?.[0] || '§'));
  ok('623 C: …naming /privacy/ as its address', p.includes('<link rel="canonical" href="https://copper.example/privacy/">') && p.includes('<meta property="og:url" content="https://copper.example/privacy/">'));
  ok('623 D: …listed on Google like the page it replaces, though the own page is kept out', !p.includes('<meta name="robots" content="noindex">') && String(picked['privacy-old-site/index.html']).includes('<meta name="robots" content="noindex">'));
  ok('623 E: the own page\'s own address still works', String(picked['privacy-old-site/index.html']).includes(OWN));
  ok('623 F: /accessibility/ takes its own page the same way', String(picked['accessibility/index.html']).includes('We test with screen readers every quarter.'));
  ok('623 G: every footer still links to /privacy/ and /accessibility/', home(picked).includes('<a href="/privacy/">Privacy</a> · <a href="/accessibility/">Accessibility</a>'));
  const locked = await draw(own({ serves: 'privacy', access: 'private' }));
  const writtenH1 = String(written['privacy/index.html']).match(/<h1[^>]*>[^<]*<\/h1>/)?.[0] || '<h1 none>';
  ok('623 H: a private page never stands in: the written page stays', !String(locked['privacy/index.html']).includes(OWN) && String(locked['privacy/index.html']).includes(writtenH1), writtenH1);
  ok('623 I: without one, the written page is as before', String(written['privacy/index.html']).includes('<link rel="canonical" href="https://copper.example/privacy/">'));
  const twice = applyStandInPages({ 'a/index.html': '<title>A</title>A', 'b/index.html': '<title>B</title>B', 'privacy/index.html': '<title>W</title>W' }, [{ slug: 'a', serves: 'privacy' }, { slug: 'b', serves: 'privacy' }]);
  ok('623 J: two pages asking, the first one stands in', twice['privacy/index.html'] === '<title>A</title>A');
}

restoreClock();
console.log(`\n════ THE TOP OF HOME, THE HEADER, THE LEGAL PAGES (items 619-623): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
