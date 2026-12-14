// ── The sixth full review (Dec 13 2026), round nine: published sites, imports and bookings ──────────
//   deno run --allow-read --allow-env tests/presence/sites_r9_test.mjs
//
// Each part names its builder list item and the review findings it proves
// (reports/full-review-2026-12-13/). Every check here failed on main db350e9e.
import { pinClock } from './clock.mjs';
const unpin = pinClock('2026-12-13T20:00:00Z');   // the seeded event's date is counted from now
const P = '../../supabase/functions/presence';
const { isSampleText, hasSampleWords, sampleWordWarnings, layoutLineIn } = await import(`${P}/lib/sample_words_check.ts`);
const { validateBlocks } = await import(`${P}/lib/site_blocks.ts`);
const { listReadyPages } = await import(`${P}/lib/page_layouts.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const EDIT = await Deno.readTextFile(new URL('../../presence-edit.js', import.meta.url));
const content = (blocks) => ({ identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [], settings: { blocks } });

// ═══ B703 · sample words never go live (25 #12a, #12b, #12c, #20c) ═══
{
  // #12a: a new Columns section is one box with two lines; the check matched whole boxes only
  const columns = { type: 'columns', id: 'columns', columns: [{ body: '**Column one**\n\nA little about this.' }, { body: '**Column two**\n\nAnd a little about this.' }] };
  ok('B703 #12a: a new Columns section, as the editor seeds it, has sample words', hasSampleWords(columns));
  const edited = { type: 'columns', id: 'columns', columns: [{ body: '**Kitchens**\n\nWe fit kitchens across the valley.' }, { body: '**Bathrooms**\n\nA little about this.' }] };
  ok('B703 #12a: one column still holding its seed line is caught', hasSampleWords(edited));
  ok('B703 #12a: a column the owner wrote is not', !hasSampleWords({ type: 'columns', columns: [{ body: '**Kitchens**\n\nWe fit kitchens.' }, { body: '## Bathrooms\n\n- Tiling\n- Plumbing' }] }));
  // #12a: a new Table's seeds were on no list
  const table = { type: 'table', headers: ['Column A', 'Column B'], rows: [['Row 1', 'Detail'], ['Row 2', 'Detail']] };
  ok('B703 #12a: a new Table, as the editor seeds it, has sample words', hasSampleWords(table));
  ok('B703 #12a: a table with only its seed cells left ("Detail") is caught', hasSampleWords({ type: 'table', headers: ['Service', 'Price'], rows: [['Haircut', 'Detail']] }));
  ok('B703 #12a: a real table is not', !hasSampleWords({ type: 'table', headers: ['Service', 'Price'], rows: [['Haircut', '$40'], ['Colour', 'From $90']] }));
  ok('B703: "Detail" is sample only in a table cell, never in an owner’s own line', !isSampleText('Detail'));
  // #12b: the Contact layout's promise, and a curly apostrophe
  ok('B703 #12b: the Contact layout’s “We usually reply within a day.” is sample words', isSampleText('We usually reply within a day.'));
  const contact = listReadyPages().find((p) => JSON.stringify(p.blocks).includes('We usually reply within a day.'));
  const promise = (contact?.blocks || []).filter((b) => JSON.stringify(b).includes('We usually reply within a day.'));
  ok('B703 #12b: so the ready-made Contact page’s heading section is named by the publish check', promise.length === 1 && sampleWordWarnings({ ...content([]), settings: { pages: [{ slug: contact.slug, title: contact.title, blocks: promise }] } }).length === 2);
  const curly = { type: 'pricing', tiers: [{ name: 'Starter', price_text: '$40', features: ['What’s included', 'Wash and cut'] }] };
  ok('B703 #12b: a plan’s first line “What’s included” with a curly apostrophe is caught', hasSampleWords(curly));
  ok('B703 #12b: and with a straight one', hasSampleWords({ ...curly, tiers: [{ ...curly.tiers[0], features: ["What's included"] }] }));
  ok('B703 #12b: a heading “What’s included” of the owner’s own is not sample words', !isSampleText('What’s included') && !isSampleText("What's included"));
  ok('B703 #12b: a curly apostrophe matches a straight seed', isSampleText('A short summary of what you do and who it\'s for.'));
  ok('B703 #12b: the layout lines match apostrophes either way too', layoutLineIn({ type: 'richtext', body: 'A short summary of what you do and who it\'s for.' }) !== '');
  // the editor's other seeds: a stats section's made-up figures, the tabs' labels
  ok('B703: a new Stats section’s made-up figures are sample words', hasSampleWords({ type: 'stats', items: [{ value: '100+', label: 'Happy customers' }] }) && hasSampleWords({ type: 'stats', items: [{ value: '10 yrs', label: 'In business' }] }));
  ok('B703: a new Tabs section’s labels are sample words', isSampleText('Tab one') && isSampleText('Tab two'));
  // #12c: a new Upcoming events section is seeded with no date, so it draws nothing
  const ev = /events:\s*\[\{\s*name:\s*"An upcoming event",([^\]]*)\]/.exec(EDIT);
  ok('B703 #12c: the editor seeds a new event with a date', !!ev && /date:/.test(ev[1]), ev ? ev[0] : 'seed not found');
  const seedDate = new Date(Date.now() + 21 * 864e5).toISOString().slice(0, 10);
  const drawn = validateBlocks([{ type: 'events', items: [{ name: 'An upcoming event', date: seedDate, detail: 'Add the details.' }] }]);
  ok('B703 #12c: an event seeded that way is kept, and named as sample words', drawn.length === 1 && hasSampleWords(drawn[0]));
  // #20c: a new rating badge starts at 5 stars from 0 reviews
  const rv = /if \(def\.reviewsSimple\) \{([^}]*)\}/.exec(EDIT);
  ok('B703 #20c: a new rating badge starts with no rating typed for the owner', !!rv && !/rating\s*=\s*[1-9]/.test(rv[1]), rv ? rv[1] : 'seed not found');
}

// ═══ B667 (rest) · the publish check names a section whose words are longer than it holds (25 #3) ═══
{
  const { composeBlocks } = await import(`${P}/lib/serializer.ts`);
  const long = 'This sentence is part of a long privacy policy that keeps going. '.repeat(400);
  const c = composeBlocks([{ type: 'richtext', title: 'Short', body: 'A short one.' }, { type: 'richtext', title: 'Privacy policy', body: long }, { type: 'faq', items: [] }], () => null, () => null);
  ok('B667: the draft notes which section’s words were cut (by its stored place)', Array.isArray(c.cut) && c.cut.length === 1 && c.cut[0] === 1, JSON.stringify(c.cut));
  const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
  const { getTemplate } = await import(`${P}/lib/render.ts`);
  const { fullFixture } = await import('./full_fixture.mjs');
  const fx = structuredClone(fullFixture('aurora'));
  fx.content.settings.blocks = c.blocks; fx.content.settings.blocks_src = c.src; fx.content.settings.blocks_cut = c.cut;
  const v = validateSnapshot(fx, getTemplate('aurora', '1.0.0').manifest);
  const w = v.warnings.find((x) => x.field === 'blocks.1');
  ok('B667: the publish check names it, says what happens and where (a warning, the Fix opens it)', !!w && /“Privacy policy” on your home page is longer than it can show/.test(w.message) && w.at && w.at.index === 1 && !v.blockers.some((x) => x.field === 'blocks.1'), JSON.stringify(w));
  ok('B667: a section that fits is not named', !v.warnings.some((x) => x.field === 'blocks.0'));
}

// ═══ B716 (rest) · a form with no email or phone question is refused at save (L06 #14g) ═══
{
  const { formsWithoutContact } = await import(`${P}/lib/forms_contact.ts`);
  const mute = { type: 'form', id: 'survey', title: 'Quick survey', fields: [{ key: 'q1', label: 'What brought you here?', type: 'text' }] };
  const fine = { type: 'form', id: 'contact', title: 'Contact', fields: [{ key: 'email', label: 'Email', type: 'email' }] };
  ok('B716: a form asking for neither email nor phone is found, in a page or a Blocks section too', formsWithoutContact({ blocks: [mute, fine], pages: [{ slug: 'x', blocks: [{ type: 'stack', items: [{ kind: 'form', form: { ...mute, id: 'inner' } }] }] }] }).map((f) => f.id).join() === 'survey,inner');
  const { handleSettings } = await import(`${P}/routes/content.ts`);
  const calls = [];
  const db = async (path, init) => { calls.push({ path, method: init?.method || 'GET' }); return { ok: true, status: 200, json: [{ blocks: [], pages: [] }] }; };
  const site = { id: '12121212-1111-4222-8333-444455556666', client_id: 'c1', status: 'ready', edition: 'presence' };
  const req = new Request('https://fn.test/settings', { method: 'PUT', body: JSON.stringify({ blocks: [mute] }) });
  const r = await handleSettings(req, db, site, { kind: 'agency', userId: 'u1', email: 'studio@studio.example' }, {});
  const body = await r.json().catch(() => null);
  ok('B716: the save is refused, saying which form and what to add, and nothing is written', r.status === 422 && body?.error === 'form_needs_contact' && /“Quick survey” asks for no email or phone number/.test(body.message) && calls.every((c) => c.method === 'GET'), JSON.stringify({ status: r.status, body, calls }));
}

// ═══ B723 (rest) · midnight-to-midnight hours go to Google as open 24 hours (02 #11e) ═══
{
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const { fullFixture } = await import('./full_fixture.mjs');
  const fx = structuredClone(fullFixture('aurora'));
  fx.content.locations[0].hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: day === 'mon' ? '00:00' : '09:00', close: day === 'mon' ? '00:00' : '17:00' }] }));
  const home = String((await renderSnapshot(fx, { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' }))['index.html']);
  ok('B723: Monday open midnight to midnight is open 24 hours to Google, not closed all day', /"dayOfWeek":"Monday","opens":"00:00","closes":"23:59"/.test(home) && !/"dayOfWeek":"Monday","opens":"00:00","closes":"00:00"/.test(home) && /"dayOfWeek":"Tuesday","opens":"09:00","closes":"17:00"/.test(home));
  const fx2 = structuredClone(fx); fx2.content.locations[0].hours[1] = { day: 'tue', closed: false, intervals: [{ open: '09:00', close: '09:00' }] };
  const home2 = String((await renderSnapshot(fx2, { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' }))['index.html']);
  ok('B723 (PR 703 review S11): a mistaken 09:00 to 09:00 is not sent as open 24 hours', !/"dayOfWeek":"Tuesday","opens":"00:00","closes":"23:59"/.test(home2));
}

// ═══ B752 (rest) · escaping slips (L03 #15g, L05 #15a) ═══
{
  const { lifecycleCopy, emailAuthNudgeCopy } = await import(`${P}/commerce/lifecycle.ts`);
  const html = lifecycleCopy('trial_ending', 'Bread & <Butter>').html + emailAuthNudgeCopy(['DKIM'], 'Bread & <Butter>').html;
  ok('B752 (L03 #15g): a business’s name goes into the lifecycle emails escaped', html.includes('Bread &amp; &lt;Butter&gt;') && !html.includes('<Butter>'));
  const { verifyApprovalToken } = await import(`${P}/lib/commercial.ts`);
  let r; try { r = await verifyApprovalToken('eyJhIjoxfQ.%%%not*base64', 'secret-test-0123456789', 1_800_000_000); } catch (e) { r = { threw: String(e && e.message || e) }; }
  ok('B752 (L05 #15a): an approve link with a broken signature is "malformed", not an error', r && r.ok === false && r.error === 'malformed', JSON.stringify(r));
}

// ═══ B773 (rest) and B763 (rest) · look: links, "1 reviews", long words, the phone gallery ═══
{
  const { renderMarkdown } = await import(`${P}/lib/markdown.ts`);
  const md = renderMarkdown('See [the history](https://en.wikipedia.org/wiki/Bread_(food)) and [our old page](http://old-bakery.example/menu).');
  ok('B773: a link with brackets in its address is kept whole', md.includes('href="https://en.wikipedia.org/wiki/Bread_(food)"'), md);
  ok('B773: an http link is asked for over https, not dropped', md.includes('href="https://old-bakery.example/menu"'), md);
  const ed = renderMarkdown('[wiki](https://en.wikipedia.org/wiki/Foo_(bar%29) and [plain](https://example-site.example/a)');
  ok('B773 (PR 703 review M4): the editor’s own form of a bracket, "Foo_(bar%29", stays one whole link', ed.includes('href="https://en.wikipedia.org/wiki/Foo_(bar%29"') && ed.includes('href="https://example-site.example/a"') && !ed.includes('[wiki]'), ed);
  const { renderSiteBlocks, validateBlocks, BLOCK_CSS } = await import(`${P}/lib/site_blocks.ts`);
  const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
  const badge = renderSiteBlocks(validateBlocks([{ type: 'reviews', rating: 5, count: 1 }]), { esc, attr, safeHref }).map((x) => x.html).join('');
  ok('B773: a rating badge with one review says "1 review"', /from 1 review(?!s)/.test(badge), badge.slice(0, 200));
  // set on each text section's own class (overflow-wrap is inherited), so no template's own markup is touched
  ok('B773: long words and email addresses wrap on a phone instead of running past its edge', /\.block-cta,[^{]*\.block-richtext,[^{]*\{overflow-wrap:anywhere\}/.test(BLOCK_CSS) && !/\.block p[,{]/.test(BLOCK_CSS));
  ok('B763: a gallery on a phone shows two photos a row (140 px each at least), as its sizes expect', /@media\(max-width:620px\)\{\.gallery\{grid-template-columns:repeat\(auto-fill,minmax\(140px,1fr\)\)\}\}/.test(BLOCK_CSS));
}

// ═══ B773 (rest) · what Google is told (02 #11) ═══
{
  const { renderSiteBlocks, validateBlocks } = await import(`${P}/lib/site_blocks.ts`);
  const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
  const lds = (blocks, ctx = {}) => renderSiteBlocks(validateBlocks(blocks), { esc, attr, safeHref, ...ctx }).map((x) => x.ld).filter(Boolean);
  const ev = lds([{ type: 'events', items: [{ name: 'Spring fair', date: '2027-04-10' }, { name: 'Open studio', date: '2027-04-12', place: 'Burbank Town Center' }] }]);
  const names = JSON.stringify(ev).match(/"name":"(Spring fair|Open studio)"/g) || [];
  ok('B773: an event with no place is left out of what Google reads; one with a place is sent', names.length === 1 && /Open studio/.test(names[0]), JSON.stringify(names));
  ok('B773: "How it works" is no longer sent as HowTo', !JSON.stringify(lds([{ type: 'process', steps: [{ step: 'Call us', detail: 'We answer the same day.' }, { step: 'We visit', detail: 'At a time that suits you.' }] }])).includes('HowTo'));
  ok('B773: the booking section sends no bare ReserveAction', !JSON.stringify(lds([{ type: 'booking', intro: 'Pick a time.' }], { bookEndpoint: 'https://fn.test/book/x' })).includes('ReserveAction'));
  const { postLd } = await import(`${P}/lib/post_render.ts`);
  const ld = postLd({ baseUrl: 'https://example-site.example', siteId: 's' }, 'Bread & Butter', { slug: 'spring', title: 'Spring', body_md: 'Words.', published_at: '2026-04-01T00:00:00Z' }, '/img/share-1600.webp');
  ok('B773: a post with no picture gives Google the site’s share picture', ld.image === 'https://example-site.example/img/share-1600.webp', JSON.stringify(ld.image));
}

// ═══ B773 (rest) · Atelier's gold as words (25 #18) ═══
{
  const { BLOCK_CSS } = await import(`${P}/lib/site_blocks.ts`);
  const dark = (sel) => new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*color:var\\(--accent-dark,var\\(--accent\\)\\)').test(BLOCK_CSS);
  ok('B773: a link list’s links, a progress bar’s figure, the showing tab’s label and a spotlight’s label are drawn in the darker accent, as words', dark('.block-linklist ul.linklist a') && dark('.block-progress .pgb-pct') && dark('.block-spotlight .sp-eyebrow') && dark('.block-tabs .tab-radio:nth-of-type(1):checked~.tab-strip .tab-label:nth-of-type(1)'));
}

// ═══ B773 (rest) · Contact shows the hours once (02 #15) ═══
{
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const { fullFixture } = await import('./full_fixture.mjs');
  const files = await renderSnapshot(structuredClone(fullFixture('aurora')), { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' });
  const footerTables = (html) => (String(html).split('<footer')[1] || '').split('<table class="hours"').length - 1;
  const contact = String(files['contact/index.html']), about = String(files['about/index.html']);
  ok('B773: the Contact page’s footer leaves out the hours its page already lists; other pages keep them', footerTables(contact) === 0 && footerTables(about) === 1 && contact.includes('<table class="hours"'), JSON.stringify({ contact: footerTables(contact), about: footerTables(about) }));
  ok('B773 (PR 703 review S2): the Thanks and Not-sent pages keep the footer’s hours (their bodies list none)', footerTables(files['thanks/index.html']) === 1 && footerTables(files['not-sent/index.html'] || files['thanks/index.html']) === 1, JSON.stringify({ thanks: footerTables(files['thanks/index.html']), notSent: footerTables(files['not-sent/index.html']) }));
}

// ═══ B763 (rest) · one form style block a page (L06 opt-c) ═══
{
  const { renderForm, normalizeFormDefinition, FORM_CSS } = await import(`${P}/lib/forms.ts`);
  const { injectSender } = await import(`${P}/lib/site_send.ts`);
  const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
  const EP = 'https://fn.test/functions/v1/presence/f/site-1';
  const def = (id) => normalizeFormDefinition({ id, title: id, fields: [{ key: 'email', label: 'Email', type: 'email' }] }).form;
  const page = `<html><body>${renderForm(def('quote'), { esc, attr, safeHref, formEndpoint: EP })}${renderForm(def('newsletter'), { esc, attr, safeHref, formEndpoint: EP })}</body></html>`;
  const out = String(injectSender({ 'index.html': page }, null, { formEndpoint: EP })['index.html']);
  ok('B763: a page with two forms carries their 3 kB style block once', page.split(FORM_CSS).length - 1 === 2 && out.split(FORM_CSS).length - 1 === 1 && (out.match(/class="card presence-form"/g) || []).length === 2, String(out.split(FORM_CSS).length - 1));
}

unpin();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
