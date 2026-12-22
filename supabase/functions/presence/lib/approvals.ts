// ── Approvals — pure decision logic (Presence CMS Phase 2, P2-D) ─────────────
// One generic approval that references the exact item + version. The version is a
// content_hash (SHA-256), and a decision is only valid from 'pending' AND only
// when the presented hash matches the stored one — the same version-integrity
// idiom as contract signing (lib/sales_lifecycle.ts). Pure (no DB, no network).

export type ApprovalDecision = 'approved' | 'rejected' | 'changes_requested';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'changes_requested' | 'superseded';
// 'website' (builder list item 179, migration 0179): the client's website draft,
// bound to the exact snapshot the studio sent (routes/client_drafts.ts)
export type SubjectType = 'deliverable' | 'task' | 'project' | 'custom' | 'website';

export function isDecision(x: unknown): x is ApprovalDecision {
  return x === 'approved' || x === 'rejected' || x === 'changes_requested';
}
export function isSubjectType(x: unknown): x is SubjectType {
  return x === 'deliverable' || x === 'task' || x === 'project' || x === 'custom' || x === 'website';
}
/** A decision is valid only from 'pending' (idempotent-safe: an already-decided or
 *  superseded approval is refused, so a stale/superseded version can't be decided). */
export function canDecideApproval(current: ApprovalStatus): boolean {
  return current === 'pending';
}

/** SHA-256 hex over the EXACT identity + version marker a reviewer sees, so a
 *  decision binds to that version and can never apply to a changed item. Pure. */
export async function approvalHash(subjectType: string, subjectId: string, versionMarker: string): Promise<string> {
  const material = `${subjectType}:${subjectId}:${versionMarker}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ═══ Due dates + reminders (studio audit, Oct 2026, change 8) ════════════════
// An approval may carry `due_date` (date, migration 0135). The reminder sweep
// (commerce/lifecycle.runApprovalReminders) decides with the pure rule below and
// records `last_reminded_at` as its once-per-day gate. Benchmark: Basecamp's
// Clientside reminds 24h before the due date and daily when overdue.

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Dec 13 2026 review, L04 #1 and L03 #5: the reminders ran on London's day, and sent at the first run
// after midnight there (4 PM in Burbank): "that's tomorrow" went two days ahead, "was due" on the due
// day itself, and once overdue the client got an email every day for good (60 in 60 days). Now the day
// is the studio's (lib/special_dates.ts todayIn), a reminder goes in its morning (9 or later, as the
// invoice reminders do), and the overdue one goes on the first, third and seventh day after, then stops:
// the studio's own "overdue" line carries it from there.
import { localClock, RECURRING_DEFAULT_TZ, RECURRING_SEND_HOUR } from './recurring_invoices.ts';
import { todayIn } from './special_dates.ts';
/** The days after the due date an overdue reminder goes on; none after the last. */
export const OVERDUE_REMINDER_DAYS: readonly number[] = [1, 3, 7];

/** A real calendar date in YYYY-MM-DD, or null. Pure. */
export function cleanDueDate(x: unknown): string | null {
  const s = String(x ?? '').trim().slice(0, 10);
  const m = ISO_DATE.exec(s);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;   // Feb 30 etc.
  return s;
}

/** "October 24, 2026" — the one way a due date reads in mail and notices. Pure. */
export function dueDateText(dueDate: string): string {
  return new Date(`${String(dueDate).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export type ApprovalReminderKind = 'day_before' | 'overdue';

/** Whole days from today (nowIso) to the due date: 1 = tomorrow, 0 = today, -1 = yesterday, on the
 *  studio's day in `tz` (L04 #1); without a zone, UTC's. null when either side is not a date. Pure. */
export function daysUntilDue(dueDate: string | null | undefined, nowIso: string, tz?: string | null): number | null {
  const due = cleanDueDate(dueDate);
  const today = cleanDueDate(tz === undefined ? String(nowIso || '').slice(0, 10) : todayIn(nowIso, tz || RECURRING_DEFAULT_TZ));
  if (!due || !today) return null;
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/** THE reminder rule. Which reminder, if any, a pending client-visible approval
 *  is owed right now, on the studio's day in `tz` (its zone, or the default, Pacific):
 *    · 'day_before' — the due date is tomorrow
 *    · 'overdue'    — the due date was 1, 3 or 7 days ago (OVERDUE_REMINDER_DAYS), then never again
 *    · null         — no due date; due today or later than tomorrow; not pending;
 *                     not client-visible; before 9 in the studio's morning; or already reminded today
 *  Once per day: `last_reminded_at` on the studio's same day as `nowIso` → null.
 *  Pure, clock-free (the caller passes now). */
export function approvalReminderDue(
  a: { status?: string; client_visible?: boolean; due_date?: string | null; last_reminded_at?: string | null },
  nowIso: string,
  tz?: string | null,
): ApprovalReminderKind | null {
  if (a.status !== 'pending' || a.client_visible !== true) return null;
  const zone = String(tz || '') || RECURRING_DEFAULT_TZ;
  const days = daysUntilDue(a.due_date, nowIso, zone);
  if (days === null) return null;
  const kind: ApprovalReminderKind | null = days === 1 ? 'day_before' : days < 0 && OVERDUE_REMINDER_DAYS.includes(-days) ? 'overdue' : null;
  if (!kind) return null;
  const now = Date.parse(String(nowIso || ''));
  if (!Number.isFinite(now) || localClock(zone, now).hour < RECURRING_SEND_HOUR) return null;   // the studio's morning
  if (a.last_reminded_at && todayIn(String(a.last_reminded_at), zone) === todayIn(nowIso, zone)) return null;
  return kind;
}

const escHtml = (s: string) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));

/** The client's reminder — subject and body. Calm, dated, nothing moves without
 *  them. Sales item 92: `studio` is the studio's name, so the reminder asks in it
 *  ("your studio" stays only when the name isn't known). Pure. */
export function approvalReminderCopy(title: string, dueDate: string, kind: ApprovalReminderKind, studio = ''): { subject: string; html: string } {
  const who = escHtml(String(studio || '').trim());
  const name = (title || '').trim() || (who ? `something ${String(studio).trim()} shared` : 'something your studio shared');
  const when = dueDateText(dueDate);
  const subject = `A reminder — ${name} is waiting for your OK`;
  const lead = kind === 'day_before'
    ? `${who || 'Your studio'} would like your answer on <strong>${escHtml(name)}</strong> by <strong>${when}</strong> — that's tomorrow.`
    : `<strong>${escHtml(name)}</strong> was due <strong>${when}</strong> and is still waiting for your OK.`;
  return { subject, html: `<p>${lead}</p><p>Nothing goes ahead without you — approve it, or tell ${who || 'your studio'} what to change, when you have a minute. Just reply to this email.</p>` };
}

/** The studio's one overdue notice per approval (kind 'approval_overdue'). The
 *  period names the project so the bell can deep-link it; the approval id keeps
 *  it once-ever per request (a re-request is a new approval, a new row). Pure. */
export function approvalOverduePeriod(projectId: string, approvalId: string): string {
  return `approval:${projectId}:${approvalId}`;
}
export function projectIdOfApprovalPeriod(period: unknown): string | null {
  const m = /^approval:([0-9a-f-]{36}):[0-9a-f-]{36}$/i.exec(String(period ?? ''));
  return m ? m[1] : null;
}
/** Its words. `came` is what became of today's reminder to the client (lib/reminder_once.ts), or 'off' when the
 *  studio turned reminders off for them (builder item 1003): they were reminded only if it went. The day it went
 *  and the days of the rest come from OVERDUE_REMINDER_DAYS, the list the reminders themselves go by. Builder item 697: it said "reminded by email and will be again each
 *  day" whether or not one went, and they go on three days. Pure. */
export function approvalOverdueCopy(title: string, dueDate: string, came: string | undefined, nowIso: string, tz?: string | null): { headline: string; body: string } {
  const name = (title || '').trim() || 'an approval';
  const late = -(daysUntilDue(dueDate, nowIso, tz) ?? 0);
  const day = (n: number) => dueDateText(new Date(Date.parse(`${String(dueDate).slice(0, 10)}T00:00:00Z`) + n * DAY_MS).toISOString()).replace(/, \d{4}$/, '');
  const next = OVERDUE_REMINDER_DAYS.filter((n) => n > late).map(day);
  const reminded = came === 'nobody' ? ' No reminder could be emailed to them, so let them know yourself.'
    : came === 'off' ? ' Reminders are off for this client, so none was emailed. A personal note usually works best.'   // builder item 1003
    : came !== 'sent' ? ' A personal note usually works best.'
    : ` They were reminded by email on ${day(late)}${next.length ? `, and will be again on ${next.join(' and ')} if they still haven’t answered` : ', the last time'}. A personal note usually works best.`;
  return { headline: `Still waiting on the client: ${name}`, body: `Their answer was due ${dueDateText(dueDate)}.${reminded}` };
}
