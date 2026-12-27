// ── A trial or a grace period ends when its row says so (sales item 358, F469) ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_ends_358_test.mjs
//
// The hourly job reads every plan, then ends the trials and grace periods that ran out. A write that finds no row answers
// "ok" as well, so a plan paid for, paused or ended by another run in between was counted as ended here, and its customer was
// told that it had. A write also ended a plan that had been paid for since it was read. Now:
//   A  a trial and a grace period that ran out end, are counted once and told once, as before
//   B  changed in between: nothing is counted, nothing is written over, and nobody is told
//   C  a save that failed isn't counted: the job hears of it and the next run does it
//   D  a plan that ended with no date on it, and is running again by the time it would get one: nobody is told it ended
// The real sweep on the stand-in database. `between` is what somebody else does after the job read the plans and before it
// writes. Every name is made up, and no email leaves.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-22T18:00:00.000Z';
const restore = pinClock(NOW);
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mail = [];
let between = null, refuse = false;
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'resend.test') { mail.push(JSON.parse(String(init.body))); return reply(200, { id: `em_${mail.length}` }); }
  // the job's own write on a plan: its end, or the date of it (never the sweep's mark that it looked)
  if (u.pathname === '/rest/v1/presence_entitlements' && String(init.method).toUpperCase() === 'PATCH' && /"status"|"lapsed_at"/.test(String(init.body))) {
    if (between) { const f = between; between = null; f(db.tables.presence_entitlements[0]); }
    if (refuse) return reply(500, { message: 'boom' });
  }
  return pg(url, init);
};
const { runLifecycleSweep } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');

const C = 'c3580000-0000-4000-8000-000000000001', S = 'a3580000-0000-4000-8000-000000000001';
const TRIAL = { status: 'active', trial_ends_at: '2026-12-22T17:30:00Z', stripe_subscription_id: null, grace_until: null, lapsed_at: null };
const GRACE = { status: 'active', trial_ends_at: null, stripe_subscription_id: 'sub_Made358Up', grace_until: '2026-12-22T17:30:00Z', lapsed_at: null };
function world(plan) {
  db.reset({
    presence_entitlements: [{ client_id: C, product: 'presence', updated_at: '2026-12-01T00:00:00Z', last_swept_at: null, note: null, ...plan }],
    presence_sites: [{ id: S, client_id: C, status: 'live', last_published_at: null, netlify_site_id: null }], clients: [{ id: C, name: 'Harbor Yoga', email: 'owner@harbor.example' }],
    presence_plan_notices: [], suppressed_emails: [], presence_settings: [], presence_identity: [], presence_media: [], presence_customer_agency: [],
  });
  mail.length = 0; between = null; refuse = false;
}
const plan = () => db.tables.presence_entitlements[0];
const run = () => quiet(() => runLifecycleSweep(5));
const told = () => db.tables.presence_plan_notices.map((n) => n.kind);
const seen = (r) => JSON.stringify({ r, plan: plan(), told: told(), mail: mail.map((m) => m.subject) });
const at = (iso) => { const p = Date.parse(iso); return Number.isFinite(p) ? new Date(p).toISOString() : null; };

// ═══ A. it ran out, and nobody touched it ═══
{
  world(TRIAL);
  const r = await run();
  ok('A: a trial that ran out ends, is counted once, and its customer is told', r.expired_trials === 1 && r.failures === 0 && plan().status === 'lapsed' && at(plan().lapsed_at) === NOW && told().join() === 'trial_ended' && mail.length === 1 && /trial has ended/.test(mail[0].subject), seen(r));
  const again = await run();
  ok('A: …and nothing more the next hour', again.expired_trials === 0 && mail.length === 1, seen(again));
  world(GRACE);
  const g = await run();
  ok('A: a grace period that ran out ends, is counted once, and its customer is told', g.grace_lapsed === 1 && g.failures === 0 && plan().status === 'lapsed' && at(plan().lapsed_at) === NOW && told().join() === 'account_lapsed' && mail.length === 1, seen(g));
}
// ═══ B. somebody changed it in between ═══
const PAID = { status: 'active', trial_ends_at: null, grace_until: null, stripe_subscription_id: 'sub_Made358Paid', current_period_end: '2027-01-22T18:00:00Z' };
const ENDED = { status: 'lapsed', lapsed_at: '2026-12-22T17:59:58.000Z' };
for (const [what, was, change] of [
  ['a trial they paid for', TRIAL, PAID],
  ['a trial another run had ended', TRIAL, ENDED],
  ['a trial whose site went to the Trash', TRIAL, { status: 'paused', note: 'site-in-trash' }],
  ['a grace period that was paid', GRACE, { grace_until: null }],
  ['a grace period another run had ended', GRACE, ENDED],
]) {
  world(was); between = (row) => Object.assign(row, change);
  const r = await run(), now = plan();
  ok(`B: ${what} in between: not counted, and nobody is told it ended`, r.expired_trials === 0 && r.grace_lapsed === 0 && told().length === 0 && mail.length === 0, seen(r));
  ok(`B: …and the plan stays as it was left`, Object.entries(change).every(([k, v]) => now[k] === v) && sweepIssues({ lifecycle: r }).length === 0, seen(r));
}
// ═══ C. the save failed ═══
for (const [what, was, count] of [['a trial', TRIAL, 'expired_trials'], ['a grace period', GRACE, 'grace_lapsed']]) {
  world(was); refuse = true;
  const r = await run();
  ok(`C: ${what} whose end couldn’t be saved isn’t counted, nobody is told, and the 15-minute job hears of it`, r[count] === 0 && plan().status === 'active' && mail.length === 0 && told().length === 0 && sweepIssues({ lifecycle: r }).length === 1, seen(r));
  refuse = false; const next = await run();
  ok(`C: …and the next run ends it and tells them, once`, next[count] === 1 && plan().status === 'lapsed' && mail.length === 1 && sweepIssues({ lifecycle: next }).length === 0, seen(next));
}
// ═══ D. ended before, with no date on it ═══
{
  world({ ...GRACE, status: 'lapsed' });
  const r = await run();
  ok('D: a plan that ended with no date gets today’s', at(plan().lapsed_at) === NOW && told().join() === 'account_lapsed', seen(r));
  world({ ...GRACE, status: 'lapsed' }); between = (row) => Object.assign(row, PAID);
  const s = await run();
  ok('D: …running again by then: it gets no date, and nobody is told it ended', plan().status === 'active' && plan().lapsed_at === null && told().length === 0 && mail.length === 0, seen(s));
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ A PLAN ENDS WHEN ITS ROW SAYS SO (sales 358, F469): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
