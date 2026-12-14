// ── Builder 708 (review Dec 13): messages that spent their once-only mark before they went ──
//   deno run --allow-read --allow-env --allow-net tests/presence/messages_r9_708_test.mjs
// A review ask whose email didn't go used up the person's month and was reported "opted out";
// a busy hour's summary that didn't go was marked sent and never tried again. Both give the mark
// back now. The limiter (rpc/rate_hit and its table) and the email are faked here.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
let mailUp = false;
const mails = [], hits = new Map();
const inner = globalThis.fetch;
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.pathname === '/rest/v1/rpc/rate_hit') { const b = JSON.parse(String(init.body)); const k = `${b.p_bucket}|${b.p_window}`; hits.set(k, (hits.get(k) || 0) + 1); return reply(hits.get(k) <= b.p_max); }
  if (u.pathname === '/rest/v1/rate_limit_state' && method === 'DELETE') { const k = `${u.searchParams.get('bucket_key').replace(/^eq\./, '')}|${u.searchParams.get('window_start').replace(/^eq\./, '')}`; hits.delete(k); return new Response(null, { status: 204 }); }
  if (u.hostname === 'api.resend.com') { if (!mailUp) return reply({ message: 'down' }, 500); const b = JSON.parse(String(init.body)); mails.push(b); return reply({ id: 'm' + mails.length }); }
  return inner(url, init);
};
const R = await import('../../supabase/functions/presence/routes/reviews.ts');
const SITE = '11111111-1111-4111-8111-111111111111';
const site = { id: SITE, client_id: '22222222-2222-4222-8222-222222222222', status: 'live', edition: 'presence' };
const P = { kind: 'staff', userId: null, tenantId: null, role: 'staff', email: 'owner@bakery.example', jwt: 'x', requestId: 't' };
const ask = async () => { const r = await R.handleReviewRequest(new Request('https://x/reviews/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@customer.example', name: 'Sam' }) }), site, P, {}); return { status: r.status, body: await r.json() }; };

// ═══ L14 #5: a review ask that didn't go ═══
{
  db.reset({ presence_identity: [{ site_id: SITE, business_name: 'Sample Bakery' }] });
  mailUp = false;
  const first = await ask();
  ok('1: the email didn’t go: said as not sent, never "opted out"', first.status === 200 && first.body.data.sent === false && first.body.data.reason === 'not_sent', JSON.stringify(first));
  mailUp = true;
  const again = await ask();
  ok('2: …and their month wasn’t used up: asking again sends it', again.status === 200 && again.body.data.sent === true && mails.length === 1, JSON.stringify(again));
  const third = await ask();
  ok('3: …once it went, the month holds', third.status === 429 && third.body.error === 'asked_recently');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ MESSAGES THAT SPEND THEIR MARK (builder 708): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
