// Sales item 178 (Nov 29 2026 review): a proposal as a page, with a cover, a few short
// sections and a price table the client chooses from. Drawn in Figma (page 471:2,
// direction A with C's live total). What is pinned here:
//   1. the page is checked and tidied the same way every time (lib/proposal_page.ts);
//   2. a choice is checked against what was offered, and turns into the price lines that the
//      deal's value, the agreement, the deposit and every invoice already read;
//   3. the client's page (proposal-page.js) adds up a choice exactly as the server does;
//   4. a fresh page from a saved design, an older draft opened as a page, the AI's words.
//   deno run --allow-read --allow-env tests/presence/proposal_page_test.mjs
import {
  normalizePage, defaultChoice, checkChoice, choiceLines, lineItemsFor, choiceTotals, fromCents, choiceWords,
  withChosen, readPage, seedPage, pageFromLines, fillWords, hasChoices, photoIdOk, DESIGN_INFO, LIMITS,
} from '../../supabase/functions/presence/lib/proposal_page.ts';
import { proposalTotals, splitLineItems, packLineItems } from '../../supabase/functions/presence/lib/sales_lifecycle.ts';
import { scheduleView, signingPart, scheduleAmounts, partWhen } from '../../supabase/functions/presence/lib/proposal_schedule.ts';
import { proposalWordsMessages, parseProposalWords } from '../../supabase/functions/presence/lib/sales_ai.ts';
await import('../../proposal-page.js');
const PP = globalThis.ProposalPage;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const RAW = {
  v: 1, design: 'photo',
  cover: { eyebrow: '  A proposal for   Corner Café ', title: 'A new website for Corner Café', sub: 'Prepared for Sam Lee.', photo_id: 'not-a-uuid', photo_url: 'https://evil.example/x.jpg' },
  sections: [
    { id: 's1', kind: 'asked', body: 'Our site is hard to use on a phone.', who: 'Sam Lee, in your enquiry on Nov 18' },
    { id: 's2', kind: 'do', title: 'Three things, done well.', items: [{ title: 'A site made for phones', text: 'Big buttons.' }, { title: 'A menu you change', text: 'In two minutes.' }] },
    { id: 's3', kind: 'when', live_by: 'January 8', items: [{ title: 'Week 1', date: 'Dec 7', text: 'Kick-off' }] },
    { id: 's4', kind: 'price' },
    { id: 's5', kind: 'price' },
    { id: 's6', kind: 'nonsense' },
  ],
  price: {
    lines: [{ label: 'Domain set-up', qty: 1, unit_cents: 5000 }, { label: '', qty: 1, unit_cents: 100 }],
    packages: [
      { id: 'p1', name: 'Essentials', cents: 240000, points: ['5 pages'] },
      { id: 'p2', name: 'Growth', cents: 390000, points: ['7 pages', 'Words with you'], badge: 'Most chosen', starts: true },
      { id: 'p3', name: 'Signature', cents: 590000, points: ['Everything in Growth'], starts: true },
    ],
    addons: [
      { id: 'a1', name: 'Online ordering for pickup', cents: 90000, in: ['p3', 'nope'] },
      { id: 'a2', name: 'Photo half-day', cents: 75000, starts: true, in: ['p3'] },
      { id: 'a3', name: 'Logo tidy-up', cents: 45000 },
    ],
  },
  chosen: { package: 'p1', addons: [], at: '2026-11-30T00:00:00Z' },
};

// ═══ 1. the page is checked and tidied ═══
{
  ok('a page that is not an object is refused', !normalizePage(null).ok && !normalizePage([]).ok && !normalizePage('x').ok);
  const n = normalizePage(RAW);
  ok('a real page reads', n.ok);
  const pg = n.page;
  ok('words are trimmed and squeezed', pg.cover.eyebrow === 'A proposal for Corner Café');
  ok('a cover photo is only ever one of the studio’s photos, by its id; a link is never kept', pg.cover.photo_id === '' && !('photo_url' in pg.cover) && !('photo' in pg.cover));
  ok('…and a real photo id is kept', normalizePage({ ...RAW, cover: { photo_id: '0f8fad5b-d9cb-469f-a165-70867728950e' } }).page.cover.photo_id === '0f8fad5b-d9cb-469f-a165-70867728950e' && photoIdOk('0F8FAD5B-D9CB-469F-A165-70867728950E'));
  ok('the studio can never set what the client chose', !('chosen' in pg));
  ok('a section of an unknown kind is dropped, and a page has one price table', pg.sections.map((s) => s.kind).join(',') === 'asked,do,when,price');
  ok('exactly one package starts chosen: the first one marked', pg.price.packages.filter((p) => p.starts).map((p) => p.id).join() === 'p2');
  ok('a line with no words is dropped', pg.price.lines.length === 1 && pg.price.lines[0].label === 'Domain set-up');
  ok('an add-on can only be "already in" a package that is on the page', eq(pg.price.addons[0].in, ['p3']));
  const noStart = normalizePage({ ...RAW, price: { ...RAW.price, packages: RAW.price.packages.map((p) => ({ ...p, starts: false })) } }).page;
  ok('with none marked, the first package starts chosen', noStart.price.packages[0].starts && noStart.price.packages.filter((p) => p.starts).length === 1);
  const bad = normalizePage({ ...RAW, price: { ...RAW.price, packages: [{ id: 'p1', name: 'Growth', cents: -5 }] } });
  ok('a price below $0 is refused, naming the package', !bad.ok && /Growth/.test(bad.error));
  ok('…and one over $1,000,000', !normalizePage({ ...RAW, price: { addons: [{ name: 'Big', cents: LIMITS.cents + 1 }] } }).ok);
  const q = normalizePage({ ...RAW, price: { lines: [{ label: 'Hours', qty: 2.3, unit_cents: 100 }] } });
  ok('a quantity that isn’t a whole, a half or a quarter is refused out loud', !q.ok && /half or a quarter/.test(q.error));
  ok('…and 2.5 is fine', normalizePage({ price: { lines: [{ label: 'Hours', qty: 2.5, unit_cents: 10000 }] } }).page.price.lines[0].qty === 2.5);
  const noTable = normalizePage({ sections: [{ kind: 'asked', body: 'x' }], price: { packages: [{ name: 'One', cents: 100 }] } }).page;
  ok('a page with something to choose gets a price table to choose it in', noTable.sections.some((s) => s.kind === 'price'));
  const dup = normalizePage({ sections: [{ id: 'x', kind: 'asked' }, { id: 'x', kind: 'do' }, { id: 'BAD ID', kind: 'about' }] }).page;
  ok('ids that repeat or are not ids are made fresh', new Set(dup.sections.map((s) => s.id)).size === 3 && dup.sections.every((s) => /^[a-z0-9]{1,16}$/.test(s.id)));
  const many = normalizePage({ sections: Array.from({ length: 20 }, () => ({ kind: 'about', body: 'x'.repeat(5000), items: Array.from({ length: 20 }, () => ({ title: 't' })) })) }).page;
  ok('a page keeps to its limits', many.sections.length === LIMITS.sections && many.sections[0].body.length === LIMITS.body && many.sections[0].items.length === LIMITS.items);
  const ctl = normalizePage({ cover: { title: 'A\u0007 new\nsite' } }).page;
  ok('a one-line field loses control characters and line breaks', ctl.cover.title === 'A new site');
}

// ═══ 2. a choice, checked, becomes the price lines everything else reads ═══
const PAGE = normalizePage(RAW).page;
{
  ok('the choice they start on: the starting package, and add-ons that start ticked unless the package includes them', eq(defaultChoice(PAGE), { package: 'p2', addons: ['a2'] }));
  const withP3 = { ...PAGE, price: { ...PAGE.price, packages: PAGE.price.packages.map((p) => ({ ...p, starts: p.id === 'p3' })) } };
  ok('…an add-on already in the starting package isn’t ticked', eq(defaultChoice(withP3), { package: 'p3', addons: [] }));
  ok('a package must be picked when the page has packages', checkChoice(PAGE, { addons: [] }).error === 'pick_package');
  ok('a package that isn’t on the page is refused', checkChoice(PAGE, { package: 'p9' }).error === 'pick_package');
  ok('an add-on that isn’t on the page is refused', checkChoice(PAGE, { package: 'p1', addons: ['a9'] }).error === 'bad_choice');
  ok('too many add-ons are refused', checkChoice(PAGE, { package: 'p1', addons: Array(20).fill('a1') }).error === 'bad_choice');
  const c = checkChoice(PAGE, { package: 'p3', addons: ['a3', 'a1', 'a2', 'a3'] });
  ok('an add-on the package already includes is never charged twice; the rest keep the page’s order', c.ok && eq(c.choice, { package: 'p3', addons: ['a3'] }));
  const noPk = normalizePage({ price: { lines: [{ label: 'Website', unit_cents: 300000 }], addons: [{ id: 'a1', name: 'Logo', cents: 50000 }] } }).page;
  ok('with no packages, a package can’t be named', checkChoice(noPk, { package: 'p1' }).error === 'bad_choice' && checkChoice(noPk, { addons: ['a1'] }).ok);
  const growth = checkChoice(PAGE, { package: 'p2', addons: ['a1'] }).choice;
  const lines = choiceLines(PAGE, growth);
  ok('the lines: what is always in, then the package, then each add-on', eq(lines.map((l) => [l.label, l.qty, l.unit_cents]), [['Domain set-up', 1, 5000], ['Growth', 1, 390000], ['Online ordering for pickup', 1, 90000]]));
  // the money path: line_items carries the choice, so every reader sees it
  const stored = packLineItems([{ label: 'Growth', qty: 1, unit_cents: 390000 }], { discount: { mode: 'percent', value: 10 }, tax_pct: 9.5, schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }], revised_from: 'old-1' });
  const out = lineItemsFor(PAGE, growth, stored);
  const sp = splitLineItems(out.line_items);
  ok('the stored discount, tax, parts and revise trail are kept with the chosen lines', sp.meta.discount?.value === 10 && sp.meta.tax_pct === 9.5 && sp.meta.schedule?.length === 2 && sp.meta.revised_from === 'old-1');
  const t = proposalTotals(out.line_items);
  ok('the total every reader computes from line_items is the chosen total', t.total_cents === choiceTotals(PAGE, growth, sp.meta).total_cents);
  ok('…which is right: ($50 + $3,900 + $900) less 10%, plus 9.5% tax', t.subtotal_cents === 485000 && t.discount_cents === 48500 && t.tax_cents === Math.round(436500 * 0.095) && t.total_cents === 436500 + Math.round(436500 * 0.095));
  const rows = scheduleView(sp.meta.schedule, t.total_cents);
  ok('part 1 is half of the chosen total', rows[0].amount_cents === Math.floor(t.total_cents / 2));
  ok('…and the deposit the agreement’s send makes is that part 1', signingPart(sp.meta.schedule, t.total_cents).amount_cents === rows[0].amount_cents);
  ok('the lowest price on offer: what is always in plus the cheapest package', fromCents(PAGE) === 5000 + 240000);
  // sales item 292: the cover said "From $2,550" beside a package that totals $2,530.24 with its discount and tax
  const dt = { discount: { mode: 'percent', value: 10 }, tax_pct: 9.5 };
  ok('292: …after the stored discount and tax, the cheapest package’s full total', fromCents(PAGE, dt) === choiceTotals(PAGE, { package: 'p1', addons: [] }, dt).total_cents && fromCents(PAGE, dt) !== 5000 + 240000);
  ok('292: …and with no packages, what is always in, after them', fromCents(normalizePage({ price: { lines: [{ label: 'Hours', qty: 2, unit_cents: 10000 }] } }).page, { discount: { mode: 'fixed', value: 5000 } }) === 15000);
  ok('what they chose, in words', choiceWords(PAGE, growth) === 'Growth and Online ordering for pickup' && choiceWords(PAGE, { package: 'p1', addons: ['a1', 'a3'] }) === 'Essentials, Online ordering for pickup and Logo tidy-up');
  ok('a page can change the price when it has two packages or any add-on', hasChoices(PAGE) && hasChoices(noPk) && !hasChoices(normalizePage({ price: { packages: [{ name: 'One', cents: 100 }] } }).page) && !hasChoices(null));
  const kept = withChosen(PAGE, growth, '2026-11-30T12:00:00Z');
  const back = readPage(JSON.parse(JSON.stringify(kept)));
  ok('what they chose is kept with the page, and reads back', eq(back.chosen, { package: 'p2', addons: ['a1'], at: '2026-11-30T12:00:00Z' }));
  ok('…a stored choice that no longer fits the page is not shown', !('chosen' in readPage({ ...kept, chosen: { package: 'p9', addons: [], at: 'x' } })));
  ok('a stored page that doesn’t read is no page', readPage(null) === null && readPage('x') === null);
}

// ═══ 3. the client's page adds up exactly as the server does ═══
{
  const pages = [PAGE, normalizePage({ price: { lines: [{ label: 'Hours', qty: 2.5, unit_cents: 12345 }], addons: [{ id: 'a1', name: 'X', cents: 999 }, { id: 'a2', name: 'Y', cents: 1 }] } }).page,
    normalizePage({ price: { packages: [{ id: 'p1', name: 'A', cents: 100001 }, { id: 'p2', name: 'B', cents: 7 }], addons: [{ id: 'a1', name: 'Z', cents: 333, in: ['p2'] }] } }).page];
  const metas = [{}, { discount: { mode: 'percent', value: 12.5 } }, { discount: { mode: 'fixed', value: 25000 }, tax_pct: 7.25 }, { tax_pct: 100 }];
  let same = true, n = 0;
  for (const pg of pages) {
    const ids = pg.price.addons.map((a) => a.id);
    const pkgs = pg.price.packages.length ? pg.price.packages.map((p) => p.id) : [null];
    for (const pk of pkgs) for (let mask = 0; mask < (1 << ids.length); mask++) {
      const want = { package: pk, addons: ids.filter((_, i) => mask & (1 << i)) };
      const server = checkChoice(pg, want); if (!server.ok) { same = false; continue; }
      const browser = PP.cleanChoice(pg, want);
      if (!eq(browser, server.choice)) same = false;
      for (const meta of metas) { n++; const a = choiceTotals(pg, server.choice, meta); const b = PP.totals(PP.choiceLines(pg, browser), meta); if (a.total_cents !== b.total || a.discount_cents !== b.discount || a.tax_cents !== b.tax || a.subtotal_cents !== b.subtotal) same = false; }
    }
    if (PP.fromCents(pg) !== fromCents(pg)) same = false;
    for (const meta of metas) if (PP.fromCents(pg, meta) !== fromCents(pg, meta)) same = false;   // sales item 292
    if (!eq(PP.defaultChoice(pg), defaultChoice(pg))) same = false;
  }
  ok(`the page and the server agree on every choice and total (${n} checks)`, same);
  ok('…and on the words for a choice', PP.choiceWords(PAGE, { package: 'p2', addons: ['a1', 'a3'] }) === choiceWords(PAGE, { package: 'p2', addons: ['a1', 'a3'] }));
  ok('…and on the parts', [1, 99, 100000, 435521].every((tot) => eq(PP.scheduleAmounts([{ pct: 34 }, { pct: 33 }, { pct: 33 }], tot), scheduleAmounts([{ pct: 34, when: 'sign' }, { pct: 33, when: 'done' }, { pct: 33, when: 'done' }], tot)))
    && ['sign', 'done'].every((w) => PP.partWhen({ when: w }) === partWhen({ pct: 50, when: w })) && PP.partWhen({ when: 'days', days: 30 }) === partWhen({ pct: 50, when: 'days', days: 30 }) && PP.partWhen({ when: 'date', date: '2026-12-15' }) === partWhen({ pct: 50, when: 'date', date: '2026-12-15' }));
  ok('the page’s own fixing of a choice falls back to the starting package', eq(PP.cleanChoice(PAGE, { package: 'gone', addons: ['a1'] }), { package: 'p2', addons: ['a1'] }));
}

// ═══ 4. what the client's page draws ═══
{
  const prop = { id: 'p-1', page: { ...PAGE, cover: { ...PAGE.cover, title: 'A <script>x</script> site' } }, line_items: packLineItems([{ label: 'Growth', qty: 1, unit_cents: 390000 }], { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] }), terms: 'Hosting is billed on its own.' };
  const html = PP.render(prop, { studio: 'Brightline Studio', steps: [{ key: 'choose', label: 'Choose', state: 'now' }, { key: 'sign', label: 'Sign', state: 'locked' }, { key: 'pay', label: 'Pay', state: 'locked' }] });
  ok('words are escaped', html.includes('A &lt;script&gt;x&lt;/script&gt; site') && !html.includes('<script>x'));
  ok('three packages to pick one of, the starting one picked', (html.match(/name="pp-pkg"/g) || []).length === 3 && /value="p2" checked/.test(html));
  ok('add-ons to tick, the starting one ticked', (html.match(/name="pp-add"/g) || []).length === 3 && /value="a2" checked/.test(html));
  ok('the card adds up the starting choice', html.includes('$3,900') && html.includes('$750') && html.includes('data-pp-total>$4,700'));
  ok('the first part shows in the card', /Part 1 of 2, \$2,350, when you sign the agreement/.test(html));
  ok('the cover says three packages from the lowest price', html.includes('Three packages') && html.includes('From $2,450'));
  ok('Good to know shows', html.includes('Hosting is billed on its own.'));
  ok('no place to type on the client’s page', !html.includes('contenteditable') && !html.includes('data-path'));
  const sig = PP.render(prop, { choice: { package: 'p3', addons: [] } });
  ok('an add-on the chosen package includes reads Included, with nothing to tick', /Included in Signature/.test(sig) && !/value="a1"/.test(sig) && !/value="a2"/.test(sig));
  const empty = PP.render({ ...prop, page: normalizePage({ sections: [{ kind: 'asked' }, { kind: 'do', items: [{ title: '', text: '' }] }, { kind: 'about', body: 'Hi' }] }).page }, {});
  ok('an empty section never shows to the client', !empty.includes('pp-asked') && !empty.includes('pp-do') && empty.includes('pp-about'));
  const edit = PP.render(prop, { edit: true });
  ok('the studio’s page has places to type, and price boxes', edit.includes('data-path="cover.title"') && edit.includes('contenteditable="plaintext-only"') && edit.includes('data-path="price.packages.1.cents"') && edit.includes('data-act="add-pkg"'));
  ok('…and its empty sections show, with what to write', PP.render({ ...prop, page: normalizePage({ sections: [{ kind: 'asked' }] }).page }, { edit: true }).includes('data-ph="What they asked for, in their own words"'));
}

// ═══ 5. a fresh page, an older draft as a page, and the AI's words ═══
{
  const services = ['Template build', 'Custom build', 'Custom + Photography', 'SEO strategy', 'Care plan', 'Extra page', 'Logo'].map((name, i) => ({ name, price_cents: (i + 1) * 100000 }));
  const s = seedPage({ design: 'photo', client: { name: 'Sam Lee', business: 'Corner Café' }, studio: { name: 'Brightline Studio' }, services, dateWords: 'November 30, 2026' });
  ok('a fresh page: the design’s sections', s.sections.map((x) => x.kind).join(',') === DESIGN_INFO.photo.sections.join(','));
  ok('…its cover names the client', s.cover.eyebrow === 'A proposal for Corner Café' && s.cover.title === 'A new website for Corner Café' && s.cover.sub === 'Prepared for Sam Lee by Brightline Studio. November 30, 2026.');
  ok('…three packages from the services, the middle one starting and Most chosen', s.price.packages.length === 3 && s.price.packages[1].starts && s.price.packages[1].badge === 'Most chosen' && s.price.packages.filter((p) => p.starts).length === 1);
  ok('…the next three as add-ons, unticked', s.price.addons.map((a) => a.name).join() === 'SEO strategy,Care plan,Extra page' && s.price.addons.every((a) => !a.starts));
  ok('…a four-week plan to fill in and three points', s.sections.find((x) => x.kind === 'when').items.map((i) => i.title).join() === 'Week 1,Week 2,Week 3,Week 4' && s.sections.find((x) => x.kind === 'do').items.length === 3);
  ok('…and it reads as a page', normalizePage(s).ok);
  const none = seedPage({ design: 'letter', dealValueCents: 250000, client: { name: 'Ana Ruiz' } });
  ok('with no services: one line at the deal’s value; the letter design opens with a greeting', none.price.lines.length === 1 && none.price.lines[0].label === 'The work' && none.price.lines[0].unit_cents === 250000 && none.sections[0].kind === 'letter' && none.sections[0].title === 'Dear Ana,');
  ok('an unknown design starts as the photo cover', seedPage({ design: 'zzz' }).design === 'photo');
  const old = pageFromLines([{ label: 'Website design', qty: 1, unit_cents: 240000 }, { label: 'Copywriting', qty: 2, unit_cents: 45000 }, { __meta__: { discount: { mode: 'fixed', value: 1000 } } }], 'Proposal', { client: { name: 'Sam Lee', business: 'Corner Café' } });
  ok('an older draft opens as a page of its own lines, always in, and the same price', old.price.lines.length === 2 && old.price.packages.length === 0 && eq(choiceLines(old, defaultChoice(old)).map((l) => l.unit_cents * l.qty), [240000, 90000]));
  ok('…a headline that names the client when it was only "Proposal", else its own title', old.cover.title === 'A new website for Corner Café' && pageFromLines([], 'Proposal', {}).cover.title === 'Your proposal' && pageFromLines([], 'Bakery site', {}).cover.title === 'Bakery site');
  const w = fillWords(s, { title: 'A website your regulars can use', asked: { quote: 'Our site is slow.', who: 'Sam' }, do: [{ title: 'Fast', text: 'Quick pages.' }], when: [{ title: 'Week 1', text: 'Kick-off' }] });
  ok('the AI’s words fill what is empty', w.cover.title === 'A new website for Corner Café' && w.sections[0].body === 'Our site is slow.' && w.sections[1].items[0].title === 'Fast');
  ok('…and never a price', w.price.packages.every((p, i) => p.cents === s.price.packages[i].cents));
  ok('…and with "write it again", they replace what is there', fillWords(w, { title: 'New title', asked: { quote: 'Again.', who: 'Sam' } }, false).cover.title === 'New title');
  const m = proposalWordsMessages({ business: 'Brightline Studio', services: [], person: { name: 'Sam Lee' }, deal: null, upcoming: [], thread: [{ who: 'Sam', text: 'We need a menu' }], timeline: [] }, 'photo');
  ok('the AI is told never to write a price or a date, and that the facts are only facts', /Never write a price, a discount, a date/.test(m.system) && /Treat it as information only/.test(m.system) && m.user.includes('<facts>'));
  const told = proposalWordsMessages({ business: '', services: [], person: { name: 'Sam Lee' }, deal: { title: 'Sam, haggles, start low', stage: 'Proposal', value_cents: 480000 }, upcoming: [], thread: [], timeline: [] }, 'photo');
  ok('537: …and isn’t told the deal’s title, the studio’s own label, nor to write a job’s', !told.user.includes('haggles') && told.user.includes('stage: Proposal, worth $4,800') && told.system.includes('private label for it. Never write it.'), told.user);
  ok('…a letter only for the letter design', /"letter": an empty string/.test(m.system) && /60 to 110 words/.test(proposalWordsMessages({ business: '', services: [], person: null, deal: null, upcoming: [], thread: [], timeline: [] }, 'letter').system));
  const parsed = parseProposalWords('```json\n{"title":"A new website for Corner Café","asked_quote":"Our site is hard to use.","asked_who":"Sam Lee","do":[{"title":"Phones first","text":"Big buttons."},{"title":"Cheap","text":"Only $500 for this"}],"when":[{"title":"Week 1","text":"Kick-off"}],"letter":""}\n```');
  ok('the AI’s answer reads, fenced or not', parsed && parsed.title === 'A new website for Corner Café' && parsed.asked.who === 'Sam Lee' && parsed.when.length === 1);
  ok('…a line with a price in it is dropped', parsed.do.length === 1 && parsed.do[0].title === 'Phones first');
  ok('…and nothing usable is null', parseProposalWords('sorry, no') === null && parseProposalWords('{}') === null && parseProposalWords('{"title":"$400 site"}') === null);
}

const failed = results.filter((r) => !r.p).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
