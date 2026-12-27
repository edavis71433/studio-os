// ── A month that a run took and never finished (builder item 701: F210 the report, F320 the AI check) ──
// Both monthly jobs take the month before they do the work, so two runs can't both do it. A run that was stopped in
// between left it taken for good: nothing went, and nothing said so. A run now writes down when it took the month.
// One taken CLAIM_MS ago with nothing to show for it is from a run that was cut off, and the month is due again.
// Nobody gets two reports: a second try carries the first one's key, and the email service sends one key once, for
// the 24 hours it remembers it. After that nothing is tried again, and the month is said as not known.
// (The two readings of the service's answer are whatCame's, lib/reminder_once.ts, for the clients' reminders.)
import type { SendResult } from '../commerce/account.ts';

/** No run of the job lasts this long. */
export const CLAIM_MS = 30 * 60_000;
/** How long an email is tried again under its key: inside the 24 hours the email service remembers one. */
export const SAME_KEY_MS = 23.5 * 3_600_000;
/** `at`: when a run last took the month. `key`: when the first run took it whose email may have gone. `was`: the month
 *  mark before that. `open`: a run has it, or was cut off with it; false once a run let it go with no clear answer. */
export interface MonthClaim { month: string; at: string; key: string; was: string | null; open: boolean }

/** The stored claim, cleaned; undefined when there is none. Pure. */
export function claimFrom(raw: unknown): MonthClaim | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const when = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x));
  if (typeof r.month !== 'string' || !/^\d{4}-\d{2}$/.test(r.month) || !when(r.at)) return undefined;
  return { month: r.month, at: String(r.at), key: when(r.key) ? String(r.key) : String(r.at), was: typeof r.was === 'string' ? r.was : null, open: r.open !== false };
}
/** Was this month taken by a run that was cut off? Pure. */
export const leftOver = (c: MonthClaim | null | undefined, month: string, nowIso: string): c is MonthClaim =>
  !!c && c.month === month && c.open && Date.parse(nowIso) - Date.parse(c.at) >= CLAIM_MS;
/** Has the email service forgotten the first try's key? Then a second try could be a second email. Pure. */
export const keyForgotten = (c: MonthClaim, nowIso: string): boolean => Date.parse(nowIso) - Date.parse(c.key) >= SAME_KEY_MS;

/** The email service refused the key because it sent it before, with words a little different: that one was it. Pure. */
export const wentBefore = (r: SendResult): boolean => r.status === 409 && /invalid_idempotent_request/.test(r.said || '');
/** A send that answered no, which may have gone all the same: no answer, or the service's own trouble. Pure. */
export const mayHaveGone = (r: SendResult): boolean => r.why === 'no_answer' || (r.why === 'service' && (Number(r.status) >= 500 || r.status === 409));
/** A short code for an address, so each person's copy has a key of its own. Pure. */
export const addressTag = (to: string): string => [...to.toLowerCase()].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261).toString(36);
