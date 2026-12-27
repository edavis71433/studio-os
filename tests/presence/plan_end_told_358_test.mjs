// ── A trial that ended is told, also when only the answer to its save was lost (sales item 358) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_end_told_358_test.mjs
//
// The hourly job saves a plan's end and counts it only when the save found the plan. When the save was done and its answer came
// back as an error, the second try found no running plan any more, which read as "somebody else changed it": the plan was over,
// and "Your trial has ended" went to nobody, then or later. With no answer at all the whole step stopped there.
//   A  the answer lost (never came, 504, 500): ended, counted once, told once; nothing more the next hour
//   B  both tries' answers lost, or the first never got there and the second's was lost: the same
//   C  paid for in the meantime, with an answer lost: still running, and nobody is told anything
//   D  nothing can be saved or read: not counted, the job hears of it, and the next run ends it and tells them
// The real sweep on the stand-in database. Every name is made up, and no email leaves.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
let restore = pinClock('2026-12-22T18:00:00.000Z');
const moveTo = (t) => { restore(); restore = pinClock(t); };
for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_key', RESEND_API_URL: 'https://resend.test/emails', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + JSON.stringify(note) : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reply = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
const mail = [];
let lost = null, down = false;   // lost: { times, how, first, never }: a save that is done and not heard; how 0 = no answer; the first `never` of them aren't done
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = String(init.method || 'GET').toUpperCase();
  if (u.hostname === 'resend.test') { mail.push(JSON.parse(String(init.body))); return reply(200, { id: `em_${mail.length}` }); }
  if (u.pathname === '/rest/v1/presence_entitlements') {
    const end = method === 'PATCH' && /"status"/.test(String(init.body));
    if (down && (end || /lapsed_at=eq/.test(u.search))) return reply(503, { message: 'upstream' });
    if (end && lost?.times > 0) {
      lost.times--;
      if (lost.first) { lost.first(db.tables.presence_entitlements[0]); lost.first = null; }
      if (lost.never > 0) lost.never--; else await pg(url, init);
      if (lost.how) return reply(lost.how, { message: 'upstream timed out' });
      throw new TypeError('connection closed before the answer');
    }
  }
  return await pg(url, init);
};
const { runLifecycleSweep } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');
const C = 'c3580000-0000-4000-8000-000000000002', S = 'a3580000-0000-4000-8000-000000000002';
const TRIAL = { status: 'active', trial_ends_at: '2026-12-22T17:30:00Z', stripe_subscription_id: null, grace_until: null, lapsed_at: null };
const GRACE = { status: 'active', trial_ends_at: null, stripe_subscription_id: 'sub_Made358Up', grace_until: '2026-12-22T17:30:00Z', lapsed_at: null };
function world(plan) {
  moveTo('2026-12-22T18:00:00.000Z'); mail.length = 0; lost = null; down = false;
  db.reset({
    presence_entitlements: [{ client_id: C, product: 'presence', updated_at: '2026-12-01T00:00:00Z', last_swept_at: null, note: null, ...plan }],
    presence_sites: [{ id: S, client_id: C, status: 'live', last_published_at: null, netlify_site_id: null }], clients: [{ id: C, name: 'Harbor Yoga', email: 'owner@harbor.example' }],
    presence_plan_notices: [], suppressed_emails: [], presence_settings: [], presence_identity: [], presence_media: [], presence_customer_agency: [],
  });
}
const plan = () => db.tables.presence_entitlements[0];
const run = () => quiet(() => runLifecycleSweep(5)).catch((e) => ({ threw: String(e?.message || e) }));
const told = () => db.tables.presence_plan_notices.map((n) => n.kind).join();
const seen = (r) => ({ r, plan: plan(), told: told(), mail: mail.map((m) => m.subject) });

for (const [what, was, count, kind, words] of [['a trial', TRIAL, 'expired_trials', 'trial_ended', /trial has ended/], ['a grace period', GRACE, 'grace_lapsed', 'account_lapsed', /subscription has ended/]]) {
  for (const how of [0, 504, 500]) {
    world(was); lost = { times: 1, how };
    const r = await run();
    ok(`A: ${what}, its save done and the answer ${how || 'never there'}: ended, counted once, and they are told`, r[count] === 1 && r.failures === 0 && plan().status === 'lapsed' && told() === kind && mail.length === 1 && words.test(mail[0].subject), seen(r));
    moveTo('2026-12-22T19:00:00.000Z'); const again = await run();
    ok(`A: …and nothing more the next hour (${how || 'no answer'})`, again[count] === 0 && mail.length === 1, seen(again));
  }
  world(was); lost = { times: 2, how: 504 };
  const both = await run();
  ok(`B: ${what}, and neither try was heard: the same`, both[count] === 1 && both.failures === 0 && told() === kind && mail.length === 1, seen(both));
  world(was); lost = { times: 2, how: 504, never: 1 };
  const late = await run();
  ok(`B: ${what}, the first try never got there and the second wasn’t heard: the same, with the day it ended`, late[count] === 1 && late.failures === 0 && told() === kind && mail.length === 1 && Date.parse(plan().lapsed_at) === Date.now(), seen(late));
  world(was); lost = { times: 1, how: 504, first: (row) => Object.assign(row, { status: 'active', trial_ends_at: null, grace_until: null, stripe_subscription_id: 'sub_Made358Paid' }) };
  const paid = await run();
  ok(`C: ${what} that was paid in the meantime: still running, nobody is told`, !paid[count] && plan().status === 'active' && !told() && !mail.length, seen(paid));
  world(was); down = true;
  const none = await run();
  ok(`D: ${what} that can’t be saved: not counted, and the job hears of it`, none[count] === 0 && plan().status === 'active' && !mail.length && sweepIssues({ lifecycle: none }).length === 1, seen(none));
  down = false; const next = await run();
  ok(`D: …the next run ends it and tells them, once`, next[count] === 1 && plan().status === 'lapsed' && mail.length === 1, seen(next));
}
restore();
const bad = results.filter((x) => !x).length;
console.log(bad ? `\nFAILED: ${bad} of ${results.length}` : `\nAll ${results.length} passed`);
if (bad) Deno.exit(1);
