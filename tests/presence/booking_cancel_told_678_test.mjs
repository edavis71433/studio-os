// ── Canceling a booking says what became of the customer's email (builder item 678, F264) ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_cancel_told_678_test.mjs
//
// The business cancels a booking with a paid deposit. The answer said "The customer was emailed" before the email
// had gone, whatever became of it, and also when the customer had left only a phone number. Now:
//   A  it went: said, as before
//   B  they left no email: said, with what to do, and nothing is sent
//   C  the email service refused it, or never got it: said, never "was emailed"
//   D  no answer from the email service, or none soon: nobody can tell, and it says so without holding up the press
//   E  the refund, taken or refused by Stripe, is said right beside each
//   F  a booking without a deposit is told the same way
//   G  what the studio has to do about it stays on the booking's row, since the message goes away by itself
// What the page asks first (presence-core.js) is in tests/e2e/booking-deposits-312.spec.ts.
// The real route on the stand-in database; Stripe and the email service are pretend, and every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const restore = pinClock('2026-12-22T17:00:00Z', { ticking: true });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-678');
Deno.env.set('STRIPE_SECRET', 'rk_test_made_up');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mail = { how: 'take', out: [], held: null, open: null };   // 'slow': the email service answers once open() is called
const stripe = { refuses: false, refunds: 0 };
const handed = [];
globalThis.EdgeRuntime = { waitUntil: (p) => handed.push(p) };
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') {
    if (mail.how === 'refuse') return reply(422, { name: 'validation_error', message: 'Invalid `to` field' });
    if (mail.how === 'drop') { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
    if (mail.how === 'slow') await mail.held;
    mail.out.push(JSON.parse(String(init.body)));
    return reply(200, { id: `em_${mail.out.length}` });
  }
  if (u.hostname === 'api.stripe.com') {
    if (u.pathname !== '/v1/refunds') return reply(404, { error: { message: 'unplanned' } });
    if (stripe.refuses) return reply(400, { error: { type: 'invalid_request_error', code: 'insufficient_funds', message: 'not enough' } });
    stripe.refunds++;
    return reply(200, { id: 're_Fake678000000001', object: 'refund', status: 'succeeded' });
  }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return reply(200, true);
  return pg(url, init);
};
const { handleBookingCancel } = await import('../../supabase/functions/presence/routes/booking.ts');

const SID = 'b6780000-0000-4000-8000-000000000001', CLIENT = 'c6780000-0000-4000-8000-000000000001', APPT = 'e6780000-0000-4000-8000-000000000001';
const SITE = { id: SID, client_id: CLIENT, status: 'live', edition: 'presence' };
const PAID = { deposit_cents: 2000, deposit_state: 'paid', deposit_refund_hours: 24, deposit_payment: 'pi_Fake678Paid000001', deposit_account: 'acct_Fake678Biz0001', deposit_session: 'cs_test_Fake678Paid0000001' };
function world(over = {}) {
  db.reset({
    presence_sites: [{ id: SID, client_id: CLIENT, status: 'live' }], clients: [{ id: CLIENT, name: 'Marlow Salon', email: 'owner@salon.example' }],
    presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'hello@salon.example' }], presence_locations: [], presence_settings: [], presence_media: [], presence_customer_agency: [],
    presence_plan_notices: [], suppressed_emails: [], presence_service_links: [],
    presence_appointments: [{ id: APPT, site_id: SID, type_name: 'Classic cut', customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '555 0100', status: 'confirmed', slot_start: '2026-12-24T17:00:00Z', slot_end: '2026-12-24T18:00:00Z', slot_start_local: '2026-12-24T09:00', duration_min: 60, price_cents: 4000, created_at: '2026-12-20T17:00:00Z', updated_at: '2026-12-20T17:00:00Z', ...PAID, ...over }],
  });
  Object.assign(mail, { how: 'take', out: [] }); mail.held = new Promise((r) => { mail.open = r; }); Object.assign(stripe, { refuses: false, refunds: 0 }); handed.length = 0;
}
/** The owner presses Cancel. What the page is told, and how long the press took. */
const cancel = async () => {
  const from = performance.now();
  const r = await quiet(() => handleBookingCancel(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), SITE, APPT, { kind: 'client', userId: 'u', email: 'owner@salon.example', jwt: 'x' }, {}));
  const b = await r.json();
  return { status: r.status, said: String(b?.data?.message || ''), stays: String(b?.data?.appointment?.told_text || ''), ms: performance.now() - from, canceled: db.tables.presence_appointments[0].status === 'canceled' };
};
const EMAILED = /was emailed/;
const NONE = { deposit_cents: null, deposit_state: null, deposit_payment: null, deposit_account: null, deposit_session: null };

// ═══ A. it went ═══
{
  world();
  const r = await cancel();
  ok('A: their email went and the deposit went back: both said, in the words there were', r.status === 200 && r.canceled && r.said === 'Canceled. The customer was emailed, and their $20 deposit was refunded.' && mail.out.length === 1 && stripe.refunds === 1, r.said);
}
// ═══ B. no email ═══
{
  world({ customer_email: '' });
  const r = await cancel();
  ok('B: they left only a phone number: it never says they were emailed', r.canceled && !EMAILED.test(r.said) && mail.out.length === 0, r.said);
  ok('B: …it says to let them know, and that the deposit went back', /They left no email, so let them know yourself\./.test(r.said) && /their \$20 deposit was refunded/.test(r.said), r.said);
}
// ═══ C. it didn't go ═══
{
  world(); mail.how = 'refuse';
  const r = await cancel();
  ok('C: the email service refused it: never "was emailed", and what to do', r.canceled && !EMAILED.test(r.said) && /Our email to them didn’t go, so let them know yourself\./.test(r.said) && /their \$20 deposit was refunded/.test(r.said), r.said);
  world(); db.tables.suppressed_emails.push({ id: 'f6780000-0000-4000-8000-000000000001', email: 'lee@customer.example', reason: 'bounce', scope: null, created_at: '2026-12-01T00:00:00Z' });
  const s = await cancel();
  ok('C: their address bounced before, so nothing is sent: said the same way', mail.out.length === 0 && !EMAILED.test(s.said) && /didn’t go, so let them know yourself/.test(s.said), s.said);
}
// ═══ D. nobody can tell ═══
{
  world(); mail.how = 'drop';
  const r = await cancel();
  ok('D: no answer from the email service, so it may have gone: neither claimed nor denied', !EMAILED.test(r.said) && !/didn’t go/.test(r.said) && /can’t tell/.test(r.said) && /let them know yourself/.test(r.said), r.said);
  world(); mail.how = 'slow';
  const p = await cancel();
  ok('D: an answer that takes long doesn’t hold up the press, and nothing is claimed', p.status === 200 && p.ms < 8000 && !EMAILED.test(p.said) && /can’t tell/.test(p.said), `${Math.round(p.ms)} ms: ${p.said}`);
  mail.open(); await Promise.allSettled(handed);
  ok('D: …and the email is still finished by the runtime', mail.out.length === 1 && mail.out[0].to === 'lee@customer.example');
}
// ═══ E. the refund beside each ═══
{
  world(); stripe.refuses = true;
  const r = await cancel();
  ok('E: Stripe refused the refund and their email went: as it was said', r.said === 'Canceled, and the customer was emailed. Stripe didn’t take the refund of their $20 deposit: refund it in your Stripe.', r.said);
  world({ customer_email: '' }); stripe.refuses = true;
  const s = await cancel();
  ok('E: …and they left no email: both are said, and neither is claimed', !EMAILED.test(s.said) && !/was refunded/.test(s.said) && /let them know yourself/.test(s.said) && /refund it in your Stripe\.$/.test(s.said), s.said);
}
// ═══ F. no deposit ═══
{
  world({ ...NONE, customer_email: '' });
  const r = await cancel();
  ok('F: no deposit and no email', r.canceled && r.said === 'Canceled. They left no email, so let them know yourself.', r.said);
  world(NONE); mail.how = 'refuse';
  const s = await cancel();
  ok('F: no deposit and an email that didn’t go: the page can’t say it did', !!s.said && !EMAILED.test(s.said) && /didn’t go/.test(s.said) && !/deposit|refund/.test(s.said), s.said || '(nothing said, so the page says it was emailed)');
}
// ═══ G. it stays on the row ═══
{
  const LET = ', so let them know yourself.';
  world(); mail.how = 'refuse';
  const c = await cancel();
  ok('G: an email that didn’t go: the booking goes on saying it once the message has gone', c.stays === `Our email to them didn’t go${LET}` && c.said.includes(c.stays), JSON.stringify(c.stays));
  world(NONE); mail.how = 'drop';
  const d = await cancel();
  ok('G: …and one nobody can tell about', d.stays === `We can’t tell whether our email to them went${LET}` && d.said.includes(d.stays), JSON.stringify(d.stays));
  world();
  const a = await cancel();
  ok('G: one that went leaves nothing to do, so nothing stays', a.stays === '' && EMAILED.test(a.said), JSON.stringify(a.stays));
  world({ customer_email: '' });
  const b = await cancel();
  ok('G: a booking with no email says so on its row already (presence-core.js bkApptInfo), so it isn’t said twice', b.stays === '', JSON.stringify(b.stays));
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ A CANCELED BOOKING, AND WHAT BECAME OF ITS EMAIL (678, F264): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
