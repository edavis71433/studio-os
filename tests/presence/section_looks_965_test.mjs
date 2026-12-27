// ── Shared sections that looked unfinished, in all eight designs (builder items 965 to 967, 959) ──
//   deno run --allow-read --allow-env tests/presence/section_looks_965_test.mjs
// The live check of Dec 22 found sections whose look each design had given to its services only.
// This draws one page of them in every design with the real renderer, and reads what each word
// gets as CSS settles it (style_cascade.mjs). What only a browser can say, whether a figure fits
// on one line and whether the keyboard reaches a strip, is in tests/e2e/looks-and-dates-dec-22.spec.ts.
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { composeBlocks } from '../../supabase/functions/presence/lib/serializer.ts';
import { TEMPLATES, fixture } from './full_fixture.mjs';
import { parseHtml, elementsIn, sheetsOf, cascade, contrastOf, hexOf, textOf } from './style_cascade.mjs';
import { FILE_ID } from '../../scripts/thumbnails/samples.ts';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ref = (id) => (id === FILE_ID ? { alt: 'Price list', variants: {}, original: '/files/price-list.pdf' } : { alt: 'A photo', variants: { w400: '/img/a-400.webp', w800: '/img/a-800.webp' }, width: 1600, height: 1200 });

/** A design's home page with these sections on it: { all (its elements), css (what CSS gives them) }. */
const draw = (slug, blocks) => { const c = composeBlocks(blocks, () => null, ref, { reviewsWall: REVIEWS }); return drawn(slug, c.blocks, c.src); };
async function drawn(slug, blocks, blocks_src, view = { width: 1280, height: 900 }, identity = {}) {
  const page = fixture(slug); Object.assign(page.content.identity, identity);
  page.content.settings = { ...(page.content.settings || {}), blocks, blocks_src };
  const files = await renderSnapshot(page, { baseUrl: 'https://shop.example', formEndpoint: 'https://db.example/f' });
  const doc = parseHtml(String(files['index.html'])), all = [...elementsIn(doc)];
  return { all, css: cascade(doc, [...sheetsOf(all.find((e) => e.tag === 'head'), files), ...sheetsOf(all.find((e) => e.tag === 'body'), files)], view) };
}
const REVIEWS = { items: ['Tidy and fairly priced.', 'They explained everything.', 'Fixed in an hour.'].map((body, i) => ({ author: `Guest ${i + 1}`, rating: 5, body })), aggregate: { count: 128, average: 4.9 } };
const inside = (el, cls) => { for (let e = el; e; e = e.parent) if (e.classes.has(cls)) return true; return false; };
const pick = (page, box, cls) => page.all.find((e) => e.classes.has(cls) && inside(e.parent, box));
/** The face of an element's words: what the design's own rules say, not what it inherits. */
const face = (page, el) => ['font-family', 'font-weight', 'letter-spacing'].map((p) => page.css.computedRaw(el, p) ?? '').join(' | ');
const colour = (page, el) => hexOf(page.css.colourOf(el));
/** A size in ems of the words around it: em as written, rem against the design's own base. */
const ems = (page, el) => { const v = page.css.computedRaw(el, 'font-size') ?? '1em', m = /^([\d.]+)(r?em)$/.exec(v.trim()); return m ? Number(m[1]) : NaN; };

// ═══ 965: a package and a team member wear the look the design gives its services ═══
const TIERS = [{ name: 'Standard', price_text: '$129', features: ['Everything in Basic', 'One repair'] }, { name: 'Complete', price_text: 'From $1,250 a year', features: ['A year of check-ups'] }];
const TEAM = [{ name: 'Maya Torres', role: 'Owner', bio: 'Started the shop in 2009.' }, { name: 'Sam Lee', role: 'Lead technician' }];
const FEATURES = [{ title: 'Fair prices', text: 'You approve the price first.' }];
for (const slug of TEMPLATES) {
  const page = await draw(slug, [{ type: 'features', title: 'Why us', items: FEATURES }, { type: 'pricing', title: 'Packages', tiers: TIERS }, { type: 'team', title: 'The team', members: TEAM }]);
  const service = pick(page, 'svc', 'nm'), words = page.all.find((e) => e.tag === 'li' && inside(e, 'price-tier'));
  for (const [what, box] of [['package', 'price-tier'], ['team member', 'team-card']]) {
    const nm = pick(page, box, 'nm');
    ok(`[${slug}] a ${what}’s name has the face and colour of a service’s name`, face(page, nm) === face(page, service) && colour(page, nm) === colour(page, service), `${face(page, nm)} ${colour(page, nm)} against ${face(page, service)} ${colour(page, service)}`);
    ok(`[${slug}] and is larger than the words under it, in step with the section’s own text size`, ems(page, nm) > 1 && /em$/.test(page.css.computedRaw(nm, 'font-size')) && !/rem$/.test(page.css.computedRaw(nm, 'font-size')), page.css.computedRaw(nm, 'font-size') ?? 'nothing says');
  }
  const price = pick(page, 'price-tier', 'pr'), name = pick(page, 'price-tier', 'nm');
  ok(`[${slug}] a package’s price is a step larger than its name, in a colour of its own`, ems(page, price) >= ems(page, name) * 1.2 && colour(page, price) !== colour(page, words), `${ems(page, price)}em against ${ems(page, name)}em, ${colour(page, price)} against ${colour(page, words)}`);
  ok(`[${slug}] and a long one may take two lines`, !/nowrap/.test(page.css.computedRaw(price, 'white-space') ?? ''));
  const role = pick(page, 'team-card', 'pr'), bio = pick(page, 'team-card', 'ds'), who = pick(page, 'team-card', 'nm');
  ok(`[${slug}] a team member’s role is smaller than the name, in the price’s colour`, ems(page, role) < 1 && colour(page, role) === colour(page, price) && colour(page, role) !== colour(page, who), `${ems(page, role)}em ${colour(page, role)}`);
  ok(`[${slug}] and the words about them are the quiet ones a service’s are`, colour(page, bio) === colour(page, pick(page, 'svc', 'ds')) && ems(page, bio) < 1);
  for (const [what, el] of [['price', price], ['role', role], ['name', who]]) { const on = page.css.behind(el).colour, r = contrastOf(page.css.colourOf(el), on); ok(`[${slug}] the ${what} reads (4.5 to 1 or better)`, r >= 4.5, `${r.toFixed(2)} to 1`); }
}
// On a bold band every card gets a faint fill of its own; Editorial's are bare lines elsewhere, so their words met the fill's edge.
for (const slug of TEMPLATES) for (const background of ['accent', 'dark']) {
  const page = await draw(slug, [{ type: 'pricing', title: 'Packages', tiers: TIERS, look: { background } }]), card = page.all.find((e) => e.classes.has('price-tier'));
  const side = page.css.computedRaw(card, 'padding-inline') ?? page.css.computedRaw(card, 'padding') ?? '', px = side.trim().split(/\s+/).map(parseFloat);
  ok(`[${slug}] a package on the ${background} band keeps its words off the edge of its box`, (px[1] ?? px[0]) >= 16, side);
}
// ═══ 965: the Download button says the word once ═══
{
  const label = async (label) => { const page = await draw('business-classic', [{ type: 'download', title: 'Our price list', file_id: FILE_ID, label }]); const a = page.all.find((e) => e.classes.has('dl')); return [textOf(a).trim(), a.attrs['aria-label']]; };
  for (const [typed, reads] of [['Download the price list', 'Download the price list'], ['download our menu', 'download our menu'], ['Care guide (PDF)', 'Download Care guide (PDF)'], ['', 'Download Price list']]) {
    const [shown, said] = await label(typed);
    ok(`a Download labelled “${typed}” reads “${reads}”, and is read out the same`, shown === reads && said === reads, `${shown} / ${said}`);
  }
}

// ═══ 966: a set of figures carries how wide its widest one is, so its cards can shrink it (the browser test measures it) ═══
for (const [figures, says] of [[['1,200+', '15 yrs', '4.9★'], '--fig:3.9'], [['98%', '4.9★'], '--fig:2.8'], [['Over 10 years of care'], '--fig:3.1'], [['1,200+', 'hello@averylongname.example'], null]]) {
  const page = await draw('atelier', [{ type: 'stats', title: 'In numbers', items: figures.map((value) => ({ value, label: 'So far' })) }]), set = page.all.find((e) => e.classes.has('stats'));
  ok(`${figures.join(', ')}: ${says ? `the set is measured (${says})` : 'a word no card could hold keeps the rule that it may break'}`, set.classes.has('stats-fit') === !!says && (set.attrs.style ?? null) === says, set.attrs.style ?? 'no measure');
}

// ═══ 967: what people agree to, and the choices they tick, read as typed ═══
// Three designs write a field's name in wide capitals, and a sentence beside a tick box is a label too.
const FORM = { type: 'form', title: 'Apply', fields: [
  { key: 'name', label: 'Your name', type: 'text' }, { key: 'when', label: 'Best time', type: 'checkbox', choices: ['Any time'] },
  { key: 'how', label: 'How to reach you', type: 'radio', choices: ['By phone'] }, { key: 'ok', label: 'I agree to be contacted about my application.', type: 'consent', required: true }] };
for (const slug of TEMPLATES) {
  const page = await draw(slug, [{ type: 'newsletter', title: 'Stay in the loop', collect: true, text: 'Once a month.', button: 'Sign up' }]);
  // a form section arrives ready made (its fields live in Forms), so it is put in as the publish leaves it
  const forms = await drawn(slug, [FORM]);
  const labels = [...page.all, ...forms.all].filter((e) => e.tag === 'label' && [...elementsIn(e)].some((x) => /^(checkbox|radio)$/.test(x.attrs.type || '')));
  const said = labels.map((e) => ({ words: textOf(e).trim(), css: page.all.includes(e) ? page.css : forms.css, e }));
  const loud = said.filter(({ css, e }) => /uppercase/.test(css.computedRaw(e, 'text-transform') ?? '') || !/^(normal|0(em|px)?)?$/.test((css.computedRaw(e, 'letter-spacing') ?? '').trim()));
  ok(`[${slug}] an agreement and a choice read as sentences, never in capitals`, said.length === 4 && !loud.length, `${said.length} found; ${loud.map((l) => l.words).join(' / ')}`);
  const small = said.filter(({ css, e }) => !(parseFloat(css.computedRaw(e, 'font-size') ?? '1') >= .9));
  ok(`[${slug}] and are a size to read`, !small.length, small.map((l) => `${l.words}: ${l.css.computedRaw(l.e, 'font-size')}`).join(' / '));
}

// ═══ 959: a strip that scrolls sideways takes the keyboard and has a name (Safari gives neither by itself) ═══
const PHOTOS = [1, 2, 3, 4, 5, 6].map((n) => `10000000-0000-4000-8000-00000000000${n}`);
for (const [what, block, cls, name] of [
  ['photos as a film strip', { type: 'gallery', title: 'Recent work', variant: 'filmstrip', image_ids: PHOTOS }, 'gallery', 'Recent work'],
  ['a film strip with no title', { type: 'gallery', variant: 'filmstrip', image_ids: PHOTOS }, 'gallery', 'Gallery'],
  ['a film strip whose photos open larger', { type: 'gallery', title: 'Recent work', variant: 'filmstrip', zoom: true, image_ids: PHOTOS }, 'gallery', 'Recent work'],
  ['reviews as a strip', { type: 'reviews_wall', title: 'What customers say', variant: 'strip', max: 6 }, 'rw-strip', 'What customers say'],
  ['photos in a grid', { type: 'gallery', title: 'Recent work', image_ids: PHOTOS }, 'gallery', null],
  ['photos as masonry', { type: 'gallery', title: 'Recent work', variant: 'masonry', image_ids: PHOTOS }, 'gallery', null],
  ['reviews in a grid', { type: 'reviews_wall', title: 'What customers say', max: 6 }, 'rw-grid', null]]) {
  const a = (await draw('atelier', [block])).all.find((e) => e.classes.has(cls)).attrs;
  ok(name ? `${what}: a tab stop named “${name}”` : `${what}: nothing scrolls, so no tab stop`, name ? a.tabindex === '0' && a.role === 'group' && a['aria-label'] === name : !('tabindex' in a) && !('role' in a), JSON.stringify(a));
}
// The number in a trade's same-day sentence is a link in the middle of other words.
for (const slug of TEMPLATES) {
  const page = await drawn(slug, [], undefined, { width: 1280, height: 900 }, { emergency_line: 'Burst pipe? Call (818) 555-0199, day or night' });
  const link = page.all.find((e) => e.tag === 'a' && inside(e, 'em-line')), line = ['text-decoration', 'text-decoration-line'].map((p) => page.css.computedRaw(link, p)).find(Boolean) ?? 'underline';
  ok(`[${slug}] the number in the same-day sentence is underlined, not told by its colour alone`, textOf(link) === '(818) 555-0199' && /underline/.test(line), line);
}

// ═══ The rule of 966 in a table: a price or a word in a cell stays whole; only an address may wrap, where it is written to ═══
{
  const table = (headers, rows) => ({ type: 'table', title: 'Prices', headers, rows }), box = (page) => page.all.find((e) => e.classes.has('table-wrap')).attrs;
  const two = await draw('atelier', [table(['Who', 'Email'], [['Reservations & events', 'reservations@golden-lantern.example'], ['Phone', '(818) 555-0199']])]);
  const cells = two.all.filter((e) => e.tag === 'td' && inside(e, 'table-wrap')), long = cells.find((e) => textOf(e).includes('@'));
  ok('a table’s cells say what was typed', cells.map(textOf).join('|') === 'Reservations & events|reservations@golden-lantern.example|Phone|(818) 555-0199', cells.map(textOf).join('|'));
  ok('a long address may wrap after an @, a dot or a dash, and nothing shorter is touched', long.nodes.map((n) => (typeof n === 'string' ? n : `<${n.tag}>`)).join('') === 'reservations@<wbr>golden-<wbr>lantern.<wbr>example' && cells.filter((e) => e !== long).every((e) => !e.children.length), long.nodes.map((n) => (typeof n === 'string' ? n : `<${n.tag}>`)).join(''));
  ok('a table of two columns has no tab stop: it fits', !('tabindex' in box(two)), JSON.stringify(box(two)));
  const four = box(await draw('atelier', [table(['Service', 'Small', 'Medium', 'Large'], [['Wash', '$120', '$180', '$240']])]));
  ok('a wider one, which may scroll, has a tab stop and a name', four.tabindex === '0' && four.role === 'group' && four['aria-label'] === 'Prices', JSON.stringify(four));
}

const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
