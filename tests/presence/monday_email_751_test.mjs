// ── The weekly email goes on Monday morning, once (builder item 751, F517) ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/monday_email_751_test.mjs
//
// The email with the studio's week went seven days after the last one, whatever day that was, and was noted as sent even
// when the send had failed, so a week was lost. Now:
//   A  it goes on Monday from nine in the morning, once, and again the next Monday
//   B  Monday and nine are the studio's own
//   C  a send that failed is tried again the same day, and the 15-minute job hears of it; Tuesday is too late
//   D  never twice: two runs at once, an answer that was lost, a note that didn't save
//   E  a read that fails sends nothing: it waits for the next run
//   F  an address that takes nothing more is said once, not all day
// The real sweep on the stand-in database; the email service is pretend and knows a key for a day, as the real one does.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('OPS_ALERT_EMAIL', 'owner@studio.example');
const db = installFakePostgrest({});

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mail = { next: [], sent: [], keys: new Map(), tries: 0 };
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname !== 'resend.test') return pg(url, init);
  mail.tries++;
  const how = mail.next.shift() || 'take', key = new Headers(init.headers).get('Idempotency-Key'), body = String(init.body);
  if (how === 'busy') return reply(429, { name: 'rate_limit_exceeded', message: 'Too many requests' });
  if (how === 'down') return reply(503, { message: 'unavailable' });
  const before = key ? mail.keys.get(key) : null;
  if (before) return before.body === body ? reply(200, { id: before.id }) : reply(409, { name: 'invalid_idempotent_request', message: 'x' });
  const sent = { id: `em_${mail.sent.length + 1}`, body };
  mail.sent.push({ at: new Date().toISOString(), ...JSON.parse(body) });
  if (key) mail.keys.set(key, sent);
  if (how === 'answer lost') { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
  return reply(200, { id: sent.id });
};
const { runWeeklyDigest } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');

const OWN = 'a7510000-0000-4000-8000-000000000001';
let restore = () => {};
const at = (iso) => { restore(); restore = pinClock(iso); };
/** The last one went a week before Thursday, Dec 24, at noon in Burbank. */
function world({ zone = 'America/Los_Angeles', last = '2026-12-17T20:00:00Z' } = {}) {
  db.reset({
    presence_ops_state: [{ id: 1, last_digest_at: last }],
    presence_identity: [{ site_id: OWN, business_name: 'Marlow & Co', email: 'owner@studio.example' }],
    presence_locations: zone ? [{ id: 'b7510000-0000-4000-8000-000000000001', site_id: OWN, timezone: zone, created_at: '2026-01-01T00:00:00Z' }] : [],
    presence_entitlements: [], presence_form_submissions: [], presence_publishes: [], presence_deals: [], presence_invoices: [], presence_deal_events: [], presence_money_returns: [],
    presence_agency_members: [], presence_agency_clients: [], suppressed_emails: [],
  });
  Object.assign(mail, { next: [], sent: [], keys: new Map(), tries: 0 });
}
const run = () => quiet(() => runWeeklyDigest().catch((e) => ({ ok: false, threw: String(e?.message || e) })));
/** The 15-minute job hears that something is wrong. */
const heard = (r) => sweepIssues({ digest: r }).length === 1;
const noted = () => db.tables.presence_ops_state[0].last_digest_at;
const seen = (r) => JSON.stringify({ r, sent: mail.sent.map((m) => m.at), noted: noted() });
const MON = '2026-12-28T17:00:00.000Z';   // nine in the morning in Burbank

// ═══ A. Monday from nine, once ═══
{
  world();
  let r;
  for (const [day, iso] of [['Thursday at noon, seven days after the last', '2026-12-24T20:00:00Z'], ['Friday', '2026-12-25T18:00:00Z'], ['Sunday', '2026-12-27T18:00:00Z'], ['Monday at one minute to nine', '2026-12-28T16:59:00Z']]) {
    at(iso); r = await run();
    ok(`A: nothing on ${day}, and nothing is wrong`, mail.sent.length === 0 && !heard(r), seen(r));
  }
  at(MON); r = await run();
  ok('A: Monday at nine it goes', mail.sent.length === 1 && mail.sent[0].to === 'owner@studio.example' && /Your week in one glance/.test(mail.sent[0].subject) && r.sent === 1 && !heard(r), seen(r));
  for (const iso of ['2026-12-28T18:00:00Z', '2026-12-29T07:30:00Z', '2026-12-29T17:00:00Z']) { at(iso); r = await run(); }
  ok('A: …not again that day or the next', mail.sent.length === 1 && !heard(r), seen(r));
  at('2027-01-04T17:20:00Z'); await run();
  ok('A: …and the Monday after, though that is less than a week and a day on', mail.sent.length === 2, seen());
  world({ last: null }); at('2026-12-30T18:00:00Z'); await run();
  const early = mail.sent.length; at('2027-01-04T18:00:00Z'); await run();
  ok('A: a new studio’s first one waits for its Monday too', early === 0 && mail.sent.length === 1, seen());
}
// ═══ B. the studio's own Monday ═══
{
  const goes = async (zone, iso) => { world({ zone }); at(iso); await run(); return mail.sent.length; };
  ok('B: nine in New York is six in Burbank: one goes, the other waits', await goes('America/New_York', '2026-12-28T14:00:00Z') === 1 && await goes('America/Los_Angeles', '2026-12-28T14:00:00Z') === 0);
  ok('B: Monday in Sydney is still Sunday in Burbank', await goes('Australia/Sydney', '2026-12-27T22:30:00Z') === 1 && await goes('America/Los_Angeles', '2026-12-27T22:30:00Z') === 0);
  ok('B: late on Burbank’s Sunday it is Monday in London: nothing', await goes('America/Los_Angeles', '2026-12-28T06:00:00Z') === 0);
  ok('B: with no zone on file, Burbank’s', await goes('', '2026-12-28T16:30:00Z') === 0 && await goes('', MON) === 1);
}
// ═══ C. a send that failed ═══
for (const how of ['busy', 'down']) {
  world(); mail.next = [how]; at(MON);
  const first = await run(), wasNoted = noted();
  ok(`C (${how}): a send that failed isn’t noted as sent, and the 15-minute job hears of it`, mail.sent.length === 0 && wasNoted === '2026-12-17T20:00:00Z' && heard(first), seen(first));
  at('2026-12-28T17:15:00Z'); const then = await run();
  ok(`C (${how}): …it is tried again the same day, and goes`, mail.sent.length === 1 && !heard(then), seen(then));
  at('2026-12-28T18:15:00Z'); await run();
  ok(`C (${how}): …once`, mail.sent.length === 1, seen());
}
{
  world(); at('2026-12-29T07:45:00Z'); mail.next = ['busy']; await run();   // a quarter to midnight on Monday
  at('2026-12-29T17:00:00Z'); const r = await run();
  ok('C: Tuesday is too late: the next one is the next Monday’s', mail.sent.length === 0 && !heard(r), seen(r));
}
// ═══ D. never twice ═══
{
  world(); at(MON); await Promise.all([run(), run()]);
  ok('D: two runs at the same moment: one email', mail.sent.length === 1, seen());
  world(); mail.next = ['answer lost']; at(MON);
  const lost = await run();
  db.tables.presence_form_submissions.push({ id: 'c7510000-0000-4000-8000-000000000001', site_id: OWN, status: 'new', spam: false, created_at: '2026-12-26T17:00:00Z' });   // its words have changed since
  at('2026-12-28T17:15:00Z'); const next = await run();
  ok('D: it went and the answer was lost: asked again with the same key, so still one email', heard(lost) && mail.tries === 2 && mail.sent.length === 1 && !heard(next) && noted() > MON, seen([lost, next]));
  world(); at(MON); db.failMethod.set('presence_ops_state', 'PATCH');
  const unsaved = await run();
  db.failMethod.clear(); at('2026-12-28T17:15:00Z'); const saved = await run();
  ok('D: the note that it went didn’t save: heard, and the next run writes it without a second email', heard(unsaved) && mail.sent.length === 1 && !heard(saved) && noted() > MON, seen([unsaved, saved]));
}
// ═══ E. a read that fails ═══
for (const [what, table] of [['when the last one went', 'presence_ops_state'], ['whose studio it is', 'presence_identity'], ['its time zone', 'presence_locations']]) {
  // eight days after the last one, but this Monday's went already: a failed read must not send it again
  world({ last: table === 'presence_ops_state' ? '2026-12-28T17:01:00Z' : '2026-12-20T20:00:00Z' }); at('2026-12-28T18:00:00Z'); db.fail.add(table);
  const r = await run(), none = mail.sent.length === 0;
  db.fail.clear(); await run();
  ok(`E: ${what} can’t be read: nothing goes and the 15-minute job hears; then as it should`, none && heard(r) && mail.sent.length === (table === 'presence_ops_state' ? 0 : 1), seen(r));
}
// ═══ F. an address that takes nothing more ═══
{
  world(); db.tables.suppressed_emails.push({ id: 'd7510000-0000-4000-8000-000000000001', email: 'owner@studio.example', reason: 'bounce', scope: null, created_at: '2026-12-01T00:00:00Z' });
  at(MON); const first = await run(); at('2026-12-28T17:15:00Z'); const then = await run();
  ok('F: the owner’s address bounced before: nothing goes, said once, not all day', mail.tries === 0 && heard(first) && !heard(then), seen([first, then]));
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ THE WEEKLY EMAIL, ON MONDAY MORNING (751, F517): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
