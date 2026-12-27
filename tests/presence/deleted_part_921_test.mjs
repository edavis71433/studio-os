// ── Versions' list of deleted pages and posts is a part of its own (builder item 921) ──────────
// A first visit to the builder doesn't open Versions, so its "Recently deleted" list comes in presence-deleted.js the first
// time the tab is opened (loadHistory, through the core's own loader) and the editor's first script keeps its size. The parts
// share one global scope, as presence-core.js and presence-edit.js do, so this holds what keeps that safe:
//   • the part declares nothing there, and marks itself in once, with its last statement;
//   • every name it takes is the core's or the browser's, never one of Edit mode's that may not be in yet;
//   • nothing outside it uses a name of its own, and the core holds none of its lines still, as a join that kept both would;
//   • opening Versions asks for it by the address the public pages serve, and the size budget counts it.
// (What the list shows, and what a part that doesn't come says, is tests/e2e/bring-back-921.spec.ts.)
//   deno run --allow-read --allow-env --allow-net tests/presence/deleted_part_921_test.mjs
import * as acorn from 'https://cdn.jsdelivr.net/npm/acorn@8.14.0/dist/acorn.mjs';
import * as walk from 'https://cdn.jsdelivr.net/npm/acorn-walk@8.3.4/dist/walk.mjs';

const ROOT = new URL('../../', import.meta.url), PART = 'presence-deleted.js';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const read = (f) => { try { return Deno.readTextFileSync(new URL(f, ROOT)); } catch { return ''; } };
const core = read('presence-core.js'), edit = read('presence-edit.js'), part = read(PART);
const parse = (s) => acorn.parse(s, { ecmaVersion: 2023, sourceType: 'script', locations: true });
const C = parse(core), E = parse(edit), P = parse(part);

const idsIn = (node) => { const out = []; walk.full(node, (x) => { if (x.type === 'Identifier') out.push(x.name); }); return out; };
const declared = (body) => {
  const out = new Set();
  for (const st of body) {
    if (st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') out.add(st.id.name);
    else if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => idsIn(d.id).forEach((n) => out.add(n)));
  }
  return out;
};
const inCore = declared(C.body), inEdit = declared(E.body);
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

ok(`${PART} is there`, part.length > 500);
const marks = [], given = [];
walk.simple(P, { AssignmentExpression(x) {
  if (x.left.type !== 'MemberExpression') return;
  if (x.left.computed && x.left.property.value === 'deleted' && x.right.value === true) marks.push(x);
  if (x.left.object.name === 'window' && x.left.property.name === 'ddsDeleted') given.push(...x.right.properties.map((p) => p.key.name));
} });
const last = P.body[P.body.length - 1];
ok('the part marks itself in once, with its last statement', marks.length === 1 && !!last && last.type === 'ExpressionStatement' && last.expression === marks[0], String(marks.length));
ok('…and declares nothing in the scope the parts share', part !== '' && declared(P.body).size === 0 && P.body.length === 2, [...declared(P.body)].join(', '));

const BROWSER = new Set(['window', 'document', 'Array', 'Date', 'Object', 'Promise', 'Boolean']);
const wanted = [...takes(P)].filter((n) => !BROWSER.has(n));
ok('every name it takes is the core’s', wanted.length > 5 && wanted.every((n) => inCore.has(n)), wanted.filter((n) => !inCore.has(n)).join(', '));
const inside = declared(((((P.body[0] || {}).expression || {}).callee || {}).body || { body: [] }).body);
const used = [];
for (const [ast, own, file] of [[C, inCore, 'presence-core.js'], [E, inEdit, 'presence-edit.js']]) for (const n of takes(ast)) if (inside.has(n) && !own.has(n) && !inCore.has(n)) used.push(`${n} in ${file}`);
ok('nothing outside it uses a name of its own', inside.size > 1 && used.length === 0, used.join(', '));
const says = (ast) => { const out = new Set(); walk.simple(ast, { Literal(x) { out.add(x.value); }, TemplateElement(x) { out.add(x.value.cooked); } }); return out; };
const its = ['deletedPagesBox', '/pages/deleted', '/posts/deleted'], left = its.filter((x) => says(C).has(x));
ok('the core holds none of its lines still', its.every((x) => says(P).has(x)) && left.length === 0, left.join(', '));

// opening Versions: the core's loader is asked for the part, then its list is drawn
const history = C.body.find((s) => s.type === 'FunctionDeclaration' && s.id.name === 'loadHistory');
const asks = [];
walk.simple(history, { CallExpression(x) { if (x.callee.name === 'ddsWith') asks.push(x); } });
const run = asks.length === 1 ? core.slice(asks[0].arguments[1].start, asks[0].arguments[1].end) : '';
const shown = []; if (run) new Function('ddsDeleted', `(${run})()`)({ [given[0]]: () => shown.push(1) });
ok('opening Versions brings the part and draws its list', asks.length === 1 && asks[0].arguments[0].value === 'deleted' && given.length === 1 && shown.length === 1, JSON.stringify([asks.length, given, shown]));
const at = [];
walk.simple(C, { AssignmentExpression(x) { if (x.left.type === 'MemberExpression' && x.left.object.name === 'DDS_PART_SRC' && x.left.property.name === 'deleted') at.push(x.right.value); } });
const [file, number] = String(at[0] || '').split('?v=');
ok('…by the address the site serves, with a number so a changed file is fetched again', at.length === 1 && file === `/${PART}` && Number(number) > 0, at.join(', '));
let counted = 0;   // the budget's lines are "part  bytes  files…", with # for a comment
for (const l of read('scripts/page-size-budget.txt').split('\n')) { const [name, bytes, ...files] = l.split('#')[0].trim().split(/\s+/); if (name === 'editor-deleted' && Number(bytes) > 0 && files.join() === PART) counted++; }
ok('the size budget counts it on a line of its own', counted === 1, String(counted));

console.log(`\ndeleted_part_921_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
