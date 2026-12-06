// ── Builder item 605: server tidy-ups ───────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/tidy_605_test.mjs
// From the Nov 30 speed test (file 04): the uptime round rewrote every live site's row on every run
// though nothing changed (48,721 row changes on an 11-row table since May), and the record of studio
// visits inside a client grew by a row on every call (4,272 rows, read 3 times ever). This drives:
//   1  the round writes a site's row only when its state changes, or once an hour as a fresh stamp;
//      the Health line says "every 15 minutes" while the stamp is recent, and when, once it isn't
//   2  the retention sweep keeps 90 days of studio visits
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
let at = Date.parse('2026-12-06T18:00:00Z');
let restore = pinClock(at);
const later = (ms) => { at += ms; restore(); restore = pinClock(at); };

const fake = globalThis.fetch;
globalThis.fetch = async (url, init) => { const u = new URL(String(url)); if (/\.example$/.test(u.hostname)) return new Response('', { status: 200 }); return fake(url, init); };
const H = await import('../../supabase/functions/presence/monitor/heartbeat.ts');
const W = await import('../../supabase/functions/presence/lib/website_health.ts');
const { runRetentionSweep, SCOPED_ACCESS_DAYS } = await import('../../supabase/functions/presence/ops/retention.ts');

try {
  // ═══ 1. the round ═══
  const site = (n) => ({ id: `60500000-0000-4000-8000-00000000000${n}`, client_id: 'c1', edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: `n${n}`, custom_domain: `s${n}.example`, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null });
  db.reset({ presence_sites: [site(1), site(2)], presence_ops_state: [{ id: 1 }] });
  const siteWrites = () => db.writes('presence_sites').filter((c) => c.method === 'PATCH' && /id=eq\./.test(c.url)).length;
  await H.runUptimeHeartbeat();
  ok('the first round writes each site\'s row (its first state)', siteWrites() === 2, String(siteWrites()));
  for (let i = 0; i < 3; i++) { later(15 * 60_000); await H.runUptimeHeartbeat(); }
  ok('three more rounds within the hour, nothing changed: no site row written', siteWrites() === 2, String(siteWrites()));
  later(15 * 60_000);
  await H.runUptimeHeartbeat();
  ok('an hour on: each row gets its fresh stamp', siteWrites() === 4, String(siteWrites()));
  ok('a change always writes; an unchanged state waits for the hour', H.uptimeWriteNeeded({ ok: true, fail_streak: 0, checked_at: new Date(at).toISOString() }, { ok: false, fail_streak: 1 }, false, at) && !H.uptimeWriteNeeded({ ok: true, fail_streak: 0, checked_at: new Date(at - 59 * 60_000).toISOString() }, { ok: true, fail_streak: 0 }, false, at) && H.uptimeWriteNeeded({ ok: true, fail_streak: 0, checked_at: new Date(at - 60 * 60_000).toISOString() }, { ok: true, fail_streak: 0 }, false, at) && H.uptimeWriteNeeded({ ok: true, fail_streak: 0, checked_at: null }, { ok: true, fail_streak: 0 }, false, at));
  const now = new Date(at).toISOString();
  ok('Health says "every 15 minutes" while the stamp is under 75 minutes old', /every 15 minutes, around the clock/.test(W.uptimeWords(now, new Date(at - 50 * 60_000).toISOString())));
  ok('…and when, once it is older, so a stalled check shows', /last checked 2 hours ago/.test(W.uptimeWords(now, new Date(at - 120 * 60_000).toISOString())));

  // ═══ 2. the studio-visit record keeps 90 days ═══
  const ev = (days) => ({ id: crypto.randomUUID(), operator_user_id: 'u1', agency_id: 'a1', client_site_id: 's1', outcome: 'allowed', created_at: new Date(at - days * 86_400_000).toISOString() });
  db.reset({ presence_scoped_access_events: [ev(1), ev(89), ev(91), ev(200)] });
  const out = await runRetentionSweep(new Date(at));
  ok('visits older than 90 days go; newer ones stay', SCOPED_ACCESS_DAYS === 90 && out.scoped_access === true && db.tables.presence_scoped_access_events.length === 2, JSON.stringify(out.scoped_access));

  // ═══ 3. the old "if that failed, read fewer columns" second reads are gone ═══
  // They retried on ANY failure, so a timeout doubled the wait, and every migration they guarded
  // against is applied. Each column the first read now relies on is added by a migration here
  // (checked on production Dec 6 too, select only).
  const sql = [...Deno.readDirSync(new URL('../../supabase/migrations/', import.meta.url))].filter((e) => e.name.endsWith('.sql')).map((e) => Deno.readTextFileSync(new URL(`../../supabase/migrations/${e.name}`, import.meta.url))).join('\n').toLowerCase().replace(/"/g, '');   // the baseline quotes its names
  const NEEDED = { presence_agency_clients: ['portal_only'], presence_settings: ['icon_media_id', 'auto_ack_message', 'enquiry_followups', 'invoice_overdue_repeat', 'quote_expiry_reminders', 'review_requests'], presence_deal_tasks: ['contact_id', 'client_id'], presence_entitlements: ['last_synced_at', 'last_swept_at'], presence_sites: ['last_observed_at'], presence_invoices: ['client_says_paid', 'dispute_status', 'first_sent_at', 'link_gen', 'number', 'paid_method', 'payment_for', 'processing_since', 'refunded_cents', 'stripe_url'] };
  const within = '(?:(?!create table|alter table)[\\s\\S]){0,40000}?';   // inside one statement, comments and all
  const added = (t, c) => new RegExp(`alter table (if exists )?(public\\.)?${t}\\b${within}add column (if not exists )?${c}\\b`).test(sql) || new RegExp(`create table (if not exists )?(public\\.)?${t} \\(${within}\\n\\s*${c}\\s`).test(sql);
  const missing = Object.entries(NEEDED).flatMap(([t, cs]) => cs.filter((c) => !added(t, c)).map((c) => `${t}.${c}`));
  ok('every column the first reads rely on is added by a migration, so no read needs a second, narrower try', missing.length === 0, missing.join(', '));
} finally {
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ TIDY-UPS, ITEM 605: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
