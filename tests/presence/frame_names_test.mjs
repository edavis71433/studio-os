// ── A page keeps its rules off the shared frame (Dec 22 2026) ──
//   deno run --allow-read --allow-env tests/presence/frame_names_test.mjs
//
// The bars, the phone's Menu, the search box, the bell's list, "Due today", Help and the tour are the same on every page,
// and their parts have short class names that a page may use too. A page that styles such a name bare (.tile{...}) styles
// the frame with it, wherever the frame says nothing itself. It happened on ten pages: Sharing's own .tile is 34 points
// wide, so every place in the Menu was a sliver there; a customer's page made .dl a grid, and the names in the Menu stood
// one letter to a line; Usage's .open gave the opened Menu ends so round that its lower corners were cut off; the dots on
// Files cut the count on the bell. So for the names below a page says whose they are: .tile:where(span), .dl:where(div),
// .body:where(#main *). :where() adds no weight, so the page's other rules win and lose as before.
import { readFileSync, readdirSync } from 'node:fs';

const NAMES = ['ask', 'body', 'dl', 'dot', 'dots', 'dt', 'dw', 'open', 'rl', 'sel', 'tile'];

let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };

const frame = readFileSync('shell.js', 'utf8');
for (const n of NAMES) ok(`the frame still has a .${n}`, new RegExp(`(class="|className = '|classList\\.(add|toggle)\\(')([^"'+]*[ ])?${n}[ "']| ${n}'`).test(frame), 'take it off the list');

/** A rule's selectors, one by one: a comma inside brackets doesn't part them. */
const parts = (list) => { const out = ['']; let deep = 0; for (const c of list) { if (c === '(') deep++; if (c === ')') deep--; if (c === ',' && !deep) out.push(''); else out[out.length - 1] += c; } return out.map((s) => s.trim()); };
const bare = new RegExp(`^\\.(${NAMES.join('|')})(::?[a-z-]+(?!\\())*$`);
const pages = readdirSync('.').filter((f) => f.endsWith('.html')).map((f) => [f, readFileSync(f, 'utf8')]).filter(([, t]) => t.includes('src="/shell.js"'));
ok(`the pages with the frame were found (${pages.length})`, pages.length > 25);
for (const [f, t] of pages) {
  const css = [...t.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => parts(m[1])).filter((s) => bare.test(s));
  ok(`${f} styles none of them bare`, !found.length, `${[...new Set(found)].join(', ')}: say whose it is, as in .tile:where(span)`);
}

console.log(`\n════ FRAME NAMES: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
