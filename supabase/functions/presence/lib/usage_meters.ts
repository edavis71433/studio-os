// ── Builder item 551: the other pools that stop every client at once, beside hosting ───────
// Whole-product check of Nov 29 2026 (platform gap 15): hosting credits, the email service's
// monthly allowance and the database's monthly calls each stop every client at once, and only
// hosting had a card on Health. Now each has a reading and a card:
//   · email: the email service says, on its answer to every email sent, how many the account
//     has sent this month, and on its free plan how many today (its x-resend-monthly-quota and
//     x-resend-daily-quota headers). The newest figure is kept on the ops row. It is the whole
//     account's figure, so mail sent by the other functions counts too.
//   · the database: its size and the files' size, read once a day (presence_usage_sizes,
//     ops/limits_watch.ts), and the app's own calls this month, counted as they come in and
//     added up on the ops row every few minutes (presence_usage_note). A worker that stops loses
//     its last few minutes, so the figure is "about", and only this function's calls are in it.
// The cards and the watch use the same levels as hosting: amber at 75%, red at 90%.
import { svc } from './db.ts';
import { runAfterResponse } from './after_response.ts';

/** The email service's monthly allowance on its Pro plan (Nov 2026). EMAIL_MONTH_ALLOWANCE changes it. */
export const EMAIL_MONTH_DEFAULT = 50_000;
/** Its free plan: 3,000 a month and 100 a day. Only the free plan says the day's figure. */
export const EMAIL_FREE_MONTH = 3_000, EMAIL_FREE_DAY = 100;
/** The database company's Pro plan: function calls a month (CALLS_MONTHLY_ALLOWANCE changes it). */
export const CALLS_MONTH_DEFAULT = 2_000_000;
/** …and its database and file storage (DB_ALLOWANCE_GB, FILES_ALLOWANCE_GB change them). */
export const DB_BYTES_DEFAULT = 8 * 1024 ** 3, FILES_BYTES_DEFAULT = 100 * 1024 ** 3;

export interface EmailUse { used: number; daily: number | null; at: string }
export interface CallsUse { month: string; calls: number; since: string; at?: string }
export interface DbUse { db_bytes: number; files_bytes: number; at: string }
export interface Allowances { emailMonth: number; callsMonth: number; dbBytes: number; filesBytes: number }

const posNum = (v: unknown): number | null => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null; };

type AllowanceSetting = 'EMAIL_MONTH_ALLOWANCE' | 'CALLS_MONTHLY_ALLOWANCE' | 'DB_ALLOWANCE_GB' | 'FILES_ALLOWANCE_GB';
/** The plan's allowances, each changeable by a setting when the plan changes (`over` is for tests). */
export function allowances(over: Partial<Record<AllowanceSetting, string | undefined>> = {}): Allowances {
  const v: Record<AllowanceSetting, string | undefined> = {
    EMAIL_MONTH_ALLOWANCE: Deno.env.get('EMAIL_MONTH_ALLOWANCE'), CALLS_MONTHLY_ALLOWANCE: Deno.env.get('CALLS_MONTHLY_ALLOWANCE'),
    DB_ALLOWANCE_GB: Deno.env.get('DB_ALLOWANCE_GB'), FILES_ALLOWANCE_GB: Deno.env.get('FILES_ALLOWANCE_GB'), ...over,
  };
  const pick = (k: AllowanceSetting, d: number, scale = 1) => { const n = posNum(v[k]); return n && n > 0 ? n * scale : d; };
  return { emailMonth: pick('EMAIL_MONTH_ALLOWANCE', EMAIL_MONTH_DEFAULT), callsMonth: pick('CALLS_MONTHLY_ALLOWANCE', CALLS_MONTH_DEFAULT),
    dbBytes: pick('DB_ALLOWANCE_GB', DB_BYTES_DEFAULT, 1024 ** 3), filesBytes: pick('FILES_ALLOWANCE_GB', FILES_BYTES_DEFAULT, 1024 ** 3) };
}

export type MeterLevel = 'ok' | 'watch' | 'act';
/** Pure: amber at 75% of the allowance, red at 90%, as the hosting credits are. */
export function meterLevel(used: number, included: number): MeterLevel {
  if (!(included > 0) || !(used >= 0)) return 'ok';
  const pct = used / included;
  return pct >= 0.9 ? 'act' : pct >= 0.75 ? 'watch' : 'ok';
}
const RANK: Record<MeterLevel, number> = { ok: 0, watch: 1, act: 2 };
export const worse = (a: MeterLevel, b: MeterLevel): MeterLevel => (RANK[b] > RANK[a] ? b : a);
export const levelRank = (l: MeterLevel) => RANK[l];

/** Pure: the email reading from the email service's answer. Null when it didn't say. */
export function emailQuotaFrom(headers: { get(k: string): string | null } | null | undefined): { used: number; daily: number | null } | null {
  if (!headers) return null;
  const used = posNum(headers.get('x-resend-monthly-quota'));
  if (used === null) return null;
  const daily = posNum(headers.get('x-resend-daily-quota'));
  return { used: Math.trunc(used), daily: daily === null ? null : Math.trunc(daily) };
}

// ── what this worker has seen since it last wrote it down ──
let pendingCalls = 0;
let pendingEmail: { used: number; daily: number | null } | null = null;
let lastFlushAt = performance.now();   // the worker's own clock: a test's fixed date never moves it
let flushing = false;
/** Written down at most this often, or sooner once this many calls are waiting. */
export const FLUSH_EVERY_MS = 3 * 60_000, FLUSH_AT_CALLS = 200;

/** Only the real server keeps a count: a test or a local run has no EdgeRuntime, so nothing is
 *  written from it. */
const onServer = () => !!(globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;

/** One call to this function, counted. Writes the count down now and then, after the answer. */
export function noteCall(): void {
  if (!onServer()) return;
  pendingCalls++;
  maybeFlush();
}
/** The email service's answer to an email: its figure for the month (and the day) is kept. */
export function noteEmailQuota(headers: { get(k: string): string | null } | null | undefined): void {
  const q = emailQuotaFrom(headers);
  if (!q || !onServer()) return;
  const first = !pendingEmail;
  pendingEmail = q;
  if (first) maybeFlush();
}
function maybeFlush(): void {
  if (flushing) return;
  if (pendingCalls < FLUSH_AT_CALLS && performance.now() - lastFlushAt < FLUSH_EVERY_MS) return;
  runAfterResponse(flushUsage());
}
/** Write what's waiting onto the ops row in one call. What doesn't go in waits for the next. Never throws. */
export async function flushUsage(): Promise<boolean> {
  if (flushing || (!pendingCalls && !pendingEmail)) return false;
  flushing = true;
  const calls = pendingCalls, email = pendingEmail;
  pendingCalls = 0; pendingEmail = null; lastFlushAt = performance.now();
  try {
    const r = await svc('rpc/presence_usage_note', { method: 'POST', body: JSON.stringify({ p_calls: calls, p_email: email }) }).catch(() => null);
    if (r && r.ok) return true;
    pendingCalls += calls; if (!pendingEmail) pendingEmail = email;   // before 0356, or a hiccup: kept for the next try
    return false;
  } finally { flushing = false; }
}
/** For tests: what is waiting. */
export function pendingUsage() { return { calls: pendingCalls, email: pendingEmail }; }

/** The database's sizes, read by the database itself (presence_usage_sizes). Null when it couldn't. */
export async function readSizes(nowIso: string): Promise<DbUse | null> {
  const r = await svc('rpc/presence_usage_sizes', { method: 'POST', body: '{}' }).catch(() => null);
  const j = r && r.ok ? (Array.isArray(r.json) ? r.json[0] : r.json) as Record<string, unknown> | null : null;
  const db = posNum(j?.db_bytes), files = posNum(j?.files_bytes);
  return db === null || files === null ? null : { db_bytes: db, files_bytes: files, at: nowIso };
}

// ── the readings, tidied (the ops row's columns are jsonb, so nothing is trusted) ──
export function emailUseOf(raw: unknown): EmailUse | null {
  const x = raw as Record<string, unknown> | null;
  const used = posNum(x?.used);
  return x && used !== null && typeof x.at === 'string' ? { used, daily: posNum(x.daily), at: x.at } : null;
}
export function callsUseOf(raw: unknown): CallsUse | null {
  const x = raw as Record<string, unknown> | null;
  const calls = posNum(x?.calls);
  return x && calls !== null && typeof x.month === 'string' && typeof x.since === 'string' ? { month: x.month, calls, since: x.since, at: typeof x.at === 'string' ? x.at : undefined } : null;
}
export function dbUseOf(raw: unknown): DbUse | null {
  const x = raw as Record<string, unknown> | null;
  const db = posNum(x?.db_bytes), files = posNum(x?.files_bytes);
  return x && db !== null && files !== null && typeof x.at === 'string' ? { db_bytes: db, files_bytes: files, at: x.at } : null;
}

// ── the two cards' levels and words ──
const n = (x: number) => Math.round(x).toLocaleString('en-US');
export const sizeWords = (b: number) => { const g = b / 1024 ** 3; return g >= 1 ? `${Number.isInteger(g) || g >= 10 ? Math.round(g) : g.toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.max(0, Math.round(b / 1024))} KB`; };
const pct = (u: number, of: number) => Math.min(100, Math.floor((u / of) * 100));
const dayWords = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Builder item 533's own count of what the server sends this month, by whose it is
 *  (presence_email_months, migration 0332). */
export interface SentBy { platform: number; studio: number; client: number }
/** This month's own count, read beside the ops row. Null when it can't be read. */
export async function readSentBy(nowIso: string): Promise<SentBy | null> {
  const r = await svc(`presence_email_months?month=eq.${nowIso.slice(0, 7)}-01&select=platform_sent,studio_sent,client_sent&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return null;
  const row = (r.json[0] || {}) as Record<string, unknown>;
  const k = (x: string) => Math.max(0, Math.floor(Number(row[x]) || 0));
  return { platform: k('platform_sent'), studio: k('studio_sent'), client: k('client_sent') };
}
/** Pure: the one line from our own count, under the email service's figure. */
export const sentByWords = (b: SentBy) => `Sent by: the platform ${n(b.platform)}, your studio ${n(b.studio)}, client sites ${n(b.client)}.`;

/** Pure: Health's one email card, "Emails this month" (the parent's call, Nov 30 2026: one card, not
 *  two). The headline is the email service's own count against the plan, since that is the number
 *  that stops email, with the free-plan warning; under it, builder item 533's own count by whose it
 *  is. When the service's count can't be read, our own total stands in and says it is ours. A
 *  reading older than two days says when it was. */
export function emailMeter(e0: EmailUse | null, a: Allowances, nowIso: string, by: SentBy | null = null): { level: MeterLevel | null; free: boolean; words: string } {
  // builder item 702 (Dec 13 review, L10 #13): a reading from an earlier month is last month's count; shown as
  // this month's, it made the daily watch email "Act now" early in a month. It reads as not read yet.
  const e = e0 && String(e0.at || '').slice(0, 7) === nowIso.slice(0, 7) ? e0 : null;
  const line = by ? ` ${sentByWords(by)}` : '';
  const stops = 'At the limit every email stops, sign-in codes and invoices included';
  if (!e) {
    if (!by) return { level: null, free: false, words: 'Not read yet. The email service says how many emails went out on its answer to each one, so this fills in after the next email.' };
    const total = by.platform + by.studio + by.client;
    return { level: meterLevel(total, a.emailMonth), free: false, words: `${n(total)} of ${n(a.emailMonth)} emails this month by our own count, ${pct(total, a.emailMonth)}% used: the email service’s own count couldn’t be read, and ours leaves out the sign-in service’s emails.${line} ${stops}, unless pay-as-you-go is on at the email service.` };
  }
  const old = Date.parse(nowIso) - Date.parse(e.at) > 2 * 86_400_000 ? ` As of ${dayWords(e.at)}.` : '';
  if (e.daily !== null) {
    const level = worse(meterLevel(e.used, EMAIL_FREE_MONTH), meterLevel(e.daily, EMAIL_FREE_DAY));
    return { level: level === 'ok' ? 'watch' : level, free: true,
      words: `On the email service’s free plan: ${n(e.daily)} of ${n(EMAIL_FREE_DAY)} emails today and ${n(e.used)} of ${n(EMAIL_FREE_MONTH)} this month.${old}${line} ${stops}, so move to a paid plan before client sites go live.` };
  }
  const level = meterLevel(e.used, a.emailMonth);
  return { level, free: false, words: `${n(e.used)} of ${n(a.emailMonth)} emails this month, ${pct(e.used, a.emailMonth)}% used.${old}${line} ${stops}, unless pay-as-you-go is on at the email service.` };
}

/** Pure: the database reading's level and words: its size, the files' size, and the app's calls. */
export function databaseMeter(d: DbUse | null, c: CallsUse | null, a: Allowances, nowIso: string): { level: MeterLevel | null; words: string } {
  const month = nowIso.slice(0, 7);
  const calls = c && c.month === month ? c : null;
  const parts: string[] = [];
  let level: MeterLevel | null = null;
  if (d) {
    parts.push(`The database is ${sizeWords(d.db_bytes)} of ${sizeWords(a.dbBytes)} and the files ${sizeWords(d.files_bytes)} of ${sizeWords(a.filesBytes)}`);
    level = worse(meterLevel(d.db_bytes, a.dbBytes), meterLevel(d.files_bytes, a.filesBytes));
  }
  if (calls) {
    const since = Date.parse(calls.since) > Date.parse(`${month}-01T00:00:00Z`) + 86_400_000 ? `, counted since ${dayWords(calls.since)}` : '';
    // builder item 750 (Dec 13 review, 06 #5): each worker writes its count down every few minutes, and a short-
    // lived one ends first, so this is a floor, far under the real number: said so, never "about"
    parts.push(`at least ${n(calls.calls)} of ${n(a.callsMonth)} app calls this month${since}, a partial count, as workers that end early lose some of theirs`);
    level = worse(level || 'ok', meterLevel(calls.calls, a.callsMonth));
  }
  if (!parts.length) return { level: null, words: 'Not read yet. The sizes are read once a day and the calls are counted as they come in.' };
  const said = parts.join(', and ');
  return { level, words: `${said.charAt(0).toUpperCase()}${said.slice(1)}. At a limit, with the spend cap on, the database company refuses use until the next month, so forms, bookings and the app stop.` };
}
