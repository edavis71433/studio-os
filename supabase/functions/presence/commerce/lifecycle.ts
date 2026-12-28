// ── Revenue lifecycle sweep (Phase RL / FD-R1) ───────────────────────────────
// The entitlement states always existed (active/paused/lapsed) but nothing acted
// on them: no trial-ending nudge, no payment-trouble note, no wind-down story —
// and no-card trials NEVER expired (status stayed 'active' forever past
// trial_ends_at — a real revenue bug, fixed here). This sweep runs in the
// existing /system/run cycle and reuses every rail we have:
//   • notices  → presence_plan_notices (one per client/kind/month, dismissible,
//                already rendered by the workspace card)
//   • emails   → sendEmail (graceful no-op without RESEND_KEY); everything aimed
//                at the OPERATOR goes through emailOperator (lib/service_bridge.ts).
//                ⚠ NEVER go back to `const owner = ident.json?.[0]?.email; if (owner)`.
//                presence_identity.email is `default ''` (0015_presence_phase1.sql),
//                and on the studio's own site it IS blank — so that idiom was a
//                silent skip, with no fallback and no log, and it had been quietly
//                killing the lead-followup, deal-followup, support-aging, renewal
//                and agreement-renewal mail in this file for their whole life.
//                emailOperator has the fallback chain (identity → the owner's own
//                clients row → OPS_ALERT_EMAIL) and WARNS when it resolves to
//                nobody, so this can never fail silently again.
//   • send-once → the notices table's unique(client,kind,period) IS the dedupe:
//                emails go out only when the notice row is newly inserted.
// Pure decision logic + copy up top (tested); the impure runner below.
import { feeAddedOn } from '../lib/late_fee_day.ts';
import { idFrom } from '../lib/one_time_id.ts';
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { svc, svcCount, readAll, mustRows } from '../lib/db.ts';
import { isOpenDealStage, OPEN_DEAL_STAGES_FILTER } from '../lib/deal_stages.ts';   // sales item 146: the one list of open stages (the first is `lead`, never `new`)
import { rateAllow } from '../lib/ratelimit.ts';
import { waitsForDomain } from '../lib/site.ts';   // builder item 309
import { deleteSite } from '../lib/netlify.ts';
import { getSite, sslStatus, type NetlifySiteInfo } from '../lib/netlify.ts';
import { rdapLookupDetailed, daysUntil, expiryRung, expiryWords, lookupPatch, type RdapInfo, type RdapResult } from '../lib/rdap.ts';
import { domainHealth, padlockAfterCheck, domainTruth, healthReached, pageSeenAt, dnsRecordsSure, dnsRecords, lookupName, nameCheckFrom, netlifyAddresses, twinName, certIsOn, type DomainRead } from '../lib/domain_health.ts';
import { forwardGroups, forwardPadlock, forwardExpiryWords, forwardChecksOf, FORWARDS_PER_ROUND, type ForwardCheck } from '../lib/forward_watch.ts';   // builder item 553
import { caaMemo, caaBlock, caaWords, type CaaLookup } from '../lib/caa.ts';   // builder item 553
import { studioWantsEmail } from '../lib/site_notify.ts';
import { clientReach, studioOf, studioSiteFor } from '../lib/client_reach.ts';
import type { DomainMail } from '../lib/domain_notify.ts';
import { whereToGo } from '../lib/rdap.ts';
import { provisionSsl } from '../lib/netlify.ts';
import { verifyApex, dkimPresent, NETLIFY_APEX_IP, bareDomain } from '../platform/dns.ts';
import { clearFoundPlans } from '../platform/plan_found.ts';
import { leadFollowupStep, leadIdOfNoticePeriod } from '../lib/commercial.ts';
import { sendEmail, type SendResult } from './account.ts';
import { emailOperator, emailBridgedCustomer, ownerReplyTo } from '../lib/service_bridge.ts';
import { ensureLeadContact } from '../lib/lead_contact.ts';   // sales item 142
import { studioZone, studioZones, localClock, morningYet } from '../lib/studio_clock.ts';   // sales item 152
import { dayIn } from '../lib/day_in.ts';   // builder item 735
import { cameOf, tag, MAYBE, NOBODY_TO_EMAIL, reminderLine } from '../lib/reminder_once.ts';   // sales item 422
import { daysLeft } from '../agency/needs_dates.ts';   // builder item 860: the one count of days left
import { invoiceNotSent, notSentWords } from '../lib/money_state.ts';   // sales item 141; builder item 818
import { approvalReminderDue, approvalReminderCopy, approvalOverduePeriod, approvalOverdueCopy } from '../lib/approvals.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { raiseNotice, raiseNoticeDetailed, unclaim, clearNotice, clearNoticePrefix, dealFollowupPeriod, dealFollowupPeriodPrefix, LEAD_AGAIN, noticeWeekBucket, dealTaskPeriod, dealTaskPeriodPrefix, nextStepPeriod, nextStepPeriodPrefix, todoMailPeriod, todoMailPeriodPrefix } from '../lib/notice.ts';
import { summarizePipeline, splitLineItems } from '../lib/sales_lifecycle.ts';
import { retainerDealsPath, RETAINER_DEALS_PAGE } from './retainers.ts';
import { planReminder, noShowNudgeDue, humanSlot, priceText, REMINDER_DAY_HRS } from '../lib/booking_words.ts';
import { bookingMail, bookingBits } from '../lib/booking_links.ts';
import { FOLLOWUP_DEFAULT_DAYS, followupDays, followupWords, followupStepDue, followupStopReason, followupAnswered, followupNoted, sentFromDraft, followupEmail, quoteExpiryDue, quoteExpiryCopy, type FollowupSettings } from '../lib/follow_ups.ts';
import { ownWords } from '../lib/form_answers.ts';   // builder item 1277
import { domainStillPointsHere } from '../lib/hosting_guard.ts';   // builder item 534: never under a domain that points here
import { cutAtWord } from '../lib/cut_words.ts';   // sales item 482
import { theTrash, leaveOut } from '../lib/trash_quiet.ts';   // builder item 750: nothing scheduled writes to a client in the Trash
import { isTrashPause, TRASH_PAUSE_NOTE } from '../lib/plan_pause.ts';   // builder item 534: a plan paused by the Trash isn't payment trouble
const domainEmails = () => import('../lib/domain_notify.ts');   // the domain emails, once a domain is really looked at: the job runs every 15 minutes, mostly with none due

export type LifecycleKind = 'trial_ending' | 'trial_ended' | 'payment_trouble' | 'account_lapsed' | 'search_setup' | 'winddown_reminder' | 'win_back' | 'welcome_back';

export interface EntitlementView {
  client_id: string;
  status: string;                       // active | paused | lapsed | none
  note?: string | null;                 // builder item 534: 'site-in-trash' when the Trash paused it
  trial_ends_at?: string | null;
  stripe_subscription_id?: string | null;
  updated_at?: string | null;
  grace_until?: string | null;          // L4: past-due grace anchor; enforced when it passes
  lapsed_at?: string | null;            // Dec 13 2026 review, L03 #2: when it lapsed (0550); see lapsedAtOf
}

export const WIND_DOWN_DAYS = 60;       // the written policy: site stays live this long after lapse

/** When the plan lapsed, in milliseconds (Dec 13 2026 review, L03 #2). The 60-day clock counted
 *  from updated_at, but this sweep stamps last_swept_at on every row every hour (0091) and the
 *  billing check stamps last_synced_at every 15 minutes, and the touch trigger moves updated_at
 *  with each: the count was always about zero. So "Your subscription has ended" went out every
 *  month for good, the win-back and the "two weeks left" never did, and the hosting never came
 *  down. Now the lapse has its own date, written once when the plan lapses. A row read before
 *  0550 (no lapsed_at at all) still counts from updated_at; a lapsed row with no date yet counts
 *  as lapsed now (the sweep writes the date down), so its site is never taken down early. Pure. */
export function lapsedAtOf(e: EntitlementView, nowMs: number): number {
  const at = 'lapsed_at' in e ? e.lapsed_at : e.updated_at;
  const t = at ? Date.parse(String(at)) : NaN;
  return Number.isFinite(t) ? t : nowMs;
}

/** 'YYYY-MM' month bucket — matches the notices table's period semantics. */
export const periodOf = (iso: string): string => iso.slice(0, 7);

/** A no-card trial past its end must LAPSE (Stripe never tells us — we must). Pure. */
export function shouldExpireTrial(e: EntitlementView, nowIso: string): boolean {
  return e.status === 'active' && !e.stripe_subscription_id && !!e.trial_ends_at && e.trial_ends_at < nowIso;
}

/** Sales item 350 (review L03 #7): a lapse that is a no-card trial running out, not a subscription ending:
 *  no Stripe subscription, and it lapsed at the trial's end (the sweep runs hourly, so within a week of it).
 *  Its customer was told "Your trial has ended"; "Your subscription has ended" is untrue for them. Pure. */
export function trialLapse(e: EntitlementView, nowMs: number): boolean {
  if (e.status !== 'lapsed' || e.stripe_subscription_id || !e.trial_ends_at) return false;
  const end = Date.parse(String(e.trial_ends_at)), at = lapsedAtOf(e, nowMs);
  return Number.isFinite(end) && at >= end && at - end < 7 * 86400_000;
}

/** Which lifecycle notices are due for this entitlement right now. Pure. */
export function lifecycleEventsFor(e: EntitlementView, nowIso: string): LifecycleKind[] {
  const out: LifecycleKind[] = [];
  const now = Date.parse(nowIso);
  if (e.status === 'active' && !e.stripe_subscription_id && e.trial_ends_at) {
    const end = Date.parse(e.trial_ends_at);
    const days = (end - now) / 86400_000;
    if (days > 0 && days <= 3) out.push('trial_ending');
  }
  if (shouldExpireTrial(e, nowIso)) out.push('trial_ended');
  if (e.status === 'paused' && !isTrashPause(e.note)) out.push('payment_trouble');   // builder item 534: the Trash's pause is not payment trouble
  if (e.status === 'lapsed') {
    const days = (now - lapsedAtOf(e, now)) / 86400_000;
    // L5 — the monthly lapse notice is BOUNDED, not forever. It rides the
    // wind-down window (month 0 + month 1); after the site comes down at
    // WIND_DOWN_DAYS the customer has had the full sequence (lapse → win-back →
    // wind-down reminder → takedown) and the monthly nag stops. Prevents emailing
    // a long-gone customer every month for years.
    if (days < WIND_DOWN_DAYS) out.push('account_lapsed');
    if (days >= 30 && days < WIND_DOWN_DAYS) out.push('win_back');            // once ever (period 'once')
    if (days >= 45 && days < WIND_DOWN_DAYS) out.push('winddown_reminder');   // day-45 export reminder, bounded to before takedown
  }
  return out;
}

// Where an owner picks or changes a plan: Settings → Your plan on the app (builder item
// 199; the marketing site's old price page has no plans).
export const PLAN_URL = 'https://app.davisdigitalstudio.com/settings.html#billing';
/** Builder item 752 (review Dec 13, L03 #15g): a business's name and a domain go into these emails' HTML
 *  escaped, as every other email here does ("Bread & Butter" read "Bread &amp; Butter" nowhere, but a
 *  name with < or & broke the line). Pure. */
const escHtml = (x: unknown) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Sales item 350 (review L03 #7): the later notes of a trial that ran out say "trial", not "subscription"
 *  ("It's been about a month since your trial for … ended"). Pure. */
export function trialWords<T extends Record<string, string>>(copy: T, trial: boolean): T {
  if (!trial) return copy;
  const out = { ...copy } as Record<string, string>;
  for (const k of Object.keys(out)) out[k] = out[k].replace(/\bsubscription\b/g, 'trial').replace(/\bSubscription\b/g, 'Trial');
  return out as T;
}

/** The calm copy — one voice for the notice card and the email. Pure. */
export function lifecycleCopy(kind: LifecycleKind, businessName: string): { headline: string; body: string; subject: string; html: string } {
  const name = businessName || 'your business';
  const hName = escHtml(name);   // builder item 752: for the HTML only
  switch (kind) {
    case 'trial_ending': return {
      headline: 'Your trial ends in a few days',
      body: 'Everything you’ve built stays exactly as it is when you pick a plan. If you do nothing, editing pauses at the end of the trial — your work is kept and your data is always yours to download.',
      subject: 'Your Studio OS trial ends in a few days',
      html: `<p>Your trial for <strong>${hName}</strong> ends in a few days.</p><p>Pick a plan and everything continues exactly as-is. If you do nothing, editing pauses — nothing is deleted, and your data is always yours to download from the workspace.</p><p><a href="${PLAN_URL}">Open Your plan</a></p>`,
    };
    case 'trial_ended': return {
      headline: 'Your trial has ended',
      body: 'Editing is paused, but nothing is lost — your site and everything you wrote are kept. Pick a plan to continue, or download everything you own any time.',
      subject: 'Your Studio OS trial has ended — your work is kept',
      html: `<p>The trial for <strong>${hName}</strong> has ended, so editing is paused.</p><p>Nothing was deleted: your site and everything you wrote are kept. Pick a plan to pick up where you left off — or download everything you own from the workspace, any time.</p><p><a href="${PLAN_URL}">Open Your plan</a></p>`,
    };
    case 'payment_trouble': return {
      headline: 'A payment didn’t go through',
      body: 'Your website is still up and nothing is lost. Please update your card in the billing portal — we’ll retry automatically, and everything continues the moment it succeeds.',
      subject: 'A payment didn’t go through — your site is still up',
      html: `<p>A payment for <strong>${hName}</strong> didn’t go through.</p><p><strong>Your website is still up</strong> and nothing is lost. Please update your card in the billing portal — payment is retried automatically and everything continues the moment it succeeds.</p>`,
    };
    case 'search_setup': return {
      headline: 'One small step gets you into Google’s reports',
      body: 'Your site is live and Google can find it. Add your free Search Console code (Business → Search & discovery) and you’ll see exactly how people find you. Two minutes, once.',
      subject: 'Your website is live — one small step gets you Google’s reports',
      html: `<p>Your website for <strong>${hName}</strong> is live and search engines can find it.</p><p>One optional step unlocks Google’s own reports about how people find you: add your free Search Console code in your workspace (Business → Search &amp; discovery). Two minutes, once — we take care of the rest.</p>`,
    };
    case 'winddown_reminder': return {
      headline: 'Two weeks left before your site comes down',
      body: 'Your subscription ended a while ago, so your published website comes down soon — around day 60. Everything you own is still downloadable, and restarting brings it all back instantly.',
      subject: 'Two weeks left — your website comes down soon',
      html: `<p>The subscription for <strong>${hName}</strong> ended about 45 days ago, so your published website comes down soon (around day 60).</p><p>Two doors stay open: <strong>download everything you own</strong> from your workspace any time, or <strong>restart your plan</strong> and everything returns exactly as you left it.</p>`,
    };
    case 'win_back': return {
      headline: 'Your workspace is exactly where you left it',
      body: 'It’s been about a month. Nothing was deleted — your site, words, and photos are all kept. Restart whenever you like and pick up mid-sentence.',
      subject: 'Everything is where you left it',
      html: `<p>It’s been about a month since your subscription for <strong>${hName}</strong> ended.</p><p>No pressure — just a reminder that nothing was deleted. Your site, your words, and your photos are kept, and restarting brings it all back exactly as you left it.</p><p><a href="${PLAN_URL}">Open Your plan</a></p>`,
    };
    case 'welcome_back': return {
      headline: 'Welcome back — everything is just as you left it',
      body: 'Your subscription is active again. Your site, content, and settings are exactly as they were. Pick up right where you stopped.',
      subject: 'Welcome back to Studio OS',
      html: `<p>Welcome back! The subscription for <strong>${hName}</strong> is active again.</p><p>Everything is exactly as you left it — your site, your words, your design. Pick up right where you stopped.</p>`,
    };
    case 'account_lapsed': return {
      headline: 'Your subscription has ended',
      body: `Your published website stays up for ${WIND_DOWN_DAYS} days from when the subscription ended, and your data is yours to download at any time — that door never closes. Restart whenever you like and everything is exactly where you left it.`,
      subject: 'Your Studio OS subscription has ended — what happens next',
      html: `<p>The subscription for <strong>${hName}</strong> has ended. Here’s exactly what that means:</p><ul><li>Your published website stays up for <strong>${WIND_DOWN_DAYS} days</strong>.</li><li>Everything you own is downloadable at any time — that door never closes.</li><li>Nothing else is deleted; restart whenever you like and it’s all where you left it.</li></ul>`,
    };
  }
}

/** Builder item 534: a lapsed site's hosting comes down at the end of its wind-down, unless its
 *  own domain still points at it (lib/hosting_guard.ts): then it is 'held' and the next sweep looks
 *  again. deleteSite returns {ok:false} rather than throwing, so it is CHECKED: erasing the pointer
 *  after a failed takedown would leave a lapsed customer's site live on the host, unfindable. */
export async function windDownHosting(site: { id: string; netlify_site_id?: string | null; custom_domain?: string | null; domain_serving?: string | null; domain_registered_name?: string | null }): Promise<'held' | 'failed' | 'gone'> {
  if (site.netlify_site_id && (await domainStillPointsHere(site)).held) return 'held';   // round eight, review L06 #4: a forwarding domain counts too, with no main domain
  if (site.netlify_site_id) {
    // builder item 550: its name on the studio's domain goes first (record, then hold), or the next sweep tries again
    const { releaseHostingName } = await import('../lib/hosting_name.ts');
    if (!(await releaseHostingName(site).catch(() => false))) return 'failed';
    const del = await deleteSite(site.netlify_site_id).catch(() => ({ ok: false }));
    if (!(del as { ok?: boolean }).ok) return 'failed';
  }
  return 'gone';
}

// ── the impure runner (called from /system/run) ──────────────────────────────
export async function runLifecycleSweep(limit = 50): Promise<{ expired_trials: number; notices: number; emails: number; wound_down: number; grace_lapsed: number; failures: number; held?: number }> {
  const nowIso = new Date().toISOString();
  let expired = 0, notices = 0, emails = 0, wound_down = 0, grace_lapsed = 0, failures = 0, held = 0;
  const trash = await theTrash();
  if (!trash) return { expired_trials: 0, notices, emails, wound_down, grace_lapsed, failures };   // builder item 750: a trial's end is said once, so its clock waits too

  // FAIRNESS (0091): ordered by the last_swept_at rotation cursor + stamped on
  // consideration, so trial-expiry/grace/wind-down reach EVERY entitlement at
  // any scale (the unordered fetch depended on row order beyond limit*4).
  const ECOLS = 'client_id,status,trial_ends_at,stripe_subscription_id,updated_at,grace_until,note';   // note: builder item 534
  // L03 #2: lapsed_at (0550); before that change the read without it, and the old clock
  let ents = await svc(`presence_entitlements?product=eq.presence&status=in.(active,paused,lapsed)&select=${ECOLS},lapsed_at&order=last_swept_at.asc.nullsfirst&limit=${limit * 4}`);
  const hasLapsedAt = ents.ok;
  if (!ents.ok) ents = await svc(`presence_entitlements?product=eq.presence&status=in.(active,paused,lapsed)&select=${ECOLS}&order=last_swept_at.asc.nullsfirst&limit=${limit * 4}`);
  const rows: EntitlementView[] = Array.isArray(ents.json) ? ents.json : [];
  // a plan lapsing writes down when (L03 #2), once; before 0550 the status alone, as before
  // PR 696 review: always with its date (a run whose first read failed used to leave it out, and the next
  // run counted from an old one); without it only when the column isn't there (before 0550)
  // Sales item 358 (F469): it ends only while the date it ends on is the one read (`still`), and says whether it did. A write that finds
  // no row answers "ok" too, so a plan paid for or ended by another run since it was read counted as ended here, and its customer was told
  const headers = { Prefer: 'return=representation' };
  const lapse = async (e: EntitlementView, still: string): Promise<'ended' | 'changed' | 'failed'> => {
    const plan = `presence_entitlements?client_id=eq.${encodeURIComponent(e.client_id)}&product=eq.presence`;
    const found = (r: Awaited<ReturnType<typeof svc>> | null) => (r?.ok && Array.isArray(r.json) ? r.json.length : -1);   // -1: refused, or no answer
    const save = (body: Record<string, unknown>) => svc(`${plan}&status=eq.active&${still}`, { method: 'PATCH', headers, body: JSON.stringify(body) }).catch(() => null);
    const first = await save({ status: 'lapsed', lapsed_at: nowIso });
    let n = found(first);
    if (n < 0) {
      const unheard = !first || first.status >= 500;   // saved or not: nobody can say
      n = found(await save({ status: 'lapsed', ...(unheard ? { lapsed_at: nowIso } : {}) }));
      // a try may have been saved and only its answer lost. Then there is no row left to end, and the plan carries this run's own date
      if (n < 1 && unheard && found(await svc(`${plan}&status=eq.lapsed&lapsed_at=eq.${encodeURIComponent(nowIso)}&select=client_id&limit=1`).catch(() => null)) > 0) n = 1;
    }
    if (n > 0) await (await import('../lib/update_wait.ts')).holdUpdatesOfClient(String(e.client_id)).catch(() => {});   // builder item 925: its updates wait in the drafts
    return n < 0 ? 'failed' : n ? 'ended' : 'changed';
  };
  {
    const { stampCursor } = await import('../ops/scheduler.ts');
    await stampCursor('presence_entitlements', 'client_id', rows.map((r) => String(r.client_id)), { last_swept_at: nowIso }, '&product=eq.presence');
  }

  for (const e of rows.slice(0, limit * 4)) {
    // enforce trial expiry first (the revenue bug: nothing else ever flips it)
    let trialJustEnded = false;   // sales item 350 (L03 #7): this row's own flip, not the run's count
    if (shouldExpireTrial(e, nowIso)) {
      const up = await lapse(e, `stripe_subscription_id=is.null&trial_ends_at=eq.${encodeURIComponent(String(e.trial_ends_at))}`);
      if (up === 'changed') continue;   // the next run reads it as it is now
      if (up === 'failed') failures++;
      else { expired++; trialJustEnded = true; e.status = 'lapsed'; e.lapsed_at = nowIso; }
    }
    // L4 — ENFORCE the grace clock. A past-due account stays full+live during the
    // 14-day grace (banner, not lockout), but when the anchored grace_until passes
    // it must lapse — otherwise a card that never recovers keeps full access
    // forever. Reconcile runs earlier in the tick, so a recovered customer has
    // already had grace_until cleared; only the genuinely-delinquent remain.
    if (e.status === 'active' && e.grace_until && Date.parse(e.grace_until) < Date.parse(nowIso)) {
      const up = await lapse(e, `grace_until=eq.${encodeURIComponent(e.grace_until)}`);
      if (up === 'changed') continue;
      if (up === 'failed') failures++;
      else { grace_lapsed++; e.status = 'lapsed'; e.lapsed_at = nowIso; }
    }
    // L03 #2: a lapsed plan with no date (lapsed by a path that didn't write one) gets today's, once
    if (hasLapsedAt && e.status === 'lapsed' && !e.lapsed_at) {
      const up = await svc(`presence_entitlements?client_id=eq.${encodeURIComponent(e.client_id)}&product=eq.presence&status=eq.lapsed&lapsed_at=is.null`, { method: 'PATCH', headers, body: JSON.stringify({ lapsed_at: nowIso }) }).catch(() => null);
      if (up?.ok && Array.isArray(up.json) && !up.json.length) continue;   // it got one meanwhile, or runs again
      if (up?.ok) e.lapsed_at = nowIso;
    }
    // Sales item 350 (review L03 #7): "Your trial has ended" rides THIS row's flip, in place of the lapse notice.
    // It was offered only while the row was still active, so after a good flip it was never sent, and the
    // customer got "Your subscription has ended"; the run's count (`expired > 0`) let another row's flip send it.
    // A trial's lapse never says a subscription ended, then or on a later run; its later notes say "trial".
    const isTrial = trialJustEnded || trialLapse(e, Date.parse(nowIso));
    const events = (trialJustEnded ? (['trial_ended'] as LifecycleKind[]) : [])
      .concat(lifecycleEventsFor({ ...e, status: e.status }, nowIso).filter((k) => k !== 'trial_ended' && !(isTrial && k === 'account_lapsed')));
    // L03 #2: past its 60 days a lapsed plan has no notice due, and skipping it here meant the
    // wind-down below never ran even with a true clock; it goes on to take the hosting down
    const windingDown = e.status === 'lapsed' && (Date.parse(nowIso) - lapsedAtOf(e, Date.parse(nowIso))) / 86400_000 >= WIND_DOWN_DAYS;
    if (!events.length && e.status !== 'active' && !windingDown) continue;   // active rows continue for the SD search-nudge check

    // site + client for the notice row and the email — skip quietly if missing
    const siteQ = await svc(`presence_sites?client_id=eq.${encodeURIComponent(e.client_id)}&select=id&limit=1`);
    const siteId = siteQ.json?.[0]?.id;
    const clientQ = await svc(`clients?id=eq.${encodeURIComponent(e.client_id)}&select=email,name&limit=1`);
    const email = clientQ.json?.[0]?.email || '';
    const bizName = clientQ.json?.[0]?.name || '';
    if (!siteId) continue;

    // H4 — ENFORCE the written wind-down, don't just warn about it. A site lapsed
    // past WIND_DOWN_DAYS comes down: hosting is removed and the workspace is
    // archived. The DB content is untouched, so /export and resubscribe-and-
    // republish both still work. Idempotent: the status filter (only live/paused/
    // ready sites) means an already-archived site is never touched again.
    if (e.status === 'lapsed') {
      const lapsedDays = (Date.parse(nowIso) - lapsedAtOf(e, Date.parse(nowIso))) / 86400_000;   // L03 #2: from the lapse, not the last stamp
      if (lapsedDays >= WIND_DOWN_DAYS) {
        const hosted = await svc(`presence_sites?client_id=eq.${encodeURIComponent(e.client_id)}&status=in.(live,paused,ready)&select=id,netlify_site_id,custom_domain,domain_serving,domain_registered_name&limit=5`);
        for (const site of (Array.isArray(hosted.json) ? hosted.json : [])) {
          // builder item 534: never under a domain that still points at the hosting (a stranger could
          // take the name); it is kept, and the next sweep looks again. Not a failure: nothing broke.
          // On a failed takedown the row keeps its pointer and retries next sweep (counted in failures).
          const down = await windDownHosting(site);
          if (down === 'held') { held++; continue; }
          if (down === 'failed') { failures++; console.error(`[lifecycle] wind-down takedown FAILED for site ${site.id} — keeping netlify_site_id for retry`); continue; }
          const up = await svc(`presence_sites?id=eq.${encodeURIComponent(site.id)}`, {
            method: 'PATCH', body: JSON.stringify({ status: 'archived', netlify_site_id: null, custom_domain: null }),
          });
          if (up.ok) wound_down++;
        }
      }
    }

    if (trash.clients.has(String(e.client_id))) continue;   // builder item 750: the clocks above run on in the Trash; nothing goes to them
    // Phase SD: the search-setup nudge — published site, no verification code, once ever
    if (e.status === 'active') {
      const sQ = await svc(`presence_sites?client_id=eq.${encodeURIComponent(e.client_id)}&select=id,last_published_at,edition,custom_domain&limit=1`);
      const vQ = sQ.json?.[0]?.id ? await svc(`presence_settings?site_id=eq.${sQ.json[0].id}&select=google_site_verification&limit=1`) : { json: [] as any[] };
      // builder item 309: "Google can find it" is true once the site has a domain of its own, so the tip waits for one
      if (sQ.json?.[0]?.last_published_at && !waitsForDomain(sQ.json[0]) && !String(vQ.json?.[0]?.google_site_verification || '').trim()) {
        const copy = lifecycleCopy('search_setup', bizName);
        const fresh = await raiseNotice({ siteId: sQ.json[0].id, clientId: e.client_id, kind: 'search_setup', period: 'once', headline: copy.headline, body: copy.body });
        if (fresh) { notices++; if (email && (await sendEmail(email, copy.subject, copy.html))) emails++; }
      }
    }
    for (const kind of events) {
      const copy = trialWords(lifecycleCopy(kind, bizName), isTrial && (kind === 'win_back' || kind === 'winddown_reminder'));
      // send-once: raiseNotice's unique(client,kind,period) key decides — created=true = newly inserted
      // (sales item 350: a trial ends once, so its note is once too, never again in the next month)
      const dedupe = kind === 'win_back' || kind === 'trial_ended' ? 'once' : periodOf(nowIso);
      const fresh = await raiseNotice({ siteId, clientId: e.client_id, kind, period: dedupe, headline: copy.headline, body: copy.body });
      if (fresh) {
        notices++;
        // payment_trouble + winddown_reminder are TRANSACTIONAL (payment failure /
        // "your site comes down") — they must survive a marketing opt-out.
        const critical = kind === 'payment_trouble' || kind === 'winddown_reminder' ? { critical: true, keep: 'money' as const } : undefined;   // builder item 393: kept until it goes
        if (email && (await sendEmail(email, copy.subject, copy.html, undefined, critical))) emails++;
      }
    }
  }
  // builder item 534: hosting kept under a domain that points at it is counted, never as a failure
  if (held) return { expired_trials: expired, notices, emails, wound_down, grace_lapsed, failures, held };
  return { expired_trials: expired, notices, emails, wound_down, grace_lapsed, failures };
}

// ── Builder item 493: what changed across the studio's client websites this week ──
// The Monday email said nothing about the clients' websites. It now lists each client website
// that had anything this week, from the same events the bell counts: enquiries, bookings, new
// reviews and publishes, and the 15-minute checks it didn't answer. Quiet websites are counted,
// not listed. Pure.
export interface WeekSite { id: string; name: string }
export function weekAcrossSites(sites: WeekSite[], f: { publishes: string[]; enquiries: string[]; bookings: string[]; reviews: string[]; missed: Array<{ site_id: string; missed: number }> }): { lines: string[]; quiet: number } {
  const tally = (list: string[]) => { const m = new Map<string, number>(); for (const id of list) m.set(String(id), (m.get(String(id)) || 0) + 1); return m; };
  const pub = tally(f.publishes), enq = tally(f.enquiries), book = tally(f.bookings), rev = tally(f.reviews);
  const miss = new Map<string, number>();
  for (const r of f.missed) miss.set(String(r.site_id), (miss.get(String(r.site_id)) || 0) + Math.max(0, Number(r.missed) || 0));
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const rows = sites.map((s) => {
    const m = miss.get(s.id) || 0, e = enq.get(s.id) || 0, b = book.get(s.id) || 0, r = rev.get(s.id) || 0, p = pub.get(s.id) || 0;
    // one miss is a blip (the two-misses rule): two or more are worth a word, and go first
    const parts = [m >= 2 ? `didn’t answer ${m} of the 15-minute checks` : '', e ? n(e, 'enquiry', 'enquiries') : '', b ? n(b, 'booking', 'bookings') : '', r ? n(r, 'new review', 'new reviews') : '', p ? n(p, 'publish', 'publishes') : ''].filter(Boolean);
    return { name: s.name, parts, weight: (m >= 2 ? 1000 : 0) + e + b + r + p };
  });
  const busy = rows.filter((r) => r.parts.length).sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return { lines: busy.map((r) => `${r.name}: ${r.parts.join(', ')}.`), quiet: rows.length - busy.length };
}

/** Builder item 751 (F517): the weekly email goes on Monday, from nine in the studio's morning. It went seven days after the
 *  last one, whatever day that was. Answers that Monday's date, '' at any other time. Pure. */
export function mondayMorning(local: { ymd: string; hour: number }): string {
  return new Date(`${local.ymd}T12:00:00Z`).getUTCDay() === 1 && morningYet(local) ? local.ymd : '';
}

// ── Phase CP-3 (CP-5): the weekly owner digest — the Monday routine, automated ──
// Return shape matters: sweepIssues() treats a non-skipped FALSE boolean as a
// tick failure, so the ~671-of-672 weekly ticks where the digest correctly
// does nothing must read as skipped_* (informational), never `sent: false` —
// that shape marked every healthy tick failed and would page the watchdog
// permanently. Numeric `sent` + explicit skip/failure flags.
export async function runWeeklyDigest(nowMs = Date.now()): Promise<{ sent: number; skipped_no_email?: boolean; skipped_dedupe?: boolean; skipped_not_due?: boolean; failures?: number }> {
  const to = Deno.env.get('OPS_ALERT_EMAIL') || '';
  if (!to) return { sent: 0, skipped_no_email: true };
  const st = await svc('presence_ops_state?id=eq.1&select=last_digest_at');
  const whose = await svc(`presence_identity?email=eq.${encodeURIComponent(to)}&select=site_id&limit=1`);
  if (!st.ok || !whose.ok) return { sent: 0, failures: 1 };   // never sent on a guess: the next run asks again
  const ownSite = whose.json?.[0]?.site_id ? String(whose.json[0].site_id) : '';
  const tz = (await studioZones([ownSite])).get(ownSite), monday = mondayMorning(localClock(tz, nowMs));
  if (!monday) return { sent: 0, skipped_not_due: true };
  const last = st.json?.[0]?.last_digest_at ? Date.parse(st.json[0].last_digest_at) : 0;
  if (last && localClock(tz, last).ymd >= monday) return { sent: 0, skipped_dedupe: true };
  const since = new Date(nowMs - 7 * 86400_000).toISOString();
  const twoDays = new Date(nowMs - 2 * 86400_000).toISOString();
  // Exact counts (svcCount) — fetch-to-count saturates at PostgREST max-rows,
  // so the digest would silently under-report at scale.
  const [subs, paused, lapsed, leads, fails] = await Promise.all([
    svcCount(`presence_entitlements?product=eq.presence&created_at=gt.${since}`),
    svcCount(`presence_entitlements?product=eq.presence&status=eq.paused&or=(note.is.null,note.neq.${TRASH_PAUSE_NOTE})`),   // builder item 534: payment trouble only, not the Trash's pause
    svcCount('presence_entitlements?product=eq.presence&status=eq.lapsed'),
    svcCount(`presence_form_submissions?status=eq.new&spam=is.false&created_at=lt.${twoDays}`),
    svcCount(`presence_publishes?status=eq.failed&created_at=gt.${since}`),
  ]);
  const n = (c: number | null) => c ?? 0;

  // ── "Your business this week" — the owner's OWN pipeline numbers, folded into
  // THIS same weekly email (never a second one). Scoped to the site the digest's
  // recipient actually owns (presence_identity.email == OPS_ALERT_EMAIL), so it is
  // the owner's sales — NOT a fleet-wide sum of customers' pipelines. Best-effort
  // and honest: if the owner owns no Presence site (or a read fails), the block is
  // simply omitted — never a fabricated number, and each figure reads calmly at zero.
  let numbersHtml = '';
  try {
    if (ownSite) {
      const usd = (c: number) => '$' + (Math.max(0, c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const { RETURNED_SELECT, returnedPayments } = await import('../lib/money_returns.ts');
      const [newLeads, wonCount, paidRows, retainerRows, dealRows, backRows] = await Promise.all([
        svcCount(`presence_form_submissions?site_id=eq.${ownSite}&spam=is.false&created_at=gt.${since}`),
        svcCount(`presence_deals?site_id=eq.${ownSite}&deleted_at=is.null&converted_at=gt.${since}`),
        svc(`presence_invoices?site_id=eq.${ownSite}&status=eq.paid&paid_at=gt.${since}&deleted_at=is.null&select=amount_cents&limit=500`),
        // sales item 120: a retainer charge is a payment too, though only ever a deal event
        svc(`presence_deal_events?site_id=eq.${ownSite}&kind=eq.invoice_paid&detail->>retainer=eq.true&created_at=gt.${since}&select=kind,detail,created_at&limit=500`),
        svc(`presence_deals?site_id=eq.${ownSite}&deleted_at=is.null&select=id,stage,expected_value_cents,converted_client_id,converted_at,updated_at&limit=2000`),
        // sales items 126, 127: a refund made in Stripe or a dispute lost this week comes off what was collected
        svc(`presence_money_returns?site_id=eq.${ownSite}&counted_cents=gt.0&counted_at=gt.${since}&select=${RETURNED_SELECT}&limit=500`),
      ]);
      // a money read that failed drops the block below, never a week that reads "no payments"
      if (!paidRows.ok || !retainerRows.ok || !backRows.ok) throw new Error('payments unread');
      const { retainerPayments } = await import('../lib/invoice_billing.ts');
      const paid = [...(Array.isArray(paidRows.json) ? paidRows.json : []) as Array<{ amount_cents: number }>, ...retainerPayments(retainerRows.json)];
      const gross = paid.reduce((a, r) => a + (Number(r.amount_cents) || 0), 0);
      const back = returnedPayments(backRows.json).reduce((a, r) => a + r.amount_cents, 0);
      const collected = gross - back;
      const { dealsAtWorth } = await import('../lib/deal_worth.ts');   // sales item 493: the open pipeline as Pipeline gives it
      const summary = summarizePipeline(await dealsAtWorth(Array.isArray(dealRows.json) ? dealRows.json : [], `site_id=eq.${ownSite}`), new Date().toISOString());
      const nLeads = n(newLeads), nWon = n(wonCount);
      numbersHtml = `<p style="margin-top:22px"><strong>Your business this week</strong></p><ul>
<li>${nLeads ? `<strong>${nLeads}</strong> new website ${nLeads === 1 ? 'enquiry' : 'enquiries'}.` : 'No new website enquiries this week.'}</li>
<li>${nWon ? `<strong>${nWon}</strong> ${nWon === 1 ? 'deal became a customer' : 'deals became customers'}.` : 'No deals became customers this week.'}</li>
<li>${!gross && !back ? 'No payments collected this week.'
  : collected < 0 ? `<strong>${usd(back)}</strong> went back to clients, refunded or lost to disputes, and ${usd(gross)} came in.`
  : `<strong>${usd(collected)}</strong> collected across ${paid.length} ${paid.length === 1 ? 'payment' : 'payments'}${back ? `, after ${usd(back)} refunded or lost to disputes` : ''}.`}</li>
<li>${summary.open.count ? `<strong>${usd(summary.open.value_cents)}</strong> in open pipeline across ${summary.open.count} ${summary.open.count === 1 ? 'deal' : 'deals'}.` : 'No open deals in your pipeline right now.'}</li>
</ul>`;
    }
  } catch { /* the ops digest still sends without the numbers block */ }

  // builder item 493: the client websites of the studio this email goes to, and what each had this week
  let sitesHtml = '';
  try {
    const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const list = <T,>(r: { ok?: boolean; json?: unknown }): T[] => { if (!r.ok || !Array.isArray(r.json)) throw new Error('unread'); return r.json as T[]; };
    const agencies = list<{ agency_id: string }>(await svc(`presence_agency_members?email=eq.${encodeURIComponent(to.trim().toLowerCase())}&role=eq.owner&status=eq.active&select=agency_id&limit=20`)).map((a) => a.agency_id).filter(Boolean);
    const links = agencies.length ? list<{ site_id: string; portal_only?: boolean }>(await svc(`presence_agency_clients?agency_id=in.(${agencies.join(',')})&status=eq.active&select=site_id,portal_only&limit=500`)) : [];
    const ids = [...new Set(links.filter((l) => l.site_id && l.portal_only !== true).map((l) => String(l.site_id)))];
    if (ids.length) {
      const IN = `in.(${ids.join(',')})`;
      const [names, pubs, enq, appts, revs, up] = await Promise.all([
        svc(`presence_identity?site_id=${IN}&select=site_id,business_name&limit=500`),
        svc(`presence_publishes?site_id=${IN}&status=eq.live&created_at=gt.${since}&select=site_id&limit=2000`),
        svc(`presence_form_submissions?site_id=${IN}&spam=is.false&created_at=gt.${since}&select=site_id&limit=2000`),
        svc(`presence_appointments?site_id=${IN}&created_at=gt.${since}&select=site_id&limit=2000`),
        svc(`presence_reviews?site_id=${IN}&created_at=gt.${since}&select=site_id&limit=2000`),
        svc(`presence_uptime_days?site_id=${IN}&day=gte.${since.slice(0, 10)}&select=site_id,checks,ok_checks&limit=2000`),
      ]);
      const nameOf = new Map(list<{ site_id: string; business_name: string | null }>(names).map((r) => [String(r.site_id), String(r.business_name || '').trim()]));
      const ids1 = (r: { ok?: boolean; json?: unknown }) => list<{ site_id: string }>(r).map((x) => String(x.site_id));
      const w = weekAcrossSites(ids.map((id) => ({ id, name: nameOf.get(id) || 'A client website' })), {
        publishes: ids1(pubs), enquiries: ids1(enq), bookings: ids1(appts), reviews: ids1(revs),
        missed: list<{ site_id: string; checks: number; ok_checks: number }>(up).map((d) => ({ site_id: String(d.site_id), missed: (Number(d.checks) || 0) - (Number(d.ok_checks) || 0) })),
      });
      sitesHtml = `<p style="margin-top:22px"><strong>Your clients’ websites this week</strong></p>`
        + (w.lines.length ? `<ul>${w.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '')
        + (w.quiet ? `<p>${w.lines.length ? `${w.quiet === 1 ? 'One other website was' : `${w.quiet} other websites were`} quiet.` : `All ${w.quiet === 1 ? 'one website was' : `${w.quiet} websites were`} quiet this week.`}</p>` : '');
    }
  } catch { /* a read that failed leaves the block out, never a week that reads "quiet" */ }

  const html = `<p>Your Studio OS week, in one glance:</p><ul>
<li><strong>${n(subs)}</strong> new subscription${n(subs) === 1 ? '' : 's'}</li>
<li><strong>${n(paused)}</strong> with payment trouble${n(paused) ? ' — they were told their site is still up' : ''}</li>
<li><strong>${n(lapsed)}</strong> lapsed (wind-down comms run automatically)</li>
<li><strong>${n(leads)}</strong> lead${n(leads) === 1 ? '' : 's'} waiting more than 2 days for a reply</li>
<li><strong>${n(fails)}</strong> failed publish${n(fails) === 1 ? '' : 'es'} this week</li>
</ul>${numbersHtml}${sitesHtml}<p style="margin-top:22px">Details live in Stripe, the leads inbox, and /system/health. The watchdog emails you separately if production ever goes dark.</p>`;
  // critical:true — `to` IS OPS_ALERT_EMAIL: this is the OPERATOR's own weekly
  // operational digest of his own platform (failed publishes, payment trouble,
  // leads going stale), not marketing. Without the flag one unsubscribe click
  // silently ends the Monday routine forever, and `sent` would keep reading 1.
  // Bounces/complaints still suppress it (account.ts:112-116).
  // F517: its key is that Monday's, and the sending service takes a key once a day, so a second try, or two runs at once, is
  // never a second email. It is noted as sent once it went, or when it can never go; until then the next run tries again.
  const result: import('./account.ts').SendResult = {};
  const ok = await sendEmail(to, '[Studio OS] Your week in one glance', html, undefined, { critical: true, result, key: `weekly-${ownSite || 'studio'}-${monday}` });
  const came = ok ? 'sent' : (await import('../lib/reminder_once.ts')).whatCame(result);
  const noted = came !== 'sent' && came !== 'nobody' ? false
    : (await svc('presence_ops_state?id=eq.1', { method: 'PATCH', body: JSON.stringify({ last_digest_at: new Date(nowMs).toISOString() }) })).ok;
  // a failed weekly send IS tick-worthy (failures>0 → sweepIssues flags it), and so is a note that didn't save
  return came === 'sent' ? { sent: 1, ...(noted ? {} : { failures: 1 }) } : { sent: 0, failures: 1 };
}

// ── P3-CRO: the day-7 free-review follow-up (OWNER-GATED outbound) ────────────
// A free-score lead who left an email gets the report and then silence. This
// sends ONE calm second touch, 7–21 days later, referencing their actual score.
// HARD GATE: NURTURE_DRIP=1 must be set by the owner (automated outbound in the
// owner's name is never activated by a deploy). Send-once via nurture_sent_at
// (0092); suppression list respected (marketing — no critical flag); a pre-0092
// environment errors on the select and no-ops cleanly.
export async function runProspectNurture(limit = 10): Promise<{ sent: number; skipped_off?: boolean }> {
  if (Deno.env.get('NURTURE_DRIP') !== '1') return { sent: 0, skipped_off: true };
  const from = new Date(Date.now() - 21 * 86400_000).toISOString();  // not stale
  const to = new Date(Date.now() - 7 * 86400_000).toISOString();     // aged a week
  // tool != local_visibility: those leads took the six-question quiz, not the
  // site review this email talks about (they already got their results).
  const q = await svc(`audit_leads?client_email=not.is.null&nurture_sent_at=is.null&status=eq.new&tool=neq.local_visibility&created_at=gte.${encodeURIComponent(from)}&created_at=lte.${encodeURIComponent(to)}&select=id,client_email,business_name,url,score&order=created_at.asc&limit=${limit}`);
  if (!q.ok) return { sent: 0 };
  let sent = 0;
  for (const lead of (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; client_email: string; business_name?: string; url?: string; score?: number }>) {
    const scoreLine = typeof lead.score === 'number'
      ? `it scored <strong>${lead.score}/100</strong> at the time`
      : 'we sent you the findings at the time';
    // Clean URLs: the site moved to Squarespace (the .html addresses only work
    // through redirects now). The business name is visitor input, so escape it.
    const bizName = lead.business_name ? String(lead.business_name).replace(/[<>&"]/g, '').slice(0, 120) : '';
    const html = `<p>Hi${bizName ? ' — this is about ' + bizName : ''},</p>
<p>About a week ago you ran the free site review on <strong>${(lead.url || 'your website').replace(/[<>&"]/g, '')}</strong> — ${scoreLine}.</p>
<p>If you've made changes since, it's worth <a href="https://davisdigitalstudio.com/audit">running it again</a> to see the score move. And if any of the findings felt hard to act on, I'm happy to talk them through — a short call, no charge, no pitch.</p>
<p><a href="https://calendly.com/eric-davisdigitalstudio/30min">Book a free call</a></p>
<p>— Eric<br>Davis Digital Studio</p>`;
    const ok = await sendEmail(lead.client_email, 'Your website review, a week later', html);
    // Stamp regardless of send outcome (a suppressed/bounced address must not
    // be retried every tick — that's the whole point of the suppression list).
    await svc(`audit_leads?id=eq.${lead.id}`, { method: 'PATCH', body: JSON.stringify({ nurture_sent_at: new Date().toISOString() }) }).catch(() => {});
    if (ok) sent++;
  }
  return { sent };
}

// ── Phase INF (CP-8): the domain watch — RDAP expiry + registrar, daily ──────
/** Pure: the notice period for one rung of one domain's expiry. The domain and
 *  its expiry date are in it, so each rung is said once per expiry, two domains
 *  never share a reminder, and a renewal (a new date) starts the ladder again. */
export const domainExpiryPeriod = (domain: string, expiresAt: string, rung: string) => `exp:${domain}:${String(expiresAt).slice(0, 10)}:${rung}`;

// The daily domain watch (Nov 2026 review, items 132, 133 and 134). For each site
// with its own domain, once a day:
//   · the registration record, asked under the REGISTERED name ("www." dropped),
//     with whether the lookup worked, so the Domains page can say when it didn't;
//   · the expiry ladder: 30, 15, 7 and 1 day before and once after, each said once,
//     to the client and, every time, to the studio that looks after them;
//   · the padlock: when the records are right but no padlock is on, ask Netlify for
//     it again (it used to be asked once, before the client had set anything up),
//     and keep when that started; keep its end date. Home asks the studio when it
//     has been stuck a day or ends within 14 days (agency/needs_you.ts).
//   · builder item 553: each domain that forwards to the site, with the same ladder and
//     whether the padlock covers it; and when a padlock waits, the record that keeps it
//     off, read from the domain (lib/caa.ts), so Home can say who to ask.
/** The site fields one domain check reads. `forward_checks` is yesterday's look at the forwards
 *  (migration 0355), so a forward's padlock clock keeps running from one day to the next. */
export interface DomainCheckSite { id: string; client_id: string; custom_domain: string; netlify_site_id?: string | null; edition?: string | null; cert_pending_since?: string | null; forward_checks?: unknown; studio_only?: boolean }   // studio_only: builder item 945 (lib/watched_address.ts)

/** One domain's whole daily check, also run on demand by the Domains page's
 *  "Check now" (item 162): the registration record, the padlock, what the domain
 *  shows, then the expiry ladder. Says whether a reminder went out and whether the
 *  padlock was asked for again. */
export async function checkOneDomain(site: DomainCheckSite, nowIso = new Date().toISOString()): Promise<{ warned: boolean; reasked: boolean; lookup: string }> {
  const out = { warned: false, reasked: false, lookup: 'failed' };
  const look = await rdapLookupDetailed(site.custom_domain);
  out.lookup = look.status;
  const info = look.status === 'ok' ? look.info : null;
  // builder item 947: the company that hosts a watched website renews its padlock. When it ends is read off the website itself
  // for Home, Domains and Health; a day it can't be read nothing is said, and nobody is emailed about it
  const theirs = site.edition === 'monitor' ? await import('../lib/padlock_end.ts').then((m) => m.padlockEnd(site.custom_domain)).catch(() => null) : undefined;
  // the padlock, for a site we host
  let padlock: ReturnType<typeof padlockAfterCheck> | null = null;
  let truth: Awaited<ReturnType<typeof domainTruth>> | null = null;
  // builder item 553: null when the host's list of names couldn't be read, so yesterday's look stays
  let forwards: Awaited<ReturnType<typeof watchForwards>> | null = null;
  let blockedBy: string | null = null;
  if (site.netlify_site_id && site.edition !== 'monitor') {
    // builder item 553: the host is asked once for the site (its extra names) and once for its
    // padlock, and both checks below use those answers. One it couldn't give is asked again there.
    const [nfs, sslNow] = await Promise.all([getSite(site.netlify_site_id).catch(() => null), sslStatus(site.netlify_site_id).catch(() => null)]);
    const pre: DomainRead = { ...(nfs ? { nf: nfs } : {}), ...(sslNow ? { ssl: sslNow } : {}) };
    const h0 = await domainHealth({ id: site.id, custom_domain: site.custom_domain, netlify_site_id: site.netlify_site_id }, pre).catch(() => null);
    // item 134 (review findings 3 and 5): what the domain really shows, and both names. Builder
    // item 465: each name's own page is compared, the "www." twin's too, so a domain behind a
    // proxy (its records are the proxy's addresses) passes when it shows our latest page
    truth = await domainTruth({ id: site.id, custom_domain: site.custom_domain, netlify_site_id: site.netlify_site_id }, look.status === 'ok' ? look.name : null, pre).catch(() => null);
    // …and its padlock is watched as any domain's whose records are right (item 465)
    const h = h0 && truth ? healthReached(h0, truth.names) : h0;
    // builder item 677 (F260): a look-up that failed can't say the records went wrong either, so the padlock keeps its first day
    const unsure = !!h && h.health === 'dns_pending' && !!truth && truth.names.some((n) => n.unsure && !n.points);
    if (h && h.ssl && h.ssl.state !== 'unknown' && !unsure) {
      padlock = padlockAfterCheck(h, site.cert_pending_since ?? null, nowIso);
      if (padlock.reask) { await provisionSsl(site.netlify_site_id).catch(() => null); out.reasked = true; }
    }
    // item 164 (review domains finding 13): the first day every check passes, "your website is live"
    if (truth && truth.all_ok) await domainEmails().then((m) => m.announceLiveOnce({ id: site.id, client_id: site.client_id }, site.custom_domain, nowIso)).catch(() => {});   // the rest of the look goes on without it; tomorrow's says it
    const caa = caaMemo();   // one check asks each name's record once
    if (nfs && nfs.ok && nfs.site) {
      // round eight, review 06 #3: a site connected while its hosting name couldn't be held asks again, once a day
      await import('../lib/hosting_name.ts').then((m) => m.claimHostingNameLater(site, nfs.site!.default_domain || null)).catch(() => '');
      forwards = await watchForwards(site, nfs.site, sslNow, nowIso, caa).catch(() => null);
      // a forward that points here with no padlock: the padlock is asked for again, once a day
      if (forwards && forwards.checks.some((f) => f.padlock === 'waiting') && !out.reasked) { await provisionSsl(site.netlify_site_id).catch(() => null); out.reasked = true; }
    }
    // a padlock that waits: the record that keeps it off, on the main names first, then on a
    // forward's (the host asks for one padlock that covers every name on the site)
    if (padlock && padlock.cert_pending_since) blockedBy = await padlockBlockedBy(site.custom_domain, look, caa).catch(() => null) || (forwards ? forwards.checks.find((f) => f.blocked_by)?.blocked_by || null : null);
  }
  await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({
    domain_checked_at: nowIso,
    ...lookupPatch(look),   // the lookup's status, and on success the registrar, expiry, registered name, lock, DNS company, status words, registration date
    ...(padlock ? { cert_state: padlock.cert_state, cert_expires_at: padlock.cert_expires_at, cert_pending_since: padlock.cert_pending_since, cert_checked_at: nowIso, cert_blocked_by: blockedBy } : theirs !== undefined ? { cert_expires_at: theirs, cert_checked_at: nowIso } : {}),
    // the list is what this look found, also when a name couldn't be looked up (its line is `unsure`): one kept from the last
    // look read "points here" on the day a domain broke, under "Checked just now." (builder item 677, F260)
    ...(truth ? { domain_serving: truth.serving, domain_checks: truth.checklist, domain_serving_checked_at: nowIso } : {}),
    ...(forwards ? { forward_checks: forwards.checks } : {}),   // builder item 553 (0355)
  }) });
  // Nov 12 review, finding 13: an approved plan whose records now answer is finished (it reads the
  // records only when the site has such a plan)
  await clearFoundPlans(site.id, bareDomain(site.custom_domain), nowIso).catch(() => []);
  // item 163 (review domains finding 14): the email records saved when the domain was attached
  // (or on the first check after) are compared each day; vanished ones are told once, with the
  // old values to put back
  await watchDomainMail(site, look.status === 'ok' ? look.name : null, look.status === 'ok' ? whereToGo(look.info.registrar, look.facts.dns_host).records_at?.company || null : null, nowIso).catch(() => null);
  if (info && await remindExpiry(site, info, nowIso)) out.warned = true;
  // builder item 553: each forward on the same ladder, said as a domain that sends visitors on. One
  // registered under the main domain's own name (shop.bistro.com) is the main domain's reminder.
  for (const f of forwards ? forwards.checks : []) {
    const reg = forwards!.registered.get(f.domain);
    if (f.lookup !== 'ok' || !f.expires_at || (reg && look.status === 'ok' && reg === look.name)) continue;
    if (await remindExpiry({ ...site, custom_domain: f.domain }, { expires_at: f.expires_at, registrar: f.registrar }, nowIso, site.custom_domain).catch(() => false)) out.warned = true;
  }
  return out;
}

/** Builder item 945: the studio's copy, for an address that is on the customer's record alone: nobody told them they'd be emailed about it. */
const onlyYou = (siteId: string) => `Your client hasn’t been emailed: their website’s address is only on their record. To have them reminded too, open <a href="${appBase()}/domains.html?domain=${siteId}">the domain on Domains</a> and press Remind them too.`;
/** One domain's place on the renewal ladder (item 133): the bell, the client, the studio's copy and,
 *  near the end, the platform. Builder item 553: a domain that forwards to the site (`forwardsTo`
 *  names the site's own domain) is said as one that sends visitors on, and the platform isn't told,
 *  since its lapse stops old links, not the website. Says whether a reminder went out. */
async function remindExpiry(site: DomainCheckSite, info: RdapInfo, nowIso: string, forwardsTo: string | null = null): Promise<boolean> {
  const near = daysUntil(info.expires_at, nowIso);
  if (!info.expires_at || near === null || near > 30) return false;
  // builder item 860: days left as Domains counts them, on the studio's own calendar. Whole 24 hours were counted, so at 4:30 PM
  // on Dec 19 a domain that ends on Dec 21 "expires tomorrow". Once its moment has passed it has expired, that same day too
  const studioSite = await studioSiteFor(site.id);
  const days = daysLeft(info.expires_at, nowIso, studioSite ? await studioZone(studioSite).catch(() => '') : '') ?? near;
  const rung = expiryRung(days);
  if (!rung) return false;
  if (site.studio_only && !studioSite) return false;   // builder item 945: nobody to tell, or it couldn't be read who: the rung isn't marked as said
  const words = forwardsTo ? forwardExpiryWords(site.custom_domain, forwardsTo, days, info.registrar) : expiryWords(site.custom_domain, days, info.registrar);
  // builder item 945: one only the studio is told of is kept under its own key, so once the owner asks for the client to be
  // reminded too they get the one that is due, and the Domains page's history says who had which
  const said = site.studio_only ? `studio:${rung}` : rung;
  const period = domainExpiryPeriod(site.custom_domain, info.expires_at, said);
  // sales item 475: who hears of it is read before it is marked as said. A record that couldn't be read passed for one with no email:
  // the client missed that warning, and the studio's copy said they have none. The look is due again at once instead
  const reach = site.studio_only ? null : await clientReach(site.client_id);
  if (reach?.unread || (!studioSite && (await studioOf(site.id)).unread)) { await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_checked_at: new Date(Date.parse(nowIso) - 25 * 3600_000).toISOString() }) }).catch(() => null); return false; }
  const fresh = await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'domain_expiry', period: domainExpiryPeriod(site.custom_domain, info.expires_at, said), headline: words.headline, body: words.body });
  if (!fresh) return false;
  // the rung before is answered by this one: one current reminder per domain on the bell
  await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(site.client_id)}&kind=eq.domain_expiry&status=eq.active&period=like.${encodeURIComponent(`exp:${site.custom_domain}:%`)}&period=neq.${encodeURIComponent(period)}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null);
  // …and so is a reminder from before the ladder, keyed by month (YYYY-MM)
  if (!forwardsTo) await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(site.client_id)}&kind=eq.domain_expiry&status=eq.active&period=not.like.${encodeURIComponent('exp:%')}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null);
  const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const sendsOn = forwardsTo ? `, which sends visitors on to <strong>${esc(forwardsTo)}</strong>,` : '';
  const html = `<p><strong>${esc(site.custom_domain)}</strong>${sendsOn} ${esc(words.when)}${info.registrar ? ` at <strong>${esc(info.registrar)}</strong>` : ''}.</p><p>${esc(words.after)}</p>`;
  // item 268: the client's address from wherever their record keeps it
  const clientEmail = reach?.email || '';
  if (clientEmail) {
    const brand = await loadEmailBrand(site.id);   // BR-1: the customer's domain notice, on their brand
    // Sales item 74: a lapsing domain takes the website down, so the warning always arrives (critical)
    await sendEmail(clientEmail, `Your domain ${site.custom_domain} ${words.when}`, html, brand, { critical: true }).catch(() => false);
  }
  // the studio that looks after this client gets a copy of every rung (it used to be told only inside 7 days, and only the platform)
  // item 267: the studio through its service link, else its list of sites (a site made with "+ New site" has no link yet)
  if (studioSite && await studioWantsEmail(String(studioSite), site.id)) await emailOperator(String(studioSite), `${site.custom_domain} ${words.when}`, `${html}<p>${clientEmail ? 'Your client has been sent the same reminder.' : site.studio_only ? onlyYou(site.id) : 'Your client has no email on their record, so they haven’t been told.'}</p>`, 'domain-expiry');
  if (!forwardsTo && !site.studio_only && (rung === '7' || rung === '1' || rung === 'expired')) {
    // OPERATIONAL, to the platform operator (critical:true — an opt-out must not silence it; a bounce/complaint still does).
    const ops = Deno.env.get('OPS_ALERT_EMAIL') || '';
    if (ops) sendEmail(ops, `[Studio OS ops] Domain ${words.when}: ${site.custom_domain}`, `<p>Customer domain ${esc(site.custom_domain)} ${esc(words.when)}. They have been notified.</p>`, undefined, { critical: true }).catch(() => {});
  }
  return true;
}

type SslNow = Awaited<ReturnType<typeof sslStatus>>;
/** Builder item 553: each domain that forwards to the site (the host's extra names, item 174): its
 *  registration record, whether it points here, and whether the site's padlock covers it, with the
 *  record that keeps it off when one does. At most FORWARDS_PER_ROUND of them a site a day. A
 *  lookup that fails keeps yesterday's dates, as the main domain's does (lookupPatch). */
async function watchForwards(site: DomainCheckSite, nfSite: NetlifySiteInfo, ssl: SslNow | null, nowIso: string, caa: CaaLookup): Promise<{ checks: ForwardCheck[]; registered: Map<string, string> }> {
  // builder item 747: past FORWARDS_PER_ROUND, the window moves along a day at a time
  const names = (await domainEmails()).forwardsOf(nfSite.domain_aliases || [], site.custom_domain);
  const groups = forwardGroups(names, FORWARDS_PER_ROUND, Math.floor(Date.parse(nowIso) / 86_400_000) * FORWARDS_PER_ROUND);
  const registered = new Map<string, string>();
  if (!groups.length) return { checks: [], registered };
  const target = nfSite.default_domain.toLowerCase();
  const ours = await netlifyAddresses(target);
  const before = new Map(forwardChecksOf(site.forward_checks).map((f) => [f.domain, f]));
  const certOn = certIsOn(ssl ? ssl.state : null);
  const certNames = ssl && Array.isArray(ssl.domains) ? ssl.domains : [];
  const checks: ForwardCheck[] = [];
  for (const g of groups) {
    const [look, seen] = await Promise.all([rdapLookupDetailed(g.domain), Promise.all(g.names.map((n) => lookupName(n)))]);
    if (look.status === 'ok') registered.set(g.domain, look.name);
    const pointing = g.names.filter((n, i) => nameCheckFrom(n, target, seen[i].cnames, seen[i].aRecords, ours).points);
    const prev = before.get(g.domain) || null;
    // builder item 677 (F260): a look-up that failed can't say it stopped pointing here, so yesterday's look stays, as its dates do
    const kept = !pointing.length && (ours.short || seen.some((s) => s.failed)) ? prev : null;
    const pad = kept || forwardPadlock({ pointing, certOn, certNames, prevSince: prev ? prev.pending_since : null, nowIso });
    let blocked: string | null = kept ? kept.blocked_by : null;
    if (pad.padlock === 'waiting') for (const n of pointing) { const b = await caaBlock(n, caa); if (b) { blocked = caaWords(b, recordsCompany(look)); break; } }
    checks.push({
      domain: g.domain, names: g.names, lookup: look.status,
      expires_at: look.status === 'ok' ? look.info.expires_at : prev ? prev.expires_at : null,
      registrar: look.status === 'ok' ? look.info.registrar : prev ? prev.registrar : '',
      padlock: pad.padlock, pending_since: pad.pending_since, blocked_by: blocked, checked_at: nowIso,
    });
  }
  // item 747: the forwards not watched today keep their last check, so the Domains page lists them all
  const today = new Set(checks.map((c) => c.domain));
  for (const g of forwardGroups(names, Infinity)) { const prev = before.get(g.domain); if (!today.has(g.domain) && prev) checks.push(prev); }
  checks.sort((a, b) => a.domain.localeCompare(b.domain));
  return { checks, registered };
}

/** The company that keeps a domain's records, from its registration lookup, for "Ask …". */
function recordsCompany(look: RdapResult): string | null {
  return look.status === 'ok' ? whereToGo(look.info.registrar, look.facts.dns_host).records_at?.company || null : null;
}

/** Builder item 553: the record that keeps the main domain's padlock off, in words, or null. */
async function padlockBlockedBy(domain: string, look: RdapResult, caa: CaaLookup): Promise<string | null> {
  const names = [...new Set([domain.toLowerCase(), twinName(domain, look.status === 'ok' ? look.name : null)].filter(Boolean) as string[])];
  for (const n of names) { const b = await caaBlock(n, caa); if (b) return caaWords(b, recordsCompany(look)); }
  return null;
}

async function watchDomainMail(site: DomainCheckSite, registered: string | null, recordsAt: string | null, nowIso: string) {
  const bare = registered || (site.custom_domain.startsWith('www.') ? site.custom_domain.slice(4) : site.custom_domain);
  const mx = await dnsRecordsSure(bare, 'MX');
  if (mx === null) return;   // couldn't ask today: never alarm on a blip
  const { readReservedJson, writeReservedJson, RESERVED_NAMES } = await import('../lib/reserved_store.ts');
  const saved = await readReservedJson(site.id, RESERVED_NAMES.domainMail) as DomainMail | null;
  const { mailWatch, tellOwnerAndStudio, domainChangeEmail } = await domainEmails();
  const w = mailWatch(saved && Array.isArray(saved.mx) ? saved : null, bare, mx, nowIso);
  // builder item 363: which email records answer, in one line for the Domains page, kept with them
  const [txt, dm] = await Promise.all([dnsRecords(bare, 'TXT').catch(() => [] as string[]), dnsRecords(`_dmarc.${bare}`, 'TXT').catch(() => [] as string[])]);
  const { mailWords } = await import('../ops/own_domain.ts');
  const words = mailWords(mx, txt, dm).words;
  const keep = w.next || (saved && saved.words !== words ? { ...saved } : null);
  if (keep) await writeReservedJson(site.id, RESERVED_NAMES.domainMail, { ...keep, words }, 'system');
  if (w.alert && saved) await tellOwnerAndStudio({ id: site.id, client_id: site.client_id }, domainChangeEmail('mail_gone', { domain: bare, mx: saved.mx, recordsAt }), 'domain-mail-gone', site.studio_only ? { studioOnly: true, studioNote: 'Your client hasn’t been emailed about this: their website’s address is only on their record.' } : {});
}

// Builder list item 365 (Nov 22 review): the round took ten domains in no set order and stopped
// at the first one that threw, so one bad row could hold up the rest every day. Now the ones
// never checked go first, then the longest since a check; a check that fails is written down
// on its own row (checked today, the lookup "failed", so the Domains page says it didn't work,
// and it waits its turn tomorrow) and the round goes on to the next. Every step after a check's
// save already keeps its own errors, so a break comes before its findings are written.
export async function runDomainWatch(limit = 10): Promise<{ checked: number; warned: number; reasked: number; failed: number }> {
  const nowIso = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 24 * 3600_000).toISOString();
  const trash = await theTrash();   // builder item 750: a website in the Trash isn't looked up and nobody is told about it; when the Trash can't be read, none is this round
  // builder item 945: and one on its own host where the one rule says it is, on its card on Sites or on the customer's record alone
  const due: DomainCheckSite[] = trash ? await (await import('../lib/watched_address.ts')).domainsDue(trash.sites, staleBefore, limit) : [];
  let checked = 0, warned = 0, reasked = 0, failed = 0;
  for (const site of due) {
    try {
      const r = await checkOneDomain(site, nowIso);
      checked++; if (r.warned) warned++; if (r.reasked) reasked++;
    } catch (e) {
      failed++;
      console.error('domain watch: one check failed', site.id, String((e as Error)?.message || e).slice(0, 200));
      await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_checked_at: nowIso, domain_lookup_status: 'failed' }) }).catch(() => null);
    }
  }
  // builder item 363: the studio's own domain too, once a day, with the same reminders
  await import('../ops/own_domain.ts').then((m) => m.runOwnDomainWatch(nowIso)).catch(() => 0);
  return { checked, warned, reasked, failed };
}

// ── Phase CRM (FD-CRM1): the un-replied lead follow-up nudge ──────────────────
// A lead emails the owner once on arrival; if it then sits 'new' for a day,
// nothing tapped them until the weekly digest — too slow for a hot quote. Raise
// a calm notice + email a day after it came, and one last one three days after
// that (sales item 443), for non-spam leads 1–7 days old still marked 'new'. Each
// goes exactly once: its period names the lead and its day (lib/notice.ts).
export async function runLeadFollowups(limit = 20): Promise<{ nudged: number; followups: number; failures?: number }> {
  // Sales item 87 rides this registered step (the runDealTaskReminders idiom), so the
  // quiet-enquiry follow-ups need no new /system/run wiring — same cadence.
  const went: { sent: number; failures?: number } = await runEnquiryFollowups(limit).catch(() => ({ sent: 0, failures: 1 })), followups = went.sent;
  // builder item 449 rides it too: a site whose hour of alerts went past 20 gets its one summary
  await import('../lib/owner_alerts.ts').then((m) => m.runOwnerAlertSummaries()).catch(() => null);
  let nudged = 0, failures = went.failures || 0;   // sales item 532: a list that can't be read is a failure the 15-minute job hears of
  const trash = await theTrash();
  if (!trash) return { nudged, followups, failures: failures + 1 };   // builder item 750
  const nowIso = new Date().toISOString();
  const from = new Date(Date.now() - 7 * 86400_000).toISOString();   // still fresh (<1 week)
  const to = new Date(Date.now() - 24 * 3600_000).toISOString();     // aged at least a day
  // Status and spam are read because the guard below checks both: without them every row failed it, and this nudge never
  // went (sales item 201's follow-up; sales_three_nov23_test.mjs runs it on a database that returns only what is asked
  // for). Newest first, up to `limit` a run, and only the ones owed a nudge: the 20 oldest of every site, nudged or not,
  // once filled all the places (Dec 13 review, 03 #1). A failed read stops the run rather than nudge on a guess.
  const PAGE = 100;
  // Sales item 443: when each of the week's messages was asked about so far, whatever key that reminder had. The
  // second is counted from the first, so without this read nobody is asked. Sales item 532: one whose email is still to
  // go (`owed`) was not asked about yet.
  const told = new Map<string, string[]>(), owed = new Set<string>();
  const sent = await readAll<{ period?: string; created_at?: string }>(`presence_plan_notices?kind=eq.lead_followup&period=like.${encodeURIComponent('lead:')}*&created_at=gte.${encodeURIComponent(from)}&select=period,created_at`, { order: 'created_at.desc', what: 'the reminders sent' }).catch(() => null);
  if (!sent) return { nudged, followups, failures: failures + 1 };
  for (const n of sent.rows) { const id = leadIdOfNoticePeriod(n.period); if (id && String(n.period).endsWith(LEAD_AGAIN)) owed.add(id); else if (id) told.set(id, [...(told.get(id) || []), String(n.created_at || '')]); }
  for (let page = 0; page < 10 && nudged < limit; page++) {
    const q = await svc(`presence_form_submissions?status=eq.new&spam=is.false&created_at=gte.${encodeURIComponent(from)}&created_at=lte.${encodeURIComponent(to)}&select=id,site_id,form_kind,name,email,status,spam,created_at&order=created_at.desc&limit=${PAGE}&offset=${page * PAGE}`).catch(() => null);
    if (!q || !q.ok || !Array.isArray(q.json)) { failures++; break; }
    const leads = q.json as Array<{ id: string; site_id: string; form_kind: string; name?: string; email?: string; status?: string; spam?: boolean; created_at: string }>;
    if (!leads.length) break;
    for (const lead of leads) {
      if (nudged >= limit) break;
      const step = leadFollowupStep(lead, told.get(lead.id) || [], nowIso);   // pure: the first, the last, or none (defends the SQL window)
      if (!step) continue;
      if (trash.sites.has(String(lead.site_id))) continue;             // builder item 750
      const came = await import('../lib/lead_reminder.ts').then((m) => m.remindOfMessage(lead, step, owed.has(lead.id), nowIso)).catch(() => 'again' as const);
      if (came !== 'taken') nudged++;
      if (came === 'again') failures++;   // its email surely didn't go: the next run tries again
    }
    if (leads.length < PAGE) break;
  }
  return { nudged, followups, ...(failures ? { failures } : {}) };
}

// ── QUIET ENQUIRIES: two follow-ups in the owner's words (sales item 87) ──────
// File 01 finding 6. Behind the site's "Follow up quiet enquiries" switch (0175),
// off until the owner turns it on. The pure rules live in lib/follow_ups.ts: which
// one is due (followupStepDue) and what stops the series (followupStopReason). Sent
// in the business's name with its own reply address (the auto-reply's rule, item 72);
// NOT critical, so it carries the unsubscribe header and link, and an unsubscribe
// stops it. Send-once: the ledger row `enqfollow:<enquiry>:<n>` (a silent
// lead_followup notice) is written before the email, so no tick can send it twice.
const DAY_MS = 86_400_000;
/** What each enquiry already got, from the ledger: { <id>: { 1?: at, 2?: at } }. Sales item 532: a first one that never
 *  reached them (a refused address, an unsubscribe) counts as both, so no second goes to the same address. */
async function followupsSent(ids: string[]): Promise<Map<string, { 1?: string; 2?: string }> | null> {
  const out = new Map<string, { 1?: string; 2?: string }>();
  if (!ids.length) return out;
  // L03 #6: 35 at a time (a page of candidates no longer fits one address), and a read that fails is
  // null, never "nothing sent yet"
  const found: Array<{ period: string; created_at?: string; headline?: string }> = [];
  for (let i = 0; i < ids.length; i += 35) {   // PR 696 review: 35 ids keep the address under ~4 KB (100 made ~11 KB, past the ~8 KB limit ops/scheduler.ts notes)
    const part = ids.slice(i, i + 35);
    const periods = part.flatMap((id) => [`"enqfollow:${id}:1"`, `"enqfollow:${id}:2"`]).join(',');
    const r = await svc(`presence_plan_notices?kind=eq.lead_followup&period=in.(${periods})&select=period,created_at,headline&limit=${part.length * 2}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return null;
    found.push(...(r.json as typeof found));
  }
  if (!found.length) return out;
  const { claimSays } = await import('../lib/goes_by_itself.ts');
  for (const row of found) {
    const m = /^enqfollow:([0-9a-f-]{36}):([12])$/.exec(row.period || '');
    if (!m) continue;
    const cur = out.get(m[1]) || {};
    cur[m[2] === '1' ? 1 : 2] = String(row.created_at || new Date().toISOString());
    if (claimSays(row.headline) === 'missed') cur[2] ||= cur[1];
    out.set(m[1], cur);
  }
  return out;
}
/** The enquiry keeps its own list of the follow-ups that went (fields.__followups),
 *  so the Inbox can show "Follow-up 1 sent". The ledger above is what gates a send. */
async function noteFollowupOnEnquiry(siteId: string, id: string, step: 1 | 2, at: string): Promise<void> {
  try {
    const cur = await svc(`presence_form_submissions?id=eq.${id}&site_id=eq.${siteId}&select=fields&limit=1`);
    const fields = (Array.isArray(cur.json) && cur.json[0]?.fields && typeof cur.json[0].fields === 'object') ? cur.json[0].fields : {};
    const list = Array.isArray(fields.__followups) ? fields.__followups.filter((x: any) => x && x.n !== step) : [];
    await svc(`presence_form_submissions?id=eq.${id}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ fields: { ...fields, __followups: list.concat([{ n: step, at }]) } }) });
  } catch { /* the ledger already holds it */ }
}
export async function runEnquiryFollowups(limit = 20): Promise<{ sent: number; failures?: number }> {
  const now = Date.now();
  // the widest window any site can ask for: a second follow-up on day 30, for a week
  const from = new Date(now - 37 * DAY_MS).toISOString();
  const to = new Date(now - 1 * DAY_MS).toISOString();
  // Dec 13 2026 review, L03 #6: only the sites that turned the switch on, a page at a time. It read the
  // newest 200 enquiries across every site, switch on or off, so past 200 in 37 days the older ones were
  // never read, and the second follow-up (day 30) was the first to be missed. A failed read sends nothing.
  const on = await svc(`presence_settings?enquiry_followups=is.true&select=site_id&limit=1000`).catch(() => null);
  const nothing = (unread: boolean) => ({ sent: 0, ...(unread ? { failures: 1 } : {}) });   // sales item 457: a list that can't be read is said
  if (!on || !on.ok || !Array.isArray(on.json)) return nothing(listUnread(on));
  const trash = await theTrash();
  if (!trash) return nothing(true);   // builder item 750
  const siteIds = [...new Set((on.json as Array<{ site_id?: string }>).map((r) => String(r.site_id || '')).filter((id) => /^[0-9a-f-]{36}$/i.test(id) && !trash.sites.has(id)))];
  if (!siteIds.length) return { sent: 0 };
  const cache = new Map<string, AutomationSettings>();
  type Sub = { id: string; site_id: string; form_kind?: string; name?: string; email?: string; phone?: string; message?: string; source_page?: string; status?: string; spam?: boolean; created_at: string; fields?: any };
  const candidates: Array<{ sub: Sub; cfg: FollowupSettings }> = [];
  for (let i = 0; i < siteIds.length; i += 100) {
    const chunk = siteIds.slice(i, i + 100).join(',');
    for (let page = 0; page < 5; page++) {
      const q = await svc(`presence_form_submissions?site_id=in.(${chunk})&spam=is.false&status=in.(new,read,replied)&created_at=gte.${encodeURIComponent(from)}&created_at=lte.${encodeURIComponent(to)}&select=id,site_id,form_kind,name,email,phone,message,source_page,status,spam,created_at,fields&order=created_at.desc&limit=200&offset=${page * 200}`).catch(() => null);
      if (!q || !q.ok || !Array.isArray(q.json)) return nothing(listUnread(q));
      for (const sub of q.json as Sub[]) {
        if (!sub.email) continue;
        const cfg = followupSettingsOf(await automationSettingsFor(sub.site_id, cache));
        if (cfg.on) candidates.push({ sub, cfg });
      }
      if (q.json.length < 200) break;
    }
  }
  if (!candidates.length) return { sent: 0 };
  const sentMap = await followupsSent(candidates.map((c) => c.sub.id));
  if (!sentMap) return nothing(true);
  const due = candidates.flatMap(({ sub, cfg }) => {
    const step = followupStepDue(sub, now, cfg, sentMap.get(sub.id) || {});
    const off = !!(sub.fields && typeof sub.fields === 'object' && sub.fields.__followups_off === true);
    return step && !followupStopReason(sub, { off, answered: followupAnswered(sub, sub.fields), noted: followupNoted(sub.fields), draft: sentFromDraft(sub.source_page) }) ? [{ sub, cfg, step }] : [];
  });
  if (!due.length) return { sent: 0 };
  // Sales item 417: have they answered since, or are they somebody's customer by now? Asked of every record of theirs, not only the
  // address on the enquiry (lib/who_wrote.ts); and a refused email is no follow-up sent (lib/goes_by_itself.ts)
  const stillQuiet = (await import('../lib/who_wrote.ts')).stillQuiet(due.map((d) => d.sub));
  const { settleClaim } = await import('../lib/goes_by_itself.ts');
  // sales item 480: and nobody here is followed up on their own test of the form
  const { ownAddresses } = await import('../lib/own_addresses.ts'), own = new Map<string, Promise<Set<string> | null>>();
  const siteClient = new Map<string, string>();
  let sent = 0, tried = 0, failures = 0, held = false;
  for (const { sub, cfg, step } of due) {
    if (tried >= limit) break;
    if (!own.has(sub.site_id)) own.set(sub.site_id, ownAddresses(sub.site_id).catch((e) => { console.error(`[follow-ups] the website's own addresses couldn't be read, so none goes: ${String(e?.message || e)}`); return null; }));
    const mine = await own.get(sub.site_id)!;
    if (!mine) { held = true; continue; }
    if (mine.has(String(sub.email).trim().toLowerCase())) continue;
    const quiet = await stillQuiet(sub);
    if (quiet === 'wait') held = true;
    if (quiet !== 'go') continue;
    if (!siteClient.has(sub.site_id)) siteClient.set(sub.site_id, String((await svc(`presence_sites?id=eq.${sub.site_id}&select=client_id&limit=1`)).json?.[0]?.client_id || ''));
    const clientId = siteClient.get(sub.site_id) || '';
    if (!clientId) continue;
    const brand = await loadEmailBrand(sub.site_id);
    if (brand.unread) { held = true; continue; }   // sales item 479: read before its once-only mark is written, and never sent in our name
    const who = String(sub.name || sub.email || 'Someone').slice(0, 80);
    const fresh = await raiseNotice({ siteId: sub.site_id, clientId, kind: 'lead_followup', period: `enqfollow:${sub.id}:${step}`, status: 'dismissed',
      headline: `Follow-up ${step} sent — ${who}`, body: step === 1 ? 'Their enquiry went quiet, so the first follow-up went out in your words.' : 'The second and last follow-up went out. Nothing more goes on its own.' });
    if (!fresh) continue;   // this one already went: never twice
    tried++;
    let ok = false;
    const result: import('./account.ts').SendResult = {};
    try {
      // Sales item 142 (Nov 22 2026 review): the person becomes a contact BEFORE the follow-up
      // goes, the way a hand-written reply does, and the email answers to the Inbox (siteId,
      // sendEmail's default), so "yes, call me" lands on the enquiry, stops the series and
      // moves the row to needs reply. It used to answer to the owner's own mailbox, where the
      // stop check could never see it.
      await ensureLeadContact(sub.site_id, String(sub.email), String(sub.name || ''), String(sub.phone || '')).catch(() => {});
      const mail = followupEmail(step, { name: sub.name, business: brand.name, words: cfg.words[step - 1], message: ownWords(sub.message, sub.fields) });
      // a follow-up is an ask, not a receipt: not critical, so it carries the unsubscribe and an unsubscribe stops it
      ok = await sendEmail(String(sub.email), mail.subject, mail.html, brand, { asBusiness: true, siteId: sub.site_id, result, key: `enqfollow-${sub.id}-${step}` });
    } catch { /* it never got as far as the email service */ }
    const came = await settleClaim({ siteId: sub.site_id, clientId, kind: 'lead_followup', period: `enqfollow:${sub.id}:${step}`, failed: `lead:${sub.id}:followup${step}failed`, name: `Follow-up ${step}`, about: who, it: 'Our follow-up email to them', where: 'on the enquiry' }, ok, result);
    if (came === 'sent') { sent++; await noteFollowupOnEnquiry(sub.site_id, sub.id, step, new Date().toISOString()); }
    else if (came === 'again') failures++;
  }
  if (held) failures++;   // who wrote, or whose name it goes in, couldn't be read: nothing went, and the 15-minute job hears of it
  return { sent, ...(failures ? { failures } : {}) };
}

// ── Three switches, not a workflow builder (benchmark 2026-10, item 6) ───────
// The automations below read ONE row: presence_settings on the deal's (agency)
// site — migration 0134 adds the columns, every one DEFAULT OFF. A database
// without the columns (deploy ahead of the apply pack) answers 400 to the
// select; that reads as "every switch off", which is exactly the default, so
// nothing fires that the owner never turned on. Per-site, cached per sweep.
export interface AutomationSettings {
  auto_ack_enquiries: boolean;
  invoice_reminders: boolean;
  invoice_remind_after_days: number;   // the +N leg after the due date (−7 and the due day are fixed)
  deal_nudges: boolean;
  deal_nudge_days: number;             // quiet for this many days → one nudge a week
  review_requests: boolean;            // list item 29 (migration 0137): ask a project's client for a review
  review_request_after_days: number;   // this many days after the project is marked complete
  // sales item 87 (migration 0175): the recipes — see lib/follow_ups.ts
  auto_ack_message: string;            // the owner's own words for the acknowledgement ('' = ENQUIRY_ACK_SENTENCE)
  enquiry_followups: boolean;          // two follow-ups to a quiet enquiry
  enquiry_followup_1_days: number;
  enquiry_followup_2_days: number;
  enquiry_followup_1_message: string;  // '' = FOLLOWUP_WORDS[0]
  enquiry_followup_2_message: string;
  invoice_overdue_repeat: boolean;     // a second reminder a week after the overdue one
  quote_expiry_reminders: boolean;     // one note a week before a proposal or estimate runs out
  invoice_reminder_words: ReminderWords;   // sales item 239 (migration 0451): the owner's own words for each of the four reminders ('' = ours)
}
/** Sales item 239: the owner's own words for each invoice reminder, by its leg; '' keeps ours. */
export interface ReminderWords { before: string; due: string; after: string; again: string }
export const REMINDER_WORDS_NONE: ReminderWords = { before: '', due: '', after: '', again: '' };
export const AUTOMATION_DEFAULTS: AutomationSettings = { auto_ack_enquiries: false, invoice_reminders: false, invoice_remind_after_days: 2, deal_nudges: false, deal_nudge_days: 3, review_requests: false, review_request_after_days: 3,
  auto_ack_message: '', enquiry_followups: false, enquiry_followup_1_days: FOLLOWUP_DEFAULT_DAYS[0], enquiry_followup_2_days: FOLLOWUP_DEFAULT_DAYS[1], enquiry_followup_1_message: '', enquiry_followup_2_message: '', invoice_overdue_repeat: false, quote_expiry_reminders: false, invoice_reminder_words: REMINDER_WORDS_NONE };
export const AUTOMATION_COLS_0134 = 'auto_ack_enquiries,invoice_reminders,invoice_remind_after_days,deal_nudges,deal_nudge_days';
export const AUTOMATION_COLS = AUTOMATION_COLS_0134 + ',review_requests,review_request_after_days';
export const AUTOMATION_COLS_0175 = AUTOMATION_COLS + ',auto_ack_message,enquiry_followups,enquiry_followup_1_days,enquiry_followup_2_days,enquiry_followup_1_message,enquiry_followup_2_message,invoice_overdue_repeat,quote_expiry_reminders';
/** Sales item 239 (migration 0451): the four reminders' own words. */
export const REMINDER_WORDS_COLS = 'invoice_reminder_before_message,invoice_reminder_due_message,invoice_reminder_after_message,invoice_reminder_again_message';
export const AUTOMATION_COLS_0451 = AUTOMATION_COLS_0175 + ',' + REMINDER_WORDS_COLS;
/** Normalise a settings row (or nothing) into the values. Pure. */
export function automationSettings(row: Record<string, unknown> | null | undefined): AutomationSettings {
  const r = row && typeof row === 'object' ? row : {};
  const days = (v: unknown, d: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 90 ? n : d; };
  const [f1, f2] = followupDays(r.enquiry_followup_1_days, r.enquiry_followup_2_days);
  return {
    auto_ack_enquiries: r.auto_ack_enquiries === true,
    invoice_reminders: r.invoice_reminders === true,
    invoice_remind_after_days: days(r.invoice_remind_after_days, AUTOMATION_DEFAULTS.invoice_remind_after_days),
    deal_nudges: r.deal_nudges === true,
    deal_nudge_days: days(r.deal_nudge_days, AUTOMATION_DEFAULTS.deal_nudge_days),
    review_requests: r.review_requests === true,
    review_request_after_days: days(r.review_request_after_days, AUTOMATION_DEFAULTS.review_request_after_days),
    auto_ack_message: followupWords(r.auto_ack_message),
    enquiry_followups: r.enquiry_followups === true,
    enquiry_followup_1_days: f1,
    enquiry_followup_2_days: f2,
    enquiry_followup_1_message: followupWords(r.enquiry_followup_1_message),
    enquiry_followup_2_message: followupWords(r.enquiry_followup_2_message),
    invoice_overdue_repeat: r.invoice_overdue_repeat === true,
    quote_expiry_reminders: r.quote_expiry_reminders === true,
    invoice_reminder_words: { before: followupWords(r.invoice_reminder_before_message), due: followupWords(r.invoice_reminder_due_message), after: followupWords(r.invoice_reminder_after_message), again: followupWords(r.invoice_reminder_again_message) },
  };
}
/** The follow-up series' settings in lib/follow_ups.ts's shape. Pure. */
export const followupSettingsOf = (a: AutomationSettings): FollowupSettings => ({
  on: a.enquiry_followups, days: [a.enquiry_followup_1_days, a.enquiry_followup_2_days], words: [a.enquiry_followup_1_message, a.enquiry_followup_2_message],
});
export async function automationSettingsFor(siteId: string, cache?: Map<string, AutomationSettings>): Promise<AutomationSettings> {
  if (cache?.has(siteId)) return cache.get(siteId)!;
  let out = AUTOMATION_DEFAULTS;
  try {
    // newest columns first; a database a pack behind answers 400 and the read steps down. One that is busy is asked the same again
    // (sales item 460): the older question leaves the studio's own words out, and the client got the reminder in ours
    const ask = (cols: string) => svc(`presence_settings?site_id=eq.${encodeURIComponent(siteId)}&select=${cols}&limit=1`);
    let r = await ask(AUTOMATION_COLS_0451);   // sales item 239: the reminders' own words
    if (!r.ok && r.status !== 400) r = await ask(AUTOMATION_COLS_0451);
    if (r.status === 400) r = await ask(AUTOMATION_COLS_0175);
    // pre-0137: the review columns aren't there; the other three switches still hold
    if (r.ok) out = automationSettings(Array.isArray(r.json) ? r.json[0] : null);   // a 400 (pre-0134) = all off
  } catch { /* defaults */ }
  cache?.set(siteId, out);
  return out;
}

// ── Invoice reminders: −7 days · the due date · +N days (studio audit, change 10) ─
// Three legs, each sent AT MOST ONCE, on three disjoint windows, so the client
// never hears twice in a day and never more than three times per invoice:
//   before   due−7 ≤ today < due        "coming up"
//   due      due ≤ today < due+N        "due today"
//   after    today ≥ due+N              "still unpaid"  (the operator hears this one)
// An invoice with no due date is treated as due 7 days after it was sent and
// gets no "before" leg (nobody set a date to warn about). Nothing fires on the
// day the invoice was sent. The period `invremind:<id>:<slot>` is the dedupe
// key; the legacy once-ever `invremind:<id>` counts as the after-leg done.
// "Sent" is first_sent_at (sales item 118, migration 0188): the day it first went
// to the client. It used to be the day the row was made, so an invoice made from
// an estimate and sent two weeks later was "still unpaid" the next morning. A row
// from before that column falls back to the day it was made.
// Sales item 87 (the Wix recipe "two reminders a week apart for an overdue invoice"): with
// invoice_overdue_repeat on, a fourth leg `again` goes a week after the after-leg, the last.
export type InvoiceReminderSlot = 'before' | 'due' | 'after' | 'again';
export const INVOICE_REMIND_BEFORE_DAYS = 7;
export const UNDATED_INVOICE_DUE_DAYS = 7;
export const INVOICE_AGAIN_DAYS = 7;
const ymdOf = (x: unknown): string | null => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(x || '')); return m ? m[1] : null; };
const daysFromTo = (a: string, b: string): number => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400_000);
export function invoiceReminderSlot(inv: { due_date?: unknown; created_at?: unknown; first_sent_at?: unknown; status?: unknown; processing_since?: unknown; stripe_url?: unknown }, todayYmd: string, afterDays: number, again = false, tz?: string | null): InvoiceReminderSlot | null {
  if (String(inv.status || 'open') !== 'open' || inv.processing_since || !inv.stripe_url) return null;   // nothing to pay, or already settling
  const sent = dayIn(inv.first_sent_at, tz) || dayIn(inv.created_at, tz);   // the day it went out where the studio is (builder item 735)
  if (!sent || sent >= todayYmd) return null;                       // never on the day it went out
  const n = remindAfter(afterDays);
  const explicitDue = ymdOf(inv.due_date), late = !!explicitDue && sent > explicitDue;
  const d = late ? daysFromTo(sent, todayYmd) : pastDue(inv, sent, todayYmd);   // days past due (negative = before)
  if (late && d < n) return null;                                    // sales item 468: it went out after its date, so the overdue one counts from that day, and nothing goes before it
  if (again && d >= n + INVOICE_AGAIN_DAYS) return 'again';          // the runner sends it only a week after the after-leg went
  if (d >= n) return 'after';
  if (d >= 0) return 'due';
  if (explicitDue && d >= -INVOICE_REMIND_BEFORE_DAYS) return 'before';
  return null;
}
const remindAfter = (days: unknown): number => Math.max(1, Math.trunc(Number(days)) || AUTOMATION_DEFAULTS.invoice_remind_after_days);
const pastDue = (inv: { due_date?: unknown }, sent: string, todayYmd: string): number => daysFromTo(ymdOf(inv.due_date) || new Date(Date.parse(sent + 'T00:00:00Z') + UNDATED_INVOICE_DUE_DAYS * 86400_000).toISOString().slice(0, 10), todayYmd);
/** The reminders that go by the due date and whose time isn't over, whether they went already or not: a date moved later
 *  brings them back, also after the last one. For what the pages say (lib/reminders_go.ts). Pure. */
export function remindersByDate(inv: { due_date?: unknown; created_at?: unknown; first_sent_at?: unknown }, todayYmd: string, afterDays: unknown, tz?: string | null): InvoiceReminderSlot[] {
  const sent = dayIn(inv.first_sent_at, tz) || dayIn(inv.created_at, tz);
  const d = sent && !(sent > (ymdOf(inv.due_date) || sent)) ? pastDue(inv, sent, todayYmd) : Infinity;   // sales item 468: none is left for one that went out after its date
  return [...(d < 0 && ymdOf(inv.due_date) ? ['before' as const] : []), ...(d < remindAfter(afterDays) ? ['due' as const] : [])];
}
export const invoiceReminderPeriod = (invoiceId: string, slot: InvoiceReminderSlot): string => `invremind:${invoiceId}:${slot}`;
/** Sales item 416: the due day's reminder goes after that day when the invoice went out on it, or when reminders came on
 *  late, and it said "is due today". The day in words, "yesterday" or "on December 18"; '' on the due day itself. Pure. */
export function dueWas(dueYmd: string | null, todayYmd: string): string {
  const d = dueYmd ? daysFromTo(dueYmd, todayYmd) : 0;
  return d < 1 ? '' : d === 1 ? 'yesterday' : `on ${new Date(dueYmd + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`;
}
/** Item 87: which leg actually goes today. The again-leg waits until a week after the
 *  after-leg went (`afterAt`, when its ledger row was written); with no after-leg yet,
 *  that one goes first. Every other leg goes as the schedule says. Pure. */
export function legToSend(slot: InvoiceReminderSlot, afterAt: string | null, nowMs: number): InvoiceReminderSlot | null {
  if (slot !== 'again') return slot;
  if (afterAt === null) return 'after';
  const at = Date.parse(afterAt);
  return Number.isFinite(at) && nowMs - at >= INVOICE_AGAIN_DAYS * 86400_000 - 12 * 3600_000 ? 'again' : null;
}
/** An invoice reminder's own key at the email service: its line in the ledger, and whom it goes to (sales item 422). The job and
 *  Remind now take the same line, so whichever tries again, the same reminder never goes twice. Pure. */
export const reminderKey = (period: string, email: string): string => `${period.replace(/:/g, '-')}-${tag(email)}`;
/** Sales item 422: what the line of a reminder by hand says before the email service has taken the email, and when it gave no clear
 *  answer. The press writes the first one before it sends, so one that stopped in the middle is seen for what it is. */
export const BY_HAND_GOING = `${MAYBE}: you sent this reminder by hand, and no answer about it has come back yet.`;
export const BY_HAND_UNSURE = `${MAYBE}: you sent this reminder by hand, and the email service gave no clear answer. Press Remind now again to make sure.`;
/** A press still at work is never this old: the email service has ten seconds to answer. */
const BY_HAND_STOPPED_MS = 2 * 60_000;
/** The line of a reminder by hand on a day with no automatic one. */
export const handReminderPeriod = (invoiceId: string, ymd: string): string => `invremind:${invoiceId}:now:${ymd}`;
/** Which of today's automatic reminders hasn't gone yet, by the invoice's lines in the ledger (`doneAt`: each one's key, and when
 *  it was written). The legacy once-ever key `invremind:<id>` counts as the after-leg done. Pure. */
export function legLeft(id: string, slot: InvoiceReminderSlot | null, doneAt: Map<string, string>, nowMs: number): InvoiceReminderSlot | null {
  const once = `invremind:${id}`, leg = slot && legToSend(slot, doneAt.get(invoiceReminderPeriod(id, 'after')) ?? doneAt.get(once) ?? null, nowMs);
  return !leg || doneAt.has(invoiceReminderPeriod(id, leg)) || (leg === 'after' && doneAt.has(once)) ? null : leg;
}
/** Sales item 425: Remind now at 8:50 and the hourly job at 9:20 both wrote to the client, in the same words. A reminder by hand
 *  stands for the automatic one of that day: it takes that one's own line in the ledger (`leg`), so only one of the two can go, also
 *  in the same second. On a day without one, or with the reminders off, it takes the day's line, which the job looks for too.
 *  `went`: one reached them today, on the studio's own day; `maybe`: nobody can say whether it did (sales item 422). `open`: that
 *  one was by hand, so pressing again tries the same email under its own key (`unsaid`: the
 *  press stopped before it could say so in the deal's history). `nobody`: the overdue one found no email to go to. A
 *  read that fails throws, so nothing is sent on a guess. */
export async function reminderByHand(inv: { id: string; site_id: string; deal_id: string | null; purpose?: unknown; due_date?: unknown; created_at?: unknown; first_sent_at?: unknown; stripe_url?: unknown }, clientId: string, nowMs = Date.now()): Promise<{ today: string; leg: InvoiceReminderSlot | null; period: string; went: boolean; maybe: boolean; open: { period: string; at: string; unsaid: boolean } | null; nobody: boolean; auto: AutomationSettings }> {
  const [tz, auto, told] = await Promise.all([studioZone(inv.site_id), automationSettingsFor(inv.site_id),
    svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=like.${encodeURIComponent(`invremind:${inv.id}*`)}&select=period,body,created_at&order=created_at.desc&limit=1000`)]);
  if (auto === AUTOMATION_DEFAULTS) throw new Error('reminder by hand: the settings read failed');
  const lines = mustRows<{ period: string; body?: string; created_at: string }>(told, 'their reminders'), doneAt = new Map(lines.map((r) => [r.period, r.created_at]));
  const today = localClock(tz, nowMs).ymd, row = { ...inv };
  // a deposit waits for its agreement, and its days count from the signing (sales item 417), as in the job
  const counts = auto.invoice_reminders && (row.purpose !== 'deposit' || await (await import('../lib/deposit_agreement.ts')).signedFirst([row])(row, auto, today, tz));
  const leg = counts ? legLeft(inv.id, invoiceReminderSlot(row, today, auto.invoice_remind_after_days, auto.invoice_overdue_repeat, tz), doneAt, nowMs) : null;
  const todays = lines.flatMap((r) => { const said = reminderLine(r.period, r.body); return said && dayIn(r.created_at, tz) === today ? [{ ...r, ...said }] : []; });
  const open = todays.find((r) => r.body === BY_HAND_UNSURE || (r.body === BY_HAND_GOING && nowMs - Date.parse(r.created_at) > BY_HAND_STOPPED_MS));
  return { today, leg, open: open ? { period: open.period, at: open.created_at, unsaid: open.body === BY_HAND_GOING } : null, auto, period: leg ? invoiceReminderPeriod(inv.id, leg) : handReminderPeriod(inv.id, today),
    went: todays.length > 0, maybe: todays.length > 0 && todays.every((r) => r.maybe), nobody: lines.some((r) => String(r.body || '').startsWith(NOBODY_TO_EMAIL)) };
}
/** Sales item 92: under a reminder's button, the way to answer it. Reminders used to offer
 *  only "Pay"; someone who paid another way, or has a question, can reply (it lands in the
 *  Inbox), and an invoice reminder links the invoice itself. Pure. */
export const REPLY_LINE = '<p style="color:#6b6478;font-size:14px;margin-top:14px">Have a question? Just reply to this email.</p>';
export function invoiceReminderMore(docUrl: string | null | undefined, linkColor: string): string {
  const view = typeof docUrl === 'string' && /^https:\/\//.test(docUrl) ? `<p style="margin-top:8px"><a href="${docUrl.replace(/"/g, '&quot;')}" style="color:${linkColor}">View the invoice →</a></p>` : '';
  return `${view}<p style="color:#6b6478;font-size:14px;margin-top:14px">Paid another way already, or have a question? Just reply to this email.</p>`;
}
/** `undated` (sales item 118): an invoice with no due date said "due on receipt" in its
 *  email, and a week later the reminder said "due today", a date nobody had set. */
export function invoiceReminderCopy(slot: InvoiceReminderSlot, what: 'deposit' | 'invoice', amount: string, title: string, undated: Undated = false, lateFeeCents = 0, words?: Partial<ReminderWords> | null, was = ''): { subject: string; line: string } {
  const name = title || what;
  // sales item 167: a late fee that was added is said plainly, in the overdue reminders
  const fee = lateFeeCents > 0 && (slot === 'after' || slot === 'again') ? ` A late fee of $${(lateFeeCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} was added, as agreed, so the amount now includes it.` : '';
  const base = invoiceReminderBase(slot, what, amount, name, undated, was);
  // Sales item 239 (Nov 29 2026 review, file 04 finding 19): the four reminders were fixed sentences.
  // The owner's own words for this leg take the line's place (the subject, the amount on the Pay
  // button and the invoice's own link go as before). An invoice with no due date gets its first
  // nudge a week after it was sent, so "the day it's due" words never go on one: ours do. Nor once that day has passed.
  const own = slot === 'due' && (undated || was) ? '' : followupWords(words?.[slot]);
  const line = own ? escWords(own) : base.line;
  return { subject: base.subject, line: line + fee };
}
/** The owner's words as one paragraph of the email: escaped, a line break kept as a line break. Pure. */
function escWords(w: string): string {
  return w.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string)).replace(/\n+/g, '<br>');
}
/** No due date of its own. 'signed' (sales item 417): a deposit they first saw once they signed its agreement, so its week counts from that day. */
type Undated = boolean | 'signed';
function invoiceReminderBase(slot: InvoiceReminderSlot, what: 'deposit' | 'invoice', amount: string, name: string, undated: Undated, was: string): { subject: string; line: string } {
  if (slot === 'due' && undated === 'signed') return { subject: `A quick reminder: ${name} (${amount})`, line: `Just a friendly nudge: the ${what} for <strong>${amount}</strong> that goes with the agreement you signed is still open. The same secure link works whenever you’re ready, and nothing expires.` };
  if (slot === 'due' && undated) return { subject: `A quick reminder — ${name} (${amount})`, line: `Just a friendly nudge: the ${what} for <strong>${amount}</strong> we sent last week is still open. The same secure link works whenever you're ready — nothing expires.` };
  if (slot === 'before') return { subject: `Coming up — ${name} (${amount})`, line: `A quick heads-up: the ${what} for <strong>${amount}</strong> is due in a few days. The same secure link works whenever you're ready — nothing expires.` };
  if (slot === 'due' && was) return { subject: `Was due ${was}: ${name} (${amount})`, line: `Just a friendly nudge: the ${what} for <strong>${amount}</strong> was due ${was}. The same secure link works whenever you’re ready, and nothing expires.` };
  if (slot === 'due') return { subject: `Due today — ${name} (${amount})`, line: `Just a friendly nudge: the ${what} for <strong>${amount}</strong> is due today. The same secure link works whenever you're ready — nothing expires.` };
  if (slot === 'again') return { subject: `Still open — ${name} (${amount})`, line: `A second reminder, a week after the last: the ${what} for <strong>${amount}</strong> is still open. If something is holding it up, just reply and we’ll sort it out together.` };
  return { subject: `A gentle reminder — ${name} (${amount})`, line: `Just a friendly nudge: the ${what} for <strong>${amount}</strong> is still open. The same secure link works whenever you're ready — nothing expires.` };
}
/** What it reads there when that reminder went by hand, in place of the automatic one (sales item 425). Pure. */
export const byHandOperatorBody = (again: boolean): string => `You sent this reminder by hand, in place of the automatic one. ${again ? 'One more goes in a week if it stays unpaid' : 'No more go by themselves'}. If it stays quiet, a personal note usually lands best.`;
/** What the studio reads on the after-leg. An invoice with a due date gets three
 *  reminders and one without gets two, so "the third and last" was wrong for those. Pure. */
export function invoiceReminderOperatorBody(slot: InvoiceReminderSlot, hasEmail: boolean, undated: Undated, again = false, late = false, first: 'first' | 'overdue' | false = false): string {
  if (!hasEmail) return NOBODY_TO_EMAIL + ', so no automatic nudge went out — a personal note (or adding their email to the contact) is the way forward.';
  if (slot === 'after') return `We nudged the client with the same secure link — the ${first ? first : undated ? 'second' : 'third'} automatic reminder${again ? '. One more goes in a week if it stays unpaid' : ' and the last'}. If it stays quiet, a personal note usually lands best.`;
  if (slot === 'again') return 'A second reminder went a week after the overdue one. It was the last automatic one.';
  return `Automatic reminder sent (${slot === 'before' ? 'a week before the due date' : undated === 'signed' ? 'a week after they signed the agreement' : undated ? 'a week after it was sent' : late ? 'after the due date' : 'on the due date'}).`;
}
/** The line a reminder that did NOT leave raises (sales item 118). Its own period, under
 *  the invoice's reminder prefix, so paying or voiding the invoice takes it down too. */
export const invoiceReminderFailedPeriod = (invoiceId: string, slot: InvoiceReminderSlot): string => `invremind:${invoiceId}:${slot}:failed`;

// ── Late fees (sales item 167, Nov 22 2026 review) ─────────────────────────────
// Off for every studio until it sets one (Settings, On every invoice): a flat amount or a percent
// of the invoice, added ONCE, `late_fee_days` after the due date, as a line on the invoice with a
// fresh pay link (the old link was for the old amount). Never on an invoice with no due date, one
// already carrying a fee, one whose fee was waived, or one the client says they paid.
// Sales item 224 (Nov 29 2026 review): the fee used to land without a word. With the days as they
// come the only reminder had gone on day 2 and the fee on day 7, so no email ever named it, and the
// "Pay securely" button in every email the client held opened a switched-off link. Now, whatever
// the reminder switch says, the client gets one email when the fee is added: the new amount and the
// new link (tellLateFee, lateFeeEmailCopy). The studio gets a line saying so, and its "Still unpaid" line shows the
// new amount (refreshUnpaidLine). "Waive the late fee" takes it off (routes/invoice_changes.ts),
// and a waived fee is never added again (late_fee_waived_at, APPLY-0297). An overdue reminder due
// the same day waits a day, so the client never gets two emails at once.
export interface LateFeeSetting { late_fee_mode?: unknown; late_fee_value?: unknown; late_fee_days?: unknown }
export { feeAddedOn };   // lib/late_fee_day.ts: the day on the fee's own line
/** The fee this invoice is due today, in cents, or 0. Sales item 468: a bill that went out after its due date is late from the day
 *  it went (`tz`: where the studio is). Counted from the date alone, one sent a week late had a late fee within the hour. Pure. */
export function lateFeeDue(inv: { due_date?: unknown; first_sent_at?: unknown; amount_cents?: unknown; late_fee_cents?: unknown; late_fee_waived_at?: unknown; stripe_url?: unknown; status?: unknown; processing_since?: unknown; client_says_paid?: unknown }, s: LateFeeSetting | null | undefined, todayYmd: string, tz?: string | null): number {
  const mode = String(s?.late_fee_mode || 'off');
  if (mode !== 'flat' && mode !== 'percent') return 0;
  if (String(inv.status || 'open') !== 'open' || inv.processing_since || !inv.stripe_url || saidPaidPauses(inv.client_says_paid)) return 0;
  if ((Number(inv.late_fee_cents) || 0) > 0 || inv.late_fee_waived_at) return 0;   // once, and never again once waived (sales item 224)
  const due = ymdOf(inv.due_date);
  if (!due) return 0;
  const days = Math.max(1, Math.min(90, Math.trunc(Number(s?.late_fee_days)) || 7));
  const sent = dayIn(inv.first_sent_at, tz);
  if (daysFromTo(sent && sent > due ? sent : due, todayYmd) < days) return 0;
  const value = Math.max(0, Math.trunc(Number(s?.late_fee_value) || 0));
  const amount = Math.max(0, Math.round(Number(inv.amount_cents) || 0));
  const fee = mode === 'flat' ? value : Math.round(amount * Math.min(100, value) / 100);
  return fee >= 50 && fee <= 100_000_000 ? fee : 0;
}
/** Sales item 226: does the client's word that they paid another way still pause the reminders
 *  and the late fee? Yes, unless the studio has said "Not received" twice before this claim, which
 *  the claim then carries as `pauses: false`. Pure. */
export function saidPaidPauses(claim: unknown): boolean {
  return !!claim && typeof claim === 'object' && (claim as { pauses?: unknown }).pauses !== false;
}
async function lateFeeSettingFor(siteId: string, cache: Map<string, unknown>): Promise<LateFeeSetting | null | 'unread'> {
  const key = `latefee:${siteId}`;
  if (cache.has(key)) return cache.get(key) as LateFeeSetting | null | 'unread';
  const r = await svc(`presence_settings?site_id=eq.${siteId}&select=late_fee_mode,late_fee_value,late_fee_days&limit=1`).catch(() => null);
  // busy isn't "no late fee" (sales item 460): the studio's fees and reminders wait for the next run, and it isn't asked again for each invoice
  const out: LateFeeSetting | null | 'unread' = !r || (!r.ok && r.status !== 400) ? 'unread' : r.ok && Array.isArray(r.json) ? r.json[0] || null : null;
  cache.set(key, out);
  return out;
}
/** The studio's line for a late fee, under the invoice's reminder prefix, so paying, voiding or
 *  waiving takes it down. One per invoice: a fee is added once (sales item 224). */
export const lateFeeNoticePeriod = (invoiceId: string): string => `invremind:${invoiceId}:latefee`;
const usdOf = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The email the client gets when a late fee is added (sales item 224). Pure. */
export function lateFeeEmailCopy(x: { first: string; what: 'deposit' | 'invoice'; no: string; title: string; dueLabel: string; feeCents: number; wasCents: number; nowCents: number; studio: string; button?: boolean | null }): { subject: string; html: string } {
  const name = x.title && !/^(invoice|deposit)$/i.test(x.title.trim()) ? x.title : (x.what === 'deposit' ? 'Deposit' : 'Invoice');
  const which = `${x.what === 'deposit' ? 'deposit request' : 'invoice'}${x.no ? ' ' + x.no : ''}`;
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
  return {
    subject: `A late fee was added: ${name} (now ${usdOf(x.nowCents)})`,
    html: `<p>${x.first ? `Hi ${esc(x.first)},` : 'Hi there,'}</p>`
      + `<p>The ${esc(which)} for <strong>${usdOf(x.wasCents)}</strong> was due ${x.dueLabel ? 'on ' + esc(x.dueLabel) : 'a while ago'} and is still open. A late fee of <strong>${usdOf(x.feeCents)}</strong> was added today, so it now comes to <strong>${usdOf(x.nowCents)}</strong>.</p>`
      // Dec 13 2026 review, 04 #3: it said "As agreed with <studio>", but the studio's standard agreement
      // names interest of 1.5% a month after 30 days, not this fee, and a deal may have no agreement at
      // all: a claim of an agreement the client never made, in a money email. The fee is said plainly.
      // sales item 481: an invoice that went out without a pay link had no button in any email. Null: that couldn't be read
      + (x.button === false ? '' : x.button === null ? `<p>If an earlier email of ours has a Pay button, it no longer works. Please use this one.</p>` : `<p>The Pay button in our earlier emails no longer works. Please use this one instead.</p>`),
  };
}
/** The studio's standing "Still unpaid" line for one invoice shows the amount it has now. It kept
 *  the old amount after a late fee, a waive or a change (sales item 224). Best-effort. */
export async function refreshUnpaidLine(clientId: string, inv: { id: string; title?: unknown; purpose?: unknown }, amountCents: number): Promise<void> {
  if (!clientId || !/^[0-9a-f-]{36}$/.test(String(inv.id))) return;
  const what = inv.purpose === 'deposit' ? 'deposit' : 'invoice';
  const periods = [invoiceReminderPeriod(inv.id, 'after'), invoiceReminderPeriod(inv.id, 'again'), `invremind:${inv.id}`].map((p) => `"${p}"`).join(',');
  await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&status=eq.active&period=in.(${periods})`,
    { method: 'PATCH', body: JSON.stringify({ headline: `Still unpaid — ${String(inv.title || what)} (${usdOf(amountCents)})`.slice(0, 200) }) }).catch(() => {});
}
type WithFee = { id: string; site_id: string; deal_id: string | null; title?: string; description?: string; currency?: string; purpose?: string; amount_cents: number; stripe_url: string | null; stripe_payment_link_id?: string | null; link_gen?: number; lines?: unknown; late_fee_cents?: number; late_fee_waived_at?: string | null; due_date?: string | null; first_sent_at?: string | null; status?: string; processing_since?: string | null; client_says_paid?: unknown; number?: number | null };
/** Sales item 479: the pay link a late fee puts out of use, kept as a silent line before the fee is saved (the save takes it
 *  off the invoice), so whoever finishes knows which one to switch off. */
const feeOldLinkPrefix = (invoiceId: string): string => `invremind:${invoiceId}:latefee:was:`;
/** Add the fee to one invoice: the amount and lines up by it, the old link off, a fresh link under
 *  the next number, a line on the deal. Guarded on the amount it had, so it is added once. Then the
 *  client is emailed the new amount and link, whatever the reminder switch says, and the studio is
 *  told (sales item 224). True when a fee was added, or waits for the next run: what couldn't be read is never "no fee today", for the
 *  reminder that went then asked for the old amount, an hour before the fee's own email (sales item 460). */
async function addLateFee(inv: WithFee, localYmd: string, tz: string | null | undefined, cache: Map<string, unknown>, nowMs: number): Promise<boolean | 'unread'> {
  const s = await lateFeeSettingFor(inv.site_id, cache);
  if (s === 'unread') return s;
  const fee = lateFeeDue(inv, s, localYmd, tz);
  if (!fee) return false;
  // Sales item 417: a deposit's days count from the day they signed its agreement, when that was later, and none is added before
  // that. Who hears of it is read first: while that can't be read the fee waits too, since nobody could be told
  const signed = inv.purpose === 'deposit' ? await (await import('../lib/deposit_agreement.ts')).signedDay(inv) : '';
  if (signed === 'unread') return signed;
  if (signed === null) return true;   // not signed: its reminder waits as well (signedFirst)
  if (signed > String(inv.due_date || '') && !lateFeeDue({ ...inv, due_date: signed }, s, localYmd, tz)) return false;
  const to = await (await import('../lib/goes_by_itself.ts')).whoOn(inv);
  // sales items 458, 479: whose line it is, and whose name the email goes in, were read after the fee was on. When they
  // couldn't be, the customer owed more and nobody was told. The fee waits for the next run instead
  const clientId = String(mustRows<{ client_id?: string }>(await svc(`presence_sites?id=eq.${inv.site_id}&select=client_id&limit=1`), 'the studio')[0]?.client_id || '');
  if (to.kind === 'unread' || !clientId || (await loadEmailBrand(inv.site_id)).unread) return 'unread';
  // Sales item 469: none for a customer the studio deleted. Nobody would tell them that they owe more. The studio reads it once and
  // can ask for it by hand, so this invoice's fee never goes on by itself after that, also when they are back
  const left = await (await import('../lib/goes_by_itself.ts')).feeLeftOut(inv, usdOf(fee), clientId, to);
  if (left) return left === 'unread' ? left : false;
  const { invoiceLines } = await import('../lib/documents.ts');
  const was = Math.round(Number(inv.amount_cents) || 0);
  // Sales item 236: an invoice's lines add up to the WHOLE invoice, what was paid toward it in parts
  // included (lib/documents.ts invoiceLines), and its page and PDF draw them against that. On a
  // part-paid invoice the fee's lines were built against what was left, so they never added up and
  // the page fell back to one line: the "Late fee" line was lost, though the total was right.
  const partsRead = await svc(`presence_invoices?payment_for=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.paid&select=amount_cents,created_at,deleted_at`);
  if (!partsRead.ok || !Array.isArray(partsRead.json)) return 'unread';   // tried again by the next run
  const partRows = partsRead.json as Array<{ amount_cents?: unknown; created_at?: unknown; deleted_at?: unknown }>;
  const parts = partRows.filter((p) => !p.deleted_at).reduce((n, p) => n + Math.max(0, Math.round(Number(p.amount_cents) || 0)), 0);
  // Sales item 406: a part payment being saved right now has its own row before the invoice drops by it, and once the fee
  // moves the amount that payment is refused and taken back: counting it wrote lines that add up to too much. The stored
  // lines say what the whole was; one plain amount has none, so with a payment that new its fee waits for the next run.
  // Sales item 428: the same while one is being undone: its row goes before its money is back on the invoice
  const stored = (Array.isArray(inv.lines) ? inv.lines as Array<{ amount_cents?: unknown }> : []).reduce((n, l) => n + Math.round(Number(l?.amount_cents) || 0), 0);
  const known = stored >= was && stored <= was + parts;
  if (!known && partRows.some((p) => nowMs - Date.parse(String(p.deleted_at || p.created_at || '')) < 120_000)) return true;   // true: no reminder this run either, so the fee's email is still the day's one
  const lines = [...invoiceLines({ lines: inv.lines, title: inv.title, description: inv.description }, known ? stored : was + parts), { label: `Late fee (added ${localYmd})`, qty: 1, amount_cents: fee }];
  const gen = Math.max(0, Math.trunc(Number(inv.link_gen) || 0)) + 1;
  const { sameLink } = await import('../lib/pay_link.ts'), COLS = 'id,site_id,deal_id,amount_cents,currency,description,title,link_gen,stripe_url';
  if (inv.stripe_payment_link_id && (await raiseNoticeDetailed({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: `${feeOldLinkPrefix(inv.id)}${inv.stripe_payment_link_id}`, status: 'dismissed', headline: `A late fee is going on ${inv.title || 'an invoice'}`, body: 'Its pay link is being replaced.' })) === 'failed') return 'unread';
  const up = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.open&processing_since=is.null&late_fee_cents=eq.0&late_fee_waived_at=is.null&amount_cents=eq.${was}&deleted_at=is.null${sameLink(inv)}&select=${COLS}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ amount_cents: was + fee, lines, late_fee_cents: fee, stripe_url: null, stripe_payment_link_id: null, link_gen: gen, updated_at: new Date().toISOString() }) }).catch(() => null);
  // sales item 479: the fee can be on although its answer never came. Nobody was told then, and the old link stayed on at Stripe
  const saved = up && (up.ok || up.status < 500) ? up : await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&late_fee_cents=eq.${fee}&link_gen=eq.${gen}&select=${COLS}&limit=1`, { headers: { Prefer: 'return=representation' } }).catch(() => null);
  if (!saved?.ok) return !up || !up.status || up.status >= 500 ? 'unread' : false;   // nobody can say whether it is on: no reminder this run, and the next one finishes it
  const row = Array.isArray(saved.json) ? saved.json[0] : null;
  if (!row) return true;   // it changed a moment ago: no reminder from what was read before that
  await finishLateFee(inv, row, clientId, fee, was, to).catch(() => {});
  return true;
}
/** Sales item 479: a fee is on, and the server stopped, or the answer got lost, before anybody heard of it: finished by the next
 *  run. Told already, or older than three days: left alone. True when it was finished here, or can't be read. */
async function feeUntold(inv: WithFee, localYmd: string): Promise<boolean | 'unread'> {
  const fee = Math.round(Number(inv.late_fee_cents) || 0), on = feeAddedOn(inv.lines);
  if (!(fee > 0) || inv.late_fee_waived_at || !on || daysFromTo(on, localYmd) > 3) return false;
  const told = await svc(`presence_plan_notices?kind=eq.deal_followup&period=eq.${encodeURIComponent(lateFeeNoticePeriod(inv.id))}&select=id&limit=1`).catch(() => null);
  if (!told?.ok || !Array.isArray(told.json)) return 'unread';
  if (told.json.length) return false;
  const to = await (await import('../lib/goes_by_itself.ts')).whoOn(inv);
  const site = await svc(`presence_sites?id=eq.${inv.site_id}&select=client_id&limit=1`).catch(() => null), clientId = site?.ok ? String(site.json?.[0]?.client_id || '') : '';
  if (to.kind === 'unread' || !clientId || (await loadEmailBrand(inv.site_id)).unread) return 'unread';
  await finishLateFee(inv, inv, clientId, fee, Math.round(Number(inv.amount_cents) || 0) - fee, to).catch(() => {});
  return true;
}
/** What follows a fee that is on: the old link off, a fresh one, the deal's line, the client's email and the studio's line. Each is
 *  done one time only under a name of its own, so a second run may do it all again. */
async function finishLateFee(inv: WithFee, row: WithFee, clientId: string, fee: number, was: number, to: import('../lib/goes_by_itself.ts').Who): Promise<void> {
  const { mintPayLink } = await import('../lib/pay_link.ts');
  const marks = await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=like.${encodeURIComponent(feeOldLinkPrefix(inv.id))}*&select=period&limit=5`).catch(() => null);
  const old = [...new Set([...(row !== inv && inv.stripe_payment_link_id ? [String(inv.stripe_payment_link_id)] : []), ...(marks?.ok && Array.isArray(marks.json) ? marks.json as Array<{ period: string }> : []).map((m) => m.period.slice(feeOldLinkPrefix(inv.id).length))])];
  let oldLinkOff: boolean | null = null;
  for (const id of old) { const { deactivatePaymentLink } = await import('./stripe.ts'); oldLinkOff = (await deactivatePaymentLink(id).catch(() => false)) && oldLinkOff !== false; }
  const url = row.stripe_url || await mintPayLink(row);
  const once = await idFrom(`latefee:${inv.id}`);
  inv.amount_cents = Number(row.amount_cents); inv.late_fee_cents = fee; inv.link_gen = row.link_gen; inv.stripe_url = url;   // the sweep below sees the new amount and link
  const line = JSON.stringify({ id: once, deal_id: inv.deal_id, site_id: inv.site_id, kind: 'invoice_changed', actor: 'system', actor_kind: 'system', detail: { invoice_id: inv.id, late_fee: true, amount_cents: Number(row.amount_cents), changes: [{ field: 'amount_cents', from: was, to: Number(row.amount_cents) }], words: [`late fee of ${usdOf(fee)} added`] } });
  const history = () => svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: line }).catch(() => null);
  if (inv.deal_id && ((await history())?.status ?? 500) >= 500) await history();   // no answer: once more, under the same number
  const { emailedLink } = await import('../lib/pay_link.ts');
  await tellLateFee(inv, { fee, was, now: Number(row.amount_cents), url, oldLinkOff, once, button: await emailedLink({ ...inv, link_gen: Number(row.link_gen) - 1 }) }, to, clientId);
}
/** The client's email and the studio's line for a fee just added (sales item 224). Two sweeps can never both email: the email
 *  goes one time only, under the fee's own number (lib/email_outbox.ts). It goes before the line, which then says what became
 *  of it, and which was the gate before: a server that stopped in between had told the studio, and never the client. */
async function tellLateFee(inv: { id: string; site_id: string; deal_id: string | null; title?: string; purpose?: string; due_date?: string | null; number?: number | null }, f: { fee: number; was: number; now: number; url: string | null; oldLinkOff: boolean | null; once: string; button: boolean | null }, to: import('../lib/goes_by_itself.ts').Who, clientId: string): Promise<void> {
  const off = to.kind === 'removed', email = off ? '' : to.email;   // sales item 417: nothing goes to somebody taken off the contact list
  const first = to.name.split(/\s+/)[0] || '';
  const what: 'deposit' | 'invoice' = inv.purpose === 'deposit' ? 'deposit' : 'invoice';
  const title = String(inv.title || (what === 'deposit' ? 'Deposit' : 'Invoice'));
  const { invoiceNo, dayLabel } = await import('../lib/documents.ts');
  const no = invoiceNo(inv.number);
  let sent = false;
  if (email && f.url) {
    try {
      const brand = await loadEmailBrand(inv.site_id);
      const studio = brand.name && brand.name !== 'Studio OS' ? brand.name : '';
      const copy = lateFeeEmailCopy({ first, what, no, title, dueLabel: inv.due_date ? dayLabel(String(inv.due_date).slice(0, 10)) : '', feeCents: f.fee, wasCents: f.was, nowCents: f.now, studio, button: f.button });
      const btn = `<a href="${f.url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay ${usdOf(f.now)} securely →</a>`;
      const { docLinkFor } = await import('../routes/sales.ts');
      const doc = await docLinkFor('invoice', inv.id, inv.site_id).catch(() => null);
      sent = await sendEmail(email, copy.subject, `${copy.html}<p class="cta">${btn}</p>${invoiceReminderMore(doc, brand.accentDark)}`, brand, { critical: true, asBusiness: true, siteId: inv.site_id, keep: 'money', once: f.once, about: { invoice_id: inv.id, status: 'open', url: f.url, amount_cents: f.now } }).catch(() => false);   // sales item 237: dropped if the link or the amount changes while it waits
    } catch { sent = false; }
  }
  const told = sent ? `${first || 'The client'} was emailed the new amount and a fresh pay link.`
    : off ? `${to.deleted ? `You deleted ${to.name || 'them'} as a customer` : `${to.name || 'Their contact'} is off your contact list`}, so the client wasn’t told. Press Resend on the invoice to tell them yourself.`
    : !email ? 'There is no email on the deal’s contact, so the client wasn’t told. Add their email, then press Resend on the invoice.'
    : !f.url ? 'A fresh pay link couldn’t be made just now, so the client wasn’t told yet. Press Send on the invoice to make one and email it.'
    : 'The email to the client didn’t go out. Press Resend on the invoice to send them the new amount.';
  const body = `${usdOf(f.fee)} was added, as your settings say. ${told}${f.oldLinkOff === false ? ' Its old pay link may still work, so switch it off in Stripe.' : ''} To take the fee off, press Waive the late fee on the invoice.`;
  await raiseNotice({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: lateFeeNoticePeriod(inv.id), headline: `Late fee added: ${title} (now ${usdOf(f.now)})`, body });
  await refreshUnpaidLine(clientId, inv, f.now);
}

// ── A word before a yearly retainer charge (sales item 163, Nov 22 2026 review) ──
// A yearly retainer charged with no heads-up. A week before its next charge the client gets one
// short note: the amount, the day, and that they can stop it from their portal. Once per charge
// (the ledger row is keyed by the period end), to the deal's person. Studio-scoped like the rest.
export const RETAINER_NOTE_DAYS = 7;
export const retainerRenewalPeriod = (dealId: string, periodEnd: string): string => `retainer:${dealId}:renew:${String(periodEnd).slice(0, 10)}`;
/** Is a yearly retainer's next charge within the week? Pure. */
export function retainerNoteDue(r: { status?: unknown; interval?: unknown; current_period_end?: unknown; ends_at?: unknown } | null | undefined, nowMs: number): boolean {
  if (!r || String(r.status) !== 'active' || String(r.interval) !== 'year') return false;
  if (r.ends_at) return false;   // sales item 262: set to end at the period's end (End our work together), it never renews

  const end = Date.parse(String(r.current_period_end || ''));
  if (!Number.isFinite(end)) return false;
  const days = (end - nowMs) / 86400_000;
  return days >= 0 && days <= RETAINER_NOTE_DAYS;
}
/** Sales item 457: a list that couldn't be read is a failure, so a once-a-day job is tried again in 15 minutes and doesn't
 *  end its day in silence. Not one whose table or column isn't there yet (400, 404): that stays so all day. Pure. */
export const listUnread = (q: { ok: boolean; status?: number } | null): boolean => !q || (!q.ok && q.status !== 400 && q.status !== 404);
export async function runRetainerRenewalNotes(limit = 20, nowMs = Date.now()): Promise<{ noted: number; failures?: number }> {
  // the deals with a retainer, read the way the daily Stripe check reads them, so the run's shared
  // reads answer the first page from the check's (commerce/retainers.ts retainerDealsPath)
  type Due = { id: string; site_id: string; title?: string; contact_id?: string | null; retainer?: { amount_cents?: number; current_period_end?: string } };
  const due: Due[] = [];
  let noted = 0, failures = 0;
  const trash = await theTrash();
  if (!trash) return { noted, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes
  for (let off = 0; off < RETAINER_DEALS_PAGE * 20; off += RETAINER_DEALS_PAGE) {
    const q = await svc(retainerDealsPath(off)).catch(() => ({ ok: false, json: null }));
    if (listUnread(q)) failures++;   // sales item 457
    if (!q.ok || !Array.isArray(q.json)) break;
    for (const d of q.json as Due[]) if (retainerNoteDue(d.retainer as any, nowMs)) due.push(d);
    if (q.json.length < RETAINER_DEALS_PAGE) break;
  }
  const { clientWorkName } = await import('../lib/client_words.ts');
  for (const d of due) {
    if (noted >= limit) break;
    if (trash.sites.has(String(d.site_id))) continue;   // builder item 750. A client in the Trash does get it: their card is charged there too, and nobody is charged without a word before it
    // sales item 457: everything it says and whom it goes to is read before its once-only mark is written. The mark came
    // first, so a studio's time zone that couldn't be read spent it, and the customer was charged without the note
    let clientId = '', contact: { name?: string; email?: string } | undefined, brand: Awaited<ReturnType<typeof loadEmailBrand>>, zone = '';
    try {
      clientId = String(mustRows<{ client_id?: string }>(await svc(`presence_sites?id=eq.${d.site_id}&select=client_id&limit=1`), 'the studio')[0]?.client_id || '');
      contact = d.contact_id ? mustRows<{ name?: string; email?: string }>(await svc(`presence_contacts?id=eq.${d.contact_id}&site_id=eq.${d.site_id}&select=name,email&limit=1`), 'their contact')[0] : undefined;
      if (!clientId || !String(contact?.email || '').trim()) continue;
      zone = (await studioZones([d.site_id])).get(d.site_id) || 'America/Los_Angeles';   // the studio's own day, as the rest of the money clock (sales item 152)
      brand = await loadEmailBrand(d.site_id);
      if (brand.unread) throw new Error('its name');   // sales item 479
    } catch { failures++; continue; }
    const email = String(contact?.email || '').trim();
    const end = String(d.retainer?.current_period_end || '');
    const period = retainerRenewalPeriod(d.id, end);
    const had = await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=eq.${encodeURIComponent(period)}&select=id&limit=1`).catch(() => null);
    if (!had?.ok || !Array.isArray(had.json)) { failures++; continue; }
    if (had.json.length) continue;   // told already
    const amount = '$' + ((Number(d.retainer?.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    const studio = brand.name && brand.name !== 'Studio OS' ? brand.name : 'your studio';
    const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(end));
    const first = String(contact?.name || '').trim().split(/\s+/)[0] || '';
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const work = await clientWorkName(d.site_id, d.id);   // sales item 446: their own name for the work, or none; never the deal's title
    const result: SendResult = {};
    const sent = await sendEmail(email, `Your yearly retainer renews on ${day}`, `<p>${first ? `Hi ${esc(first)},` : 'Hi there,'}</p><p>A quick note a week ahead: your yearly retainer with ${esc(studio)}${work ? ` for ${esc(work)}` : ''} renews on <strong>${esc(day)}</strong>, and <strong>${amount}</strong> will be charged to your card then.</p><p>Nothing to do if that is right. To stop it, cancel the retainer from your portal before that day, or reply to this email.</p>`, brand, { critical: true, asBusiness: true, siteId: d.site_id, result, keep: 'money', once: await idFrom(period) }).catch(() => false);
    // sales item 472: when the email service took it and only its answer got lost, the mark came off and the same note went
    // again the next day. It goes one time only now, under the charge's own number, and waits in the outbox while the service
    // isn't answering (lib/email_outbox.ts), so its mark is written after it
    const came = (await import('../lib/goes_by_itself.ts')).becameOf(sent, result);
    if (came === 'again' || came === 'unsure') { failures++; continue; }   // it isn't kept: in 15 minutes, under the same number
    const what = d.title || 'retainer';
    await raiseNotice({ siteId: d.site_id, clientId, kind: 'deal_followup', period: retainerRenewalPeriod(d.id, end), status: 'dismissed',
      ...(came === 'sent' ? { headline: `Yearly retainer note sent: ${what}`, body: 'The client was told a week ahead.' } : { headline: `Yearly retainer note didn’t send: ${what}`, body: 'Their address doesn’t take our email.' }) });
    if (came === 'sent') noted++;
    else await raiseNotice({ siteId: d.site_id, clientId, kind: 'deal_followup', period: `retainer:${d.id}:renewfail:${end.slice(0, 10)}`, headline: `Tell them about their yearly charge: ${what}`, body: `${amount} is charged to their card on ${day}. Our note about it didn’t reach them, because their address doesn’t take our email. Write to them yourself before that day.` });
  }
  return { noted, ...(failures ? { failures } : {}) };
}

// ── Deal nudge: "no next step for N days" (benchmark item 6, third switch) ───
/** An OPEN deal is due a nudge when it has been quiet (no edit, no logged
 *  contact) for N days AND nothing is scheduled ahead — a next step dated in the
 *  future is a plan, not silence. `today` is the studio's own day (builder item 735; Pacific when not given): a step
 *  planned for today is still a plan until that day is over there. Pure. */
export function dealNudgeDue(d: { stage?: unknown; converted_client_id?: unknown; updated_at?: unknown; last_contacted_at?: unknown; next_step_at?: unknown }, nowMs: number, days: number, today: string = localClock(undefined, nowMs).ymd): boolean {
  if (d.converted_client_id) return false;
  if (!['qualified', 'proposal', 'contract'].includes(String(d.stage || ''))) return false;
  const n = Math.max(1, Math.trunc(Number(days)) || AUTOMATION_DEFAULTS.deal_nudge_days);
  const ts = [d.updated_at, d.last_contacted_at].map((x) => Date.parse(String(x || ''))).filter((t) => Number.isFinite(t));
  if (!ts.length) return false;
  if ((nowMs - Math.max(...ts)) / 86400_000 < n) return false;
  const next = ymdOf(d.next_step_at);
  if (next && next >= today) return false;   // a next step is scheduled — not silence
  return true;
}

// ── CRM: nudge stale DEALS (leads had this; deals didn't) ────────────────────
// A deal parked in qualified/proposal/contract with no movement for a few days
// would otherwise sit forever — Pipedrive/Dubsado's whole promise is "no deal
// falls through." Same 15-min sweep, same notices rail. WEEKLY, not once-ever:
// the static `deal:<id>` period was the once-per-lifetime trap — activity on
// the deal clears the notice (routes/sales.ts), the dismissed row keeps the
// unique key, and a stalled→nudged→woke→stalled-again deal went silent forever.
// dealFollowupPeriod carries the 7-day bucket (the supportAgingPeriod idiom):
// send-once inside a week, speaks up again the next; the sales.ts teardowns
// clear every bucket at once via dealFollowupPeriodPrefix (+ the legacy key).
/** The nudge's words. Sales item 390: they come from the deal's own next step (lib/next_step.ts), the one their page
 *  shows, never from the stage: a deal stays at Proposal sent after the client says yes, and this said "with no
 *  reply" about somebody who had answered. With no step to say, the plain sentence. settings.html shows one. Pure. */
export function dealNudgeCopy(step: { state?: unknown; title?: unknown; words?: unknown } | null | undefined, days: number): string {
  const n = Math.max(1, Math.trunc(Number(days)) || AUTOMATION_DEFAULTS.deal_nudge_days);
  const quiet = n === 1 ? 'a day' : `${n} days`;
  const title = String(step?.title || '').trim();
  if (!title) return `This deal has had no next step for ${quiet} — a quick follow-up keeps it moving.`;
  return [`Nothing has happened on this deal for ${quiet}.`, title, String(step?.words || '').trim(), step?.state === 'waiting' ? 'A short note from you can help.' : ''].filter(Boolean).join(' ');
}
export async function runDealFollowups(limit = 20): Promise<{ nudged: number; task_nudges: number }> {
  // #8 rides this registered step (see runDealTaskReminders below) so the
  // sweep needs no new /system/run wiring — same cadence, same revenue group.
  const task_nudges = (await runDealTaskReminders(limit).catch(() => ({ nudged: 0 }))).nudged;
  const to = new Date(Date.now() - 1 * 86400_000).toISOString();      // quiet at least a day; the site's own N (dealNudgeDue) decides from here
  let nudged = 0;
  // THE SWITCH (benchmark 2026-10, item 6): "Nudge me when a deal has had no next
  // step for N days" — per site, default OFF (migration 0134). A site that never
  // turned it on hears nothing; N is theirs too.
  // Sales item 351 (review 03 #1b): only the sites that turned it on, a page at a time, leaving out the deals
  // already nudged this week. It read the oldest 100 quiet deals across every site, switch on or off, and kept
  // the ones it had nudged at the front, so a few sites' old deals filled the read and newer ones were never
  // looked at. A read that fails nudges nothing this run.
  // Sales item 390: every open deal, however long it has been quiet. It read only deals changed in the last 30 days,
  // so the ones forgotten longest were never mentioned, and a box set to 30 days or more never said anything.
  const now = Date.now();
  const on = await svc(`presence_settings?deal_nudges=is.true&select=site_id&limit=1000`).catch(() => null);
  if (!on || !on.ok || !Array.isArray(on.json)) return { nudged, task_nudges };
  if (on.json.length >= 1000) console.error('[deal-nudges] 1,000 sites have the nudge on: the read is cut, the rest wait');   // PR 712 review S4
  const trash = await theTrash();
  if (!trash) return { nudged, task_nudges };   // builder item 750
  const siteIds = [...new Set((on.json as Array<{ site_id?: string }>).map((r) => String(r.site_id || '')).filter((id) => /^[0-9a-f-]{36}$/i.test(id) && !trash.sites.has(id)))];
  type QuietDeal = { id: string; site_id: string; title?: string; stage: string; updated_at?: string; next_step_at?: string | null; assigned_to?: string | null };
  const quiet: QuietDeal[] = [];
  for (let i = 0; i < siteIds.length; i += 100) {
    const chunk = siteIds.slice(i, i + 100).join(',');
    for (let page = 0; page < 25; page++) {
      const q = await svc(`presence_deals?site_id=in.(${chunk})&deleted_at=is.null&converted_client_id=is.null&stage=in.(qualified,proposal,contract)&updated_at=lte.${encodeURIComponent(to)}&select=id,site_id,title,stage,updated_at,next_step_at,assigned_to&order=updated_at.asc,id.asc&limit=200&offset=${page * 200}`).catch(() => null);   // assigned_to: sales item 214
      if (!q || !q.ok || !Array.isArray(q.json)) return { nudged, task_nudges };
      quiet.push(...(q.json as QuietDeal[]));
      if (q.json.length < 200) break;
      if (page === 24) console.error('[deal-nudges] 5,000 quiet deals in one read: the rest wait for a later run');   // PR 712 review S4
    }
  }
  const settingsCache = new Map<string, AutomationSettings>();
  // builder item 735: "a next step planned for today" is the studio's own day. A hundred sites a read, as above
  const zones = new Map<string, string>(), quietSites = [...new Set(quiet.map((d) => d.site_id))];
  for (let i = 0; i < quietSites.length; i += 100) for (const [id, tz] of await studioZones(quietSites.slice(i, i + 100))) zones.set(id, tz);
  const due: QuietDeal[] = [];
  for (const deal of quiet) {
    const auto = await automationSettingsFor(deal.site_id, settingsCache);
    if (auto.deal_nudges && dealNudgeDue(deal, now, auto.deal_nudge_days, localClock(zones.get(deal.site_id), now).ymd)) due.push(deal);
  }
  // this week's nudges, read at once (a read that fails nudges nothing: raiseNotice still keys each one)
  const nudgedThisWeek = new Set<string>();
  for (let i = 0; i < due.length; i += 100) {
    const periods = due.slice(i, i + 100).map((d) => `"${dealFollowupPeriod(d.id, now)}"`).join(',');
    const seen = await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${periods})&select=period&limit=200`).catch(() => null);
    if (!seen || !seen.ok || !Array.isArray(seen.json)) return { nudged, task_nudges };
    for (const r of seen.json as Array<{ period?: string }>) nudgedThisWeek.add(String(r.period || ''));
  }
  const todo = due.filter((d) => !nudgedThisWeek.has(dealFollowupPeriod(d.id, now))).slice(0, limit);
  if (!todo.length) return { nudged, task_nudges };
  const sites = [...new Set(todo.map((d) => d.site_id))];
  const { readNextJobs } = await import('../agency/routes.ts');
  for (const siteId of sites) {
    const mine = todo.filter((d) => d.site_id === siteId);
    const siteQ = await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`);
    const clientId = siteQ.json?.[0]?.client_id;
    if (!clientId) continue;
    // where each one stands, by the rule its page uses; a read that fails says the plain sentence
    const steps = new Map((await readNextJobs(siteId, localClock(zones.get(siteId), now).ymd, new Date(now).toISOString(), mine.map((d) => d.id)).catch(() => null) || []).map((s) => [s.deal_id, s]));
    const days = (await automationSettingsFor(siteId, settingsCache)).deal_nudge_days;
    const told: Array<{ deal: QuietDeal; title: string; body: string }> = [];
    for (const deal of mine) {
      const title = deal.title || 'a deal', body = dealNudgeCopy(steps.get(deal.id), days);
      // one line a deal: last week's goes as this week's comes (a deal quiet for months had one a week)
      const fresh = await raiseNotice({ siteId, clientId, kind: 'deal_followup', period: dealFollowupPeriod(deal.id, now), headline: `Follow up on ${title}`, body });
      if (!fresh) continue;
      nudged++; told.push({ deal, title, body });
      await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(String(clientId))}&kind=eq.deal_followup&status=eq.active&period=like.${encodeURIComponent(dealFollowupPeriodPrefix(deal.id))}*&period=neq.${encodeURIComponent(dealFollowupPeriod(deal.id, now))}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null);
    }
    if (!told.length) continue;
    // Parity with lead follow-ups: a quiet $5k proposal deserves at least the
    // email a fresh $0 lead gets. Send-once (gated on the notice insert above).
    // Sales item 390: one email a person a run, listing theirs, never one a deal (old deals are read now too)
    try {
      const base = appBase();
      const brand = await loadEmailBrand(siteId);
      const safe = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
      const button = (href: string, label: string) => `<p class="cta"><a href="${href}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${label} →</a></p>`;
      // whose email each goes to, as emailOperator decides it (lib/team_owner.ts): a teammate's own to them, the
      // rest together to the business's address, so nobody gets two
      const { teammateAddress } = await import('../lib/team_owner.ts');
      const byOwner = new Map<string, typeof told>();
      for (const t of told) {
        const o = String(t.deal.assigned_to || ''), k = o && (await teammateAddress(siteId, o, { money: true }).catch(() => null)) ? o : '';
        byOwner.set(k, [...(byOwner.get(k) || []), t]);
      }
      for (const [owner, list] of byOwner) {
        const one = list.length === 1 ? list[0] : null;
        const html = one ? `<p>${safe(one.body)}</p>${button(`${base}/pipeline.html?deal=${one.deal.id}`, 'Open the deal')}`
          : `<p>These deals have gone quiet:</p><ul>${list.map((t) => `<li><a href="${base}/pipeline.html?deal=${t.deal.id}">${safe(t.title)}</a>: ${safe(t.body)}</li>`).join('')}</ul>${button(`${base}/pipeline.html`, 'Open Pipeline')}`;
        await emailOperator(siteId, one ? `Follow up on ${one.title}` : `${list.length} deals have gone quiet`, html, 'deal_followup', undefined, { owner: owner || list[0].deal.assigned_to || null, deal: list[0].deal.id }).catch(() => false);   // sales item 214: to the deal's owner
      }
    } catch { /* the notices already carry it */ }
  }
  return { nudged, task_nudges };
}

// ── DEAL TO-DOS & NEXT-STEP DATES: the dates the owner set, finally kept (#8) ─
// presence_deal_tasks rows carry due_date and presence_deals carries
// next_step_at — and NOTHING ever read either: a to-do could sail past its due
// date, a "next step by Friday" could pass, and the studio stayed silent. This
// sweep (it rides the registered deal_nudges step) raises one calm owner notice
// per item and one email per studio per run.
// Deploy-order-tolerant: pre-0108 the table read fails (clean no-op); pre-0127
// the 'deal_task_due' kind fails the CHECK, raiseNotice returns false, no email
// — dormant until Eric applies the SQL, exactly the 0094–0119 posture.
//
// Sales item 222 (the full review of Nov 29 2026) found five faults, all fixed here:
//   · it read the 20 OLDEST overdue rows and never skipped what it had already
//     reminded, so once 20 old ones waited nothing new was ever reminded, and each
//     week turning over sent the same 20 at once. Now it reads the last two weeks of
//     due dates, newest first, leaves out what was already reminded, and sends ONE
//     email per studio listing what is due;
//   · a reminder is keyed by the DUE DATE (dealtask:<id>:<due date>), not the week:
//     one per due date, and a to-do moved to Thursday is reminded on Thursday. Ticking,
//     moving or deleting a to-do clears it (routes/sales.ts), and so does moving, closing,
//     converting or deleting a deal for its next step;
//   · it ran on London's day, so "due today" arrived about 4 pm the day before. It runs
//     on the studio's own day now (lib/studio_clock.ts): "due today" from 9 in the
//     morning on the day, an overdue one as soon as it is seen;
//   · a to-do on a deal that became a customer was never reminded. Only a deal marked
//     Not a fit, or deleted, takes its to-dos quiet now;
//   · these reminders stay out of Needs you (agency/needs_you.ts): the to-do is already a
//     row in My to-dos, and a late next step is a row of its own.

/** Sales item 222: an overdue to-do or next step is reminded once, while it is at most this
 *  many days late; older ones sit in My to-dos and are never caught up in a burst. */
export const TASK_REMIND_WINDOW_DAYS = 14;
const ymdDays = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Is a deal to-do due for a nudge? Due today counts — "due" and "overdue" both
 *  deserve the tap; done/deleted rows never do. `todayIso` is the studio's own day
 *  (sales item 222), a YYYY-MM-DD or a full stamp. Pure. */
export function dealTaskDue(t: { status?: string; due_date?: string | null }, todayIso: string): boolean {
  if (t.status !== 'open' || !t.due_date) return false;
  return String(t.due_date).slice(0, 10) <= todayIso.slice(0, 10);
}

/** Has a deal's next-step date passed without the deal moving? Only open
 *  pipeline stages — a won/lost/converted deal's old date is history. Pure. */
export function nextStepOverdue(d: { stage?: string; next_step_at?: string | null; converted_client_id?: string | null }, todayIso: string): boolean {
  if (!d.next_step_at || d.converted_client_id) return false;
  if (!isOpenDealStage(d.stage)) return false;   // sales item 146: this said `new`, a stage no deal has, so a first-stage deal never got the reminder
  return String(d.next_step_at).slice(0, 10) < todayIso.slice(0, 10);
}

/** Sales item 222: which reminder a to-do is owed now, on the studio's own clock: "today"
 *  from 9 in the morning on its due day, "overdue" once the day has passed (at most
 *  TASK_REMIND_WINDOW_DAYS late), null when it isn't due yet, isn't open, or was already
 *  reminded for this due date. Pure. */
export function dealTaskReminderDue(t: { status?: string; due_date?: string | null }, local: { ymd: string; hour: number }, reminded: boolean): 'today' | 'overdue' | null {
  if (reminded || !dealTaskDue(t, local.ymd)) return null;
  const due = String(t.due_date).slice(0, 10);
  if (due === local.ymd) return morningYet(local) ? 'today' : null;
  return ymdDays(due, local.ymd) <= TASK_REMIND_WINDOW_DAYS ? 'overdue' : null;
}

// the dedupe keys live in lib/notice.ts with every other period shape (the raise site and the clear sites import the same helpers)
export { dealTaskPeriod, dealTaskPeriodPrefix, nextStepPeriod, nextStepPeriodPrefix } from '../lib/notice.ts';
/** Was this item already reminded for this date? Its own key, or (the week-bucketed keys the
 *  sweep wrote before item 222) any key of its prefix raised on or after the date, so the
 *  release sends nothing twice. Pure. */
export function remindedFor(prefix: string, ymd: string, ledger: Array<{ period?: string | null; created_at?: string | null }>): boolean {
  const day = String(ymd || '').slice(0, 10);
  return ledger.some((n) => {
    const p = String(n.period || '');
    if (!p.startsWith(prefix)) return false;
    if (p === prefix + day) return true;
    return /^w\d+$/.test(p.slice(prefix.length)) && String(n.created_at || '').slice(0, 10) >= day;
  });
}

/** PR 707 review M2: how many times a due reminder's email is tried before Needs you says it couldn't go. */
export const REMIND_EMAIL_TRIES = 3;
export interface DueLine { kind: 'today' | 'overdue' | 'step'; title: string; on: string; date: string; owner?: string | null; deal_id?: string | null; period?: string }   // owner, deal_id: sales item 214; period: sales item 359
/** Sales item 222: one email per studio per run, listing what is due ("3 to-dos are due").
 *  Plain words; the date as "Nov 27". Pure. */
export function dueSummaryCopy(lines: DueLine[]): { subject: string; html: string; text: string } {
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (ymd: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd); return m ? `${MON[+m[2] - 1]} ${+m[3]}` : ymd; };
  const one = (l: DueLine) => l.kind === 'step'
    ? `The next step “${esc(l.title)}” on <b>${esc(l.on)}</b> was planned for ${day(l.date)}.`
    : l.kind === 'today' ? `Due today: “${esc(l.title)}” for <b>${esc(l.on)}</b>.`
    : `Overdue since ${day(l.date)}: “${esc(l.title)}” for <b>${esc(l.on)}</b>.`;
  const todos = lines.filter((l) => l.kind !== 'step').length, steps = lines.length - todos;
  const subject = lines.length === 1
    ? (lines[0].kind === 'step' ? `The next step on ${lines[0].on} slipped past its date` : `A to-do is ${lines[0].kind === 'today' ? 'due today' : 'overdue'}: ${lines[0].title}`)
    : !steps ? `${todos} to-dos are due` : !todos ? `${steps} next steps slipped past their dates` : `${todos} to-do${todos === 1 ? '' : 's'} and ${steps} next step${steps === 1 ? '' : 's'} are due`;
  const html = lines.length === 1
    ? `<p>${one(lines[0])} A quick tick, or a new date, keeps it honest.</p>`
    : `<p>These are due:</p><ul>${lines.map((l) => `<li>${one(l)}</li>`).join('')}</ul><p>A quick tick, or a new date, keeps each one honest.</p>`;
  return { subject: subject.slice(0, 160), html, text: lines.map((l) => one(l).replace(/<[^>]+>/g, '')).join('\n') };
}

interface TaskRow { id: string; site_id: string; deal_id: string | null; contact_id?: string | null; client_id?: string | null; title?: string; due_date: string; status?: string; assigned_to?: string | null }
interface StepRow { id: string; site_id: string; title?: string; stage: string; next_step_at: string; next_step?: string; assigned_to?: string | null }
export async function runDealTaskReminders(limit = 20, nowMs = Date.now()): Promise<{ nudged: number; emails: number }> {
  const base = appBase();
  const READ = Math.max(limit, 1) * 25;   // enough of the last two weeks that a full window never starves the newest
  const utc = new Date(nowMs).toISOString().slice(0, 10);
  const shift = (ymd: string, d: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  // the studio's day can be a day either side of London's: read a day wider, decide per studio below
  const from = shift(utc, -(TASK_REMIND_WINDOW_DAYS + 1)), to = shift(utc, 1);
  const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok && Array.isArray(r.json) ? r.json as T[] : []);
  const swallow = () => ({ ok: false, json: null as unknown });

  // ── the candidates: open to-dos due in the window (presence_deal_tasks, 0108), newest first ──
  // sales item 85: since APPLY-0173 a to-do may be for a person, a customer or nobody; before it, the older select
  const tqPath = (cols: string) => `presence_deal_tasks?status=eq.open&deleted_at=is.null&due_date=gte.${from}&due_date=lte.${to}&select=${cols}&order=due_date.desc&limit=${READ}`;
  // sales item 214: each to-do's owner (0199) rides along, so its reminder goes to them
  let tq = await svc(tqPath('id,site_id,deal_id,contact_id,client_id,title,due_date,assigned_to')).then((r) => (r && r.ok ? r : svc(tqPath('id,site_id,deal_id,contact_id,client_id,title,due_date')))).catch(swallow);
  const tasks = rowsOf<TaskRow>(tq);
  // ── passed next-step dates in the window (presence_deals.next_step_at, 0089) ──
  const dq = await svc(`presence_deals?deleted_at=is.null&converted_client_id=is.null&${OPEN_DEAL_STAGES_FILTER}&next_step_at=not.is.null&next_step_at=gte.${from}&next_step_at=lte.${to}&select=id,site_id,title,stage,next_step_at,next_step,assigned_to&order=next_step_at.desc&limit=${READ}`).catch(swallow);   // assigned_to: sales item 214
  const steps = rowsOf<StepRow>(dq);
  const trash = await theTrash();
  if (!trash) return { nudged: 0, emails: 0 };   // builder item 750
  const siteIds = [...new Set([...tasks.map((t) => t.site_id), ...steps.map((d) => d.site_id)].filter((id) => id && !trash.sites.has(String(id))))];
  if (!siteIds.length) return { nudged: 0, emails: 0 };

  // what was already reminded (one read for every studio), the studios' clocks and owners, the deals, people and customers named
  const since = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString();
  const IN = (ids: string[]) => ids.map((x) => encodeURIComponent(x)).join(',');
  const dealIds = [...new Set(tasks.map((t) => t.deal_id).filter((x): x is string => !!x))];
  const contactIds = [...new Set(tasks.map((t) => t.contact_id).filter((x): x is string => !!x))];
  const clientIds = [...new Set(tasks.map((t) => t.client_id).filter((x): x is string => !!x))];
  const [ledgerQ, zones, sitesQ, dealsQ, contactsQ, clientsQ] = await Promise.all([
    svc(`presence_plan_notices?kind=eq.deal_task_due&site_id=in.(${IN(siteIds)})&created_at=gte.${encodeURIComponent(since)}&select=site_id,period,created_at&limit=5000`).catch(swallow),
    studioZones(siteIds),
    svc(`presence_sites?id=in.(${IN(siteIds)})&select=id,client_id`).catch(swallow),
    dealIds.length ? svc(`presence_deals?id=in.(${IN(dealIds)})&select=id,site_id,title,stage,converted_client_id,deleted_at`).catch(swallow) : Promise.resolve({ ok: true, json: [] }),
    contactIds.length ? svc(`presence_contacts?id=in.(${IN(contactIds)})&deleted_at=is.null&select=id,site_id,name,email`).catch(swallow) : Promise.resolve({ ok: true, json: [] }),
    clientIds.length ? svc(`clients?id=in.(${IN(clientIds)})&select=id,name,email`).catch(swallow) : Promise.resolve({ ok: true, json: [] }),
  ]);
  if (!ledgerQ.ok) return { nudged: 0, emails: 0 };   // can't tell what was already sent: send nothing rather than twice
  const ledger = rowsOf<{ site_id: string; period: string; created_at: string }>(ledgerQ);
  const ownerOf = new Map(rowsOf<{ id: string; client_id: string | null }>(sitesQ).map((s) => [String(s.id), String(s.client_id || '')]));
  const dealOf = new Map(rowsOf<{ id: string; site_id: string; title?: string; stage?: string; converted_client_id?: string | null; deleted_at?: string | null }>(dealsQ).map((d) => [String(d.id), d]));
  const contactOf = new Map(rowsOf<{ id: string; site_id: string; name?: string; email?: string }>(contactsQ).map((c) => [String(c.id), c]));
  const clientOf = new Map(rowsOf<{ id: string; name?: string; email?: string }>(clientsQ).map((c) => [String(c.id), c]));

  let nudged = 0, emails = 0, spent = 0;   // spent: this run's limit, what went out (PR 707 review M2)
  for (const siteId of siteIds) {
    const clientId = ownerOf.get(siteId) || '';
    if (!clientId) continue;
    const local = localClock(zones.get(siteId), nowMs);   // the studio's own day and hour (sales item 222)
    const mine = ledger.filter((n) => n.site_id === siteId);
    const lines: DueLine[] = [];
    for (const t of tasks.filter((x) => x.site_id === siteId)) {
      if (spent + lines.length >= limit) break;
      const kind = dealTaskReminderDue({ status: 'open', due_date: t.due_date }, local, remindedFor(dealTaskPeriodPrefix(t.id), t.due_date, mine));
      if (!kind) continue;
      let onWhat = '';
      if (t.deal_id) {
        const deal = dealOf.get(String(t.deal_id));
        if (!deal || deal.site_id !== siteId || deal.deleted_at || deal.stage === 'lost') continue;   // only Not a fit or deleted takes a deal's to-dos quiet (item 222: a customer's deal still works)
        onWhat = String(deal.title || 'a deal').slice(0, 80);
      } else if (t.contact_id) {
        const c = contactOf.get(String(t.contact_id));
        if (!c || c.site_id !== siteId) continue;                                                // a person taken off the list: their to-dos go quiet too
        onWhat = String(c.name || c.email || 'a contact').slice(0, 80);
      } else if (t.client_id) {
        const k = clientOf.get(String(t.client_id));
        onWhat = String((k && (k.name || k.email)) || 'a customer').slice(0, 80);
      } else onWhat = 'your own list';
      const title = String(t.title || 'a to-do').slice(0, 80);
      const due = String(t.due_date).slice(0, 10);
      const overdue = kind === 'overdue';
      const fresh = await raiseNotice({
        siteId, clientId, kind: 'deal_task_due', period: dealTaskPeriod(t.id, due), push: false,
        headline: `${overdue ? 'Overdue' : 'Due today'} — ${title} (${onWhat})`,
        body: `You set this to-do ${overdue ? `for ${due} and it hasn’t been marked done` : 'for today'}. Tick it off or move the date so nothing slips.`,
      });
      if (fresh) lines.push({ kind, title, on: onWhat, date: due, owner: t.assigned_to || null, period: dealTaskPeriod(t.id, due) });
    }
    for (const d of steps.filter((x) => x.site_id === siteId)) {
      if (spent + lines.length >= limit) break;
      const when = String(d.next_step_at).slice(0, 10);
      if (!nextStepOverdue({ stage: d.stage, next_step_at: when, converted_client_id: null }, local.ymd)) continue;
      if (ymdDays(when, local.ymd) > TASK_REMIND_WINDOW_DAYS || remindedFor(nextStepPeriodPrefix(d.id), when, mine)) continue;
      const dealTitle = String(d.title || 'a deal').slice(0, 80);
      const step = String(d.next_step || '').slice(0, 100);
      const fresh = await raiseNotice({
        siteId, clientId, kind: 'deal_task_due', period: nextStepPeriod(d.id, when), push: false,
        headline: `The next step date passed — ${dealTitle}`,
        body: `${step ? `“${step}” was` : 'The next step you set was'} planned for ${when} and the deal hasn’t moved since. Do it now, or set a new date so nothing drifts.`,
      });
      if (fresh) lines.push({ kind: 'step', title: step || 'the next step', on: dealTitle, date: when, owner: d.assigned_to || null, deal_id: d.id, period: nextStepPeriod(d.id, when) });
    }
    if (!lines.length) continue;
    nudged += lines.length; spent += lines.length;
    // ONE email per studio per run (sales item 222), and one tap on the phone. Sales item 214: one per
    // person, each about their own to-dos and next steps. A teammate's own go to them; the business
    // owner's own, the ones nobody owns and any whose owner is no longer on the team all go to the
    // business's address, together, so that address gets one email, never two (the same rule
    // emailOperator sends by: lib/team_owner.ts teammateAddress).
    const { teammateAddress } = await import('../lib/team_owner.ts');
    const mates = new Set<string>();
    for (const o of new Set(lines.map((l) => String(l.owner || '')).filter(Boolean))) if (await teammateAddress(siteId, o).catch(() => null)) mates.add(o);
    const byOwner = new Map<string, DueLine[]>();
    for (const l of lines) { const k = l.owner && mates.has(String(l.owner)) ? String(l.owner) : ''; byOwner.set(k, [...(byOwner.get(k) || []), l]); }
    for (const [owner, mine] of byOwner) {
      const copy = dueSummaryCopy(mine);
      // the button opens where they are: a lone next step its deal, only next steps Pipeline, else the To-dos page
      const onlySteps = mine.every((l) => l.kind === 'step');
      const loneStep = mine.length === 1 && onlySteps && mine[0].deal_id ? mine[0] : null;
      const cta = loneStep ? { label: 'Open the deal', href: `${base}/pipeline.html?deal=${loneStep.deal_id}` } : onlySteps ? { label: 'Open Pipeline', href: `${base}/pipeline.html` } : { label: 'Open your to-dos', href: `${base}/todos.html` };
      const ok = await emailOperator(siteId, copy.subject, copy.html, 'deal_task_due', cta, { owner: owner || null }).catch(() => false);
      // the tap goes to the same person: a teammate's to their own phones, the business's to the business's
      // (the site's), so nobody's phone shows someone else's list. It goes whether or not the email did.
      try {
        const { pushToSite, pushToPerson } = await import('../routes/push.ts');
        const tap = { title: cutAtWord(copy.subject, 80), body: cutAtWord(copy.text, 140), url: cta.href, tag: 'notice:deal_task_due' };
        (owner ? pushToPerson(owner, tap) : pushToSite(siteId, tap)).catch(() => {});
      } catch { /* a tap is best-effort */ }
      if (ok) { emails++; await clearNoticePrefix(clientId, 'reminder_email_failed', todoMailPeriodPrefix(siteId, owner)); continue; }   // builder item 905: theirs get through again, so that line goes
      // Sales item 359 (review Dec 13, 03 #13; PR 707 review M2): the email didn't go. What this run marked
      // "reminded" is set aside as a numbered try (hidden), so the next run raises it again and tries the
      // email again; after REMIND_EMAIL_TRIES the marks stay, and Needs you says the reminders couldn't be
      // emailed (a studio with no address, or a bounced one, never gets better). The lines that didn't go
      // out don't count against this run's limit, so one studio never holds up the others' reminders.
      spent -= mine.length;
      // the earlier tries, read at once (a read that fails tries nothing more: the marks stay)
      const pq = await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_task_due&period=like.${encodeURIComponent('retry:*')}&select=period&limit=1000`).catch(() => null);
      const prior = pq && pq.ok && Array.isArray(pq.json) ? (pq.json as Array<{ period?: string }>).map((x) => String(x.period || '')) : null;
      const tries = (period: string) => prior ? prior.filter((x) => x.endsWith(`:${period}`)).length : REMIND_EMAIL_TRIES;
      let gaveUp = false;
      for (const l of mine) {
        const period = String(l.period || '');
        if (!period) continue;
        const n = tries(period);
        if (n + 1 >= REMIND_EMAIL_TRIES) { gaveUp = true; continue; }
        await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_task_due&period=eq.${encodeURIComponent(period)}`, { method: 'PATCH', body: JSON.stringify({ period: `retry:${n + 1}:${period}`, status: 'dismissed' }) }).catch(() => null);
      }
      // builder item 905: a line for each person, a teammate's by name, saying which address and where it is changed
      if (gaveUp) {
        const whose = owner ? `${(await teammateAddress(siteId, owner).catch(() => null))?.name.slice(0, 60) || 'A teammate'}’s` : 'Your';
        await raiseNotice({ siteId, clientId, kind: 'reminder_email_failed', period: todoMailPeriod(siteId, owner, local.ymd), push: false,
          headline: `${whose} to-do reminders couldn’t be emailed`,
          body: owner ? 'Check their email address in Settings, Team. The to-dos themselves are on the To-dos page.' : 'Check the email address in Settings. The to-dos themselves are on your To-dos page.' }).catch(() => false);
      }
    }
  }
  return { nudged, emails };
}

// Three notes to the studio, once a day each: a support request that waits, a plan that renews, an agreement that ends. They
// load when their turn comes (commerce/studio_notes.ts), not with the 15-minute job (sales item 475)
const notes = () => import('./studio_notes.ts');
export async function runSupportAging(limit = 20): Promise<{ nudged: number; failures?: number }> { return (await notes()).runSupportAging(limit); }
export async function runRenewalReminders(limit = 50): Promise<{ reminded: number; failures?: number }> { return (await notes()).runRenewalReminders(limit); }
export async function runAgreementRenewalReminders(limit = 50): Promise<{ reminded: number; failures?: number }> { return (await notes()).runAgreementRenewalReminders(limit); }

// ── MONEY FOLLOW-UPS: unpaid invoices/deposits get ONE gentle reminder ────────
// presence_invoices rows carry due_date and a stored payment link, but nothing
// ever swept them — an unpaid deposit simply sat. One reminder per invoice
// (send-once via the notices dedupe), re-using the stored Stripe link, to the
// deal's contact; the owner gets the notice on the same rail.
/** Item 209: how many open invoices the reminder sweep reads at once, and at most how many pages a run. */
export const INVOICE_PAGE = 200, INVOICE_PAGES = 25;
export async function runInvoiceReminders(limit = 20, nowMs = Date.now()): Promise<{ reminded: number; failures?: number }> {
  // Studio audit 2026-10, change 10: three reminders per invoice (−7 · due · +N),
  // behind the per-site switch "Remind unpaid invoices …" (benchmark item 6),
  // default OFF (migration 0134). invoiceReminderSlot is the pure schedule; the
  // notice ledger is the send-once gate per leg.
  // Sales item 152 (Nov 22 2026 review): each leg is judged on the STUDIO's own day and goes
  // out in its morning (lib/studio_clock.ts), the way recurring invoices do. The UTC day took
  // "Due today" out at about 4 pm the day before in Burbank. The read takes all made before now; the
  // sweep keeps those made before the studio's own today (builder item 735: London's left out one from 6 pm).
  // A payment that is PROCESSING (ACH settling — processing_since, migration
  // 0132) is not unpaid: nudging that client would be wrong. Tolerant: before
  // the migration the filter 400s, so fall back to the pre-0132 query.
  const COLS = 'id,site_id,deal_id,title,amount_cents,purpose,stripe_url,due_date,created_at,status';
  // Item 209 (review file 06, finding 63): the open invoices a page at a time, oldest
  // first, until `limit` reminders were tried or every one was looked at. One read of
  // 200 used to be all of it, so an old invoice that had had all its reminders kept its
  // place at the front for good, and a newer one past the 200th was never reminded.
  const TAIL = (page: number) => `&created_at=lt.${encodeURIComponent(new Date(nowMs).toISOString())}&order=created_at.asc,id.asc&limit=${INVOICE_PAGE}&offset=${page * INVOICE_PAGE}`;
  // Sales items 116 and 118 (migration 0188): first_sent_at is the day reminders count
  // from, and an invoice whose link was cleared (link_gen > 0: a bounced bank payment,
  // a part payment, an Undo) is still owed, so it stays in the sweep and gets its fresh
  // link here if nothing made one yet. Before 0188 the read is refused → the old one.
  // Sales item 481: and one that went out before it ever had a link (a deposit sent with its agreement while Stripe didn't
  // answer). It was never read here, though the studio reads that reminders go on their own.
  const READS = [
    // sales item 460 (APPLY-0452): whether it is a plan's part that goes by itself
    `presence_invoices?status=eq.open&deleted_at=is.null&payment_for=is.null&or=(stripe_url.not.is.null,link_gen.gt.0,first_sent_at.not.is.null)&processing_since=is.null&select=${COLS},first_sent_at,link_gen,description,currency,late_fee_cents,lines,client_says_paid,stripe_payment_link_id,late_fee_waived_at,number,send_on_due`,
    // sales items 224, 226 (APPLY-0297): a waived late fee, and the invoice's number for the fee's email
    `presence_invoices?status=eq.open&deleted_at=is.null&payment_for=is.null&or=(stripe_url.not.is.null,link_gen.gt.0,first_sent_at.not.is.null)&processing_since=is.null&select=${COLS},first_sent_at,link_gen,description,currency,late_fee_cents,lines,client_says_paid,stripe_payment_link_id,late_fee_waived_at,number`,
    // sales items 167, 172 (APPLY-0250): the late fee already added, the lines it rides on, and what the client told us
    `presence_invoices?status=eq.open&deleted_at=is.null&payment_for=is.null&or=(stripe_url.not.is.null,link_gen.gt.0,first_sent_at.not.is.null)&processing_since=is.null&select=${COLS},first_sent_at,link_gen,description,currency,late_fee_cents,lines,client_says_paid,stripe_payment_link_id`,
    `presence_invoices?status=eq.open&deleted_at=is.null&payment_for=is.null&or=(stripe_url.not.is.null,link_gen.gt.0,first_sent_at.not.is.null)&processing_since=is.null&select=${COLS},first_sent_at,link_gen,description,currency`,
    `presence_invoices?status=eq.open&deleted_at=is.null&stripe_url=not.is.null&processing_since=is.null&select=${COLS}`,
    `presence_invoices?status=eq.open&deleted_at=is.null&stripe_url=not.is.null&select=${COLS}`,
  ];
  type Candidate = { id: string; site_id: string; deal_id: string | null; title?: string; description?: string; currency?: string; amount_cents: number; purpose: string; stripe_url: string | null; due_date?: string | null; created_at: string; first_sent_at?: string | null; link_gen?: number; status?: string; processing_since?: string | null; late_fee_cents?: number; lines?: unknown; client_says_paid?: unknown; stripe_payment_link_id?: string | null; late_fee_waived_at?: string | null; number?: number | null; agreement_signed?: boolean; send_on_due?: boolean; due_moved?: boolean };
  let read = 0, minted = 0, tried = 0, reminded = 0;
  const unread = new Set<string>();   // sales item 460: what waits for an answer. The job hears of it (routes/system.ts), so it is asked again within the quarter hour, and nothing waits for good unnoticed
  const trash = await theTrash();
  if (!trash) return { reminded, failures: 1 };   // builder item 750; said, as everything that waits here
  const feeToldToday = new Set<string>();   // sales item 224: the client just had the late fee's email; that day's reminder waits a day
  const settingsCache = new Map<string, AutomationSettings>();
  // one page: a link made where one is missing, then the legs due today, sent
  const sweep = async (page: Candidate[]) => {
    const zones = await studioZones(page.map((c) => String(c.site_id)));
    // builder item 750: a client in the Trash gets no reminder and no late fee (its email tells them), so nothing is spent and it goes on once they're restored
    const candidates = page.filter((c) => { const z = zones.get(String(c.site_id)); return dayIn(c.created_at, z) < localClock(z, nowMs).ymd && !trash.sites.has(String(c.site_id)) && !trash.deals.has(String(c.deal_id)); });
    // An owed invoice with no link gets one first, whatever the reminder switch says:
    // the client's Pay button needs it too. (Normally the route that cleared the link
    // made the new one there and then; this is the net under it.)
    for (const inv of candidates) {
      // sales item 322: never one that never went out (a draft): its link is made when it is sent
      if (inv.stripe_url || !inv.first_sent_at || minted >= limit) continue;
      minted++;
      const { mintPayLink, firstPayLink } = await import('../lib/pay_link.ts');
      if (Number(inv.link_gen) > 0) inv.stripe_url = await mintPayLink(inv);
      else inv.stripe_url = await firstPayLink(inv, nowMs).catch(() => { unread.add(String(inv.id)); return null; });   // sales item 481
    }
    // sales item 475: the day one went out can be missing though it went: its save got no answer. The deal's history has that day.
    // Without it the reminders counted from the day it was made, which can be weeks before
    const undated = candidates.filter((c) => c.first_sent_at === null && c.stripe_url && c.deal_id && c.send_on_due !== true);
    const went = undated.length ? await (await import('../lib/pay_link.ts')).daysTheyWent(undated).catch(() => null) : new Map<string, string>();
    for (const c of undated) if (went?.has(c.id)) c.first_sent_at = went.get(c.id);
    const moved = (await import('../lib/due_moved.ts')).movedFirst(candidates, nowMs);
    const agreed = (await import('../lib/deposit_agreement.ts')).signedFirst(candidates, (id) => unread.add(id));   // sales item 417: a deposit waits for its agreement
    // Which leg (if any) each invoice is on today — only for sites with the switch on.
    const due: Array<{ inv: typeof candidates[number]; slot: InvoiceReminderSlot }> = [];
    for (const inv of candidates) {
      if (!inv.stripe_url) continue;
      if (!went && undated.includes(inv)) { unread.add(String(inv.id)); continue; }
      if (inv.send_on_due === true && !inv.first_sent_at && !(Number(inv.link_gen) > 0)) continue;   // sales item 460: a part whose link is made and that never went out isn't late; it goes first (runPlanPartsByThemselves)
      if (saidPaidPauses(inv.client_says_paid)) continue;   // sales items 172, 226: the client says they paid; reminders pause until the studio confirms or says not received (not after two Not received)
      const local = localClock(zones.get(String(inv.site_id)), nowMs);
      if (!morningYet(local)) continue;   // sales item 152: not before 9 in the studio's morning
      if (!(await moved(inv, local.ymd, zones.get(String(inv.site_id))))) { unread.add(String(inv.id)); continue; }   // sales item 468: a due date moved to a day that had passed
      // sales items 167, 224: the late fee, once, N days after the due date, as a line with a fresh pay
      // link, and the client is told. Only from the read that can see a waived fee (APPLY-0297).
      const fee = (read <= 1 && await addLateFee(inv, local.ymd, zones.get(String(inv.site_id)), settingsCache, nowMs).catch(() => 'unread' as const)) || await feeUntold(inv, local.ymd).catch(() => 'unread' as const);
      if (fee === 'unread') unread.add(String(inv.id));
      // Dec 13 2026 review, L03 #11 (sales item 341): the hold above lived in memory for one run, so the next run, an
      // hour later, sent the overdue reminder the same morning as the fee's email. The fee's own line says the day it
      // was added (the studio's day), and that day's reminder waits for the next
      if (fee || feeAddedOn((inv as { lines?: unknown }).lines) === local.ymd) feeToldToday.add(String(inv.id));
      if (inv.purpose === 'deposit' && !(await agreed(inv, await automationSettingsFor(inv.site_id, settingsCache), local.ymd, zones.get(String(inv.site_id))))) continue;
      const auto = await automationSettingsFor(inv.site_id, settingsCache);
      if (auto === AUTOMATION_DEFAULTS) unread.add(String(inv.id));   // not read (a studio without any has a copy of its own)
      if (!auto.invoice_reminders) continue;
      const slot = invoiceReminderSlot(inv, local.ymd, auto.invoice_remind_after_days, auto.invoice_overdue_repeat, zones.get(String(inv.site_id)));
      if (slot) due.push({ inv, slot });
    }
    // Drop already-sent legs up front (the wide window + filter avoids the
    // starvation the old once-ever sweep had). The legacy once-ever key
    // `invremind:<id>` counts as the after-leg done. The again-leg (item 87) also
    // reads the after-leg's row: it goes a week after that one went, and when the
    // after-leg never went (the switch came on late) that one goes first.
    let fresh: Array<{ inv: Candidate; slot: InvoiceReminderSlot; to?: import('../lib/goes_by_itself.ts').Who }> = due;
    if (due.length) {
      // Sales item 351 (review L03 #13): asked 50 invoices at a time (three keys each made an address of about
      // 30,000 characters at 200), and a read that fails stops this page: it threw on `.map` of the error, and
      // every reminder after it in the run was lost
      const doneAt = new Map<string, string>();
      // Sales item 425: and a reminder by hand that same day; 35 at a time now, with that key more
      const byHand = (inv: Candidate) => handReminderPeriod(inv.id, localClock(zones.get(String(inv.site_id)), nowMs).ymd);
      for (let i = 0; i < due.length; i += 35) {
        const periods = due.slice(i, i + 35).map(({ inv, slot }) => `"${invoiceReminderPeriod(inv.id, slot)}","${byHand(inv)}"${slot === 'after' || slot === 'again' ? `,"invremind:${inv.id}","${invoiceReminderPeriod(inv.id, 'after')}"` : ''}`).join(',');
        const seen = await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${periods})&select=period,created_at&limit=200`).catch(() => null);
        if (!seen || !seen.ok || !Array.isArray(seen.json)) { unread.add('sent before'); return; }
        for (const r of seen.json as Array<{ period: string; created_at?: string }>) doneAt.set(r.period, String(r.created_at || ''));
      }
      fresh = due.map(({ inv, slot }) => ({ inv, slot: legLeft(inv.id, slot, doneAt, nowMs) }))
        .filter((x): x is { inv: typeof candidates[number]; slot: InvoiceReminderSlot } => x.slot !== null)
        .filter(({ inv }) => !feeToldToday.has(String(inv.id)) && !doneAt.has(byHand(inv)));   // sales items 224, 425: one email a day
      // sales item 417: who each goes to. None to somebody taken off the contact list, and none on a read that failed
      fresh = await (await import('../lib/goes_by_itself.ts')).mayRemind(fresh, limit - tried, (inv) => unread.add(String(inv.id)));
    }
    tried += fresh.length;
    for (const { inv, slot, to } of fresh) {
      const siteQ = await svc(`presence_sites?id=eq.${inv.site_id}&select=client_id&limit=1`).catch(() => null);
      if (!siteQ?.ok) { unread.add(String(inv.id)); continue; }
      const clientId = siteQ.json?.[0]?.client_id;
      if (!clientId) continue;
      const amount = '$' + ((Number(inv.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const what: 'deposit' | 'invoice' = inv.purpose === 'deposit' ? 'deposit' : 'invoice';
      const undated = ymdOf(inv.due_date) ? false : inv.agreement_signed ? 'signed' : true;
      const was = dueWas(ymdOf(inv.due_date), localClock(zones.get(String(inv.site_id)), nowMs).ymd);   // sales item 416
      // Discover the client email FIRST — the notice must tell the truth about
      // whether a nudge actually went out (and never burn the once-ever dedupe
      // on a claim that didn't happen). The client is the invoice's deal contact, read above (mayRemind).
      const email = to?.email || '';
      // The earlier legs are the CLIENT's business: a silent ledger row (the
      // send-once gate) and the email. The after-leg is the one the OPERATOR
      // hears — an active "Still unpaid" row on the bell, as before.
      const operatorHears = slot === 'after';
      if (!operatorHears && !email) continue;   // nothing to send and nobody to tell — wait for the after-leg
      const brand = await loadEmailBrand(inv.site_id);
      if (brand.unread) { unread.add(String(inv.id)); continue; }   // sales item 479: before the claim, so the next run sends it, in the studio's own name
      const period = invoiceReminderPeriod(inv.id, slot);
      const created = await raiseNoticeDetailed({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: invoiceReminderPeriod(inv.id, slot), headline: operatorHears ? `Still unpaid — ${inv.title || what} (${amount})` : `${slot === 'again' ? 'Second reminder sent' : 'Reminder sent'} — ${inv.title || what} (${amount})`, body: invoiceReminderOperatorBody(slot, !!email, undated, (await automationSettingsFor(inv.site_id, settingsCache)).invoice_overdue_repeat, !!was, !undated && dayIn(inv.first_sent_at, zones.get(String(inv.site_id))) > String(ymdOf(inv.due_date)) && (inv.due_moved ? 'overdue' : 'first')), status: operatorHears ? 'active' : 'dismissed' });
      if (created === 'failed') unread.add(String(inv.id));
      if (created !== 'created') continue;   // this leg already went — never nag
      if (!email) { reminded++; continue; }   // the studio was told there is nobody to email
      // Sales item 118: the row above is only the CLAIM (so two sweeps can't both email).
      // The email is awaited, and a reminder counts as sent only once it left. It used to
      // be fired and forgotten: a bounce or an outage still read "We nudged the client",
      // and that reminder was never tried again.
      let sent = false;
      const result: SendResult = {};
      try {
        const words = (await automationSettingsFor(inv.site_id, settingsCache)).invoice_reminder_words;   // sales item 239: in the studio's own words, when it wrote some
        const copy = invoiceReminderCopy(slot, what, amount, String(inv.title || ''), undated, Number(inv.late_fee_cents) || 0, words, was);   // sales item 167: the fee, announced
        const btn = `<a href="${inv.stripe_url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay ${amount} securely →</a>`;
        // Sales item 92: a reminder offers more than "pay": the invoice itself, and a reply
        const { docLinkFor } = await import('../routes/sales.ts');
        const doc = await docLinkFor('invoice', inv.id, inv.site_id).catch(() => null);
        const more = invoiceReminderMore(doc, brand.accentDark);
        // Sales item 74: money they owe always reaches them (critical, so no unsubscribe on it); their answer lands in the Inbox
        // Sales item 237: a reminder is not kept in the outbox (a reminder that waits a day is noise, and it
        // could carry an old link or amount). One that doesn't go comes off below, and the next sweep sends a fresh one.
        sent = await sendEmail(email, copy.subject, `<p>${copy.line}</p><p class="cta">${btn}</p>${more}`, brand, { critical: true, asBusiness: true, siteId: inv.site_id, result, key: reminderKey(period, email) }).catch(() => false);
      } catch { sent = false; }
      const failedPeriod = invoiceReminderFailedPeriod(inv.id, slot);
      const came = cameOf(sent, result);
      if (came === 'sent') {
        reminded++;
        await clearNotice(clientId, 'deal_followup', failedPeriod).catch(() => {});   // an earlier try that failed is history now
        continue;
      }
      // It did not leave: the claim comes off, so the next sweep tries this leg again,
      // and the studio is told once, in words that are true. Sales item 422: with no clear answer
      // it may have gone. The next sweep's try has the same key, so no second one can arrive.
      const again = await unclaim(clientId, 'deal_followup', period);   // sales item 478: it may stay on, and then nothing tries again
      await raiseNotice({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: invoiceReminderFailedPeriod(inv.id, slot), ...(came === 'unsure'
        ? { headline: `Reminder may have gone — ${inv.title || what} (${amount})`, body: `The email service gave no clear answer, so our reminder may have gone or not. ${again ? 'We ask again on the next run, and they never get it twice.' : 'It isn’t tried again. If it matters, send them a personal note.'}` }
        : { headline: `Reminder didn’t send — ${inv.title || what} (${amount})`, body: `Our reminder email to the client didn’t go out. ${again ? 'We’ll try again on the next run.' : 'It isn’t tried again, so press Remind now on the invoice.'} If their address is wrong, fix it on the contact, or send them a personal note.` }) });
    }
  };
  for (let page = 0; page < INVOICE_PAGES && tried < limit; page++) {
    let q = await svc(READS[read] + TAIL(page));
    if (!q.ok && q.status !== 400) { unread.add('list'); break; }   // 400 is a column this database doesn't have. Busy isn't: with fewer columns a part that never went out would pass for a late one (sales item 460)
    while (!q.ok && page === 0 && read < READS.length - 1) q = await svc(READS[++read] + TAIL(page));
    if (!q.ok || !Array.isArray(q.json)) break;
    await sweep(q.json as Candidate[]);
    if (q.json.length < INVOICE_PAGE) break;
  }
  if ((await runPlanPartsByThemselves(nowMs, limit).catch(() => ({ failures: 1 }))).failures) unread.add('parts');   // sales item 238: a plan's parts set to go by themselves
  if ((await runDraftInvoiceNudges(nowMs, limit).catch(() => ({ failures: 1 }))).failures) unread.add('send it');   // sales item 141: "Part 2 is due Friday. Send it?"
  await (await import('../lib/goes_by_itself.ts')).tidyRemoved();   // sales item 417: "Reminders to … have stopped" goes once it isn't so
  return { reminded, ...(unread.size ? { failures: unread.size } : {}) };
}

// ── An invoice nobody sent, whose date is near (sales item 141, Nov 22 2026 review) ──
// The later parts of a payment plan, an estimate billed as an invoice and a plan set
// up on the deal are all made unsent, and nothing ever sent them: no email on the
// date, no reminder (reminders skip an invoice with no link) and no word to the
// studio until it read Overdue. Three days before such an invoice's date the studio
// gets one line: "Send your invoice: $1,000, Part 2 of 3, written but not sent yet, due Nov 20".
// The line is keyed by the invoice and its date, so it is raised once; sending or
// voiding the invoice takes its reminder prefix down like every other invoice line.
export const DRAFT_NUDGE_DAYS = 3;
/** Is a draft's date close enough to ask about: within DRAFT_NUDGE_DAYS ahead, or already
 *  passed (an unsent part never stops mattering). Pure. */
export function draftNudgeDue(inv: { due_date?: unknown; status?: unknown; stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown; processing_since?: unknown; payment_for?: unknown }, localYmd: string): boolean {
  if (!invoiceNotSent(inv) || inv.payment_for) return false;
  const due = ymdOf(inv.due_date);
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(localYmd)) return false;
  return daysFromTo(localYmd, due) <= DRAFT_NUDGE_DAYS;
}
/** "Nov 20", with the year when it isn't this one. The line is raised once and stays until the invoice goes, so
 *  "is due Friday" was wrong by the next week (builder item 818). Pure. */
export function draftDueDay(dueYmd: string, localYmd: string): string {
  const when = new Date(Date.parse(dueYmd + 'T00:00:00Z'));
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][when.getUTCMonth()]} ${when.getUTCDate()}${dueYmd.slice(0, 4) !== localYmd.slice(0, 4) ? ' ' + dueYmd.slice(0, 4) : ''}`;
}
export const draftNudgePeriod = (invoiceId: string, dueYmd: string): string => `invremind:${invoiceId}:draft:${dueYmd}`;
/** What the studio reads: the sentence Home and Plan my week use for it (builder item 818). Pure. */
export function draftNudgeCopy(title: string, amount: string, dueYmd: string, localYmd: string): { headline: string; body: string } {
  const words = notSentWords({ amount, name: title, due: draftDueDay(dueYmd, localYmd) });
  return {
    headline: words.charAt(0).toUpperCase() + words.slice(1),
    body: 'It has no pay link yet and the client hasn’t seen it. Open the deal and press Send on it, or void it if it isn’t needed.',
  };
}
export async function runDraftInvoiceNudges(nowMs = Date.now(), limit = 20): Promise<{ raised: number; failures?: number }> {
  // the widest net any zone can need: dated up to four UTC days ahead; the local check decides
  const to = new Date(nowMs + (DRAFT_NUDGE_DAYS + 1) * 86400_000).toISOString().slice(0, 10);
  // Sales item 351 (review L03 #6b): every unsent invoice in the net, a page at a time, less the ones already asked
  // about. It read the 100 oldest by date, and the ones already asked about (never sent, never voided) kept
  // their places for good, so past 100 of them a newer part was never asked about.
  const read = (cols: string, page: number) => svc(`presence_invoices?status=eq.open&deleted_at=is.null&stripe_url=is.null&first_sent_at=is.null&link_gen=eq.0&processing_since=is.null&payment_for=is.null&due_date=not.is.null&due_date=lte.${to}&select=${cols}&order=due_date.asc,id.asc&limit=200&offset=${page * 200}`).catch(() => ({ ok: false, status: 0, json: null }));
  const cols = 'id,site_id,deal_id,title,amount_cents,purpose,due_date,status,stripe_url,first_sent_at,link_gen,processing_since,payment_for';
  type Draft = { id: string; site_id: string; deal_id?: string | null; title?: string; amount_cents?: unknown; purpose?: string; due_date: string; send_on_due?: unknown };
  const all: Draft[] = [];
  let withSend = true;
  for (let page = 0; page < 5; page++) {
    let q = withSend ? await read(cols + ',send_on_due', page) : await read(cols, page);   // sales item 238 (APPLY-0452): a part that goes by itself is never asked about
    if (q.status === 400 && page === 0 && withSend) { withSend = false; q = await read(cols, page); }   // only a database without that column: busy, it asked about a part that goes by itself (sales item 460)
    if (!q.ok && q.status !== 400) return { raised: 0, failures: 1 };   // nobody answered: the next run asks
    if (!q.ok || !Array.isArray(q.json)) { if (page === 0) return { raised: 0 }; break; }   // before APPLY-0188 there is no such column, and nothing to ask
    all.push(...(q.json as Draft[]));
    if (q.json.length < 200) break;
    if (page === 4) console.error('[draft-nudges] 1,000 unsent invoices in one read: the rest wait for a later run');   // PR 712 review S4
  }
  const asked = new Set<string>();
  for (let i = 0; i < all.length; i += 100) {
    const periods = all.slice(i, i + 100).map((d) => `"${draftNudgePeriod(d.id, ymdOf(d.due_date) || '')}"`).join(',');
    const seen = await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${periods})&select=period&limit=200`).catch(() => null);
    if (!seen || !seen.ok || !Array.isArray(seen.json)) return { raised: 0, failures: 1 };   // a read that fails asks nothing
    for (const r of seen.json as Array<{ period?: string }>) asked.add(String(r.period || ''));
  }
  const drafts = all.filter((d) => d.send_on_due !== true && !asked.has(draftNudgePeriod(d.id, ymdOf(d.due_date) || '')));
  if (!drafts.length) return { raised: 0 };
  const zones = await studioZones(drafts.map((d) => String(d.site_id)));
  const siteClient = new Map<string, string>();
  // sales item 400: a plan's later payment isn't asked about while the deal waits for their signature or their first
  // payment, by the rule Home and the deal's own next step go by. When it can't be told, that studio is asked next run
  const notYet = new Map<string, Set<string> | null>();
  const held = async (inv: Draft, ymd: string): Promise<boolean> => {
    if (!notYet.has(inv.site_id)) notYet.set(inv.site_id, await import('../lib/parts_later.ts').then((m) => m.partsNotYetAmong(inv.site_id, drafts.filter((d) => d.site_id === inv.site_id), ymd)).catch(() => null));
    return notYet.get(inv.site_id)?.has(inv.id) ?? true;
  };
  let raised = 0, failures = 0;
  for (const inv of drafts) {
    if (raised >= limit) break;
    const local = localClock(zones.get(String(inv.site_id)), nowMs);
    if (!draftNudgeDue(inv, local.ymd)) continue;
    if (await held(inv, local.ymd)) { if (!notYet.get(inv.site_id)) failures++; continue; }
    if (!siteClient.has(inv.site_id)) {
      const of = await svc(`presence_sites?id=eq.${inv.site_id}&select=client_id&limit=1`).catch(() => null);
      if (!of?.ok) { failures++; continue; }
      siteClient.set(inv.site_id, String(of.json?.[0]?.client_id || ''));
    }
    const clientId = siteClient.get(inv.site_id) || '';
    if (!clientId) continue;
    const due = ymdOf(inv.due_date) || '';
    const cents = Math.round(Number(inv.amount_cents) || 0);
    const amount = '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });   // builder item 818: as Home writes it
    const copy = draftNudgeCopy(String(inv.title || (inv.purpose === 'deposit' ? 'Deposit' : 'Invoice')), amount, due, local.ymd);
    const fresh = await raiseNoticeDetailed({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: draftNudgePeriod(inv.id, due), headline: copy.headline, body: copy.body });
    if (fresh === 'created') raised++;
    if (fresh === 'failed') failures++;
  }
  return { raised, ...(failures ? { failures } : {}) };
}

// ── A payment plan's later parts, sent by themselves (sales item 238, Nov 29 2026 review) ──
// A plan's later parts are made unsent: when the client signs (a proposal paid in parts) or when
// the plan is set up on the deal. Nothing sent them: a few days before each date the studio was
// asked "Send it?", and the client paid each one only once the studio pressed Send. A plan can now
// say "send each part by itself" (send_on_due, APPLY-0452). Such a part goes PLAN_PART_LEAD_DAYS
// before its date, the day the studio would have been asked, so the client has those days to pay
// and the due-date reminder still means what it says; in the studio's morning; and once:
//   - the claim is the pay link itself, written only where the invoice still has none (as recurring
//     invoices do), so two runs at once, or a run and the studio's own Send, never both email;
//   - a run that comes late (the scheduled job missed days) sends what is due, oldest date first,
//     so no part is skipped, and a part whose date has passed still goes;
//   - a part that can't go yet (no email on the contact, Stripe not connected or not the studio's
//     own) waits, the studio gets one line saying why, and it goes on a later run once it can;
//   - nothing goes on a deal that was deleted or closed as Not a fit;
//   - a run that stopped between the link and the email, or whose email was never written down as sent, is
//     finished by the next one (sales item 460, lib/goes_by_itself.ts leftPart). The part had a link, so it was
//     taken for sent: nothing went, and nobody was told. A part whose link was made some other way never goes by
//     itself: the studio is asked.
// The studio is never asked "Send it?" about a part that goes by itself (runDraftInvoiceNudges).
export const PLAN_PART_LEAD_DAYS = DRAFT_NUDGE_DAYS;
const PLAN_SYS = { kind: 'system', userId: 'payment-plan', tenantId: null, role: null, email: null, jwt: null, requestId: 'payment-plan' } as const;
/** Does this part go by itself today, on the studio's local day? Set to, never sent, dated, and its
 *  date at most PLAN_PART_LEAD_DAYS away or passed. Pure. */
export function planPartDue(inv: { send_on_due?: unknown; due_date?: unknown; status?: unknown; stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown; processing_since?: unknown; payment_for?: unknown }, localYmd: string): boolean {
  if (inv.send_on_due !== true || inv.payment_for || !invoiceNotSent(inv)) return false;
  const due = ymdOf(inv.due_date);
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(localYmd)) return false;
  return daysFromTo(localYmd, due) <= PLAN_PART_LEAD_DAYS;
}
/** The studio's line for a part that couldn't go by itself, under the invoice's reminder prefix
 *  (sending or voiding it takes the line down). */
export const planPartStuckPeriod = (invoiceId: string): string => `invremind:${invoiceId}:byitself`;
export type PlanPartStuck = 'no_email' | 'no_stripe' | 'not_your_stripe' | 'email_failed' | 'in_trash' | 'link_only';
/** What that line says. `linked`: its pay link is made, so its button is Resend, and by itself it goes within the day or not at
 *  all: that isn't promised. Pure. */
export function planPartStuckCopy(title: string, why: PlanPartStuck, who = '', linked = false): { headline: string; body: string } {
  const name = (title || '').trim() || 'A payment plan part';
  if (why === 'email_failed') return { headline: `${name} didn’t reach ${who || 'the client'}`, body: `It was set to go by itself and its pay link is made, but the email didn’t go out. Press Resend on it on the deal.` };
  if (why === 'in_trash') return { headline: `${name} didn’t go by itself`, body: 'They’re in the Trash or you deleted them, so nothing we schedule is emailed to them. It goes by itself once they’re back, or press Send on it on the deal.' };   // builder item 750
  if (why === 'link_only') return { headline: `${name} didn’t go by itself`, body: `It was set to go by itself. It has a pay link, but nothing shows that it was ever emailed to ${who || 'the client'}, so we left it to you. If they don’t have it yet, press Resend on it on the deal. Reminders about it wait until it has gone.` };   // sales item 460
  const reason = why === 'no_email' ? 'there’s no email on the deal’s contact' : why === 'no_stripe' ? 'Stripe isn’t connected' : 'invoices can only be paid into the studio’s own Stripe from its own workspace';
  return { headline: `${name} couldn’t go by itself`, body: `It was set to go by itself a few days before its date, but ${reason}. ${linked ? 'Once that’s fixed, press Resend on it on the deal.' : 'It goes by itself once that’s fixed, or press Send on it on the deal.'}` };
}
/** Send the parts that are due to go by themselves. Before APPLY-0452 the read is refused, and
 *  nothing goes by itself. */
export async function runPlanPartsByThemselves(nowMs = Date.now(), limit = 20): Promise<{ sent: number; waiting: number; failures?: number }> {
  const out: { sent: number; waiting: number; failures?: number } = { sent: 0, waiting: 0 }, unread = () => { out.failures = (out.failures || 0) + 1; };   // `failures`: what waits because nobody answered
  const to = new Date(nowMs + (PLAN_PART_LEAD_DAYS + 1) * 86400_000).toISOString().slice(0, 10);   // the widest net any zone needs; the local day decides
  // Sales item 351 (review L03 #6b): a page at a time. It read the 100 oldest by date, and a part that waits (no
  // email on the contact, Stripe not connected) kept its place every run, so past 100 a newer part never went.
  type Part = PlanPart;
  const parts: Part[] = [];
  // sales item 460: and the ones with a link and no sent date, whatever their date: what came of those is looked up first
  for (const which of [`stripe_url=is.null&due_date=lte.${to}`, 'stripe_url=not.is.null']) for (let page = 0; page < 5; page++) {
    const q = await svc(`presence_invoices?status=eq.open&deleted_at=is.null&send_on_due=eq.true&${which}&first_sent_at=is.null&link_gen=eq.0&processing_since=is.null&payment_for=is.null&due_date=not.is.null&select=id,site_id,deal_id,title,description,amount_cents,purpose,due_date,status,stripe_url,first_sent_at,link_gen,processing_since,payment_for,send_on_due,updated_at&order=due_date.asc,id.asc&limit=200&offset=${page * 200}`).catch(() => ({ ok: false, json: null }));
    if (listUnread(q)) unread();   // not a database from before APPLY-0452, which has no such column
    if (!q.ok || !Array.isArray(q.json)) break;
    parts.push(...(q.json as Part[]));
    if (q.json.length < 200) break;
    if (page === 4) console.error('[plan-parts] 1,000 parts in one read: the rest wait for a later run');   // PR 712 review S4
  }
  if (!parts.length) return out;
  const trash = await theTrash();
  if (!trash) { unread(); return out; }   // builder item 750
  const zones = await studioZones(parts.map((x) => String(x.site_id)));
  const siteClient = new Map<string, string>();
  for (const inv of parts) {
    if (out.sent >= limit) break;
    const local = localClock(zones.get(String(inv.site_id)), nowMs);
    const goes = morningYet(local) && planPartDue({ ...inv, send_on_due: true, stripe_url: null }, local.ymd) && !trash.sites.has(String(inv.site_id));
    if (!goes && !inv.stripe_url) continue;
    if (!siteClient.has(inv.site_id)) {
      const of = await svc(`presence_sites?id=eq.${inv.site_id}&select=client_id&limit=1`).catch(() => null);
      if (!of?.ok || !Array.isArray(of.json)) { unread(); continue; }   // nobody could be told, and its mark couldn't be written: the next run asks again
      siteClient.set(inv.site_id, String(of.json[0]?.client_id || ''));
    }
    const clientId = siteClient.get(inv.site_id) || '';
    const left = inv.stripe_url ? await (await import('../lib/goes_by_itself.ts')).leftPart(inv, clientId, nowMs) : null;
    if (left === 'unread') unread();
    if (left === 'wait' || left === 'unread') continue;
    if (left && typeof left === 'object') { await partWent(inv, clientId, left.went, left.ours, left.how === 'reminder').catch(() => {}); continue; }
    if (!goes) continue;
    const r = await sendPlanPart(inv, clientId, trash.deals.has(String(inv.deal_id)), left).catch(() => 'failed' as const);
    if (r === 'sent') out.sent++;
    else if (r === 'waiting') out.waiting++;
    else if (r === 'failed') unread();
  }
  return out;
}
interface PlanPart { id: string; site_id: string; deal_id?: string | null; title?: string; description?: string; amount_cents?: unknown; purpose?: string; due_date: string; link_gen?: unknown; stripe_url?: string | null; updated_at?: string | null }
/** It went: one line in the deal's history, its sent date, which reminders count from (sales item 118), and what was said about it
 *  before comes down. The line has one number (firstLineId), so there is one of it, also when Send wrote the date first (sales item 536). */
async function partWent(inv: PlanPart, clientId: string, at: string, byItself: boolean, quiet = false): Promise<void> {
  const { stampFirstSent, firstLineId } = await import('../lib/pay_link.ts');
  const said = await svc(`presence_deal_events?deal_id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&kind=eq.invoice_sent&detail->>invoice_id=eq.${inv.id}&select=id&limit=1`).catch(() => null);
  const S = await import('../routes/sales.ts');
  if (inv.deal_id && !quiet && !(said?.ok && Array.isArray(said.json) && said.json.length)) await S.dealEvent(inv.site_id, String(inv.deal_id), 'invoice_sent', PLAN_SYS as unknown as Parameters<typeof S.dealEvent>[3], { id: await firstLineId(inv.id), detail: { invoice_id: inv.id, amount_cents: Number(inv.amount_cents) || 0, purpose: inv.purpose || 'service', ...(byItself ? { by_itself: true } : {}) } });
  if (!(await stampFirstSent(inv.id, inv.site_id, at))) return;   // somebody else did, or it couldn't be saved and the next run does
  if (!clientId) return;
  const { clearNoticePrefix } = await import('../lib/notice.ts');
  for (const line of ['draft:', 'byitself']) await clearNoticePrefix(clientId, 'deal_followup', `invremind:${inv.id}:${line}`).catch(() => {});   // "Send it?" from before the switch was on, and why it couldn't go
}
/** The line about a part that is with the studio now. Said again only in other words: one they put away stays away. */
async function tellStuck(inv: PlanPart, clientId: string, copy: { headline: string; body: string }): Promise<void> {
  if (!clientId) return;
  const one = `presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=eq.${encodeURIComponent(planPartStuckPeriod(inv.id))}`;
  const had = await svc(`${one}&select=headline,body&limit=1`).catch(() => null);
  if (!had?.ok || !Array.isArray(had.json)) return;   // the next run says it
  if (had.json[0]?.body === copy.body) return;
  if (/didn’t go by itself$/.test(copy.headline) && /[Pp]ress Resend/.test(String(had.json[0]?.body || ''))) return;   // why it didn't go is known, and what to press: that stays, and isn't said again as "nothing shows"
  if (had.json[0]) await svc(one, { method: 'DELETE' }).catch(() => {});
  await raiseNotice({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: planPartStuckPeriod(inv.id), headline: copy.headline, body: copy.body }).catch(() => false);
}
/** `left` is what the last run left of it, for a part that has its link: 'ours', stopped before its email, so it goes now;
 *  'refused', its email came back; 'asks', nobody can say (lib/goes_by_itself.ts leftPart). */
async function sendPlanPart(inv: PlanPart, clientId: string, inTrash = false, left: 'ours' | 'refused' | 'asks' | null = null): Promise<'sent' | 'waiting' | 'skipped' | 'raced' | 'failed'> {
  const S = await import('../routes/sales.ts');
  const deal = inv.deal_id ? await S.loadDeal(inv.site_id, String(inv.deal_id)) : null;   // a deleted deal reads as none
  if (!deal || deal.stage === 'lost') return 'skipped';
  const title = String(inv.title || 'Invoice');
  const { stripeConfigured, createServicePaymentLink } = await import('./stripe.ts');
  const { ownStripeRefused } = await import('./own_stripe.ts');
  const { whoOn, tellHeldPart, heldPartPeriod, markGoing, unmarkGoing, becameOf } = await import('../lib/goes_by_itself.ts'), to = await whoOn({ site_id: inv.site_id, deal_id: String(deal.id) });
  if (to.kind === 'unread') return 'failed';   // the next run asks again
  const first = to.name.split(/\s+/)[0] || '';
  if (left && (left !== 'ours' || inTrash)) {   // it never goes by itself again, whoever is back: no line may say it does. In the Trash nothing is asked until they're restored
    if (!inTrash) { await tellStuck(inv, clientId, planPartStuckCopy(title, left === 'refused' ? 'email_failed' : 'link_only', first)); if (clientId) await clearNotice(clientId, 'deal_followup', heldPartPeriod(inv.id)); }
    return 'waiting';
  }
  if (to.kind === 'removed' && !inTrash) { await tellHeldPart(inv, title, clientId, to); return 'waiting'; }   // sales item 417: nothing goes by itself to somebody taken off the contact list
  const contact = deal.contact_id ? await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${inv.site_id}&select=email&limit=1`) : null;
  if (contact && !contact.ok) return 'failed';   // not read isn't "no email": the next run asks again
  const email = String(contact?.json?.[0]?.email || '').trim();
  const stuck: PlanPartStuck | null = inTrash ? 'in_trash' : !stripeConfigured() ? 'no_stripe' : ownStripeRefused(inv.site_id, null) ? 'not_your_stripe' : !email ? 'no_email' : null;
  if (stuck) {
    if (left) await tellStuck(inv, clientId, planPartStuckCopy(title, stuck, '', true));
    else if (clientId) { const copy = planPartStuckCopy(title, stuck); await raiseNotice({ siteId: inv.site_id, clientId, kind: 'deal_followup', period: planPartStuckPeriod(inv.id), headline: copy.headline, body: copy.body }).catch(() => false); }
    return 'waiting';
  }
  let link: { url: string; id: string };
  if (inv.stripe_url) link = { url: inv.stripe_url, id: '' };   // sales item 460: the run that made it stopped there
  else try { link = await createServicePaymentLink({ amountCents: Number(inv.amount_cents) || 0, currency: 'usd', ...(await (await import('../lib/pay_link.ts')).payWords(inv)), invoiceId: inv.id, gen: inv.link_gen }); }
  catch { return 'failed'; }   // tried again on the next run, under the same key, so Stripe makes no second link
  // sales item 460: written down first, so a part with a link that never went can be told from one whose link the studio made
  if (!inv.stripe_url && clientId && !(await markGoing(inv, clientId))) return 'failed';
  // the claim: the link is written only where none is yet, so this part is sent once
  const claim = inv.stripe_url ? { ok: true, json: [inv] } : await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.open&send_on_due=eq.true&stripe_url=is.null&first_sent_at=is.null&processing_since=is.null&amount_cents=eq.${Math.round(Number(inv.amount_cents) || 0)}&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stripe_url: link.url, stripe_payment_link_id: link.id, updated_at: new Date().toISOString() }) }).catch(() => null);
  if (!claim?.ok || !Array.isArray(claim.json) || !claim.json.length) {
    if (claim?.ok) { await (await import('../lib/pay_link.ts')).dropUnheldLink(inv, link.id); return 'raced'; }   // sales item 389: never left on for an old amount
    // sales item 423: no answer, or it says it failed. The save may have gone through: read it again, and go on if it did
    const v = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.open&first_sent_at=is.null&processing_since=is.null&stripe_payment_link_id=eq.${encodeURIComponent(link.id)}&deleted_at=is.null&select=id&limit=1`).catch(() => null);
    if (!v?.ok || !Array.isArray(v.json)) return 'failed';   // the next run finds out what came of it (leftPart)
    if (!v.json.length) return 'raced';
  }
  const amount = Number(inv.amount_cents) || 0;
  const came: import('./account.ts').SendResult = {};   // sales item 423: its first email goes one time only, also when Send is pressed at the same moment
  const said: { once: boolean; result: typeof came; changed?: boolean } = { once: true, result: came };
  const emailed = await S.emailInvoice(inv.site_id, String(deal.id), title, link.url, amount, inv.id, undefined, said).catch(() => false);
  if (said.changed || (await import('../lib/reminder_once.ts')).wroteJustNow(came)) return 'raced';   // and whoever wrote it writes that down
  if (emailed) { await partWent(inv, clientId, came.before || new Date().toISOString(), true); return 'sent'; }
  // sales item 460: a question on the way got no answer, or the email service gave none: the next run tries again, and this first
  // email goes one time only. Refused, or stopped by the do-not-send list: it never goes by itself again, and the studio is told
  if (['again', 'unsure'].includes(becameOf(false, came)) && !came.before) return 'failed';
  if (clientId) { await unmarkGoing(inv.id, clientId); await tellStuck(inv, clientId, planPartStuckCopy(title, 'email_failed', first)); }
  return 'skipped';   // the studio has it now
}

// ── APPROVAL REMINDERS: the client is chased so nobody has to remember to ─────
// Studio audit (Oct 2026) change 8. An approval put to the client with a
// due_date (migration 0135) gets a calm email the DAY BEFORE and then DAILY
// once overdue, never twice in one UTC day — the gate is the row's own
// last_reminded_at. Builder item 697 (F261): it was stamped before the send, so
// one that failed was lost. A run takes the row first, with the previous value in
// the WHERE, so two ticks racing the same approval cannot both send, and stamps it
// once the email went; one that didn't go is tried again within the hour, never
// twice (lib/reminder_once.ts). The studio gets ONE dismissible notice per
// approval the first time it goes overdue (kind approval_overdue, period
// approval:<project>:<approval> — the bell deep-links the project). Approvals
// without a due date are lib/client_reminders.ts's; internal (client_visible=false) ones
// never reach the client. Pre-0135 the filter 400s on the missing column and
// the sweep is a clean no-op. The decision rule itself is pure
// (lib/approvals.ts approvalReminderDue) and pinned in
// tests/presence/approval_reminders_test.mjs.
//
// Starvation guard (follow-up to #49): the read EXCLUDES rows already reminded
// today (last_reminded_at on or after today's UTC midnight). Without it, once
// more than `limit` approvals were overdue the oldest `limit` — all stamped by
// the day's first tick — filled the window on every later tick and the rest
// were never reached. The pure rule still re-checks each row (defence in depth).
// Builder item 1003: before it writes to a client it asks what the daily reminders ask, by the same
// functions: is the project active and shown to them, and are their reminders on? And it is ordinary
// mail, which an unsubscribe stops. It asked none of that. `most` is how many emails a run tries; it
// reads ten times as many rows, so approvals that get none today don't hold up the ones that do.
export async function runApprovalReminders(most = 50): Promise<{ reminded: number; overdue_notices: number; skipped_no_email: number; skipped_off?: number; failures?: number }> {
  const limit = most * 10;
  const nowIso = new Date().toISOString();
  const tomorrow = new Date(Date.parse(nowIso) + 86_400_000).toISOString().slice(0, 10);
  const todayStart = `${nowIso.slice(0, 10)}T00:00:00Z`;
  // PR 696 review: overdue reminders stop after day 7 (OVERDUE_REMINDER_DAYS), so those rows are never
  // stamped again; without a lower bound 50 of them, oldest first, filled the read for good and no approval
  // was ever reminded again. Nothing older than 8 days before today (a day of room for the studio's zone).
  const oldest = new Date(Date.parse(nowIso) - 8 * 86_400_000).toISOString().slice(0, 10);
  const trash = await theTrash();
  if (!trash) return { reminded: 0, overdue_notices: 0, skipped_no_email: 0, failures: 1 };   // builder item 750; said, as the other jobs say it (sales item 457)
  const q = await svc(`presence_approvals?status=eq.pending&client_visible=is.true&deleted_at=is.null&due_date=not.is.null&due_date=lte.${tomorrow}&due_date=gte.${oldest}&or=(last_reminded_at.is.null,last_reminded_at.lt.${encodeURIComponent(todayStart)})${leaveOut('project_id', trash.projects, 50)}${leaveOut('site_id', trash.sites, 50)}&select=id,site_id,project_id,title,due_date,last_reminded_at,status,client_visible&order=due_date.asc&limit=${limit}`);
  if (!q.ok) return { reminded: 0, overdue_notices: 0, skipped_no_email: 0, ...(listUnread(q) ? { failures: 1 } : {}) };   // pre-0135 → clean no-op
  let reminded = 0, overdue_notices = 0, skipped_no_email = 0, skipped_off = 0, failures = 0, tried = 0;
  const { holdStamp, readMarks, settle, swapMark } = await import('../lib/reminder_once.ts');   // item 697
  const { remindableProjects, remindersOff, runHeldAsks } = await import('../lib/client_reminders.ts');
  const due = readMarks((Array.isArray(q.json) ? q.json : []) as Array<{ id: string; site_id: string; project_id: string | null; title?: string; due_date: string; last_reminded_at: string | null; status: string; client_visible: boolean }>, Date.parse(nowIso));
  const live = await remindableProjects(due.map((a) => a.project_id));
  if (!live) failures++;   // it couldn't be read: nobody is reminded this run
  // the studio hears once per approval — send-once via the notices unique key
  const tellStudio = async (a: (typeof due)[number], came: string | undefined): Promise<void> => {
    const siteQ = await svc(`presence_sites?id=eq.${a.site_id}&select=client_id&limit=1`);
    const clientId = siteQ.json?.[0]?.client_id;
    if (!clientId) return;
    const n = approvalOverdueCopy(a.title || '', a.due_date, came, nowIso, zones.get(String(a.site_id)) || '');
    const fresh = await raiseNotice({ siteId: a.site_id, clientId, kind: 'approval_overdue', period: approvalOverduePeriod(String(a.project_id), a.id), headline: n.headline, body: n.body });
    if (fresh) overdue_notices++;
  };
  // L04 #1, L03 #5: each studio's own day and morning, not London's
  const zones = await studioZones(due.map((a) => String(a.site_id)));
  for (const a of due) {
    const kind = approvalReminderDue(a, nowIso, zones.get(String(a.site_id)) || '');
    if (!kind || !a.project_id || trash.projects.has(String(a.project_id)) || trash.sites.has(String(a.site_id))) continue;
    // claim today's reminder FIRST — the previous stamp in the WHERE is the race guard
    // (item 697: with a hold, not the stamp; one an earlier run never finished is tried again as it was)
    const path = `presence_approvals?id=eq.${a.id}&site_id=eq.${a.site_id}`;
    const again = a.from !== null, at = a.from ?? Date.parse(nowIso), hold = again ? String(a.was) : holdStamp(at);
    if (!live?.has(String(a.project_id))) continue;   // builder 954 too: nobody is chased about a project hidden from them or deleted
    const off = await remindersOff(a.site_id, a.project_id);
    if (off === null) failures++;
    if (off) { skipped_off++; if (kind === 'overdue' && off !== 'left') await tellStudio(a, 'off'); }   // builder item 1084: nobody waits on somebody who has left
    if (off !== false) continue;
    if (tried++ >= most) break;   // the rest go at the next run
    if (!again) {
      const got = await swapMark(`${path}&status=eq.pending`, a.was, hold);
      if (got === 'failed') failures++;
      if (got !== 'done') continue;   // another tick got it, or it was just decided
    }
    // sales item 92: the studio asks by name
    const studioName = await loadEmailBrand(a.site_id).then((b) => (b.name === 'Studio OS' ? '' : b.name)).catch(() => '');
    const copy = approvalReminderCopy(a.title || '', a.due_date, kind, studioName);
    const once: import('../lib/reminder_once.ts').Once = { key: `remind-${a.id}-${at}`, again };
    await emailBridgedCustomer(a.site_id, a.project_id, copy.subject, copy.html, { optional: true, once });
    failures += (await settle([{ path, hold, was: again ? null : a.was }], once, nowIso)).failures;
    if (once.came === 'sent') reminded++; else if (once.came === 'nobody') skipped_no_email++;
    if (kind === 'overdue') await tellStudio(a, once.came);
    if (once.came === 'unsure') break;   // the sending service isn't answering: the rest wait for the next run
  }
  // builder item 678: what was put to a client in a row and waited for its turn goes now, in one email a project
  failures += await runHeldAsks().catch(() => 1);
  return { reminded, overdue_notices, skipped_no_email, skipped_off, failures };
}

// ── UNSIGNED-DOC REMINDERS: one fresh link to the CLIENT per sent doc ─────────
// A proposal/agreement sitting "sent" for 3+ days gets exactly ONE reminder to
// the client with a freshly minted link (the original may be buried or expiring).
// Capped at one-ever per document via the notices dedupe; respects nothing older
// than 21 days (a dead deal shouldn't get a ghost nudge). An estimate (item 47)
// gets the same one reminder with its own link and words, unless it has expired.
/** Builder item 503: the sent documents this sweep already reminded (the ledger's `remind:<id>`), read in
 *  one call, so a reminded document costs nothing on the runs left in its window: it cost four or five
 *  reads a run, every 15 minutes for 18 days, to send its one email. A failed read skips nothing; the
 *  ledger's own once-only gate (raiseNotice) still decides every send. */
async function docsReminded(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ok = ids.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  if (!ok.length) return out;
  const periods = ok.map((id) => `"remind:${id}"`).join(',');
  const r = await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${periods})&select=period&limit=${ok.length}`).catch(() => null);
  for (const row of (r && r.ok && Array.isArray(r.json) ? r.json : []) as Array<{ period?: string }>) {
    const m = /^remind:([0-9a-f-]{36})$/i.exec(String(row.period || ''));
    if (m) out.add(m[1].toLowerCase());
  }
  return out;
}

export async function runSalesDocReminders(limit = 20): Promise<{ reminded: number; expiry: number; failures?: number }> {
  // Sales item 87 rides this registered step: the week-before-it-runs-out note
  const week: { reminded: number; failures?: number } = await runQuoteExpiryReminders(limit).catch(() => ({ reminded: 0, failures: 1 })), expiry = week.reminded;
  const { linkSecret, signSalesToken } = await import('../routes/sales.ts');
  const secret = linkSecret();
  if (!secret) return { reminded: 0, expiry };
  const from = new Date(Date.now() - 21 * 86400_000).toISOString();
  const to = new Date(Date.now() - 3 * 86400_000).toISOString();
  const base = appBase();
  let reminded = 0;
  const trash = await theTrash();
  if (!trash) return { reminded, expiry, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes
  // sales item 390: the studio's own switch (Settings, Automations). Its documents are left out before anything is read
  // for them, so the read is a wide one: a studio with it off never holds the places of the ones that have it on
  const { docRemindersOn } = await import('../lib/doc_reminders.ts');
  const wanted = new Map<string, boolean | null>();
  let failures = Number(week.failures) || 0;
  for (const kind of ['contract', 'proposal', 'estimate'] as const) {
    const table = kind === 'contract' ? 'presence_contracts' : kind === 'estimate' ? 'presence_estimates' : 'presence_proposals';
    // before APPLY-0145 the estimates read fails and that kind simply has nothing to remind
    const q = await svc(`${table}?status=eq.sent&deleted_at=is.null&sent_at=gte.${encodeURIComponent(from)}&sent_at=lte.${encodeURIComponent(to)}${leaveOut('deal_id', trash.deals, 50)}${leaveOut('site_id', trash.sites, 50)}&select=id,site_id,deal_id,title${kind === 'estimate' ? ',expires_at' : ''}&order=sent_at.asc,id.asc&limit=${Math.max(limit, 500)}`);
    if (listUnread(q)) failures++;   // sales item 457
    const docs = (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; site_id: string; deal_id: string; title?: string; expires_at?: string | null }>;
    const alreadyReminded = new Set<string>();   // builder item 503: one read for the batch (100 at a time)
    for (let i = 0; i < docs.length; i += 100) for (const id of await docsReminded(docs.slice(i, i + 100).map((d) => String(d.id || '')))) alreadyReminded.add(id);
    let tried = 0;
    for (const doc of docs) {
      if (alreadyReminded.has(String(doc.id).toLowerCase())) continue;   // reminded already: nothing left to read for it
      if (trash.deals.has(String(doc.deal_id)) || trash.sites.has(String(doc.site_id))) continue;   // builder item 750
      if (kind === 'estimate' && doc.expires_at && String(doc.expires_at) < new Date().toISOString()) continue;   // it can't be approved any more
      if ((await docRemindersOn(doc.site_id, wanted)) !== true) continue;   // sales item 390: turned off, or couldn't be read (the next run asks again)
      // sales item 218: not one the studio reminded by hand, nor one a newer or a signed one replaced
      if (!(await (await import('../routes/documents_list.ts')).autoRemindOk(kind, doc))) continue;
      const siteQ = await svc(`presence_sites?id=eq.${doc.site_id}&select=client_id&limit=1`);
      const clientId = siteQ.json?.[0]?.client_id;
      if (!clientId) continue;
      const what = kind === 'contract' ? 'agreement' : kind === 'estimate' ? 'estimate' : 'proposal';
      // Discover the email FIRST — the notice must tell the truth, and a doc with
      // no reachable client shouldn't burn its once-ever reminder on a no-op.
      let email = '', gone = false;
      try {
        const deal = (await svc(`presence_deals?id=eq.${doc.deal_id}&site_id=eq.${doc.site_id}&select=contact_id,deleted_at&limit=1`)).json?.[0];
        gone = !deal || !!deal.deleted_at;   // sales item 221: a deleted deal reminds nobody (a failed read waits for the next run)
        const to = gone ? null : await (await import('../lib/goes_by_itself.ts')).documentTo(doc, what);   // sales item 417: null for somebody taken off the contact list, or a failed read
        if (to === null) gone = true; else email = to;
      } catch { gone = true; }
      if (gone) continue;
      if (++tried > limit) break;   // this run's share
      const brand = await loadEmailBrand(doc.site_id);
      if (brand.unread) { failures++; continue; }   // sales item 479: before its once-only mark, so it goes in 15 minutes, in the studio's own name
      const noticeBody = email
        ? `The ${what} has been out a few days, so we sent the client one gentle reminder with a fresh link. If it stays quiet, a personal note lands best.`
        : `The ${what} has been out a few days, but there's no client email on the deal — add one to the contact, or reach out personally.`;
      // A SILENT LEDGER, not a row. "Reminder sent — your agreement" is STATUS,
      // not an ask: the studio has nothing to do about it, the deal history
      // already records it, and nothing ever cleared it, so it sat in "Needs you"
      // permanently. Recorded 'dismissed' exactly like runBookingReminders below:
      // it still holds the unique (client, kind, period) key, so `fresh` is still
      // the exact send-once gate for the client email — it simply stops being a
      // thing that claims to need the owner.
      const fresh = await raiseNotice({ siteId: doc.site_id, clientId, kind: 'deal_followup', period: `remind:${doc.id}`, status: 'dismissed', headline: `${email ? 'Reminder sent' : 'Still waiting'} — ${doc.title || `the ${what}`}`, body: noticeBody });
      if (!fresh) continue;
      if (!email) continue;
      let sent = false;
      const sendResult: SendResult = {};
      try {
        // The deal's ONE link (a `flow` token, benchmark 2026-10 item 5): the same
        // page the send email pointed at — proposal, agreement and deposit in order.
        // An estimate's link is its own page (an `estimate` token).
        const token = kind === 'estimate'
          ? await signSalesToken({ t: 'estimate', id: doc.id, site_id: doc.site_id, exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, secret)
          : await signSalesToken({ t: 'flow', id: doc.deal_id, site_id: doc.site_id, exp: Math.floor(Date.now() / 1000) + 30 * 86400, ...(kind === 'proposal' ? { p: doc.id } : {}) }, secret);   // sales item 320: it opens the proposal it reminds them of
        const btn = `<a href="${base}/sign.html?t=${encodeURIComponent(token)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${kind === 'contract' ? 'Review & sign' : kind === 'estimate' ? 'See the estimate' : 'Review the proposal'} →</a>`;
        const line = kind === 'estimate'
          ? 'Just a gentle reminder: your estimate is ready whenever you are. Here’s a fresh link — approve it, or say not now. Nothing is charged.'
          : `Just a gentle reminder: your ${what} is ready whenever you are. Here's a fresh link — take your time, nothing is final until you decide.`;
        // sales item 92: a reminder offers a reply, not only the button
        // Sales item 350 (review L03 #3b): the email is waited for, and counts only once it left. It was started
        // and counted at once, so a bounce or an outage still read "we sent the client one gentle reminder" and
        // spent the one reminder the document ever gets (invoice reminders were fixed for this in sales item 118)
        sent = await sendEmail(email, `Still there for you — ${doc.title || `your ${what}`}`, `<p>${line}</p><p class="cta">${btn}</p>${REPLY_LINE}`, brand, { siteId: doc.site_id, asBusiness: true, result: sendResult, key: `remind-${doc.id}` }).catch(() => false);
      } catch { sent = false; }
      // sales item 422: every try goes under one key, so a second one is refused as "sent before" when the first got there after all
      const came = (await import('../lib/goes_by_itself.ts')).becameOf(sent, sendResult);
      if (came === 'sent') { reminded++; continue; }
      // PR 712 review M3: tried again only when the mail service surely refused it. One whose answer never came may have
      // gone (a second could reach the client), so its mark stays; an address that refuses our email gives up at once
      if (sendResult.why === 'no_answer') await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=eq.${encodeURIComponent(`remind:${doc.id}`)}`, { method: 'PATCH', body: JSON.stringify({ headline: `Reminder may have gone — ${doc.title || `the ${what}`}`, body: 'The email service gave no clear answer, so it may have reached them. It isn’t tried again, so they never get it twice.' }) }).catch(() => null);
      else if (sendResult.why === 'service') await docReminderMissed(clientId, doc, what);
      else if (sendResult.why === 'suppressed') await docReminderMissed(clientId, doc, what, true);
    }
  }
  return { reminded, expiry, ...(failures ? { failures } : {}) };
}

/** Sales item 350 (review L03 #3b): a document's "Still there for you" email that didn't leave. Its once-only
 *  mark (`remind:<doc>`) is set aside as a numbered try (hidden), so the next run claims it again and tries
 *  the email again; after REMIND_EMAIL_TRIES the mark stays, says what really happened, and the studio is
 *  told once on Needs you (`remindfail:<doc>`, which Home shows: a `remind:` row is only a report). */
async function docReminderMissed(clientId: string, doc: { id: string; site_id: string; title?: string }, what: string, giveUp = false): Promise<void> {
  const period = `remind:${doc.id}`;
  const mine = `presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup`;
  const pq = await svc(`${mine}&period=like.${encodeURIComponent(`retry:*:${period}`)}&select=period&limit=${REMIND_EMAIL_TRIES + 2}`).catch(() => null);
  // a read that fails tries nothing more: the mark stays, as a send that went would leave it
  const tries = giveUp ? REMIND_EMAIL_TRIES : pq && pq.ok && Array.isArray(pq.json) ? pq.json.length : REMIND_EMAIL_TRIES;
  if (tries + 1 < REMIND_EMAIL_TRIES) {
    await svc(`${mine}&period=eq.${encodeURIComponent(period)}`, { method: 'PATCH', body: JSON.stringify({ period: `retry:${tries + 1}:${period}`, status: 'dismissed' }) }).catch(() => null);
    return;
  }
  const title = doc.title || `the ${what}`;
  await svc(`${mine}&period=eq.${encodeURIComponent(period)}`, { method: 'PATCH', body: JSON.stringify({ headline: `Reminder didn’t send — ${title}`, body: `Our reminder email to the client about the ${what} didn’t go out after ${REMIND_EMAIL_TRIES} tries.` }) }).catch(() => null);
  await raiseNotice({ siteId: doc.site_id, clientId, kind: 'deal_followup', period: `remindfail:${doc.id}`, headline: `Reminder didn’t send — ${title}`,
    body: `Our reminder about the ${what} didn’t reach the client after ${REMIND_EMAIL_TRIES} tries. Check their email address on the deal, or send them a note yourself.` }).catch(() => false);
}

// ── A WEEK LEFT: one note before a proposal or estimate runs out (sales item 87) ─
// The Wix recipe "remind a customer their price quote expires in a week". Behind the
// site's switch (0175), off until the owner turns it on. A sent proposal is good for
// 30 days (markProposalSent), an estimate until the date the studio set. One note per
// document, ever (`expiry:<doc>` in the ledger), never on the day its "still there for
// you" reminder went, and never for a proposal that was replaced. Not critical (an
// unsubscribe stops it); the answer lands in the Inbox like the document's own email.
export async function runQuoteExpiryReminders(limit = 20): Promise<{ reminded: number; failures?: number }> {
  const { linkSecret, signSalesToken } = await import('../routes/sales.ts');
  const secret = linkSecret();
  if (!secret) return { reminded: 0 };
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const until = new Date(now + 7 * DAY_MS).toISOString();
  const base = appBase();
  const cache = new Map<string, AutomationSettings>();
  const { documentTo, settleClaim } = await import('../lib/goes_by_itself.ts');   // sales item 417
  let reminded = 0, failures = 0;
  const trash = await theTrash();
  if (!trash) return { reminded, failures: 1 };   // builder item 750; said: it runs inside a once-a-day job
  for (const kind of ['proposal', 'estimate'] as const) {
    const table = kind === 'estimate' ? 'presence_estimates' : 'presence_proposals';
    const q = await svc(`${table}?status=eq.sent&deleted_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}&expires_at=lte.${encodeURIComponent(until)}${leaveOut('deal_id', trash.deals, 50)}${leaveOut('site_id', trash.sites, 50)}&select=id,site_id,deal_id,title,status,expires_at${kind === 'proposal' ? ',line_items' : ''}&order=expires_at.asc&limit=${limit}`);
    if (listUnread(q)) failures++;   // sales item 457
    if (!q.ok) continue;   // before 0107 / 0145 there is nothing to remind
    for (const doc of (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; site_id: string; deal_id: string; title?: string; status: string; expires_at: string; line_items?: unknown }>) {
      if (reminded + failures >= limit) break;
      if (trash.deals.has(String(doc.deal_id)) || trash.sites.has(String(doc.site_id))) continue;   // builder item 750
      if (!(await automationSettingsFor(doc.site_id, cache)).quote_expiry_reminders) continue;
      const superseded = kind === 'proposal' && !!splitLineItems(doc.line_items).meta.superseded_by;
      if (!quoteExpiryDue({ status: doc.status, expires_at: doc.expires_at, superseded }, now)) continue;
      // not on the same day as the document's own reminder: wait a day, the week has room
      const recent = await svc(`presence_plan_notices?kind=eq.deal_followup&period=eq.${encodeURIComponent('remind:' + doc.id)}&created_at=gt.${encodeURIComponent(new Date(now - DAY_MS).toISOString())}&select=id&limit=1`).catch(() => ({ json: [] as unknown[] }));
      if (Array.isArray(recent.json) && recent.json.length) continue;
      const what = kind === 'estimate' ? 'estimate' : 'proposal';
      let email: string | null = null;
      try {
        const deal = (await svc(`presence_deals?id=eq.${doc.deal_id}&site_id=eq.${doc.site_id}&deleted_at=is.null&select=contact_id&limit=1`)).json?.[0];
        email = deal ? await documentTo(doc, what) : null;   // null for somebody taken off the contact list, or a failed read
      } catch { /* the next run asks again */ }
      if (!email) continue;   // nobody to tell: the ledger isn't spent on it
      const clientId = String((await svc(`presence_sites?id=eq.${doc.site_id}&select=client_id&limit=1`)).json?.[0]?.client_id || '');
      if (!clientId) continue;
      const brand = await loadEmailBrand(doc.site_id);
      if (brand.unread) { failures++; continue; }   // sales item 479
      const fresh = await raiseNotice({ siteId: doc.site_id, clientId, kind: 'deal_followup', period: `expiry:${doc.id}`, status: 'dismissed',
        headline: `Reminder sent — ${doc.title || `the ${what}`} is good for one more week`, body: `They were told the ${what} runs out in a week, with a fresh link.` });
      if (!fresh) continue;
      let ok = false;
      const result: import('./account.ts').SendResult = {};
      try {
        const token = kind === 'estimate'
          ? await signSalesToken({ t: 'estimate', id: doc.id, site_id: doc.site_id, exp: Math.floor(new Date(doc.expires_at).getTime() / 1000) + 86400 }, secret)
          : await signSalesToken({ t: 'flow', id: doc.deal_id, site_id: doc.site_id, exp: Math.floor(new Date(doc.expires_at).getTime() / 1000) + 30 * 86400, p: doc.id }, secret);   // sales item 320: the proposal running out
        const tz = await svc(`presence_locations?site_id=eq.${doc.site_id}&select=timezone&limit=1`).then((r) => String(r.json?.[0]?.timezone || '') || null).catch(() => null);
        const copy = quoteExpiryCopy(kind, doc.title, doc.expires_at, tz);
        const btn = `<a href="${base}/sign.html?t=${encodeURIComponent(token)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${kind === 'estimate' ? 'See the estimate' : 'Review the proposal'} →</a>`;
        ok = await sendEmail(email, copy.subject, `<p>${copy.line}</p><p class="cta">${btn}</p>${REPLY_LINE}`, brand, { siteId: doc.site_id, asBusiness: true, result, key: `expiry-${doc.id}` });
      } catch { /* it never got as far as the email service */ }
      const came = await settleClaim({ siteId: doc.site_id, clientId, kind: 'deal_followup', period: `expiry:${doc.id}`, failed: `remindfail:${doc.id}`, name: 'Reminder', about: doc.title || `the ${what}`, it: `Our note that the ${what} runs out in a week`, where: 'on the deal' }, ok, result);
      if (came === 'sent') reminded++;
      else if (came === 'again') failures++;
    }
  }
  return { reminded, ...(failures ? { failures } : {}) };
}

// ── BOOKING REMINDERS: a calm, transactional reminder to the CUSTOMER (task #164) ─
// Native booking (0099) creates confirmed appointments but nothing reminded the
// customer. This sweep sends ONE branded reminder per band before the slot — a
// ~24h-out "day_before" nudge and a short "same_day" nudge (mutually exclusive
// bands; see lib/booking.ts). It reuses every rail: the ONE send path (sendEmail,
// suppression + one-click unsubscribe inherited), the customer's Brand Kit
// (loadEmailBrand), and the ONE notice model as the SEND-ONCE ledger.
//
// The reminder is TRANSACTIONAL (a direct consequence of the customer's own
// booking, exactly like the confirmation) → critical:true, so it survives a
// marketing opt-out but still respects a hard bounce/complaint. Suppression is
// enforced once, at sendEmail — never re-implemented here.
//
// SEND-ONCE without a schema flag: the notice model's unique (client,kind,period)
// IS the dedupe. We record the ledger row as 'dismissed' (a silent ledger, not an
// active bell card) via a direct insert — because a busy salon books many/day and
// a per-appointment "reminder sent" card would flood the owner's bell. The insert
// returns a row only on FIRST creation → the email goes out exactly once per band.
// Deploy-order-tolerant: pre-0099 the table read fails (clean early return); pre-
// 0100 the 'booking_reminder' kind fails the CHECK so the ledger insert returns no
// row → we simply DON'T send (never a per-tick re-send). Exactly the 0094–0099
// no-op-until-owner-apply behaviour.
export async function runBookingReminders(limit = 50): Promise<{ reminded: number }> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const horizon = new Date(now + REMINDER_DAY_HRS * 3600_000).toISOString();
  // Sales item 351 (review L03 #6c): every confirmed booking in the window, a page at a time. It read the next 50
  // across every site, so on a busy day the 51st booking got no day-before note; the ones already reminded held
  // their places. `limit` is now how many reminders one run sends (the next run, 15 minutes on, sends the rest).
  type Appt = { id: string; site_id: string; type_name?: string; slot_start: string; slot_end?: string; slot_start_local?: string; duration_min?: number; status?: string; updated_at?: string; price_cents?: number | null; customer_name?: string; customer_email?: string; customer_address?: string; timezone?: string };
  const appts: Appt[] = [];
  for (let page = 0; page < 5; page++) {
    const q = await svc(`presence_appointments?status=eq.confirmed&slot_start=gt.${encodeURIComponent(nowIso)}&slot_start=lte.${encodeURIComponent(horizon)}&select=id,site_id,type_name,slot_start,slot_end,slot_start_local,duration_min,status,updated_at,price_cents,customer_name,customer_email,customer_address,timezone&order=slot_start.asc,id.asc&limit=200&offset=${page * 200}`).catch(() => null);
    if (!q || !q.ok || !Array.isArray(q.json)) { if (page === 0) return { reminded: 0 }; break; }   // pre-0099 → clean no-op
    appts.push(...(q.json as Appt[]));
    if (q.json.length < 200) break;
    if (page === 4) console.error('[booking-reminders] 1,000 bookings in the window: the rest wait for the next run');   // PR 712 review S4
  }
  if (!appts.length) return { reminded: 0 };
  const trash = await theTrash();
  if (!trash) return { reminded: 0 };   // builder item 750
  // Pre-fetch which bands are already sent (the notice ledger), like invoiceReminders. Sales item 351 (review
  // L03 #13): 50 bookings a read, and a read that fails stops the run (it threw on `.map` of the error)
  const done = new Set<string>();
  for (let i = 0; i < appts.length; i += 50) {
    const periods = appts.slice(i, i + 50).flatMap((a) => [`"remind:${a.id}:day_before"`, `"remind:${a.id}:same_day"`]).join(',');
    const seen = await svc(`presence_plan_notices?kind=eq.booking_reminder&period=in.(${periods})&select=period&limit=100`).catch(() => null);
    if (!seen || !seen.ok || !Array.isArray(seen.json)) return { reminded: 0 };
    for (const r of seen.json as Array<{ period: string }>) done.add(r.period);
  }
  const clientCache = new Map<string, string>();
  const replyToCache = new Map<string, Promise<string>>();   // item 72: the owner's address, read once per site
  const bitsCache = new Map<string, ReturnType<typeof bookingBits>>();   // item 149: the business's name, address and choices, once per site too
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  let reminded = 0;
  for (const a of appts) {
    if (reminded >= limit) break;
    if (trash.sites.has(String(a.site_id))) continue;   // builder item 750: a business in the Trash writes to nobody
    const sent = new Set<string>();
    if (done.has(`remind:${a.id}:day_before`)) sent.add('day_before');
    if (done.has(`remind:${a.id}:same_day`)) sent.add('same_day');
    const plan = planReminder({ status: 'confirmed', slotStartMs: Date.parse(a.slot_start), customer_email: a.customer_email }, now, sent);
    if (!plan) continue;

    let clientId = clientCache.get(a.site_id);
    if (clientId === undefined) {
      const site = (await svc(`presence_sites?id=eq.${a.site_id}&select=client_id&limit=1`)).json?.[0];
      clientId = String(site?.client_id || '');
      clientCache.set(a.site_id, clientId);
    }
    if (!clientId) continue;

    // ATOMIC send-once: a 'dismissed' ledger row (silent — no bell card, no push).
    // Returns a representation only on first insert; a re-raise (or a pre-0100 CHECK
    // rejection) returns no row → we don't send.
    // Sales item 478: through the one helper, so a row saved while its answer got lost still sends its reminder.
    const fresh = await raiseNotice({ siteId: a.site_id, clientId, kind: 'booking_reminder', period: `remind:${a.id}:${plan.band}`, status: 'dismissed',
      headline: `Reminder sent — ${String(a.type_name || 'appointment').slice(0, 60)}`,
      body: `We reminded ${String(a.customer_name || 'the customer').slice(0, 80)} about their upcoming appointment.` });
    if (!fresh) continue;                                      // already sent, or pre-0100 → no-op

    const to = String(a.customer_email || '');
    if (!to) { reminded++; continue; }                         // (planReminder already excludes phone-only)
    try {
      let ownerAddress = replyToCache.get(a.site_id);   // started here, read alongside the two below
      if (!ownerAddress) { ownerAddress = ownerReplyTo(a.site_id); replyToCache.set(a.site_id, ownerAddress); }
      // item 149: the calendar links, the change-or-cancel link while it's still allowed, and the file
      let bits = bitsCache.get(a.site_id);
      if (!bits) { bits = bookingBits(a.site_id); bitsCache.set(a.site_id, bits); }
      const mail = await bookingMail(a, now, bits);
      const biz = mail.biz.name || 'the team';
      const brand = await loadEmailBrand(a.site_id, { live: bits.then((b) => b.live) });   // builder item 1094: the business as its live site has it
      const when = humanSlot(String(a.slot_start_local || ''), a.timezone) || String(a.slot_start_local || '');   // builder item 977: with whose clock it is
      const price = priceText(a.price_cents);
      const lead = plan.band === 'same_day'
        ? `Just a quick reminder — your appointment with ${esc(biz)} is coming up soon.`
        : `A friendly reminder that your appointment with ${esc(biz)} is coming up.`;
      const body =
        `<p>${lead}</p>` +
        `<table style="margin:8px 0;border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0;color:#666">Service</td><td><b>${esc(a.type_name)}</b></td></tr>` +
        `<tr><td style="padding:2px 12px 2px 0;color:#666">When</td><td><b>${esc(when)}</b></td></tr>` +
        (price ? `<tr><td style="padding:2px 12px 2px 0;color:#666">Price</td><td>${esc(price)}</td></tr>` : '') +
        `</table>` +
        mail.html;
      // Transactional (the customer's own booking) → critical:true; suppression is
      // enforced inside sendEmail (opt-out survived, bounce/complaint respected).
      // "Just reply" reaches the business, not the platform (item 72).
      // sales item 78: the reminder comes from the business the customer booked with
      const result: SendResult = {};
      const went = await sendEmail(to, `Reminder — ${a.type_name} ${when ? `(${when})` : ''}`.trim(), body, brand, { critical: true, asBusiness: true, replyTo: await ownerAddress, attachments: mail.attachments, result, key: `booking-${a.id}-${plan.band}-${Date.parse(a.slot_start)}` });   // with the time it is about: the service keeps a key for a day, and a booking that moved is reminded about its new time
      const came = cameOf(went, result);
      if (came === 'sent') reminded++;
      // sales item 478: refused for now, or no clear answer. The mark comes off, so the next run asks again, under the same
      // key: they never get it twice. It used to stay, and nobody was reminded
      else if (came !== 'nobody') await unclaim(clientId, 'booking_reminder', `remind:${a.id}:${plan.band}`);
    } catch { await unclaim(clientId, 'booking_reminder', `remind:${a.id}:${plan.band}`); }   // it never got as far as the email service
  }
  return { reminded };
}

// ── BOOKING FOLLOW-UP: nudge the OWNER after a slot passes (no-show / completion) ─
// A confirmed appointment whose slot has fully ELAPSED but is still 'confirmed'
// means the owner never told us what happened. Left alone it sits 'confirmed'
// forever and skews the upcoming list. We raise ONE calm OWNER notice per
// appointment (period = its id → once ever) asking how it went: They came or
// No-show, on Home's card and under Past appointments (builder item 893) — an
// OWNER action. We NEVER auto-mark and NEVER message the customer again here. Same 15-min sweep, same ONE notice model, send-once semantics.
// Best-effort + graceful: pre-0100 the 'booking_followup' kind fails the CHECK and
// raiseNotice returns false (no push, no throw) — exactly like support_aging pre-0095.
export async function runBookingFollowups(limit = 50): Promise<{ nudged: number; waiting: number }> {
  // builder item 516 rides this owner step: a booking still waiting for a yes, reminded once the next morning
  const waiting = (await import('../lib/owner_alerts.ts').then((m) => m.runBookingWaitingNudges(limit)).catch(() => ({ nudged: 0 }))).nudged;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const from = new Date(now - 14 * 86400_000).toISOString();  // not ancient (a fresh backlog only)
  const q = await svc(`presence_appointments?status=eq.confirmed&slot_end=lt.${encodeURIComponent(nowIso)}&slot_end=gte.${encodeURIComponent(from)}&select=id,site_id,type_name,slot_start_local,slot_end,customer_name&order=slot_end.desc&limit=${limit}`);
  const trash = await theTrash();
  if (!q.ok || !trash) return { nudged: 0, waiting };         // pre-0099 → clean no-op; builder item 750
  const clientCache = new Map<string, string>();
  let nudged = 0;
  for (const a of (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; site_id: string; type_name?: string; slot_start_local?: string; slot_end: string; customer_name?: string }>) {
    if (!noShowNudgeDue({ status: 'confirmed', slotEndMs: Date.parse(a.slot_end) }, now) || trash.sites.has(String(a.site_id))) continue;  // pure guard; builder item 750
    let clientId = clientCache.get(a.site_id);
    if (clientId === undefined) {
      const site = (await svc(`presence_sites?id=eq.${a.site_id}&select=client_id&limit=1`)).json?.[0];
      clientId = String(site?.client_id || '');
      clientCache.set(a.site_id, clientId);
    }
    if (!clientId) continue;
    const who = String(a.customer_name || 'the customer').slice(0, 40);
    const when = humanSlot(String(a.slot_start_local || '')) || '';
    const fresh = await raiseNotice({
      siteId: a.site_id, clientId, kind: 'booking_followup', period: `noshow:${a.id}`,
      headline: `Did ${who}'s appointment happen?`,
      body: `${a.type_name || 'The appointment'}${when ? ` on ${when}` : ''}. Press They came or No-show. Nothing is sent to them.`,
    });
    if (fresh) nudged++;
  }
  return { nudged, waiting };
}

// ── EMAIL-AUTH ESCALATION: turn a passive finding into ONE calm owner nudge (DNS #5) ─
// The observation engine already DETECTS unauthenticated email (infrastructure.
// spf_missing / dmarc_missing, and — where a guided email_setup plan named the
// selector — a DKIM record that was never published). But a customer whose mail is
// forgeable only found out passively, buried in the Foundations page. This sweep
// ESCALATES it: when a gap has PERSISTED for EMAIL_AUTH_NUDGE_DAYS, raise exactly
// ONE owner nudge onto the ONE notice model (bell + push), send-once via the notice
// dedupe (period = the site → once ever; a persistent config gap earns one calm
// tap, never a monthly nag). Owner-facing only — the customer is never messaged
// about their own DNS. Best-effort + graceful: pre-0102 the 'email_auth' kind fails
// the CHECK and raiseNotice returns false (no push, no throw) — exactly the
// no-op-until-owner-apply behaviour of 0094–0101.
//
// PURE decision core (tested in dns_hardening_test.mjs); impure runner below.
export const EMAIL_AUTH_NUDGE_DAYS = 7;

export interface EmailAuthState {
  spfMissing: boolean;
  dmarcMissing: boolean;
  dkimMissing: boolean;
  sinceIso: string | null;      // earliest date any ACTIVE gap was first observed
  nowIso: string;
}

/** The named gaps, in a stable order, for the copy. Pure. */
export function emailAuthGaps(s: Pick<EmailAuthState, 'spfMissing' | 'dmarcMissing' | 'dkimMissing'>): string[] {
  const g: string[] = [];
  if (s.spfMissing) g.push('SPF');
  if (s.dmarcMissing) g.push('DMARC');
  if (s.dkimMissing) g.push('DKIM');
  return g;
}

/** Is an email-auth nudge due? Only when at least one gap is UNAUTHENTICATED and it
 *  has persisted `thresholdDays` — so a freshly-detected gap gets a grace period to
 *  self-resolve (records propagating) before the owner is tapped. Pure. */
export function emailAuthNudgeDue(s: EmailAuthState, thresholdDays = EMAIL_AUTH_NUDGE_DAYS): { due: boolean; gaps: string[] } {
  const gaps = emailAuthGaps(s);
  if (!gaps.length || !s.sinceIso) return { due: false, gaps };
  const since = Date.parse(s.sinceIso);
  if (!Number.isFinite(since)) return { due: false, gaps };
  const days = (Date.parse(s.nowIso) - since) / 86400_000;
  return { due: days >= thresholdDays, gaps };
}

/** One calm voice for the bell card + the owner email. Pure. */
export function emailAuthNudgeCopy(gaps: string[], businessName: string): { headline: string; body: string; subject: string; html: string } {
  const name = businessName || 'your business';
  const hName = escHtml(name);   // builder item 752: for the HTML only
  const list = gaps.length <= 1 ? (gaps[0] || 'a key record')
    : gaps.slice(0, -1).join(', ') + ' and ' + gaps[gaps.length - 1];
  return {
    headline: 'Your email isn’t fully set up — messages may go to spam',
    body: `Email sent from your domain is missing ${list}, the record${gaps.length > 1 ? 's' : ''} that prove${gaps.length > 1 ? '' : 's'} your mail is really you. Without ${gaps.length > 1 ? 'them' : 'it'}, inboxes trust your email less and some messages can land in spam. It’s a small, one-time DNS fix — the platform prepares the exact records and checks them for you.`,
    subject: `${name}: a quick fix so your email doesn’t land in spam`,
    html: `<p>Email sent from your domain for <strong>${hName}</strong> is missing ${list} — the record${gaps.length > 1 ? 's' : ''} that prove your mail is really you.</p><p>Without ${gaps.length > 1 ? 'them' : 'it'}, inboxes trust your email less and some messages can go to spam. It’s a small, one-time fix: the platform prepares the exact DNS records and verifies them. Nothing about how you send email changes.</p>`,
  };
}

// ── the impure runner (called from /system/run) ──
export async function runEmailAuthNudges(limit = 20): Promise<{ nudged: number; failures?: number }> {
  const nowIso = new Date().toISOString();
  // "still current" window — a gap re-confirmed by an observation run within this
  // span is treated as present now (tolerates a slower run cadence than the sweep).
  const recentFrom = new Date(Date.now() - 10 * 86400_000).toISOString();
  const trash = await theTrash();
  if (!trash) return { nudged: 0, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes

  // Candidate sites #1: latest observation runs still flag SPF/DMARC missing.
  const evQ = await svc(`presence_evidence?type=in.(infrastructure.spf_missing,infrastructure.dmarc_missing)&observed_at=gte.${encodeURIComponent(recentFrom)}${leaveOut('site_id', trash.sites)}&select=site_id,type&order=observed_at.desc&limit=${limit * 30}`);
  let failures = listUnread(evQ) ? 1 : 0;   // sales item 457
  const cand = new Map<string, { spf: boolean; dmarc: boolean }>();
  for (const r of (Array.isArray(evQ.json) ? evQ.json : []) as Array<{ site_id: string; type: string }>) {
    const c = cand.get(r.site_id) || { spf: false, dmarc: false };
    if (r.type === 'infrastructure.spf_missing') c.spf = true;
    if (r.type === 'infrastructure.dmarc_missing') c.dmarc = true;
    cand.set(r.site_id, c);
  }
  // Candidate sites #2 (DKIM-only): a guided email_setup plan means the owner
  // INTENDED full authentication — so a DKIM record still absent is a real gap even
  // when SPF/DMARC are fine. The selector host is named inside the plan's steps.
  const planQ = await svc(`presence_infra_plans?kind=eq.email_setup&status=in.(approved,applied)${leaveOut('site_id', trash.sites)}&select=site_id&order=created_at.desc&limit=${limit * 5}`);
  if (listUnread(planQ)) failures++;
  for (const p of (Array.isArray(planQ.json) ? planQ.json : []) as Array<{ site_id: string }>) {
    if (!cand.has(p.site_id)) cand.set(p.site_id, { spf: false, dmarc: false });
  }

  let nudged = 0;
  for (const [siteId, cur] of [...cand].filter(([s]) => !trash.sites.has(s)).slice(0, limit)) {
    const siteQ = await svc(`presence_sites?id=eq.${encodeURIComponent(siteId)}&select=client_id&limit=1`);
    const clientId = siteQ.json?.[0]?.client_id;
    if (!clientId) continue;

    // firstSeen for the active SPF/DMARC gaps (how long has it been unauthenticated?)
    const activeTypes: string[] = [];
    if (cur.spf) activeTypes.push('infrastructure.spf_missing');
    if (cur.dmarc) activeTypes.push('infrastructure.dmarc_missing');
    let sinceMs = Infinity;
    if (activeTypes.length) {
      const fsQ = await svc(`presence_evidence?site_id=eq.${encodeURIComponent(siteId)}&type=in.(${activeTypes.join(',')})&select=observed_at&order=observed_at.asc&limit=1`);
      const fs = fsQ.json?.[0]?.observed_at;
      if (fs && Number.isFinite(Date.parse(fs))) sinceMs = Math.min(sinceMs, Date.parse(fs));
    }

    // DKIM — honestly detectable only when a plan names the selector host. A failed
    // lookup (null) is NOT treated as missing; the "expected" clock starts when the
    // plan was applied/created.
    let dkimMissing = false;
    {
      const dpQ = await svc(`presence_infra_plans?site_id=eq.${encodeURIComponent(siteId)}&kind=eq.email_setup&status=in.(approved,applied)&select=steps,applied_at,created_at&order=created_at.desc&limit=1`);
      const plan = dpQ.json?.[0];
      if (plan) {
        const host = (JSON.stringify(plan.steps || '').match(/([a-z0-9_]+\._domainkey\.[a-z0-9.-]+?)(?=[)"'\s\\])/i) || [])[1];
        if (host && (await dkimPresent(host)) === false) {
          dkimMissing = true;
          const planSince = plan.applied_at || plan.created_at;
          if (planSince && Number.isFinite(Date.parse(planSince))) sinceMs = Math.min(sinceMs, Date.parse(planSince));
        }
      }
    }

    const decision = emailAuthNudgeDue({
      spfMissing: cur.spf, dmarcMissing: cur.dmarc, dkimMissing,
      sinceIso: Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null,
      nowIso,
    });
    if (!decision.due) continue;

    const clientQ = await svc(`clients?id=eq.${encodeURIComponent(clientId)}&select=name,email&limit=1`);
    const bizName = clientQ.json?.[0]?.name || '';
    const email = clientQ.json?.[0]?.email || '';
    const copy = emailAuthNudgeCopy(decision.gaps, bizName);
    // send-once per site (period = the site) — one calm nudge for a persistent gap.
    const fresh = await raiseNotice({ siteId, clientId, kind: 'email_auth', period: `emailauth:${siteId}`, headline: copy.headline, body: copy.body });
    if (fresh) {
      nudged++;
      if (email) { const brand = await loadEmailBrand(siteId); sendEmail(email, copy.subject, copy.html, brand).catch(() => {}); }
    }
  }
  return { nudged, ...(failures ? { failures } : {}) };
}

// ── APEX-DRIFT WATCH: de-risk the hard-coded apex IP (DNS business-continuity) ──
// A guided-connected customer's bare domain points home via an apex A record (the
// ONE constant NETLIFY_APEX_IP) OR a self-updating ALIAS/CNAME-flatten to the site's
// netlify target. If that apex ever drifts to a WRONG value (a typo, an old host, a
// stale record), the site is unreachable at the bare domain and nobody is told. This
// sweep VERIFIES the live apex against what it should be (readZone), and surfaces a
// resolving-but-wrong apex as ONE calm owner finding on the ONE notice model
// (monthly period → a persistent break re-alerts monthly, and clears on recovery).
// A NON-resolving apex is left alone — that's the separate dns_apex_unresolved
// observation the engine already emits. Rotation rides the domain_checked_at cursor
// that runDomainWatch advances (no second cursor, no interference: apex watch never
// stamps it). Best-effort + graceful: pre-0102 the 'apex_drift' kind fails the CHECK
// and raiseNotice returns false (no throw).
export async function runApexDriftWatch(limit = 10): Promise<{ checked: number; drifted: number; recovered: number }> {
  const nowIso = new Date().toISOString();
  // builder item 750: this round takes the longest since the daily domain check first, and one in the Trash isn't checked: left in, it would hold a place for good
  const trash = await theTrash();
  if (!trash) return { checked: 0, drifted: 0, recovered: 0 };
  const q = await svc(`presence_sites?custom_domain=not.is.null&netlify_site_id=not.is.null&status=in.(live,ready,paused)${leaveOut('id', trash.sites)}&select=id,client_id,custom_domain,netlify_site_id,edition&order=domain_checked_at.asc.nullsfirst&limit=${limit}`);
  let checked = 0, drifted = 0, recovered = 0;
  for (const site of (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; client_id: string; custom_domain: string; netlify_site_id: string; edition: string }>) {
    // builder item 887: a website on its own host points there, as it should, even with an old hosting id left on
    // its row. Its client was emailed "Action needed" about it once a month; a notice raised then comes down now
    if (trash.sites.has(String(site.id))) continue;
    if (site.edition === 'monitor') { await clearNotice(site.client_id, 'apex_drift'); continue; }
    const nf = await getSite(site.netlify_site_id).catch(() => ({ ok: false as const, site: undefined }));
    const target = nf.ok && nf.site ? nf.site.default_domain : null;
    const res = await verifyApex(site.custom_domain, { target, ip: NETLIFY_APEX_IP }, nowIso).catch(() => null);
    if (!res) continue;
    checked++;
    // builder item 465: a proxy in front (Cloudflare's, say) answers with its own addresses. When
    // the domain shows our latest page it points here all the same: nothing has drifted, and the
    // client is never told to fix records that work
    const reached = res.resolved && !res.ok ? await pageSeenAt(site.custom_domain, target).catch(() => null) : null;
    if (reached && reached.serving === 'latest') { await clearNotice(site.client_id, 'apex_drift'); recovered++; continue; }
    if (res.resolved && !res.ok) {
      // builder item 972: plain words, and what happens next (lib/domain_astray.ts, loaded late)
      const [studio, astray] = await Promise.all([studioSiteFor(site.id), import('../lib/domain_astray.ts')]);
      const fresh = await raiseNotice({
        siteId: site.id, clientId: site.client_id, kind: 'apex_drift', period: `apex:${periodOf(nowIso)}`,
        headline: 'Your domain isn’t pointing at your site',
        body: astray.astrayBell(site.custom_domain, !!studio),
      });
      if (fresh) {
        drifted++;
        const cl = await svc(`clients?id=eq.${encodeURIComponent(site.client_id)}&select=email,name&limit=1`);
        if (cl.json?.[0]?.email) await astray.tellAstray(cl.json[0].email, site, studio);
        // OPERATIONAL, to the platform operator (critical:true — same reason the
        // customer's copy above carries it: the domain is actively broken).
        const ops = Deno.env.get('OPS_ALERT_EMAIL') || '';
        if (ops) sendEmail(ops, `[Studio OS ops] Apex drift: ${site.custom_domain}`, `<p>${site.custom_domain}: ${res.reason} (expected ${target || NETLIFY_APEX_IP}; observed A=[${res.aRecords.join(', ')}] CNAME=[${res.cnames.join(', ')}]). Customer notified.</p>`, undefined, { critical: true }).catch(() => {});
      }
    } else if (res.ok) {
      await clearNotice(site.client_id, 'apex_drift');   // recovered — the bell tells the truth
      recovered++;
    }
  }
  return { checked, drifted, recovered };
}

// ── List item 29: ask for a review after a project is done ───────────────────────
// Behind the per-site switch (migration 0137), off by default. A project marked
// complete is asked about review_request_after_days days later, once: a few days
// on, so it doesn't land with the satisfaction survey that goes out on completion.
// Every client is asked, whatever they answered there (asking only the happy ones
// breaks Google's rules on reviews). The day comes from the project's own status
// events; a project reopened since isn't asked; one whose day passed more than two
// weeks ago never is, so turning the switch on doesn't email every past client.
export const REVIEW_ASK_GRACE_DAYS = 14;
export const reviewAskPeriod = (projectId: string) => `reviewask:${projectId}`;
/** Whether a project completed at `completedAtIso` is due its review ask now. Pure. */
export function reviewAskDue(completedAtIso: unknown, nowMs: number, days: number): boolean {
  const t = Date.parse(String(completedAtIso || ''));
  if (!Number.isFinite(t)) return false;
  const age = nowMs - t, day = 86400_000;
  return age >= days * day && age < (days + REVIEW_ASK_GRACE_DAYS) * day;
}
/** Item 91: is it daytime (9:00 to 17:59) in this time zone? An unknown or empty zone reads
 *  as the default every location starts with. Pure. */
export const ASK_HOURS = { from: 9, to: 18 };
export function daytimeIn(timezone: string | null | undefined, nowMs: number): boolean {
  const hourIn = (tz: string) => Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(nowMs)));
  let h: number;
  try { h = hourIn(String(timezone || '') || 'America/Los_Angeles'); } catch { h = hourIn('America/Los_Angeles'); }
  return h >= ASK_HOURS.from && h < ASK_HOURS.to;
}

export async function runReviewRequests(limit = 20): Promise<{ asked: number }> {
  const on = await svc(`presence_settings?review_requests=is.true&select=site_id,review_request_after_days&limit=500`);
  if (!on.ok) return { asked: 0 };   // pre-0137: no switch to read
  const sites = new Map<string, number>(((on.json as Array<{ site_id: string; review_request_after_days?: number }>) || [])
    .map((r) => [r.site_id, automationSettings({ review_request_after_days: r.review_request_after_days }).review_request_after_days]));
  const trash = await theTrash();
  if (!sites.size || !trash) return { asked: 0 };   // builder item 750
  const nowMs = Date.now();
  const since = new Date(nowMs - (90 + REVIEW_ASK_GRACE_DAYS) * 86400_000).toISOString();
  const ev = await svc(`presence_project_events?site_id=in.(${[...sites.keys()].join(',')})&kind=eq.status_change&created_at=gte.${encodeURIComponent(since)}&select=project_id,site_id,detail,created_at&order=created_at.desc&limit=2000`);
  // the latest move into "complete" per project (events come newest first)
  const completed = new Map<string, { siteId: string; at: string }>();
  for (const e of ((ev.json as Array<{ project_id: string; site_id: string; detail?: { to?: string }; created_at: string }>) || [])) {
    if (e?.detail?.to === 'complete' && !completed.has(e.project_id)) completed.set(e.project_id, { siteId: e.site_id, at: e.created_at });
  }
  let due = [...completed.entries()].filter(([, c]) => reviewAskDue(c.at, nowMs, sites.get(c.siteId) || AUTOMATION_DEFAULTS.review_request_after_days));
  if (!due.length) return { asked: 0 };
  // Item 91: in the daytime where the business is. This runs every 15 minutes, so an ask that
  // falls due at night goes out on the first run after nine in the morning, its time zone's.
  const dueSites = [...new Set(due.map(([, c]) => c.siteId))];
  const tz = await svc(`presence_locations?site_id=in.(${dueSites.join(',')})&select=site_id,timezone`);
  const zoneOf = new Map(((tz.json as Array<{ site_id: string; timezone?: string }>) || []).map((r) => [r.site_id, String(r.timezone || '')]));
  due = due.filter(([, c]) => daytimeIn(zoneOf.get(c.siteId), nowMs));
  if (!due.length) return { asked: 0 };
  const periods = due.map(([id]) => `"${reviewAskPeriod(id)}"`).join(',');
  const seen = await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${periods})&select=period&limit=${due.length}`);
  const done = new Set(((seen.json as Array<{ period: string }>) || []).map((r) => r.period));
  // Item 90: the projects, their clients and the sites' owners in three reads, not three per project.
  // Item 72: the owners' own addresses ride along (their clients rows join the one clients read, and
  // one more read takes every site's identity card), so each reply reaches the business that asked.
  const open = due.filter(([id]) => !done.has(reviewAskPeriod(id)));
  if (!open.length) return { asked: 0 };
  const rowsOf = (r: { json: unknown }) => (Array.isArray(r.json) ? r.json : []) as Array<Record<string, any>>;
  const siteIds = [...new Set(open.map(([, c]) => c.siteId))].join(',');
  const [projR, ownerR, identR] = await Promise.all([
    svc(`presence_projects?id=in.(${open.map(([id]) => id).join(',')})&deleted_at=is.null&client_visible=is.true&select=id,site_id,name,status,client_id`),   // builder 954: no email about a project hidden from them; shown again, it is asked about then
    svc(`presence_sites?id=in.(${siteIds})&select=id,client_id`),
    svc(`presence_identity?site_id=in.(${siteIds})&select=site_id,email`),
  ]);
  const projects = new Map(rowsOf(projR).map((p) => [String(p.id), p]));
  const owners = new Map(rowsOf(ownerR).map((x) => [String(x.id), x.client_id]));
  const identityEmails = new Map(rowsOf(identR).map((x) => [String(x.site_id), String(x.email || '').trim()]));
  const projectClients = [...projects.values()].map((p) => p.client_id);
  const clientIds = [...new Set([...projectClients, ...owners.values()].filter(Boolean))];
  const clientsById = new Map(clientIds.length ? rowsOf(await svc(`clients?id=in.(${clientIds.join(',')})&select=id,email,contact_email,name,status`)).map((c) => [String(c.id), c]) : []);
  // sales item 480: nobody the studio took off its contact list; when that can't be read, nobody this round
  const mailOf = (p?: Record<string, any>) => String(clientsById.get(String(p?.client_id))?.email || '').trim();
  const off = await import('../lib/off_list.ts').then((m) => m.offTheList(open.map(([id, c]) => ({ site_id: c.siteId, email: mailOf(projects.get(id)), client_id: projects.get(id)?.client_id })))).catch(() => null);
  if (!off) return { asked: 0 };
  let asked = 0;
  for (const [projectId, c] of open) {
    if (asked >= limit) break;
    const p = projects.get(projectId);
    if (!p || p.site_id !== c.siteId || p.status !== 'complete' || !p.client_id) continue;   // reopened, removed, or nobody to ask
    if (trash.sites.has(String(c.siteId)) || trash.clients.has(String(p.client_id)) || trash.projects.has(projectId)) continue;   // builder item 750
    const cl = clientsById.get(String(p.client_id)), email = mailOf(p);
    if (!email || cl?.status === 'deleted' || off({ site_id: c.siteId, email, client_id: p.client_id })) continue;   // sales item 501: a closed account keeps a stand-in for an address, and nobody reads it
    const owner = owners.get(c.siteId);
    if (!owner) continue;
    // the ledger row is the send-once gate, written before the email: a parallel tick can't double-send
    const fresh = await raiseNotice({ siteId: c.siteId, clientId: owner, kind: 'deal_followup', period: reviewAskPeriod(projectId), status: 'dismissed',
      headline: `Review requested — ${p.name || 'a finished project'}`, body: `We asked ${email} for a review, ${sites.get(c.siteId)} days after the project was marked complete.` });
    if (!fresh) continue;
    // studioRecipient's order (lib/service_bridge.ts): the identity card's email, else the owner's clients row
    const ownerRow = clientsById.get(String(owner));
    const replyTo = identityEmails.get(c.siteId) || String(ownerRow?.email || ownerRow?.contact_email || '').trim();
    try {
      const { sendReviewAsk, reviewAskBucket, REVIEW_ASK_WINDOW } = await import('../routes/reviews.ts');
      if (await sendReviewAsk(c.siteId, email, String(cl?.name || ''), replyTo)) {
        asked++;
        // item 73: counts as this month's ask, so a hand-sent one doesn't follow it within the month
        await rateAllow(await reviewAskBucket(c.siteId, email), 1, REVIEW_ASK_WINDOW);
      }
    } catch { /* the ledger row stands: one try per project, never a second email */ }
  }
  return { asked };
}
