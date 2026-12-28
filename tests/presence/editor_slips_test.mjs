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
  ok('858: a change kept private with its page is waiting for nobody', !on({ ...ch('team', 'New page “Our team”, kept private.'), kept: true }, TEAM) && !on({ ...ch('team', 'The words in “Meet us” change on “Our team”.'), kept: true }, TEAM));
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

// ── the read of PR 739: a change that reaches the site is never left off the list ──
{
  // a question's kind, changed on its own, read "You're up to date" and had no Publish button
  const ASK = { type: 'form', id: 'ask', title: 'Ask us', kind: 'quote', submit_label: 'Send', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'size', label: 'How big?', type: 'text' }] };
  const home = (...blocks) => draft({ blocks }), size = (type, more = {}) => ({ ...ASK, fields: [ASK.fields[0], ASK.fields[1], { ...ASK.fields[2], type, ...more }] });
  const SETS = ['The settings of “Ask us” change on your home page.'];
  ok('857: a question’s kind is one of the form’s settings', ...only(home(size('textarea')), home(ASK), SETS));
  ok('857: one of several to tick boxes, with the same choices', ...only(home(size('checkbox', { choices: ['Small', 'Large'] })), home(size('radio', { choices: ['Small', 'Large'] })), SETS));
  ok('857: what the form is for is too', ...only(home({ ...ASK, kind: 'booking' }), home(ASK), SETS));
  ok('857: a number question’s most and least are too, not its look or its words', ...only(home(size('number', { min: 2, max: 20 })), home(size('number', { min: 1, max: 10 })), SETS));
  ok('857: a new question is still words, with what it asks for', ...only(home({ ...ASK, fields: [...ASK.fields, { key: 'when', label: 'When?', type: 'date' }] }), home(ASK), ['The words in “Ask us” change on your home page.']));

  // two sections that differ in a way with no name of its own are named all the same
  const { sectionChanges, sectionSentences } = await import(`${P}/lib/section_changes.ts`), { canon } = await import(`${P}/lib/diff.ts`);
  const list = (live, now) => sectionSentences(sectionChanges(live, now, {}, canon), 'your home page', { quote: (s) => `“${s}”`, key: canon, stack: () => '' });
  const one = (more) => ({ type: 'form', title: 'Ask us', fields: [{ id: 'a', label: 'Name' }], ...more });
  ok('857: a difference with no name of its own says the section changes', JSON.stringify(list([one({})], [one({ kind: 'quote' })])) === JSON.stringify(['“Ask us” changes on your home page.']), JSON.stringify(list([one({})], [one({ kind: 'quote' })])));
  ok('857: with no heading, by its kind', JSON.stringify(list([one({ title: '' })], [one({ title: '', kind: 'quote' })])) === JSON.stringify(['The form changes on your home page.']));
  ok('857: an id inside it is not a change anybody sees', !list([one({})], [one({ fields: [{ id: 'b', label: 'Name' }] })]).length);

  // every kind of section the builder has, each value in it changed on its own: whatever reaches the site is on the list
  const { storedSections } = await import('./full_fixture.mjs'), { FORM_PRESETS } = await import(`${P}/lib/forms.ts`);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/, kinds = [...storedSections().flat(), ...FORM_PRESETS.map((p) => p.def)], ids = new Set([PICS[0].id]);
  const find = (v) => { if (typeof v === 'string' && UUID.test(v)) ids.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(find); }; find(kinds);
  const media = { presence_media: [...ids].map((id) => ({ ...PICS[0], id, storage_path: `x/${id}.jpg`, variants: { w400: `x/${id}-400.webp`, w800: `x/${id}-800.webp` } })) };
  const bare = (v) => (Array.isArray(v) ? v.map(bare) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id').map(([k, x]) => [k, bare(x)])) : v);
  const others = (k, v) => (k === 'type' ? ['text', 'textarea', 'email', 'phone', 'number', 'date', 'select', 'radio', 'checkbox'] : k === 'kind' ? ['contact', 'quote', 'booking', 'heading', 'text', 'spacer'] : typeof v === 'boolean' ? [!v]
    : typeof v === 'number' ? [v + 1, v - 1] : typeof v === 'string' ? (UUID.test(v) ? [PICS[0].id] : [`${v} more`, 's', 'm', 'l', 'left', 'center', 'right', 'grid', 'list', 'outline', 'wide', 'full', 'weekly', '2027-03-04']) : []);
  const unsaid = new Set(); let seen = 0;
  for (const b of kinds) {
    const live = draft({ blocks: [b] }, {}, media), was = canon(bare(live.settings.blocks));
    const walk = (v, path) => {
      if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) if (path.length || k !== 'type') walk(x, [...path, k]); }
      for (const to of [...others([...path].reverse().find((k) => !/^\d+$/.test(k)), v), undefined]) {
        if (!path.length || to === v) continue;
        const next = structuredClone(b), at = path.slice(0, -1).reduce((o, k) => o[k], next), last = path.at(-1);
        if (to !== undefined) at[last] = to; else if (Array.isArray(at)) at.splice(+last, 1); else delete at[last];
        const now = draft({ blocks: [next] }, {}, media);
        if (canon(bare(now.settings.blocks)) === was) continue;   // nothing of it reaches the site
        seen++; if (!said(now, live).length) unsaid.add(`${b.type} ${path.join('.')}`);
      }
    };
    walk(b, []);
  }
  ok('857: nothing changed in any kind of section goes unsaid', kinds.length > 40 && seen > 3000 && !unsaid.size, `${kinds.length} sections, ${seen} changes, unsaid: ${[...unsaid].slice(0, 6).join('; ')}`);
}

// ── the read of PR 739, and builder 889: the owner's own pages ──
{
  const words = (title, body) => ({ type: 'richtext', title, body }), KEEP = words('What we keep', 'Only what you send us.');
  const own = (o = {}) => ({ slug: 'privacy-policy', title: 'Privacy policy', serves: 'privacy', hideNav: true, blocks: [KEEP], ...o }), TEAM = { slug: 'our-team', title: 'Our team', blocks: [words('Meet us', 'Two of us.')] };
  const list = (now, live, more = {}) => describeChanges(draft({ pages: now, ...more }), draft({ pages: live, ...more })).changes.map((c) => [c.sentence, c.page ?? null, ...(c.new_page ? ['new'] : []), ...(c.opened ? ['opened'] : []), ...(c.kept ? ['kept'] : [])]);
  const is = (got, want) => [JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got)];
  const NEW = ['New page: “Privacy policy”.', 'privacy-policy', 'new'], TAKES = ['“Privacy policy” takes the place of your privacy page.', 'privacy-policy'], GONE = ['The page “Privacy policy” is removed.', null];
  // a page standing in for Privacy or Accessibility is a page like any other: only the ones that hold About's and Contact's sections are not
  ok('858: a page made to stand in for Privacy is a new page, whatever is on it', ...is([list([own()], []), list([own({ blocks: [] })], [])], [[NEW, TAKES], [NEW, TAKES]]));
  ok('858: deleted, it is a page removed, and an empty one can be published too', ...is([list([], [own()]), list([], [own({ blocks: [] })])], [[GONE], [GONE]]));
  ok('858: a section added to one that is live is that, by name', ...is(list([own({ blocks: [KEEP, words('Who to ask', 'Ring us.')] })], [own()]), [['“Who to ask” is added to “Privacy policy”.', 'privacy-policy']]));

  // builder 889: "Publish to apply", and then nothing to publish
  const both = (now, live, more) => [...list(now, live, more), ...list(live, now, more)].map((c) => c[0]);
  const about = (o, more) => both([{ ...TEAM, ...o }], [TEAM], more);
  ok('889: hidden from the menu, and back in it', ...is(about({ hideNav: true }), ['“Our team” is hidden from your menu.', '“Our team” shows in your menu.']));
  ok('889: the page for broken links, and none', ...is(about({ notFound: true }), ['“Our team” shows when someone opens an address that isn’t there.', '“Our team” no longer shows when someone opens an address that isn’t there.']));
  ok('889: the page for Privacy, and ours again', ...is(about({ serves: 'privacy' }), ['“Our team” takes the place of your privacy page.', '“Our team” no longer takes the place of your privacy page.']));
  ok('889: the page for Accessibility, and ours again', ...is(about({ serves: 'accessibility' }), ['“Our team” takes the place of your accessibility page.', '“Our team” no longer takes the place of your accessibility page.']));
  ok('889: one page after another in the same place is said once', ...is(both([{ ...TEAM, serves: 'privacy' }, own({ serves: undefined })], [TEAM, own()]), ['“Our team” takes the place of your privacy page.', '“Privacy policy” takes the place of your privacy page.']));
  ok('889: a copy of the privacy page takes its place only once the first is gone', ...is([list([own(), own({ slug: 'copy', title: 'Copy' })], [own()]), list([own({ slug: 'copy', title: 'Copy' })], [own(), own({ slug: 'copy', title: 'Copy' })])], [[['New page: “Copy”.', 'copy', 'new']], [['“Copy” takes the place of your privacy page.', 'copy'], GONE]]));
  ok('889: nobody sees it while Privacy opens a page on another website', !about({ serves: 'privacy' }, { privacy_url: 'https://privacy.example.com/' }).length);
  ok('889: the words on a password box', ...is(both([{ ...TEAM, access: 'password', lockNote: 'Ask us.' }], [{ ...TEAM, access: 'password' }]), Array(2).fill('The words on “Our team”’s password box change.')));
  const nav = [{ label: 'Home', href: '/' }];
  ok('889: with a menu of the owner’s own that it isn’t in, only the site’s search is what changes', ...is(about({ hideNav: true }, { nav }), ['“Our team” is left out of your site’s search.', '“Our team” is in your site’s search.']));
  ok('889: taken out of that menu, it is one change', ...is(describeChanges(draft({ pages: [{ ...TEAM, hideNav: true }], nav }), draft({ pages: [TEAM], nav: [...nav, { label: 'Our team', href: '/our-team/' }] })).changes.map((c) => c.sentence), ['Your menu changes.']));

  // a private page goes nowhere when you publish, so nothing on it waits to go live
  const SHUT = { ...TEAM, access: 'private' };
  ok('858: a new private page’s change is marked as kept', ...is(list([SHUT], []), [['New page “Our team”, kept private.', 'our-team', 'kept']]));
  ok('858: so is one to a page that was private and still is', ...is(list([{ ...SHUT, blocks: [] }], [SHUT]), [['“Meet us” is removed from “Our team”.', 'our-team', 'kept']]));
  ok('858: a live page made private, or one opened, is not', ...is([list([SHUT], [TEAM]), list([TEAM], [SHUT])], [[['“Our team” comes off your live site and stays private.', 'our-team']], [['“Our team” is open to everyone.', 'our-team', 'opened']]]));
  // builder item 1119: the live site doesn't have it yet, so taking it off the menu can't say that it stays there
  ok('1119: one opened with a password is marked so too, and one that only loses its password is not', ...is([list([{ ...TEAM, access: 'password' }], [SHUT]), list([TEAM], [{ ...TEAM, access: 'password' }])], [[['“Our team” will need a password to open.', 'our-team', 'opened']], [['“Our team” is open to everyone.', 'our-team']]]));

  const FAQ = (n) => ({ presence_faqs: Array.from({ length: n }, (_, i) => ({ id: `77777777-0000-4000-8000-00000000000${i}`, question: `Question ${i}?`, answer: 'Yes.', sort: i, status: 'published' })) });
  const POST = (n) => ({ presence_posts: Array.from({ length: n }, (_, i) => ({ id: `88888888-0000-4000-8000-00000000000${i}`, title: `News ${i}`, slug: `news-${i}`, body_md: 'Hello.', status: 'published', published_at: `2026-11-0${i + 1}T10:00:00Z` })) });
  const marked = (now, live) => describeChanges(draft({}, {}, now), draft({}, {}, live)).changes.map((c) => [c.section, c.sentence, !!c.opened]);
  ok('1119: the first question and the first post open a page the live site doesn’t have, and the next ones don’t', ...is([marked(FAQ(1), {}), marked(FAQ(2), FAQ(1)), marked(POST(1), {}), marked(POST(2), POST(1))],
    [[['faqs', 'New answer to “Question 0?”.', true]], [['faqs', 'New answer to “Question 1?”.', false]], [['updates', 'New blog post: “News 0”.', true]], [['updates', 'New blog post: “News 1”.', false]]]));

  // each way a page can stand, to each other way, with each kind of menu: the files the live site gets differ only when the list says so
  const { renderSnapshot } = await import(`${P}/lib/render.ts`), { liveContent } = await import(`${P}/lib/page_access.ts`), LOCK = '11111111-1111-4111-8111-111111111111';
  const PAGE = { open: {}, hidden: { hideNav: true }, password: { access: 'password', lock: LOCK, lockNote: 'Ask us.' }, words: { access: 'password', lock: LOCK, lockNote: 'Ask at the desk.' }, private: { access: 'private' }, lost: { notFound: true, hideNav: true }, privacy: { serves: 'privacy', hideNav: true }, access: { serves: 'accessibility' }, bare: { noHeader: true, noFooter: true }, about: { serves: 'about', hideNav: true }, contact: { serves: 'contact', hideNav: true }, empty: { blocks: [] }, 'an empty privacy page': { serves: 'privacy', blocks: [] }, none: null };
  const wrong = [], quiet = [];
  for (const [m, menu] of Object.entries({ usual: {}, own: { nav: [...nav, { label: 'Our team', href: '/our-team/' }] }, 'own, without it': { nav }, 'hidden from Google': { nav, pages_noindex: ['page:our-team'] }, 'privacy elsewhere': { privacy_url: 'https://privacy.example.com/' } })) {
    const all = await Promise.all(Object.entries(PAGE).map(async ([k, o]) => {
      const c = draft({ pages: [...(o ? [{ ...TEAM, ...o }] : []), { slug: 'prices', title: 'Prices', blocks: [words('What we charge', 'Ask us.')] }], ...menu });
      const live = liveContent(structuredClone(c), new Set([LOCK])), files = await renderSnapshot({ content: live.content, content_contract_version: manifest.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0', created_at: '2026-12-21T20:00:00Z' }, { baseUrl: 'https://fern.example', siteId: 's1' });
      return [k, c, JSON.stringify([live.sealed, Object.entries(files).filter(([, f]) => typeof f === 'string')])];
    }));
    for (const [k, live, was] of all) for (const [k2, now, is2] of all) if (k !== k2) { const n = said(now, live).length; if (was !== is2 && !n) wrong.push(`${m}: ${k} to ${k2}`); if (was === is2 && n) quiet.push(`${m}: ${k} to ${k2}`); }
  }
  ok('889: whatever changes the live site’s files is on the list', !wrong.length, `${wrong.length}: ${wrong.slice(0, 5).join('; ')}`);
  ok('889: and what changes none of them is only a private page made or removed', quiet.every((x) => /: (private to none|none to private)$/.test(x)), quiet.slice(0, 5).join('; '));
}

// ── 859: Book a visit's cards follow the service they were filled in from ──
{
  const { bookingPageBlocks } = await import(`${P}/lib/new_site_answers.ts`);
  globalThis.window ??= globalThis; await import('../../shell-kit.js'); await import('../../amount.js'); const { ddsAmount } = globalThis;   // how a price is read
  const core = FILES.core, words = core.slice(core.indexOf('const svcPlainPrice ='), core.indexOf('\n', core.indexOf('const svcPlainPrice =')));
  const block = core.slice(core.indexOf('const BK_CARDS ='), core.indexOf('async function readSvcBook('));
  const door = core.slice(core.indexOf('function settingsPut('), core.indexOf('\n}', core.indexOf('function settingsPut(')) + 2);   // the one every settings save goes through
  const ends = core.slice(core.indexOf('const TOO_LONG ='), core.indexOf('\n', core.indexOf('const inTime ='))).replace('const inTime', 'const SAVE_LIMIT_MS = 20;\nconst inTime');
  /** The editor's own step over a page's sections: what they are afterwards, how many writes it took, and what it says.
   *  `more.list`: the change is [the list's line now, as it was], read against `more.types`, what Bookings has. */
  const follow = async (blocks, moves, more = {}) => {
    const S = { settings: { blocks: more.home || [], pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks }] } }, toasts = []; let writes = 0;
    const ctx = { S, dcPagesArr: () => S.settings.pages, dcPageObj: (s) => S.settings.pages.find((x) => x.slug === s), bkPriceCents: lift('core', 'bkPriceCents', { ddsAmount }), settingsTurn: (fn) => fn(), stepOut: (rec, save) => save,
      api: async (m, _r, sent) => { if (m === 'GET') return more.hangs ? new Promise(() => {}) : { data: { types: more.types } }; if (more.refused) throw Object.assign(new Error('No.'), more.refused); writes++; return { data: { ...S.settings, ...sent } }; },
      toast: (words, bad) => toasts.push([words, !!bad]), document: {}, renderBlocksCard() {}, scheduleChangesRefresh() {}, refreshDesignPreview() {}, stageStale() {} };
    const { bkCardMove, bkCardsFollow, svcCardFollows } = new Function(...Object.keys(ctx), `let UNDO_QUIET = 0, STEP_NO = 0, asStep = (_no, go) => go(), BLOCKS_WORK = null, DC_PAGE = '', DC_HIST_LAST = null, DC_STEP_BASE = null, DC_UNDO = [], DC_REDO = [];\n${ends}\n${words}\n${door}\n${block}\nreturn { bkCardMove, bkCardsFollow, svcCardFollows };`)(...Object.values(ctx));
    const { said, failed } = more.list ? (await svcCardFollows(...moves[0])) || {} : await bkCardsFollow(moves.map((m) => bkCardMove(...m)), moves.length > 1);
    return { blocks: S.settings.pages[0].blocks, home: S.settings.blocks, writes, said, failed: !!failed, toasts };
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sv = (name, duration_min, price_cents, more = {}) => ({ id: 't-' + name + duration_min, name, duration_min, price_cents, active: true, ...more });
  // what the first draft writes for the service as it was becomes what it would write for it as it is, for every shape of length and price
  const shapes = [[15, null], [30, 4000], [45, 8950], [60, 9500], [90, 0], [120, 120000], [150, 5], [480, 10000], [60, 1234567]], odd = [];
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
  ok('859: on the services list, a new plain price is the card’s', same(await after(CARD, [booked, line('Leak repair', '$95'), booked, line('Leak repair', '$1,110')]), [{ heading: 'Leak repair', text: '1 hour · $1,110' }]));
  ok('859: a price in words leaves the number the booking keeps', same(await after(CARD, [booked, line('Leak repair', '$95'), booked, line('Leak fixing', 'From $80')]), [{ heading: 'Leak fixing', text: '1 hour · $95' }]));
  ok('859: a card filled in from the list alone takes the list’s new price', same(await after([{ heading: 'Leak repair', text: 'From $95' }], [null, line('Leak repair', 'From $95'), null, line('Leak repair', 'From $110')]), [{ heading: 'Leak repair', text: 'From $110' }]));
  // builder item 1045: a card filled in before prices had their comma says “$5000”. It is the same card, and still follows
  const plan = sv('Garden plan', 60, 500000), planLong = sv('Garden plan', 120, 900000), OLD = [{ heading: 'Garden plan', text: '1 hour · $5000' }];
  const dear = await follow(cards(OLD), [[plan, null, { ...plan, price_cents: 550000 }, null]]);
  ok('1045: a card that says “$5000” follows a new price, with its comma, and isn’t “something else”', same(dear.blocks[0].cards, [{ heading: 'Garden plan', text: '1 hour · $5,500' }]) && dear.said === ' Its card on “Book a visit” says so too. Publish to show it on your live site.', JSON.stringify([dear.blocks[0].cards, dear.said]));
  ok('1045: …and a new name', same(await after(OLD, [plan, null, { ...plan, name: 'Garden design' }, null]), [{ heading: 'Garden design', text: '1 hour · $5,000' }]));
  const still = await follow(cards(OLD), [[plan, null, { ...plan, description: 'Any size.' }, null]]);
  ok('1045: …and a change no card shows writes nothing', still.writes === 0 && !still.said, still.said);
  const PLANS = [...OLD, { heading: 'Garden plan', text: '2 hours · $9000' }], plans = [plan, planLong], dearLong = { ...planLong, price_cents: 950000 };
  ok('1045: …of two with one name, each is still known by its words', same(await after(PLANS, [planLong, null, dearLong, null, plans]), [OLD[0], { heading: 'Garden plan', text: '2 hours · $9,500' }]));
  const others = await follow(cards(OLD), [[planLong, null, dearLong, null, plans]]);
  ok('1045: …and one that is the other service’s, and right, is left alone', !others.said && !others.writes, others.said);
  ok('1045: a card with the list’s own words has them as they are typed', same(await after([{ heading: 'Garden plan', text: '$5000' }], [null, line('Garden plan', '$5000'), null, line('Garden plan', '$6000')]), [{ heading: 'Garden plan', text: '$6000' }]));
  ok('859: one by its name alone gets its length and price once it can be booked', same(await after([{ heading: 'Leak repair' }], [{ ...booked, active: false }, line('Leak repair', '$95'), booked, line('Leak repair', '$95')]), CARD));

  // the review of PR 739, finding 3: a service hidden on the list gives its booking form nothing (lib/one_services.ts followPlan), so its card nothing either
  const { followPlan } = await import(`${P}/lib/one_services.ts`);
  const hid = (o) => ({ ...o, is_visible: false }), form = (t, o) => ({ ...t, ...(followPlan([t], o.is_visible === false ? [] : [o], new Set())[0] || {}).body });   // the booking form after a publish
  const seen = (t) => [{ heading: t.name, text: bookingPageBlocks([t]).find((b) => b.type === 'cards').cards[0].text }];
  const wrong = [];
  for (const [was, now] of [[hid(line('Leak repair', '$95')), hid(line('Leak fixing', '$105'))], [line('Leak fixing', '$105'), hid(line('Leak fixing', '$105'))], [hid(line('Leak fixing', '$105')), line('Leak fixing', '$105')], [hid(line('Leak repair', '$95')), line('Leak fixing', 'From $80')], [line('Leak repair', '$95'), hid(line('Leak fixing', '$105'))]]) {
    const got = await after(seen(form(booked, was)), [booked, was, booked, now]), want = seen(form(booked, now));
    if (!same(got, want)) wrong.push(JSON.stringify([was.is_visible !== false, now.is_visible !== false, got]));
  }
  ok('859: hidden, renamed while hidden or shown again, the card says what the booking form will say', !wrong.length, wrong.join('; '));
  const dearer = { ...booked, price_cents: 11000 };
  ok('859: a new price in Bookings is the card’s, while the list hides the service at the old one', same(await after(CARD, [booked, hid(line('Leak repair', '$95')), dearer, hid(line('Leak repair', '$95'))]), [{ heading: 'Leak repair', text: '1 hour · $110' }]));
  ok('859: a card filled in from the list alone still follows a hidden line', same(await after([{ heading: 'Leak repair', text: '$95' }], [null, hid(line('Leak repair', '$95')), null, hid(line('Leak fixing', '$105'))]), [{ heading: 'Leak fixing', text: '$105' }]));

  // finding 5: a card with the service's name and other words can't be followed, so it's said
  const LOOK = ' Its card on “Book a visit” says something else. Look there.', says = async (list, ...moves) => (await follow(cards(list), moves)).said;
  const longer = { ...booked, duration_min: 120 }, behind = [{ heading: 'Leak repair', text: '45 minutes · $95' }];
  ok('859: a card that has fallen behind is said, not passed over', (await says(behind, [booked, null, longer, null])) === LOOK, await says(behind, [booked, null, longer, null]));
  ok('859: …of two with its name, when neither says it', (await says([...behind, { heading: 'Leak repair', text: 'Ask us.' }], [booked, null, longer, null])) === LOOK);
  const silent = [['no length or price changed', behind, { ...booked, description: 'Any make.' }], ['a card with no words of its own', [{ heading: 'Leak repair' }], longer], ['a card that says it already', [{ heading: 'Leak repair', text: '2 hours · $95' }], longer], ['no card of its name', [{ heading: 'Leaks', text: 'Ask us.' }], longer]];
  const loud = []; for (const [why, list, now] of silent) { const w = await says(list, [booked, null, now, null]); if (w) loud.push(why + ':' + w); }
  ok('859: nothing is said of a change no card shows, or a card that isn’t wrong', !loud.length, loud.join('; '));
  ok('859: a new name with the owner’s own words follows, and says only that', (await says([{ heading: 'Leak repair', text: 'Same day.' }], [booked, null, { ...booked, name: 'Leak fixing' }, null])) === ' Its card on “Book a visit” says so too. Publish to show it on your live site.');
  const both = await follow(cards(CARD), [[booked, null, longer, null]], { home: cards(behind) });
  ok('859: one page’s card followed and another’s didn’t: both are said', both.said === ' Its card on “Book a visit” says so too. Publish to show it on your live site. Its card on your home page says something else. Look there.' && both.writes === 1, both.said);
  const drain = sv('Drain cleaning', 30, 4000), several = await follow(cards([...behind, { heading: 'Drain cleaning', text: '30 minutes · $40' }]), [[booked, null, longer, null], [drain, null, { ...drain, duration_min: 45 }, null]]);
  ok('859: of several at once, one card that didn’t follow is named as one', several.said === ' Their cards on “Book a visit” say so too. Publish to show them on your live site. A card on “Book a visit” says something else. Look there.', several.said);

  // the second read of PR 739: of two booking services with one name, only one has a card on the page, and the other changed
  const shorts = [{ heading: 'Haircut', text: '30 minutes · $20' }], pair = [short, long];
  const dearer2 = await follow(cards(shorts), [[long, null, { ...long, price_cents: 4500 }, null, pair]]);
  ok('859: a card that is the other service’s, and right, is not “something else” (was: said)', !dearer2.said && !dearer2.writes, dearer2.said);
  const renamed2 = await follow(cards(shorts), [[long, null, { ...long, name: 'Long haircut' }, null, pair]]);
  ok('859: nor does it take the other one’s new name', !renamed2.said && same(renamed2.blocks[0].cards, shorts), JSON.stringify(renamed2.blocks[0].cards));
  const own2 = await follow(cards(shorts), [[short, null, { ...short, price_cents: 2500 }, null, pair]]), stray = await follow(cards([{ heading: 'Haircut', text: '45 minutes · $20' }]), [[long, null, { ...long, price_cents: 4500 }, null, pair]]);
  ok('859: its own service’s change still reaches it, and a card neither of them says is still named', same(own2.blocks[0].cards, [{ heading: 'Haircut', text: '30 minutes · $25' }]) && stray.said === LOOK, stray.said);
  const twin = { ...short, id: 'twin' }, alike = await follow(cards(shorts), [[short, null, { ...short, price_cents: 2500 }, null, [short, twin]]]);
  ok('859: two that say the very same: the card follows the one that changed', same(alike.blocks[0].cards, [{ heading: 'Haircut', text: '30 minutes · $25' }]));
  // builder item 979: each has a card of its own, in their order in Bookings, and only the changed one's follows (was: both)
  const [ONE] = shorts, each = async (was, now, all = [short, twin]) => (await follow(cards([{ ...ONE }, { ...ONE }]), [[was, null, { ...was, ...now }, null, all]])).blocks[0].cards;
  ok('979: of two that say the very same, each with a card, a new name reaches one: the first', same(await each(short, { name: 'Fringe trim' }), [{ ...ONE, heading: 'Fringe trim' }, ONE]), JSON.stringify(await each(short, { name: 'Fringe trim' })));
  ok('979: or the second', same(await each(twin, { name: 'Fringe trim' }), [ONE, { ...ONE, heading: 'Fringe trim' }]), JSON.stringify(await each(twin, { name: 'Fringe trim' })));
  ok('979: a new price too', same(await each(twin, { price_cents: 2500 }), [ONE, { heading: 'Haircut', text: '30 minutes · $25' }]));
  ok('979: one of them no longer booked has no card of its own', same(await each(twin, { price_cents: 2500 }, [{ ...short, active: false }, twin]), [{ heading: 'Haircut', text: '30 minutes · $25' }, { heading: 'Haircut', text: '30 minutes · $25' }]));
  ok('979: one service shown twice on a page is one service: both cards follow, as before', same(await each(short, { price_cents: 2500 }, [short]), [{ heading: 'Haircut', text: '30 minutes · $25' }, { heading: 'Haircut', text: '30 minutes · $25' }]));
  const offered = [{ ...short, offering_id: 'o1' }, { ...twin, offering_id: 'o2' }], S2 = line('Haircut', '$20');
  ok('979: and from the services list', same((await follow(cards([{ ...ONE }, { ...ONE }]), [[{ ...S2, name: 'Fringe trim' }, S2]], { list: true, types: offered })).blocks[0].cards, [{ ...ONE, heading: 'Fringe trim' }, ONE]));
  // builder item 1171: Undo waits for this, and every other Undo behind it, so what Bookings has is not waited for without end
  { const got = await Promise.race([follow(cards(shorts), [[line('Haircut', '$45'), line('Haircut', '$40')]], { list: true, hangs: true }), new Promise((yes) => setTimeout(() => yes(null), 2000))]);
    ok('1171: a service saved, and Bookings doesn’t answer: given up in time, and it says where to look', !!got && got.writes === 0 && same(got.toasts, [['The card on Book a visit may still say the old words. Look there before you publish.', true]]), JSON.stringify(got && got.toasts)); }
  const byList = await follow(cards(shorts), [[line('Haircut', '$45'), line('Haircut', '$40')]], { list: true, types: [short, { ...long, offering_id: 'o1' }] });
  ok('859: the services list says nothing of it either', !byList.toasts.length && !byList.writes, JSON.stringify(byList.toasts));

  // the same from the services list, where a card that follows says nothing
  const list = (blocks, now, was, types, o = {}) => follow(cards(blocks), [[now, was]], { list: true, types, ...o });
  const told = await list(behind, line('Leak repair', '$105'), line('Leak repair', '$95'), [booked]), went = await list(CARD, line('Leak repair', '$105'), line('Leak repair', '$95'), [booked]);
  ok('859: …on the services list too, and one that follows says nothing', same(told.toasts, [[LOOK.trim(), false]]) && !went.toasts.length && went.blocks[0].cards[0].text === '1 hour · $105', JSON.stringify([told.toasts, went.toasts]));
  const shownAgain = await list(CARD, line('Leak fixing', '$105'), hid(line('Leak fixing', '$105')), [booked]);
  ok('859: Show on site takes the card with it, though its words didn’t change', same(shownAgain.blocks[0].cards, [{ heading: 'Leak fixing', text: '1 hour · $105' }]), JSON.stringify(shownAgain.blocks[0].cards));

  // finding 8: a card belongs to the booking service typed by hand, not to a list line that only shares its name
  const hand = sv('Leak repair', 60, 9500), off = { ...booked, active: false };
  for (const [why, types] of [['typed by hand', [hand]], ['typed by hand, beside one no longer booked', [off, hand]]]) {
    const r = await list(CARD, line('Leak fixing', '$105'), line('Leak repair', '$95'), types);
    ok(`859: the card of a service ${why} keeps its words`, same(r.blocks[0].cards, CARD) && !r.writes && !r.toasts.length, JSON.stringify(r));
  }
  const LOCKED = { status: 403, body: { error: 'section_locked' } }, words2 = async (refused) => (await follow(cards(CARD), [[booked, null, longer, null]], { refused })).said;
  ok('859: a section the studio locked: ask them, not "Change it there"', (await words2(LOCKED)) === ' Its card on “Book a visit” still says the old words. Your studio locked a section there. Ask them to change it.', await words2(LOCKED));
  ok('859: any other refusal reads as before', (await words2({ status: 422, body: { error: 'validation' } })) === ' Its card on “Book a visit” still says the old words. Change it there, then publish.');

  ok('859: words the owner wrote are never changed, nor a card with none of ours', same(await after([{ heading: 'Leak repair', text: 'Same day.' }, { heading: 'Leaks', text: '1 hour · $95' }], [booked, null, { ...booked, price_cents: 1 }, null]), [{ heading: 'Leak repair', text: 'Same day.' }, { heading: 'Leaks', text: '1 hour · $95' }]));
}

// ── the second read of PR 739: a form cut and put straight back ──
{
  // the form's id is on the live page and its messages come in under it, so a new one is a change the live site needs
  const ASK = { type: 'form', id: 'contact', title: 'Contact us', kind: 'contact', submit_label: 'Send', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }] };
  const TEXT = { type: 'richtext', title: 'Our story', body: 'We plant gardens.' }, home = (...blocks) => draft({ blocks });
  ok('857: a form that lost its id is on the list, with the button', ...only(home(TEXT, { ...ASK, id: 'form_contact' }), home(TEXT, ASK), ['The settings of “Contact us” change on your home page.']));
  ok('857: moved too, it is both', ...only(home({ ...ASK, id: 'form_contact' }, TEXT), home(TEXT, ASK), ['The settings of “Contact us” change on your home page.', '“Contact us” moves to another place on your home page.']));
  const stack = (id) => ({ type: 'stack', items: [{ kind: 'heading', text: 'Write to us' }, { kind: 'form', form: { ...ASK, id } }] });
  ok('857: a form inside a Blocks section is said too', ...only(home(stack('form_contact')), home(stack('contact')), ['“Write to us” on your home page: 1 block changed.']));
  const cards = (id) => ({ type: 'cards', id, title: 'Our work', cards: [{ heading: 'Lawns', text: 'Cut weekly.' }] });
  ok('857: any other section’s id is still nothing anybody sees', ...only(home(cards('cards_2')), home(cards('cards')), []));

  // Paste: the section the owner cut comes back as itself, and only a copy is a new one
  const paste = (clip, o = {}) => {
    const work = structuredClone(o.work || []), DC_PAGE = o.page || '', none = () => {};
    const S = { site: { id: 's1' }, settings: { blocks: DC_PAGE ? o.home || [] : o.saved || [], pages: (o.pages || []).map((p) => (p.slug === DC_PAGE ? { ...p, blocks: o.saved || [] } : p)) } };
    const ctx = { BLOCKS_WORK: work, S, DC_PAGE, dcPagesArr: () => S.settings.pages, dcSoloEnd: none, dcClipGet: () => ({ ...clip, _site: 's1' }), toast: none, dcCanvasSlot: none, dcCaptureScroll: none, dcComposeSrcMap: none, dcShiftIndex: none, renderBlocksCard: none, dcCanvasAdded: none, dcStepCut: none, undoBlockName: none, saveBlocks: none, BLOCK_FOCUS: 0, DC_FOCUS_BI: 0 };
    ctx.uniqueBlockId = lift('edit', 'uniqueBlockId', ctx);
    for (const n of ['blockIdsInUse', 'ffSlug', 'ffUniqueId', 'ffOwnIds']) if (new RegExp(`^function ${n}\\(`, 'm').test(FILES.edit)) ctx[n] = lift('edit', n, ctx);
    lift('edit', 'dcPasteAt', ctx)(o.at ?? null);
    return work.map((b) => b.id || b.type);
  };
  const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];
  ok('857: a form cut and pasted back keeps its id (was: a new one, and the live form refused every message)', ...same(paste(ASK, { work: [TEXT], saved: [TEXT, ASK] }), ['richtext', 'contact']));
  ok('857: so do the cards of “What you can book”, which are known by it', ...same(paste(cards('cards_bookable'), { work: [TEXT] }), ['richtext', 'cards_bookable']));
  ok('857: cut from Home, pasted on another page, it is still itself', ...same(paste(ASK, { page: 'team', home: [TEXT], pages: [{ slug: 'team', blocks: [] }] }), ['contact']));
  ok('857: a copy is a new one, and so is a second paste of what was cut', ...same([paste(ASK, { work: [ASK] }), paste(ASK, { work: [ASK, { ...ASK, id: 'form_contact' }] })], [['contact', 'form_contact'], ['contact', 'form_contact', 'form_contact_2']]));
  ok('857: a copy put on another page is one too: that id is in use on Home, or on a page of its own', ...same([paste(ASK, { page: 'team', home: [ASK], pages: [{ slug: 'team', blocks: [] }] }), paste(ASK, { pages: [{ slug: 'team', blocks: [ASK] }] })], [['form_contact'], ['form_contact']]));
  ok('857: an id a form inside Blocks has is in use as well', ...same(paste(ASK, { work: [stack('contact')] }), ['stack', 'form_contact']));
  ok('857: a section with no id pastes as it always did', ...same(paste(TEXT, { work: [ASK], at: 0 }), ['richtext', 'contact']));
}

// ── 858: a new Smart rule takes the cursor, on a slow phone too ──
// Safari won't focus a field in a fold drawn open this instant. It was asked once more, straight away, and on a busy phone
// that was still too early (one browser check in twenty, Dec 22): the rule was there, and the cursor was nowhere.
{
  const rule = (takesAt, o = {}) => {
    const frames = [], timers = [], doc = { body: { name: 'body' }, tries: 0 };
    doc.activeElement = doc.body;
    const field = { name: 'field', isConnected: true, focus() { doc.tries++; if (now >= takesAt) doc.activeElement = field; } }; let now = 0;
    doc.querySelectorAll = () => [{ querySelector: () => field, querySelectorAll: () => [{ querySelector: () => field }] }];
    lift('edit', 'ffRuleFocus', { document: doc, setTimeout: (f) => timers.push(f), requestAnimationFrame: (f) => frames.push(f) })(0, 0, 'select');
    for (now = 1; now <= 60; now++) { if (o.at === now) doc.activeElement = o.taken; timers.splice(0).forEach((f) => { if (now === 1) f(); }); frames.splice(0).forEach((f) => f()); }
    return { at: doc.activeElement.name, tries: doc.tries, left: frames.length };
  };
  ok('858: a field that can take the cursor at once is asked once', JSON.stringify(rule(0)) === '{"at":"field","tries":1,"left":0}', JSON.stringify(rule(0)));
  ok('858: one that can’t yet is asked again until it does', rule(2).at === 'field' && rule(12).at === 'field' && rule(12).left === 0, JSON.stringify([rule(2), rule(12)]));
  ok('858: it isn’t asked for ever', (({ at, tries, left }) => at === 'body' && tries <= 30 && left === 0)(rule(1e9)), JSON.stringify(rule(1e9)));
  ok('858: and never takes the cursor from something pressed meanwhile', rule(12, { at: 5, taken: { name: 'other' } }).at === 'other');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
