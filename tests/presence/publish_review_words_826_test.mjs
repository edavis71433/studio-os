// ── Builder item 826 (live checks, Dec 21 2026): the publish review names each change in the owner's words ──
//   deno run --allow-read --allow-env --allow-net tests/presence/publish_review_words_826_test.mjs
// The review of a first publish said "Their address and weekly hours go up" for a business that goes to its
// customers and has no address, and named neither the pages of its own nor the footer. Its warnings called
// sections "richtext" and "cta". A later publish that changed only the logo, the opening photo, how the menu
// looks, the kind of business or the hours choice was "up to date", with nothing to publish.
// Drives the real describeChanges and the real publish checks. Made-up names only.
const L = '../../supabase/functions/presence/lib';
const { describeChanges } = await import(`${L}/diff.ts`);
const { validateSnapshot } = await import(`${L}/manifest_validate.ts`);
const { getTemplate } = await import(`${L}/render.ts`);
const { SECTION_NAME, sectionWords } = await import(`${L}/section_words.ts`);
const { REALIZED_BLOCK_TYPES } = await import(`${L}/site_blocks.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const LOC = { address_line1: '1 Sample Way', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: WEEK, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' };
const make = (loc = {}, settings = {}, identity = {}) => ({
  identity: { business_name: 'Fern Hill Gardens', description: 'Gardens looked after.', phone: '555-0100', email: 'hi@example.com', tagline: '', story: '', service_area: 'Sampletown and nearby', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '', ...identity },
  locations: loc ? [{ ...LOC, ...loc }] : [],
  settings: { category_order: [], industry: 'landscaping', hero_layout: '', nav_style: '', sections: { hidden: [], order: [] }, footer: { hours: true, social: true }, blocks: [], ...settings },
  offerings: [], testimonials: [], faqs: [], posts: [], redirects: [],
});
const said = (draft, live = null) => describeChanges(draft, live).changes.map((c) => c.sentence);
const has = (list, s) => list.includes(s);
const NO_STREET = { address_line1: '', city: '', region: '', postal_code: '' };

// ═══ A. a first publish ═══
{
  const shop = said(make());
  ok('A1: a business with an address reads as it did', has(shop, 'Your address and weekly hours go up.'), JSON.stringify(shop));
  const goes = said(make({ ...NO_STREET, goes_to_customers: true }));
  ok('A2: a business that goes to its customers isn’t told of an address (was: “Your address and weekly hours go up.”)', !goes.some((s) => /address/i.test(s)) && has(goes, 'Where you work and your weekly hours go up.'), JSON.stringify(goes));
  const appt = said(make({ ...NO_STREET, goes_to_customers: true, hours_mode: 'appointment' }));
  ok('A3: By appointment is named in place of the week', has(appt, 'Where you work goes up.') && has(appt, 'Your hours read “By appointment”.') && !appt.some((s) => /weekly/.test(s)), JSON.stringify(appt));
  const site = said(make({}, {
    blocks: [{ type: 'richtext', title: 'Hello' }, { type: 'cta', text: 'Call us' }],
    pages: [{ slug: 'long-read', title: 'Long read', blocks: [] }, { slug: 'team', title: 'Our team', blocks: [] }, { slug: 'notes', title: 'Private notes', access: 'private', blocks: [] }],
    footer: { hours: true, social: true, line: 'Family run since 1998', links: [{ label: 'Terms', href: '/terms/' }] }, privacy: { words: 'We never sell your details.' },
  }));
  ok('A4: its own pages are named, and one kept private isn’t', has(site, '2 pages go up: “Long read” and “Our team”.'), JSON.stringify(site));
  ok('A5: the sections on the home page are counted', has(site, '2 sections go up on your home page.'), JSON.stringify(site));
  ok('A6: the footer’s own line and links, and the privacy page’s own words, are named', has(site, 'Your footer’s own line goes up.') && has(site, 'Your footer’s own links go up.') && has(site, 'Your own words go up on the privacy page.'), JSON.stringify(site));
  ok('A7: nothing of the sort is said when there is none', !shop.some((s) => /page goes|pages go|footer|section/.test(s)), JSON.stringify(shop));
}
// ═══ B. a later publish ═══
{
  const live = make();
  ok('B1: nothing changed, nothing said', said(make(), live).length === 0, JSON.stringify(said(make(), live)));
  // a version kept before these fields were carried is the same site, not a change
  const old = make(); delete old.settings.hero_layout; delete old.settings.nav_style; delete old.settings.sections; delete old.settings.footer; delete old.settings.industry;
  ok('B2: a version from before a setting was kept is no change', said(make(), old).length === 0, JSON.stringify(said(make(), old)));
  const one = (loc, settings) => said(make(loc, settings), live);
  const pic = (n) => ({ alt: 'x', variants: { w400: `media/${n}-400.webp`, w800: `media/${n}-800.webp` } });
  for (const [what, got, want] of [
    ['going to customers', one({ goes_to_customers: true }), 'Your site says where you work in place of your address.'],
    ['By appointment', one({ hours_mode: 'appointment' }), 'Your hours read “By appointment”.'],
    ['Open 24 hours', one({ hours_mode: 'always' }), 'Your hours read “Open 24 hours”.'],
    ['the kind of business', one({}, { industry: 'restaurant' }), 'Your kind of business changes, and the words your site uses for what you offer with it.'],
    ['the top of Home', one({}, { hero_layout: 'photo-light' }), 'The top of your home page has a new layout.'],
    ['the header', one({}, { nav_style: 'centered' }), 'Your header has a new layout.'],
    ['which sections show', one({}, { sections: { hidden: ['faqs'], order: [] } }), 'Which of your home page’s sections show, or their order, changes.'],
    ['the footer’s hours', one({}, { footer: { hours: false, social: true } }), 'What your footer shows changes.'],
    ['the logo', one({}, { logo: pic('logo') }), 'Your logo goes on your site.'],
    ['the opening photo', one({}, { cover: pic('cover') }), 'The photo at the top of your home page is changed.'],
    ['the share picture', one({}, { og_image: pic('og') }), 'The picture shown when your site is shared is changed.'],
    ['a verification code', one({}, { verification: { google: 'abc123' } }), 'Your verification code for Google goes on your site.'],
  ]) ok(`B3: ${what} is named, once`, got.length === 1 && got[0] === want, JSON.stringify(got));
  ok('B4: switched back, each is named too', has(said(make(), make({ goes_to_customers: true })), 'Your address shows on your site again.') && has(said(make(), make({ hours_mode: 'always' })), 'Your weekly hours show on your site again.') && has(said(make(), make({}, { logo: pic('logo') })), 'Your logo comes off your site.'));
  ok('B5: an address taken away says so (was: “Your address changes to , .”)', has(said(make(NO_STREET), live), 'Your address comes off your site.'), JSON.stringify(said(make(NO_STREET), live)));
  ok('B6: an address hidden by “We go to our customers” in both isn’t a change', !said(make({ goes_to_customers: true, address_line1: '2 Other Way' }), make({ goes_to_customers: true })).some((s) => /address/.test(s)));
  ok('B7: a photo’s old focus of 0,0 is still no change', said(make({}, { cover: pic('c') }), make({}, { cover: { ...pic('c'), focal: { x: 0, y: 0 } } })).length === 0);
  ok('B8: the same photo kept with one more size of it is no change', said(make({}, { cover: pic('c') }), make({}, { cover: { alt: 'x', variants: { w1600: 'media/c-1600.webp', ...pic('c').variants } } })).length === 0);
}
// ═══ C. sections by the names the builder shows ═══
{
  const m = getTemplate('business-classic', '1.0.0')?.manifest;
  const warn = (settings) => { const v = validateSnapshot({ content: make({}, settings), content_contract_version: 1, template_slug: 'business-classic', template_version: '1.0.0' }, m); return [...v.warnings, ...v.blockers].map((x) => x.message); };
  const long = warn({ pages: [{ slug: 'long-read', title: 'Long read', blocks: [{ type: 'richtext', body: 'x' }], blocks_src: [0], blocks_cut: [0] }] });
  ok('C1: a text box that runs over is called a text section (was: “The richtext section”)', long.some((s) => s.startsWith('The text section on the Long read page is longer than it can show')), JSON.stringify(long.filter((s) => /section/.test(s))));
  const sample = warn({ blocks: [{ type: 'cta', text: 'Ready to get started? Add your phone, email or a booking link.' }], blocks_src: [0] });
  ok('C2: a banner with sample words is called a call-to-action banner (was: “The cta section”)', sample.some((s) => /^The call-to-action banner section on your home page still has sample words\.$/.test(s)), JSON.stringify(sample.filter((s) => /section/.test(s))));
  const note = warn({ blocks: [{ type: 'image_text', body: 'Hello [add a photo of the van]' }], blocks_src: [0] });
  ok('C3: a note in square brackets names its section the same way', !note.some((s) => /image text section|image_text/.test(s)) && note.some((s) => /The image \+ text section on your home page/.test(s)), JSON.stringify(note.filter((s) => /section/.test(s))));
  const unnamed = REALIZED_BLOCK_TYPES.filter((t) => !SECTION_NAME[t]);
  ok('C4: every kind of section has a name', unnamed.length === 0, unnamed.join(', '));
  ok('C5: a kind nobody named is “A section”, never its code word', sectionWords('made_up') === 'A section');
}
const bad = results.filter((r) => !r.p);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
if (bad.length) Deno.exit(1);
