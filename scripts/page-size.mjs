#!/usr/bin/env node
// ── Page size budget (builder item 506) ──────────────────────────────────────────────────────────
// The review of Nov 29 2026 found the app's pages 5 to 20% heavier in one week, with nothing to stop
// it: the editor's first visit went from 493 to 533 kB. This builds the pages as Netlify does
// (scripts/build-public.sh), measures each part a first visit loads, compressed as browsers receive
// it, and fails when a part is more than 5% over its number in scripts/page-size-budget.txt. ci.yml
// runs it on every pull request and every push to main, and the release runs ci.yml as its first
// gate, so a part that grew can't go out unseen. Raising a number is a one-line change in a pull
// request that says why; a failure names the line and what to write on it.
//
//   node scripts/page-size.mjs                    build the pages, measure them, compare
//   node scripts/page-size.mjs --dist <folder>    measure a folder that's already built (BUILD_OUT)
//   node scripts/page-size.mjs --budget <file>    compare with another budget file
//   node scripts/page-size.mjs --json             the result as JSON on stdout, nothing else
//
// The bytes are brotli at quality 6 with a 64 kB window, which is how the app host compresses:
// measured Dec 6 2026 against app.davisdigitalstudio.com serving the same commit, every page and
// script came within 1% of what the host sends (brand.css, under 1 kB, within 2%). Quality 4, which
// scripts/measure/serve-like-netlify.mjs uses, came out 3 to 14% bigger than the host's.
//
// tests/workflows/page_size_test.mjs runs this script: a part 6% over fails, 4% over passes.
import { readFileSync, statSync, readdirSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LIMIT = 5;          // percent a part may grow past its number; more fails
const LOWER_AT = 5;       // percent under its number at which a part is told to lower it

// ── what to do ───────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const KNOWN = new Set(['--dist', '--budget', '--json']);
for (let i = 0; i < args.length; i++) {
  if (!KNOWN.has(args[i])) usage(`unknown argument ${args[i]}`);
  if (args[i] !== '--json' && (i + 1 >= args.length || args[i + 1].startsWith('--'))) usage(`${args[i]} needs a value`);
  if (args[i] !== '--json') i++;
}
function usage(why) {
  console.error(`page-size: ${why}\nUsage: node scripts/page-size.mjs [--dist <built folder>] [--budget <file>] [--json]`);
  process.exit(2);
}
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const AS_JSON = args.includes('--json');
const BUDGET = resolve(opt('--budget') || join(ROOT, 'scripts/page-size-budget.txt'));
const BUDGET_NAME = relative(ROOT, BUDGET).startsWith('..') ? BUDGET : relative(ROOT, BUDGET);
const IN_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
// A pull request can raise its own number; on main and in the release it takes one.
const ON_A_PR = process.env.GITHUB_EVENT_NAME === 'pull_request';

const problems = [];   // anything that stops the check from vouching for the sizes
const parts = [];      // the budget's lines
const owner = new Map();   // file → the part whose line counts it
const result = { ok: false, limit: LIMIT, budget: BUDGET_NAME, parts: [], pages: [], outside: [], problems };

// ── the pages, built as Netlify builds them ──────────────────────────────────────────────────────
let DIST = opt('--dist') ? resolve(opt('--dist')) : null;
let scratch = null;
if (!DIST) {
  scratch = mkdtempSync(join(tmpdir(), 'page-size-'));
  process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
  DIST = join(scratch, 'dist');
  const built = spawnSync('bash', [join(ROOT, 'scripts/build-public.sh')], {
    cwd: ROOT, env: { ...process.env, BUILD_OUT: DIST }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (built.status !== 0) {
    const log = `${built.stdout || ''}${built.stderr || ''}`.trim().split('\n').slice(-20).join('\n');
    problems.push(`The pages wouldn't build (scripts/build-public.sh), so nothing was measured. Its last lines:\n${log || built.error}`);
    finish();
  }
}

// ── the budget ───────────────────────────────────────────────────────────────────────────────────
// Each line: a part's name, its number in bytes, then the files it counts. # starts a comment.
let budgetText = '';
try { budgetText = readFileSync(BUDGET, 'utf8'); } catch (e) { problems.push(`Can't read the budget, ${BUDGET_NAME}: ${e.message}`); finish(); }
budgetText.split(/\r?\n/).forEach((raw, i) => {
  const line = raw.replace(/#.*$/, '').trim();
  if (!line) return;
  const where = `${BUDGET_NAME}, line ${i + 1}`;
  const [name, bytes, ...files] = line.split(/\s+/);
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !/^[1-9][0-9]*$/.test(bytes || '') || !files.length) {
    problems.push(`${where} should be a part's name, its number in bytes, then the files it counts: "${raw.trim()}"`);
    return;
  }
  if (parts.some((p) => p.name === name)) problems.push(`${where}: ${name} has a line already. One line a part.`);
  for (const f of files) {
    if (owner.has(f)) problems.push(`${where}: ${f} is counted on the ${owner.get(f)} line already. Each file counts once.`);
    else owner.set(f, name);
  }
  parts.push({ name, recorded: Number(bytes), files, raw, line: i + 1 });
});
if (!parts.length && !problems.length) problems.push(`${BUDGET_NAME} has no parts.`);

// ── measuring ────────────────────────────────────────────────────────────────────────────────────
const isFile = (p) => { try { return statSync(join(DIST, p)).isFile(); } catch { return false; } };
const bytesOf = new Map();
const read = (p) => { if (!bytesOf.has(p)) bytesOf.set(p, readFileSync(join(DIST, p))); return bytesOf.get(p); };
const sizeOf = new Map();
const compressed = (p) => {
  if (!sizeOf.has(p)) {
    sizeOf.set(p, brotliCompressSync(read(p), {
      params: { [constants.BROTLI_PARAM_QUALITY]: 6, [constants.BROTLI_PARAM_LGWIN]: 16 },
    }).length);
  }
  return sizeOf.get(p);
};

// The built files outside v/, by file name, to tell which file a fingerprinted copy is.
let byName = null;
function plainFiles() {
  if (byName) return byName;
  byName = new Map();
  const walk = (dir) => {
    for (const e of readdirSync(join(DIST, dir), { withFileTypes: true })) {
      const p = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { if (p !== 'v') walk(p); continue; }
      if (!byName.has(e.name)) byName.set(e.name, []);
      byName.get(e.name).push(p);
    }
  };
  walk('');
  return byName;
}
// The file an address on a page stands for: "/shell.js?v=2" is shell.js, and the packed copy
// "/v/<fingerprint>/brand.css" is the file outside v/ with that name, fonts/brand.css.
// scripts/pack-public.mjs writes the two with the same bytes; the same bytes settle it only when
// two files outside v/ share a name.
function fileOf(address) {
  // Read as a browser reads it from a page at the top of the site: "./x.js" and "/a/../x.js" are x.js.
  let path = new URL(address, 'https://app.invalid/').pathname;
  try { path = decodeURIComponent(path); } catch { /* left as written */ }
  path = path.replace(/^\/+/, '');
  const copy = /^v\/[0-9a-f]{12}\/([^/]+)$/.exec(path);
  if (!copy) return path;
  const named = plainFiles().get(copy[1]) || [];
  if (named.length === 1) return named[0];
  const same = isFile(path) ? named.filter((p) => read(p).equals(read(path))) : [];
  return same.length === 1 ? same[0] : (named.includes(copy[1]) ? copy[1] : path);
}

// What a page has the browser fetch with it: scripts with a src, style sheets, and scripts or styles
// it asks for early. Comments and the bodies of scripts and styles are taken out first, so an
// address written inside a script isn't read as a tag.
const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
};
function namedBy(html) {
  const tags = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<script\b[^>]*>)[\s\S]*?<\/script\s*>/gi, '$1')
    .replace(/(<style\b[^>]*>)[\s\S]*?<\/style\s*>/gi, '$1');
  const out = [];
  for (const [, tag, attrs] of tags.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    if (tag.toLowerCase() === 'script') {
      const src = attr(attrs, 'src');
      if (src) out.push(src);
      continue;
    }
    const rel = (attr(attrs, 'rel') || '').toLowerCase().split(/\s+/);
    const as = (attr(attrs, 'as') || '').toLowerCase();
    const href = attr(attrs, 'href');
    if (href && (rel.includes('stylesheet') || rel.includes('modulepreload') || (rel.includes('preload') && (as === 'script' || as === 'style')))) out.push(href);
  }
  return out;
}

for (const part of parts) {
  const files = [];
  for (const f of part.files) {
    if (!isFile(f)) {
      problems.push(`${f}, on the ${part.name} line, isn't in the built pages. If it was renamed or removed, change that line to match.`);
      continue;
    }
    files.push({ file: f, bytes: compressed(f) });
  }
  part.now = files.reduce((n, x) => n + x.bytes, 0);
  part.counted = files;
}

// Every script and style sheet a page here names must be counted on some line.
for (const part of parts) {
  for (const page of part.files.filter((f) => f.endsWith('.html') && isFile(f))) {
    const names = [];
    for (const address of namedBy(read(page).toString('utf8'))) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address)) {
        if (!/^data:/i.test(address)) result.outside.push({ page, address });
        continue;
      }
      const f = fileOf(address);
      if (names.includes(f)) continue;
      names.push(f);
      if (!isFile(f)) problems.push(`${page} names ${address}, which isn't in the built pages, so it can't be measured.`);
      else if (!owner.has(f)) problems.push(`${page} now loads ${f}, which no line counts. Add ${f} to the line of the part it belongs to in ${BUDGET_NAME}, the ${part.name} line if it's this page's alone, and raise that part's number if it goes more than ${LIMIT}% over.`);
    }
    const firstLoad = compressed(page) + names.filter(isFile).reduce((n, f) => n + compressed(f), 0);
    result.pages.push({ page, part: part.name, firstLoad, names });
  }
}

// ── comparing ────────────────────────────────────────────────────────────────────────────────────
const kB = (n) => `${(n / 1000).toFixed(1)} kB`;
const pct = (now, was) => {
  const p = (now / was - 1) * 100;
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;
};
const withNumber = (part, n) => part.raw.trim().replace(new RegExp(`^(${part.name}\\s+)${part.recorded}\\b`), `$1${n}`);
for (const part of parts) {
  part.over = part.now * 100 > part.recorded * (100 + LIMIT);
  part.under = part.now * 100 < part.recorded * (100 - LOWER_AT);
  result.parts.push({
    name: part.name, recorded: part.recorded, now: part.now, change: part.now / part.recorded - 1,
    over: part.over, under: part.under, files: part.counted.map(({ file, bytes }) => ({ file, bytes })),
  });
}
finish();

// ── saying so ────────────────────────────────────────────────────────────────────────────────────
function finish() {
  const over = parts.filter((p) => p.over);
  result.ok = problems.length === 0 && over.length === 0;
  if (AS_JSON) {
    process.stdout.write(`${JSON.stringify(result, null, 1)}\n`);
    process.exit(result.ok ? 0 : 1);
  }
  const say = (s = '') => console.log(s);
  const annotate = (kind, text) => { if (IN_ACTIONS) console.log(`::${kind} title=Page size::${text.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`); };
  const measured = parts.filter((p) => p.counted);
  if (measured.length) {
    say(`Page sizes against ${BUDGET_NAME}, as browsers receive them: packed, then brotli as the app host sends it.`);
    say();
    const w = Math.max(4, ...measured.map((p) => p.name.length));
    say(`  ${'part'.padEnd(w)}  ${'number'.padStart(9)}  ${'now'.padStart(9)}  ${'change'.padStart(7)}`);
    for (const p of measured) {
      const flag = p.over ? `  more than ${LIMIT}% over` : p.under ? '  under: lower its number' : '';
      say(`  ${p.name.padEnd(w)}  ${kB(p.recorded).padStart(9)}  ${kB(p.now).padStart(9)}  ${pct(p.now, p.recorded).padStart(7)}${flag}`);
    }
    if (result.pages.length) {
      say();
      say('First load of each page, with the scripts and style sheets it names (fonts and pictures not counted):');
      say(`  ${result.pages.map((x) => `${x.page} ${kB(x.firstLoad)}`).join(', ')}`);
    }
    for (const x of result.outside) say(`Not counted: ${x.page} loads ${x.address} from another host.`);
  }
  for (const p of parts.filter((x) => x.under && !x.over)) {
    const text = `${p.name} is ${Math.abs((p.now / p.recorded - 1) * 100).toFixed(1)}% under its number, ${p.now} bytes against ${p.recorded}. Lower the number in ${BUDGET_NAME} so the room doesn't build up: ${withNumber(p, p.now)}`;
    say();
    say(`Note: ${text}`);
    annotate('notice', text);
  }
  for (const text of problems) {
    say();
    say(`FAILED: ${text}`);
    annotate('error', text);
  }
  for (const p of over) {
    const grew = (p.now / p.recorded - 1) * 100;
    const head = `${p.name} grew ${grew.toFixed(1)}% past its number: ${kB(p.recorded)} to ${kB(p.now)}, ${kB(p.now - p.recorded)} more. A part may grow ${LIMIT}%.`;
    const raise = ON_A_PR
      ? `If that's on purpose, raise its number in ${BUDGET_NAME}, in this pull request, and say why in the pull request's description. The line becomes:`
      : `If that's on purpose, raise its number in ${BUDGET_NAME} in a pull request that says why. The line becomes:`;
    say();
    say(`FAILED: ${head}`);
    say(`  It counts ${p.counted.map(({ file, bytes }) => `${file} ${kB(bytes)}`).join(', ')}.`);
    say(`  ${raise}`);
    say(`    ${withNumber(p, p.now)}`);
    say(`  If not, make it smaller: load what a first visit doesn't need when it's first opened.`);
    annotate('error', `${head} ${raise} ${withNumber(p, p.now)}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY && measured.length) {
    const rows = measured.map((p) => `| ${p.name} | ${kB(p.recorded)} | ${kB(p.now)} | ${pct(p.now, p.recorded)} | ${p.over ? `**more than ${LIMIT}% over**` : p.under ? 'under: lower its number' : 'ok'} |`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
      `### Page sizes (builder item 506): ${result.ok ? `every part within ${LIMIT}% of its number` : 'failed'}`, '',
      '| Part | Number | Now | Change | |', '|---|---:|---:|---:|---|', ...rows, '',
      `Numbers in \`${BUDGET_NAME}\`. Raising one is a one-line change in a pull request that says why.`, '',
    ].join('\n'));
  }
  say();
  if (result.ok) say(`Every part is within ${LIMIT}% of its number (${parts.length} parts).`);
  else say(`Page sizes: failed. ${over.length ? `${over.map((p) => p.name).join(', ')} grew more than ${LIMIT}%. ` : ''}${problems.length ? `${problems.length} problem${problems.length > 1 ? 's' : ''} above.` : ''}`.trim());
  process.exit(result.ok ? 0 : 1);
}
