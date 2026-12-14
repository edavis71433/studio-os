// ── Builder 721 (review Dec 13, 05 #6): seat and team invites get the client invite's door ──
//   deno run --allow-read --allow-env --allow-net tests/presence/seat_invite_door_721_test.mjs
// A seat, team or co-owner invite was a one-use sign-in link that died within an hour or a day,
// and its fallback ("go to the sign-in page and tap Email me a code") sent nothing to a sign-in
// that was never confirmed. Now the seat's sign-in is made confirmed (as the client invite's is)
// and the button opens the sign-in page with the email filled in, which works any day. A sign-in
// that exists unconfirmed keeps the one-use link. The auth admin API and the email are faked here.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
installFakePostgrest();
Deno.env.set('SUPABASE_URL', 'https://sb.test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');

const auth = { users: [], made: [], refuseMake: false };
const mails = [];
const inner = globalThis.fetch;
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'sb.test' && u.pathname === '/auth/v1/admin/users' && method === 'GET') return reply({ users: auth.users });
  if (u.hostname === 'sb.test' && u.pathname === '/auth/v1/admin/users' && method === 'POST') {
    const b = JSON.parse(String(init.body || '{}'));
    if (auth.refuseMake) return reply({ msg: 'A user with this email address has already been registered' }, 422);
    auth.made.push(b); return reply({ id: '0f0f0f0f-0000-4000-8000-000000000001', email: b.email });
  }
  if (u.hostname === 'sb.test' && u.pathname === '/auth/v1/admin/generate_link') return reply({ action_link: 'https://sb.test/auth/v1/verify?token=one-use' });
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); mails.push({ to: b.to, subject: b.subject, html: b.html }); return reply({ id: `mail-${mails.length}` }); }
  return inner(url, init);
};
const W = await import('../../supabase/functions/presence/lib/workspace.ts');
const brand = { name: 'Bright Studio', accent: '#5b3fa0', logo_url: null, is_default: false };
const invite = (next) => W.sendInviteLink('Pat@Bright.example', { subject: 'You’ve been invited to join Bright Studio', intro: 'You’ve been invited to join the <strong>Bright Studio</strong> team.', brand, next });

{
  mails.length = 0;
  const sent = await invite('/agency.html');
  const m = mails[0] || { html: '' };
  ok('1: a new teammate: their sign-in is made with its email confirmed and no password', sent === true && auth.made.length === 1 && auth.made[0].email_confirm === true && !('password' in auth.made[0]), JSON.stringify(auth.made));
  ok('2: …and the button opens the studio’s sign-in page with their email filled in', m.html.includes('href="https://app.test/studio.html#email=pat%40bright.example"'), m.html);
  ok('3: …it says how it works, any time, and never "works once"', m.html.includes('Tap “Email me a code” and type the 6-digit code we send you. It works any time') && !m.html.includes('It works once') && !m.html.includes('one-use'));
}
{
  mails.length = 0; auth.made.length = 0;
  const studio = '5b5b5b5b-1111-4111-8111-5b5b5b5b5b5b';
  await invite(`/portal.html?studio=${studio}`);
  ok('4: a co-owner of a client’s account opens their studio’s portal sign-in page, email filled in', (mails[0]?.html || '').includes(`href="https://app.test/portal.html?studio=${studio}#email=pat%40bright.example"`), mails[0]?.html);
}
{
  // a sign-in that exists, confirmed: nothing is made, the same door
  mails.length = 0; auth.made.length = 0;
  auth.users = [{ id: 'u1', email: 'pat@bright.example', email_confirmed_at: '2026-11-01T00:00:00Z' }];
  await invite('/studio.html');
  ok('5: a sign-in that is already confirmed: nothing new is made, and the button is the door', auth.made.length === 0 && (mails[0]?.html || '').includes('studio.html#email=pat%40bright.example'));
}
{
  // one that exists unconfirmed: who made it isn't known, so it is left alone and keeps the one-use link
  mails.length = 0; auth.made.length = 0;
  auth.users = [{ id: 'u1', email: 'pat@bright.example', email_confirmed_at: null }];
  auth.refuseMake = true;
  await invite('/studio.html');
  ok('6: a sign-in that exists unconfirmed keeps the one-use link, and says so', (mails[0]?.html || '').includes('https://sb.test/auth/v1/verify?token=one-use') && (mails[0]?.html || '').includes('It works once, for a short while.'));
}
ok('7: the door: team pages open the studio sign-in page, the portal keeps its studio, everything else the portal', typeof W.inviteDoor === 'function'
  && W.inviteDoor('https://app.test', '/agency.html', 'A@B.example') === 'https://app.test/studio.html#email=a%40b.example'
  && W.inviteDoor('https://app.test', '/portal.html', 'a@b.example') === 'https://app.test/portal.html#email=a%40b.example'
  && W.inviteDoor('https://app.test', '/client.html', 'a@b.example') === 'https://app.test/portal.html#email=a%40b.example');

const passed = results.filter(Boolean).length;
console.log(`\n════ SEAT INVITE DOOR (builder 721): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
