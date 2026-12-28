// ── The rank map's boxes are a part of their own (builder item 185, for the size budget of item 506) ──
// The card "On Google Maps" draws with the page: the map, its numbers, earlier scans, Scan now. Its boxes (one spot's top 3,
// every scan, the settings, finding the business on Google) open only when a studio presses for one, so they come in
// presence-rank.js, and the editor's first script keeps its size. The parts share one global scope, so this holds what
// keeps that safe:
//   • the part declares nothing there, and marks itself in once, with its last statement;
//   • every name it takes, or writes, is the core's or the browser's;
//   • nothing outside it uses a name of its own, and the core holds none of its lines still, as a join that kept both would;
//   • it is asked for by the address the public pages serve, only by a press, and the size budget counts it.
// Then it runs the core's own door, ddsBox, against a pretend page: a file that is in, slow, refused, hanging, or too late.
// (The same on a real page, with the keyboard and on a phone: tests/e2e/map-rank-grid-185.spec.ts.)
//   deno run --allow-read --allow-env --allow-net tests/presence/rank_part_185_test.mjs
import * as acorn from 'https://cdn.jsdelivr.net/npm/acorn@8.14.0/dist/acorn.mjs';
import * as walk from 'https://cdn.jsdelivr.net/npm/acorn-walk@8.3.4/dist/walk.mjs';

const ROOT = new URL('../../', import.meta.url), PART = 'presence-rank.js';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const read = (f) => { try { return Deno.readTextFileSync(new URL(f, ROOT)); } catch { return ''; } };
const core = read('presence-core.js'), part = read(PART);
const parse = (s) => acorn.parse(s, { ecmaVersion: 2023, sourceType: 'script', locations: true });
const C = parse(core), P = parse(part), others = ['presence-edit.js', 'presence-pages.js', 'presence-reviews.js', 'presence-deleted.js'].map((f) => [parse(read(f)), f]);

const idsIn = (node) => { const out = []; walk.full(node, (x) => { if (x.type === 'Identifier') out.push(x.name); }); return out; };
const declared = (body) => {
  const out = new Set();
  for (const st of body) {
    if (st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') out.add(st.id.name);
    else if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => idsIn(d.id).forEach((n) => out.add(n)));
  }
  return out;
};
const inCore = declared(C.body);
// the names a piece of code takes from outside itself
function shadowed(anc, name) {
  const binds = (node) => !!node && idsIn(node).includes(name);
  return anc.some((a) => {
    if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(a.type) && a.params.some(binds)) return true;
    if (a.type === 'BlockStatement' && a.body.some((s) => (s.type === 'VariableDeclaration' && s.declarations.some((d) => binds(d.id))) || (s.type === 'FunctionDeclaration' && s.id.name === name))) return true;
    if (/^For(Of|In)?Statement$/.test(a.type)) { const at = a.init || a.left; if (at && at.type === 'VariableDeclaration' && at.declarations.some((d) => binds(d.id))) return true; }
    return a.type === 'CatchClause' && binds(a.param);
  });
}
function takes(ast) {
  const out = new Set(), see = (n, _s, anc) => { if (!shadowed(anc, n.name)) out.add(n.name); };
  walk.ancestor(ast, { Identifier: see, VariablePattern: see });
  return out;
}

// ═══ the part itself ═══
ok(`${PART} is there`, part.length > 5000);
const marks = [], given = [];
walk.simple(P, { AssignmentExpression(x) {
  if (x.left.type !== 'MemberExpression') return;
  if (x.left.computed && x.left.property.value === 'rank' && x.right.value === true) marks.push(x);
  if (x.left.object.name === 'window' && x.left.property.name === 'ddsRank') given.push(...x.right.properties.map((p) => p.key.name));
} });
const last = P.body[P.body.length - 1];
ok('the part marks itself in once, with its last statement', marks.length === 1 && !!last && last.type === 'ExpressionStatement' && last.expression === marks[0], String(marks.length));
ok('…and declares nothing in the scope the parts share', part !== '' && declared(P.body).size === 0 && P.body.length === 2, [...declared(P.body)].join(', '));
const BROWSER = new Set(['window', 'Boolean', 'Date', 'Math', 'Number', 'String', 'encodeURIComponent', 'ddsDate']);
const wanted = [...takes(P)].filter((n) => !BROWSER.has(n));
ok('every name it takes is the core’s', wanted.length > 15 && wanted.every((n) => inCore.has(n)), wanted.filter((n) => !inCore.has(n)).join(', '));
const inside = declared(((((P.body[0] || {}).expression || {}).callee || {}).body || { body: [] }).body);
const used = [];
for (const [ast, file] of [[C, 'presence-core.js'], ...others]) for (const n of takes(ast)) if (inside.has(n)) used.push(`${n} in ${file}`);
ok('nothing outside it uses a name of its own', inside.size === 5 && used.length === 0, used.join(', '));
const says = (ast) => { const out = new Set(); walk.simple(ast, { Literal(x) { out.add(x.value); }, TemplateElement(x) { out.add(x.value.cooked); } }); return out; };
const its = ['Yes, that’s them', 'Scan every month', 'Between spots', 'Use this one', 'None of these', 'The top 3 from here', 'rg-table'], left = its.filter((x) => says(C).has(x));
ok('the core holds none of its lines still', its.every((x) => says(P).has(x)) && left.length === 0, left.join(', '));

// ═══ how it is asked for ═══
const at = [];
walk.simple(C, { AssignmentExpression(x) { if (x.left.type === 'MemberExpression' && x.left.object.name === 'DDS_PART_SRC' && x.left.property.name === 'rank') at.push(x.right.value); } });
const [file, number] = String(at[0] || '').split('?v=');
ok('it is asked for by the address the site serves, with a number so a changed file is fetched again', at.length === 1 && file === `/${PART}` && Number(number) > 0, at.join(', '));
let counted = 0;   // the budget's lines are "part  bytes  files…", with # for a comment
for (const l of read('scripts/page-size-budget.txt').split('\n')) { const [name, bytes, ...files] = l.split('#')[0].trim().split(/\s+/); if (name === 'editor-rank' && Number(bytes) > 0 && files.join() === PART) counted++; }
ok('the size budget counts it on a line of its own', counted === 1, String(counted));

// every place in the core that wants the part: a press, and the box it opens is one the part gives
const doors = [];
walk.ancestor(C, { CallExpression(x, _s, anc) {
  if (x.callee.name !== 'ddsBox' || !x.arguments[0] || x.arguments[0].value !== 'rank') return;
  const text = core.slice(x.start, x.end), box = (/ddsRank\.(\w+)\(/.exec(text) || [])[1];
  // called from a listener's own function, or from the one door that the three settings buttons share
  const fns = anc.filter((a) => /Function/.test(a.type)), own = fns[fns.length - 1], decl = anc.find((a) => a.type === 'VariableDeclaration');
  const press = anc.some((a) => a.type === 'CallExpression' && a.callee.property && a.callee.property.name === 'addEventListener' && a.arguments[0].value === 'click' && a.arguments[1] === own);
  doors.push({ box, press, shared: fns.length === 1 && decl ? decl.declarations[0].id.name : '' });
} });
ok('the core opens each of its three boxes, and nothing else of it', JSON.stringify(doors.map((d) => d.box).sort()) === JSON.stringify([...given].sort()) && given.length === 3, JSON.stringify([doors, given]));
const shared = doors.map((d) => d.shared).filter(Boolean), uses = [];
if (shared.length === 1) walk.ancestor(C, { Identifier(n, _s, anc) {
  if (n.name !== shared[0]) return;
  const p = anc[anc.length - 2];
  uses.push((p.type === 'CallExpression' && p.arguments[1] === n && p.callee.property.name === 'addEventListener') || (p.type === 'AssignmentExpression' && p.right === n && p.left.property.name === 'onclick'));
} });
ok('only a press asks for it: the card draws, and scans, without it', doors.length === 3 && doors.every((d) => d.press || d.shared) && uses.length === 3 && uses.every(Boolean), JSON.stringify([doors, uses]));

// ═══ the door, run against a pretend page ═══
const nodeText = (n) => (n ? core.slice(n.start, n.end) : '');
const theDoor = nodeText(C.body.find((s) => s.type === 'FunctionDeclaration' && s.id.name === 'ddsBox')) + '\n' + nodeText(C.body.find((s) => s.type === 'FunctionDeclaration' && s.id.name === 'ddsNoPart'));
const itsLine = nodeText(C.body.find((s) => s.type === 'VariableDeclaration' && s.declarations.some((d) => d.id.name === 'DDS_BOX_FOR')));
const turn = () => new Promise((r) => setTimeout(r, 0));
function pretend({ isIn = false } = {}) {
  const w = { isIn, box: false, now: 0, timers: new Map(), asked: [], said: [], opened: [] };
  let n = 0, going = null;
  const button = (name) => ({ name, offsetParent: {}, marks: {}, disabled: false, setAttribute(k, v) { this.marks[k] = v; }, removeAttribute(k) { delete this.marks[k]; } });
  w.a = button('a'); w.b = button('b');
  const door = theDoor && itsLine ? new Function('ddsPartIn', 'ddsPart', 'toast', 'document', 'setTimeout', 'clearTimeout', `${itsLine}\n${theDoor}\nreturn ddsBox;`)(
    () => w.isIn,
    // as the loader does: one promise for everybody until it answers, and a load that failed is forgotten
    () => (going || (going = new Promise((yes, no) => { w.asked.push({ yes: () => { w.isIn = true; yes(); }, no: () => { going = null; no(new Error('no answer')); } }); }))),
    (words, bad) => w.said.push({ words, bad }), { querySelector: () => (w.box ? {} : null) },
    (f, ms) => { w.timers.set(++n, { f, at: w.now + ms }); return n; }, (id) => w.timers.delete(id)) : () => {};
  w.press = (b, card) => door('rank', b, () => w.opened.push(b.name), card);
  w.pass = async (ms) => { w.now += ms; for (const [id, t] of [...w.timers]) if (t.at <= w.now) { w.timers.delete(id); t.f(); } await turn(); };
  w.comes = async () => { w.asked[w.asked.length - 1].yes(); await turn(); };
  w.fails = async () => { w.asked[w.asked.length - 1].no(); await turn(); };
  return w;
}
const busy = (b) => b.marks['aria-busy'] === 'true', quiet = (w) => !busy(w.a) && !busy(w.b);
const told = (w) => w.said.length === 1 && /didn’t load/.test(w.said[0].words) && w.said[0].bad === true;
const run = async (name, how) => { try { const [good, note] = await how(); ok(name, good, JSON.stringify(note)); } catch (e) { ok(name, false, String(e)); } };
ok('the core has the door', theDoor.includes('function ddsBox') && !!itsLine);
await run('the file is in: the box opens with the press itself, and nothing is asked for', () => { const w = pretend({ isIn: true }); w.press(w.a); return [w.opened.join() === 'a' && quiet(w) && !w.asked.length && !w.timers.size, w.opened]; });
await run('a slow file: the button says it is at work, and is never switched off, which would lose the keyboard’s place', () => { const w = pretend(); w.press(w.a); return [busy(w.a) && !w.a.disabled && !w.opened.length && w.asked.length === 1 && !w.said.length, [w.a.marks, w.opened]]; });
await run('…pressed twice more, it opens one box as the file comes, and the mark goes', async () => { const w = pretend(); w.press(w.a); w.press(w.a); w.press(w.a); await w.comes(); return [w.opened.join() === 'a' && quiet(w) && !w.said.length, w.opened]; });
await run('…and no word about it ten seconds later', async () => { const w = pretend(); w.press(w.a); await w.comes(); await w.pass(11000); return [w.opened.join() === 'a' && !w.said.length, w.said]; });
await run('two buttons pressed while it loads: the last one’s box opens, that one only, and neither stays marked', async () => { const w = pretend(); w.press(w.a); w.press(w.b); const one = !busy(w.a) && busy(w.b); await w.comes(); return [one && w.opened.join() === 'b' && quiet(w), [one, w.opened]]; });
await run('…also when the first is pressed again last', async () => { const w = pretend(); w.press(w.a); w.press(w.b); w.press(w.a); await w.comes(); return [w.opened.join() === 'a' && quiet(w), w.opened]; });
await run('a file that is refused: the editor says so once, nothing opens, the mark goes', async () => { const w = pretend(); w.press(w.a); await w.fails(); return [told(w) && !w.opened.length && quiet(w) && !w.timers.size, w.said]; });
await run('…and the next press asks again and opens the box', async () => { const w = pretend(); w.press(w.a); await w.fails(); w.press(w.a); const again = w.asked.length === 2 && busy(w.a); await w.comes(); return [again && w.opened.join() === 'a' && told(w), [w.asked.length, w.opened]]; });
await run('a file that hangs: nothing is said for ten seconds, then the editor says so', async () => { const w = pretend(); w.press(w.a); await w.pass(9900); const still = busy(w.a) && !w.said.length; await w.pass(100); return [still && told(w) && quiet(w) && !w.opened.length, [still, w.said]]; });
await run('…a box never opens by itself after that, and the next press opens it at once', async () => { const w = pretend(); w.press(w.a); await w.pass(10000); await w.comes(); const none = !w.opened.length; w.press(w.a); return [none && w.opened.join() === 'a' && told(w), [none, w.opened]]; });
await run('…a press after it waits ten seconds of its own', async () => { const w = pretend(); w.press(w.a); await w.pass(10000); w.press(w.a); await w.pass(9900); const still = busy(w.a) && w.said.length === 1; await w.pass(100); return [still && w.said.length === 2 && quiet(w), [still, w.said.length]]; });
await run('the button is gone, or on a tab that was left, by the time the file comes: no box opens by itself', async () => { const w = pretend(); w.press(w.a); w.a.offsetParent = null; await w.comes(); return [!w.opened.length && quiet(w) && !w.said.length, w.opened]; });
await run('the button is gone because its card was read again and drawn new, and the card is there: the box opens, for the press isn’t lost', async () => { const w = pretend(), card = { offsetParent: {} }; w.press(w.a, card); w.a.offsetParent = null; await w.comes(); return [w.opened.join() === 'a' && quiet(w) && !w.said.length, w.opened]; });
await run('…and it stays shut when the card’s tab was left', async () => { const w = pretend(), card = { offsetParent: {} }; w.press(w.a, card); w.a.offsetParent = card.offsetParent = null; await w.comes(); return [!w.opened.length && quiet(w), w.opened]; });
await run('another box is open by then: this one doesn’t open over it', async () => { const w = pretend(); w.press(w.a); w.box = true; await w.comes(); return [!w.opened.length && quiet(w) && !w.said.length, w.opened]; });

console.log(`\nrank_part_185_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
