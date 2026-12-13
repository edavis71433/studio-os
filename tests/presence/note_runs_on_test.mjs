// ── A note that runs on into code (sixth full review, Dec 13 2026, report 01 finding 1) ──
// On Dec 8 a note was typed into the middle of a line in the Image + text panel:
//   const o = { … };   // item 643: left is the default, kept only once chosen const L = …; if (L && U) o.button = …;
// Everything after the // became part of the note, so the panel's save never carried the
// section's button, and the next publish took it off the live site. Nothing failed: the script
// still parsed. This reads every script the app serves and refuses a note written after code on
// the same line that holds a statement of its own: a declaration, or an `if (…) x = …;`, ending
// the line. Notes on lines of their own are left alone (examples of use are written that way).
// Comments are found by the parser, so a // inside a string, an address or a pattern is not one.
//   deno run --allow-read --allow-env --allow-net tests/presence/note_runs_on_test.mjs
import * as acorn from 'https://cdn.jsdelivr.net/npm/acorn@8.14.0/dist/acorn.mjs';

const ROOT = new URL('../../', import.meta.url);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// a statement that ends the note: `const x = …;` / `let x = …;` / `var x = …;`, or `; if (…) x = …;`
const SWALLOWED = [
  /\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*\S.*;\s*$/,
  /;\s*if\s*\(.+\)\s*[A-Za-z_$][\w$.[\]]*\s*=[^=].*;\s*$/,
];

/** The notes in `src` written after code on the same line that swallowed a statement. */
export function runOnNotes(src) {
  const notes = [];
  const opts = { ecmaVersion: 2023, allowHashBang: true, onComment: (block, text, start) => { if (!block) notes.push({ text, start }); } };
  try { acorn.parse(src, { ...opts, sourceType: 'script' }); }
  catch { notes.length = 0; acorn.parse(src, { ...opts, sourceType: 'module' }); }
  const bad = [];
  for (const { text, start } of notes) {
    const lineStart = src.lastIndexOf('\n', start - 1) + 1;
    if (!src.slice(lineStart, start).trim()) continue;   // a note on a line of its own
    if (SWALLOWED.some((re) => re.test(text))) bad.push({ line: src.slice(0, start).split('\n').length, text: text.trim().slice(0, 160) });
  }
  return bad;
}

// The check itself, on the line as it was on main 6a7cfd84 and as it is now.
const BROKEN = 'const o = { type: "image_text" };   // item 643: left is the default, kept only once chosen const L = bl.value.trim(), U = bu.value.trim(); if (L && U) o.button = { label: L, url: U };\n';
const FIXED = '// item 643: left is the default, kept only once chosen\nconst o = { type: "image_text" };\nconst L = bl.value.trim(), U = bu.value.trim(); if (L && U) o.button = { label: L, url: U };\n';
ok('the line that lost the Image + text button is caught', runOnNotes(BROKEN).length === 1);
ok('the same line, mended, passes', runOnNotes(FIXED).length === 0);
ok('a note on its own line that shows how to use a helper passes', runOnNotes('//   const ADD = window.ddsAddCustomer.mount({ toast(msg) });\nlet a = 1;\n').length === 0);
ok('a // inside a pattern or a string is not a note', runOnNotes('const u = /^https?:\\/\\//.test(s) ? s : ""; const h = "http://x.example/a;const y = 2;";\n').length === 0);
ok('an ordinary note after code passes', runOnNotes('const a = 1;   // the default: one, as the list starts\nif (a) b = 2;   // when a is set, b follows; see item 12\n').length === 0);

// Every script the app serves: the root .js files (the editor's parts among them).
const files = [...Deno.readDirSync(ROOT)].filter((e) => e.isFile && e.name.endsWith('.js')).map((e) => e.name).sort();
ok('the editor scripts are among the files read', files.includes('presence-core.js') && files.includes('presence-edit.js'), files.join(', '));
for (const f of files) {
  const bad = runOnNotes(Deno.readTextFileSync(new URL(f, ROOT)));
  ok(`${f}: no note runs on into code`, bad.length === 0, bad.map((b) => `line ${b.line}: // ${b.text}`).join(' | '));
}

console.log(`\nnote_runs_on_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
