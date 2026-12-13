// ── Round eight: who may be emailed after "Start emails again", and a bounce that didn't save ──
//   deno run --allow-read --allow-env --allow-net tests/presence/email_consent_dec13_test.mjs
// The sixth full review (Dec 13 2026):
//   L01 #10  "Start emails again" on one business's page also lifted an unsubscribe from everyone,
//            so every business could email that person again
//   L13 #6   a bounce or spam report that failed to save was answered "received", so the mail
//            provider never sent it again and the address kept getting email
// Drives the real store (_shared/email_infra.ts) and the real webhook (routes/email_infra.ts) on the
// in-memory PostgREST, which keys the list by (email, scope) as the database does.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest({ unique: { suppressed_emails: [['email', 'scope']] } });
const PLUMBER = '11111111-1111-4111-8111-111111111111', BAKERY = '22222222-2222-4222-8222-222222222222';
const failFor = new Set();
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname === '/rest/v1/suppressed_emails' && (init.method || 'GET').toUpperCase() === 'POST') {
    const b = JSON.parse(String(init.body || '{}'));
    if (failFor.has(b.email)) return new Response(JSON.stringify({ message: 'boom' }), { status: 500 });
  }
  return inner(url, init);
};
const core = await import('../../supabase/functions/_shared/email_infra.ts');
const { handleResendEvents } = await import('../../supabase/functions/presence/routes/email_infra.ts');
const rows = () => db.tables.suppressed_emails || [];
const stops = async (email, scope) => (await core.maySend(email, { scope })).ok === false;

// ═══ 1. L01 #10: a yes to one business doesn't lift an unsubscribe from everyone ═══
{
  db.reset({ suppressed_emails: [] });
  const sam = 'sam@example.com';
  await core.suppress(sam, 'opt_out', 'unsubscribe_page', core.SCOPE_ALL);   // an old link: stops every business
  ok('an unsubscribe from everyone stops the plumber and the bakery', await stops(sam, PLUMBER) && await stops(sam, BAKERY));
  const back = await core.resubscribe(sam, PLUMBER);
  ok('"Start emails again" on the plumber\'s page: the plumber may write again', back === true && !(await stops(sam, PLUMBER)), JSON.stringify(rows()));
  ok('…the bakery, and the platform, still may not', await stops(sam, BAKERY) && await stops(sam, 'platform'), JSON.stringify(rows()));
  await core.suppress(sam, 'opt_out', 'unsubscribe_page', PLUMBER);
  ok('unsubscribing from the plumber again stops the plumber again', await stops(sam, PLUMBER), JSON.stringify(rows()));
  await core.resubscribe(sam, PLUMBER);
  await core.suppress(sam, 'opt_out', 'unsubscribe_page', core.SCOPE_ALL);
  ok('…and an unsubscribe from everyone, pressed again, takes back every yes', await stops(sam, PLUMBER) && await stops(sam, BAKERY), JSON.stringify(rows()));
  await core.suppress(sam, 'bounce', 'resend_webhook');
  await core.resubscribe(sam, BAKERY);
  ok('a bounce still stops everyone, whatever was said yes to', await stops(sam, BAKERY) && await stops(sam, PLUMBER));
  // the plain case is as it was: one business's own unsubscribe, taken back
  db.reset({ suppressed_emails: [] });
  await core.suppress('lee@example.com', 'opt_out', 'unsubscribe_page', BAKERY);
  await core.resubscribe('lee@example.com', BAKERY);
  ok('one business\'s own unsubscribe, taken back, leaves no row', !rows().length && !(await stops('lee@example.com', BAKERY)), JSON.stringify(rows()));
}

// ═══ 2. L13 #6: a bounce that didn't save is not "received" ═══
{
  const secret = 'whsec_' + btoa('a-test-webhook-secret-1234567890');
  Deno.env.set('RESEND_WEBHOOK_SECRET', secret);
  const send = async (evt) => {
    const id = 'msg_' + crypto.randomUUID(), ts = String(Math.floor(Date.now() / 1000)), payload = JSON.stringify(evt);
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`)))));
    return await handleResendEvents(new Request('https://fn.test/functions/v1/presence/email/events', { method: 'POST', headers: { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }, body: payload }));
  };
  db.reset({ suppressed_emails: [] });
  failFor.add('dead@example.com');
  const r = await send({ type: 'email.bounced', data: { to: ['gone@example.com', 'dead@example.com'] } });
  ok('one of two bounced addresses didn\'t save: answered 503, so the provider sends it again', r.status === 503, String(r.status));
  ok('…the one that did save is on the list', rows().some((x) => x.email === 'gone@example.com' && x.reason === 'bounce'));
  failFor.clear();
  const again = await send({ type: 'email.bounced', data: { to: ['gone@example.com', 'dead@example.com'] } });
  ok('sent again and saved: 200, both on the list, the first not twice', again.status === 200 && rows().filter((x) => x.reason === 'bounce').length === 2, JSON.stringify(rows()));
  const spam = await send({ type: 'email.complained', data: { to: 'angry@example.com' } });
  ok('a spam report saves and is answered 200', spam.status === 200 && rows().some((x) => x.email === 'angry@example.com' && x.reason === 'complaint'));
  const other = await send({ type: 'email.delivered', data: { to: ['ok@example.com'] } });
  ok('anything else is acknowledged as before', other.status === 200);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ EMAIL CONSENT (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
