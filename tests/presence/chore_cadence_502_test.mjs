// ── Builder item 502: one "what is due" read a run; money hourly, housekeeping daily ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/chore_cadence_502_test.mjs
// The 15-minute job ran all 51 chores every run, about 120 database trips to learn there was nothing
// to do (the Nov 29 review, file 15, finding 11). Now one read a run (presence_chores_claim, 0427)
// says which hourly and daily chores are due and claims them (ops/chore_cadence.ts). The rule: no
// chore may run twice or be skipped. This proves it on the real job and on the gate:
//   1  the cadences: every chore of the job has one; the chores with clock windows or customers
//      waiting run every time; the morning-gated ones never only daily
//   2  a whole day of runs: every-run chores 96 times, hourly ones once in each UTC hour, daily ones
//      once, and never twice in a slot
//   3  overlapping runs never both run a chore; a failed chore is tried again on the next run until
//      it runs clean; a run that dies lets go after the 20-minute claim
//   4  the real job: the first run runs everything; the next one runs the every-run chores and
//      writes every chore's line in its note; the next hour runs the hourly ones; without the ledger
//      (before 0427) everything runs, as before; and the calls a quiet run makes, before and after
// The ledger's two functions are played here by a twin of their SQL (migration 0427), on the
// in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SECRET = 'test-scheduler-secret';
Deno.env.set('SCHEDULER_SECRET', SECRET);
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
for (const k of ['RESEND_KEY', 'STRIPE_SECRET', 'ANTHROPIC_KEY', 'PLACES_KEY', 'PEXELS_API_KEY']) Deno.env.delete(k);
const db = installFakePostgrest();

// ── the twin of presence_chores_claim and presence_chore_done (0427) ──
let ledgerOn = true;
const nowMs = () => Date.now();
function claim(slots, leaseSeconds) {
  const T = (db.tables.presence_chore_runs ||= []);
  for (const chore of Object.keys(slots)) if (!T.some((r) => r.chore === chore)) T.push({ chore, claimed_slot: null, claimed_at: null, finished_slot: null, finished_at: null, last_ok: null, runs: 0 });
  const lease = Math.max(60, leaseSeconds ?? 1200) * 1000;
  const took = [];
  for (const [chore, slot] of Object.entries(slots)) {
    const r = T.find((x) => x.chore === chore);
    if (r.finished_slot === slot) continue;
    if (r.claimed_slot === slot && r.claimed_at !== null && Date.parse(r.claimed_at) >= nowMs() - lease) continue;
    r.claimed_slot = slot; r.claimed_at = new Date(nowMs()).toISOString(); took.push(chore);
  }
  return took.sort();
}
function finish(chore, slot, okRun) {
  const r = (db.tables.presence_chore_runs || []).find((x) => x.chore === chore && x.claimed_slot === slot);
  if (!r) return;
  if (okRun) { r.finished_slot = slot; r.finished_at = new Date(nowMs()).toISOString(); } else { r.claimed_slot = null; r.claimed_at = null; }
  r.last_ok = okRun; r.runs++;
}
const fake = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname === '/rest/v1/rpc/presence_chores_claim' || u.pathname === '/rest/v1/rpc/presence_chore_done') {
    db.log.push({ method: 'POST', url: u.pathname, body: null });
    if (!ledgerOn) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404 });
    const b = JSON.parse(String(init.body || '{}'));
    if (u.pathname.endsWith('claim')) return new Response(JSON.stringify(claim(b.p_slots || {}, b.p_lease_seconds)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    finish(b.p_chore, b.p_slot, b.p_ok === true);
    return new Response(null, { status: 204 });
  }
  return fake(url, init);
};

const C = await import('../../supabase/functions/presence/ops/chore_cadence.ts');
const { handleSystem } = await import('../../supabase/functions/presence/routes/system.ts');
let restore = pinClock('2026-12-06T16:00:00Z');
const moveTo = (iso) => { restore(); restore = pinClock(iso); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

try {
  // ═══ 1. the cadences ═══
  const cad = C.CHORE_CADENCE;
  const of = (c) => Object.keys(cad).filter((k) => cad[k] === c);
  ok('55 chores: 20 every run, 20 hourly, 15 daily (sales item 582 added the daily look for won deals left open; builder item 494 added the hourly booking review asks; 380 the speed test every run, 545 the hourly Google reviews read)', Object.keys(cad).length === 55 && of('tick').length === 20 && of('hour').length === 20 && of('day').length === 15, `${of('tick').length}/${of('hour').length}/${of('day').length}`);
  ok('a chore with a clock window of its own runs every time (traffic_spikes early in the UTC day, media_gc 03:00 to 03:15)', cad.traffic_spikes === 'tick' && cad.media_gc === 'tick');
  ok('a customer waiting on a time, and money mail, run every time', ['scheduled_posts', 'scheduled_publishes', 'window_expiry', 'broadcasts', 'booking_reminders', 'deposit_holds', 'email_outbox', 'stripe_check', 'reconcile_billing', 'retainer_changes', 'heartbeat', 'reconcile', 'stale_runs', 'cycle'].every((k) => cad[k] === 'tick'));
  ok('the morning-gated chores ("from 9 am the site\'s time") run at least hourly, never only daily', ['invoice_nudges', 'deal_nudges', 'recurring_invoices', 'review_requests', 'booking_followups', 'approval_reminders'].every((k) => cad[k] === 'hour' || cad[k] === 'tick'));
  ok('the slots: a UTC hour, and the day that starts at 16:00 UTC (8 am Pacific)', C.slotFor('hour', Date.parse('2026-12-06T17:59:59Z')) === '2026-12-06T17' && C.slotFor('day', Date.parse('2026-12-06T15:59:59Z')) === '2026-12-05' && C.slotFor('day', Date.parse('2026-12-06T16:00:00Z')) === '2026-12-06' && C.slotFor('tick', 0) === '');

  // ═══ 2. a whole day of runs, at the gate ═══
  db.reset({ presence_chore_runs: [] });
  const ran = new Map(), slotsRun = new Map();
  for (let i = 0; i < 96; i++) {
    const at = Date.parse('2026-12-06T16:00:00Z') + i * 15 * 60_000 + 7_000 * (i % 3);   // pg_cron's few seconds late, some runs
    moveTo(new Date(at).toISOString());
    const gate = await C.choresDue(at);
    for (const name of Object.keys(cad)) {
      if (!gate.runs(name)) continue;
      ran.set(name, (ran.get(name) || 0) + 1);
      const slot = C.slotFor(cad[name], at) || String(i);
      const key = `${name}|${slot}`;
      slotsRun.set(key, (slotsRun.get(key) || 0) + 1);
      await gate.done(name, true);
    }
  }
  const times = (c) => of(c).map((k) => ran.get(k) || 0);
  ok('in a day, each every-run chore runs 96 times', times('tick').every((n) => n === 96), times('tick').join());
  ok('…each hourly chore 24 times, once in each UTC hour', times('hour').every((n) => n === 24) && of('hour').every((k) => new Set([...slotsRun.keys()].filter((s) => s.startsWith(k + '|'))).size === 24), times('hour').join());
  ok('…each daily chore once', times('day').every((n) => n === 1), times('day').join());
  ok('no chore ran twice in a slot', [...slotsRun.values()].every((n) => n === 1));
  ok('one read a run: the claim, and a write only after a chore that was due', db.log.filter((c) => c.url === '/rest/v1/rpc/presence_chores_claim').length === 96);

  // ═══ 3. overlap, failure, a run that dies ═══
  db.reset({ presence_chore_runs: [] });
  moveTo('2026-12-07T09:00:00Z');
  const at = Date.parse('2026-12-07T09:00:00Z');
  const [a, b] = await Promise.all([C.choresDue(at), C.choresDue(at)]);
  const gated = [...of('hour'), ...of('day')].sort();
  ok('two runs at once: each due chore is claimed by exactly one of them', a.claimed.every((k) => !b.claimed.includes(k)) && JSON.stringify([...a.claimed, ...b.claimed].sort()) === JSON.stringify(gated), `${a.claimed.length} + ${b.claimed.length}`);
  const winner = a.claimed.includes('invoice_nudges') ? a : b;
  await winner.done('invoice_nudges', false);   // it reported a failure
  moveTo('2026-12-07T09:15:00Z');
  const next = await C.choresDue(Date.parse('2026-12-07T09:15:00Z'));
  ok('a chore that failed is tried again on the next run, in the same hour', next.runs('invoice_nudges') && next.claimed.includes('invoice_nudges'));
  ok('…while one that died without a word (lifecycle, claimed and never finished) waits out its 20-minute claim', !next.runs('lifecycle'));
  await next.done('invoice_nudges', true);
  moveTo('2026-12-07T09:30:00Z');
  const later = await C.choresDue(Date.parse('2026-12-07T09:30:00Z'));
  ok('…then the dead run\'s chore runs, once, in its hour; and the clean one doesn\'t run again', later.runs('lifecycle') && !later.runs('invoice_nudges'));
  moveTo('2026-12-07T09:45:00Z');
  await later.done('lifecycle', true);
  ok('…and once it is done, not again that hour', !(await C.choresDue(Date.parse('2026-12-07T09:45:00Z'))).runs('lifecycle'));
  ledgerOn = false;
  const off = await C.choresDue(Date.parse('2026-12-07T09:45:00Z'));
  ok('without the ledger (before 0427): every chore runs, as before', !off.ledger && Object.keys(cad).every((k) => off.runs(k)));
  ledgerOn = true;

  // ═══ 4. the real job ═══
  const SITE = '50200000-0000-4000-8000-000000000001', CLIENT = '50200000-0000-4000-8000-000000000002';
  const world = () => ({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-11-01T00:00:00Z', template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: 'nf-1', edition: 'presence', last_observed_at: '2026-12-08T15:00:00Z', domain_checked_at: '2026-12-08T15:00:00Z', uptime_checked_at: '2026-12-08T15:00:00Z', offline_at: null, next_window_at: 'infinity', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan: 'presence', last_swept_at: '2026-12-08T15:00:00Z', created_at: '2026-01-01T00:00:00Z' }],
    presence_identity: [{ site_id: SITE, business_name: 'A business', email: '' }],
    presence_scheduled_runs: [], presence_chore_runs: [],
  });
  const run = async () => {
    db.log.length = 0;
    const req = new Request('https://stub.local/functions/v1/presence/system/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: SECRET, task: 'cycle' }) });
    const res = await quiet(() => handleSystem(req, '/system/run', 'POST', {}));
    const row = db.tables.presence_scheduled_runs.filter((r) => r.run_type === 'tick').at(-1);
    const progress = row?.result?.progress || {};
    const didRun = Object.keys(progress).filter((k) => !progress[k]?.skipped_not_its_slot);
    return { status: res.status, row, keys: Object.keys(progress), didRun, calls: db.log.filter((c) => c.url.startsWith('/rest/v1/')).length };
  };
  ledgerOn = false;
  db.reset(world());
  moveTo('2026-12-08T16:00:00Z');
  const noLedger = await run();
  ok('without the ledger the job runs all 55 chores, as before', noLedger.status === 200 && noLedger.didRun.length === 55 && noLedger.keys.length === 55, String(noLedger.didRun.length));
  ok('the job\'s chores are exactly the cadence table\'s', JSON.stringify([...noLedger.keys].sort()) === JSON.stringify(Object.keys(cad).sort()), noLedger.keys.filter((k) => !(k in cad)).join() + ' | ' + Object.keys(cad).filter((k) => !noLedger.keys.includes(k)).join());
  ledgerOn = true;
  db.reset(world());
  moveTo('2026-12-08T16:00:00Z');
  const first = await run();
  ok('the first run with the ledger runs all 55', first.status === 200 && first.didRun.length === 55 && first.row?.status === 'done', String(first.didRun.length));
  moveTo('2026-12-08T16:15:00Z');
  const quietRun = await run();
  ok('15 minutes later: the 20 every-run chores run, the 34 hourly and daily ones don\'t', quietRun.didRun.length === 20 && quietRun.didRun.every((k) => cad[k] === 'tick'), quietRun.didRun.join());
  ok('…and its note still has a line for every chore, the ones not due said so', quietRun.keys.length === 55 && quietRun.row?.status === 'done');
  moveTo('2026-12-08T17:00:00Z');
  const hourRun = await run();
  ok('the next hour: the every-run and hourly chores run, the daily ones wait for their day', hourRun.didRun.length === 40 && !hourRun.didRun.some((k) => cad[k] === 'day'), String(hourRun.didRun.length));
  moveTo('2026-12-09T16:00:00Z');
  const dayRun = await run();
  ok('the next day at 8 am Pacific: all 55 again', dayRun.didRun.length === 55, String(dayRun.didRun.length));
  console.log(`database calls in one run, this one-site world: ${noLedger.calls} without the ledger (every chore); ${quietRun.calls} in a quiet run with it`);
  ok('a quiet run makes far fewer database calls than one that runs every chore', quietRun.calls < noLedger.calls / 2, `${noLedger.calls} → ${quietRun.calls}`);
} finally {
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ CHORE CADENCE, ITEM 502: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
