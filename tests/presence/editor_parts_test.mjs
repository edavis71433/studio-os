// ── The website editor in parts (builder item 38) ─────────────────────────────
// presence.html was one 1.5 MB file. Its styles are presence.css; its script is presence-core.js,
// loaded with the page, and presence-edit.js, Edit mode, loaded the first time it's wanted or once
// the page has settled. The two scripts share one global scope, so a name of presence-edit.js's
// exists only once that part has loaded. This parses both scripts and holds what keeps that safe:
//   • every name declared in both is one of the core's stand-ins, a function in both;
//   • presence-core.js uses nothing of presence-edit.js's, reading or writing, except through a stand-in;
//   • a stand-in's answer is never used straight away where it's called (before the part is in, a
//     door answers a promise and any other stand-in answers nothing), except where SAFE says why;
//   • presence-edit.js marks itself in only with its last statement, after all of it has run;
//   • presence-pages.js (builder item 979: what the Pages card's lower rows open) puts one name in that scope,
//     window.ddsPageBoxes, which presence-edit.js reaches it through, and every name it takes from the other two is there;
//   • presence-search-setup.js (builder item 1171: the search setup sheet) the same, window.ddsSearchSetup, for the core;
//   • presence-coming-soon.js (builder item 1171: the sheet of a Coming soon page) the same, window.ddsComingSoon, for the core;
//   • presence-old-addresses.js (builder item 1171: the sheet of an old website's addresses) the same, window.ddsOldAddresses, for the core;
//   • presence-tools.js (builder items 554 and 290: an Outside tool section's options) the same, window.ddsToolOptions.
// Then it runs the core's own loader and stand-ins against a pretend page: before the part is in,
// a door loads it and then answers with the part's own function, any other stand-in does nothing;
// once it's in, every stand-in hands its call straight to the part's own; a failed load can be
// tried again. (What the page loads, and when, is tests/e2e/editor-parts-38.spec.ts.)
//   deno run --allow-read --allow-env --allow-net tests/presence/editor_parts_test.mjs
import * as acorn from 'https://cdn.jsdelivr.net/npm/acorn@8.14.0/dist/acorn.mjs';
import * as walk from 'https://cdn.jsdelivr.net/npm/acorn-walk@8.3.4/dist/walk.mjs';

const ROOT = new URL('../../', import.meta.url);
const core = Deno.readTextFileSync(new URL('presence-core.js', ROOT));
const edit = Deno.readTextFileSync(new URL('presence-edit.js', ROOT));
const oldSite = Deno.readTextFileSync(new URL('presence-import.js', ROOT));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const parse = (s) => acorn.parse(s, { ecmaVersion: 2023, sourceType: 'script', locations: true });
const C = parse(core), E = parse(edit), I = parse(oldSite);
const R = parse(Deno.readTextFileSync(new URL('presence-reviews.js', ROOT)));   // the Reviews page, which the core loads when it's opened
const idsIn = (node) => { const out = []; walk.full(node, (x) => { if (x.type === 'Identifier') out.push(x.name); }); return out; };
const declared = (ast) => {
  const fns = new Set(), other = new Set();
  for (const st of ast.body) {
    if (st.type === 'FunctionDeclaration') fns.add(st.id.name);
    else if (st.type === 'ClassDeclaration') other.add(st.id.name);
    else if (st.type === 'VariableDeclaration') for (const d of st.declarations) idsIn(d.id).forEach((n) => (st.kind === 'var' ? fns : other).add(n));
  }
  return { fns, other, all: new Set([...fns, ...other]) };
};
const dc = declared(C), de = declared(E);
const topFn = (ast, name) => ast.body.find((s) => s.type === 'FunctionDeclaration' && s.id.name === name);
const topConst = (ast, name) => ast.body.find((s) => s.type === 'VariableDeclaration' && s.declarations.some((d) => d.id.name === name));

// the stand-ins: the names in `const DDS_STANDINS = new Set([...])`
const standinsDecl = topConst(C, 'DDS_STANDINS');
const STANDINS = new Set(standinsDecl ? standinsDecl.declarations[0].init.arguments[0].elements.map((e) => e.name) : []);
ok('presence-core.js lists its stand-ins', STANDINS.size > 10, String(STANDINS.size));
const both = [...de.all].filter((n) => dc.all.has(n));
ok('every name declared in both files is a stand-in', both.every((n) => STANDINS.has(n)), both.filter((n) => !STANDINS.has(n)).join(', '));
ok('…a function in both', both.every((n) => dc.fns.has(n) && de.fns.has(n)), both.filter((n) => !(dc.fns.has(n) && de.fns.has(n))).join(', '));
ok('every stand-in stands in for one of presence-edit.js’s functions', [...STANDINS].every((n) => de.fns.has(n) && dc.fns.has(n)), [...STANDINS].filter((n) => !de.fns.has(n)).join(', '));

// a stand-in is a door when its call passes `true` to ddsStub
const isDoor = (name) => {
  let door = null;
  walk.simple(topFn(C, name), { CallExpression(x) { if (x.callee.type === 'Identifier' && x.callee.name === 'ddsStub') door = x.arguments[3] && x.arguments[3].value === true; } });
  return door;
};

// ═══ presence-core.js reaches into presence-edit.js only through a stand-in ═══
const editOnly = new Set([...de.all].filter((n) => !STANDINS.has(n)));
const reached = [], usedNow = [];
// Uses whose answer is taken straight away, and why that is safe.
const SAFE = [
  // a door answers a promise of the page switch's own answer, which Promise.resolve takes as it is
  { name: 'dcSwitchPage', within: 'Promise.resolve' },
];
for (const [st, file] of [...C.body.map((x) => [x, 'presence-core.js']), ...R.body.map((x) => [x, 'presence-reviews.js'])]) {
  if (st.type === 'FunctionDeclaration' && STANDINS.has(st.id.name)) continue;
  // a name written to (x = …, x += …, for (x of …)) is visited as a VariablePattern; a write from the
  // core to a name of the part's would land on a stray global before the part is in, and the part's
  // own `let` would then hide it (item 38: the tab Exit goes back to, found on the tablet)
  walk.ancestor(st, { VariablePattern(n, _s, anc) {
    if (shadowed(anc, n.name) || anc.some((a) => a.type === 'VariableDeclarator' && idsIn(a.id).includes(n.name))) return;
    if (editOnly.has(n.name)) reached.push(`${n.name} (written) at ${file}:${n.loc.start.line}`);
  }, Identifier(n, _s, anc) {
    const p = anc[anc.length - 2], pp = anc[anc.length - 3];
    if (p && p.type === 'MemberExpression' && p.property === n && !p.computed) return;
    if (p && p.type === 'Property' && p.key === n && !p.computed && !p.shorthand) return;
    if (p && (p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') && p.key === n && !p.computed) return;
    if (shadowed(anc, n.name)) return;   // a local of the same name isn't the part's
    if (editOnly.has(n.name)) reached.push(`${n.name} at ${file}:${n.loc.start.line}`);
    if (!STANDINS.has(n.name)) return;
    if (p.type === 'UnaryExpression' && p.operator === 'typeof') return;   // typeof X === "function": a stand-in is one
    if (p.type !== 'CallExpression' || p.callee !== n) return;              // a handler: called later, through the stand-in
    const quiet = pp.type === 'ExpressionStatement' || (pp.type === 'AwaitExpression' && anc[anc.length - 4].type === 'ExpressionStatement')
      || (pp.type === 'ArrowFunctionExpression' && pp.body === p) || (pp.type === 'UnaryExpression' && pp.operator === 'void')
      || pp.type === 'SequenceExpression' || (pp.type === 'LogicalExpression' && pp.right === p && anc[anc.length - 4].type === 'ExpressionStatement');
    const awaited = pp.type === 'AwaitExpression' || (pp.type === 'MemberExpression' && !pp.computed && /^(then|catch|finally)$/.test(pp.property.name));
    if (quiet || (isDoor(n.name) && awaited)) return;
    if (n.name === 'dcSavePendingEdits') return;   // its stand-in answers as the part's own does (driven below)
    const inside = anc.some((a) => a.type === 'CallExpression' && a.callee.type === 'MemberExpression' && a.callee.object.name === 'Promise' && a.callee.property.name === 'resolve');
    if (SAFE.some((s) => s.name === n.name && s.within === 'Promise.resolve' && inside)) return;
    usedNow.push(`${n.name} at ${file}:${n.loc.start.line}`);
  } });
}
function shadowed(anc, name) {
  const binds = (node) => node && idsIn(node).includes(name);
  for (const a of anc) {
    if ((a.type === 'FunctionDeclaration' || a.type === 'FunctionExpression' || a.type === 'ArrowFunctionExpression') && a.params.some(binds)) return true;
    if ((a.type === 'BlockStatement' || a.type === 'SwitchCase') && (a.body || a.consequent).some((s) => (s.type === 'VariableDeclaration' && s.declarations.some((d) => binds(d.id))) || (s.type === 'FunctionDeclaration' && s.id.name === name))) return true;
    if ((a.type === 'ForStatement' || a.type === 'ForOfStatement' || a.type === 'ForInStatement') && (a.init || a.left) && (a.init || a.left).type === 'VariableDeclaration' && (a.init || a.left).declarations.some((d) => binds(d.id))) return true;
    if (a.type === 'CatchClause' && binds(a.param)) return true;
  }
  return false;
}
ok('presence-core.js and presence-reviews.js use nothing of presence-edit.js’s but the stand-ins', reached.length === 0, reached.slice(0, 12).join('; '));
ok('no stand-in’s answer is used straight away (a door’s may be awaited)', usedNow.length === 0, usedNow.slice(0, 12).join('; '));

// ═══ presence-edit.js marks itself in with its last statement, and nowhere else ═══
const marks = [];
walk.simple(E, { AssignmentExpression(x) { if (x.left.type === 'MemberExpression' && x.left.computed && x.left.property.value === 'edit' && x.right.value === true) marks.push(x); } });
const last = E.body[E.body.length - 1];
ok('the part marks itself in once', marks.length === 1, String(marks.length));
ok('…with its last statement, after all of it has run', !!last && last.type === 'ExpressionStatement' && last.expression === marks[0]);

// ═══ presence-reviews.js, the Reviews page: a first visit to the builder doesn't carry it (the size budget, item 506) ═══
{
  const said = [], given = [], loose = new Set(), inside = new Set();
  walk.simple(R, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'reviews' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsReviews') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = R.body[R.body.length - 1];
  ok('the Reviews page’s part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…and declares nothing in the scope the parts share', declared(R).all.size === 0 && R.body.length === 2, [...declared(R).all].join(', '));
  const BROWSER = new Set(['window', 'document', 'innerHeight', 'Date', 'Error', 'JSON', 'Map', 'Math', 'Number', 'Promise', 'Set', 'String', 'ddsDate']);
  const names = (node, out, skip = () => false) => { const see = (n, _s, anc) => { if (!skip(n.name) && !shadowed(anc, n.name)) out.add(n.name); }; walk.ancestor(node, { Identifier: see, VariablePattern: see }); };
  names(R, loose, (n) => BROWSER.has(n) || dc.all.has(n));
  ok('…every name it takes is the core’s or the browser’s', loose.size === 0, [...loose].slice(0, 12).join(', '));
  for (const st of R.body[0].expression.callee.body.body) { if (st.type === 'FunctionDeclaration') inside.add(st.id.name); if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => idsIn(d.id).forEach((n) => inside.add(n))); }
  const used = []; for (const [ast, file] of [[C, 'presence-core.js'], [E, 'presence-edit.js']]) { const out = new Set(); names(ast, out); for (const n of out) if (inside.has(n) && !dc.all.has(n) && !de.all.has(n)) used.push(`${n} in ${file}`); }
  ok('…nothing outside it uses a name of its own', inside.size > 10 && used.length === 0, used.join(', '));
  const kept = [...inside].filter((n) => dc.all.has(n) || de.all.has(n));
  ok('…and the core holds none of its lines still, as a join that kept both would', kept.length === 0, kept.join(', '));

  // the core's door, run against a pretend page: it brings the part, then opens the page with what it was given
  const node = (tag, _c, words) => ({ tag, words, kids: [], listens: {}, style: {}, setAttribute() {}, addEventListener(k, f) { this.listens[k] = f; }, append(...x) { this.kids.push(...x); } });
  const wrap = Object.defineProperties(node('div'), { textContent: { set() { this.kids = []; this.html = ''; } }, innerHTML: { set(v) { this.kids = []; this.html = v; } } });
  const loads = [], opened = [], door = new Function('ddsPart', 'ddsPartIn', 'ddsReviews', '$', 'el', `${core.slice(topFn(C, 'loadReviews').start, topFn(C, 'loadReviews').end)} return loadReviews;`)(
    (name) => new Promise((yes, no) => loads.push({ name, yes, no })), () => false, { [given[0]]: (still) => opened.push(still) }, () => wrap, node);
  door(true);
  ok('opening Reviews asks for its part, and says it is loading', loads.length === 1 && loads[0].name === 'reviews' && /Loading reviews/.test(wrap.html) && opened.length === 0, JSON.stringify(wrap.html));
  loads[0].no(new Error('no answer')); await new Promise((r) => setTimeout(r, 0));
  const again = wrap.kids.find((k) => k.tag === 'button');
  ok('…one that doesn’t come: the page says so, with another try', opened.length === 0 && !wrap.html && wrap.kids.some((k) => /didn’t open/.test(k.words)) && again && again.words === 'Try again', JSON.stringify(wrap.kids.map((k) => k.words)));
  again.listens.click(); loads[1].yes(); await new Promise((r) => setTimeout(r, 0));
  ok('…which brings it, and opens the page as it was asked for', loads.length === 2 && JSON.stringify(opened) === '[true]' && given.length === 1, JSON.stringify([opened, given]));
}

// ═══ presence-import.js, the box for an old website, which presence-core.js loads when it's opened (item 878) ═══
const iMarks = [];
walk.simple(I, { AssignmentExpression(x) { if (x.left.type === 'MemberExpression' && x.left.computed && x.left.property.value === 'import' && x.right.value === true) iMarks.push(x); } });
const iLast = I.body[I.body.length - 1];
ok('the old website part marks itself in once, with its last statement', iMarks.length === 1 && iLast.type === 'ExpressionStatement' && iLast.expression === iMarks[0]);
ok('…and declares nothing in the scope the parts share', declared(I).all.size === 0 && I.body.length === 2, [...declared(I).all].join(', '));
const iGiven = [], iTaken = [];   // what it hands out (window.ddsSiteImport = { … }), and what the editor asks of it
walk.simple(I, { AssignmentExpression(x) { if (x.left.type === 'MemberExpression' && x.left.object.name === 'window' && x.left.property.name === 'ddsSiteImport') iGiven.push(...x.right.properties.map((p) => p.key.name)); } });
for (const ast of [C, E]) walk.simple(ast, { MemberExpression(n) { if (n.object.type === 'Identifier' && n.object.name === 'ddsSiteImport') iTaken.push(n.property.name); } });
ok('…the editor uses only what it hands out, and all of it', iGiven.length > 0 && iTaken.length > 0 && iTaken.every((n) => iGiven.includes(n)) && iGiven.every((n) => iTaken.includes(n)), JSON.stringify({ iGiven, iTaken }));
const iBrowser = new Set(['window', 'document', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'Promise', 'Map', 'Set', 'Array', 'Object', 'JSON', 'Date', 'Math', 'String', 'Number', 'Error', 'RegExp', 'Boolean', 'URL', 'isFinite', 'undefined']);
const iStrangers = new Set();
walk.ancestor(I, { Identifier(n, _s, anc) {
  if (!iBrowser.has(n.name) && !dc.all.has(n.name) && !shadowed(anc, n.name)) iStrangers.add(`${n.name}:${n.loc.start.line}`);
} });
ok('…and every name it takes is the core’s, never Edit mode’s, which may not be in yet', iStrangers.size === 0, [...iStrangers].slice(0, 12).join(', '));

// ═══ the core's loader and stand-ins, run against a pretend page ═══
const nodeText = (n) => core.slice(n.start, n.end);
const pieces = ['ddsPartIn', 'ddsPart', 'ddsNoPart', 'ddsWith', 'ddsStub', ...STANDINS].map((n) => nodeText(topFn(C, n)));
const srcDecl = nodeText(topConst(C, 'DDS_PART_SRC'));
const names = [...STANDINS];
const make = new Function('window', 'document', 'toast', 'debounceFlush', [
  srcDecl, 'const DDS_PART_AT = {};', 'let CARDS_FOLLOWING = Promise.resolve();', `const DDS_STANDINS = new Set([${names.join(', ')}]);`, ...pieces,
  `for (const n of ${JSON.stringify(names)}) window[n] = eval(n);`,
  'return { ddsPart, ddsWith, standins: new Map([...DDS_STANDINS].map((f) => [f.name, f])), cardsOut: (p) => { CARDS_FOLLOWING = p; } };',
].join('\n'));
function pretendPage() {
  const added = [], toasts = [], flushed = [];
  const window = {};
  const document = { createElement: () => ({ remove() { this.removed = true; } }), head: { appendChild: (s) => added.push(s) } };
  const page = make(window, document, (m) => toasts.push(m), (k) => { flushed.push(k); return Promise.resolve(); });
  // the part arriving: its own functions replace the stand-ins, then it marks itself in
  const arrive = (own) => { for (const n of names) window[n] = own[n] || ((...a) => ({ own: n, args: a })); window.__ddsParts = { edit: true }; added[added.length - 1].onload(); };
  return { ...page, window, added, toasts, flushed, arrive };
}
const doors = names.filter((n) => isDoor(n) === true), skips = names.filter((n) => isDoor(n) === false);
ok('the stand-ins are doors and do-nothings, and only dcSavePendingEdits is written out by hand', doors.length > 5 && skips.length > 5 && names.filter((n) => isDoor(n) === null).join() === 'dcSavePendingEdits', names.filter((n) => isDoor(n) === null).join());
const tick = () => new Promise((r) => setTimeout(r, 0));
{
  const pg = pretendPage();
  const door = doors[0], skip = skips[0];
  ok(`before the part is in, a do-nothing (${skip}) does nothing and loads nothing`, pg.window[skip]('x') === undefined && pg.added.length === 0);
  const answer = pg.window[door]('a', 2);
  ok(`before the part is in, a door (${door}) loads it and answers a promise`, pg.added.length === 1 && pg.added[0].src === '/presence-edit.js?v=22' && answer instanceof Promise);
  const again = pg.window[doors[1]]();
  ok('a second door while it loads asks for it once', pg.added.length === 1);
  pg.arrive({});
  const got = await answer; await again;
  ok('…and once it’s in, the door runs the part’s own function with what it was given', got && got.own === door && JSON.stringify(got.args) === '["a",2]', JSON.stringify(got));
  // a stand-in a handler held on to goes straight to the part's own now
  const held = pg.standins.get(skip);
  const r = held('y', 3);
  ok('once it’s in, every stand-in hands its call straight to the part’s own', r && r.own === skip && JSON.stringify(r.args) === '["y",3]' && pg.added.length === 1, JSON.stringify(r));
  let ran = 0; pg.ddsWith('edit', () => { ran++; });
  ok('ddsWith runs at once when the part is in', ran === 1);
}
{
  const pg = pretendPage();
  let ran = 0; pg.ddsWith('edit', () => { ran++; });
  ok('ddsWith waits for the part', ran === 0 && pg.added.length === 1);
  pg.arrive({}); await tick(); await tick();
  ok('…and runs once it is in', ran === 1);
}
{
  const pg = pretendPage();
  const answer = pg.window[doors[0]]();
  pg.added[0].onerror();
  let refused = false; try { await answer; } catch { refused = true; }
  ok('a part that doesn’t load: the door says so', refused && pg.toasts.length === 1 && /didn’t load/.test(pg.toasts[0]) && pg.added[0].removed === true);
  await tick();
  const second = pg.window[doors[0]]('b');
  ok('…and the next try loads it again', pg.added.length === 2);
  pg.arrive({}); const got = await second;
  ok('…and goes through', got && got.own === doors[0]);
}
{
  const pg = pretendPage();
  const saved = await pg.window.dcSavePendingEdits();
  ok('before the part is in, saving what waits flushes the Business tab’s typing and answers “saved”', saved === true && pg.flushed.join() === 'identity:,location:' && pg.added.length === 0, `${saved} ${pg.flushed}`);
  pg.window.__ddsParts = { edit: true };
  // builder item 859: a service changed in Bookings takes its card with it, and Publish waits for that too
  let landed = false; pg.cardsOut(new Promise((r) => setTimeout(() => { landed = true; r(); }, 5)));
  ok('…and waits for a card still following its service', (await pg.window.dcSavePendingEdits()) === true && landed);
  pg.window.dcSavePendingEdits = (k) => `own ${k}`;
  ok('…once it’s in, the part’s own runs', (await pg.standins.get('dcSavePendingEdits')('keep')) === 'own keep');
}

// ═══ presence-pages.js, which presence-edit.js loads as the Pages card opens (builder item 979) ═══
{
  const pages = Deno.readTextFileSync(new URL('presence-pages.js', ROOT)), P = parse(pages);
  const said = [], given = [], loose = new Set();
  walk.simple(P, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'pages' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsPageBoxes') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = P.body[P.body.length - 1];
  ok('the Pages card’s part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…and declares nothing in the scope the parts share', declared(P).all.size === 0 && P.body.length === 2, [...declared(P).all].join(', '));
  const BROWSER = new Set(['window', 'document', 'location', 'setTimeout', 'Date', 'Math', 'Number', 'String', 'Array', 'Object', 'Set', 'undefined']);
  const names = (node, out, skip = () => false) => walk.ancestor(node, { Identifier(n, _s, anc) { if (!skip(n.name) && !shadowed(anc, n.name)) out.add(n.name); }, VariablePattern(n, _s, anc) { if (!skip(n.name) && !shadowed(anc, n.name)) out.add(n.name); } });
  names(P, loose, (n) => BROWSER.has(n) || dc.all.has(n) || de.all.has(n));
  ok('…every name it takes is the core’s, Edit mode’s or the browser’s', loose.size === 0, [...loose].slice(0, 12).join(', '));
  // the rows that open its boxes: each names one it hands out, and Edit mode takes nothing else of it
  const init = E.body.find((s) => s.type === 'ExpressionStatement' && edit.slice(s.start, s.end).includes('initDesignPanels'));
  const rows = [], html = Deno.readTextFileSync(new URL('presence.html', ROOT));
  walk.simple(init, { ArrayExpression(x) { if (x.elements.some((e) => e && e.value === 'pcEvery')) rows.push(...x.elements.map((e) => e.value)); } });
  ok('…each of the card’s lower rows opens one of its boxes', rows.length === 5 && rows.every((id) => given.includes(id) && html.includes(`id="${id}"`)), JSON.stringify(rows));
  ok('…and with the Page menu that is all it hands out', JSON.stringify([...rows, 'pageInfoMenu'].sort()) === JSON.stringify([...given].sort()), JSON.stringify(given));
  const inside = new Set(); for (const st of P.body[0].expression.callee.body.body) { if (st.type === 'FunctionDeclaration') inside.add(st.id.name); if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => idsIn(d.id).forEach((n) => inside.add(n))); }
  const used = []; for (const [ast, file] of [[C, 'presence-core.js'], [E, 'presence-edit.js']]) { const out = new Set(); names(ast, out); for (const n of out) if (inside.has(n) && !dc.all.has(n) && !de.all.has(n)) used.push(`${n} in ${file}`); }
  ok('…nothing outside it uses a name of its own', inside.size > 5 && used.length === 0, used.join(', '));

  // social-links.js (builder item 1191), which the core loads as Business details opens, Edit mode in or not
  const soc = parse(Deno.readTextFileSync(new URL('social-links.js', ROOT))), took = new Set();
  names(soc, took, (n) => BROWSER.has(n) || n === 'Promise' || n === 'URL' || dc.all.has(n));
  ok('the Social links part takes only the core’s names, and leaves none of its own in the scope the parts share', took.size === 0 && declared(soc).all.size === 0, [...took].join(', '));

  // Edit mode's own way in, run with a pretend loader: what is pressed while the part is on its way opens once
  const boxes = (state) => new Function('state', `const PAGES_OPEN = true; let PC_ASKED = ""; const ddsPageBoxes = { a: () => state.open.push('a'), b: () => state.open.push('b') };
    const ddsWith = (part, fn) => { state.part = part; if (state.in) fn(); else state.wait.push(fn); };
    ${edit.slice(topFn(E, 'pcBox').start, topFn(E, 'pcBox').end).replace('PAGES_OPEN', 'state.up')} return pcBox;`)(state);
  const run = (up, ...presses) => { const st = { open: [], wait: [], in: false, up }; const box = boxes(st); presses.forEach((p) => box(p)); st.in = true; st.wait.forEach((f) => f()); return st; };
  ok('a row pressed twice while the part loads opens its box once', JSON.stringify(run(true, 'a', 'a').open) === '["a"]' && run(true, 'a').part === 'pages', JSON.stringify(run(true, 'a', 'a')));
  ok('…two rows pressed: the last one opens', JSON.stringify(run(true, 'a', 'b').open) === '["b"]' && JSON.stringify(run(true, 'a', 'b', 'a').open) === '["a"]', JSON.stringify(run(true, 'a', 'b').open));
  ok('…the card put away meanwhile: nothing opens', run(false, 'a').open.length === 0);
}

// ═══ presence-tools.js, which presence-edit.js loads for a page with an Outside tool section (builder items 554 and 290) ═══
{
  const T = parse(Deno.readTextFileSync(new URL('presence-tools.js', ROOT)));
  const said = [], given = [], loose = new Set(), inside = new Set();
  walk.simple(T, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'tools' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && !x.left.computed && x.left.property.name !== '__ddsParts') given.push(x.left.property.name);
  } });
  const end = T.body[T.body.length - 1];
  ok('the tool options’ part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…declares nothing in the scope the parts share, and hands out one name', declared(T).all.size === 0 && T.body.length === 2 && given.join() === 'ddsToolOptions', [...declared(T).all, ...given].join(', '));
  const BROWSER = new Set(['window', 'undefined', 'Array', 'Boolean', 'String', 'URL', 'encodeURIComponent']);
  const names = (node, out, skip = () => false) => { const see = (n, _s, anc) => { if (!skip(n.name) && !shadowed(anc, n.name)) out.add(n.name); }; walk.ancestor(node, { Identifier: see, VariablePattern: see }); };
  names(T, loose, (n) => BROWSER.has(n) || dc.all.has(n) || de.all.has(n));
  ok('…every name it takes is the core’s, Edit mode’s or the browser’s', loose.size === 0, [...loose].slice(0, 12).join(', '));
  for (const st of T.body[0].expression.callee.body.body) { if (st.type === 'FunctionDeclaration') inside.add(st.id.name); if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => idsIn(d.id).forEach((n) => inside.add(n))); }
  ok('…and Edit mode holds none of its lines still', inside.size > 5 && ![...inside].some((n) => dc.all.has(n) || de.all.has(n)), [...inside].filter((n) => dc.all.has(n) || de.all.has(n)).join(', '));
  // who asks for it: the card of sections alone, as it draws one of these (tests/e2e/video-editor-290.spec.ts: a page without one never does)
  const asks = []; for (const [ast, src] of [[C, core], [E, edit]]) for (const st of ast.body) if (/ddsToolOptions|dds(?:Part|With|PartIn)\("tools"/.test(src.slice(st.start, st.end))) asks.push(st.id ? st.id.name : st.type);
  ok('…the card of a page’s sections is all that asks for it', asks.join() === 'renderBlocksCard', asks.join());
}

// ═══ presence-picture.js, what a press does in a picture of the site that runs none of its scripts (builder item 1117) ═══
{
  const Q = parse(Deno.readTextFileSync(new URL('presence-picture.js', ROOT))), said = [], given = [], loose = new Set();
  walk.simple(Q, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'picture' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsPicture') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = Q.body[Q.body.length - 1];
  ok('the picture’s part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…and declares nothing in the scope the parts share', declared(Q).all.size === 0 && Q.body.length === 2, [...declared(Q).all].join(', '));
  const BROWSER = new Set(['window', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'Math', 'String']), see = (n, _s, anc) => { if (!BROWSER.has(n.name) && !shadowed(anc, n.name)) loose.add(n.name); };
  walk.ancestor(Q, { Identifier: see, VariablePattern: see });
  ok('…takes one thing of the core’s, the jump, and never the app’s own page for the picture’s', JSON.stringify([...loose]) === '["frameJump"]' && dc.fns.has('frameJump'), [...loose].join(', '));
  ok('…and hands out the two the core calls', JSON.stringify(given.sort()) === '["open","press"]', JSON.stringify(given));

  // the core's door: a press before the part is in waits for it; without the part, the links still walk
  const door = (parts) => { const seen = [], press = { stopped: 0, target: { closest: () => null, dispatchEvent: (e) => seen.push(e.type, run('f', { ...press, target: press.target })) }, preventDefault() { press.stopped++; }, stopImmediatePropagation() { press.stopped++; } };
    const run = new Function('ddsPart', 'ddsPartIn', 'ddsPicture', 'MouseEvent', `let PICTURE_OFF = false; ${core.slice(topFn(C, 'picturePress').start, topFn(C, 'picturePress').end)} return picturePress;`)(
      () => parts.load(), () => parts.in, { press: () => { seen.push('answered'); return true; } }, class { constructor(type) { this.type = type; } });
    return { run, press, seen }; };
  const late = { in: false, load: () => Promise.resolve().then(() => { late.in = true; }) }, a = door(late), first = a.run('f', a.press);
  await tick();
  ok('a press before the part is in goes no further, and is answered once it is', first === true && a.press.stopped === 2 && JSON.stringify(a.seen) === '["answered","click",true]', JSON.stringify([first, a.press.stopped, a.seen]));
  const never = { in: false, load: () => Promise.reject(new Error('no answer')) }, b = door(never);
  b.run('f', b.press); await tick(); b.run('f', b.press); await tick();
  ok('…and one that can’t come leaves the press to the core, and is asked for again at the next', JSON.stringify(b.seen) === '["click",false,"click",false]', JSON.stringify(b.seen));
}

// ═══ presence-search-setup.js, the search setup sheet, which presence-core.js loads when it's opened (item 1171) ═══
{
  const Q = parse(Deno.readTextFileSync(new URL('presence-search-setup.js', ROOT))), said = [], given = [], loose = new Set(), inside = new Set();
  walk.simple(Q, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'setup' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsSearchSetup') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = Q.body[Q.body.length - 1];
  ok('the search setup’s part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…and declares nothing in the scope the parts share', declared(Q).all.size === 0 && Q.body.length === 2, [...declared(Q).all].join(', '));
  const see = (n, _s, anc) => { if (!iBrowser.has(n.name) && !dc.all.has(n.name) && !shadowed(anc, n.name)) loose.add(n.name); };
  walk.ancestor(Q, { Identifier: see, VariablePattern: see });
  ok('…every name it takes is the core’s, never Edit mode’s, which may not be in yet', loose.size === 0, [...loose].slice(0, 12).join(', '));
  for (const st of Q.body[0].expression.callee.body.body) if (st.type === 'FunctionDeclaration') inside.add(st.id.name);
  ok('…the core holds none of its lines still', inside.has('seoSuggest') && !dc.all.has('seoSuggest') && ![...dc.all].some((n) => /SeoSetup/.test(n)), [...inside].join(', '));
  // The way there, run: the core's own loader, its door and the button's own line, and this file as it comes, on a made-up page
  const { doc, El, parse: made } = await import('./mini_dom.mjs');
  Object.defineProperty(El.prototype, 'offsetParent', { get() { return this.away ? null : doc.body; } });
  const wire = nodeText(C.body.find((n) => n.type === 'ExpressionStatement' && n.expression.callee?.id?.name === 'wireSeoPreview')), door = [topConst(C, 'DDS_BOX_FOR'), ...['ddsPartIn', 'ddsPart', 'ddsNoPart', 'ddsBox', 'renderSearchPreview'].map((n) => topFn(C, n))].map(nodeText).join('\n');
  const way = () => {
    doc.body = new El('body'); doc.activeElement = doc.body; made('<button id="btnSeoSetup"></button><div id="srp"></div><div id="seoSetup" hidden><input id="sw-name"><input id="sw-places"><input id="sw-words"><div id="swReplaceWrap"><input type="checkbox" id="swReplace"></div><div id="swOut"></div><p id="swArea"></p><button id="swSave"></button><button id="swCancel"></button></div><input id="f-business_name" value="Bright Pipes"><input id="f-seo_title"><input id="f-seo_description"><input id="f-service_area"><input id="f-description"><input id="f-tagline">').forEach((n) => doc.body.append(n));
    const added = [], said = [], $ = (id) => doc.body.querySelector('#' + id), w = { drawn: 0 }, none = () => {}, window = {};
    const draw = new Function('window', 'document', '$', 'toast', 'S', 'SV', 'srpFill', 'seoHomeWords', 'none', 'coming', `const DDS_PART_AT = {}; let SRP_HOME = {}; const saveLanded = none, srpHost = none, srpHostKnown = none, googleWaits = none, seoCounterInto = none, renderSeoTasks = none, seoSplit = (t) => [t], seoList = (l) => l.join(), seoCut = (t) => t, SEO_TITLE_MAX = 60, SEO_DESC_MAX = 160, SEO_DESC_MIN = 50;
      ${srcDecl}\n${door}\n${wire}\ncoming((src) => eval(src)); return renderSearchPreview;`)(window, { createElement: () => ({ remove: none }), head: { appendChild: (s) => added.push(s) }, querySelector: () => null }, $, (m, bad) => said.push([m, bad]), {}, null, (n) => { if (n && n.title === $('swTitle')) w.drawn++; }, () => ({}), none, (f) => { w.run = f; });
    return Object.assign(w, { $, added, said, draw, press: () => { $('btnSeoSetup').focus(); $('btnSeoSetup').fire('click'); }, comes: async () => { w.run(Deno.readTextFileSync(new URL('presence-search-setup.js', ROOT))); added.at(-1).onload(); await tick(); }, fails: async () => { added.at(-1).onerror(); await tick(); }, open: () => !$('seoSetup').hidden });
  };
  { const w = way(); w.draw(); ok('…the page draws its own search preview without asking for it', w.added.length === 0);
    w.press(); w.press(); const busy = w.$('btnSeoSetup').attrs['aria-busy'] === 'true' && !w.open(); await w.comes();
    ok('the button pressed twice on a slow line: the file is asked for once, at an address with a number, and the sheet opens with the keyboard in it', busy && w.added.length === 1 && /^\/presence-search-setup\.js\?v=\d+$/.test(w.added[0].src) && w.open() && doc.activeElement === w.$('sw-name') && w.$('sw-name').value === 'Bright Pipes' && !w.said.length, JSON.stringify([busy, w.added.map((s) => s.src), w.open(), w.said]));
    const n = w.drawn; w.draw(); const again = w.drawn > n; w.$('swCancel').fire('click'); w.draw(); w.press(); ok('…drawn again with the page while it is open, and opened again at once', again && w.open() && w.added.length === 1 && JSON.stringify(given.sort()) === '["open","paint"]', JSON.stringify([again, given])); }
  { const w = way(); w.press(); w.press(); await w.fails(); const told = w.said.length === 1 && w.said[0][1] === true && w.said[0][0] === 'Part of the editor didn’t load. Check your connection and try again, or refresh the page.' && !w.open() && doc.activeElement === w.$('btnSeoSetup');
    w.press(); await w.comes(); ok('no connection, or a tab from before a release: said once, in a sentence, and the next press opens it', told && w.added.length === 2 && w.open() && w.said.length === 1, JSON.stringify(w.said)); }
  { const w = way(); w.press(); w.$('btnSeoSetup').away = true; await w.comes(); ok('the tab left before the file comes: the sheet doesn’t open by itself', !w.open() && !w.said.length); }
}

// ═══ presence-coming-soon.js, the sheet of a Coming soon page, which presence-core.js loads when it's opened (item 1171) ═══
{
  const file = Deno.readTextFileSync(new URL('presence-coming-soon.js', ROOT)), L = parse(file), said = [], given = [], loose = new Set();
  walk.simple(L, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'soon' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsComingSoon') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = L.body[L.body.length - 1];
  ok('the Coming soon sheet’s part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…declares nothing in the scope the parts share, and hands out its opening alone', declared(L).all.size === 0 && L.body.length === 2 && JSON.stringify(given) === '["open"]', [...declared(L).all, ...given].join(', '));
  const see = (n, _s, anc) => { if (!iBrowser.has(n.name) && !dc.all.has(n.name) && !shadowed(anc, n.name)) loose.add(n.name); };
  walk.ancestor(L, { Identifier: see, VariablePattern: see });
  ok('…every name it takes is the core’s, never Edit mode’s, which may not be in yet', loose.size === 0, [...loose].slice(0, 12).join(', '));
  // Run: the card with the site's status, its button, the core's own loader, and this file as it comes
  const { doc, El } = await import('./mini_dom.mjs');
  Object.defineProperty(El.prototype, 'offsetParent', { configurable: true, get() { return this.away ? null : doc.body; } });
  El.prototype.showModal ??= function () { this.open = true; }; El.prototype.close ??= function () { this.open = false; };
  const pieces = [topConst(C, 'DDS_BOX_FOR'), topConst(C, 'el'), ...['ddsPartIn', 'ddsPart', 'ddsNoPart', 'ddsBox', 'renderSiteStatus'].map((n) => topFn(C, n))].map(nodeText).join('\n');
  const way = () => {
    doc.body = new El('body'); doc.activeElement = doc.body; const card = new El('div'); card.id = 'siteStatusCard'; doc.body.append(card);
    const added = [], toasts = [], sent = [], window = {}, w = {}, none = () => {}, box = () => doc.body.querySelector('dialog'), $ = (id) => doc.body.querySelector('#' + id);
    const page = { body: doc.body, get activeElement() { return doc.activeElement; }, createElement: (t) => (t === 'script' ? { remove: none } : new El(t)), createTextNode: (t) => t, head: { appendChild: (x) => added.push(x) }, querySelector: (q) => (q === 'dialog[open]' ? (box() && box().open ? box() : null) : doc.body.querySelector(q.replace('dialog.cs-sheet', '.cs-sheet'))) };
    const draw = new Function('window', 'document', '$', 'toast', 'api', 'coming', 'none', `const DDS_PART_AT = {}, S = { site: { netlify_site_id: 'n1' } }; let UNDO_PREV = null, UNDO_ASKING = false; const nice = (e) => e.message, closeTodoPanel = none, openRitual = none, siteBringOnline = none, siteTakeOffline = none, siteSetPassword = none, undoThisPublish = none, undoPrevious = none, refreshSiteStatus = none, siteLiveUrl = () => '';
      ${srcDecl}\n${pieces}\ncoming((src) => eval(src)); return renderSiteStatus;`)(window, page, $, (m, bad) => toasts.push([m, !!bad]), async (m, r, b) => { sent.push([m, r, b]); return { data: m === 'GET' ? { coming_soon: null, contact: { phone: '555-0100' } } : { message: 'It is up.' } }; }, (f) => { w.run = f; }, none);
    draw(); return Object.assign(w, { $, box, added, toasts, sent, draw, press: () => { $('siteSoonBtn').focus(); $('siteSoonBtn').fire('click'); }, comes: async () => { w.run(file); added.at(-1).onload(); for (let i = 0; i < 4; i++) await tick(); }, fails: async () => { added.at(-1).onerror(); await tick(); } });
  };
  { const w = way(); ok('the status card draws its Coming soon button without asking for the file', !!w.$('siteSoonBtn') && !w.added.length);
    w.press(); w.press(); const busy = w.$('siteSoonBtn').attrs['aria-busy'] === 'true' && !w.box(); await w.comes();
    ok('pressed twice on a slow line: the file is asked for once, at an address with a number, and one sheet opens with the keyboard in its line', busy && w.added.length === 1 && /^\/presence-coming-soon\.js\?v=\d+$/.test(w.added[0].src) && doc.body.querySelectorAll('.cs-sheet').length === 1 && doc.activeElement === w.$('csLine') && !w.toasts.length && w.sent.length === 1, JSON.stringify([busy, w.added.map((x) => x.src), doc.body.querySelectorAll('.cs-sheet').length, w.toasts, w.sent]));
    w.$('csLine').value = 'Opening in March.'; w.box().querySelector('form').fire('submit'); for (let i = 0; i < 4; i++) await tick();
    ok('…what is written there is sent, and the sheet closes', JSON.stringify(w.sent.at(-1)) === '["POST","/site/coming-soon",{"line":"Opening in March.","phone":true,"email":false,"list":false}]' && !w.box() && JSON.stringify(w.toasts) === '[["It is up.",false]]', JSON.stringify([w.sent.at(-1), w.toasts])); }
  { const w = way(); w.press(); await w.fails(); const told = w.toasts.length === 1 && w.toasts[0][1] === true && /^Part of the editor didn’t load\./.test(w.toasts[0][0]) && !w.box();
    w.press(); w.draw(); await w.comes(); ok('no connection: said once, in a sentence, and the next press opens it, though the card was drawn again meanwhile', told && w.added.length === 2 && !!w.box() && w.toasts.length === 1, JSON.stringify([told, w.toasts])); }
}

// ═══ presence-old-addresses.js, the sheet of an old website's addresses, which presence-core.js loads when it's opened (item 1171) ═══
{
  const file = Deno.readTextFileSync(new URL('presence-old-addresses.js', ROOT)), L = parse(file), said = [], given = [], loose = new Set();
  walk.simple(L, { AssignmentExpression(x) {
    if (x.left.type !== 'MemberExpression') return;
    if (x.left.computed && x.left.property.value === 'old' && x.right.value === true) said.push(x);
    if (x.left.object.name === 'window' && x.left.property.name === 'ddsOldAddresses') given.push(...x.right.properties.map((p) => p.key.name));
  } });
  const end = L.body[L.body.length - 1];
  ok('the old addresses’ part marks itself in once, with its last statement', said.length === 1 && end.type === 'ExpressionStatement' && end.expression === said[0]);
  ok('…declares nothing in the scope the parts share, and hands out its opening alone', declared(L).all.size === 0 && L.body.length === 2 && JSON.stringify(given) === '["open"]', [...declared(L).all, ...given].join(', '));
  const see = (n, _s, anc) => { if (!iBrowser.has(n.name) && !dc.all.has(n.name) && !shadowed(anc, n.name)) loose.add(n.name); };
  walk.ancestor(L, { Identifier: see, VariablePattern: see });
  ok('…every name it takes is the core’s, never Edit mode’s, which may not be in yet', loose.size === 0, [...loose].slice(0, 12).join(', '));
  // Run: the move's card and the tools row, their buttons, the core's own loader, and this file as it comes
  const { doc, El } = await import('./mini_dom.mjs');
  El.prototype.showModal ??= function () { this.open = true; }; El.prototype.close ??= function () { this.open = false; }; El.prototype.click ??= function () { this.fire('click'); };
  const pieces = [...['DDS_BOX_FOR', 'el', 'icoBtn', 'SV_TOOLS', 'RDX_SEQ', 'openOldAddresses'].map((n) => topConst(C, n)), ...['ddsPartIn', 'ddsPart', 'ddsNoPart', 'ddsBox', 'renderMoveCard', 'moveStepAction', 'renderSvTools', 'svOpenTool', 'svDialog', 'redirectsManager', 'redirectsImport'].map((n) => topFn(C, n))].map(nodeText).join('\n');
  const way = () => {
    doc.body = new El('body'); doc.activeElement = doc.body; const view = new El('section'); view.id = 'view-search'; doc.body.append(view);
    for (const [id, tag] of [['mvCard', 'section'], ['mvH', 'h3'], ['mvN', 'span'], ['mvBody', 'div'], ['svTools', 'div']]) { const n = new El(tag); n.id = id; (id === 'svTools' || id === 'mvCard' ? view : doc.body.querySelector('#mvCard')).append(n); }
    const added = [], toasts = [], sent = [], window = {}, w = {}, none = () => {}, all = () => doc.body.querySelectorAll('dialog'), $ = (id) => doc.body.querySelector('#' + id);
    const page = { body: doc.body, get activeElement() { return doc.activeElement; }, createElement: (t) => (t === 'script' ? { remove: none } : new El(t)), createTextNode: (t) => t, head: { appendChild: (x) => added.push(x) }, querySelector: (q) => (q === 'dialog[open]' ? all().find((d) => d.open) || null : doc.body.querySelector(q)) };
    const read = { '/redirects/old': { ready: true, host: 'old.example', total: 2, live: true, counts: { page: 1, none: 1 }, checked: {}, pages: [{ path: '/about/', now: 'page' }, { path: '/menus/', now: 'none' }] }, '/redirects/missed': { rows: [{ path: '/gone', people: 2, tries: 3, suggest: '/about/' }] }, '/redirects': [] };
    const draw = new Function('window', 'document', '$', 'toast', 'api', 'coming', 'none', `const DDS_PART_AT = {}, S = { site: {} }, uiIcon = () => '', loadSearch = none, loadMoveCard = none, scheduleChangesRefresh = none, googleWaits = none, nice = (e) => e.message, ddsOldAddresses = { open: (o) => window.ddsOldAddresses.open(o) };
      let SV = { tools: { redirects: 0 } }, MOVE = { host: 'old.example', done: 0, total: 3, steps: [{ key: 'list', state: 'todo', title: 'Keep the list', words: '' }, { key: 'forwards', state: 'todo', title: 'Forward each', words: '' }, { key: 'check', state: 'todo', title: 'Check', words: '' }] };
      ${srcDecl}\n${pieces}\ncoming((src) => eval(src)); return () => { renderMoveCard(); renderSvTools(); };`)(window, page, $, (m, bad) => toasts.push([m, !!bad]), async (m, r, b) => { sent.push([m, r, b]); return { data: r === '/redirects/old/check' ? { checked: b.paths.map((x) => ({ path: x, check: 'page' })) } : read[r] }; }, (f) => { w.run = f; }, none);
    draw(); const buttons = () => doc.body.querySelectorAll('button'), named = (t) => buttons().find((b) => b.textContent.includes(t)), some = async () => { for (let i = 0; i < 8; i++) await tick(); };
    return Object.assign(w, { view, all, named, added, toasts, sent, draw, press: (t) => { named(t).focus(); named(t).fire('click'); }, comes: async () => { w.run(file); added.at(-1).onload(); await some(); }, fails: async () => { added.at(-1).onerror(); await tick(); } });
  };
  const heads = (d) => d.querySelectorAll('h2').map((h) => h.textContent).join();
  { const w = way(); ok('the move’s card and the tools row are drawn without asking for the file', !!w.named('Forward them') && !!w.named('Old addresses') && !w.added.length);
    w.press('Forward them'); w.press('Forward them'); const busy = w.named('Forward them').attrs['aria-busy'] === 'true' && !w.all().length; await w.comes(); const d = w.all()[0];
    ok('pressed twice on a slow line: the file is asked for once, at an address with a number, and one sheet opens', busy && w.added.length === 1 && /^\/presence-old-addresses\.js\?v=\d+$/.test(w.added[0].src) && w.all().length === 1 && d.open && heads(d) === 'Old page addresses' && !w.toasts.length && !w.named('Forward them').attrs['aria-busy'], JSON.stringify([busy, w.added.map((x) => x.src), w.all().length, w.toasts]));
    ok('…with what the press asked for: the addresses with nowhere to go', d.querySelectorAll('.oa-path').map((x) => x.textContent).join() === '/menus/,/gone' && /2 page addresses of old\.example/.test(d.textContent), d.querySelectorAll('.oa-path').map((x) => x.textContent).join()); }
  { const w = way(); w.press('Keep its page list'); await w.comes(); const d = w.all()[0];
    ok('Keep its page list: the box for a whole list is open, with the keyboard on Read its pages', d.querySelector('.rdx-open').attrs['aria-expanded'] === 'true' && doc.activeElement.textContent === 'Read its pages', doc.activeElement.textContent); }
  { const w = way(); w.press('Check every old address'); await w.comes(); ok('Check every old address: each one is checked at once', JSON.stringify(w.sent.find((x) => x[0] === 'POST')) === '["POST","/redirects/old/check",{"paths":["/about/","/menus/"]}]' && w.toasts.some(([m]) => /^Checked 2 old addresses/.test(m)), JSON.stringify([w.sent, w.toasts])); }
  { const w = way(); w.press('Old addresses'); const busy = w.named('Old addresses').attrs['aria-busy']; await w.comes(); ok('the tools row’s Old addresses opens it too, with every address', busy === 'true' && w.all().length === 1 && w.all()[0].querySelectorAll('.oa-path').length === 3, JSON.stringify([busy, w.all().length])); }
  { const w = way(); w.press('Forward them'); await w.fails(); const told = w.toasts.length === 1 && w.toasts[0][1] === true && /^Part of the editor didn’t load\./.test(w.toasts[0][0]) && !w.all().length;
    w.press('Forward them'); w.draw(); await w.comes(); ok('no connection: said once, in a sentence, and the next press opens it, though the card was drawn again meanwhile', told && w.added.length === 2 && w.all().length === 1 && w.toasts.length === 1, JSON.stringify([told, w.toasts, w.all().length])); }
  { const w = way(); w.press('Forward them'); w.view.away = true; await w.comes(); ok('the tab left before the file comes: the sheet doesn’t open by itself', !w.all().length && !w.toasts.length); }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
