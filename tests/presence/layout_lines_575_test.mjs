// ── Builder item 575: a ready-made page's own starter lines never go live ──
// Greenway's live Prices page said "One thing you charge for", with a dash for its price, and
// "List the ways you take payment"; its Book a visit page "A service", "Another service" and "One
// more", each "How long it takes, and the price." The publish check had listed all four as worth a
// look that could publish as they were. A layout's own starter lines now refuse the publish, as a
// note in square brackets does, each section named with the place the Fix button opens. A new
// section's few sample words (item 275) stay a warning. Pure. The made-up business is invented.
//   deno run --allow-read --allow-env --allow-net tests/presence/layout_lines_575_test.mjs
import { validateSnapshot } from '../../supabase/functions/presence/lib/manifest_validate.ts';
import { layoutLineIn, layoutLineBlockers, sampleWordWarnings } from '../../supabase/functions/presence/lib/sample_words_check.ts';
import { listReadyPages } from '../../supabase/functions/presence/lib/page_layouts.ts';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const ROOT = new URL('../../', import.meta.url);
const manifest = JSON.parse(Deno.readTextFileSync(new URL('supabase/functions/presence/templates/harbor/1.0.0/manifest.json', ROOT)));
const page = (key, slug, title) => { const p = listReadyPages().find((x) => x.key === key); return { slug, title, blocks: structuredClone(p.blocks) }; };
const HOURS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '08:00', close: '17:00' }] }));
// a site that can publish but for what each test adds
const site = (pages, blocks = [{ type: 'richtext', title: 'Welcome', body: 'Lawns cut, hedges trimmed, every week.' }]) => ({
  identity: { business_name: 'Greenway Lawn Co', description: 'Lawn care in Burbank.', phone: '555-0147', email: '', service_area: 'Burbank, CA' },
  locations: [{ address_line1: '', city: '', region: '', postal_code: '', country: 'US', timezone: 'America/Los_Angeles', hours: HOURS, goes_to_customers: true }],
  settings: { industry: 'landscaper', blocks, pages },
  offerings: [{ id: 'o1', name: 'Mowing', category: 'Services', description: 'Every week.' }], faqs: [{ id: 'f1', question: 'Do you aerate?', answer: 'Yes.' }], testimonials: [], posts: [], redirects: [],
});
const snap = (content) => ({ content, content_contract_version: manifest.content_contract_version, template_slug: 'harbor', template_version: '1.0.0', created_at: '2026-11-22T00:00:00Z' });
const check = (content) => validateSnapshot(snap(content), manifest);

// ═══ A. what a layout's starter line is ═══
{
  ok('A1: the four lines from the live Greenway pages are a layout’s starter lines', layoutLineIn('One thing you charge for') === 'One thing you charge for' && layoutLineIn('List the ways you take payment.') !== '' && layoutLineIn({ heading: 'Another service' }) === 'Another service' && layoutLineIn([{ text: 'How long it takes, and the price.' }]) !== '');
  ok('A2: a made-up number counts with its label, quoted together', layoutLineIn({ type: 'stats', items: [{ value: '500+', label: 'Happy customers' }] }) === '500+ Happy customers' && layoutLineIn({ items: [{ value: '500+', label: 'Lawns cut' }] }) === '');
  ok('A3: real words, and a new section’s sample words, are not a layout’s lines', layoutLineIn('Weekly mowing') === '' && layoutLineIn('Your heading') === '' && layoutLineIn('The easy first step.') === '' && layoutLineIn(null) === '');
}

// ═══ B. the publish check refuses them, with the place each is in ═══
{
  const content = site([page('prices', 'prices', 'Prices and plans'), page('book_a_visit', 'book-a-visit', 'Book a visit')]);
  const v = check(content);
  const starters = v.blockers.filter((b) => / still has (?:a line|\d+ lines) from its layout: /.test(b.message));
  ok('B1: a site holding the Prices and Book a visit pages as they arrived can’t publish', !v.ok && starters.length > 0, JSON.stringify(v.blockers.map((b) => b.field)));
  const by = (f) => starters.find((b) => b.field === f);
  ok('B2: "Everything else" on Prices is named, quoting its line, with its place', by('page:prices.blocks.2') && by('page:prices.blocks.2').message === '“Everything else” on the Prices and plans page still has 4 lines from its layout: “One thing you charge for”, “Another”, “One more” and 1 more. Write your own words there, or delete the lines.' && JSON.stringify(by('page:prices.blocks.2').at) === '{"page":"prices","index":2}', JSON.stringify(starters));
  ok('B3: "About paying" and "What you can book" are named too', /^“About paying” on the Prices and plans page .*“List the ways you take payment\.”/.test(by('page:prices.blocks.3')?.message || '') && /^“What you can book” on the Book a visit page .*“A service”/.test(by('page:book-a-visit.blocks.2')?.message || ''), JSON.stringify(starters));
  ok('B4: no section is named twice: not again as worth a look', !v.warnings.some((w) => starters.some((s) => s.field === w.field)), JSON.stringify(v.warnings.map((w) => w.field)));
  ok('B5: no message has a long dash or a parenthesis outside its quote', starters.every((b) => !/—|\(|\)/.test(b.message.replace(/“[^”]*”/g, ''))));
  // the owner writes their own words over each line: the publish goes
  const fixed = structuredClone(content);
  for (const p of fixed.settings.pages) {
    const real = (b, n) => JSON.parse(JSON.stringify(b, (k, x) => (typeof x === 'string' && layoutLineIn(x) ? `Our own words ${n}` : x)));
    p.blocks = p.blocks.map((b, i) => real(b, i));
  }
  const after = check(fixed);
  ok('B6: with the owner’s own words in their place, nothing about a layout is refused', !after.blockers.some((b) => / still has (?:a line|\d+ lines) from its layout: /.test(b.message)), JSON.stringify(after.blockers));
}

// ═══ C. what stays a warning ═══
{
  const content = site([], [{ type: 'features', title: 'Why us', items: [{ title: 'What makes you great', text: 'Say it in a clear line.' }] }, { type: 'pricing', tiers: [{ name: 'Weekly', price_text: '$—', features: ['Edging'] }] }]);
  const v = check(content);
  ok('C1: a new section’s sample words and a dash price still publish, as item 275 chose', v.ok && v.warnings.some((w) => w.field === 'sample_words') && v.warnings.some((w) => w.field === 'blocks.0') && v.warnings.some((w) => w.field === 'blocks.1'), JSON.stringify({ b: v.blockers, w: v.warnings.map((x) => x.field) }));
  const mixed = site([page('prices', 'prices', 'Prices')], [{ type: 'features', title: 'Why us', items: [{ title: 'What makes you great', text: 'Say it in a clear line.' }] }]);
  const warns = sampleWordWarnings(mixed, { except: new Set(layoutLineBlockers(mixed).map((b) => b.field)) });
  ok('C2: beside a refused page, the count of sections worth a look counts only those left', warns[0].field === 'sample_words' && /^1 section still has sample words/.test(warns[0].message) && warns.length === 2 && warns[1].field === 'blocks.0', JSON.stringify(warns));
}

// ═══ D. where a section sits ═══
{
  const content = site([{ ...page('prices', 'prices', 'Prices'), blocks_src: [0, 1, 4, 5] }], [{ type: 'stats', title: 'In numbers', items: [{ value: '10+', label: 'Years doing this' }] }]);
  const b = layoutLineBlockers(content);
  ok('D1: a made-up number on the home page is refused there, quoted with its label', b[0].field === 'blocks.0' && b[0].message.startsWith('“In numbers” on your home page still has a line from its layout: “10+ Years doing this”.'), JSON.stringify(b[0]));
  ok('D2: a section is opened at the place the editor keeps it (blocks_src)', b.some((x) => x.field === 'page:prices.blocks.4' && x.at.index === 4), JSON.stringify(b.map((x) => x.field)));
  const untitled = layoutLineBlockers(site([{ slug: 'x', title: 'X', blocks: [{ type: 'cards', cards: [{ heading: 'A service', text: 'Real words.' }] }] }]));
  ok('D3: a section with no title is named by its kind', untitled[0].message.startsWith('The cards section on the X page still has a line from its layout: “A service”.'), JSON.stringify(untitled));
  const titled = layoutLineBlockers(site([{ slug: 'x', title: 'X', blocks: [{ type: 'cards', title: 'Your first service', cards: [] }] }]));
  ok('D4: a section whose title is itself a starter line is named by its kind', titled[0].message.startsWith('The cards section on the X page'), JSON.stringify(titled));
}

// ═══ E. every ready-made page arrives holding lines the owner writes over ═══
{
  const left = listReadyPages().filter((p) => layoutLineBlockers(site([{ slug: 'x', title: p.name, blocks: p.blocks }])).length === 0).map((p) => p.key);
  ok('E1: each ready-made page, as it arrives, is refused until its lines are the owner’s, but the reviews page', left.every((k) => ['reviews'].includes(k)), JSON.stringify(left));
}

console.log(`\n════ LAYOUT LINES 575: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
