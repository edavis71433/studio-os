// ── Builder item 487 (Dec 6 2026): getting in ─────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/getting_in_487_test.mjs
// PART A — the invitation's button (routes/sales.ts sendCustomerInvite) opens this studio's
//   sign-in page with the client's email filled in, /portal.html?studio=<id>#email=<address>,
//   instead of a one-use sign-in link that died within an hour or a day. The page emails a code
//   from there, which only reaches a sign-in that exists with its email confirmed (new sign-ups
//   are off), so a sign-in that isn't ready keeps the one-use link, as before.
// The mark a backup code leaves for the next sign-in is driven in backup_codes_347_test.mjs (B29a,
// B47a); the doors, the written-in studio and its fingerprint in tests/e2e/getting-in-487.spec.ts.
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

console.log(`\n════ GETTING IN (builder item 487): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
