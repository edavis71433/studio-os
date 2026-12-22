// Small slips in the site editor, found in the live checks of Dec 21 2026 (builder items 857, 856, 854, 858).
//   deno run --allow-read --allow-env --allow-net tests/presence/editor_slips_test.mjs
// Drives the real draft (buildSnapshot) and the real change list (describeChanges). Made-up names only.
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail ? ` (${detail})` : ''); } };
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const { describeChanges } = await import(`${P}/lib/diff.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);
const manifest = getTemplate('business-classic', '1.0.0').manifest;

const photo = (n) => ({ id: `99999999-0000-4000-8000-00000000000${n}`, storage_path: `x/p${n}.jpg`, kind: 'image', status: 'ready', alt_text: `Photo ${n}`, variants: { w400: `x/p${n}-400.webp`, w800: `x/p${n}-800.webp` } });
const PICS = [1, 2, 3].map(photo);
/** A draft as the site keeps it: the stored rows in, the real snapshot out. */
const draft = (settings = {}, loc = {}, more = {}) => buildSnapshot({
  presence_identity: [{ business_name: 'Fern Hill Gardens' }],
  presence_locations: [{ address_line1: '1 Sample Way', city: 'Sampletown', region: 'CA', postal_code: '90000', hours: [], ...loc }],
  presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: PICS, presence_redirects: [],
  presence_settings: [settings], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [], ...more,
}, manifest, { templateSlug: 'business-classic', templateVersion: '1.0.0', now: '2026-12-21T20:00:00Z' }).snapshot.content;
const said = (now, live) => describeChanges(now, live).changes.map((c) => c.sentence);
const only = (now, live, want) => { const got = said(now, live); return [JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got)]; };

// ── 857: the publish check says what changed in a page's sections ──
{
  const TEXT = { type: 'richtext', title: 'Our story', body: 'We plant gardens.' }, HELLO = { type: 'richtext', title: 'Say hello', body: 'Come and see us.' };
  const MAP = { type: 'map' }, CTA = { type: 'richtext', title: 'Book a visit', body: 'Call us today.' };
  const WORK = { type: 'gallery', title: 'Our work', image_ids: [PICS[0].id, PICS[1].id] };
  const home = (...blocks) => draft({ blocks });
  const contact = (blocks, loc) => draft({ pages: [{ slug: 'contact-sections', title: 'Contact', serves: 'contact', hideNav: true, blocks }] }, loc);
  const GOES = 'Your site says where you work in place of your address.';

  // seen live: "We go to our customers" takes the map off Contact, and nobody removed it
  const was = contact([HELLO, MAP]), goes = contact([HELLO, MAP], { goes_to_customers: true });
  ok('857: the map is on Contact while the business has an address', was.settings.pages[0].blocks.length === 2 && goes.settings.pages[0].blocks.length === 1);
  ok('857: a map that only stops showing isn’t “removed”', ...only(goes, was, [GOES, 'The map no longer shows on “Contact”.']));
  ok('857: one with a heading goes by its heading', ...only(contact([HELLO, { ...MAP, title: 'Find us' }], { goes_to_customers: true }), contact([HELLO, { ...MAP, title: 'Find us' }]), [GOES, '“Find us” no longer shows on “Contact”.']));
  ok('857: switched back, it says the map shows now, not “added”', ...only(was, goes, ['Your address shows on your site again.', 'The map now shows on “Contact”.']));
  ok('857: a map the owner did remove is removed', ...only(contact([HELLO]), was, ['The map is removed from “Contact”.']));
  ok('857: and removed is still the word when another map was never showing', ...only(draft({ blocks: [{ type: 'gallery', image_ids: [] }] }), draft({ blocks: [{ type: 'gallery', image_ids: [] }, { type: 'gallery', image_ids: [PICS[0].id] }] }), ['The photo gallery is removed from your home page.']));
  // the other ways a section stops showing
  ok('857: a gallery whose photos are gone from Files', ...only(draft({ blocks: [TEXT, WORK] }, {}, { presence_media: [] }), home(TEXT, WORK), ['“Our work” no longer shows on your home page.']));
  const saved = { type: 'linked', ref: '77777777-0000-4000-8000-000000000001' }, library = { presence_content_library: [{ id: saved.ref, payload: { type: 'cta', text: 'Call us today.' } }] };
  ok('857: a saved section deleted from the library', ...only(draft({ blocks: [TEXT, saved] }), draft({ blocks: [TEXT, saved] }, {}, library), ['The call-to-action banner no longer shows on your home page.']));

  // each change by name
  ok('857: the words (was: “1 section changed on your home page.”)', ...only(home({ ...TEXT, body: 'We plant and look after gardens.' }, CTA), home(TEXT, CTA), ['The words in “Our story” change on your home page.']));
  ok('857: the look', ...only(home({ ...TEXT, look: { background: 'tinted' } }), home(TEXT), ['The look of “Our story” changes on your home page.']));
  ok('857: the photos', ...only(home({ ...WORK, image_ids: [PICS[0].id, PICS[2].id] }), home(WORK), ['The photos in “Our work” change on your home page.']));
  ok('857: one photo is one', ...only(home({ type: 'image_text', body: 'Hi', image_id: PICS[1].id }), home({ type: 'image_text', body: 'Hi', image_id: PICS[0].id }), ['The photo in the image + text section changes on your home page.']));
  ok('857: a heading', ...only(home({ ...TEXT, title: 'About us' }), home(TEXT), ['“Our story” is renamed “About us” on your home page.']));
  ok('857: the days it shows', ...only(home({ ...TEXT, show_until: '2027-01-05' }), home(TEXT), ['When “Our story” shows on your home page changes.']));
  ok('857: sections with the same kind of change share a line', ...only(home({ ...TEXT, body: 'New.' }, { ...CTA, body: 'Ring us.' }), home(TEXT, CTA), ['The words in “Our story” and “Book a visit” change on your home page.']));
  ok('857: words and look together', ...only(home({ ...TEXT, body: 'New.', look: { width: 'full' } }), home(TEXT), ['The words and look of “Our story” change on your home page.']));

  // matched before they are named: a section's place is not its name
  ok('857: one added at the top isn’t every section added and removed', ...only(home(HELLO, TEXT, CTA, WORK), home(TEXT, CTA, WORK), ['“Say hello” is added to your home page.']));
  ok('857: one taken from the middle is that one', ...only(home(TEXT, WORK), home(TEXT, CTA, WORK), ['“Book a visit” is removed from your home page.']));
  ok('857: one moved is moved', ...only(home(CTA, TEXT, WORK), home(TEXT, WORK, CTA), ['“Book a visit” moves to another place on your home page.']));
  ok('857: one put in another’s place is one removed and one added', ...only(home(TEXT, WORK), home(TEXT, CTA), ['“Our work” is added to your home page.', '“Book a visit” is removed from your home page.']));
  ok('857: two with no heading are counted by kind', ...only(home(TEXT, { type: 'richtext', body: 'A' }, { type: 'richtext', body: 'B' }), home(TEXT), ['2 text sections are added to your home page.']));
  const many = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ type: 'richtext', title: `Part ${n}`, body: `Words ${n}` }));
  ok('857: a long list stops at five', ...only(home(...many), home(), ['“Part 1”, “Part 2”, “Part 3”, “Part 4”, “Part 5” and 2 more are added to your home page.']));
  ok('857: the same sections say nothing', ...only(home(TEXT, CTA, WORK), home(TEXT, CTA, WORK), []));
  const banner = (text) => ({ type: 'cta', text });
  ok('857: a banner, which has no heading, goes by its kind', ...only(home(TEXT, banner('Ring us today.')), home(TEXT, banner('Call us today.')), ['The words in the call-to-action banner change on your home page.']));
  ok('857: moved and changed at once says both, by its heading', ...only(home({ ...CTA, body: 'Ring us.' }, TEXT, WORK), home(TEXT, WORK, CTA), ['The words in “Book a visit” change on your home page.', '“Book a visit” moves to another place on your home page.']));
  ok('857: one gone from the top and another put at the end are two sections, not one changed', ...only(home(CTA, WORK, HELLO), home(TEXT, CTA, WORK), ['“Say hello” is added to your home page.', '“Our story” is removed from your home page.']));
  const STACK = { type: 'stack', items: [{ kind: 'heading', text: 'Visit us' }, { kind: 'text', body: 'Open daily.' }] };
  ok('857: a Blocks section still says which blocks', ...only(home({ ...STACK, items: [...STACK.items, { kind: 'spacer' }, { kind: 'text', body: 'Free parking.' }] }), home(STACK), ['“Visit us” on your home page: a text block added, a space added.']));

  // the page each is about, for the editor's own dots and pills
  const all = describeChanges(draft({ blocks: [{ ...TEXT, body: 'New.' }], pages: [{ slug: 'team', title: 'Our team', blocks: [CTA] }, { slug: 'new-one', title: 'New one', blocks: [] }] }), draft({ blocks: [TEXT], pages: [{ slug: 'team', title: 'Our team', blocks: [] }] })).changes;
  ok('857: each change on a page carries that page', JSON.stringify(all.map((c) => [c.page, c.sentence])) === JSON.stringify([['', 'The words in “Our story” change on your home page.'], ['team', '“Book a visit” is added to “Our team”.'], ['new-one', 'New page: “New one”.']]), JSON.stringify(all));
}

// ── the editor's own functions, lifted from the page's file ──
const read = (f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
const FILES = { core: read('presence-core.js'), edit: read('presence-edit.js') };
/** One function of the editor's, with the names it reads given to it. */
const lift = (file, name, ctx = {}) => {
  const src = FILES[file], at = src.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (at < 0) throw new Error(`no ${name} in ${file}`);
  const end = src.indexOf('\n}', at) + 2, one = src.slice(at, src.indexOf('\n', at));
  const body = /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : src.slice(at, end);
  return new Function(...Object.keys(ctx), `${body}\nreturn ${name};`)(...Object.values(ctx));
};

// ── 857: the editor counts a page's own changes by the page they carry ──
{
  const companion = { slug: 'contact-sections', serves: 'contact' };
  const on = lift('core', 'pcChangeOn', { dcCompanionFor: (k) => (k === 'contact' ? companion : null) });
  const HOME = { key: 'home', slug: '', sections: ['business'] }, TEAM = { key: 'page:team', slug: 'team', title: 'Our team', sections: [] }, CONTACT = { key: 'contact', title: 'Contact', sections: ['business'] };
  const ch = (page, sentence) => ({ section: 'site', page, sentence });
  ok('857: a change on Home is Home’s, whatever its words', on(ch('', '“Say hello” is added to your home page.'), HOME) && !on(ch('', '“Say hello” is added to your home page.'), TEAM));
  ok('857: one on a page of the owner’s is that page’s alone', on(ch('team', '“Visit us” on “Our team”: a button added.'), TEAM) && !on(ch('team', '“Visit us” on “Our team”: a button added.'), HOME));
  ok('857: one in the sections under Contact is Contact’s', on(ch('contact-sections', 'The map no longer shows on “Contact”.'), CONTACT) && !on(ch('contact-sections', 'The map no longer shows on “Contact”.'), HOME));
  ok('857: a change about no page is nobody’s, and a detail is still every page’s that shows it', !on({ section: 'site', sentence: 'Your menu changes.' }, HOME) && !on({ section: 'site', sentence: 'Your menu changes.' }, TEAM) && on({ section: 'business', sentence: 'Your tagline changes.' }, HOME));
  ok('857: an answer from before the page was carried is still read by its words', on({ section: 'site', sentence: '1 section added on “Our team”.' }, TEAM) && on({ section: 'site', sentence: '1 section changed on your home page.' }, HOME));
}

// ── 858: a page never published, and an address with nothing in it ──
{
  const TEAM = { slug: 'our-team', title: 'Our team', blocks: [{ type: 'richtext', title: 'Meet us', body: 'Two of us.' }] };
  const news = (page, live = {}) => describeChanges(draft({ pages: [page] }), draft(live)).changes.filter((c) => c.page === 'our-team');
  ok('858: a new page’s change says it is one', JSON.stringify(news(TEAM).map((c) => [c.sentence, c.new_page])) === JSON.stringify([['New page: “Our team”.', true]]), JSON.stringify(news(TEAM)));
  ok('858: one kept private doesn’t: it goes nowhere when you publish', news({ ...TEAM, access: 'private' }).every((c) => !c.new_page));
  ok('858: a change to a page that is live doesn’t', news({ ...TEAM, title: 'The team' }, { pages: [TEAM] }).length === 1 && news({ ...TEAM, title: 'The team' }, { pages: [TEAM] }).every((c) => !c.new_page));

  // the sections under Contact are kept as a page, and Contact is live already
  const UNDER = { slug: 'contact-sections', title: 'Contact', serves: 'contact', hideNav: true, blocks: [{ type: 'richtext', title: 'Say hello', body: 'Come in.' }] };
  const under = (now, live) => describeChanges(draft(now), draft(live)).changes.map((c) => [c.sentence, c.page, c.new_page]);
  ok('858: the first section under Contact isn’t a “New page”', JSON.stringify(under({ pages: [UNDER] }, {})) === JSON.stringify([['“Say hello” is added to “Contact”.', 'contact-sections', null]]), JSON.stringify(under({ pages: [UNDER] }, {})));
  ok('858: and the last one taken off isn’t “The page is removed”', JSON.stringify(under({}, { pages: [UNDER] })) === JSON.stringify([['“Say hello” is removed from “Contact”.', 'contact-sections', null]]), JSON.stringify(under({}, { pages: [UNDER] })));

  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const html = async (loc, more = {}) => {
    const s = buildSnapshot({ presence_identity: [{ business_name: 'Fern Hill Gardens' }], presence_locations: [{ hours: [], ...loc }], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [], presence_settings: [{}], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [], ...more }, manifest, { templateSlug: 'business-classic', templateVersion: '1.0.0', now: '2026-12-21T20:00:00Z' }).snapshot;
    const files = await renderSnapshot(s, { baseUrl: 'https://fern.example', siteId: 's1' }), text = (p) => String(files instanceof Map ? files.get(p) : files[p] || '');
    return { home: text('index.html'), contact: text('contact/index.html'), privacy: text('privacy/index.html') };
  };
  const bare = await html({ address_line1: '', city: '', region: '', postal_code: '', phone: '(818) 555-0100' });
  ok('858: with no address, no page says a lone comma (the footer, and Contact’s “Reach us”)', bare.home.length > 500 && bare.contact.length > 500 && !/<address>\s*,?\s*<\/address>/.test(bare.home + bare.contact), (bare.contact.match(/<address>[^<]*<\/address>/g) || []).join());
  ok('858: and the privacy page starts with the phone, not a dot', !/(?:^|>)[^<]*\s{2,}·/.test(bare.privacy) && /\(818\) 555-0100/.test(bare.privacy));
  const town = await html({ address_line1: '', city: 'Sampletown', region: '', postal_code: '' });
  ok('858: a town alone is the town', /<address>Sampletown<\/address>/.test(town.home));
  const whole = await html({ address_line1: '1 Sample Way', address_line2: 'Suite 2', city: 'Sampletown', region: 'CA', postal_code: '90000' });
  ok('858: a whole address reads as it did', /<address>1 Sample Way<br>Suite 2<br>Sampletown, CA 90000<\/address>/.test(whole.home) && /<address>1 Sample Way<br>Suite 2<br>Sampletown, CA 90000<\/address>/.test(whole.contact));
}

// ── 859: Book a visit's cards follow the service they were filled in from ──
{
  const { bookingPageBlocks } = await import(`${P}/lib/new_site_answers.ts`);
  const core = FILES.core, words = core.slice(core.indexOf('const svcPlainPrice ='), core.indexOf('\n', core.indexOf('const svcPlainPrice =')));
  const block = core.slice(core.indexOf('const BK_CARDS ='), core.indexOf('async function readSvcBook('));
  const door = core.slice(core.indexOf('function settingsPut('), core.indexOf('\n}', core.indexOf('function settingsPut(')) + 2);   // the one every settings save goes through
  /** The editor's own step over a page's sections: what they are afterwards, and how many writes it took. */
  const follow = async (blocks, moves) => {
    const S = { settings: { blocks: [], pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks }] } }; let writes = 0;
    const ctx = { S, dcPagesArr: () => S.settings.pages, dcPageObj: (s) => S.settings.pages.find((x) => x.slug === s), bkPriceCents: lift('core', 'bkPriceCents'), settingsTurn: (fn) => fn(),
      api: async (_m, _r, sent) => { writes++; return { data: { ...S.settings, ...sent } }; }, document: {}, renderBlocksCard() {}, scheduleChangesRefresh() {}, refreshDesignPreview() {}, stageStale() {} };
    const { bkCardMove, bkCardsFollow } = new Function(...Object.keys(ctx), `let UNDO_QUIET = 0, BLOCKS_WORK = null, DC_PAGE = '', DC_HIST_LAST = null, DC_STEP_BASE = null, DC_UNDO = [], DC_REDO = [];\n${words}\n${door}\n${block}\nreturn { bkCardMove, bkCardsFollow };`)(...Object.values(ctx));
    await bkCardsFollow(moves.map((m) => bkCardMove(...m)));
    return { blocks: S.settings.pages[0].blocks, writes };
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sv = (name, duration_min, price_cents, more = {}) => ({ id: 't-' + name + duration_min, name, duration_min, price_cents, active: true, ...more });
  // what the first draft writes for the service as it was becomes what it would write for it as it is, for every shape of length and price
  const shapes = [[15, null], [30, 4000], [45, 8950], [60, 9500], [90, 0], [120, 120000], [150, 5], [480, 10000]], odd = [];
  for (const [m, c] of shapes) for (const [m2, c2] of shapes) {
    const was = sv('Leak repair', m, c), now = { ...was, name: 'Leak fixing', duration_min: m2, price_cents: c2 }, other = sv('Drain cleaning', m, c);
    const got = await follow(bookingPageBlocks([was, other]), [[was, null, now, null]]);
    if (!same(got.blocks, bookingPageBlocks([now, other]))) odd.push(`${m}/${c} to ${m2}/${c2}`);
  }
  ok('859: a card the first draft wrote becomes the one it would write now, whatever the length and price', !odd.length, odd.slice(0, 4).join('; '));

  const cards = (list) => [{ type: 'cards', id: 'cards_bookable', cards: list }], after = async (list, ...moves) => (await follow(cards(list), moves)).blocks[0].cards;
  const short = sv('Haircut', 30, 2000), long = sv('Haircut', 60, 4000), TWO = [{ heading: 'Haircut', text: '30 minutes · $20' }, { heading: 'Haircut', text: '1 hour · $40' }];
  ok('859: of two services with one name, only the one its words say moves', same(await after(TWO, [long, null, { ...long, name: 'Long haircut', price_cents: 4500 }, null]), [TWO[0], { heading: 'Long haircut', text: '1 hour · $45' }]));
  const quiet = await follow(cards(TWO), [[short, null, { ...short, description: 'Any age.' }, null]]);
  ok('859: a change no card shows writes nothing', quiet.writes === 0);

  const line = (name, price_text) => ({ id: 'o1', name, price_text }), booked = sv('Leak repair', 60, 9500, { offering_id: 'o1' });
  const CARD = [{ heading: 'Leak repair', text: '1 hour · $95' }];
  ok('859: on the services list, a new plain price is the card’s', same(await after(CARD, [booked, line('Leak repair', '$95'), booked, line('Leak repair', '$1,110')]), [{ heading: 'Leak repair', text: '1 hour · $1110' }]));
  ok('859: a price in words leaves the number the booking keeps', same(await after(CARD, [booked, line('Leak repair', '$95'), booked, line('Leak fixing', 'From $80')]), [{ heading: 'Leak fixing', text: '1 hour · $95' }]));
  ok('859: a card filled in from the list alone takes the list’s new price', same(await after([{ heading: 'Leak repair', text: 'From $95' }], [null, line('Leak repair', 'From $95'), null, line('Leak repair', 'From $110')]), [{ heading: 'Leak repair', text: 'From $110' }]));
  ok('859: one by its name alone gets its length and price once it can be booked', same(await after([{ heading: 'Leak repair' }], [{ ...booked, active: false }, line('Leak repair', '$95'), booked, line('Leak repair', '$95')]), CARD));
  ok('859: words the owner wrote are never changed, nor a card with none of ours', same(await after([{ heading: 'Leak repair', text: 'Same day.' }, { heading: 'Leaks', text: '1 hour · $95' }], [booked, null, { ...booked, price_cents: 1 }, null]), [{ heading: 'Leak repair', text: 'Same day.' }, { heading: 'Leaks', text: '1 hour · $95' }]));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
