// ── Builder item 643: no line in the publish review ends in two full stops ──
// Dec 7 live check: two of Greenway's starter-line refusals read “List the ways you take
// payment.”. and “Say how much notice you need.”. because the sentence put its own stop after a
// quoted line that already ended with one. A quoted line that ends with a stop, a question mark or
// an exclamation mark now keeps it inside the quote, with none after; other lines keep the stop
// after the quote, as before. The same holds for the owner's own words the review quotes at the
// end of a sentence: the emergency line and the booking button's words. Pure. The business is
// invented.
//   deno run --allow-read --allow-env --allow-net tests/presence/review_stops_643_test.mjs
import { layoutLineBlockers } from '../../supabase/functions/presence/lib/sample_words_check.ts';
import { listReadyPages } from '../../supabase/functions/presence/lib/page_layouts.ts';
import { describeChanges } from '../../supabase/functions/presence/lib/diff.ts';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const page = (key, slug, title) => { const p = listReadyPages().find((x) => x.key === key); return { slug, title, blocks: structuredClone(p.blocks) }; };
const site = (pages) => ({ settings: { industry: 'landscaper', blocks: [], pages } });
const DOUBLED = /[.!?]”\./;

// ═══ A. a layout's starter line, quoted in the refusal ═══
{
  const b = layoutLineBlockers(site([page('prices', 'prices', 'Prices and plans'), page('book_a_visit', 'book-a-visit', 'Book a visit')]));
  const by = (f) => b.find((x) => x.field === f)?.message || '';
  ok('A1: "About paying" keeps the line’s own stop inside the quote, with none after it',
    by('page:prices.blocks.3').endsWith('still has 2 lines from its layout: “List the ways you take payment.” and “Say when prices were last set, or how you quote.” Write your own words there, or delete the lines.'), by('page:prices.blocks.3'));
  ok('A2: a line with no stop of its own still gets one after the quote',
    by('page:prices.blocks.1').endsWith('still has a line from its layout: “What is included”. Write your own words there, or delete the line.'), by('page:prices.blocks.1'));
  const all = listReadyPages().flatMap((p) => layoutLineBlockers(site([{ slug: 'x', title: p.name, blocks: p.blocks }])).map((x) => x.message));
  ok('A3: no refusal on any ready-made page ends a quoted line with two stops', all.length > 0 && !all.some((m) => DOUBLED.test(m)), JSON.stringify(all.filter((m) => DOUBLED.test(m))));
  ok('A4: every refusal still reads as whole sentences, ending with one full stop', all.every((m) => /[^.]\.$/.test(m)), JSON.stringify(all.filter((m) => !/[^.]\.$/.test(m))));
}

// ═══ B. the owner's own words, quoted in What changes ═══
{
  const base = { identity: { business_name: 'Copper Line Plumbing', emergency_line: '', booking_label: '' }, locations: [], offerings: [], faqs: [], testimonials: [], posts: [], redirects: [], settings: {} };
  const said = (identity) => describeChanges({ ...base, identity: { ...base.identity, ...identity } }, base).changes.map((c) => c.sentence);
  ok('B1: an emergency line that ends with a stop is quoted with no second one',
    said({ emergency_line: 'Burst pipe? Call us any time.' }).includes('Your emergency line beside Open now reads “Burst pipe? Call us any time.”'), JSON.stringify(said({ emergency_line: 'Burst pipe? Call us any time.' })));
  ok('B2: one with no stop of its own gets one after the quote, as before',
    said({ emergency_line: 'Call day or night' }).includes('Your emergency line beside Open now reads “Call day or night”.'));
  ok('B3: booking words ending in an exclamation mark keep it, with no stop after',
    said({ booking_label: 'Book now!' }).includes('Your booking button says “Book now!”'), JSON.stringify(said({ booking_label: 'Book now!' })));
  ok('B4: booking words with no stop of their own get one after the quote',
    said({ booking_label: 'Book a free call' }).includes('Your booking button says “Book a free call”.'));
  ok('B5: no sentence about them ends a quote with two stops',
    ![...said({ emergency_line: 'Call us any time.' }), ...said({ booking_label: 'Ready?' })].some((s) => DOUBLED.test(s)));
}

console.log(`\n════ REVIEW STOPS 643: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
