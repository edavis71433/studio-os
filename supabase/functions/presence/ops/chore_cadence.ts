// ── The 15-minute job: one "what is due" read, money hourly, housekeeping daily (builder item 502) ──
// The Nov 29 review (file 15, finding 11): the 15-minute job ran all its chores every time, about 120
// database trips a run to learn there was nothing to do, and the hourly and daily split was written
// and never switched on (its groups at :07 and :52 couldn't even reach media_gc's 03:00 window).
// Now the one job stays every 15 minutes, and each chore has a cadence:
//   tick  every run: anything with a time a customer is waiting on (a scheduled publish, post or
//         broadcast, a booking reminder, a held booking time), money mail being retried, Stripe's
//         checks, the uptime round, and the chores that look at a clock window of their own
//         (traffic_spikes in the early UTC hours, media_gc's 03:00 to 03:15 orphan read);
//   hour  once in each UTC hour: the money chores and the morning-gated ones ("from 9 am the site's
//         time"), so every site's local morning hour still gets a run;
//   day   once a day, the day starting at 16:00 UTC (8 am Pacific): housekeeping, and reminders
//         counted in days.
// A slot is a clock hour or a clock day, never "an hour since the last run", so a run that starts a
// second early can't step over one, and each slot gets exactly one successful run.
//
// One read per run (presence_chores_claim, migration 0427) says which hourly and daily chores are due
// and claims them in the same trip: a chore is due when its slot hasn't finished, and it is claimed
// for 20 minutes, so two runs that overlap never both run it. A chore that finishes clean is marked
// done for its slot (presence_chore_done); one that reports a failure lets go of its claim, so the
// next run tries again, as every run did before. A run that dies mid-chain leaves its claims to run
// out, and the slot is tried again after 20 minutes. A chore missing from the table below runs every
// time. Before 0427, or when the read fails, every chore runs every time, exactly as before.
import { svc } from '../lib/db.ts';

export type Cadence = 'tick' | 'hour' | 'day';

/** Every chore of the 15-minute job, by cadence. tests/presence/chore_cadence_502_test.mjs holds it
 *  equal to the job's own list in routes/system.ts. */
export const CHORE_CADENCE: Readonly<Record<string, Cadence>> = {
  // every run
  stale_runs: 'tick', cycle: 'tick', scheduled_posts: 'tick', window_expiry: 'tick', scheduled_publishes: 'tick',
  reconcile: 'tick', heartbeat: 'tick', email_outbox: 'tick', reconcile_billing: 'tick', stripe_check: 'tick',
  domains: 'tick', apex_drift: 'tick', traffic_spikes: 'tick', leads: 'tick', retainer_changes: 'tick',
  deposit_holds: 'tick', booking_reminders: 'tick', broadcasts: 'tick', media_gc: 'tick',
  speed_scores: 'tick',   // builder item 380: a site published a few minutes ago is tested within the quarter hour
  // once an hour
  lifecycle: 'hour', deletion: 'hour', digest: 'hour', hosting_watch: 'hour', limits_watch: 'hour',
  outside_reads: 'hour', monthly_reports: 'hour', rank_grids: 'hour', deal_nudges: 'hour', invoice_nudges: 'hour',
  recurring_invoices: 'hour', approval_reminders: 'hour', review_requests: 'hour', booking_followups: 'hour',
  booking_review_asks: 'hour',   // builder item 494: the review ask the day after a booking, in the daytime there
  nurture: 'hour', retention: 'hour', upload_checks: 'hour', ai_checks: 'hour',
  google_reviews: 'hour',   // builder item 545: each ticked Google review read again once a day, a few sites an hour
  // once a day
  traffic_week: 'day', site_trash: 'day', client_leaving: 'day', file_trash: 'day', customer_trash: 'day',
  email_auth: 'day', support_aging: 'day', renewals: 'day', agreement_renewals: 'day', retainer_notes: 'day',
  deals_behind: 'day',   // sales item 582
  care_nudge: 'day', doc_reminders: 'day', client_reminders: 'day', snapshot_gc: 'day',
};

/** The day's slot starts at this UTC hour: 16:00 UTC is 8 am Pacific in winter, 9 am in summer. */
export const DAY_STARTS_UTC_HOUR = 16;
/** How long a claim holds before another run may take the chore: longer than a run, shorter than a slot. */
export const CLAIM_LEASE_SECONDS = 20 * 60;

// ── Builder item 751 (Dec 13 review, 06 #6): "every 6 hours" inside an hourly slot ──
// An hourly chore runs at the first tick of its hour, anywhere from a few seconds to a few minutes in.
// A chore with its own "every 6 hours" or "once a day" test compared the full 6 or 24 hours with its
// last run, so a run that started a minute earlier in its hour than the last one waited a whole hour
// more, and the chore slipped an hour later each time (seen live: the credits watch at 00:07, 07:02,
// 14:01...). A chore judged by its own interval allows SLOT_GRACE_MS, a little more than the spread of
// a tick's start inside its hour, so it keeps its hours.
export const SLOT_GRACE_MS = 20 * 60_000;
/** Is a chore last run at `lastIso` due again, every `everyMs`, at `nowMs`? Never run: due. Pure. */
export function dueAgain(lastIso: string | null | undefined, everyMs: number, nowMs: number): boolean {
  const last = Date.parse(String(lastIso || ''));
  return !Number.isFinite(last) || nowMs - last >= everyMs - SLOT_GRACE_MS;
}

/** The slot a cadence is in at `nowMs`: the UTC hour ("2026-12-06T17"), or the day that began at
 *  DAY_STARTS_UTC_HOUR ("2026-12-06"); '' for every run. Pure. */
export function slotFor(cadence: Cadence, nowMs: number): string {
  if (cadence === 'hour') return new Date(nowMs).toISOString().slice(0, 13);
  if (cadence === 'day') return new Date(nowMs - DAY_STARTS_UTC_HOUR * 3_600_000).toISOString().slice(0, 10);
  return '';
}

/** The slot of each hourly and daily chore at `nowMs`, for the claim. Pure. */
export function slotsAt(nowMs: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, c] of Object.entries(CHORE_CADENCE)) if (c !== 'tick') out[name] = slotFor(c, nowMs);
  return out;
}

export interface ChoreGate {
  /** false only when the ledger says this hourly or daily chore isn't due in this run */
  runs(name: string): boolean;
  /** after it ran: a clean run marks its slot done; a failed one lets go of the claim */
  done(name: string, clean: boolean): Promise<void>;
  /** whether the ledger answered (false: before 0427, or the read failed, and everything ran) */
  ledger: boolean;
  claimed: string[];
}

/** The outside call; tests swap it. */
export const choreDeps = { svc };

/** The one read: which hourly and daily chores are due in this run, claimed for it. Never throws:
 *  when the ledger doesn't answer, every chore runs, as before. */
export async function choresDue(nowMs = Date.now()): Promise<ChoreGate> {
  const slots = slotsAt(nowMs);
  const everything: ChoreGate = { runs: () => true, done: async () => {}, ledger: false, claimed: [] };
  const r = await choreDeps.svc('rpc/presence_chores_claim', { method: 'POST', body: JSON.stringify({ p_slots: slots, p_lease_seconds: CLAIM_LEASE_SECONDS }) }).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return everything;
  const claimed = new Set((r.json as unknown[]).map((x) => String(x)));
  return {
    ledger: true,
    claimed: [...claimed].sort(),
    runs: (name) => !(name in slots) || claimed.has(name),
    done: async (name, clean) => {
      if (!claimed.has(name)) return;
      await choreDeps.svc('rpc/presence_chore_done', { method: 'POST', body: JSON.stringify({ p_chore: name, p_slot: slots[name], p_ok: clean }) }).catch(() => null);
    },
  };
}
