// ── A copied form is a form of its own (builder item 979) ──
//   deno run --allow-read --allow-env tests/presence/form_numbers_979_test.mjs
// A live form posts its id and nothing else about itself. A page copied with a form inside a Blocks section, the ready-made
// Contact page added twice, a Blocks section pasted, duplicated or put in from the saved ones: the copy's form kept the
// first one's id, so the list of a form's answers mixed both, and a button that opens the form opened the other page's.
// The server's copies, and the editor's own functions on pretend pages. Made-up words only.
import { duplicatePageInSettings } from '../../supabase/functions/presence/lib/page_ops.ts';
import { landSavedPage } from '../../supabase/functions/presence/lib/saved_pages.ts';
import { validateBlocks } from '../../supabase/functions/presence/lib/site_blocks.ts';

let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];

const form = (id = 'contact') => ({ type: 'form', id, title: 'Contact us', submit_label: 'Send', fields: [{ key: 'name', label: 'Your name', type: 'text' }] });
const blocks = (id = 'contact', url = '#form-contact') => ({ type: 'stack', items: [{ kind: 'heading', text: 'Write to us' }, { kind: 'button', buttons: [{ label: 'Ask us', url }] }, { kind: 'text', body: `Or [ask here](${url}).` }, { kind: 'form', form: form(id) }] });
/** Every form's id in a list of sections, then every link that opens a form. */
const ids = (list) => (list || []).flatMap((b) => [b?.type === 'form' ? b.id : null, ...(b?.items || []).map((it) => it?.form?.id)]).filter(Boolean);
const opens = (list) => [...new Set([...JSON.stringify(list || []).matchAll(/#form-([a-z0-9_]+)/g)].map((m) => m[1]))];
/** A button and a line of text that open a form on another website, whose address ends like one of ours. */
const AWAY = 'https://other.example/ask#form-contact', away = () => ({ type: 'stack', items: [{ kind: 'button', buttons: [{ label: 'There', url: AWAY }] }, { kind: 'text', body: `Or [there](${AWAY}).` }] });
const kept = (list) => (JSON.stringify(list || []).match(/https:\/\/other\.example\/ask#form-[a-z0-9_]+/g) || []).every((u) => u === AWAY);
/** A form's number as long as one may be, and one letter less. */
const LONG = ['a_form_with_a_name_of_forty_letters_long', 'a_form_with_a_name_of_almost_forty_lett'];

// ═══ 1 · a page copied whole, by the server ═══
{
  const page = (slug, ...list) => ({ slug, title: 'Ask', blocks: list }), copyOf = (settings, slug) => { const r = duplicatePageInSettings(settings, slug); return r.pages.find((p) => p.slug === r.slug).blocks; };
  const home = [blocks('quote', '#form-quote')], ask = page('ask', { type: 'cta', text: 'Come and see us.', button: 'Write to us', url: '#form-contact' }, blocks());
  const got = copyOf({ blocks: home, pages: [ask] }, 'ask');
  ok('979: a form inside Blocks on a copied page has an id of its own', ...same(ids(got), ['contact_2']));
  ok('979: and the copied page’s buttons and links open that one', ...same(opens(got), ['contact_2']));
  ok('979: the page it was copied from keeps its own', ids(ask.blocks)[0] === 'contact' && opens(ask.blocks)[0] === 'contact');
  const twice = copyOf({ blocks: home, pages: [ask, page('ask-copy', ...got)] }, 'ask');
  ok('979: copied again, neither of theirs', ...same([ids(twice), opens(twice)], [['contact_3'], ['contact_3']]));
  ok('979: an id a form inside Blocks has elsewhere is taken too', ...same(ids(copyOf({ blocks: [blocks('contact_2')], pages: [page('ask', form())] }, 'ask')), ['contact_3']));
  ok('979: a button that opens a form of another page still does', ...same(opens(copyOf({ blocks: home, pages: [page('ask', { type: 'cta', text: 'Hi', button: 'A quote', url: '#form-quote' })] }, 'ask')), ['quote']));
  ok('979: Home copied, the same', ...same(((b) => [ids(b), opens(b)])(copyOf({ blocks: home, pages: [] }, '')), [['quote_2'], ['quote_2']]));
  const cards = { type: 'cards', id: 'contact', cards: [{ heading: 'One' }] };
  ok('979: a section of another kind with the form’s name doesn’t take its links', ...same(((b) => [ids(b), opens(b)])(copyOf({ blocks: [], pages: [page('ask', blocks(), cards)] }, 'ask')), [['contact_2'], ['contact_2']]));
  const landed = landSavedPage({ blocks: home, pages: [ask] }, { title: 'Ask', blocks: [blocks()], from_name: '', from_label: '' }, { title: 'Ask', slug: 'ask', map: {}, toName: '' });
  ok('979: a page the studio kept, put on a site: the same', ...same([ids(landed.page.blocks), opens(landed.page.blocks)], [['contact_2'], ['contact_2']]));
  const out = copyOf({ blocks: [], pages: [page('ask', away(), blocks())] }, 'ask');
  ok('979: a link to a form on another website stays as it was, in a button and in the text', kept(out) && out[0].items[0].buttons[0].url === AWAY && ids(out)[0] === 'contact_2' && out[1].items[1].buttons[0].url === '#form-contact_2', JSON.stringify(out));
  const byHand = copyOf({ blocks: [], pages: [page('ask', blocks(), { type: 'embed', html: `<a href='#form-contact'>Ask</a> <a href="#form-contact">Ask</a> <a href='${AWAY}'>There</a>` })] }, 'ask');
  ok('979: a link written by hand opens the copy’s form, in either kind of quotes', byHand[1].html === `<a href='#form-contact_2'>Ask</a> <a href="#form-contact_2">Ask</a> <a href='${AWAY}'>There</a>`, byHand[1].html);
  for (const long of LONG) {   // a save keeps forty letters of a number, so the new one has to fit in them
    const c = validateBlocks(copyOf({ blocks: [], pages: [page('ask', blocks(long, `#form-${long}`))] }, 'ask'));
    ok(`979: a number of ${long.length} letters: after a save the copy still has its own, and its button opens it`, ids(c)[0] !== long && ids(c)[0].length <= 40 && JSON.stringify(opens(c)) === JSON.stringify(ids(c)), JSON.stringify([ids(c), opens(c)]));
  }
}

// ═══ 2 · the editor's copies ═══
const FILE = Deno.readTextFileSync(new URL('../../presence-edit.js', import.meta.url));
const source = (name, must = true) => {
  const at = FILE.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (at < 0) { if (must) throw new Error(`no ${name}`); return ''; }
  const one = FILE.slice(at, FILE.indexOf('\n', at));
  return /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : FILE.slice(at, FILE.indexOf('\n}', at) + 2);
};
const PARTS = [...['uniqueBlockId', 'blockIdsInUse', 'ffSlug', 'ffUniqueId', 'clInsert', 'clItemById', 'dcDuplicate', 'dcPasteAt', 'dcPickAndApplyLayout', 'applyStarterLayout', 'seedStarterIfEmpty', 'dcAddPage', 'renderLinkedChip', 'dcAddLinkedRow'].map((n) => source(n, n !== 'dcAddLinkedRow')), source('ffOwnIds', false)].join('\n');
/** The editor with `work` open: on Home, or on the page named `at` beside `home`. */
const open = (work, { home = [], pages = [], at = '', clip = null, pick = null, starters = [], saved = null } = {}) => {
  // a pretend element: what was put in it, and what a press does
  const el = (_tag, _cls, text) => ({ text, style: {}, kids: [], on: {}, append(...k) { this.kids.push(...k); }, appendChild(k) { this.kids.push(k); }, addEventListener(t, f) { this.on[t] = f; } });
  const S = { site: { id: 's1' }, settings: { blocks: home, pages: [...pages, ...(at ? [{ slug: at, title: at, blocks: work }] : [])], nav: [] } }, nothing = () => {};
  const ctx = {
    S, dcPagesArr: () => S.settings.pages, BLOCK_DEFS: [{ type: 'form', name: 'Form' }, { type: 'stack', name: 'Blocks' }, { type: 'cards', name: 'Feature cards', multi: true }], BLOCK_SINGLETON: new Set(['toc']), LOCK_PAGE_SAY: '', DC_PAGE_RESERVED: new Set(), PG_NAV_MAX: 12, CL_ITEMS: saved, el, icoBtn: () => el(),
    dcClipGet: () => (clip ? { ...clip, _site: 's1' } : null), dcChoosePageLayout: async () => pick, settingsPut: async (body) => { Object.assign(S.settings, body()); return true; }, dcSavePendingEdits: async () => true, askYes: async () => true, lockStop: () => false, lockedForMe: () => false,
    listIsFull: () => false, pgHasCustomNav: () => false, apSlug: (t) => t.toLowerCase(), dcPageTitle: (s) => s, undoBlockName: () => 'a section', BLOCK_SUGGEST: { starters, recommendedStarter: 'a' }, saveBlocks: async () => true, currentBlocks: () => [], dcCanvasEl: () => null,
    ...Object.fromEntries(['toast', 'toastAction', 'renderBlocksCard', 'dcSoloEnd', 'dcStepCut', 'dcCanvasSlot', 'dcCaptureScroll', 'dcComposeSrcMap', 'dcShiftIndex', 'dcCanvasAdded', 'dcFillBookable', 'dcOpenPage', 'dcPagesDone', 'renderPagesBar', 'scheduleChangesRefresh', '$'].map((n) => [n, nothing])),
  };
  const run = new Function(...Object.keys(ctx), 'WORK', `let BLOCKS_WORK = WORK, DC_PAGE = ${JSON.stringify(at)}, BLOCK_FOCUS = null, DC_FOCUS_BI = null, CL_SHOW = false;
    ${PARTS}\nreturn { clInsert, dcDuplicate, dcPasteAt, dcPickAndApplyLayout, applyStarterLayout, seedStarterIfEmpty, dcAddPage, renderLinkedChip, list: () => BLOCKS_WORK };`)(...Object.values(ctx), structuredClone(work));
  /** Press "Make independent" on the linked section at `i`. */
  const independent = (i) => { const card = el(), find = (n) => (n.text === 'Make independent' ? n : n.kids.map(find).find(Boolean)); run.renderLinkedChip(run.list()[i], i, card); find(card).on.click(); };
  return { ...run, S, independent };
};
{
  const CONTACT = { kind: 'ready', name: 'Contact', slug: 'contact-us', blocks: [{ type: 'cta', text: 'Hi', button: 'Write', url: '#form-form_contact' }, form(), blocks('ask', '#form-ask')] };
  const e = open([], { pick: CONTACT }); await e.dcAddPage(); await e.dcAddPage();
  const [one, two] = e.S.settings.pages;
  ok('979: the ready-made Contact page added twice: no form is on both', ...same([ids(one.blocks), ids(two.blocks)], [['form_contact', 'ask'], ['form_contact_2', 'ask_2']]));
  ok('979: and each page’s buttons open its own', ...same([opens(one.blocks), opens(two.blocks)], [['form_contact', 'ask'], ['form_contact_2', 'ask_2']]));

  const HOME = [blocks()], elsewhere = { home: HOME, at: 'ask' };
  const laid = open([], { ...elsewhere, pick: { name: 'Contact', blocks: [form('contact'), blocks()] } }); await laid.dcPickAndApplyLayout();
  ok('979: a layout picked for an empty page', ...same([ids(laid.list()), opens(laid.list())], [['form_contact', 'contact_2'], ['contact_2']]));
  const start = open([], { ...elsewhere, starters: [{ key: 'a', name: 'A', blocks: [blocks()] }] }); await start.seedStarterIfEmpty();
  ok('979: a starter layout', ...same([ids(start.list()), opens(start.list())], [['contact_2'], ['contact_2']]));
  const swap = open([{ type: 'richtext', body: 'Hi' }], elsewhere); await swap.applyStarterLayout({ key: 'a', name: 'A', blocks: [blocks()] });
  ok('979: one that takes the place of what was there', ...same([ids(swap.list()), opens(swap.list())], [['contact_2'], ['contact_2']]));

  const paste = open([], { ...elsewhere, clip: blocks() }); paste.dcPasteAt(null);
  ok('979: a Blocks section pasted on another page', ...same([ids(paste.list()), opens(paste.list())], [['contact_2'], ['contact_2']]));
  const cut = open([], { at: 'ask', clip: blocks() }); cut.dcPasteAt(null);
  ok('979: one that was cut keeps its form’s id, as its live form’s messages come in under it', ...same([ids(cut.list()), opens(cut.list())], [['contact'], ['contact']]));
  const dup = open([blocks()], { pages: [{ slug: 'more', blocks: [blocks('contact_2')] }] }); dup.dcDuplicate(0);
  ok('979: Duplicate, with the next number in use on another page', ...same([ids(dup.list()), opens(dup.list())], [['contact', 'contact_3'], ['contact', 'contact_3']]));
  const dupForm = open([form()], { pages: [{ slug: 'more', blocks: [form('contact_2')] }] }); dupForm.dcDuplicate(0);
  ok('979: a form by itself, the same', ...same(ids(dupForm.list()), ['contact', 'contact_3']));
  const saved = open([], elsewhere); await saved.clInsert(blocks()); await saved.clInsert(form('contact'));
  ok('979: a saved section put on the page', ...same([ids(saved.list()), opens(saved.list())], [['contact_2', 'contact_3'], ['contact_2']]));
  const first = open([], { at: 'ask' }); await first.clInsert(blocks());
  ok('979: with its number free, it keeps it', ...same([ids(first.list()), opens(first.list())], [['contact'], ['contact']]));
  const cards = open([{ type: 'cards', id: 'cards', cards: [] }], {}); cards.dcDuplicate(0);
  ok('979: any other section is copied as before', ...same(cards.list().map((b) => b.id), ['cards', 'cards_2']));

  // a section saved once, placed on Home with Link, and put on another page as a copy
  const LINK = { type: 'linked', ref: 'x1' }, linked = { home: [LINK], at: 'ask', saved: [{ id: 'x1', name: 'Ask us', block: blocks(), used_on: [] }] };
  const copied = open([], linked); await copied.clInsert(blocks());
  ok('979: a saved section that Home has by Link, put in as a copy: the copy’s form has its own', ...same([ids(copied.list()), opens(copied.list())], [['contact_2'], ['contact_2']]));
  const pasted = open([], { ...linked, clip: blocks() }); pasted.dcPasteAt(null);
  ok('979: …and pasted, the same', ...same([ids(pasted.list()), opens(pasted.list())], [['contact_2'], ['contact_2']]));
  const alone = open([{ ...LINK }], { at: 'ask', saved: linked.saved }); alone.independent(0);
  ok('979: "Make independent" on the only link: its form keeps the number its messages come in under', ...same([ids(alone.list()), opens(alone.list())], [['contact'], ['contact']]));
  const oneOfTwo = open([{ ...LINK }], linked); oneOfTwo.independent(0);
  ok('979: "Make independent" while Home has the section by Link too: a number of its own', ...same([ids(oneOfTwo.list()), opens(oneOfTwo.list())], [['contact_2'], ['contact_2']]));

  const far = open([], { ...elsewhere, clip: { ...blocks(), items: [...blocks().items, ...away().items] } }); far.dcPasteAt(null);
  ok('979: pasted with a link to a form on another website: that link stays as it was', kept(far.list()) && ids(far.list())[0] === 'contact_2' && far.list()[0].items[1].buttons[0].url === '#form-contact_2', JSON.stringify(far.list()));
  const hand = open([], { ...elsewhere, clip: { ...blocks(), items: [...blocks().items, { kind: 'text', body: `<a href='#form-contact'>Ask</a>` }] } }); hand.dcPasteAt(null);
  ok('979: …and one written by hand in single quotes opens the copy’s', hand.list()[0].items.at(-1).body === `<a href='#form-contact_2'>Ask</a>`, JSON.stringify(hand.list()[0].items.at(-1)));
  for (const long of LONG) {
    const d = open([blocks(long, `#form-${long}`)]); d.dcDuplicate(0);
    const c = validateBlocks(d.list());
    ok(`979: a number of ${long.length} letters, duplicated here: after a save both still open their own`, ids(c)[0] === long && ids(c)[1] !== long && opens([c[1]])[0] === ids(c)[1], JSON.stringify([ids(c), opens(c)]));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
