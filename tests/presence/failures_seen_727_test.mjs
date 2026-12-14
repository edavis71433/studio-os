// ── Builder item 727, the rest: the failure emails say true things, once ───────────────────
//   deno run --allow-read --allow-env tests/presence/failures_seen_727_test.mjs
//
// Dec 13 review (reports L11 #8, L08 #10; 00-all-findings.md F686, F685). Round eight (PR 695) kept one
// failing chore from ending the 15-minute run. The rest:
//   · the scheduler's failure email promised "automatic retry" that nothing runs (the retry task isn't
//     scheduled) and went out every hour a site kept failing; now each site is named once a day, and the
//     words say what happens next;
//   · a failed access-record write emailed ops once per request (a page's thirty-odd requests on a bad
//     day), without waiting for the send; now at most once every ten minutes, waited for, with a count.
// Not here: writing polite 500/502/504 answers to the crash list (index.ts, review 07 #2), named in the
// hand-over note.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-13T10:00:00.000Z', { ticking: true });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@studio.example');
const db = installFakePostgrest({});
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const sent = [];
const hits = new Map();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, subject: String(b.subject || ''), html: String(b.html || '') }); return new Response(JSON.stringify({ id: 're' + sent.length }), { status: 200 }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) { const b = JSON.parse(String(init.body || '{}')); const n = (hits.get(b.p_bucket) || 0) + 1; hits.set(b.p_bucket, n); return new Response(JSON.stringify(n <= b.p_max), { status: 200 }); }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';

// ═══ the scheduler's failure email ═══
{
  const S = await import(`${P}/ops/scheduler.ts`);
  const fail = (id) => ({ site_id: id, ok: false, steps: { observe: false }, error: 'observe failed' });
  if (typeof S.alertFailures !== 'function') ok('the scheduler\'s alert can be driven', false, 'not exported');
  else {
    await S.alertFailures('cycle', 2, 10, [fail('site-a'), fail('site-b')]);
    ok('the first failure of the day is emailed, and says what really happens next', sent.length === 1 && /checked again within the hour/.test(sent[0].html) && !/automatic retry/.test(sent[0].html) && /2 of 10/.test(sent[0].subject), JSON.stringify(sent.map((m) => [m.subject, m.html.slice(0, 160)])));
    await S.alertFailures('cycle', 2, 10, [fail('site-a'), fail('site-b')]);
    ok('the same sites failing an hour later send nothing more that day', sent.length === 1);
    await S.alertFailures('cycle', 1, 10, [fail('site-c')]);
    ok('a new site failing is named, alone', sent.length === 2 && /site-c/.test(sent[1].html) && !/site-a/.test(sent[1].html) && /this one is new today/.test(sent[1].html));
  }
}

// ═══ the access-record write ═══
{
  const Sc = await import(`${P}/lib/scope.ts`);
  db.reset({});
  db.fail.add('presence_scoped_access_events');
  const before = sent.length;
  const row = { outcome: 'allowed', reason: '', client_site_id: 'c1', agency_id: 'a1' };
  if (typeof Sc.logScopedAccess !== 'function') ok('the access record can be driven', false, 'not exported');
  else {
    for (let i = 0; i < 30; i++) await Sc.logScopedAccess(row);
    const mails = sent.slice(before);
    ok('thirty failed access records in a row send one email, waited for, not thirty', mails.length === 1 && mails[0].to === 'ops@studio.example' && /at most once every ten minutes/.test(mails[0].html), String(mails.length));
  }
  db.fail.delete('presence_scoped_access_events');
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ FAILURES SEEN (builder item 727): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
