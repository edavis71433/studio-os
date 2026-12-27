// ── Four records that only grew are cleared by age (builder item 766) ──
// · What Stripe sent us, 90 days. Stripe sends an event again for a month at most.
// · A free tool's kept scan, 30 days after it ran out.
// · What each scan and AI answer cost, 13 months. The website's up-time by day, 25 months.
// · Nothing newer goes, a delete that fails stops only its own record, and who an update went to stays.
// The real clean-up against the strict stand-in database. Made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/cleared_by_age_766_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const db = installFakePostgrest({ maxRows: 1000 });
const { runRetentionSweep } = await import('../../supabase/functions/presence/ops/retention.ts');
const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');

const NOW = new Date('2026-12-22T12:00:00Z'), SITE = uuid('a'), HOUR = 3_600_000, DAY = 24 * HOUR;
const before = (ms) => new Date(NOW.getTime() - ms).toISOString();
const event = (event_id, received_at, status = 'done') => ({ event_id, type: 'invoice.paid', received_at, status, processed_at: received_at, livemode: true });
const scan = (cache_key, expires_at) => ({ tool: 'site_review', cache_key, report_id: uuid('d'), expires_at, created_at: '2026-01-01T00:00:00Z' });
const cost = (n, created_at) => ({ id: uuid('c', n), tool: 'site_review', kind: 'scan', ip_hash: null, email: 'visitor@example.com', report_id: null, cost_usd: 0.05, note: `n${n}`, created_at });
const day = (d) => ({ site_id: SITE, day: d, checks: 288, ok_checks: 288 });
const world = () => db.reset({
  stripe_webhook_events: [event('evt_old', before(90 * DAY + HOUR)), event('evt_old_failed', before(200 * DAY), 'failed'), event('evt_kept', before(90 * DAY - HOUR)), event('evt_today', before(HOUR), 'processing')],
  tool_scan_cache: [scan('old', before(30 * DAY + HOUR)), scan('kept', before(30 * DAY - HOUR)), scan('still good', before(-DAY))],
  tool_usage_log: [cost(1, '2025-10-31T23:59:00Z'), cost(2, '2025-11-22T12:00:00Z'), cost(3, before(DAY))],
  presence_uptime_days: [day('2024-10-31'), day('2024-11-22'), day('2026-12-21')],
  presence_broadcast_sends: [{ id: uuid('e'), broadcast_id: uuid('f'), site_id: SITE, email: 'customer@example.com', status: 'sent', reason: '', created_at: '2023-01-01T00:00:00Z' }],
});
const has = (t, key) => db.tables[t].map((r) => r[key]).join(' ');
const kept = () => ({ stripe: has('stripe_webhook_events', 'event_id'), scans: has('tool_scan_cache', 'cache_key'), cost: has('tool_usage_log', 'note'), days: has('presence_uptime_days', 'day') });
const ALL = { stripe: 'evt_kept evt_today', scans: 'kept still good', cost: 'n2 n3', days: '2024-11-22 2026-12-21' };
const KEYS = { stripe: ['stripe_events', 'stripe_webhook_events'], scans: ['scan_cache', 'tool_scan_cache'], cost: ['tool_usage', 'tool_usage_log'], days: ['uptime_days', 'presence_uptime_days'] };

world();
let out = await runRetentionSweep(NOW), left = kept();
for (const k of Object.keys(ALL)) ok(`${KEYS[k][1]}: what is past its time goes, and nothing newer`, left[k] === ALL[k], left[k]);
ok('the clean-up says each was done', Object.values(KEYS).every(([key]) => out[key] === true), JSON.stringify(out));
ok('who an update went to stays, however old', db.tables.presence_broadcast_sends.length === 1);
await runRetentionSweep(NOW);
ok('a second run finds nothing more to clear', JSON.stringify(kept()) === JSON.stringify(ALL), JSON.stringify(kept()));

for (const k of Object.keys(KEYS)) {
  const [key, table] = KEYS[k], others = Object.keys(KEYS).filter((o) => o !== k);
  world(); const whole = kept()[k];
  db.failMethod.set(table, 'DELETE');
  out = await runRetentionSweep(NOW); left = kept(); db.failMethod.clear();
  ok(`a failed clean-up of ${table} stops only that one`, out[key] === false && left[k] === whole && others.every((o) => left[o] === ALL[o] && out[KEYS[o][0]] === true) && out.audit_leads === true, JSON.stringify([out, left]));
  ok('…the health check hears which', sweepIssues({ retention: out }).join() === `retention.${key} failed`, sweepIssues({ retention: out }).join());
  await runRetentionSweep(NOW);
  ok('…and the next run clears it', kept()[k] === ALL[k], kept()[k]);
}
{
  // the last day of a long month: 13 and 25 months back lands in a shorter one, and still nothing newer goes
  db.reset({ tool_usage_log: [cost(1, '2026-02-28T09:00:00Z'), cost(2, '2026-01-31T09:00:00Z')], presence_uptime_days: [day('2025-02-28'), day('2025-01-31')] });
  await runRetentionSweep(new Date('2027-03-31T12:00:00Z'));
  ok('on the last day of a long month too', has('tool_usage_log', 'note') === 'n1' && has('presence_uptime_days', 'day') === '2025-02-28', `${has('tool_usage_log', 'note')} | ${has('presence_uptime_days', 'day')}`);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ CLEARED BY AGE, ITEM 766: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
