// ── About and Contact take sections, and the footer takes columns of links (builder items 618, 622) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/about_contact_footer_618_622_test.mjs
// Gaps the studio's own site found when it was rebuilt on Studio OS (Dec 6 2026):
//   618  the built-in About and Contact pages held words only: About couldn't take a photo or a
//        section (three parts of the studio's About page were left out) and Contact lost its
//        "After you hit send" steps. Now each keeps its own words and takes sections under them,
//        from an own page that serves it (its companion, made by the editor's first Add section).
//   622  the footer couldn't hold columns of links; the studio's site has three. Now up to three
//        titled columns (migration 0401).
// Drawn with the real renderer from the Harbor fixture. Every business here is made up.
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-06T12:00:00Z');   // the fixture's day
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { normalizeFooterColumns, footerHref } = await import('../../supabase/functions/presence/lib/footer_columns.ts');
const { pageShowFields, companionKind } = await import('../../supabase/functions/presence/lib/page_access.ts');
const { settingsFromContent } = await import('../../supabase/functions/presence/lib/draft_settings.ts');
const { jsonFieldProblem, handleSettings } = await import('../../supabase/functions/presence/routes/content.ts');
const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

const fx = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/fixture.json', import.meta.url)));
const draw = (edit = (c) => c) => {
  const content = edit(structuredClone(fx.content));
  return renderSnapshot({ content, content_contract_version: fx.content_contract_version, template_slug: 'harbor', template_version: '1.0.0', created_at: '2026-12-06T12:00:00Z', dev_customization: null }, { baseUrl: 'https://copper.example', formEndpoint: 'https://fn.example/functions/v1/presence/forms/submit' });
};
const css = (files) => String(Object.entries(files).find(([k]) => k.startsWith('assets/site-') && k.endsWith('.css'))?.[1] || '');

// ═══ 622: columns of links in the footer ═══
const COLS = [
  { title: 'Services', links: [{ label: 'Web design', href: '/services/' }, { label: 'Search and local', href: '/seo-strategy/#maps' }] },
  { title: 'Free tools', links: [{ label: 'Site review', href: 'https://tools.example/site-review' }, { label: 'Email us', href: 'mailto:hello@copper.example' }, { label: 'Call', href: 'tel:+1 818 555 0100' }] },
  { title: 'Studio', links: [{ label: 'About', href: '/about/' }] },
];
{
  ok('622 A1: a column keeps its title and the links it can draw', JSON.stringify(normalizeFooterColumns(COLS)) === JSON.stringify(COLS.map((c, i) => i === 1 ? { ...c, links: c.links.map((l) => l.href.startsWith('tel:') ? { ...l, href: 'tel:+18185550100' } : l) } : c)));
  const junk = [{ title: 'Bad', links: [{ label: 'Script', href: 'javascript:alert(1)' }, { label: 'Plain', href: 'http://insecure.example' }, { label: 'Data', href: 'data:text/html,x' }, { label: 'Elsewhere', href: '//evil.example' }, { label: 'Loose', href: 'about-us' }, { label: '', href: '/' }, { label: 'Kept', href: '/contact/' }] }];
  ok('622 A2: anything but a page here, https, an email or a phone is left out, as is a link without words', JSON.stringify(normalizeFooterColumns(junk)) === JSON.stringify([{ title: 'Bad', links: [{ label: 'Kept', href: '/contact/' }] }]));
  ok('622 A3: three columns at most, eight links a column, and a column with no links is none', normalizeFooterColumns([...COLS, COLS[0]]).length === 3 && normalizeFooterColumns([{ title: 'Many', links: Array.from({ length: 12 }, (_, i) => ({ label: `L${i}`, href: '/' })) }])[0].links.length === 8 && normalizeFooterColumns([{ title: 'Empty', links: [] }]).length === 0);
  ok('622 A4: an address with words around it is no address', footerHref(' /about/ ') === '/about/' && footerHref('/about/ x') === '' && footerHref('https://x.example/a b') === '');
  ok('622 B1: a save takes three columns and refuses a fourth', jsonFieldProblem(COLS, { bytes: 16384, shape: 'list', items: 3 }) === null && jsonFieldProblem([...COLS, COLS[0]], { bytes: 16384, shape: 'list', items: 3 }) !== null);
  const files = await draw((c) => { c.settings = { ...(c.settings || {}), footer: { hours: true, social: true, columns: normalizeFooterColumns(COLS) } }; return c; });
  const home = String(files['index.html']);
  ok('622 C1: every page\'s footer carries the three columns, under the business\'s details', ['index.html', 'contact/index.html', 'privacy/index.html'].every((f) => String(files[f]).includes('<div class="cols foot-cols"><nav class="foot-col" aria-label="Services"><h2>Services</h2><ul><li><a href="/services/">Web design</a></li>')) && home.indexOf('foot-cols') > home.indexOf('<footer class="site">'));
  ok('622 C2: a link to another website opens without handing it this page', home.includes('<a href="https://tools.example/site-review" rel="noopener">Site review</a>') && home.includes('<a href="mailto:hello@copper.example">Email us</a>'));
  ok('622 C3: their rules ride on the stylesheet of a site that has columns', css(files).includes('footer.site .foot-cols{'));
  const plain = await draw();
  ok('622 C4: a site without columns draws its footer and stylesheet as before', !String(plain['index.html']).includes('foot-cols') && !css(plain).includes('.foot-cols'));
  const back = settingsFromContent({ ...fx.content.settings, footer: { hours: true, social: true, columns: normalizeFooterColumns(COLS) } }, () => null);
  ok('622 D1: a version restored brings its columns back', JSON.stringify(back.footer_columns) === JSON.stringify(normalizeFooterColumns(COLS)) && settingsFromContent({ ...fx.content.settings }, () => null).footer_columns === null);
  const said = describeChanges({ ...fx.content, settings: { ...fx.content.settings, footer: { hours: true, social: true, columns: normalizeFooterColumns(COLS) } } }, fx.content).changes.map((c) => c.sentence).join(' | ');
  ok('622 D2: Publish says the footer\'s links change', said.includes('The links in your footer change.'), said);
  // before APPLY-0401 the settings read steps down past the column, as before every pack
  const site = { id: '62262262-2622-4622-8622-622622622622' };
  const db = async (path) => (path.includes('footer_columns') ? { ok: false, status: 400, json: { code: '42703' } } : { ok: true, status: 200, json: [{ site_id: site.id, footer_hours: true }] });
  const r = await handleSettings(new Request('https://fn.test/settings'), db, site, { kind: 'client', userId: 'u1' }, {});
  ok('622 D3: before APPLY-0401 the settings still read, without the column', r.status === 200 && !('footer_columns' in ((await r.json()).data || {})));
}

// ═══ 618: About and Contact take sections ═══
const STORY_SECTION = { type: 'richtext', title: 'How we work', body: 'One plumber from first call to finished job.' };
const STEPS = { type: 'process', title: 'After you hit send', steps: [{ step: 'We read it the same day', detail: 'A real person, never a bot.' }, { step: 'We call you back', detail: 'Within one working day.' }] };
const withCompanions = (extra = {}) => (c) => {
  c.settings = { ...(c.settings || {}), pages: [
    { slug: 'about-sections', title: 'About', hideNav: true, serves: 'about', blocks: [STORY_SECTION], blocks_src: [0], ...extra },
    { slug: 'contact-sections', title: 'Contact', hideNav: true, serves: 'contact', blocks: [STEPS], blocks_src: [0] },
    { slug: 'gallery', title: 'Gallery', blocks: [{ type: 'richtext', title: 'Our work', body: 'Kitchens and bathrooms.' }], blocks_src: [0] },
  ] };
  return c;
};
{
  ok('618 A1: a page keeps that it serves About or Contact', pageShowFields({ serves: 'about' }).serves === 'about' && pageShowFields({ serves: 'contact' }).serves === 'contact');
  ok('618 A2: …and is their companion only while it\'s open to everyone', companionKind({ serves: 'about' }) === 'about' && companionKind({ serves: 'about', access: 'private' }) === null && companionKind({ serves: 'privacy' }) === null);
  const files = await draw(withCompanions());
  const about = String(files['about/index.html']), contact = String(files['contact/index.html']);
  ok('618 B1: About keeps its own words and shows its sections under them', about.includes(fx.content.identity.story.slice(0, 40)) && about.includes('One plumber from first call to finished job.') && about.indexOf('One plumber') > about.indexOf(fx.content.identity.story.slice(0, 40)), about.slice(about.indexOf('<main'), about.indexOf('<main') + 600));
  ok('618 B2: …each stamped as its page\'s section, so the canvas edits it in place', /<section[^>]*data-dds-src="0"[^>]*>/.test(about));
  const formAt = contact.indexOf('<form', contact.indexOf('<main'));
  const stepsAt = contact.indexOf('After you hit send', contact.indexOf('<main'));   // (its HowTo data in the head says it too)
  ok('618 B3: Contact keeps its form and shows "After you hit send" after it', formAt > 0 && stepsAt > formAt && stepsAt < contact.indexOf('</main>'), `form ${formAt}, steps ${stepsAt}`);
  ok('618 B4: …and tells search engines its steps, as any page with them does', contact.includes('"@type":"HowTo","name":"After you hit send"'));
  ok('618 C1: the companion pages have no address of their own', !('about-sections/index.html' in files) && !('contact-sections/index.html' in files) && 'gallery/index.html' in files);
  ok('618 C2: …nor a place in the menu or the sitemap', !String(files['index.html']).includes('/about-sections/') && !String(files['sitemap.xml']).includes('-sections/') && String(files['sitemap.xml']).includes('/gallery/'));
  const priv = await draw(withCompanions({ access: 'private' }));
  ok('618 D: a private companion adds nothing to About', !String(priv['about/index.html']).includes('One plumber from first call'));
  const back = settingsFromContent(withCompanions()(structuredClone(fx.content)).settings, () => null);
  ok('618 E: a version restored keeps which page serves About', back.pages.find((p) => p.slug === 'about-sections')?.serves === 'about');
}

restoreClock();
console.log(`\n════ ABOUT AND CONTACT TAKE SECTIONS, THE FOOTER TAKES COLUMNS (items 618, 622): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
