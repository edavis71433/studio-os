// ── Builder item 506: the page size budget. A part 6% over its number fails; 4% over passes ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/page_size_test.mjs
// Runs the real check, scripts/page-size.mjs, with node:
//   · on stand-in built pages and a stand-in budget, for each of its rules: the 5% line to the
//     byte, a new script that no line counts, a file on two lines, a line naming a file the build
//     lacks, a broken line, a part well under its number, a packed /v/ copy counted as its own
//     file, an address on another host, and a build that fails;
//   · on this commit's own pages, built by scripts/build-public.sh as Netlify builds them, with the
//     budget's own lines: the editor's core grown 6% fails and names editor-core, and grown 4%
//     passes. Needs node and the repository's packages (npm ci), as ci.yml gives it.
// ci.yml runs the check itself on every pull request and push to main (tests/workflows/
// ci_scope_test.mjs holds that), and the release runs ci.yml as its first gate (deploy_gate_test).

const ROOT = new URL('../../', import.meta.url);
const path = (p) => decodeURIComponent(new URL(p, ROOT).pathname);
const SCRIPT = path('scripts/page-size.mjs');
const BUDGET = path('scripts/page-size-budget.txt');
const NODE = Deno.env.get('NODE') || 'node';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// The check, as ci.yml runs it but on the folder and budget given. GitHub's own variables are
// cleared, so a run inside GitHub Actions doesn't write to that run's real summary.
async function check(dist, budget, { json = false, env = {}, node = NODE } = {}) {
  const args = [SCRIPT, ...(dist ? ['--dist', dist] : []), '--budget', budget, ...(json ? ['--json'] : [])];
  const out = await new Deno.Command(node, {
    args, stdout: 'piped', stderr: 'piped', env: { GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', GITHUB_EVENT_NAME: '', ...env },
  }).output();
  const log = text.decode(out.stdout) + text.decode(out.stderr);
  let parsed = null;
  if (json) { try { parsed = JSON.parse(text.decode(out.stdout)); } catch { /* the case says so */ } }
  return { code: out.code, log, json: parsed };
}
const partOf = (r, name) => r.json?.parts.find((p) => p.name === name);

// Noise that doesn't pack or compress, so each character added is about three quarters of a
// byte more: the same seed every run, so a run measures the same bytes every time.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function noise(n, seed) {
  let s = seed >>> 0, out = '';
  for (let i = 0; i < n; i++) {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out += B64[((t ^ (t >>> 14)) >>> 0) & 63];
  }
  return out;
}
const NOISE = noise(40000, 506);

// Grows one file of a built folder until the check measures `part` at least `percent` over
// `base`, by the fewest characters that do it, and returns the part's size then.
async function growTo(dist, budget, file, part, base, percent) {
  const original = await Deno.readFile(`${dist}/${file}`);
  const target = Math.ceil(base * (1 + percent / 100));
  const sizeWith = async (n) => {
    const add = new TextEncoder().encode(file.endsWith('.html') ? `<!--${NOISE.slice(0, n)}-->` : `/*${NOISE.slice(0, n)}*/`);
    const grown = new Uint8Array(original.length + add.length);
    grown.set(original); grown.set(add, original.length);
    await Deno.writeFile(`${dist}/${file}`, grown);
    return partOf(await check(dist, budget, { json: true }), part).now;
  };
  // An estimate a little short, then steps at the rate measured, then halves to the fewest.
  let lo = 0, hi = null, n = Math.floor((target - base) / 0.8), now = await sizeWith(n);
  for (let i = 0; i < 20 && hi === null; i++) {
    if (now >= target) { hi = n; break; }
    lo = n;
    const rate = n > 0 ? Math.max(0.5, (now - base) / n) : 0.75;
    n = n + Math.max(1, Math.ceil((target - now) / rate));
    now = await sizeWith(n);
  }
  if (hi === null) throw new Error(`couldn't grow ${file} to ${percent}%`);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (await sizeWith(mid) >= target) hi = mid; else lo = mid;
  }
  return await sizeWith(hi);
}
const restore = async (dist, file, bytes) => { await Deno.writeFile(`${dist}/${file}`, bytes); };
const withNumbers = (budgetText, sizes) => budgetText.replace(/^([a-z][a-z0-9-]*)(\s+)([0-9]+)(?=\s)/gm, (all, name, gap, _n) => (name in sizes ? `${name}${gap}${sizes[name]}` : all));

// ── Stand-in pages ───────────────────────────────────────────────────────────────────────────────
const dir = await Deno.makeTempDir({ prefix: 'page-size-test-' });
const dist = `${dir}/dist`;
async function put(p, body) {
  await Deno.mkdir(`${dist}/${p}`.replace(/\/[^/]*$/, ''), { recursive: true });
  if (typeof body === 'string') await Deno.writeTextFile(`${dist}/${p}`, body);
  else await Deno.writeFile(`${dist}/${p}`, body);
}
const appJs = `var app="${noise(4000, 4)}";`;
const brandCss = `@font-face{font-family:x;src:url(/fonts/face.woff2)}/*${noise(300, 6)}*/`;
// One page naming a packed copy (/v/…), a file with a ?v=, a vendored library, a relative address,
// an address on another host, a font and an icon (neither counted), an address written inside a script and one
// inside a comment (neither is a tag).
await put('home.html', '<!doctype html><html><head>'
  + '<link rel="preload" href="/fonts/face.woff2" as="font" type="font/woff2" crossorigin>'
  + '<link rel="stylesheet" href="/v/0123456789ab/brand.css">'
  + "<link rel=stylesheet href='/app.css?v=2'>"
  + '<script src="/v/abcdef012345/app.js" defer></script>'
  + '<script src="/vendor/lib-1.0.js"></script>'
  + '<script src="./rel.js" async></script>'
  + '<script src="https://cdn.example.com/x.js" async></script>'
  + '<link rel="icon" href="/favicon.png">'
  + `<script>var later='<script src="/nowhere.js"><\\/script>';document.title="${noise(1500, 2)}";</script>`
  + '<style>body{margin:0}</style></head><body><!-- <script src="/commented.js"></script> -->'
  + `<p>${noise(2000, 3)}</p></body></html>`);
await put('app.js', appJs);
await put('v/abcdef012345/app.js', appJs);
await put('app.css', `.a{background:url(${noise(1200, 5)})}`);
await put('fonts/brand.css', brandCss);
await put('v/0123456789ab/brand.css', brandCss);
await put('vendor/lib-1.0.js', `var lib="${noise(2500, 7)}";`);
await put('later.js', `var later="${noise(800, 8)}";`);
await put('rel.js', `var rel="${noise(500, 10)}";`);
await put('fonts/face.woff2', new TextEncoder().encode(noise(3000, 9)));
await put('favicon.png', new Uint8Array([137, 80, 78, 71]));

const LINES = [
  '# A stand-in budget: a part, its number, its files.',
  'home    NUM  home.html',
  'app     NUM  app.js app.css   # the page\'s own script and styles',
  'brand   NUM  fonts/brand.css',
  'lib     NUM  vendor/lib-1.0.js',
  'later   NUM  later.js',
  'rel     NUM  rel.js',
];
const budget = `${dir}/budget.txt`;
const writeBudget = (sizes, lines = LINES) => Deno.writeTextFile(budget, `${lines.map((l) => l.replace(/^([a-z]+)(\s+)NUM/, (_a, name, gap) => `${name}${gap}${sizes[name] ?? 1}`)).join('\n')}\n`);

await writeBudget({});
const first = await check(dist, budget, { json: true });
const SIZE = Object.fromEntries((first.json?.parts || []).map((p) => [p.name, p.now]));
ok('the check measures every part of the stand-in budget', ['home', 'app', 'brand', 'lib', 'later', 'rel'].every((n) => SIZE[n] > 0), JSON.stringify(SIZE));
const home = first.json?.pages.find((p) => p.page === 'home.html');
ok('a page counts what it names: the packed copy as its own file, the ?v= file, the vendored library, the relative address', home && JSON.stringify(home.names) === JSON.stringify(['fonts/brand.css', 'app.css', 'app.js', 'vendor/lib-1.0.js', 'rel.js']), JSON.stringify(home?.names));
ok('…and not a font, an icon, an address inside a script or inside a comment', home && !home.names.some((f) => /woff2|favicon|nowhere|commented/.test(f)));
ok('a page\'s first load is the page and everything it names', home && home.firstLoad === SIZE.home + SIZE.app + SIZE.brand + SIZE.lib + SIZE.rel, `${home?.firstLoad}`);
ok('an address on another host is reported, not counted', first.json?.outside.length === 1 && first.json.outside[0].address === 'https://cdn.example.com/x.js');
ok('a script that another script loads counts where a line names it', SIZE.later > 0);

// ── Today's sizes pass ───────────────────────────────────────────────────────────────────────────
await writeBudget(SIZE);
const even = await check(dist, budget);
ok('at its numbers, every part passes', even.code === 0 && even.log.includes('Every part is within 5% of its number (6 parts).'), even.log.split('\n').at(-2));
ok('…and the output says another host\'s script isn\'t counted', even.log.includes('Not counted: home.html loads https://cdn.example.com/x.js from another host.'));

// ── 6% over fails, 4% over passes ────────────────────────────────────────────────────────────────
const appBytes = await Deno.readFile(`${dist}/app.js`);
const at6 = await growTo(dist, budget, 'app.js', 'app', SIZE.app, 6);
const grew6 = (at6 / SIZE.app - 1) * 100;
const six = await check(dist, budget, { env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: `${dir}/summary.md`, GITHUB_EVENT_NAME: 'pull_request' } });
ok('a part grown 6% is measured 6% over', grew6 >= 6 && grew6 < 6.1, `${grew6.toFixed(3)}%`);
ok('6% over fails', six.code === 1, `exit ${six.code}`);
ok('…saying which part grew, and by how much', six.log.includes(`FAILED: app grew ${grew6.toFixed(1)}% past its number: ${(SIZE.app / 1000).toFixed(1)} kB to ${(at6 / 1000).toFixed(1)} kB, ${((at6 - SIZE.app) / 1000).toFixed(1)} kB more. A part may grow 5%.`), six.log.split('\n').find((l) => l.startsWith('FAILED')));
ok('…which files it counts', /^ {2}It counts app\.js \d+\.\d kB, app\.css \d+\.\d kB\.$/m.test(six.log));
ok('…and how to raise the number on purpose: the budget file, this pull request, the reason, the line as it should read', six.log.includes(`raise its number in ${budget}, in this pull request, and say why in the pull request's description. The line becomes:`) && six.log.includes(`    app     ${at6}  app.js app.css   # the page's own script and styles`));
ok('…as an error GitHub shows on the pull request', /^::error title=Page size::app grew 6\.\d%25 past its number/m.test(six.log));
ok('…and in the run\'s summary', (await Deno.readTextFile(`${dir}/summary.md`)).includes('| app |') && (await Deno.readTextFile(`${dir}/summary.md`)).includes('**more than 5% over**'));
const sixOnMain = await check(dist, budget, { env: { GITHUB_EVENT_NAME: 'push' } });
ok('on main or in the release, it says to raise the number in a pull request that says why', sixOnMain.code === 1 && sixOnMain.log.includes(`raise its number in ${budget} in a pull request that says why. The line becomes:`));

await restore(dist, 'app.js', appBytes);
const at4 = await growTo(dist, budget, 'app.js', 'app', SIZE.app, 4);
const grew4 = (at4 / SIZE.app - 1) * 100;
const four = await check(dist, budget);
ok('a part grown 4% is measured 4% over', grew4 >= 4 && grew4 < 4.1, `${grew4.toFixed(3)}%`);
ok('4% over passes', four.code === 0 && !four.log.includes('FAILED'), `exit ${four.code}`);

// The line, to the byte: exactly 5% over passes, a byte more fails.
const at5 = Math.ceil(at4 * 100 / 105);
await writeBudget({ ...SIZE, app: at5 });
ok('exactly 5% over its number passes', (await check(dist, budget)).code === 0, `${at4} against ${at5}`);
await writeBudget({ ...SIZE, app: at5 - 1 });
const past = await check(dist, budget);
ok('…and one byte more fails', past.code === 1 && past.log.includes('FAILED: app grew 5.'), `${at4} against ${at5 - 1}`);
await restore(dist, 'app.js', appBytes);

// ── Well under: a note to lower the number, not a failure ────────────────────────────────────────
await writeBudget({ ...SIZE, app: Math.round(SIZE.app * 1.2) });
const under = await check(dist, budget, { env: { GITHUB_ACTIONS: 'true' } });
ok('a part well under its number passes', under.code === 0);
ok('…with a note to lower the number, and the line as it should read', under.log.includes('Note: app is 16.7% under its number') && under.log.includes(`app     ${SIZE.app}  app.js app.css`) && /^::notice title=Page size::app is 16\.7%25 under/m.test(under.log));

// ── The rules that keep the budget whole ─────────────────────────────────────────────────────────
await writeBudget(SIZE, LINES.map((l) => l.replace('app.js app.css', 'app.css')));
const uncounted = await check(dist, budget);
ok('a page that loads a script no line counts fails', uncounted.code === 1);
ok('…naming the page, the script and the line to add it to', uncounted.log.includes(`FAILED: home.html now loads app.js, which no line counts. Add app.js to the line of the part it belongs to in ${budget}, the home line if it's this page's alone`));

await writeBudget(SIZE, [...LINES, 'again   NUM  app.css']);
const twice = await check(dist, budget);
ok('a file on two lines fails, since each file counts once', twice.code === 1 && twice.log.includes('app.css is counted on the app line already. Each file counts once.'));

await writeBudget(SIZE, [...LINES, 'gone    NUM  retired.js']);
const gone = await check(dist, budget);
ok('a line naming a file the build lacks fails, saying to change the line', gone.code === 1 && gone.log.includes('retired.js, on the gone line, isn\'t in the built pages.'));

await writeBudget(SIZE, [...LINES, 'broken  12kB  app.css', 'home    NUM  later.js']);
const broken = await check(dist, budget);
ok('a line that isn\'t a name, a number and files fails, naming its line', broken.code === 1 && broken.log.includes(`${budget}, line 8 should be a part's name, its number in bytes, then the files it counts`));
ok('…and so does a part with two lines', broken.log.includes(`${budget}, line 9: home has a line already.`));

const missing = await check(dist, `${dir}/no-such-budget.txt`);
ok('a budget that can\'t be read fails', missing.code === 1 && missing.log.includes('Can\'t read the budget'));

// A build that fails: build-public.sh finds a node that always fails, so nothing is measured and
// the run says so. The check itself runs on the real node, named by its full path.
const nodeAt = text.decode((await new Deno.Command('bash', { args: ['-c', `command -v "${NODE}"`], stdout: 'piped' }).output()).stdout).trim();
await Deno.mkdir(`${dir}/failing-bin`);
await Deno.writeTextFile(`${dir}/failing-bin/node`, '#!/bin/sh\necho "a stand-in node that fails" >&2\nexit 1\n');
await Deno.chmod(`${dir}/failing-bin/node`, 0o755);
const noBuild = await check(null, BUDGET, { node: nodeAt, env: { PATH: `${dir}/failing-bin:/usr/bin:/bin` } });
ok('a build that fails fails the check, and says nothing was measured', noBuild.code === 1 && noBuild.log.includes("The pages wouldn't build (scripts/build-public.sh), so nothing was measured."), noBuild.log.split('\n').find((l) => l.startsWith('FAILED')));

// ── This commit's own pages ──────────────────────────────────────────────────────────────────────
const real = `${dir}/real`;
const built = await new Deno.Command('bash', {
  args: [path('scripts/build-public.sh')], stdout: 'piped', stderr: 'piped', env: { BUILD_OUT: real },
}).output();
ok('this commit\'s pages build as Netlify builds them', built.code === 0, built.code ? text.decode(built.stderr).slice(-300) : '');
const ownText = await Deno.readTextFile(BUDGET);
const own = await check(real, BUDGET, { json: true });
ok('the budget counts the Reviews page, which the editor loads when it\'s opened', !!own.json?.parts.some((p) => p.name === 'editor-reviews' && p.files.some((f) => f.file === 'presence-reviews.js')));
ok('the budget\'s lines read without a problem, and count every script and style sheet its pages name', own.json && own.json.problems.length === 0, own.json?.problems.join(' | '));
ok('the budget covers the editor, the dashboard, the sales pages, the client portal and the shared files', ['presence.html', 'presence-core.js', 'presence-edit.js', 'presence-pages.js', 'presence-tools.js', 'presence-import.js', 'presence-search-setup.js', 'presence-coming-soon.js', 'presence-old-addresses.js', 'agency.html', 'pipeline.html', 'crm.html', 'client.html', 'shell.js', 'shell.css'].every((f) => own.json?.parts.some((p) => p.files.some((x) => x.file === f))));
// The budget's own lines, at today's sizes, so this proves the rule and not today's numbers.
const NOW = Object.fromEntries((own.json?.parts || []).map((p) => [p.name, p.now]));
const realBudget = `${dir}/real-budget.txt`;
await Deno.writeTextFile(realBudget, withNumbers(ownText, NOW));
const coreOnly = `${dir}/core-budget.txt`;
await Deno.writeTextFile(coreOnly, ownText.split('\n').filter((l) => /^editor-core\s/.test(l)).map((l) => withNumbers(l, NOW)).join('\n'));
ok('at today\'s sizes, this commit\'s pages pass', (await check(real, realBudget)).code === 0);

const coreBytes = await Deno.readFile(`${real}/presence-core.js`);
const core6 = await growTo(real, coreOnly, 'presence-core.js', 'editor-core', NOW['editor-core'], 6);
const real6 = await check(real, realBudget);
const realGrew6 = (core6 / NOW['editor-core'] - 1) * 100;
ok('the editor\'s core grown 6% fails', real6.code === 1 && realGrew6 >= 6 && realGrew6 < 6.1, `${realGrew6.toFixed(3)}%, exit ${real6.code}`);
ok('…naming editor-core and only it', real6.log.includes(`FAILED: editor-core grew ${realGrew6.toFixed(1)}% past its number`) && real6.log.split('\n').filter((l) => l.startsWith('FAILED')).length === 1);
ok('…with its line as it should read', real6.log.includes(`raise its number in ${realBudget}`) && new RegExp(`^ {4}editor-core +${core6} +presence-core\\.js$`, 'm').test(real6.log));
await restore(real, 'presence-core.js', coreBytes);
const core4 = await growTo(real, coreOnly, 'presence-core.js', 'editor-core', NOW['editor-core'], 4);
const real4 = await check(real, realBudget);
const realGrew4 = (core4 / NOW['editor-core'] - 1) * 100;
ok('the editor\'s core grown 4% passes', real4.code === 0 && realGrew4 >= 4 && realGrew4 < 4.1, `${realGrew4.toFixed(3)}%, exit ${real4.code}`);

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ PAGE SIZE (506): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
