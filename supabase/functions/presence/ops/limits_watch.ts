// ── Builder item 551: the email service's and the database's limits, watched ────────────
// Whole-product check of Nov 29 2026 (platform gap 15): three pools stop every client at once
// and only the hosting credits had a card and a watch (ops/hosting_watch.ts). Once a day this
// reads the database's sizes (presence_usage_sizes) onto the ops row, puts the email and the
// database readings (lib/usage_meters.ts) on the same levels as the credits, and the first time
// in a month a pool turns amber or red it emails the platform once. Only a worse level is said
// again that month. Health shows both cards from the same ops row (readHealthReadings).
import { dueAgain } from './chore_cadence.ts';   // builder item 751
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';
import { readSizes, readSentBy, emailUseOf, callsUseOf, dbUseOf, emailMeter, databaseMeter, allowances, levelRank, type MeterLevel, type EmailUse, type CallsUse, type DbUse, type SentBy } from '../lib/usage_meters.ts';
import { lazyRoutes } from '../lib/lazy.ts';
const { tellPlatform, readTrafficWeek } = lazyRoutes(() => import('./hosting_watch.ts'));   // builder item 761: loaded when there is something to tell, or on a database from before 0356
import type { TrafficWeek } from '../lib/health_center.ts';

/** How often the watch looks. */
export const LIMITS_WATCH_EVERY_MS = 24 * 3600_000;

/** Pure: should this level be emailed now? Amber or red, the first time in the month, or worse
 *  than what was last said in it. Green, or a pool not read yet, never is. */
export function limitsTellNow(level: MeterLevel | null, period: string, told: { period?: string | null; level?: string | null } | null | undefined): boolean {
  if (!level || level === 'ok') return false;
  if (!told || told.period !== period) return true;
  const was = told.level === 'act' ? 2 : told.level === 'watch' ? 1 : 0;
  return levelRank(level) > was;
}

const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const APP = () => (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
export const USAGE_LINKS = {
  email: { url: 'https://resend.com/settings/usage', words: 'Usage at Resend' },
  database: { url: 'https://supabase.com/dashboard/org/_/usage', words: 'Usage at Supabase' },
} as const;

/** Pure: the email to the platform for one pool at amber or red. Plain words, what is at stake,
 *  and the two places to look: the company's usage page and Health. */
export function limitsEmail(pool: 'email' | 'database', words: string, level: 'watch' | 'act', free = false): { subject: string; html: string } {
  const subject = pool === 'email'
    ? (free ? 'The email service is on its free plan: 100 emails a day' : level === 'act' ? 'Act now: the email allowance is nearly used up' : 'The email allowance is three quarters used')
    : (level === 'act' ? 'Act now: the database is near its plan’s limit' : 'The database’s use is three quarters of its plan');
  const link = USAGE_LINKS[pool];
  return { subject, html: `<p>${esc(words)}</p><p><a href="${esc(link.url)}">${esc(link.words)}</a> · <a href="${esc(APP())}/admin-health.html#behind">Health in Studio OS</a></p><p>You get this once for each level in a month.</p>` };
}

/** The limits watch, from the scheduler's tick, once a day. Before migration 0356 the ops row has
 *  no columns for it and it does nothing. Never throws. */
export async function runLimitsWatch(nowIso = new Date().toISOString()): Promise<{ email_level?: number; database_level?: number; told?: number; sized?: number; skipped_not_due?: true; skipped_unmigrated?: true; skipped_not_known?: true }> {
  try {
    const row = await readOpsState('limits_checked_at,limits_told,email_use,calls_month,db_use');
    if (!row) return { skipped_unmigrated: true };
    // builder item 751: by its day, so it doesn't slip an hour later each time
    if (!dueAgain(row.limits_checked_at as string | null, LIMITS_WATCH_EVERY_MS, Date.parse(nowIso))) return { skipped_not_due: true };
    const sizes = await readSizes(nowIso);   // null when the database couldn't say: yesterday's stays
    const a = allowances();
    const e = emailMeter(emailUseOf(row.email_use), a, nowIso);
    const d = databaseMeter(sizes || dbUseOf(row.db_use), callsUseOf(row.calls_month), a, nowIso);
    const period = nowIso.slice(0, 7);
    const was = (row.limits_told && typeof row.limits_told === 'object' ? row.limits_told : {}) as Record<string, { period?: string; level?: string; at?: string }>;
    const told = { ...was };
    let sent = 0;
    for (const [pool, m, free] of [['email', e, e.free], ['database', d, false]] as const) {
      if (!m.level || m.level === 'ok' || !limitsTellNow(m.level, period, was[pool])) continue;
      const mail = limitsEmail(pool, m.words, m.level, free);
      if (await tellPlatform(mail.subject, mail.html)) { sent++; told[pool] = { period, level: m.level, at: nowIso }; }
    }
    await writeOpsState({ limits_checked_at: nowIso, ...(sizes ? { db_use: sizes } : {}), ...(sent ? { limits_told: told } : {}) });
    return { ...(e.level ? { email_level: levelRank(e.level) } : {}), ...(d.level ? { database_level: levelRank(d.level) } : {}), told: sent, sized: sizes ? 1 : 0 };
  } catch { return { skipped_not_known: true }; }
}

/** Health's readings from the ops row in one read: the week's traffic (item 526) and, item 551,
 *  the email and database readings. Before 0356 the new columns are refused: the week's traffic is
 *  read as before and the readings are null, so the cards say they couldn't be loaded.
 *  Builder item 501: `withOutside` adds the kept outside answers (0426) to the same read, for the
 *  5-minute check; `ops` is then the row as read ({ outside_reads }), or null when it couldn't be. */
export async function readHealthReadings(withTraffic: boolean, withEmail = false, nowIso = new Date().toISOString(), withOutside = false): Promise<{ trafficWeek: TrafficWeek | null; meters: { email: EmailUse | null; calls: CallsUse | null; db: DbUse | null; by?: SentBy | null } | null; ops?: { outside_reads?: unknown } | null; ownDomain?: unknown; outsideRow?: unknown }> {
  // builder item 533's own count by whose it is, read beside the ops row, for the one email card;
  // builder item 363: the studio's own domain as the daily watch saw it, in the same read (0435)
  const [row, by] = await Promise.all([readOpsState(`traffic_week,email_use,calls_month,db_use,own_domain,outside_reads`).catch(() => null), withEmail ? readSentBy(nowIso).catch(() => null) : Promise.resolve(null)]);
  if (!row) return { trafficWeek: withTraffic ? await readTrafficWeek().catch(() => null) : null, meters: null, ...(withOutside ? { ops: null } : {}) };
  const t = row.traffic_week as TrafficWeek | null | undefined;
  return {
    trafficWeek: withTraffic && t && typeof t === 'object' && 'read_at' in (t as object) ? t : null,
    meters: { email: emailUseOf(row.email_use), calls: callsUseOf(row.calls_month), db: dbUseOf(row.db_use), by },
    ...(withOutside ? { ops: { outside_reads: row.outside_reads } } : {}),
    ownDomain: row.own_domain ?? null,
    outsideRow: row.outside_reads ?? null,   // builder item 754: what GitHub said, for Health's Backups and Nightly test run
  };
}
