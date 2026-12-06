// ── Builder item 487 (Dec 6 2026): getting in ─────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/getting_in_487_test.mjs
// PART A — the invitation's button (routes/sales.ts sendCustomerInvite) opens this studio's
//   sign-in page with the client's email filled in, /portal.html?studio=<id>#email=<address>,
//   instead of a one-use sign-in link that died within an hour or a day. The page emails a code
//   from there, which only reaches a sign-in that exists with its email confirmed (new sign-ups
//   are off), so a sign-in that isn't ready keeps the one-use link, as before.
// PART B — a backup code (or the studio, for a client) turning two-step sign-in off leaves the
//   day on the sign-in's own details (user_metadata), which the doors read to ask once.
// PART C — the sign-in page carries the name of the studio its address belongs to, and its
//   fingerprint of that studio's site id is the one its own code makes.
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111';
installFakePostgrest({});
const auth = { users: [], lists: [], links: [], puts: [] };
const mails = [];
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
  const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/auth/v1/admin/users' && method === 'GET') {
    const f = (u.searchParams.get('filter') || '').toLowerCase(); auth.lists.push(f);
    if (auth.down) return reply({ msg: 'boom' }, 500);
    return reply({ users: auth.users.filter((x) => x.email.includes(f)), aud: 'authenticated' });   // GoTrue's filter is a contains-search
  }
  if (u.pathname === '/auth/v1/admin/generate_link') { auth.links.push(body.type); return reply({ action_link: `https://db.test/auth/v1/verify?type=${body.type}&token=tk` }); }
  if (u.hostname === 'api.resend.com') { mails.push({ to: [].concat(body.to).join(','), subject: body.subject, html: body.html }); return reply({ id: `mail-${mails.length}` }); }
  return inner(url, init);
};

const S = await import('../../supabase/functions/presence/routes/sales.ts');
const read = (p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

// ═══ PART A — the invitation's button ═══
{
  const url = S.inviteDoorUrl('https://app.test', STUDIO, 'Pat+Shop@Bakery.example');
  ok('A1: the button is this studio’s sign-in page with the email after the #, encoded, in lower case',
    url === `https://app.test/portal.html?studio=${STUDIO}#email=pat%2Bshop%40bakery.example`, url);
  ok('A2: no door for a studio id that isn’t one, or an address that isn’t one',
    S.inviteDoorUrl('https://app.test', 'not-a-site', 'pat@bakery.example') === '' && S.inviteDoorUrl('https://app.test', STUDIO, 'nope') === '' && S.inviteDoorUrl('https://app.test', STUDIO, '') === '');
  ok('A3: the address never sits in the query, where a server’s log would keep it', !/[?&]email=/.test(url));

  auth.users = [
    { id: 'u1', email: 'pat@bakery.example', email_confirmed_at: '2026-12-01T10:00:00Z' },
    { id: 'u2', email: 'lee@bakery.example', email_confirmed_at: null },
    { id: 'u3', email: 'xpat@bakery.example', email_confirmed_at: '2026-12-01T10:00:00Z' },
  ];
  ok('A4: ready: a sign-in with this exact address, its email confirmed', await S.signInReady('Pat@Bakery.example') === true);
  ok('A5: not ready: confirmed by nobody', await S.signInReady('lee@bakery.example') === false);
  ok('A6: not ready: only a lookalike address (the list’s filter over-matches)', await S.signInReady('at@bakery.example') === false);
  ok('A7: not ready: no address, or the list can’t be read', await S.signInReady('') === false && await (async () => { auth.down = true; const r = await S.signInReady('pat@bakery.example'); auth.down = false; return r === false; })());

  mails.length = 0; auth.links.length = 0;
  const sent = await S.sendCustomerInvite(STUDIO, 'pat@bakery.example', false, { firstName: 'Pat' });
  const html = mails[0]?.html || '';
  ok('A8: a ready sign-in: the email goes, its button is the door with their email filled in', sent === true && mails.length === 1 && mails[0].to === 'pat@bakery.example' &&
    html.includes(`href="https://app.test/portal.html?studio=${STUDIO}#email=pat%40bakery.example"`) && html.includes('Open your client portal'));
  ok('A9: …and no one-use sign-in link is made for it', auth.links.length === 0);
  ok('A10: …and the words say how it works and that it keeps working', html.includes('The button opens your portal’s sign-in page with your email filled in. Tap “Email me a code” and type the 6-digit code we send you. It works any time, with no password to remember.') && !/works once/.test(html));

  mails.length = 0; auth.links.length = 0;
  await S.sendCustomerInvite(STUDIO, 'lee@bakery.example', false);
  const html2 = mails[0]?.html || '';
  ok('A11: a sign-in not ready for codes keeps the one-use link, and says so, as before', auth.links.join() === 'invite,magiclink' || auth.links.join() === 'invite'
    ? html2.includes('https://db.test/auth/v1/verify?type=invite') && /It works once, for a short while\./.test(html2) : false, auth.links.join());
}

// ═══ PART B — two-step sign-in off leaves the day on the sign-in ═══
{
  const src = read('supabase/functions/presence/routes/backup_codes.ts');
  ok('B1: the mark is the sign-in’s own details, merged, with the day and who turned it off',
    /async markOff\(userId: string, at: string, by: 'code' \| 'studio'\)/.test(src) && /method: 'PUT'/.test(src) && /user_metadata: \{ two_step_off_at: at, two_step_off_by: by \}/.test(src));
  const use = src.slice(src.indexOf('export async function handleBackupCodeUse('), src.indexOf('export async function handleTwoStepOff('));
  const off = src.slice(src.indexOf('export async function handleTwoStepOff('));
  ok('B2: a backup code marks it, after the second step really went', use.indexOf("adminApi.markOff(user.id, at, 'code')") > use.indexOf('const off = await removeTotp(user);'));
  ok('B3: the studio turning a client’s off marks it too', off.includes("adminApi.markOff(user.id, at, 'studio')") && off.indexOf("markOff") > off.indexOf('const off = await removeTotp(user);'));
  for (const door of ['portal.html', 'studio.html']) {
    const page = read(door);
    ok(`B4 ${door}: the next sign-in reads the mark and asks once, clearing it as it asks`,
      /m && typeof m\.two_step_off_at === 'string'/.test(page) && /clearOffMark\(session\);   \/\/ asked once/.test(page) && /sb\.auth\.updateUser\(\{ data: \{ two_step_off_at: null, two_step_off_by: null \} \}\)/.test(page));
    ok(`B5 ${door}: passing the second step again clears an old mark`, /await clearOffMark\(ss\); route\(ss\.access_token\)/.test(page));
  }
}

// ═══ PART C — the sign-in page carries its studio's name ═══
{
  const page = read('portal.html');
  const box = page.match(/<div class="brand" id="brand"[^>]*>/)?.[0] || '';
  ok('C1: the brand box carries a name, a colour and an 8-letter fingerprint', /data-name="[^"]+"/.test(box) && /data-accent="#[0-9a-f]{6}"/i.test(box) && /data-print="[0-9a-f]{8}"/.test(box));
  const fn = page.match(/function studioPrint\(id\)\{[^\n]*\}/)?.[0] || '';
  const studioPrint = new Function(`${fn}; return studioPrint;`)();
  const ref = (id) => { let h = 0x811c9dc5; for (const ch of id.toLowerCase()) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const ids = [STUDIO, 'C6891AF3-0000-4000-8000-000000000000', 'dddddddd-4444-4444-8444-dddddddddddd'];
  ok('C2: the page’s fingerprint is FNV-1a over the id in lower case, 8 hex letters', !!fn && ids.every((id) => studioPrint(id) === ref(id) && /^[0-9a-f]{8}$/.test(studioPrint(id))));
  const inline = page.indexOf('(function hereFirst(){'), firstExternal = page.indexOf('<script src=');
  ok('C3: the name is painted by a script inside the band, before any script the page has to fetch (so before it is first drawn)', inline > 0 && inline < firstExternal && inline < page.indexOf('<main class="sheet">'));
  ok('C4: the page never names the product to a client', !/>[^<]*Studio OS[^<]*</.test(page.slice(page.indexOf('<body>'), page.indexOf('<script src='))));
}

console.log(`\n════ GETTING IN (builder item 487): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
