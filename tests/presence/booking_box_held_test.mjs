// ── What a service's card holds about booking, while the list of bookings is read again (builder items 908 and 996) ──
// The booking part of an open card is drawn again when its read comes late. Taken away or drawn again while it held a
// change that hadn't saved, it lost what was typed, and closing the card then sent 60 minutes and no price, which went
// live. The editor's own functions, taken out of presence-core.js, on a small made-up page, with the app's answers given
// in the order a slow line gives them. Each case says what was sent and what the card shows.
import { doc, El, type, press, pick } from './mini_dom.mjs';

const read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url)), SRC = read('presence-core.js');
let pass = 0; const failed = [];
const is = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { pass++; console.log('PASS ', name); } else { failed.push(name); console.log('FAIL ', name, '\n   got  ' + g + '\n   want ' + w); } };

/** One top-level function or constant of the editor, as it is written. */
const count = (s, c) => s.split(c).length;
const grab = (name) => {
  const f = SRC.match(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (f) { const at = f.index, line = SRC.slice(at, SRC.indexOf('\n', at)); return /\}\s*(\/\/.*)?$/.test(line) && count(line, '{') === count(line, '}') ? line : SRC.slice(at, SRC.indexOf('\n}', at) + 2); }
  const c = SRC.match(new RegExp(`^(?:const|let) ${name} = .*$`, 'm')); if (!c) throw new Error('presence-core.js has no ' + name); return c[0];
};
const NEEDS = ['el', 'STEPS_OUT', 'asStep', 'stepOut', 'stepQueued', 'CARD_SOON', 'editorAutosave', 'closeEditorSaved', 'dishEditor', 'svcBookHtml', 'svcBook', 'readSvcBook', 'SVC_MINUTES', 'svcPlainPrice', 'bkPriceCents', 'typedCents', 'boxWhy', 'priceRefused', 'svcBookTag', 'fieldRefused',
  'svcBookInto', 'svcBookShow', 'svcBookMark', 'svcBookNote', 'svcBooked', 'svcOpen', 'SVC_AWAY', 'svcHeld'].map(grab).join('\n')
  + SRC.slice(SRC.indexOf('\nconst SAVE_WAITING = '), SRC.indexOf('\nfunction rowGone('));   // what waits, by name (builder item 1171)
const amount = {}; new Function('window', read('amount.js'))(amount);
const tick = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const CUT = { offering_id: 'svc-cut', duration_min: 30, price_cents: 4500, active: true }, COLOR = { offering_id: 'svc-color', duration_min: 90, price_cents: 9000, active: true };

/** The Services page with two services; `book`: what bookings said before. What is asked waits until the test answers it. */
function page(book) {
  doc.body = new El('body'); doc.activeElement = doc.body; const wrap = new El('div'); wrap.id = 'offeringsWrap'; const view = new El('div'); view.id = 'view-offerings'; view.className = 'on'; doc.body.append(wrap, view);
  const held = [], sent = [], said = [], S = { site: { id: 's' }, offerings: [{ id: 'svc-cut', name: 'Haircut', price_text: 'From $40', category: 'Cuts', description: '', is_visible: true }, { id: 'svc-color', name: 'Color', price_text: 'From $90', category: 'Cuts', description: '', is_visible: true }] };
  const env = { S, window: amount, ddsAmount: amount.ddsAmount, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {}, document: { get activeElement() { return doc.activeElement; }, querySelector: (s) => doc.body.querySelector(s), querySelectorAll: (s) => doc.body.querySelectorAll(s), createElement: (t) => new El(t) },
    $: (id) => doc.body.querySelector('#' + id), esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), nice: (e) => e.message, toast: (m, bad) => said.push((bad ? '! ' : '') + m), whisper() {}, unsavedLeft: () => false, rowGone() {}, scheduleChangesRefresh() {}, dcRowWords() {}, armDelete() {}, openPicker() {}, uiIcon: () => '', vocabCap: (s) => s, VOCAB: { one: 'service', many: 'services', label: 'Services', pricePh: '$', takeOff: 'Take off', putBack: 'Put back', catHint: '' },
    svcCardFollows: async () => {}, bkCardsFollow: async () => ({ said: '', failed: false }), bkCardMove: () => null,
    api: (m, route, b) => new Promise((yes, no) => { sent.push({ m, route, b }); held.push({ m, route, b, yes, no }); }),
    renderOfferings: () => { wrap.innerHTML = ''; for (const o of S.offerings) { const h = new El('div'); h.setAttribute('data-offering', o.id); h.innerHTML = '<div class="dish"><span class="dn">x</span></div>'; wrap.append(h); } } };
  const f = new Function('env', `with (env) { let SVC_BOOK, SVC_TICKS = 0, EDITOR_N = 0, WHY_N = 0, SAVES_OUT = 0; ${NEEDS}\n return { dishEditor, readSvcBook, set: (v) => { SVC_BOOK = v; } }; }`)(env);
  env.renderOfferings(); if (book) f.set(new Map(book.map((t) => [t.offering_id, t])));
  const next = (m, r) => { const i = held.findIndex((h) => h.m === m && h.route.includes(r)); if (i < 0) throw new Error(`nothing waits at ${m} ${r}`); return held.splice(i, 1)[0]; };
  const READ = ['GET', '/bookings/types'], SAVE = ['PUT', '/booking'];
  return {
    open: (id) => { const ed = f.dishEditor(S.offerings.find((x) => x.id === id)); doc.body.querySelector(`[data-offering="${id}"]`).append(ed); return ed; },
    services: async () => { f.readSvcBook(); await tick(); },   // Services pressed in the menu: the list of bookings is read again
    comes: async (types) => { next(...READ).yes({ data: { types } }); await tick(); },
    readFails: async () => { next(...READ).no(Object.assign(new Error('No connection just now.'), { status: 0 })); await tick(); },
    saved: async () => { const h = next(...SAVE), id = h.route.split('/')[2]; h.yes({ data: { type: { offering_id: id, duration_min: h.b.duration_min, price_cents: h.b.price_cents ?? null, active: h.b.bookable } } }); await tick(); },
    saveFails: async () => { next(...SAVE).no(Object.assign(new Error('No connection just now.'), { status: 0 })); await tick(); },
    set: async (ed, min) => { pick(ed.querySelector('[data-book-min]'), String(min)); await tick(); },
    done: async (ed) => { press(ed.querySelector('[data-act="save"]')); await tick(); },
    /** Each booking save, in order: whose, how long, at what price. */
    sent: () => sent.filter((s) => s.m === 'PUT').map((s) => [s.route.split('/')[2], s.b.bookable, s.b.duration_min, s.b.price_cents ?? null]),
    /** The price the last save named, or that it named none: then the server keeps the one it has. */
    priceNamed: () => { const b = sent.filter((s) => s.m === 'PUT').at(-1).b; return 'price_cents' in b ? b.price_cents : 'not named'; },
    /** What the first open card says about booking: ticked, minutes, price. */
    card: () => { const ed = doc.body.querySelector('.editor'), b = ed && ed.querySelector('.svc-book'); return !ed ? 'closed' : !b ? 'no booking part' : b.matches('.wait') ? 'waiting' : [b.querySelector('[data-book]').checked, +b.querySelector('[data-book-min]').value, (b.querySelector('[data-book-price]') || {}).value ?? null]; },
  };
}

{ // the change didn't save, and the next read fails too
  const p = page([CUT]), ed = p.open('svc-cut');
  await p.set(ed, 45); await p.saveFails(); await p.services(); await p.readFails();
  is('a change that didn’t save stays on the card when bookings can’t be read either', p.card(), [true, 45, '45']);
  await p.done(ed); await p.saved();
  is('…and Done sends it as it was typed, never 60 minutes and no price', p.sent(), [['svc-cut', true, 45, 4500], ['svc-cut', true, 45, 4500]]);
}
{ // the change didn't save, and the next read works
  const p = page([CUT]), ed = p.open('svc-cut');
  await p.set(ed, 45); await p.saveFails(); await p.services(); await p.comes([CUT]);
  is('…and when they can: what was typed isn’t drawn over with what was there before', p.card(), [true, 45, '45']);
  await p.done(ed); await p.saved();
  is('…Done sends it, and closes the card', [p.sent().at(-1), p.sent().length, p.card()], [['svc-cut', true, 45, 4500], 2, 'closed']);
}
{ // the change is still on its way when the read comes, with the old length
  const p = page([CUT]), ed = p.open('svc-cut');
  await p.set(ed, 45); await p.services(); await p.comes([CUT]);
  is('a change still being saved stays when an older answer comes', p.card(), [true, 45, '45']);
  await p.done(ed); is('…Done waits for that save', p.card(), [true, 45, '45']);
  await p.saved(); is('…and closes when it took: one save, not two', [p.sent(), p.card()], [[['svc-cut', true, 45, 4500]], 'closed']);
}
{ // nothing waits: the card follows the read
  const p = page([CUT]), ed = p.open('svc-cut');
  await p.services(); await p.comes([{ ...CUT, duration_min: 90, price_cents: 8000 }]);
  is('with nothing waiting, a later answer is drawn', p.card(), [true, 90, '80']);
  await p.set(ed, 45); await p.saved(); await p.services(); await p.comes([{ ...CUT, duration_min: 30 }]);
  is('…also after a change that did save', p.card(), [true, 30, '45']);
  await p.services(); await p.readFails();
  is('…and one that can’t be read takes the booking part away', p.card(), 'no booking part');
  await p.done(ed); is('…and Done sends nothing then', [p.sent().length, p.card()], [1, 'closed']);
}
{ // opened before the read has come, on two cards
  const p = page(); await p.services(); const cut = p.open('svc-cut'), color = p.open('svc-color');
  is('before the read has come the booking part waits', p.card(), 'waiting');
  await p.comes([CUT, COLOR]); await p.set(color, 120); await p.saved(); await p.set(cut, 45); await p.saved(); await p.done(cut);
  is('each card saves its own service, once', [p.sent(), color.querySelector('[data-book-min]').value], [[['svc-color', true, 120, 9000], ['svc-cut', true, 45, 4500]], '120']);
}
{ // a price that is wrong, or typed and not left
  const p = page([CUT]), ed = p.open('svc-cut');
  type(ed.querySelector('[data-book-price]'), 'abc'); await p.done(ed); await p.services(); await p.comes([CUT]);
  is('a wrong price keeps the card open and is never drawn over', [p.card(), p.sent()], [[true, 30, 'abc'], []]);
  type(ed.querySelector('[data-book-price]'), '60'); await p.done(ed); await p.saved();
  is('…put right, Done sends it', [p.sent(), p.card()], [[['svc-cut', true, 30, 6000]], 'closed']);
}
{ // a price taken away: the box is empty, and only a price this card has shown can have been taken away
  const p = page([CUT]), ed = p.open('svc-cut'), box = () => ed.querySelector('[data-book-price]');
  type(box(), ''); await p.done(ed); is('an emptied price is taken away', p.priceNamed(), null);
  await p.saveFails(); await p.services(); await p.readFails(); await p.done(ed);
  is('…also when that save failed and bookings couldn’t be read after it', p.priceNamed(), null);
  await p.saved(); is('…and the card closes once it took', p.card(), 'closed');
}
{ // a price given on this card, and then taken away
  const p = page([{ ...CUT, price_cents: null }]), ed = p.open('svc-cut'), box = () => ed.querySelector('[data-book-price]');
  await p.set(ed, 45); is('with no price here, a new length says nothing of one: Bookings may have been given one meanwhile', p.priceNamed(), 'not named'); await p.saved();
  type(box(), '60'); await p.set(ed, 90); await p.saved(); is('a price given here is saved', p.priceNamed(), 6000);
  await p.services(); await p.comes([{ ...CUT, duration_min: 90, price_cents: 6000 }]);
  type(box(), ''); await p.set(ed, 30); await p.saveFails(); await p.services(); await p.readFails(); await p.done(ed);
  is('…and taken away again, whatever couldn’t be read', p.priceNamed(), null);
}
{ // given and emptied in one go, the first save still on its way
  const p = page([{ ...CUT, price_cents: null }]), ed = p.open('svc-cut'), box = () => ed.querySelector('[data-book-price]'), len = (m) => p.set(ed, m);
  type(box(), '60'); await len(45); type(box(), ''); await len(60);
  is('a price emptied while the save that gave it is still on its way: taken away', p.priceNamed(), null);
  for (const _ of p.sent()) await p.saved();
  await len(90); is('…and once they all took, a new length says nothing of a price', [p.sent().length, p.priceNamed()], [5, 'not named']);
}
{ // unticked with the box emptied: the price stays with the booking service, so ticked again it is still taken away
  const p = page([CUT]), ed = p.open('svc-cut'), box = () => ed.querySelector('[data-book-price]'), tick = async () => { press(ed.querySelector('[data-book]')); await tickOver(); };
  const tickOver = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  box().value = ''; await tick(); await p.saved(); await tick();
  is('emptied, unticked and ticked again: the price is taken away', p.priceNamed(), null);
}

console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n  ' + failed.join('\n  ')); Deno.exit(1); }
