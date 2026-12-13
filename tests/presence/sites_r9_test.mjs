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

unpin();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
