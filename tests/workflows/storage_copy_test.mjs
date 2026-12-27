// ── storage-copy.yml: a daily encrypted copy of every uploaded file (builder items 415, 552) ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/storage_copy_test.mjs
// Runs the real scripts/storage-copy.sh with a stand-in curl playing Supabase's two APIs
// (the project's keys and a database read through the Management API; the files through
// Storage), and real openssl, tar and jq. No network, no secrets. The repository is public,
// so what matters most is pinned: nothing is read without a long passphrase, the upload is
// ciphertext that opens to every file, a file that can't be fetched stops the upload, and
// the log never carries a file's name or the service key.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const SCRIPT = decodeURIComponent(new URL('scripts/storage-copy.sh', ROOT).pathname);
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// ── The workflow's shape ─────────────────────────────────────────────────────
const WF = read('.github/workflows/storage-copy.yml');
// builder item 552: every day now (it was Sundays), and a second job sends the copy to a second place
ok('runs every day, and by hand', /^ {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"/m.test(WF) && /^ {2}workflow_dispatch:$/m.test(WF));
const COPY_JOB = WF.slice(WF.indexOf('\n  copy:'), WF.indexOf('\n  elsewhere:')), ELSEWHERE = WF.slice(WF.indexOf('\n  elsewhere:'));
ok('reads production with the deploy token and the passphrase, nothing more', COPY_JOB.includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}') && COPY_JOB.includes('BACKUP_PASSPHRASE: ${{ secrets.BACKUP_PASSPHRASE }}') && [...COPY_JOB.matchAll(/secrets\.(\w+)/g)].every((m) => ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REF_PROD', 'BACKUP_PASSPHRASE'].includes(m[1])));
ok('552: the second place is a job of its own, after the copy, with only the bucket\'s settings and never the passphrase', ELSEWHERE.length > 100 && /^ {4}needs: copy$/m.test(ELSEWHERE) && [...ELSEWHERE.matchAll(/secrets\.(\w+)/g)].every((m) => m[1].startsWith('COPY_')) && !ELSEWHERE.includes('BACKUP_PASSPHRASE') && ELSEWHERE.includes('bash scripts/copy-elsewhere.sh') && ELSEWHERE.includes('name: uploaded-files-encrypted'));
ok('may read the repository and nothing else', /^permissions:\n {2}contents: read\n(?! {2})/m.test(WF));
ok('uploads only the encrypted file the script names, and a missing one fails', WF.includes('path: ${{ runner.temp }}/${{ steps.copy.outputs.file }}') && WF.includes('if-no-files-found: error'));
ok('keeps each copy 35 days on the run page', /retention-days: 35$/m.test(WF));
ok('nothing can pass on its own failure', !WF.includes('continue-on-error'));
// builder item 1024: from main and nowhere else (from_main_test.mjs runs that step), then what the day's own run always did
const STEPS = COPY_JOB.slice(COPY_JOB.indexOf('\n    steps:\n')).split(/\n {6}(?=- )/).slice(1).map((s) => s.match(/^- (?:name|uses): (.+?)(?:@| #|$)/m)?.[1]);
ok('it starts from main and nowhere else, and then its steps are the ones it always had, in their order', STEPS.join(' | ') === "Refuse from anywhere but main | actions/checkout | Copy every uploaded file into one encrypted archive | Keep the encrypted archive for 35 days (download it from this run's page)", STEPS.join(' | '));

// ── A stand-in Supabase ──────────────────────────────────────────────────────
const dir = await Deno.makeTempDir({ prefix: 'storage-copy-test-' });
const bin = `${dir}/bin`;
await Deno.mkdir(bin);
// The project's files, by bucket and name (names with spaces and folders, as uploads have).
const FILES = {
  'presence-media/site-1/hero photo.jpg': 'jpeg bytes 1',
  'presence-media/site-1/menus/dinner menu.pdf': 'pdf bytes 2',
  'presence-media/site-2/logo.png': 'png bytes 3',
  'client-files/c1/contract.pdf': 'pdf bytes 4',
};
const SERVICE_KEY = 'eyJservice.role.key.for.the.test';
await Deno.writeTextFile(`${dir}/files.json`, JSON.stringify(FILES));
// The stand-in curl: answers by address; `missing` names files that answer 404, `keys` and
// `list` set those answers' status. Every call's address is logged (to check the key isn't).
await Deno.writeTextFile(`${bin}/curl`, `#!/bin/bash
args="$*"; out=""; fmt=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -w) fmt="$2"; shift ;; http*) url="$1" ;; esac; shift; done
echo "$url" >> "${dir}/calls"
cat > /dev/null 2>&1 < /dev/null
code=200; body=""
case "$url" in
  */api-keys*) code=$(cat "${dir}/keys_status"); body='[{"name":"anon","api_key":"anon-key"},{"name":"service_role","api_key":"${SERVICE_KEY}"}]' ;;
  */database/query) code=$(cat "${dir}/list_status"); body=$(cat "${dir}/list.json") ;;
  */storage/v1/object/authenticated/*)
    path=\${url#*/storage/v1/object/authenticated/}
    name=$(printf '%s' "$path" | python3 -c 'import sys,urllib.parse; print(urllib.parse.unquote(sys.stdin.read()))')
    if grep -qxF "$name" "${dir}/missing" 2>/dev/null; then code=404; body='{"error":"not found"}'
    else body=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]], end="")' "${dir}/files.json" "$name"); fi
    case "$args" in *"Bearer ${SERVICE_KEY}"*) ;; *) code=401 ;; esac ;;
esac
if [ -n "$out" ]; then printf '%s' "$body" > "$out" || exit 23; else printf '%s' "$body"; fi
case "$out" in */menus/*) [ ! -e "${dir}/unread" ] || chmod 000 "$out"; [ ! -e "${dir}/noline" ] || mkdir "$WORK/got.1" ;; esac
[ -n "$fmt" ] && printf '%s' "$code"
case "$args" in *--fail*) [ "$code" -ge 400 ] && exit 22 ;; esac
exit 0
`);
await Deno.chmod(`${bin}/curl`, 0o755);
// A folder that can't be made: with `nofolder` set, mkdir says so the way it does, naming it.
await Deno.writeTextFile(`${bin}/mkdir`, `#!/bin/bash
case "$*" in */menus) if [ -e "${dir}/nofolder" ]; then echo "mkdir: cannot create directory '\${!#}': No space left on device" >&2; exit 1; fi ;; esac
exec /bin/mkdir "$@"
`);
await Deno.chmod(`${bin}/mkdir`, 0o755);
// GitHub's runners have sha256sum; a Mac has shasum.
const hasSha = (await new Deno.Command('bash', { args: ['-c', 'command -v sha256sum'] }).output()).code === 0;
if (!hasSha) { await Deno.writeTextFile(`${bin}/sha256sum`, '#!/bin/bash\nexec shasum -a 256 "$@"\n'); await Deno.chmod(`${bin}/sha256sum`, 0o755); }

const list = (files) => JSON.stringify(Object.entries(files).map(([path, body]) => ({ b: path.split('/')[0], n: path.split('/').slice(1).join('/'), s: body.length })));
async function run({ files = FILES, listed = list(files), missing = [], keys = 200, listStatus = 201, pass = 'a-long-passphrase-for-the-test-0123456789' } = {}) {
  const out = await Deno.makeTempDir({ dir });
  await Deno.writeTextFile(`${dir}/list.json`, listed);
  await Deno.writeTextFile(`${dir}/missing`, missing.join('\n') + '\n');
  await Deno.writeTextFile(`${dir}/keys_status`, String(keys));
  await Deno.writeTextFile(`${dir}/list_status`, String(listStatus));
  await Deno.remove(`${dir}/calls`).catch(() => {});
  const summary = `${dir}/summary.md`, output = `${dir}/output`;
  await Deno.writeTextFile(summary, ''); await Deno.writeTextFile(output, '');
  const { code, stdout, stderr } = await new Deno.Command('bash', {
    args: [SCRIPT], cwd: out, stdout: 'piped', stderr: 'piped', clearEnv: true,
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, TMPDIR: dir, OUT_DIR: out, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output,
      SUPABASE_ACCESS_TOKEN: 'sbp_fake_token', PROJECT_REF: 'prodref', BACKUP_PASSPHRASE: pass },
  }).output();
  const made = [...Deno.readDirSync(out)].map((e) => e.name);
  return { code, out, made, log: text.decode(stdout) + text.decode(stderr), summary: await Deno.readTextFile(summary), output: await Deno.readTextFile(output),
    calls: (await Deno.readTextFile(`${dir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean) };
}
async function open(file, pass) {
  const into = await Deno.makeTempDir({ dir });
  const r = await new Deno.Command('bash', { args: ['-c', `openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:P -in "$1" | tar -xzf - -C "$2"`, '_', file, into], env: { P: pass }, stdout: 'null', stderr: 'null' }).output();
  return { code: r.code, into };
}

// ── A copy ───────────────────────────────────────────────────────────────────
let r = await run();
const file = r.made.find((f) => /^uploaded-files-\d{4}-\d{2}-\d{2}\.tar\.gz\.enc$/.test(f));
ok('a copy: one encrypted archive, named for the day, and nothing else left behind', r.code === 0 && !!file && r.made.length === 1, `${r.code} ${r.made.join(',')}`);
ok('…its name handed to the upload step', r.output.trim() === `file=${file}`);
ok('…the log and the summary give counts and sizes', r.log.includes('Copied 4 files from 2 bucket(s)') && r.summary.includes('Copied 4 files from 2 bucket(s)') && r.summary.includes('Kept 35 days'));
const cipher = await Deno.readFile(`${r.out}/${file}`);
ok('…the upload is ciphertext', text.decode(cipher.slice(0, 8)) === 'Salted__' && !text.decode(cipher).includes('jpeg bytes'));
const opened = await open(`${r.out}/${file}`, 'a-long-passphrase-for-the-test-0123456789');
ok('…which the run sheet\'s command opens with the passphrase', opened.code === 0);
const back = Object.fromEntries(Object.keys(FILES).map((p) => [p, (() => { try { return Deno.readTextFileSync(`${opened.into}/files/${p}`); } catch { return null; } })()]));
ok('…to every file, whole, in its bucket and folder', Object.entries(FILES).every(([p, body]) => back[p] === body), JSON.stringify(back));
const manifest = Deno.readTextFileSync(`${opened.into}/manifest.tsv`).trim().split('\n');
ok('…with a list of every file, its size and its fingerprint, for a restore to check against', manifest[0] === 'bucket\tbytes\tsha256\tname' && manifest.length === 5 && manifest.every((l, i) => i === 0 || /^[\w-]+\t\d+\t[0-9a-f]{64}\t.+$/.test(l)));
ok('a wrong passphrase doesn\'t open it', (await open(`${r.out}/${file}`, 'not-the-passphrase-at-all-0123456789')).code !== 0);
// GitHub hides an ::add-mask:: line itself and every later appearance of its value.
const unmasked = r.log.replace(/^::add-mask::.*$/gm, '');
ok('the log names no file and never the service key', !Object.keys(FILES).some((p) => unmasked.includes(p.split('/').pop())) && !unmasked.includes(SERVICE_KEY) && r.log.includes('::add-mask::'));
ok('the key is masked before anything else can print it', r.log.indexOf('::add-mask::') < r.log.indexOf('Files listed'));
ok('the files are read with the service key, from production\'s own address', r.calls.filter((c) => c.includes('/storage/v1/object/authenticated/')).length === 4 && r.calls.every((c) => !c.includes('/storage/') || c.startsWith('https://prodref.supabase.co/')));
ok('…and each folder name is escaped for the address', r.calls.some((c) => c.endsWith('/site-1/hero%20photo.jpg')));

// ── It refuses, and stops, when it should ────────────────────────────────────
r = await run({ pass: 'short' });
ok('a passphrase under 32 characters: refuses before reading anything', r.code === 1 && r.calls.length === 0 && r.log.includes('BACKUP_PASSPHRASE is missing or under 32 characters'));
r = await run({ pass: '' });
ok('no passphrase: the same', r.code === 1 && r.calls.length === 0);
r = await run({ missing: ['presence-media/site-2/logo.png'] });
ok('a file that can\'t be fetched: no archive, and it says how many, by number, not by name', r.code === 1 && !r.made.length && r.log.includes('1 of 4 files couldn\'t be fetched') && !r.log.includes('logo.png'), r.log.slice(-300));
await Deno.writeTextFile(`${dir}/nofolder`, '');
r = await run();
await Deno.remove(`${dir}/nofolder`);
ok('a folder that can\'t be made: no archive, and the log says how many files, naming neither the folder nor the file', r.code === 1 && !r.made.length && r.log.includes('1 of 4 files couldn\'t be fetched') && !/menus|dinner/.test(r.log), r.log.slice(-300));
await Deno.writeTextFile(`${dir}/unread`, '');
r = await run();
await Deno.remove(`${dir}/unread`);
ok('a file that can\'t be read back: no archive, and the log says so without naming it', r.code === 1 && !r.made.length && r.log.includes('1 of 4 files have no size or fingerprint to check them by. Nothing was uploaded.') && !/menus|dinner/.test(r.log), r.log.slice(-900));
await Deno.writeTextFile(`${dir}/noline`, '');
r = await run();
await Deno.remove(`${dir}/noline`);
ok('a file whose line can\'t be written down: no archive, and the log gives the two counts and names nothing', r.code === 1 && !r.made.length && r.log.includes('Fetched 3 files but 4 were listed. Nothing was uploaded.') && !/menus|dinner/.test(r.log), r.log.slice(-900));
// …one that comes back with fewer or more bytes than the list has for it, in an answer curl takes for whole
const sized = (change) => JSON.stringify(JSON.parse(list(FILES)).map((f) => (f.n.includes('dinner') ? { ...f, s: change(f.s) } : f)));
for (const [what, change] of [['fewer bytes than on record', (n) => n + 1], ['more bytes than on record', (n) => n - 1], ['bytes where the record says none', () => 0]]) {
  r = await run({ listed: sized(change) });
  ok(`a file that comes back with ${what}: no archive, and it says how many, by number`, r.code === 1 && !r.made.length && r.log.includes('1 of 4 files came back with another size than the one on record (their numbers in the list: 1). Nothing was uploaded.') && !/menus|dinner/.test(r.log), r.log.slice(-300));
}
r = await run({ listed: sized(() => null) });
ok('a file with no size on record is copied as before, with the size it has', r.code === 0 && r.made.length === 1 && r.log.includes('Copied 4 files from 2 bucket(s), 45 bytes'), r.log.slice(-300));
r = await run({ files: { ...FILES, 'client-files/c1/empty.txt': '' } });
ok('an empty file is copied too', r.code === 0 && r.log.includes('Copied 5 files from 2 bucket(s), 45 bytes'), r.log.slice(-300));
// …and one whose fingerprint can't be taken: a tool of its own for this one run, put back after it
const shaWas = await Deno.readTextFile(`${bin}/sha256sum`).catch(() => null);
await Deno.writeTextFile(`${bin}/sha256sum`, '#!/bin/bash\ncat > /dev/null\nexit 1\n'); await Deno.chmod(`${bin}/sha256sum`, 0o755);
r = await run();
if (shaWas === null) await Deno.remove(`${bin}/sha256sum`); else await Deno.writeTextFile(`${bin}/sha256sum`, shaWas);
ok('files whose fingerprint can\'t be taken: no archive, and the log says how many', r.code === 1 && !r.made.length && r.log.includes('4 of 4 files have no size or fingerprint to check them by. Nothing was uploaded.'), r.log.slice(-300));
r = await run({ keys: 401 });
ok('the keys can\'t be read: nothing is read', r.code === 1 && r.log.includes('didn\'t give the project\'s keys (HTTP 401)') && !r.calls.some((c) => c.includes('/storage/')));
r = await run({ listStatus: 400 });
ok('the list of files can\'t be read: nothing is copied', r.code === 1 && r.log.includes('The list of files couldn\'t be read (HTTP 400)'));
r = await run({ files: { 'presence-media/../../etc/passwd': 'x' } });
ok('a name that climbs out of its folder stops the copy', r.code === 1 && r.log.includes('climb out of their folder'));
r = await run({ files: {} });
ok('no files at all still makes a (small) copy and says so', r.code === 0 && r.log.includes('Copied 0 files'));

// ── Builder item 552: the second place, scripts/copy-elsewhere.sh with a stand-in aws ──────
// The stand-in logs each call's arguments and the key it was given (never the secret), keeps
// what it was sent, and answers head-object with the kept file's size, or `STUB_SIZE` when set.
const ELSE = decodeURIComponent(new URL('scripts/copy-elsewhere.sh', ROOT).pathname);
await Deno.writeTextFile(`${bin}/aws`, `#!/bin/bash
printf '%s|key=%s|secret=%s|region=%s\\n' "$*" "$AWS_ACCESS_KEY_ID" "\${AWS_SECRET_ACCESS_KEY:+set}" "$AWS_DEFAULT_REGION" >> "$STUB_AWS"
if [ "$1" = s3 ] && [ "$2" = cp ]; then cp "$3" "$STUB_KEPT"; exit 0; fi
if [ "$1" = s3api ] && [ "$2" = head-object ]; then if [ -n "$STUB_SIZE" ]; then echo "$STUB_SIZE"; else wc -c < "$STUB_KEPT" | tr -d ' '; fi; exit 0; fi
exit 9
`, { mode: 0o755 });
const encFile = `${dir}/uploaded-files-2026-11-30.tar.gz.enc`;
await Deno.writeTextFile(encFile, 'ciphertext bytes, as the copy makes them');
async function elsewhere(file, folder, over = {}) {
  const calls = `${dir}/aws-calls`, kept = `${dir}/aws-kept`;
  try { await Deno.remove(calls); } catch { /* none yet */ }
  try { await Deno.remove(kept); } catch { /* none yet */ }
  const env = { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, STUB_AWS: calls, STUB_KEPT: kept, STUB_SIZE: '',
    COPY_BUCKET: 'studio-copies', COPY_ACCESS_KEY_ID: 'AKIA-TEST-ID', COPY_SECRET_ACCESS_KEY: 'the-secret-half-for-the-test', COPY_ENDPOINT: '', COPY_REGION: '', ...over };
  const { code, stdout, stderr } = await new Deno.Command('bash', { args: [ELSE, file, folder], env, clearEnv: true, stdout: 'piped', stderr: 'piped' }).output();
  let log = []; try { log = Deno.readTextFileSync(calls).trim().split('\n').filter(Boolean); } catch { /* aws never ran */ }
  let sent = null; try { sent = Deno.readTextFileSync(kept); } catch { /* nothing sent */ }
  return { code, out: text.decode(stdout) + text.decode(stderr), calls: log, sent };
}
let e = await elsewhere(encFile, 'uploaded-files', { COPY_BUCKET: '' });
ok('552: no second place set up: it says so, passes, and sends nothing', e.code === 0 && e.out.includes('No second place is set up yet') && e.calls.length === 0);
e = await elsewhere(encFile, 'uploaded-files');
ok('552: the encrypted file goes as it is, under its folder, and its size is read back', e.code === 0 && e.sent === 'ciphertext bytes, as the copy makes them' && e.calls.length === 2
  && e.calls[0].startsWith(`s3 cp ${encFile} s3://studio-copies/uploaded-files/uploaded-files-2026-11-30.tar.gz.enc --only-show-errors|`) && e.calls[1].startsWith('s3api head-object --bucket studio-copies --key uploaded-files/uploaded-files-2026-11-30.tar.gz.enc --query ContentLength --output text|') && /In the second place too|is in the second place too/.test(e.out), JSON.stringify(e.calls));
ok('552: the keys travel in the environment, never as arguments or in the log, and the region is auto', e.calls.every((c) => c.includes('|key=AKIA-TEST-ID|secret=set|region=auto')) && !e.calls.some((c) => c.split('|')[0].includes('the-secret-half')) && !e.out.includes('the-secret-half'));
e = await elsewhere(encFile, 'uploaded-files', { COPY_ENDPOINT: 'https://acct.r2.cloudflarestorage.com', COPY_REGION: 'us-east-1' });
ok('552: an R2 or B2 bucket gets its address, and a set region is used', e.code === 0 && e.calls.every((c) => c.includes('--endpoint-url https://acct.r2.cloudflarestorage.com') && c.includes('region=us-east-1')));
e = await elsewhere(encFile, 'uploaded-files', { STUB_SIZE: '7' });
ok('552: a size that doesn\'t match is an error, said plainly', e.code === 1 && e.out.includes('holds 7 bytes'));
const plainFile = `${dir}/notes.txt`; await Deno.writeTextFile(plainFile, 'plain words');
e = await elsewhere(plainFile, 'uploaded-files');
ok('552: a file that isn\'t encrypted is never sent', e.code === 1 && e.out.includes('Only an encrypted copy') && e.calls.length === 0);
e = await elsewhere(`${dir}/missing.enc`, 'uploaded-files');
ok('552: a missing copy is an error, and nothing is sent', e.code === 1 && e.out.includes('missing or empty') && e.calls.length === 0);
e = await elsewhere(encFile, '../elsewhere');
ok('552: a folder that climbs out is refused', e.code === 1 && e.calls.length === 0);

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ STORAGE COPY (415, 552): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
