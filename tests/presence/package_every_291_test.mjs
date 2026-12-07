// ── Sales item 291 (Nov 30 test): a package paid each month or year ────────────────
//   deno run --allow-read --allow-env tests/presence/package_every_291_test.mjs
// A package could only be "one time", so a monthly care plan read "one time" to the client. Each
// package now says one time, a month or a year. A monthly or yearly one follows the total: it is
// never a line, so the total, the parts, the deal's value and the invoices stay the one-time
// price, and the accepted lines keep it beside them (meta.recurring). The server (lib) and the
// client's page (proposal-page.js) are driven with the same pages and must agree. Made-up names.
import { normalizePage, choiceLines, choiceRecurring, lineItemsFor, choiceTotals, fromPrice, fromCents, defaultChoice } from '../../supabase/functions/presence/lib/proposal_page.ts';
import { splitLineItems, packLineItems, normalizeRecurring } from '../../supabase/functions/presence/lib/sales_lifecycle.ts';
import { renderDocument } from '../../supabase/functions/presence/lib/documents.ts';
import { proposalPdf } from '../../supabase/functions/presence/lib/doc_pdf.ts';
await import('../../proposal-page.js');
const PP = globalThis.ProposalPage;

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
const brand = { name: 'Brightline Studio', accent: '#22306B', accentDark: '#151d45' };
const raw = (packages, lines = [{ label: 'Set-up', qty: 1, unit_cents: 50000 }]) => ({ v: 1, design: 'photo', cover: { eyebrow: '', title: 'A plan for Blue Finch Café', sub: '', photo_id: '' }, sections: [{ id: 's1', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] }], price: { lines, packages, addons: [] } });
const PAGE = normalizePage(raw([
  { id: 'p1', name: 'Website', cents: 240000, starts: true },
  { id: 'p2', name: 'Monthly care', cents: 15000, every: 'month' },
  { id: 'p3', name: 'Yearly hosting', cents: 120000, every: 'year' },
  { id: 'p4', name: 'Odd', cents: 1000, every: 'fortnight' },
]));
ok('the page reads', PAGE.ok, JSON.stringify(PAGE));
const page = PAGE.page;
eq('each package keeps how often it is paid; anything else is one time', page.price.packages.map((p) => p.every), ['once', 'month', 'year', 'once']);

// ═══ a monthly package follows the total, never a line of it ═══
const monthly = { package: 'p2', addons: [] }, once = { package: 'p1', addons: [] };
eq('a one-time package is a line, as before', choiceLines(page, once).map((l) => l.label), ['Set-up', 'Website']);
eq('a monthly one is not', choiceLines(page, monthly).map((l) => l.label), ['Set-up']);
eq('…it is what follows', choiceRecurring(page, monthly), { label: 'Monthly care', cents: 15000, every: 'month' });
eq('a one-time choice has nothing following', choiceRecurring(page, once), null);
{
  const li = lineItemsFor(page, monthly, packLineItems([], { discount: { mode: 'percent', value: 10 } }));
  const back = splitLineItems(li.line_items);
  eq('the accepted lines: the one-time lines, and the monthly price kept beside them', [back.items.map((i) => i.label), back.meta.recurring], [['Set-up'], { label: 'Monthly care', cents: 15000, every: 'month' }]);
  ok('…with the stored discount kept', back.meta.discount?.value === 10);
  eq('the total, the parts and the deal’s value are the one-time price: $500 less 10%', choiceTotals(page, monthly, back.meta).total_cents, 45000);
  const again = splitLineItems(lineItemsFor(page, once, li.line_items).line_items);
  ok('choosing a one-time package again drops what followed', !('recurring' in again.meta), JSON.stringify(again.meta));
}
eq('a kept recurring price is only ever a month or a year, in whole cents', [normalizeRecurring({ label: 'x', cents: 100, every: 'week' }), normalizeRecurring({ label: 'x', cents: -1, every: 'month' }), normalizeRecurring({ label: 'Care', cents: 15000.7, every: 'year' })], [null, null, { label: 'Care', cents: 15000, every: 'year' }]);

// ═══ the cover's From ═══
eq('mixed: the cheapest one-time package (Odd, $10 with the $500 set-up)', fromPrice(page, {}), { cents: 51000, every: 'once' });
const allMonthly = normalizePage(raw([{ id: 'p1', name: 'Basic care', cents: 9900, every: 'month' }, { id: 'p2', name: 'Full care', cents: 19900, every: 'month' }], [])).page;
eq('every package monthly: the cheapest, a month', fromPrice(allMonthly, {}), { cents: 9900, every: 'month' });
eq('…and the number alone is that same total', fromCents(page, {}), 51000);

// ═══ the client's page agrees with the server ═══
for (const [n, c] of [['one time', once], ['monthly', monthly], ['yearly', { package: 'p3', addons: [] }]]) {
  eq(`the page adds up a ${n} choice as the server does`, PP.choiceLines(page, c), choiceLines(page, c));
  eq(`…and names what follows the same (${n})`, PP.choiceRecurring(page, c), choiceRecurring(page, c));
}
eq('the cover: From with its period', [PP.fromWords(page, {}), PP.fromWords(allMonthly, {})], ['From $510', 'From $99 a month']);
eq('Accept says the total, then what follows', [PP.acceptWords(page, once, 290000), PP.acceptWords(page, monthly, 50000), PP.acceptWords(allMonthly, { package: 'p1', addons: [] }, 0)], ['$2,900', '$500, then $150 a month', '$99 a month']);
{
  const html = PP.render({ page, line_items: lineItemsFor(page, monthly, []).line_items, status: 'sent' }, { studio: 'Brightline Studio', locked: true });
  ok('each package says how often: one time, a month, a year', /<b>\$2,400<\/b><span>one time<\/span>/.test(html) && /<b>\$150<\/b><span>a month<\/span>/.test(html) && /<b>\$1,200<\/b><span>a year<\/span>/.test(html));
  const card = PP.cardInner(page, {}, monthly, {});
  ok('the project card: the total, then the monthly price under it', /Then \$150 a month for Monthly care\./.test(card) && /data-pp-total>\$500</.test(card), card.slice(0, 300));
  const edit = PP.render({ page, line_items: [], status: 'draft' }, { edit: true });
  ok('the editor offers one time, a month or a year on each package, the chosen one selected', /<select class="pp-every" data-act="every" data-pkg="1"[^>]*>.*<option value="month" selected>a month<\/option>/.test(edit));
}

// ═══ the printable and the PDF say it too ═══
{
  const p = { title: 'A plan for Blue Finch Café', line_items: lineItemsFor(page, monthly, []).line_items, currency: 'usd', status: 'sent' };
  const doc = renderDocument('proposal', p, brand, null);
  ok('the printable: Then, Monthly care, $150 a month, under the total', /Then: Monthly care/.test(doc) && /\$150(\.00)? a month/.test(doc));
  const pdf = new TextDecoder().decode(proposalPdf(p, brand, null));
  ok('the PDF too', pdf.includes('Then: Monthly care') && / a month/.test(pdf));
}
// sales item 317: a monthly-only pick is a choice; nothing to pay now means no parts of $0
{
  const card = PP.cardInner(allMonthly, {}, { package: 'p1', addons: [] }, {});
  ok('a monthly-only pick leads the card, with its price a month, and no Nothing chosen yet', /Basic care/.test(card) && /\$99 a month/.test(card) && !/Nothing chosen yet/.test(card) && !/data-pp-recur/.test(card), card.slice(0, 240));
  ok('nothing to pay now: no parts of $0', PP.partsFor({ schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] }, 0) === null && Array.isArray(PP.partsFor({ schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] }, 1000)));
}
eq('a page saved before this reads as one time', normalizePage(raw([{ id: 'p1', name: 'Website', cents: 240000 }])).page.price.packages[0].every, 'once');
eq('…and its starting choice is unchanged', defaultChoice(page), { package: 'p1', addons: [] });

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
