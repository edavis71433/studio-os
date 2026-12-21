// ── Fixed waits in the browser tests can only get fewer (builder item 767) ─────
//   deno run --allow-read --allow-env tests/presence/fixed_waits_ratchet_test.mjs
// page.waitForTimeout(400) is a guess: too short on a slow machine, and the test fails now and then; too long, and every
// run pays for it. Builder item 108 built the cure, settled(page), which waits until the page has nothing left to do,
// and new guesses kept arriving. tests/presence/fixed_waits_allowed.json holds how many each file had on Dec 21 2026.
// A file may not have more, a new file may have none, and when one goes its number goes down with it.
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const ALLOWED = JSON.parse(Deno.readTextFileSync(new URL('./fixed_waits_allowed.json', import.meta.url)));

/** What is wrong with these files against the list, a line each. Pure. */
export function waitsWrong(files, allowed) {
  const out = [];
  for (const [name, src] of Object.entries(files)) {
    const n = (src.match(/\bwaitForTimeout\(/g) || []).length, may = allowed[name] || 0;
    if (n > may) out.push(`${name} has ${n} fixed waits and may have ${may}. Wait for what the test needs: settled(page) from helpers/app.ts, or an expect on what appears.`);
    else if (n < may) out.push(`${name} has ${n} fixed waits now, down from ${may}. Write ${n || 'nothing (take its line out)'} in fixed_waits_allowed.json, so it can't go back up.`);
  }
  for (const name of Object.keys(allowed)) if (!(name in files)) out.push(`${name} is on the list and is gone. Take its line out of fixed_waits_allowed.json.`);
  return out;
}
const two = 'await page.waitForTimeout(400); await p.waitForTimeout(50);';
ok('as listed is fine', waitsWrong({ 'a.spec.ts': two, 'b.spec.ts': 'await settled(page);' }, { 'a.spec.ts': 2 }).length === 0);
ok('one more is refused, and it says what to do instead', /a\.spec\.ts has 2 fixed waits and may have 1.*settled\(page\)/.test(waitsWrong({ 'a.spec.ts': two }, { 'a.spec.ts': 1 })[0] || ''));
ok('a new file may have none', waitsWrong({ 'new.spec.ts': two }, {}).length === 1);
ok('one fewer has to lower the number', /down from 3/.test(waitsWrong({ 'a.spec.ts': two }, { 'a.spec.ts': 3 })[0] || ''));
ok('a file that is gone leaves the list', /is gone/.test(waitsWrong({}, { 'a.spec.ts': 1 })[0] || ''));

const files = {};
const walk = (dir, at) => { for (const e of Deno.readDirSync(dir)) { if (e.isDirectory) walk(new URL(`${e.name}/`, dir), `${at}${e.name}/`); else if (e.name.endsWith('.ts')) files[at + e.name] = Deno.readTextFileSync(new URL(e.name, dir)); } };
walk(new URL('../e2e/', import.meta.url), '');
const wrong = waitsWrong(files, ALLOWED);
ok(`the browser tests hold to the list: ${Object.values(ALLOWED).reduce((a, b) => a + b, 0)} fixed waits, and only fewer from here`, Object.keys(files).length > 100 && wrong.length === 0, wrong.slice(0, 6).join(' | '));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
