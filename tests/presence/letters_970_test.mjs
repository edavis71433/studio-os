// Builder item 970: a blog's tags keep every letter somebody typed, and an address is made of a name's
// own letters without their accents. A post tagged "Café, Jalapeño, piñata party" was saved as
// "caf, jalape o, pi ata party" and a tag in Armenian was gone, without a word; a page called
// "Niños y piñatas" got /ni-os-y-pi-atas/, and any name in Armenian or Korean got /page/.
//   deno run --allow-read --allow-env --allow-net tests/presence/letters_970_test.mjs
// Runs the server's own functions, the editor's own functions with a stand-in page around them, and the
// real render of a site made before this change. tests/e2e/letters-970.spec.ts does the same by hand.
Deno.env.set('SUPABASE_URL', 'http://stub.local'); Deno.env.set('SERVICE_ROLE_KEY', 'SERVICE-KEY'); Deno.env.set('SUPABASE_ANON_KEY', 'ANON-KEY');
import { editorSource } from './editor_source.mjs';
const SERVER = '../../supabase/functions/';
const [LETTERS, SEARCH, BLOG, PHOTOS, SAVED, PORTAL, WRITER, IMPORT] = await Promise.all(['_shared/letters.ts', 'presence/lib/search_index.ts', 'presence/lib/blog.ts', 'presence/lib/media_suggest.ts',
  'presence/lib/saved_pages.ts', 'presence/lib/portal_slug.ts', 'presence/writer/engine.ts', 'presence/lib/site_import.ts'].map((f) => import(SERVER + f)));
const { normalizeTags, uniquePostTags } = SEARCH;
globalThis.window = globalThis;
await import('../../letters.js');
await import('../../blog-studio.js');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${note && !c ? `  (${note})` : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const PAGE = editorSource();
const lift = (name) => PAGE.match(new RegExp(`\\n((?:async )?function ${name}\\([\\s\\S]*?\\n\\})`))[1];
const apart = (s) => s.normalize('NFD');   // the same words with each accent as a sign of its own, as a Mac's file names have them

// ═══ tags ═══
const splitTags = new Function(`${lift('splitTags')}; return splitTags;`)();
const TAGS = [
  ['the four from the test shop', 'Café, Jalapeño, piñata party, Ծննդյան տոն', ['café', 'jalapeño', 'piñata party', 'ծննդյան տոն']],
  ['Vietnamese', 'Tiệc Cưới, Đặt bàn', ['tiệc cưới', 'đặt bàn']],
  ['Korean, Russian and Persian', '생일 파티, День рождения, جشن تولد', ['생일 파티', 'день рождения', 'جشن تولد']],
  ['Filipino', 'Pasko sa Piñas, Lechón', ['pasko sa piñas', 'lechón']],
  ['the same word typed two ways is one tag', ['Café', apart('Café'), 'CAFÉ'], ['café']],
  ['Korean from a Mac’s file name is the same tag', ['생일', apart('생일')], ['생일']],
  ['an accent makes another tag', 'cafe, café', ['cafe', 'café']],
  ['an apostrophe stays, whichever key made it', "Mother's Day, mother’s day, Mother`s Day", ['mother’s day']],
  ['…at the start and the end of a word too', "'90s night, girls' night, rock 'n' roll", ['’90s night', 'girls’ night', 'rock ’n’ roll']],
  ['…and alone it is no tag', "', café ' bar", ['café bar']],
  ['an Armenian question mark sits inside the word, and goes', 'Ի՞նչ կա', ['ինչ կա']],
  ['& + and - stay, every other sign is a space', 'food & drink, gluten-free, a+b, café/bar, #ñoquis!', ['food & drink', 'gluten-free', 'a+b', 'café bar', 'ñoquis']],
  ['pictures go, the words stay', '🎂 cumpleaños 🎉, 👩‍🍳 chef’s table', ['cumpleaños', 'chef’s table']],
  ['a heart and a number in a box leave none of their hidden signs', '❤️ amor, 1️⃣ primero', ['amor', '1 primero']],
  ['the mark between two tags on the page never stays', 'live|música', ['live música']],
  ['thirty letters at most', ['ñ'.repeat(40), 'x'.repeat(29) + ' yz', '𠮷'.repeat(40)], ['ñ'.repeat(30), 'x'.repeat(29), '𠮷'.repeat(30)]],
  ['twelve at most', Array.from({ length: 30 }, (_, i) => 'año ' + i), Array.from({ length: 12 }, (_, i) => 'año ' + i)],
  ['nothing typed is nothing', ' ,, \n', []],
];
for (const [name, typed, want] of TAGS) { eq(`tags, ${name}`, normalizeTags(typed), want); eq(`…and in the editor`, splitTags(typed), want); }
{ // every tag saved before this keeps its letters: the old rule let only these through
  const was = (t) => t.toLowerCase().replace(/[^a-z0-9 &+-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim();
  const kept = ['caf', 'jalape o', 'pi ata party', 'live music', '&', '-', '+', 'a - b', 'mother s day', '2026', ...Array.from({ length: 3000 }, (_, i) => was([...String(i * 7919 + 13)].map((d, k) => 'abz09 &+-e'[(Number(d) + k) % 10]).join('').repeat(1 + i % 6)))].filter(Boolean);
  const moved = kept.filter((t) => normalizeTags([t])[0] !== t || splitTags([t])[0] !== t);
  ok(`a tag saved before is the same tag (${kept.length} of them), never guessed back`, moved.length === 0, JSON.stringify(moved.slice(0, 5)));
}
eq('the row of tags goes by the letter, an accent or not', uniquePostTags([{ tags: ['zumba', 'éclairs', 'eggs'] }, { tags: ['đặt bàn', 'apple', 'éclairs'] }]), ['apple', 'đặt bàn', 'éclairs', 'eggs', 'zumba']);
eq('…plain ones as they always were', uniquePostTags([{ tags: ['menu', 'a+b', 'live music'] }, { tags: ['live', '2026', 'gluten-free'] }]), ['2026', 'a+b', 'gluten-free', 'live', 'live music', 'menu']);
eq('a photo’s tags from the AI keep their letters', PHOTOS.sanitizeSuggestion({ alt: 'A birthday cake on a table', tags: ['Cumpleaños', 'piñata', apart('café'), 'Տորթ', '<b>x</b>', 'cake!'] })?.tags, ['cumpleaños', 'piñata', 'café', 'տորթ', 'cake']);

// ═══ addresses: one rule, the server's and the pages' ═══
const NAMES = [
  ['Café menu', 'cafe-menu'], ['Niños y piñatas (test)', 'ninos-y-pinatas-test'], ['Đặt bàn', 'dat-ban'], ['Łukasz’s Bakery', 'lukaszs-bakery'], ['Straße & Weg', 'strasse-weg'],
  ['Our work', 'our-work'], ["Mother's Day", 'mothers-day'], [apart('Señor Muñoz'), 'senor-munoz'], ['Menu 메뉴', 'menu'], ['2026', '2026'], ['--A  b--', 'a-b'],
  ['Մեր մասին', ''], ['우리 이야기', ''], ['Հաճախորդներ 2026', ''], ['О нас', ''], ['!!!', ''], ['', ''], [null, ''],
  ['x'.repeat(39) + ' yz', 'x'.repeat(39)], ['1'.repeat(45) + ' azul', '1'.repeat(40)], ['ñ'.repeat(60), 'n'.repeat(40)],
];
for (const [typed, want] of NAMES) { eq(`an address from ${JSON.stringify(typed)}`, LETTERS.addressOf?.(typed), want); eq('…and in the pages', globalThis.ddsAddress?.(typed), want); }
{ // the two copies of the letters, on every letter from the Latin blocks and a few alphabets that stay as they are
  const all = [];
  for (const [from, to] of [[0x20, 0x250], [0x250, 0x2b0], [0x370, 0x5ff], [0x1e00, 0x2070], [0xac00, 0xac40], [0xff01, 0xff5e]]) for (let c = from; c < to; c++) all.push(String.fromCharCode(c));
  const drift = all.filter((c) => LETTERS.plainLetters(c) !== globalThis.ddsPlain?.(c) || LETTERS.addressOf?.(`a ${c}`) !== globalThis.ddsAddress?.(`a ${c}`));
  ok(`the pages’ letters are the server’s (${all.length} signs)`, drift.length === 0, `${drift.length} differ: ${drift.slice(0, 12).join(' ')}`);
}
eq('a post’s address in the blog editor', ['Flores para niños', 'Łódź, our trip', 'Նոր Տարի 2026', 'y'.repeat(79) + ' z'].map((t) => DDSBlogStudio.slugify(t)), ['flores-para-ninos', 'lodz-our-trip', '', 'y'.repeat(79)]);

// ═══ the editor: ＋ Add page and a page's address ═══
const editor = (S, answers = {}) => {
  const said = [], asked = [], saved = [], opened = [];
  const env = {
    window: globalThis, S, $: () => null, DC_PAGE_RESERVED: new Set(['about', 'contact', 'menu', 'updates']), PG_NAV_MAX: 12, DC_PAGE: '',
    listIsFull: () => false, dcPagesArr: () => S.settings.pages, dcPageObj: (s) => S.settings.pages.find((p) => p.slug === s) || null, pgHasCustomNav: () => S.settings.nav.length > 0,
    dcChoosePageLayout: async () => answers.pick, askText: async (title, o) => { asked.push({ title, hint: o.hint, value: o.value }); return answers.typed.length ? answers.typed.shift() : null; },
    dcSavePendingEdits: async () => true, dcFillBookable: async () => {}, uniqueBlockId: (x) => x, ffOwnIds: (x) => x, dcAddSavedPage: async (it, title, slug) => { saved.push({ from: it.id, title, slug }); },
    settingsPut: async (build, landed) => { const b = build(); saved.push(b); if (landed) landed(); S.settings = { ...S.settings, ...b }; },
    renderPagesBar: () => {}, scheduleChangesRefresh: () => {}, dcOpenPage: (s) => opened.push(s), dcPagesDone: () => {}, toast: (m, bad) => said.push((bad ? 'no: ' : '') + m), nice: String,
  };
  const rule = PAGE.match(/\nconst apSlug = [^\n]+/)[0];
  const f = new Function(...Object.keys(env), `${rule}\n${lift('dcAddPage')}\n${lift('dcSavePageName')}\nreturn { add: dcAddPage, rename: dcSavePageName };`)(...Object.values(env));
  return { ...f, said, asked, saved, opened };
};
const site = (pages = [], nav = []) => ({ settings: { pages, nav, page_seo: {}, pages_noindex: [] } });
const blank = (name) => ({ kind: 'blank', name, blocks: [], slug: null });
const add = async (name, typed = [], S = site()) => { const e = editor(S, { pick: blank(name), typed }); await e.add(); return { ...e, pages: S.settings.pages.map((p) => [p.title, p.slug]) }; };
for (const [name, want] of [['Niños y piñatas', 'ninos-y-pinatas'], ['Café menu', 'cafe-menu'], ['Đặt bàn', 'dat-ban'], ['Our work', 'our-work']]) {
  const r = await add(name); ok(`Add a page, “${name}”: /${want}/, and nothing is asked`, JSON.stringify(r.pages) === JSON.stringify([[name, want]]) && r.asked.length === 0 && r.opened[0] === want, JSON.stringify([r.pages, r.asked])); }
{ const r = await add('Մեր մասին', ['Mer masin']);
  ok('Add a page with an Armenian name asks for its address, once, and uses it', r.asked.length === 1 && r.asked[0].title === 'Page address' && JSON.stringify(r.pages) === JSON.stringify([['Մեր մասին', 'mer-masin']]), JSON.stringify([r.asked, r.pages]));
  ok('…and says why it asks', /a to z/.test(r.asked[0]?.hint || ''), r.asked[0]?.hint); }
{ const r = await add('우리 이야기', ['우리', '  ', 'our-story']);
  ok('an answer with nothing an address can use is asked again, never “page”', r.asked.length === 3 && JSON.stringify(r.pages) === JSON.stringify([['우리 이야기', 'our-story']]), JSON.stringify([r.asked.length, r.pages])); }
{ const S = site(), e = editor(S, { pick: { kind: 'ready', name: 'Մեր մասին', blocks: [], slug: null, like: 'about-us' }, typed: ['about-us'] }); await e.add(); ok('a ready-made page offers its own address for a name that makes none', e.asked[0]?.value === 'about-us' && S.settings.pages[0]?.slug === 'about-us', JSON.stringify(e.asked)); }
{ const r = await add('О нас', []); ok('Cancel adds nothing', r.pages.length === 0 && r.saved.length === 0 && r.asked.length === 1, JSON.stringify(r.pages)); }
{ const r = await add('Café', [], site([{ slug: 'cafe', title: 'Cafe', blocks: [] }])); eq('two names that make one address: the second is numbered', r.pages, [['Cafe', 'cafe'], ['Café', 'cafe-2']]); }
{ const r = await add('Menú'); eq('a built-in page’s own address is numbered too, as before', r.pages, [['Menú', 'menu-2']]); }
{ const S = site(), e = editor(S, { pick: { kind: 'saved', name: 'Մենյու', saved: { id: 'p1' } }, typed: ['our menu'] }); await e.add(); eq('a page saved by the studio takes the address that was asked for', e.saved, [{ from: 'p1', title: 'Մենյու', slug: 'our-menu' }]); }
{ const S = site(), e = editor(S, { pick: { kind: 'ready', name: 'About us', blocks: [], slug: 'about-us' }, typed: [] }); await e.add(); eq('a ready-made page keeps its own address', S.settings.pages.map((p) => p.slug), ['about-us']); }

const OLD = () => site([{ slug: 'caf-menu', title: 'Café menu', blocks: [] }, { slug: 'page', title: 'Մեր մասին', blocks: [] }, { slug: 'a-long-name-cut-in-the-middle-of-the-wo-', title: 'A long name', blocks: [] }], [{ label: 'Café menu', href: '/caf-menu/' }]);
for (const slug of ['caf-menu', 'page', 'a-long-name-cut-in-the-middle-of-the-wo-']) {
  const S = OLD(), e = editor(S), r = await e.rename(slug, 'Un nombre nuevo, ñ', slug), p = S.settings.pages.find((x) => x.title.startsWith('Un nombre'));
  ok(`a page made before keeps /${slug}/ when only its name changes`, r === slug && p?.slug === slug && !('prev_slug' in p), JSON.stringify([r, p])); }
{ const S = OLD(), e = editor(S), r = await e.rename('caf-menu', 'Café menu', 'Café Menú');
  ok('a new address is folded, the old one is forwarded and the menu follows', r === 'cafe-menu' && S.settings.pages[0].prev_slug === 'caf-menu' && S.settings.nav[0].href === '/cafe-menu/', JSON.stringify([r, S.settings.pages[0], S.settings.nav])); }
{ const S = OLD(), e = editor(S), r = await e.rename('caf-menu', 'Café menu', 'Մենյու');
  ok('an address with nothing it can use is refused in a sentence, nothing changes, and the box goes back to the page’s own', r === 'caf-menu' && e.saved.length === 0 && S.settings.pages[0].slug === 'caf-menu' && /^no: .*a to z/.test(e.said[0] || ''), JSON.stringify([r, e.said])); }
{ const S = OLD(), e = editor(S), r = await e.rename('caf-menu', 'Café menu', 'Pagé'); ok('an address another page has is refused, as before', r === null && e.saved.length === 0 && /already used/.test(e.said[0] || ''), JSON.stringify([r, e.said])); }
{ const S = OLD(), e = editor(S), r = await e.rename('caf-menu', 'Café menu', ''); ok('an emptied box leaves the address as it is', r === 'caf-menu' && S.settings.pages[0].slug === 'caf-menu' && !S.settings.pages[0].prev_slug, JSON.stringify(r)); }

// ═══ the server's other addresses ═══
const RESERVED = new Set();
eq('a saved page landing without an address: from its name', [SAVED.newPageSlug('', 'Niños y piñatas', RESERVED), SAVED.newPageSlug('our-page', 'Մենյու', RESERVED), SAVED.newPageSlug('', 'Café', new Set(['cafe']))], ['ninos-y-pinatas', 'our-page', 'cafe-2']);
{ const land = (title, slug) => SAVED.landSavedPage({ pages: [], nav: [] }, { v: 1, title: 'Մենյու', from_name: '', blocks: [{ type: 'title', title: 'x' }], library: [], media: [], outline: [], summary: { sections: 1, photos: 0 } }, { title, slug, map: {}, toName: '' });
  const no = land('Մենյու', ''), yes = land('Մենյու', 'our-menu');
  ok('…and with neither an address nor a name that makes one, it is refused in a sentence', no.error === 'address_needed' && /a to z/.test(no.message || ''), JSON.stringify(no.page?.slug || no));
  eq('…the address that was asked for is used', yes.page?.slug, 'our-menu'); }
eq('a studio’s short name', ['Démo Café', 'Łódź Studio', 'Marlow & Co', 'marlow-co', 'Աստղ', 'ab'].map((v) => PORTAL.cleanSlug(v)), ['demo-cafe', 'lodz-studio', 'marlow-co', 'marlow-co', '', '']);
{ const why = ['Démo', 'Ստուդիա Աստղ', 'é', 'Pörtal'].map((v) => [PORTAL.cleanSlug(v), PORTAL.slugRefusal(v)]);
  ok('…and a refused one always says why', why.every(([slug, words]) => slug === '' && words.length > 20) && /a to z/.test(why[1][1]) && /portal itself/.test(why[0][1]) && /portal itself/.test(why[3][1]), JSON.stringify(why)); }
eq('a post drafted by the AI', [WRITER.freePostSlug('Flores para niños', new Set()), WRITER.freePostSlug('Łódź', new Set(['lodz'])), WRITER.freePostSlug('Նոր Տարի 2026', new Set()), WRITER.freePostSlug('z'.repeat(77) + ' yyy', new Set(['z'.repeat(77) + '-yy']))], ['flores-para-ninos', 'lodz-2', 'update', 'z'.repeat(77) + '-2']);
{ const cats = BLOG.normalizeCategories([{ name: 'Նորություններ' }, { name: 'Café' }, { name: '소식' }, { name: 'Đặc sản' }]), who = BLOG.normalizeAuthors([{ name: 'Անի Պետրոսյան' }, { name: 'José Núñez' }, { name: '김민준' }]);
  eq('a category named in another alphabet is kept', cats, [{ id: 'category', name: 'Նորություններ' }, { id: 'cafe', name: 'Café' }, { id: 'category-2', name: '소식' }, { id: 'dac-san', name: 'Đặc sản' }]);
  eq('…and so is an author', who.map((a) => [a.id, a.name]), [['author', 'Անի Պետրոսյան'], ['jose-nunez', 'José Núñez'], ['author-2', '김민준']]);
  eq('the ones saved before keep their addresses', BLOG.normalizeCategories([{ id: 'ac-san', name: 'Đặc sản' }, { id: 'news', name: 'Noticias' }]), [{ id: 'ac-san', name: 'Đặc sản' }, { id: 'news', name: 'Noticias' }]); }
eq('a page brought from an old site keeps the letters of its old address', [['/men%C3%BA-de-ni%C3%B1os/', ''], ['/%D5%84%D5%A5%D5%B6/', 'Menu armenio'], ['/our-story/', ''], ['/50%-off/', ''], ['/caf%C3%A9.html', '']].map(([p, t]) => IMPORT.importedPageSlug(p, t, new Set())), ['menu-de-ninos', 'menu-armenio', 'our-story', '50-off', 'cafe']);
eq('…and a post does', [IMPORT.importedPostSlug('/blog/d%C3%ADa-de-los-ni%C3%B1os', '', new Set()), IMPORT.importedPostSlug('/blog/%ED%95%9C', '한국', new Set())], ['dia-de-los-ninos', 'post']);

// ═══ a site made before this: every address, forward, link and tag as it was ═══
{ const { buildSnapshot } = await import(SERVER + 'presence/lib/serializer.ts'), { getTemplate, renderSnapshot, listTemplates } = await import(SERVER + 'presence/lib/render.ts');
  const page = (slug, title, more = {}) => ({ slug, title, blocks: [{ type: 'richtext', title: 'Nuestros niños', body: 'Hola' }, { type: 'cta', text: 'Ven', button: 'Menú', url: '/caf-menu/#nuestros-ni-os' }], ...more });
  const rows = { presence_identity: [{ business_name: 'Panadería Ñandú' }], presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_dev_customizations: [], presence_media: [], presence_reviews: [], presence_content_library: [],
    presence_posts: [{ id: 'p1', title: 'Fiesta', slug: 'fiesta', body_md: 'Hola', status: 'published', published_at: '2026-12-01T10:00:00Z', tags: ['caf', 'jalape o', 'pi ata party'], category: 'ac-san' }],
    presence_redirects: [{ from_path: '/old-menu', to_path: '/caf-menu/', status_code: 301 }],
    presence_settings: [{ pages: [page('caf-menu', 'Café menu'), page('ni-os-y-pi-atas-test', 'Niños y piñatas (test)'), page('page', 'Մեր մասին')], blocks: [], post_categories: [{ id: 'ac-san', name: 'Đặc sản' }],
      nav: [{ label: 'Inicio', href: '/' }, { label: 'Café', href: '/caf-menu/' }, { label: 'Niños', href: '/ni-os-y-pi-atas-test/' }, { label: 'Մեր մասին', href: '/page/' }] }] };
  let good = 0; const wrong = [];
  for (const { slug, version } of listTemplates()) {
    const { snapshot } = buildSnapshot(structuredClone(rows), getTemplate(slug, version).manifest, { templateSlug: slug, templateVersion: version, now: '2026-12-22T12:00:00Z' });
    const out = await renderSnapshot(snapshot, { baseUrl: 'https://example.test' }), home = out['index.html'] || '', files = Object.keys(out);
    const says = { pages: ['caf-menu', 'ni-os-y-pi-atas-test', 'page'].every((p) => files.includes(`${p}/index.html`)), menu: ['/caf-menu/', '/ni-os-y-pi-atas-test/', '/page/'].every((h) => home.includes(`href="${h}"`)),
      forward: /\/old-menu\/?\s+\/caf-menu\/\s+301/.test(out['_redirects'] || ''), jump: (out['page/index.html'] || '').includes('href="/caf-menu/#nuestros-ni-os"') && (out['caf-menu/index.html'] || '').includes('id="nuestros-ni-os"'),
      tags: ['caf', 'jalape o', 'pi ata party'].every((t) => (out['updates/index.html'] || '').includes(`data-tag="${t}"`)), category: files.some((f) => f.includes('ac-san')), none: !files.some((f) => /cafe-menu|ninos|dac-san/.test(f)) };
    if (Object.values(says).every(Boolean)) good++; else wrong.push(`${slug}: ${Object.entries(says).filter(([, v]) => !v).map(([k]) => k).join(', ')}`);
  }
  ok(`a site made before: its pages, menu, forward, jump links, tags and category stay where they were, in all ${good + wrong.length} designs`, wrong.length === 0 && good > 0, wrong.join(' | ')); }

console.log(`\n════ LETTERS 970: ${pass} passed, ${fail} failed ════`);
if (fail) Deno.exit(1);
