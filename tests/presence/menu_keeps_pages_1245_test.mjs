// ── Builder item 1245: changing one word in the menu keeps every page in it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/menu_keeps_pages_1245_test.mjs
// A site builds its menu from its pages by itself, all of them. The first change by hand kept twelve and moved the rest
// to Not linked, a folder was refused at twelve though a folder is what helps, and "Use the automatic menu again" left
// those pages out. Now a menu holds what the server takes (60), nothing is ever cut from it, one more than that is
// refused in words, and the automatic menu has every page in it. The editor's own functions, the real save list and the
// real publish; every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest(), P = '../../supabase/functions/presence';
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const { getTemplate, renderSnapshot } = await import(`${P}/lib/render.ts`);
const { landSavedPage } = await import(`${P}/lib/saved_pages.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { svc } = await import(`${P}/lib/db.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const read = (f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
const CORE = read('presence-core.js'), EDIT = read('presence-edit.js');
const fn = (src, name) => { const at = src.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')); if (at < 0) return ''; const nl = src.indexOf('\n', at), one = src.slice(at, nl); return /\}\s*(\/\/.*)?$/.test(one) ? one : src.slice(at, src.indexOf('\n}', at) + 2); };
const line = (src, start) => { const at = src.indexOf(`\n${start}`); return at < 0 ? '' : src.slice(at, src.indexOf('\n', at + 1)); };

const page = (n, more = {}) => ({ slug: `page-${n}`, title: `Page ${n}`, blocks: [], ...more });
const pages = (n) => Array.from({ length: n }, (_, i) => page(i + 1));
const PARTS = [line(CORE, 'const PG_NAV_MAX ='), line(CORE, 'const PG_NAV_FULL ='), line(CORE, 'const pgOffMenu ='), line(CORE, 'let PG_WRITES ='),
  ...['pgResetNav', 'pgHasCustomNav', 'pgAutoNav', 'pgNav', 'pgModel', 'pgEntry', 'pgLabelFor', 'pgLift', 'pgFlat', 'pgWriteMenu', 'pgTurn', 'pgSetLabel', 'pgSetLabelNow', 'pgSetInMenu', 'pgSetInMenuNow', 'dcPagesArr', 'dcPageObj', 'dcCompanionKey', 'dcCleanNav', 'hbPageRows'].map((n) => fn(CORE, n)),
  ...['dcSaveNav', 'dcTogglePageNav'].map((n) => fn(EDIT, n))].join('\n');

/** The editor with a site open. */
function editor(settings) {
  const S = { settings: { pages: [], nav: [], ...settings } }, said = [], asked = [], writes = [];
  const ctx = {
    S, VOCAB: { label: 'Services', path: '/services/' }, said, asked, writes,
    toast: (t, bad) => said.push((bad ? '! ' : '') + t), askYes: async (q) => { asked.push(q); return true; }, nice: (e) => e.message,
    hbStandardPages: () => [['/', 'Home'], ['/services/', 'Services'], ['/about/', 'About'], ['/faq/', 'FAQ'], ['/updates/', 'Updates'], ['/contact/', 'Contact']].map(([path, title]) => ({ path, title, slug: '' })),
    settingsPut: async (b) => { const body = typeof b === 'function' ? b() : b; if (!body) return; const sent = JSON.parse(JSON.stringify(body)); writes.push(sent); S.settings = { ...S.settings, ...sent }; },
    dcSavePendingEdits: async () => true, readChanges: async () => ({ data: { count: 1 } }), pgOffSays: () => 'Off the menu.',
    ...Object.fromEntries(['renderPagesBar', 'refreshDesignPreview', 'scheduleChangesRefresh', 'renderPagesList', 'pgFocusGrab'].map((n) => [n, () => {}])),
  };
  return { S, said, asked, writes, ...new Function(...Object.keys(ctx), `${PARTS}\nreturn { pgModel, pgWriteMenu, pgSetLabel, pgSetInMenu, pgResetNav, dcTogglePageNav, max: PG_NAV_MAX };`)(...Object.values(ctx)) };
}
const labels = (e) => e.pgModel().menu.map((x) => x.it.label);

// ═══ A · the editor ═══
{
  const e = editor({ pages: pages(22) }), was = labels(e);
  await e.pgSetLabel({ href: '/faq/', parent: null }, 'Q & A');
  ok('A1 the menu the site builds has all 28 pages in it', was.length === 28);
  ok('A2 a new label for one changes that label and nothing else', JSON.stringify(labels(e)) === JSON.stringify(was.map((l) => (l === 'FAQ' ? 'Q & A' : l))), JSON.stringify(labels(e)));
  ok('A3 no page is marked as off the menu', !e.S.settings.pages.some((p) => p.hideNav) && e.pgModel().unlinked.length === 0);
  ok('A4 and what it says is that it saved', e.said.join() === 'Saved. Publish to apply.', e.said.join());
  // the folder and the link ask the same question first: is there room
  const m = e.pgModel(); m.nav.push({ label: 'More', href: '#f-abc123', folder: true, children: [{ label: 'Page 22', href: '/page-22/' }] });
  ok('A5 a folder goes into a menu of 28', await e.pgWriteMenu(m.nav) && labels(e).includes('More') && e.S.settings.nav.at(-1).folder === true, e.said.join(' | '));
  ok('A6 so does a page put back in the menu', await e.pgSetInMenu({ href: '/page-3/', parent: null }, false) === undefined && !labels(e).includes('Page 3') && (await e.pgSetInMenu({ href: '/page-3/', parent: null }, true), labels(e).includes('Page 3')));
}
{
  const e = editor({ pages: pages(40) });   // the most pages of its own a site holds
  await e.pgSetLabel({ href: '/', parent: null }, 'Start');
  ok('A7 the largest site keeps all its pages too', labels(e).length === 46 && labels(e)[0] === 'Start', String(labels(e).length));
  const full = [...e.pgModel().nav, ...Array.from({ length: e.max - 46 }, (_, i) => ({ label: `Link ${i}`, href: `https://example.com/${i}` }))];
  ok('A8 it takes links and folders up to the most a menu holds', await e.pgWriteMenu(full) && labels(e).length === e.max);
  const saved = JSON.stringify(e.S.settings);
  ok('A9 one more is refused in words, and nothing is written', await e.pgWriteMenu([...full, { label: 'One more', href: 'https://example.com/more' }]) === false && e.said.at(-1) === `! The menu holds ${e.max} items. Take one off first.` && JSON.stringify(e.S.settings) === saved, e.said.at(-1));
  e.S.settings.pages = [...e.S.settings.pages.slice(0, 39), page(40, { hideNav: true })]; e.S.settings.nav = [...full.filter((x) => x.href !== '/page-40/'), { label: 'Last', href: 'https://example.com/last' }];
  const before = JSON.stringify(e.S.settings);
  await e.dcTogglePageNav('page-40');
  ok('A10 “Show in menu” on a page says the same when the menu is full', /The menu holds/.test(e.said.at(-1)) && JSON.stringify(e.S.settings) === before, e.said.at(-1));
}
{
  // a menu cut to twelve before this: the pages it lost carry the "off the menu" mark
  const lost = pages(22).map((p, i) => (i < 6 ? p : { ...p, hideNav: true }));
  const e = editor({ pages: [...lost, page(30, { hideNav: true, access: 'private' }), page(31, { hideNav: true, notFound: true }), { slug: 'contact-sections', title: 'Contact', blocks: [], hideNav: true, serves: 'contact' }], nav: [{ label: 'Home', href: '/' }, { label: 'Q & A', href: '/faq/' }] });
  await e.pgResetNav();
  ok('A11 “Use the automatic menu again” says how many pages come back', /16 pages that are off the menu now will be in it too\./.test(e.asked[0] || ''), e.asked[0]);
  ok('A12 and every one is back, in one step that Undo takes back', e.writes.length === 1 && e.S.settings.nav.length === 0 && pages(22).every((p) => labels(e).includes(p.title)), JSON.stringify(labels(e)));
  const at = (slug) => e.S.settings.pages.find((p) => p.slug === slug);
  ok('A13 a private page, the page for a wrong address and Contact’s own sections stay as they were', at('page-30').hideNav && at('page-31').hideNav && at('contact-sections').hideNav);
  const none = editor({ pages: pages(2), nav: [{ label: 'Home', href: '/' }] });
  await none.pgResetNav();
  ok('A14 with no page off the menu the question is as it was, and no page is written', none.asked[0] === 'Remove your custom menu and let the site build it automatically from your pages?' && !('pages' in none.writes[0]));
}

// ═══ B · the server: what is saved is what is drawn ═══
const T = getTemplate('business-classic', '1.0.0');
const rows = (settings) => ({ presence_identity: [{ business_name: 'Example Lamps' }], presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [{ id: 'f1', question: 'Do you come to me?', answer: 'Yes.', is_visible: true, sort_order: 0 }], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_settings: [settings], presence_media: [] });
{
  const nav = [['Home', '/'], ['Services', '/services/'], ['About', '/about/'], ['Q & A', '/faq/'], ['Contact', '/contact/']].map(([label, href]) => ({ label, href })).concat(pages(22).map((p) => ({ label: p.title, href: `/${p.slug}/` })), [{ label: 'More', href: '#f-abc123', folder: true, children: [{ label: 'Lamps', href: 'https://example.com/lamps' }] }]);
  const { snapshot } = buildSnapshot(rows({ pages: pages(22), nav }), T.manifest, { templateSlug: 'business-classic', templateVersion: '1.0.0', now: '2026-12-27T18:00:00Z' });
  const html = (await renderSnapshot(snapshot, { baseUrl: 'https://example.test' }))['index.html'];
  const menu = html.slice(html.indexOf('<nav class="primary"'), html.indexOf('</nav>', html.indexOf('<nav class="primary"')));
  ok('B1 a menu of 28 is published whole, its folder with it', snapshot.content.settings.nav.length === 28 && nav.every((it) => menu.includes(`>${it.label.replace('&', '&amp;')}<`)), String(snapshot.content.settings.nav.length));
  const SITE = 'a1a1a1a1-0000-4000-8000-000000000001', { max } = editor({});
  const put = async (body) => { const r = await handleSettings(new Request('https://fn.test/settings', { method: 'PUT', body: JSON.stringify(body) }), svc, { id: SITE }, { kind: 'client', userId: '3b3b3b3b-0000-4000-8000-000000000003', email: 'owner@example.com', jwt: 'j', requestId: 't' }, {}); return { status: r.status, body: await r.json() }; };
  db.reset({ presence_settings: [{ site_id: SITE, nav: [], pages: [] }], presence_change_events: [] });
  const many = (n) => Array.from({ length: n }, (_, i) => ({ label: `Link ${i}`, href: `https://example.com/${i}` }));
  const took = await put({ nav: many(max) }), refused = await put({ nav: many(max + 1) });
  ok('B2 the save takes as many as the editor lets in, and refuses one more in the same words', max > 46 && took.status === 200 && refused.status === 422 && refused.body.message === `The menu holds ${max} items. Take one off first.` && db.tables.presence_settings.find((r) => r.site_id === SITE)?.nav?.length === max, JSON.stringify([took, refused]).slice(0, 400));
  const added = landSavedPage({ pages: pages(20), nav: nav.slice(0, 20) }, { blocks: [], title: 'New page', from_name: '' }, { title: 'New page', map: {}, toName: 'Example Lamps' });
  ok('B3 a page added from the studio joins a menu of 20', added?.nav?.at(-1)?.label === 'New page', JSON.stringify(added?.nav?.at(-1) || added));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
