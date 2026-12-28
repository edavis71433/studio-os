// ── A question, a review or a service taken away comes back to its own place, from the message as from the bar (builder items 921 and 1171) ──
//   deno run --allow-read tests/presence/undo_row_place_921_test.mjs
// The editor's own Remove, message, Undo and Redo, taken out of presence-core.js as they are written, on a small made-up page.
// A joined branch once put the older ones back over them, and the server's own test (bring_back_921_test.mjs) can't see that.
// Every name is made up.
import { doc, El, parse } from './mini_dom.mjs';

const SRC = Deno.readTextFileSync(new URL('../../presence-core.js', import.meta.url));
let pass = 0; const failed = [], show = (v) => JSON.stringify(v);
const is = (name, got, want) => { if (show(got) === show(want)) { pass++; console.log('PASS ', name); } else { failed.push(name); console.log('FAIL ', name, '\n   got  ' + show(got) + '\n   want ' + show(want)); } };
El.prototype.fire = function (kind) { let stop = false; const e = { type: kind, target: this, preventDefault() {}, stopPropagation() { stop = true; } }; for (let n = this; n && !stop; n = n.parentNode) for (const f of n.on[kind] || []) f(e); };

const count = (s, c) => s.split(c).length;
const grab = (name) => {
  const f = SRC.match(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (f) { const line = SRC.slice(f.index, SRC.indexOf('\n', f.index)); return /\}\s*(\/\/.*)?$/.test(line) && count(line, '{') === count(line, '}') ? line : SRC.slice(f.index, SRC.indexOf('\n}', f.index) + 2); }
  const c = SRC.match(new RegExp(`^(?:const|let) ${name} = .*$`, 'm')); if (!c) return '';   // one it has no more, or not yet: whatever still uses it says so
  return count(c[0], '{') > count(c[0], '}') ? SRC.slice(c.index, SRC.indexOf('\n}', c.index) + 3) : c[0];
};
const CODE = ['SAVE_PARTS', 'partsPending', 'SAVE_WAITING', 'unsure', 'saveWaits', 'saveLanded', 'asSaved', 'waits', 'waitingPending', 'track', 'rowGone', 'el', 'undoClone', 'undoPick', 'unsavedLeft', 'barLeft', 'barSays', 'debounces', 'FAILED', 'detailsPending', 'editorAutosave', 'removedSays', 'ROW_LISTS', 'rowFocus', 'armDelete',
  'artifactActs', 'simpleEditor', 'renderFaqs', 'renderTes', 'UNDO_LIST_FIELDS', 'UNDO_FIELD_WORDS', 'UNDO_ROW', 'undoRecWord', 'undoNext', 'undoPlan', 'undoPlanOf', 'undoCommit', 'UNDO_RENDER', 'UNDO_NEWER', 'undoSince', 'undoBase', 'CARD_SOON', 'undoLate', 'undoThere', 'undoStep', 'UNDO_CHAIN', 'counted', 'undoRun', 'undoSays', 'STEPS_OUT', 'asStep', 'pressed', 'stepAt', 'stepIn', 'stepsDue', 'stepFor', 'afterStep', 'dcUndo', 'dcRedo'].map(grab).join('\n');

const LISTS = {
  faqs: { box: 'faqList', at: 'faq', word: 'question', names: ['One?', 'Two?', 'Three?'], rest: { answer: 'Yes.' }, back: '“Two?” is back.' },
  testimonials: { box: 'tesList', at: 'tes', word: 'author', names: ['Ann', 'Ben', 'Cleo'], rest: { quote: 'Kind words.', source: '' }, back: '“Ben” is back.' },
  offerings: { box: 'offeringsWrap', at: 'offering', word: 'name', names: ['Drains', 'Heaters', 'Pipes'], rest: { description: '' }, back: '“Heaters” is back.' },
};
/** The page with three of each, and a server that keeps what was taken away, as the real one does for 30 days. */
function page() {
  doc.body = new El('body'); doc.activeElement = doc.body;
  parse('<main id="m"><div id="faqList"></div><button id="btnAddFaq"></button><div id="tesList"></div><button id="btnAddTes"></button><div id="view-offerings"><div id="offeringsWrap"></div><button></button></div></main>').forEach((n) => doc.body.append(n));
  const $ = (id) => doc.body.querySelector('#' + id), timers = [], calls = [], says = [], micro = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  const srv = Object.fromEntries(Object.entries(LISTS).map(([col, l]) => [col, l.names.map((n, i) => ({ id: col[0] + (i + 1), ...l.rest, [l.word]: n, is_visible: true, sort_order: i + 1 }))])), gone = new Map(), copy = (v) => JSON.parse(JSON.stringify(v)), S = copy(srv);
  const env = { S, $, document: { get activeElement() { return doc.activeElement; }, get body() { return doc.body; }, querySelector: (q) => doc.body.querySelector(q), querySelectorAll: (q) => doc.body.querySelectorAll(q), createElement: (t) => new El(t), createTextNode: (t) => new El('', String(t)) },
    setTimeout: (f, ms = 0) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: (n) => { if (timers[n - 1]) timers[n - 1].f = () => {}; }, esc: (s) => String(s ?? ''), nice: (e) => e.message, structuredClone: copy,
    window: { ddsToast: (words, kind, o) => says.push({ words, ...o }) }, toast: (words, bad) => says.push({ words, bad: !!bad }), toastAction: (words, label, onClick) => says.push({ words, label, onClick }),
    whisper() {}, scheduleChangesRefresh() {}, refreshDesignPreview() {}, updateUndoButtons() {}, openEditDesk() {}, dcRowWords() {}, svcCardFollows: async () => {}, changedIds: () => new Set(), limitLine: () => null, shownCount: (l) => l.length, VOCAB: {}, estateWithAction: () => new El('p'),
    blocksDirty: () => false, dcStepPending: () => false, undoOnItsPage: () => false, histSnap: () => '', DC_UNDO: [], DC_REDO: [], UNDO_QUIET: 0, UNDO_BEFORE: null, SAVES_OUT: 0, EDITOR_N: 0,
    renderOfferings: () => { const w = $('offeringsWrap'); w.innerHTML = ''; S.offerings.forEach((o) => { const a = new El('div'); a.dataset.offering = o.id; a.append(new El('button')); w.append(a); }); },
    // sent as the editor sends it: the step is planned before a save goes out, and kept once it is in
    api: async (method, route, body) => {
      const step = env.f.undoPlan(method, route, body), [, col, id, more] = route.split('/'); await null; calls.push(method + ' ' + route); let data;
      if (env.refuse) { env.refuse = false; throw Object.assign(new Error('That was refused.'), { status: 403 }); }
      if (method === 'DELETE') { gone.set(id, { r: srv[col].find((x) => x.id === id), at: srv[col].findIndex((x) => x.id === id) }); srv[col] = srv[col].filter((x) => x.id !== id); }
      else if (more === 'restore') { const { r, at } = gone.get(id); srv[col].splice(at, 0, r); data = copy(r); }
      else data = copy(Object.assign(srv[col].find((x) => x.id === id), body));
      if (step) env.f.undoCommit(step, { data }); return { data };
    } };
  env.f = new Function('env', `with (env) { ${CODE}\n return { undoPlan, undoCommit, removedSays, renderFaqs, renderTes, dcUndo, dcRedo }; }`)(env);
  env.f.renderFaqs(); env.f.renderTes(); env.renderOfferings();
  const soon = async () => { await micro(); while (timers.some((t) => t.ms < 100)) { const i = timers.findIndex((t) => t.ms < 100); timers.splice(i, 1)[0].f(); await micro(); } };
  const row = (col, id) => $(LISTS[col].box).querySelector(`[data-${LISTS[col].at}="${id}"]`);
  const p = { env, S, srv, says, calls, soon, last: () => says[says.length - 1] || {},
    list: (col) => S[col].map((x) => x[LISTS[col].word]), there: (col) => srv[col].map((x) => x[LISTS[col].word]), drawn: (col) => $(LISTS[col].box).childNodes.map((n) => n.dataset[LISTS[col].at]),
    /** The message's own Undo. */
    undo: async () => { try { await p.last().onClick(); } catch (e) { says.push({ words: 'it broke: ' + e.message }); } await soon(); },
    remove: async (col, id) => {
      if (col === 'offerings') { await env.api('DELETE', `/${col}/${id}`); S[col] = S[col].filter((x) => x.id !== id); env.renderOfferings(); env.f.removedSays(col, id); return soon(); }   // as its card does
      row(col, id).querySelector('.quietact').fire('click'); const b = row(col, id).querySelector('[data-act="del"]'); b.fire('click'); b.fire('click'); await soon();
    } };
  return p;
}

for (const [col, l] of Object.entries(LISTS)) {
  const all = l.names, two = [all[0], all[2]], ids = [1, 2, 3].map((n) => col[0] + n), mid = ids[1];
  let p = page(); await p.remove(col, mid);
  is(`${col}: the middle one is off the list, and the message has its Undo`, [p.list(col), p.last().words, p.last().label, typeof p.last().onClick], [two, 'Removed', 'Undo', 'function']);
  await p.undo();
  is(`${col}: Undo there puts it back between the two, on the page and on the server, and says which`, [p.list(col), p.drawn(col), p.there(col), p.last().words], [all, ids, all, l.back]);
  is(`${col}: it is the same one that comes back, not a copy`, p.calls, [`DELETE /${col}/${mid}`, `POST /${col}/${mid}/restore`]);
  is(`${col}: and the bar's Undo has nothing left of it`, p.env.DC_UNDO.length, 0);

  p = page(); await p.remove(col, mid); p.env.f.dcUndo(); await p.soon();
  is(`${col}: the bar's Undo puts it back in its place too`, [p.list(col), p.drawn(col)], [all, ids]);
  p.env.f.dcRedo(); await p.soon(); is(`${col}: Redo takes it off again`, [p.list(col), p.there(col)], [two, two]);
  p.env.f.dcUndo(); await p.soon(); is(`${col}: and Undo after that finds the same place`, [p.list(col), p.drawn(col)], [all, ids]);

  p = page(); await p.remove(col, mid); await p.remove(col, ids[2]); p.env.f.dcUndo(); await p.soon(); p.env.f.dcUndo(); await p.soon();
  is(`${col}: two taken away and both back, each in its place`, p.list(col), all);

  p = page(); await p.remove(col, mid); p.env.refuse = true; await p.undo();
  is(`${col}: when it can't come back, it says why and Undo is still there`, [p.list(col), p.last().words, p.last().label], [two, 'That was refused.', 'Undo']);
  await p.undo(); is(`${col}: …and that one brings it back`, [p.list(col), p.last().words], [all, l.back]);
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) Deno.exit(1);
