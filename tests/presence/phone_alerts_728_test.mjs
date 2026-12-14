// ── Builder 728 (review Dec 13): phone alerts that said On and never came, or went away ────
//   deno run --allow-read --allow-env --allow-net tests/presence/phone_alerts_728_test.mjs
// Drives routes/push.ts on the in-memory PostgREST: a Co-owner's phone is filed under the site
// they have a seat on; "on" is said only when the phone was saved; turning alerts off removes
// only the person's own phone; only an answer about the phone counts towards removing it.
// (The tap, the switch's words and sign-out are in tests/e2e/phone-alerts-728.spec.ts.)
// real keys, made for this test, so a push reaches the (faked) push service
const b64url = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
Deno.env.set('VAPID_PUBLIC_KEY', b64url(await crypto.subtle.exportKey('raw', vapid.publicKey)));
Deno.env.set('VAPID_PRIVATE_KEY', (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d);
const phoneKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const P256DH = b64url(await crypto.subtle.exportKey('raw', phoneKeys.publicKey)), AUTH = b64url(crypto.getRandomValues(new Uint8Array(16)));
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const CO = '7a7a7a7a-0000-4000-8000-000000000001', OTHER = '7b7b7b7b-0000-4000-8000-000000000002';
const SEAT_SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const db = installFakePostgrest({ users: { 'jwt-co': { id: CO, email: 'co@bakery.example' } }, ownSite: {} });
const P = await import('../../supabase/functions/presence/routes/push.ts');
const who = (id, email, jwt = 'jwt-co') => ({ kind: 'client', userId: id, tenantId: null, role: 'client', email, jwt, requestId: 't' });
const sub = (ep) => new Request('https://x/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'user-agent': 'test' }, body: JSON.stringify({ endpoint: ep, keys: { p256dh: 'BKkey', auth: 'authkey' } }) });
const EP = 'https://fcm.googleapis.com/fcm/send/abc', EP2 = 'https://fcm.googleapis.com/fcm/send/def';

// ═══ 05 #7: a Co-owner's phone is filed under the site they have a seat on ═══
{
  db.reset({ presence_site_members: [{ id: 's1', site_id: SEAT_SITE, user_id: CO, email: 'co@bakery.example', role: 'business_owner', status: 'active', created_at: '2026-11-01T00:00:00Z' }], presence_push_subscriptions: [] });
  const r = await P.handlePushSubscribe(sub(EP), who(CO, 'co@bakery.example'), {});
  const row = (db.tables.presence_push_subscriptions || [])[0] || {};
  ok('1: a Co-owner who owns no site: their phone is filed under the seat’s site', r.status === 200 && row.site_id === SEAT_SITE, JSON.stringify(row));
}
// ═══ L14 #13: "on" only when it saved ═══
{
  db.reset({ presence_site_members: [], presence_push_subscriptions: [] });
  db.failMethod.set('presence_push_subscriptions', 'POST');
  const r = await P.handlePushSubscribe(sub(EP), who(CO, 'co@bakery.example'), {});
  db.failMethod.delete('presence_push_subscriptions');
  ok('2: a save that failed is said, never "on"', r.status === 502, String(r.status));
}
// ═══ L14 #13: off removes only the person's own phone ═══
{
  db.reset({ presence_push_subscriptions: [{ id: 'p1', endpoint: EP, user_id: OTHER, email: 'someone@else.example', site_id: SEAT_SITE, failures: 0 }, { id: 'p2', endpoint: EP2, user_id: CO, email: 'co@bakery.example', site_id: SEAT_SITE, failures: 0 }] });
  const off = (ep) => P.handlePushUnsubscribe(new Request('https://x/push/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: ep }) }), who(CO, 'co@bakery.example'), {});
  await off(EP);
  ok('3: someone else’s phone, by its address: left alone', (db.tables.presence_push_subscriptions || []).some((x) => x.id === 'p1'));
  await off(EP2);
  ok('4: their own phone: removed', !(db.tables.presence_push_subscriptions || []).some((x) => x.id === 'p2'));
}
// ═══ L14 #13: only an answer about the phone counts towards removing it ═══
{
  ok('5: 400 and 403 name the phone; 401, 413, 429, 500 and no answer don’t', typeof P.namesThePhone === 'function' && P.namesThePhone(400) && P.namesThePhone(403) && ![401, 413, 429, 500, 503, 0].some((s) => P.namesThePhone(s)));
  db.reset({ presence_push_subscriptions: [{ id: 'p3', endpoint: EP, user_id: CO, email: 'co@bakery.example', site_id: SEAT_SITE, failures: 4, p256dh: P256DH, auth: AUTH }] });
  const real = globalThis.fetch;
  let pushed = 0;
  globalThis.fetch = async (url, init) => (String(url).startsWith('https://fcm.googleapis.com') ? (pushed++, new Response('', { status: 500 })) : real(url, init));
  await P.pushToSite(SEAT_SITE, { title: 'x', body: 'y' });
  globalThis.fetch = real;
  ok('6: the push service down (500) on a phone already at four: it stays, and its count doesn’t move', pushed > 0 && (db.tables.presence_push_subscriptions || []).some((x) => x.id === 'p3' && Number(x.failures) === 4), JSON.stringify([pushed, db.tables.presence_push_subscriptions]));
  db.reset({ presence_push_subscriptions: [{ id: 'p4', endpoint: EP, user_id: CO, email: 'co@bakery.example', site_id: SEAT_SITE, failures: 0, p256dh: 'not-a-key', auth: 'x' }] });
  await P.pushToSite(SEAT_SITE, { title: 'x', body: 'y' });
  ok('7: a phone whose keys can’t be used: that counts against it', (db.tables.presence_push_subscriptions || []).some((x) => x.id === 'p4' && Number(x.failures) === 1), JSON.stringify(db.tables.presence_push_subscriptions));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PHONE ALERTS (builder 728): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
