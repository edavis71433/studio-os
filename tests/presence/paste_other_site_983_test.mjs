// A section copied on one client's site and pasted on another's (builder item 983, Dec 22 2026).
//   deno run --allow-read --allow-env --allow-net tests/presence/paste_other_site_983_test.mjs
// The copy sits in the browser tab, so it is still there when the next client's editor opens in that tab. A form brought
// the first client's "Send its alerts to" address and thank-you link with it, and one shop's messages were emailed to
// another shop. Drives the editor's own Copy and Paste in one pretend tab, then the real server: the pasted form takes a
// message, and the email is read. Made-up names and addresses only. Last, what Undo takes back after a paste (item 993).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock();   // a section with a last day is still showing on every day this runs

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail ? ` (${detail})` : ''); } };
const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];

const A = '98300000-0000-4000-8000-00000000000a', B = '98300000-0000-4000-8000-00000000000b';
const db = installFakePostgrest();
const fake = globalThis.fetch, emails = [];
Deno.env.set('RESEND_KEY', 'test-resend-key');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};
const P = '../../supabase/functions/presence';
const { formsForCopy } = await import(`${P}/lib/site_layout.ts`);
const { mediaIdsIn } = await import(`${P}/lib/dam.ts`);
const { validateBlocks, REALIZED_BLOCK_TYPES } = await import(`${P}/lib/site_blocks.ts`);
const { handleFormSubmit } = await import(`${P}/routes/commercial.ts`);
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ── the editor's own functions, one browser tab, two sites ──
const FILES = { core: Deno.readTextFileSync(new URL('../../presence-core.js', import.meta.url)), edit: Deno.readTextFileSync(new URL('../../presence-edit.js', import.meta.url)) };
const has = (file, name) => new RegExp(`^(?:async )?function ${name}\\(`, 'm').test(FILES[file]);
const source = (file, name) => {
  const src = FILES[file], at = src.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (at < 0) throw new Error(`no ${name} in ${file}`);
  const one = src.slice(at, src.indexOf('\n', at));
  return /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : src.slice(at, src.indexOf('\n}', at) + 2);
};
const constant = (file, name) => { const m = FILES[file].match(new RegExp(`^const ${name} = .*$`, 'm')); if (!m) throw new Error(`no const ${name} in ${file}`); return m[0]; };
const PARTS = [
  constant('core', 'MEDIA_FILL_TYPES'), constant('core', 'BK_CARDS'), constant('core', 'ownPathOf'), constant('edit', 'DC_CLIP_KEY'),
  source('core', 'dcPagesArr'), source('core', 'hbStandardPages'), source('core', 'seoList'),
  ...['uniqueBlockId', 'blockIdsInUse', 'ffSlug', 'ffUniqueId', 'clItemById', 'dcClipGet', 'dcClipSet', 'dcCopyBlock', 'dcCutBlock', 'dcPasteAt'].map((n) => source('edit', n)),
  ...['dcFromOtherSite', 'ffOwnIds'].filter((n) => has('edit', n)).map((n) => source('edit', n)),
].join('\n');
const newTab = () => { const kept = new Map(); return { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, kept }; };
/** The editor, open on one site in a tab: its sections and what it said, saved and opened. */
function editor(tab, site, o = {}) {
  const did = { said: [], undo: 0, saves: 0, opened: [], asked: [] };
  const S = { site: { id: site }, media: o.media || [], faqs: o.faqs || [], posts: o.posts || [], unread: o.unread || {}, settings: { blocks: o.home || o.work || [], pages: o.pages || [], outside_tools: o.tools, health_practice: o.health } };
  const ctx = {
    S, sessionStorage: tab, VOCAB: { path: '/services/', label: 'Services' }, BLOCK_DEFS: [{ type: 'form', name: 'Form' }], CL_ITEMS: o.library || null,
    toast: (words, bad) => { did.said.push(words); if (bad) did.bad = true; }, toastAction: (words, label, fn) => { did.said.push(words); did.button = label; did.press = fn; }, dcUndo: () => { did.undo++; },
    saveBlocks: () => { did.saves++; }, eeEditBlock: (i) => { did.opened.push(i); }, lockStop: () => false, hbMoreSections: () => '',
    ...Object.fromEntries(['dcSoloEnd', 'dcCanvasSlot', 'dcCaptureScroll', 'dcComposeSrcMap', 'dcShiftIndex', 'renderBlocksCard', 'dcCanvasAdded', 'dcCanvasEl', 'dcCanvasDrop', 'dcStepCut', 'undoBlockName'].map((n) => [n, () => {}])),
  };
  const run = new Function(...Object.keys(ctx), 'WORK', 'PAGE', `let BLOCKS_WORK = WORK, DC_PAGE = PAGE, BLOCK_FOCUS = null, DC_FOCUS_BI = null;\n${PARTS}\nreturn { copy: dcCopyBlock, cut: dcCutBlock, paste: dcPasteAt, keep: dcClipSet, list: () => BLOCKS_WORK };`)(...Object.values(ctx), structuredClone(o.work || []), o.page || '');
  return { ...run, did, get last() { return run.list()[run.list().length - 1]; }, get said() { return did.said[did.said.length - 1] || ''; } };
}
/** Copied on the first client's site, pasted at the end of the second's, in the same tab. */
const carry = (block, o = {}) => { const tab = newTab(); editor(tab, A, { work: [block] }).copy(0); const e = editor(tab, o.to || B, o); e.did.said.length = 0; e.paste(null); return e; };
/** The same, for a copy made before this change: the section alone, with no word of its site. */
const carryOld = (block, o = {}) => { const tab = newTab(); tab.setItem('dds-section-clip', JSON.stringify(block)); const e = editor(tab, o.to || B, o); e.paste(null); return e; };

const FORM = { type: 'form', id: 'quote', title: 'Ask for a quote', kind: 'quote', notify: ['front@first-shop.example', 'owner@first-shop.example'], redirect_url: 'https://first-shop.example/thanks', confirmation_text: 'Thank you.', submit_label: 'Send',
  fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] };
const BLOCKS = { type: 'stack', items: [{ kind: 'heading', text: 'Write to us' }, { kind: 'form', form: FORM }] };
const { notify: _n, redirect_url: _r, ...PLAIN } = FORM;
const ALERTS = '“Send its alerts to” address', THANKS = 'thank-you link';

// ═══ 1 · a form ═══
{
  const e = carry(FORM);
  ok('983: a form pasted on another client’s site leaves the alert addresses and the thank-you link behind', ...same(e.last, PLAIN));
  ok('983: and says so, both by the name the editor gives them', e.said.includes('another site') && e.said.includes(ALERTS) && e.said.includes(THANKS), e.said);
  ok('983: it is saved at once, as any pasted section', e.did.saves === 1 && e.did.opened.length === 0);
  ok('983: the message has an Undo that works', e.did.button === 'Undo' && (e.did.press && e.did.press(), e.did.undo === 1));
  ok('983: only what it had is named', (({ said }) => said.includes(ALERTS) && !said.includes(THANKS))(carry({ ...PLAIN, notify: FORM.notify })) && (({ said }) => !said.includes(ALERTS) && said.includes(THANKS))(carry({ ...PLAIN, redirect_url: FORM.redirect_url })));
  ok('983: an empty list of addresses is no address', !carry({ ...PLAIN, notify: [] }).said.includes(ALERTS));
  const own = carry(FORM, { to: A });
  ok('983: on the site it was copied on, it keeps both, with no message', JSON.stringify(own.last) === JSON.stringify(FORM) && own.did.said.length === 0 && own.did.saves === 1, JSON.stringify([own.last, own.said]));
  const inside = carry(BLOCKS);
  ok('983: a form inside a Blocks section too', ...same(inside.last, { ...BLOCKS, items: [BLOCKS.items[0], { kind: 'form', form: PLAIN }] }));
  ok('983: said the same', inside.said.includes(ALERTS) && inside.said.includes(THANKS), inside.said);
  ok('983: by the same rule as the server’s own copies', JSON.stringify([e.last, inside.last]) === JSON.stringify([formsForCopy(FORM), formsForCopy(BLOCKS)]));

  // cut, not copied; and Load the latest, which puts an unsaved section on the clipboard
  const tab = newTab(), first = editor(tab, A, { work: [FORM] }); first.cut(0);
  const second = editor(tab, B); second.paste(null);
  ok('983: cut on one and pasted on the other is the same', ...same([first.list(), second.last], [[], PLAIN]));
  const tab2 = newTab(); editor(tab2, A).keep(FORM);
  const third = editor(tab2, B), fourth = editor(tab2, A); third.paste(null); fourth.paste(null);
  ok('983: and so is one that Load the latest kept', ...same([third.last, fourth.last], [PLAIN, FORM]));

  // a copy made before this went live has no site's number with it
  const old = carryOld(FORM), oldOwn = carryOld(FORM, { to: A });
  ok('983: a copy that doesn’t say its site is taken as another site’s', ...same([old.last, oldOwn.last], [PLAIN, PLAIN]));
  ok('983: and says it was, without claiming to know', old.said.includes('as if from another site') && old.said.includes(ALERTS) && old.said.includes(THANKS), old.said);
}

// ═══ 2 · from Copy to the email ═══
{
  const pasted = carry(FORM).last;
  db.reset({
    presence_sites: [{ id: B, client_id: null, custom_domain: 'second-shop.example' }],
    presence_settings: [{ site_id: B, blocks: [pasted], pages: [] }],
    presence_identity: [{ site_id: B, business_name: 'Second Shop', email: 'front@second-shop.example' }],
  });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_id: 'quote', form_kind: 'quote', source_page: '/', _hp: '', name: 'Sam', email: 'sam@customer.example', details: 'A fence, please.' })) fd.append(k, v);
  const r = await handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${B}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), B, visitorCors());
  const end = performance.now() + 3000; while (!emails.some((m) => /^New /.test(String(m.subject || ''))) && performance.now() < end) await new Promise((done) => setTimeout(done, 10));
  await new Promise((done) => setTimeout(done, 60));
  const to = emails.filter((m) => /^New /.test(String(m.subject || ''))).map((m) => m.to);
  ok('983: a message on the second shop’s site is emailed to the second shop', r.status === 200 && JSON.stringify(to) === JSON.stringify(['front@second-shop.example']), `${r.status} ${JSON.stringify(to)}`);
  ok('983: and nothing in any email names the first shop', !JSON.stringify(emails).includes('first-shop'));
}

// ═══ 3 · photos and files: they are in the first site's library only ═══
const id = (n) => `99999999-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;
{
  const gallery = { type: 'gallery', title: 'Our work', image_ids: [id(1), id(2)], captions: ['The Lee kitchen', ''], zoom: true };
  const g = carry(gallery);
  ok('983: a gallery comes without its photos, and without the words under them', ...same(g.last, { ...gallery, image_ids: [], captions: [] }));
  ok('983: it says how many', g.said.includes('2 photos'), g.said);
  ok('983: its card opens to pick this site’s own; saved empty, the section would only vanish', g.did.saves === 0 && JSON.stringify(g.did.opened) === '[0]');
  ok('983: a logo’s link goes with its logo', ...same(carry({ type: 'partners', image_ids: [id(1), id(2)], links: ['https://badge.example/first-shop', ''] }).last, { type: 'partners', image_ids: [], links: [] }));
  const dl = carry({ type: 'download', title: 'Price list', file_id: id(3), label: 'Our prices' });
  ok('983: words that describe a photo stay with it, seen or only read out loud', ...same([
    { type: 'image', title: 'The shop', image_id: id(1), alt: 'Mrs Lee at her door', caption: 'The Lee kitchen', decorative: true, size: 's' }, { type: 'before_after', items: [{ before_id: id(1), after_id: id(2), caption: 'The Lee kitchen' }] },
    { type: 'carousel', slides: [{ image_id: id(1), caption: 'The Lee kitchen' }] }, { type: 'stack', items: [{ kind: 'image', image_id: id(1), alt: 'Mrs Lee at her door', width: 's' }] },
  ].map((b) => carry(b).last), [{ type: 'image', title: 'The shop', size: 's' }, { type: 'before_after', items: [{}] }, { type: 'carousel', slides: [{}] }, { type: 'stack', items: [{ kind: 'image', width: 's' }] }]));
  ok('983: a video’s own words stay: only its picture went', ...same(carry({ type: 'video', url: 'https://videos.example/v/1', caption: 'How we bake', poster_id: id(1) }).last, { type: 'video', url: 'https://videos.example/v/1', caption: 'How we bake' }));
  ok('983: a download comes without its file, and its card opens', ...same([dl.last, dl.did.saves, dl.did.opened], [{ type: 'download', title: 'Price list', label: 'Our prices' }, 0, [0]]));
  ok('983: said as a file', dl.said.includes('its file') && !dl.said.includes('photo'), dl.said);
  const one = carry({ type: 'image_text', body: 'We bake daily.', image_id: id(1), side: 'left' });
  ok('983: a photo beside words: the words come, saved at once', ...same([one.last, one.did.saves, one.did.opened], [{ type: 'image_text', body: 'We bake daily.', side: 'left' }, 1, []]));
  ok('983: one photo is one', one.said.includes('its photo') && !one.said.includes('photos'), one.said);
  const own = carry(gallery, { to: A });
  ok('983: on its own site a gallery keeps every photo', JSON.stringify(own.last) === JSON.stringify(gallery) && own.did.saves === 1 && own.did.said.length === 0);
  // a copy from before this, pasted back on the site it came from: what this site has, it keeps
  const back = carryOld(gallery, { to: A, media: [{ id: id(1) }, { id: id(2) }] });
  ok('983: a photo this site has stays, whatever the copy says', ...same([back.last, back.did.saves], [gallery, 1]));

  // every kind of section that can hold a photo or a file, by the server's own rule for finding them
  const HOLD = {
    team: { members: [{ name: 'Ana', media_id: id(1) }] }, gallery: { image_ids: [id(1)] }, before_after: { items: [{ before_id: id(1), after_id: id(2), caption: 'Kitchen' }] },
    video: { url: 'https://videos.example/v/1', poster_id: id(1) }, partners: { image_ids: [id(1)] }, map: { address: '1 Sample Way', image_media_id: id(1) }, image: { image_id: id(1), caption: 'Front' },
    image_text: { body: 'Hi', image_id: id(1) }, tabs: { tabs: [{ label: 'One', body: 'Hi', image_id: id(1) }] }, carousel: { slides: [{ image_id: id(1), caption: 'One' }] },
    columns: { id: 'columns', columns: [{ body: 'Hi', image_id: id(1) }, { body: '', block: { type: 'team', members: [{ name: 'Ana', media_id: id(2) }] } }] }, cards: { id: 'cards', cards: [{ heading: 'One', image_id: id(1) }] },
    download: { file_id: id(1) }, freeform: { id: 'freeform', aspect: 'banner', elements: [{ id: 'e1', kind: 'image', x: 0, y: 0, w: 50, h: 50, z: 1, image: { image_id: id(1) } }, { id: 'e2', kind: 'text', x: 50, y: 0, w: 50, h: 50, z: 2, text: { body: 'Hi' } }] },
    stack: { items: [{ kind: 'text', body: 'Hi' }, { kind: 'image', image_id: id(1) }, { kind: 'video', url: 'https://videos.example/v/1', poster_id: id(2) }, { kind: 'map', address: '1 Sample Way', image_id: id(3) }] },
    cta: { text: 'Call us today.', look: { background: 'photo', photo_id: id(1), veil: 'dark' } },
  };
  // the list above is whole: a kind of section whose stored shape names an id is in it
  const types = Deno.readTextFileSync(new URL('../../supabase/functions/presence/lib/site_blocks.ts', import.meta.url));
  const body = types.slice(types.indexOf('function validateBlocksTracked'), types.indexOf('if (block) {\n', types.indexOf('function validateBlocksTracked')));
  const naming = body.split(/\n      case '/).slice(1).filter((c) => /\buid\(/.test(c)).map((c) => c.slice(0, c.indexOf("'")));
  ok('983: every kind of section that stores a photo or a file is checked here', naming.length >= 14 && naming.every((t) => HOLD[t]) && REALIZED_BLOCK_TYPES.includes('stack'), JSON.stringify(naming.filter((t) => !HOLD[t])));
  for (const [type, body2] of Object.entries(HOLD)) {
    const block = { type, title: 'A title', ...body2 }, e = carry(block);
    const left = [...mediaIdsIn(e.last)], kept = validateBlocks([e.last]);
    ok(`983: ${type}: no photo or file of the first site comes along`, mediaIdsIn(block).size > 0 && left.length === 0, JSON.stringify(left));
    ok(`983: ${type}: it is said, and the section is either saved whole or its card opens`, /photo|file/.test(e.said) && (e.did.saves === 1 ? kept.length === 1 : e.did.opened.length === 1), `${e.said} saves ${e.did.saves} opened ${e.did.opened.length} kept ${kept.length}`);
  }
}

// ═══ 4 · a section placed with Link ═══
{
  const link = { type: 'linked', ref: id(7) };
  const e = carry(link, { work: [PLAIN] });
  ok('983: a linked section isn’t pasted on another site, where it would show nothing', ...same([e.list(), e.did.saves], [[PLAIN], 0]));
  ok('983: and says why, and what to press instead', /linked/i.test(e.said) && e.said.includes('Make independent') && e.did.bad === true, e.said);
  ok('983: on its own site it is pasted as before', ...same((({ last, did }) => [last, did.saves, did.said.length])(carry(link, { to: A })), [link, 1, 0]));
  ok('983: so is an older copy of one this site’s own list has', ...same(carryOld(link, { to: A, library: [{ id: id(7), name: 'Our promise' }] }).last, link));
}

// ═══ 5 · links to a page or a form the other site hasn't got ═══
{
  const goes = (url, o) => carry({ type: 'cta', text: 'Come and see us.', button: 'See more', url }, o);
  const nowhere = (e, u) => e.said.includes(u);
  ok('983: a link to a page this site hasn’t got is said, by its address', nowhere(goes('/spring-menu/'), '/spring-menu/'), goes('/spring-menu/').said);
  ok('983: the button stays, so the page can still be made', goes('/spring-menu/').last.url === '/spring-menu/');
  ok('983: one that is here isn’t: a page of its own, or one every site has', !nowhere(goes('/spring-menu/', { pages: [{ slug: 'spring-menu', title: 'Spring menu', blocks: [] }] }), '/spring-menu/') && ['/', '/contact/', '/about/', '/services/', '/privacy/'].every((u) => !/nowhere/.test(goes(u).said)));
  ok('983: a part of a page that isn’t here is said too', nowhere(goes('/spring-menu/#drinks'), '/spring-menu/#drinks') && !/nowhere/.test(goes('/contact/#map').said));
  ok('983: the FAQ and Updates pages count once they are on the live site', nowhere(goes('/faq/'), '/faq/') && !nowhere(goes('/faq/', { faqs: [{ id: 'q1' }] }), '/faq/') && nowhere(goes('/updates/'), '/updates/') && !nowhere(goes('/updates/', { posts: [{ status: 'published' }] }), '/updates/'));
  ok('1085: questions or updates that couldn’t be read aren’t “none”, so nothing is said of a link to their page', !nowhere(goes('/faq/', { unread: { faqs: true } }), '/faq/') && !nowhere(goes('/updates/', { unread: { posts: true } }), '/updates/'));
  ok('983: a button that opens a form this site hasn’t got', nowhere(goes('#form-quote'), '#form-quote') && !nowhere(goes('#form-quote', { work: [PLAIN] }), '#form-quote') && !nowhere(goes('#form-quote', { pages: [{ slug: 'ask', blocks: [BLOCKS] }] }), '#form-quote'));
  ok('983: one that comes along with its form is fine', !nowhere(carry({ type: 'stack', items: [{ kind: 'button', buttons: [{ label: 'Ask us', url: '#form-quote' }] }, BLOCKS.items[1]] }), '#form-quote'));
  const deep = carry({ type: 'columns', id: 'columns', columns: [{ body: 'See [our menu](/spring-menu/) or [write](/contact/).' }, { body: 'Hi', button: { label: 'Events', url: '/events/' } }] });
  ok('983: links in written words, and at any depth', nowhere(deep, '/spring-menu/') && nowhere(deep, '/events/') && !nowhere(deep, '/contact/'), deep.said);
  ok('983: the same address is said once', (carry({ type: 'buttons', buttons: [{ label: 'One', url: '/events/' }, { label: 'Two', url: '/events/' }] }).said.match(/\/events\//g) || []).length === 1);
  ok('983: a price “/month” is words, not a link', !/nowhere/.test(carry({ type: 'pricing', tiers: [{ name: 'Basic', price_text: '/month', features: [] }] }).said));
  const still = (e) => /and its links: they still go where they did there/.test(e.said);
  ok('983: a link out, a phone number and an email stay, and it says they are the other client’s', ['https://book.example/first-shop', 'tel:+15555550100', 'mailto:front@first-shop.example'].every((u) => still(goes(u)) && goes(u).last.url === u) && !still(goes('/contact/')));
  ok('983: so do a booking link, a list’s sign-up, a profile and a way there', [{ type: 'appointment', url: 'https://book.example/first-shop' }, { type: 'newsletter', url: 'https://lists.example/first-shop' }, { type: 'social', links: [{ network: 'instagram', url: 'https://instagram.example/first-shop' }] }, { type: 'map', address: '1 Sample Way', directions_url: 'https://maps.example/first-shop' }, { type: 'gallery', image_ids: [], follow: 'https://instagram.example/first-shop' }, { type: 'richtext', body: 'See [our list](https://lists.example/first-shop).' }].every((b) => still(carry(b))));
  ok('983: on its own site nothing is said', goes('/spring-menu/', { to: A }).did.said.length === 0);
}

// ═══ 6 · booking services, and outside tools ═══
{
  const cards = { type: 'cards', id: 'cards_bookable', title: 'What you can book', cards: [{ heading: 'Leak repair', text: '1 hour · $95' }] };
  const e = carry(cards);
  ok('983: “What you can book” comes as plain cards, so no booking service here changes them', ...same(e.last, { ...cards, id: 'cards' }));
  ok('983: and says whose services they are', /services and prices/.test(e.said), e.said);
  ok('983: with cards on the page already, it gets a name of its own', carry(cards, { work: [{ type: 'cards', id: 'cards', cards: [] }] }).last.id === 'cards_cards');
  ok('983: on its own site it keeps its name, which the booking services know it by', carry(cards, { to: A }).last.id === 'cards_bookable' && carry({ ...cards, id: 'cards_2' }).last.id === 'cards_2');

  const health = carry(cards, { health: true, work: [PLAIN] });   // item 555: that site never shows these cards, so they would sit in the page unseen
  ok('983: a health practice’s site never shows them, so there they aren’t pasted, and it says so', ...same([health.list(), health.did.saves, /health practice/.test(health.said)], [[PLAIN], 0, true]));

  const tool = { type: 'tool', title: 'Book a table', name: 'Table Finder', url: 'https://tables.example/first-shop', intro: 'Tonight?', height: 'l' };
  const t = carry(tool);
  ok('983: an outside tool this site’s studio hasn’t named isn’t kept: it would draw nothing', ...same([t.last, t.did.saves, t.did.opened], [{ type: 'tool', title: 'Book a table', intro: 'Tonight?', height: 'l' }, 0, [0]]));
  ok('983: and is said', /outside tool/.test(t.said), t.said);
  const named = carry(tool, { tools: [{ id: 't1', name: 'Table Finder', url: tool.url }] });
  ok('983: one named here too is kept', ...same([named.last, named.did.saves], [tool, 1]));
}

// ═══ 7 · nothing else changes ═══
{
  const text = { type: 'richtext', title: 'Our story', body: 'We plant gardens.', look: { background: 'tinted' }, show_until: '2027-01-05' };
  const e = carry(text);
  ok('983: words, look and dates come as they are', ...same(e.last, text));
  ok('983: and the message is short', e.said === 'Pasted from another site. Check its words.', e.said);
  const line = carry({ type: 'divider', style: 'line', size: 'medium' });
  ok('983: a line has nothing to check, so nothing is said', line.did.said.length === 0 && line.did.saves === 1);
  ok('983: the copy’s own mark is never saved in the page', ![carry(FORM), carry(FORM, { to: A }), carry(text), carryOld(text)].some((x) => /_site/.test(JSON.stringify(x.list()))));
  const none = editor(newTab(), B); none.paste(null);
  ok('983: nothing copied yet is said as before', none.said === 'Nothing copied yet' && none.did.saves === 0);
}

// ═══ 8 · words typed just before (builder item 993) ═══
// Typed words wait up to a second for their save, and a step for Undo is cut when the next change starts. Paste and Cut cut
// none, so the words typed just before went with them, and the message named the section typed in. The editor's own Undo.
{
  const whole = (name) => { const m = FILES.core.match(new RegExp(`^const ${name} = [\\s\\S]*?\\n};`, 'm')); if (!m) throw new Error(`no const ${name}`); return m[0]; };
  const STEPS = [...['undoSectionsRec', 'undoSectionsSame', 'dcStepBase', 'dcStepPending', 'undoSays'].map((n) => constant('core', n)), whole('blockHeading'), whole('undoBlockName'),
    ...['histSnap', 'dcStepCut', 'dcDiffWord', 'dcHistoryRecord', 'dcHistoryCommit', 'blocksDirty', 'dcApplyHistory', 'dcUndo'].map((n) => source('core', n))].join('\n');
  const open = (tab, site, work) => {
    const did = { said: [] }, nothing = () => {};
    const ctx = {
      S: { site: { id: site }, media: [], faqs: [], posts: [], unread: {}, settings: { blocks: work, pages: [] } }, sessionStorage: tab, VOCAB: { path: '/services/', label: 'Services' }, CL_ITEMS: null, BLOCK_DEFS: [{ type: 'form', name: 'Form' }, { type: 'richtext', name: 'Text' }],
      toast: (words) => { did.said.push(words); }, toastAction: (words, _label, press) => { did.said.push(words); did.press = press; }, eeEditBlock: nothing, lockStop: () => false, hbMoreSections: () => '', undoOnItsPage: () => false, $: () => null,
      ...Object.fromEntries(['dcSoloEnd', 'dcCanvasSlot', 'dcCaptureScroll', 'dcComposeSrcMap', 'dcShiftIndex', 'renderBlocksCard', 'dcCanvasAdded', 'dcCanvasEl', 'dcCanvasDrop', 'updateUndoButtons'].map((n) => [n, nothing])),
    };
    const run = new Function(...Object.keys(ctx), 'WORK', `let BLOCKS_WORK = WORK, DC_PAGE = '', BLOCK_FOCUS = null, DC_FOCUS_BI = null, BLOCKS_SAVE_T = null;
      let DC_UNDO = [], DC_REDO = [], DC_HIST_LAST = JSON.stringify(WORK), DC_HIST_SILENT = false, DC_STEP_BASE = null, DC_STEP_WORD = null, DC_SAVES_LANDED = 0;
      const saveBlocks = async () => { dcHistoryRecord(); DC_SAVES_LANDED++; dcHistoryCommit(); return true; };
      ${PARTS}\n${STEPS}
      return { type: (i, words) => { BLOCKS_WORK[i] = { ...BLOCKS_WORK[i], ...words }; }, copy: dcCopyBlock, cut: dcCutBlock, paste: dcPasteAt, undo: dcUndo, list: () => BLOCKS_WORK };`)(...Object.values(ctx), structuredClone(work));
    return { ...run, did, get said() { return did.said[did.said.length - 1] || ''; } };
  };
  const press = async (fn) => { fn(); await new Promise((done) => setTimeout(done, 0)); };
  const STORY = { type: 'richtext', id: 'story', title: 'Our story', body: 'We plant gardens.' }, HOURS = { type: 'richtext', id: 'hours', title: 'Opening hours', body: 'Nine to five.' };
  const typed = { ...STORY, body: 'We plant gardens, big and small.' };

  const tab = newTab(); open(tab, A, [FORM]).copy(0);
  const e = open(tab, B, [STORY]);
  e.type(0, { body: typed.body }); e.paste(null);
  ok('993: words typed, then a paste at once: both are on the page', ...same(e.list(), [typed, PLAIN]));
  await press(e.did.press);
  ok('993: Undo on the paste’s message takes the paste alone, and the words stay', ...same(e.list(), [typed]));
  ok('993: and it names what it took back', e.said === 'Undone: pasting “Ask for a quote”.', e.said);
  await press(e.undo);
  ok('993: the words are the step before it', ...same([e.list(), e.said], [[STORY], 'Undone: the change to “Our story”.']));

  const c = open(newTab(), A, [STORY, HOURS]);
  c.type(0, { body: typed.body }); c.cut(1);
  ok('993: the same for Cut', ...same(c.list(), [typed]));
  await press(c.undo);
  ok('993: Undo puts back what was cut, and the words stay', ...same([c.list(), c.said], [[typed, HOURS], 'Undone: cutting “Opening hours”.']));

  const plain = open(tab, B, [STORY]); plain.paste(null); await press(plain.undo);
  ok('993: with nothing typed before it, a paste is one step, by the same name', ...same([plain.list(), plain.said], [[STORY], 'Undone: pasting “Ask for a quote”.']));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
