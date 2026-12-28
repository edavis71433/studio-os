// ── Builder list item 58 (Nov 2026): a monthly report email to clients ────────
// Once a month, for each client site whose studio switched it on, one email to
// the client: visitors and page views, enquiries, the pages people read most,
// what changed (publishes), on the studio's brand, with a line from the studio
// written once. For a watch-plan client this email is most of the relationship.
//
// The setting lives in one reserved JSON row on the CLIENT's site
// (`__monthly_report__`: { enabled, note, last_month, updated_by }), so there is
// no migration; `last_month` is the send-once gate. The numbers come from the
// same reads Analytics and the client view use (presence_visits, aggregateVisits,
// presence_form_submissions, presence_publishes); nothing is estimated. A read
// that fails leaves that part out and says so rather than showing a zero.
//
// Nov 2026 review (files and client findings 1 to 4, server findings 2, 4, 5, 7):
// replies go to the studio's Inbox (the studio's site is the reply home); a client
// who can't be emailed is skipped once for the month and the card says why, never
// retried every tick; the month is CLAIMED before the send with a compare-and-swap
// that writes only the month mark, so two ticks can't both send and a switch
// flipped mid-run stays flipped; switching on marks last month as handled, so the
// first report really is next month's; the visits are read in full pages.
import { svc, svcCount, svcPages, svcPaged, ReadFailed } from '../lib/db.ts';
import { aggregateVisits, reportSpeed, speedWords } from '../lib/visits.ts';
import { reportScore, speedReportLine, type SpeedScore } from '../lib/speed_score.ts';   // builder item 380
import type { VisitRow, SpeedRow, ReportSpeed } from '../lib/visits.ts';
import { localClock, morningYet } from '../lib/studio_clock.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
import type { EmailBrand } from '../lib/email_brand.ts';
import { sendEmail, type SendResult } from '../commerce/account.ts';
import { readReservedJson, readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { siteOrigin } from '../lib/site.ts';
import { normalizeQuestions, costWords, aiResultNow } from '../lib/ai_watch.ts';
import { normalizeFollowed } from '../lib/search_tools.ts';
import { reportPdf, reportFileName, changeOn, mapBand, mapsSentence, mapsFootnote } from '../lib/report_pdf.ts';
import { readGridSetting } from './rank_grid_scans.ts';
import { ordinalEnd } from '../lib/report_words.ts';
import {
  partsFor, REPORT_PART_WORDS, REPORT_CC_MAX, QUIET_DEFAULT, PROPOSE_TEXT_MAX,
  normalizePartsOff, normalizeCc, normalizeQuiet, normalizeCopyTo, normalizePropose,
  proposalCandidates, pickProposal, afterProposal, quietMonth,
  type ReportPart, type ProposeSetting, type Proposal,
} from '../lib/report_choices.ts';
import { normalizeDecisions } from '../lib/do_next.ts';
import { readVisitDrop, sourcesFromRows, type VisitDrop } from '../lib/visit_drop.ts';
import type { SiteRow } from '../lib/site.ts';
import { json } from '../../_shared/http.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { clientReach, studioOf, studioSiteFor } from '../lib/client_reach.ts';
import { watchedMonth, whereWatched } from './report_watched.ts';   // builder item 943
import { theTrash } from '../lib/trash_quiet.ts';   // builder item 750
import { addressTag, claimFrom, keyForgotten, leftOver, mayHaveGone, wentBefore, type MonthClaim } from '../lib/month_claim.ts';   // builder item 701
import { watchedHtml, type WatchedMonth } from '../lib/report_watched.ts';
import { LISTING_FRESH_DAYS } from '../lib/google_reviews.ts';
import { VISITS_DAYS } from './retention.ts';

export const REPORT_NOTE_MAX = 600;
// Builder list item 266 (full review of Nov 22, 2026): the report used to go on the 1st to
// 3rd, before Google had finished the month (its numbers trail by two or three days, and
// the daily Search Console read runs at 07:00 UTC). Clients east of the Pacific got no
// Google part at all; Pacific ones got a month short its last days, read as a fall. Now
// it goes on the 4th, 5th or 6th, and a site with Google connected waits for its stored
// month to have been read on or after the 4th; on the 6th it goes whatever happened.
export const REPORT_SEND_FROM = 4;   // the first day of the month a report may go
export const REPORT_SEND_TO = 6;     // the last; on this day it goes even if Google's month never arrived
/** Builder list item 266: the day of the next month (UTC) by which Google's read of a month is whole. */
export const GOOGLE_MONTH_WHOLE_DAY = 4;

/** Item 209: the clients a monthly run reads at once, and at most how many pages. */
export const REPORT_PAGE = 100, REPORT_PAGES = 50;
export const REPORT_MAX_TRIES = 3;   // a send that fails is tried again on the next tick, up to this many times a month
export const REPORT_KEEP_MONTHS = 24;   // item 179: the months the client's Documents shelf lists, newest first

// ── Builder item 699 (full review Dec 13, reports 06 #1 and L10 #6): only true numbers ──
// Every date in a month's report comes from that month (its window on the studio's clock),
// never from the moment it is drawn. Google's listing numbers (stars, reviews, "new in the
// last 30 days", "waiting for your reply") come from a kept copy of the listing, read when
// someone opens the Search tab or by the daily Google round: only a copy read in the three
// days before the month ended, or in the days its report goes out, speaks for that month;
// any other copy's "last 30 days" are some other 30 days, so the lines are left out. And a
// sent month's numbers are kept as they went out, so the client's shelf draws what was sent;
// before, an older month was drawn from today's reads: 0 visits once visits were deleted after
// six months, and this month's AI and review lines under an old month's name. A month sent
// before copies were kept gets one at the next run (backfillCopies), while its visits are kept.
export { LISTING_FRESH_DAYS };
/** Was the listing copy read for the month ending at `monthEndMs`: in the LISTING_FRESH_DAYS
 *  before it, or by the last day its report goes out? No date: no. Pure. */
export function listingFresh(fetchedAt: string | null | undefined, monthEndMs: number): boolean {
  const t = fetchedAt ? Date.parse(fetchedAt) : NaN;
  return Number.isFinite(t) && Number.isFinite(monthEndMs) && t >= monthEndMs - LISTING_FRESH_DAYS * 86_400_000 && t < monthEndMs + (REPORT_SEND_TO + 1) * 86_400_000;
}
/** The months a run gives a copy at most, per client: months sent before copies were kept. */
export const COPY_BACKFILL_PER_RUN = 3;
/** The reserved row holding each sent month's numbers. */
export const REPORT_COPIES_NAME = RESERVED_NAMES.reportCopies;
/** The kept copies, cleaned: real months, each holding a report of that month. Pure. */
export function normalizeReportCopies(raw: unknown): { months: Record<string, ReportData> } {
  const src = raw && typeof raw === 'object' && (raw as { months?: unknown }).months && typeof (raw as { months?: unknown }).months === 'object' ? (raw as { months: Record<string, unknown> }).months : {};
  const months: Record<string, ReportData> = {};
  for (const [m, d] of Object.entries(src)) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) && d && typeof d === 'object' && (d as { month?: unknown }).month === m) months[m] = d as ReportData;
  }
  return { months };
}
/** The most one kept month may hold, as JSON (review of PR 700). A real month is a few kB; one
 *  fuller than this keeps its figures, loses the longest words and lists, and says so. */
export const REPORT_COPY_MAX_BYTES = 12_000;
const jsonBytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
/** The month as it is kept: whole when it fits REPORT_COPY_MAX_BYTES, else trimmed and marked. Pure. */
export function trimReportCopy(d: ReportData, max = REPORT_COPY_MAX_BYTES): ReportData {
  if (jsonBytes(d) <= max) return d;
  const cut = (s: unknown, n: number) => String(s ?? '').slice(0, n);
  const t: ReportData = {
    ...d, trimmed: true,
    siteName: cut(d.siteName, 120), address: cut(d.address, 200),
    topPages: (d.topPages || []).slice(0, 5).map((p) => ({ ...p, path: cut(p.path, 120) })),
    followed: (d.followed || []).slice(0, 10).map((f) => ({ ...f, term: cut(f.term, 80) })),
    ai: d.ai ? { ...d.ai, engines: cut(d.ai.engines, 80), newlyNamed: d.ai.newlyNamed ? cut(d.ai.newlyNamed, 160) : null, questions: (d.ai.questions || []).slice(0, 10).map((q) => ({ ...q, q: cut(q.q, 160) })) } : null,
    maps: d.maps ? { ...d.maps, phrase: cut(d.maps.phrase, 80), others: (d.maps.others || []).slice(0, 5).map((o) => ({ ...o, phrase: cut(o.phrase, 80) })) } : null,
    drop: d.drop ? { ...d.drop, short: cut(d.drop.short, 160), sentence: cut(d.drop.sentence, 400), parts: (d.drop.parts || []).slice(0, 6), search: d.drop.search ? { ...d.drop.search, term: cut(d.drop.search.term, 80) } : null } : null,
  };
  if (jsonBytes(t) <= max) return t;
  // still too long: the numbers in the boxes stay; the lists and the map go
  return { ...t, topPages: t.topPages.slice(0, 3), followed: [], maps: null, ai: t.ai ? { ...t.ai, questions: [], newlyNamed: null } : null, drop: t.drop ? { ...t.drop, parts: [], search: null } : null };
}
/** The copies after `data`'s month went out: that month added (trimmed to fit), the newest REPORT_KEEP_MONTHS kept. Pure. */
export function withReportCopy(raw: unknown, data: ReportData): { months: Record<string, ReportData> } {
  const { months } = normalizeReportCopies(raw);
  months[data.month] = trimReportCopy(data);
  const keep = Object.keys(months).sort().reverse().slice(0, REPORT_KEEP_MONTHS);
  return { months: Object.fromEntries(keep.map((m) => [m, months[m]])) };
}

/** What happened to the last month handled: sent, skipped (why: no_email, unsubscribed,
 *  bounced, or quiet for a month under the studio's number), or failed for good. `cc` is
 *  how many more people it went to (item 160). */
export interface ReportResult { month: string; status: 'sent' | 'skipped' | 'failed'; reason: string | null; at: string; cc?: number }
/** `last_month` is the month HANDLED (sent, skipped or given up on), the send-once gate. */
export interface ReportSetting {
  enabled: boolean; note: string; last_month: string | null;
  last_result: ReportResult | null; tries: { month: string; count: number } | null;
  /** Builder item 701: the month a run took and hasn't finished (lib/month_claim.ts), for the report and for the AI check; not there when none is. */
  claim?: MonthClaim; ai_claim?: MonthClaim;
  updated_by: string | null; updated_at: string | null;
  /** Builder list item 179: the months whose report really went out (YYYY-MM, newest
   *  first, the last 24), so the client's Documents shelf lists exactly those. Written
   *  only when the monthly job's send succeeds: a preview or a skip never counts. */
  sent_months: string[];
  /** Builder list item 182: the monthly AI check for this client (it costs money, so off
   *  until the studio switches it on), the month it last handled, how that went, and
   *  its tries this month (ops/ai_checks.ts). */
  /** Builder list item 184: attach the report as a PDF (on unless switched off). */
  pdf: boolean;
  ai_checks: boolean; ai_month: string | null;
  ai_result: { month: string; status: 'checked' | 'failed'; reason: string | null; at: string } | null;
  ai_tries: { month: string; count: number } | null;
  /** Builder list items 160 and 176 (lib/report_choices.ts): the parts switched off, up to
   *  four more people, a copy to the studio person who asked, the fewest visits a month
   *  needs for its report to go (null: always), and what to suggest next. */
  /** Sales item 199: the studio ticked "Show the month's time in their report" on the customer. Off until it does. */
  show_time: boolean;
  parts_off: ReportPart[]; cc: string[]; copy_to: string | null; quiet_min: number | null; propose: ProposeSetting;
}
/** Why a client can't be emailed, in the words the card uses. */
export const BLOCK_WORDS: Record<string, string> = {
  no_email: 'there’s no email on their record',
  unsubscribed: 'they unsubscribed from emails',
  bounced: 'emails to them bounce',
  no_website: 'there’s no website address on their record',   // builder item 943
};
export interface ReportData {
  month: string;                 // YYYY-MM the report covers
  monthLabel: string;            // "October 2026"
  visitors: number | null; pageviews: number | null; truncated: boolean;
  enquiries: number | null;
  topPages: Array<{ path: string; views: number }>;
  publishes: number | null; lastPublishedAt: string | null;
  address: string;               // the site's address, or ''
  timeZone?: string;             // D7: the site's clock, for the date of the last publish (UTC when absent)
  // ── builder list item 184: the fuller report. Each part is null (left out) when it
  //    couldn't be read or doesn't apply, never a zero. ──
  siteName: string;              // the business, for the PDF and its file name
  priorLabel: string;            // "September"
  priorVisitors: number | null;
  search: { clicks: number; impressions: number; priorClicks: number | null; priorImpressions: number | null } | null;
  followed: Array<{ term: string; position: number | null; priorPosition: number | null; clicks: number }>;
  ai: { month: string; asked: number; named: number; priorNamed: number | null; engines: string; questions: Array<{ q: string; named: boolean | null }>; newlyNamed: string | null } | null;
  reviews: { rating: number | null; count: number | null; newGoogle: number | null; unreplied: number | null; ownNew: number | null } | null;
  health: { n: number; then: number | null; fixed: number } | null;
  // builder list item 211: how fast pages showed for the month's visitors (lib/visits.ts speedOf)
  speed: ReportSpeed | null;
  // builder item 380: Google's own speed test of the home page, the newest score the month had
  googleSpeed?: SpeedScore | null;
  maps?: ReportMaps | null;      // builder list item 185: the map rank grid, for clients the studio switched it on for
  // builder list item 219: clicks to contact (the phone numbers and email addresses pressed on
  // the site, from the same visit rows) with the month before's; and why visits fell, when they did
  contacts?: { calls: number; emails: number; prior: number | null } | null;
  drop?: VisitDrop | null;
  /** item 699: a kept copy that was too long to keep whole (trimReportCopy); the PDF says so */
  trimmed?: boolean;
  /** item 699: the month is older than visits are kept, so how many came isn't known; the PDF says so */
  visits_gone?: true;
  /** Builder item 943: the month of a website on its own host, in place of what isn't counted there. */
  watched?: WatchedMonth;
}
/** Builder list item 185: the month's map rank grid. The first search with a scan that
 *  month is drawn; the others are a line each. */
export interface ReportMaps {
  phrase: string; size: number; spacing: number; ranks: Array<number | null>; top3: number; total: number;
  priorTop3: number | null; checkedAt: string; others: Array<{ phrase: string; top3: number; total: number }>;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** The stored setting, cleaned. Pure. */
export function normalizeReportSetting(raw: unknown): ReportSetting {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: r.enabled === true,
    note: typeof r.note === 'string' ? r.note.slice(0, REPORT_NOTE_MAX) : '',
    last_month: typeof r.last_month === 'string' && /^\d{4}-\d{2}$/.test(r.last_month) ? r.last_month : null,
    last_result: normalizeResult(r.last_result),
    tries: r.tries && typeof r.tries === 'object' && typeof (r.tries as any).month === 'string' && Number.isFinite((r.tries as any).count) ? { month: String((r.tries as any).month), count: Math.max(0, Math.floor(Number((r.tries as any).count))) } : null,
    updated_by: typeof r.updated_by === 'string' ? r.updated_by : null,
    updated_at: typeof r.updated_at === 'string' ? r.updated_at : null,
    sent_months: sentMonthsOf(r.sent_months),
    ...(claimFrom(r.claim) ? { claim: claimFrom(r.claim) } : {}), ...(claimFrom(r.ai_claim) ? { ai_claim: claimFrom(r.ai_claim) } : {}),   // builder item 701
    pdf: r.pdf !== false,
    ai_checks: r.ai_checks === true,
    show_time: r.show_time === true,
    ai_month: typeof r.ai_month === 'string' && /^\d{4}-\d{2}$/.test(r.ai_month) ? r.ai_month : null,
    ai_result: normalizeAiResult(r.ai_result),
    ai_tries: r.ai_tries && typeof r.ai_tries === 'object' && typeof (r.ai_tries as any).month === 'string' && Number.isFinite((r.ai_tries as any).count) ? { month: String((r.ai_tries as any).month), count: Math.max(0, Math.floor(Number((r.ai_tries as any).count))) } : null,
    parts_off: normalizePartsOff(r.parts_off), cc: normalizeCc(r.cc), copy_to: normalizeCopyTo(r.copy_to),
    quiet_min: normalizeQuiet(r.quiet_min), propose: normalizePropose(r.propose),
  };
}

/** The sent months, cleaned: real YYYY-MM months, each once, newest first, the last 24. Pure. */
export function sentMonthsOf(raw: unknown): string[] {
  const ok = (Array.isArray(raw) ? raw : []).filter((m): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m));
  return [...new Set(ok)].sort().reverse().slice(0, REPORT_KEEP_MONTHS);
}
/** The list after a month's report went out. Pure. */
export function withSentMonth(list: string[], month: string): string[] {
  return sentMonthsOf([month, ...(list || [])]);
}

function normalizeAiResult(raw: unknown): ReportSetting['ai_result'] {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
  if (!r || typeof r.month !== 'string' || !/^\d{4}-\d{2}$/.test(r.month) || (r.status !== 'checked' && r.status !== 'failed')) return null;
  return { month: r.month, status: r.status, reason: typeof r.reason === 'string' ? r.reason : null, at: typeof r.at === 'string' ? r.at : '' };
}

function normalizeResult(raw: unknown): ReportResult | null {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
  if (!r || typeof r.month !== 'string' || !/^\d{4}-\d{2}$/.test(r.month)) return null;
  const status = r.status === 'sent' || r.status === 'skipped' || r.status === 'failed' ? r.status : null;
  if (!status) return null;
  return { month: r.month, status, reason: typeof r.reason === 'string' ? r.reason : null, at: typeof r.at === 'string' ? r.at : '', ...(Number.isFinite(r.cc) && Number(r.cc) > 0 ? { cc: Math.trunc(Number(r.cc)) } : {}) };
}

/** What a PUT may change. */
export interface ReportChange { enabled?: unknown; note?: unknown; ai_checks?: unknown; pdf?: unknown; parts_off?: unknown; cc?: unknown; copy?: unknown; quiet_min?: unknown; propose?: unknown }
/** Pure: the setting after the studio flips the switch or edits the line. Switching
 *  ON marks last month as handled, so nothing goes out until next month's first
 *  days, which is what the card promises (review finding 4). */
export function applyReportChange(cur: ReportSetting, b: ReportChange, who: string | null, nowIso: string, tz = 'UTC'): ReportSetting {
  const next: ReportSetting = { ...cur, updated_by: who || cur.updated_by, updated_at: nowIso };
  if (typeof b.note === 'string') next.note = b.note.slice(0, REPORT_NOTE_MAX);
  // items 160 and 176: what it says, who gets it, a quiet month, what to suggest next
  if (Array.isArray(b.parts_off)) next.parts_off = normalizePartsOff(b.parts_off);
  if (Array.isArray(b.cc)) next.cc = normalizeCc(b.cc);
  if (typeof b.copy === 'boolean') next.copy_to = b.copy ? normalizeCopyTo(who) : null;
  if (b.quiet_min !== undefined) next.quiet_min = normalizeQuiet(b.quiet_min);
  if (b.propose && typeof b.propose === 'object') {
    const pr = b.propose as Record<string, unknown>;
    const p = { ...cur.propose };
    if (pr.mode === 'off' || pr.mode === 'auto' || pr.mode === 'own') p.mode = pr.mode;
    if (typeof pr.text === 'string') p.text = normalizePropose({ text: pr.text }).text;
    if (pr.pick === null || typeof pr.pick === 'string') p.pick = normalizePropose({ pick: pr.pick }).pick;
    next.propose = p;
  }
  // item 182: switching the AI check on runs the first one soon (this month isn't handled yet)
  if (typeof b.ai_checks === 'boolean') next.ai_checks = b.ai_checks;
  if (typeof b.pdf === 'boolean') next.pdf = b.pdf;   // item 184
  if (typeof b.enabled === 'boolean') {
    if (b.enabled && !cur.enabled) {
      const prev = lastMonth(nowIso, tz).month;   // D7: last month on the site's clock, the one the job will look for
      if (!cur.last_month || cur.last_month < prev) next.last_month = prev;
      delete next.claim;   // builder item 701: a month cut off before the switch isn't taken up again either
    }
    next.enabled = b.enabled;
  }
  return next;
}

/** Pure: why this address can't get the report, or null. `suppression` is the
 *  do-not-send list's reason for it (opt_out, bounce, complaint), or null. */
export function blockedReason(email: string | null, suppression: string | null): string | null {
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'no_email';
  if (!suppression) return null;
  return suppression === 'opt_out' ? 'unsubscribed' : 'bounced';
}

/** Builder list item 200 (review file 06, finding 60): the report waits until the website
 *  is live. A site counts once it has gone live, as the portal's own card asks
 *  (routes/client_delivery.ts), and a website the studio watches on the client's own host
 *  (edition monitor) is live already, so a watch-plan client keeps getting theirs. Pure. */
export function reportSiteLive(site: { edition?: string | null; status?: string | null; last_published_at?: string | null } | null | undefined): boolean {
  return !!site && (site.edition === 'monitor' || publishedOnce(site));   // item 261: the one rule
}

// ── Bug hunt D7 (Nov 10): the month is the site's own, not London's ──
// The month's edges, the first days a report may go, and the date of the last publish
// were all worked out on the UTC clock, so a visit or a publish at 6pm Pacific on October
// 31 counted in November's report, and "the last on …" could name the next day. They now
// follow the site's own time zone (Business details; presence_locations.timezone, Los
// Angeles when none is set, as everywhere else). With no zone given, UTC, as before.
export const REPORT_DEFAULT_TZ = 'America/Los_Angeles';
/** A time zone the clock can use: the one given when it is a real zone, else the default. Pure. */
export function reportZone(tz: unknown, fallback = REPORT_DEFAULT_TZ): string {
  const z = typeof tz === 'string' ? tz.trim() : '';
  if (z) { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } catch { /* not a zone */ } }
  return fallback;
}
/** The wall clock in `tz` at `ms`: year, month (1 to 12), day, and how far it runs ahead of UTC. Pure. */
function zoneClock(ms: number, tz: string): { y: number; m: number; d: number; aheadMs: number } {
  const p: Record<string, number> = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms))) {
    if (x.type !== 'literal') p[x.type] = Number(x.value);
  }
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return { y: p.year, m: p.month, d: p.day, aheadMs: wall - Math.floor(ms / 1000) * 1000 };
}
/** The moment the day y-m-d (m from 1) starts in `tz`. Pure. */
function zoneMidnight(y: number, m: number, d: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - zoneClock(guess, tz).aheadMs;
  const again = guess - zoneClock(first, tz).aheadMs;   // a clock change between the two guesses
  return again;
}

/** The month before the one `nowIso` is in on the `tz` clock, as YYYY-MM, with its bounds. Pure. */
export function lastMonth(nowIso: string, tz = 'UTC'): { month: string; startIso: string; endIso: string; label: string } {
  const zone = reportZone(tz, 'UTC');
  const { y, m } = zoneClock(Date.parse(nowIso), zone);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  const month = `${py}-${String(pm).padStart(2, '0')}`;
  return {
    month,
    startIso: new Date(zoneMidnight(py, pm, 1, zone)).toISOString(),
    endIso: new Date(zoneMidnight(y, m, 1, zone)).toISOString(),
    label: new Date(Date.UTC(py, pm - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  };
}
/** Any month's bounds on the `tz` clock, as lastMonth gives last month's; null for
 *  something that isn't a YYYY-MM month (item 179: an older report on the shelf). Pure. */
export function monthWindow(month: string, tz = 'UTC'): { month: string; startIso: string; endIso: string; label: string } | null {
  const mm = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month || ''));
  if (!mm) return null;
  const zone = reportZone(tz, 'UTC');
  const y = Number(mm[1]), m = Number(mm[2]);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return {
    month: mm[0],
    startIso: new Date(zoneMidnight(y, m, 1, zone)).toISOString(),
    endIso: new Date(zoneMidnight(ny, nm, 1, zone)).toISOString(),
    label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  };
}
/** The month `nowIso` is in on the `tz` clock, as YYYY-MM. Pure. */
export function monthNow(nowIso: string, tz = 'UTC'): string {
  const { y, m } = zoneClock(Date.parse(nowIso), reportZone(tz, 'UTC'));
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** Item 266: whether Google's numbers for `month` (YYYY-MM) are in: the stored month was
 *  read on or after the 4th of the month after, on the UTC clock the daily read keeps. Pure. */
export function googleMonthIn(storedAt: string | null | undefined, month: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  const t = storedAt ? Date.parse(storedAt) : NaN;
  if (!m || !Number.isFinite(t)) return false;
  return t >= Date.UTC(Number(m[1]), Number(m[2]), GOOGLE_MONTH_WHOLE_DAY);   // month index m[2] is the month AFTER (0-based)
}
/** What the job knows about a site's Google numbers for the month: connected or not, and
 *  when the stored month was last read. Not connected: nothing to wait for. */
export interface GoogleGate { connected: boolean; stored_at: string | null }

/** Is it time to send last month's report to this site? Pure: the 4th to 6th of a month on
 *  the site's clock, from nine in the morning there, the switch on, last month not sent yet, and (item 266) for a site with
 *  Google connected, its month read whole, or the 6th come. With no `google` given, the
 *  date alone decides (the first read of the loop; the claim reads it again with it). */
export function reportDueNow(setting: ReportSetting, nowIso: string, tz = 'UTC', google?: GoogleGate | null): boolean {
  if (!setting.enabled) return false;
  if (!morningYet(localClock(reportZone(tz, 'UTC'), Date.parse(nowIso)))) return false;   // builder item 751 (F273): it went in the first minutes of the 4th, while its reader slept
  const day = zoneClock(Date.parse(nowIso), reportZone(tz, 'UTC')).d;
  const month = lastMonth(nowIso, tz).month;
  // builder item 701: a month whose run was cut off is due again; one tried and not finished has a day more
  const left = leftOver(setting.claim, month, nowIso), tried = left || (setting.last_month !== month && setting.tries?.month === month);
  if (day < REPORT_SEND_FROM || day > REPORT_SEND_TO + (tried ? 1 : 0)) return false;
  if (setting.last_month === month && !left) return false;
  if (google && google.connected && day < REPORT_SEND_TO && !googleMonthIn(google.stored_at, month)) return false;
  return true;
}
/** Can it be a send day anywhere, or the day after, when a month that was tried and not finished may still go (builder item
 *  701), from nine in the morning (751)? Zones run from 12 hours behind UTC to 14 ahead, so on any other day the monthly job
 *  reads nothing at all. Pure. */
export function anyZoneInSendDays(nowIso: string): boolean {
  const ms = Date.parse(nowIso);
  return [-12, 14].some((h) => { const d = new Date(ms + h * 3_600_000).getUTCDate(); return d >= REPORT_SEND_FROM && d <= REPORT_SEND_TO + 1; });
}

/** Fold the month's reads into the report's numbers. Pure. */
export function foldReport(i: { month: string; label: string; startMs: number; endMs: number; visits: VisitRow[] | null; enquiries: number | null; publishes: Array<{ created_at: string }> | null; address: string; visitsCap: number; timeZone?: string }): ReportData {
  const inMonth = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) && t >= i.startMs && t < i.endMs; };
  let visitors: number | null = null, pageviews: number | null = null, topPages: ReportData['topPages'] = [], truncated = false;
  let contacts: ReportData['contacts'] = null;
  if (i.visits) {
    const rows = i.visits.filter((v) => inMonth(String(v.ts)));
    // builder item 955 (F512): these are the month's own rows already, so the days only have to reach back past its start.
    // Rounded, November came to 30, though the clocks go back in it: its first hour was in no report
    const days = Math.ceil((i.endMs - i.startMs) / 86_400_000) + 1;
    const agg = aggregateVisits(rows, i.endMs, days);
    visitors = agg.visitors; pageviews = agg.pageviews; topPages = agg.topPages.slice(0, 5); truncated = i.visits.length >= i.visitsCap;
    contacts = { calls: agg.events.phone || 0, emails: agg.events.email || 0, prior: null };   // item 219
  }
  const pubs = i.publishes ? i.publishes.filter((p) => inMonth(p.created_at)) : null;
  const lastPublishedAt = pubs && pubs.length ? pubs.map((p) => p.created_at).sort().slice(-1)[0] : null;
  return { month: i.month, monthLabel: i.label, visitors, pageviews, truncated, enquiries: i.enquiries, topPages, publishes: pubs ? pubs.length : null, lastPublishedAt, address: i.address, ...(i.timeZone ? { timeZone: i.timeZone } : {}),
    siteName: '', priorLabel: '', priorVisitors: null, search: null, followed: [], ai: null, reviews: null, health: null, speed: null, googleSpeed: null, maps: null, contacts, drop: null };
}

/** Builder list item 185: the map rank grid for the report, from the scans in the month and
 *  the month before. Each search's monthly scan when there is one, else its newest. Null
 *  when nothing was scanned that month. Pure. */
export function foldMaps(i: { phrases: string[]; now: [number, number]; prior: [number, number]; scans: Array<{ phrase: string; kind: string; scanned_at: string; size: number; spacing_mi: number; ranks: Array<number | null>; top3: number; total: number }> | null }): ReportMaps | null {
  if (!i.scans || !i.phrases.length) return null;
  const pick = (phrase: string, [from, to]: [number, number]) => {
    const mine = (i.scans || []).filter((s) => String(s.phrase).toLowerCase() === phrase.toLowerCase() && Date.parse(s.scanned_at) >= from && Date.parse(s.scanned_at) < to)
      .sort((a, b) => Date.parse(b.scanned_at) - Date.parse(a.scanned_at));
    return mine.find((s) => s.kind === 'monthly') || mine[0] || null;
  };
  const lines = i.phrases.map((p) => ({ phrase: p, now: pick(p, i.now), before: pick(p, i.prior) })).filter((x) => x.now);
  if (!lines.length) return null;
  const [first, ...rest] = lines;
  const s = first.now!;
  const ranks = Array.isArray(s.ranks) ? s.ranks.map((v) => (v == null ? null : Number(v))) : [];
  return {
    phrase: first.phrase, size: Number(s.size) || 7, spacing: Number(s.spacing_mi) || 1, ranks, top3: Number(s.top3) || 0, total: Number(s.total) || ranks.length,
    priorTop3: first.before ? Number(first.before.top3) || 0 : null, checkedAt: String(s.scanned_at),
    others: rest.map((x) => ({ phrase: x.phrase, top3: Number(x.now!.top3) || 0, total: Number(x.now!.total) || 0 })),
  };
}

const MAP_COLOURS: Record<string, string> = { top3: '#11744a', top10: '#f2b544', top20: '#ec7a3f', out: '#bf3535', gap: '#4a4763' };
/** The email's part: a small grid as a table of coloured cells, and the sentence. Pure. */
export function mapsHtml(m: ReportMaps, tz?: string | null): string {
  const rowsHtml = Array.from({ length: m.size }, (_, r) => `<tr>${m.ranks.slice(r * m.size, (r + 1) * m.size).map((v) => `<td style="width:12px;height:12px;padding:0;background:${MAP_COLOURS[mapBand(v)]};border-radius:3px;font-size:0;line-height:0">&nbsp;</td>`).join('')}</tr>`).join('');
  const grid = `<table role="presentation" cellpadding="0" cellspacing="2" style="background:#171522;border-radius:10px;padding:6px;border-collapse:separate">${rowsHtml}</table>`;
  const others = m.others.map((o) => `<br><span style="color:#6b6478">${esc(o.phrase)}: top 3 at ${o.top3} of ${o.total} spots</span>`).join('');
  const key = [['top3', 'Top 3'], ['top10', '4 to 10'], ['top20', '11 to 20'], ['out', 'Not in the top 20']].map(([k, w]) => `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${MAP_COLOURS[k]};vertical-align:middle"></span>&nbsp;${w}`).join(' &nbsp; ');
  return `<p style="margin:14px 0 6px"><strong>On Google Maps</strong></p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px"><tr><td width="${m.size * 14 + 16}" style="vertical-align:top;padding:0 16px 0 0">${grid}</td><td style="vertical-align:middle">${esc(mapsSentence(m))}${others}</td></tr></table><p style="margin:0 0 6px;font-size:12px;color:#6b6478">${key}</p><p style="margin:0 0 8px;font-size:12px;color:#6b6478">${esc(mapsFootnote(m, tz))}</p>`;
}

/** Builder list item 184: the fuller report's parts from their reads (null = not read). Pure. */
export function foldExtras(i: {
  month: string; prior: string;
  priorVisitors: Array<{ month: string; visitors: number }> | null;
  signals: Array<{ metric: string; period: string; value: number }> | null;
  followed: string[]; terms: Array<{ key: string; period: string; clicks: number; position: number | null }> | null;
  ai: Array<{ month: string; asked: number; named: number; engines?: string[] | null; results?: Array<{ q: string; answers?: Array<{ named: boolean | null; name?: string }> }> }> | null;
  gbp: { rating?: unknown; review_count?: unknown; new_reviews?: unknown; unreplied_reviews?: unknown } | null; ownNew: number | null;
  health: Array<{ day: string; critical: number; warning: number; fingerprints?: string[] | null }> | null;
}): Pick<ReportData, 'priorVisitors' | 'search' | 'followed' | 'ai' | 'reviews' | 'health'> {
  const sig = (metric: string, period: string) => { const r = (i.signals || []).find((x) => x.metric === metric && x.period === period); return r ? Number(r.value) || 0 : null; };
  const clicks = sig('search_clicks', i.month);
  const search = i.signals && clicks !== null ? { clicks, impressions: sig('search_impressions', i.month) || 0, priorClicks: sig('search_clicks', i.prior), priorImpressions: sig('search_impressions', i.prior) } : null;
  const term = (k: string, p: string) => (i.terms || []).find((t) => t.key === k && t.period === p) || null;
  const followed = i.terms ? i.followed.map((k) => ({ term: k, position: term(k, i.month)?.position ?? null, priorPosition: term(k, i.prior)?.position ?? null, clicks: Number(term(k, i.month)?.clicks) || 0 })) : [];
  const checks = (i.ai || []).slice().sort((a, b) => b.month.localeCompare(a.month));
  const latest = checks[0] || null, before = checks[1] || null;
  const ai = latest ? {
    month: latest.month, asked: Number(latest.asked) || 0, named: Number(latest.named) || 0, priorNamed: before ? Number(before.named) || 0 : null,
    engines: [...new Set((latest.results || []).flatMap((r) => (r.answers || []).map((a) => a.name || '')).filter(Boolean))].join(' and ') || 'Claude',
    questions: (latest.results || []).map((r) => ({ q: String(r.q || ''), named: (r.answers || []).some((a) => a.named === true) ? true : (r.answers || []).some((a) => a.named === false) ? false : null })),
    newlyNamed: (() => {
      const was = new Set((before?.results || []).filter((r) => (r.answers || []).some((a) => a.named === true)).map((r) => r.q));
      return (latest.results || []).find((r) => (r.answers || []).some((a) => a.named === true) && before && !was.has(r.q))?.q || null;
    })(),
  } : null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const reviews = i.gbp || i.ownNew ? { rating: num(i.gbp?.rating), count: num(i.gbp?.review_count), newGoogle: num(i.gbp?.new_reviews), unreplied: num(i.gbp?.unreplied_reviews), ownNew: i.ownNew } : null;
  const days = (i.health || []).slice().sort((a, b) => b.day.localeCompare(a.day));
  const now = days[0] || null;
  const then = now ? days.find((d) => Date.parse(now.day) - Date.parse(d.day) >= 28 * 86_400_000) || null : null;
  const n = (d: { critical: number; warning: number }) => (Number(d.critical) || 0) + (Number(d.warning) || 0);
  const health = now ? { n: n(now), then: then ? n(then) : null, fixed: then && Array.isArray(then.fingerprints) && Array.isArray(now.fingerprints) ? new Set(then.fingerprints.filter((f) => !now.fingerprints!.includes(f)).map((f) => f.split('|')[1])).size : 0 } : null;
  const pv = (i.priorVisitors || []).find((r) => r.month === i.prior);
  return { priorVisitors: i.priorVisitors ? (pv ? Number(pv.visitors) || 0 : 0) : null, search, followed, ai, reviews, health };
}

const n1 = (n: number) => n.toLocaleString('en-US');
/** Builder list item 219, worded by item 381: "15 taps on your phone number and 8 on your email
 *  address, up 5 on September", or null when nobody pressed either, this month or the one before.
 *  They are taps (on a computer a tap on a number calls nobody), never "calls", which is the word
 *  Google's listing uses for calls it counts itself. Pure. */
export function contactWords(c: { calls: number; emails: number; prior: number | null }, priorLabel: string): string | null {
  const total = c.calls + c.emails;
  if (!total && !c.prior) return null;
  const taps = (n: number) => `${n1(n)} tap${n === 1 ? '' : 's'}`;
  const what = c.calls && c.emails ? `${taps(c.calls)} on your phone number and ${n1(c.emails)} on your email address`
    : c.calls ? `${taps(c.calls)} on your phone number`
    : c.emails ? `${taps(c.emails)} on your email address`
    : 'Nobody pressed a phone number or email address';
  const was = priorLabel || 'the month before';
  const change = c.prior === null ? '' : total === c.prior ? `, the same as ${was}` : `, ${total > c.prior ? 'up' : 'down'} ${n1(Math.abs(total - c.prior))} on ${was}`;
  return what + change;
}
const ordinalOf = ordinalEnd;   // builder item 748: the one ordinal (lib/report_words.ts)
const pageName = (p: string) => p === '/' || p === '' ? 'Home page' : p.replace(/^\//, '').replace(/\/$/, '').replace(/[-_]/g, ' ').replace(/\//g, ' › ');

/** The email body (inside the branded shell). Pure. Every line is a sentence; a part
 *  that couldn't be read is said so, never shown as zero. */
export function reportHtml(d: ReportData, o: { studioName: string; note: string; clientName?: string | null; pdf?: string | null; off?: ReportPart[]; proposal?: string | null; care?: string | null; time?: string | null }): { subject: string; html: string } {
  const who = (o.clientName || '').trim();
  const parts: string[] = [];
  const on = (p: ReportPart) => !(o.off || []).includes(p) && partsFor(!!d.watched).includes(p);   // items 160: a part the studio switched off never shows (943: nor one that isn't counted there)
  parts.push(`<p style="margin:0 0 6px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#6b6478">Your website in ${esc(d.monthLabel)}</p>`);
  parts.push(`<h1 style="margin:0 0 14px;font-family:'Iowan Old Style',Palatino,Georgia,serif;font-size:24px;line-height:1.2">${who ? `${esc(who)}, here’s` : 'Here’s'} how your website did${d.address ? ` at <a href="${esc(d.address)}" style="text-decoration:none">${esc(d.address.replace(/^https?:\/\//, ''))}</a>` : ''}.</h1>`);
  if (o.note.trim()) parts.push(`<blockquote style="margin:0 0 18px;padding:12px 16px;border-left:3px solid #d6d4e2;background:#f7f6fb;border-radius:0 10px 10px 0;color:#2b2540">${esc(o.note.trim()).replace(/\n/g, '<br>')}<br><span style="font-size:13px;color:#6b6478">${esc(o.studioName)}</span></blockquote>`);
  // sales item 261: what the studio did for them that month (the "This month" board's words)
  if (String(o.care || '').trim()) parts.push(`<p style="margin:0 0 6px"><strong>What we did this month</strong></p><p style="margin:0 0 18px;color:#2b2540">${esc(String(o.care).trim()).replace(/\n/g, '<br>')}</p>`);
  if (String(o.time || '').trim()) parts.push(`<p style="margin:0 0 18px;color:#2b2540">${esc(String(o.time).trim())}</p>`);   // sales item 199: the total, never a note
  // builder list item 219: three tiles share the row (a third for the phone and email taps, item 381's words)
  const tileSpecs: Array<[string, string, string]> = [];
  const tile = (label: string, value: string, sub: string, width: number) => `<td width="${width}%" style="padding:0 6px 12px 0;vertical-align:top"><div style="background:#f7f6fb;border-radius:12px;padding:14px 16px"><div style="font-size:12px;color:#6b6478">${label}</div><div style="font-size:26px;font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:4px 0 2px">${value}</div><div style="font-size:12px;color:#6b6478">${sub}</div></div></td>`;
  // bug hunt H5: the counter knows a person for one day only, so a month's count is visits
  if (!on('visits')) { /* left out */ }
  else if (d.visitors === null) tileSpecs.push(['Visits', '—', 'We couldn’t read the visit counts this time.']);
  else tileSpecs.push(['Visits', n1(d.visitors), `${n1(d.pageviews || 0)} page${(d.pageviews || 0) === 1 ? '' : 's'} viewed${d.truncated ? ', from recent activity' : ''}${changeOn(d.visitors, d.priorVisitors, d.priorLabel) ? `, ${changeOn(d.visitors, d.priorVisitors, d.priorLabel)}` : ''}${d.drop && d.drop.short ? `, <span style="color:#bf3535">${esc(d.drop.short.charAt(0).toLowerCase() + d.drop.short.slice(1))}</span>` : ''}`]);
  // item 219: rides the Enquiries switch, as both are people reaching out; a month with none, and none before, says nothing
  const contacts = d.contacts && on('enquiries') ? contactWords(d.contacts, d.priorLabel) : null;
  if (contacts) tileSpecs.push(['Phone and email taps', n1(d.contacts!.calls + d.contacts!.emails), contacts]);
  if (!on('enquiries')) { /* left out */ }
  else if (d.enquiries === null) tileSpecs.push(['Enquiries', '—', 'We couldn’t read the enquiries this time.']);
  else tileSpecs.push(['Enquiries', n1(d.enquiries), d.enquiries === 0 ? 'No one wrote in through the site' : `${d.enquiries === 1 ? 'Someone' : 'People'} wrote in through your site`]);
  const tiles = tileSpecs.map(([l, v, sub]) => tile(l, v, sub, Math.floor(100 / tileSpecs.length)));
  if (tiles.length) parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${tiles.join('')}</tr></table>`);
  if (d.watched && on('watched')) parts.push(watchedHtml(d.watched, d.monthLabel));
  // ── builder list item 184: Google, AI answers, reviews and health ──
  const up = (c: string) => `<span style="color:${/^down/.test(c) ? '#bf3535' : '#11744a'}">${esc(c)}</span>`;
  if (d.search && on('google')) {
    const c = changeOn(d.search.clicks, d.search.priorClicks, d.priorLabel);
    parts.push(`<p style="margin:14px 0 6px"><strong>On Google</strong></p><p style="margin:0 0 8px">${n1(d.search.clicks)} click${d.search.clicks === 1 ? '' : 's'} to your site and ${n1(d.search.impressions)} times seen${c ? `, ${up(c)}` : ''}.</p>`);
    if (d.followed.length) {
      parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;font-size:14px">${d.followed.map((f) => {
        const move = f.position !== null && f.priorPosition !== null ? Math.round(f.priorPosition) - Math.round(f.position) : null;
        const where = f.position === null ? '<span style="color:#6b6478">not seen this month</span>' : `<strong>${Math.round(f.position)}${ordinalOf(Math.round(f.position))}</strong> on Google${move ? ` ${up(`${move > 0 ? 'up' : 'down'} ${Math.abs(move)} place${Math.abs(move) === 1 ? '' : 's'}`)}` : ''}`;
        return `<tr><td style="padding:6px 0;border-top:1px solid #eee9e0">${esc(f.term)}</td><td style="padding:6px 0;border-top:1px solid #eee9e0;text-align:right">${where}</td></tr>`;
      }).join('')}</table>`);
    }
  }
  if (d.maps && on('maps')) parts.push(mapsHtml(d.maps, d.timeZone));   // builder list item 185
  if (d.ai && on('ai')) {
    const was = d.ai.priorNamed;
    parts.push(`<p style="margin:14px 0 6px"><strong>In AI answers</strong></p><p style="margin:0 0 8px">${esc(d.ai.engines)} named ${esc(d.siteName || 'you')} for ${d.ai.named} of the ${d.ai.asked} questions we ask it each month${was === null ? '' : was === d.ai.named ? ', the same as the month before' : `, ${d.ai.named > was ? 'up' : 'down'} from ${was}`}.${d.ai.newlyNamed ? ` New this month: “${esc(d.ai.newlyNamed)}”.` : ''}</p>`);
  }
  if (d.reviews && (d.reviews.count !== null || d.reviews.ownNew) && on('reviews')) {
    const r = d.reviews, bits: string[] = [];
    if (r.rating !== null && r.count !== null) bits.push(`${r.rating.toFixed(1)} stars from ${n1(r.count)} Google review${r.count === 1 ? '' : 's'}`);
    if (r.newGoogle) bits.push(`${r.newGoogle} new in the last 30 days`);
    if (r.unreplied) bits.push(`${r.unreplied} waiting for your reply`);
    if (r.ownNew) bits.push(`${r.ownNew} new on your site`);
    parts.push(`<p style="margin:14px 0 6px"><strong>Reviews</strong></p><p style="margin:0 0 8px">${esc(bits.join('. '))}.</p>`);
  }
  if (d.health && on('health')) {
    const h = d.health;
    parts.push(`<p style="margin:14px 0 6px"><strong>Website health</strong></p><p style="margin:0 0 8px">${h.n === 0 ? 'Nothing to look at' : `${h.n} thing${h.n === 1 ? '' : 's'} to look at`}${h.then !== null ? (h.then === h.n ? ', the same as a month ago' : `, ${Math.abs(h.then - h.n)} ${h.then > h.n ? 'fewer' : 'more'} than a month ago`) : ''}${h.fixed ? `. ${h.fixed} fixed this month` : ''}.</p>`);
  }
  const fast = speedWords(d.speed);   // builder list item 211: rides the Website health switch
  const scored = speedReportLine(d.googleSpeed ?? null);   // builder item 380: Google's own score, the same switch
  if ((fast || scored) && on('health')) parts.push(`<p style="margin:14px 0 6px"><strong>How fast it loads</strong></p>${[fast, scored].filter(Boolean).map((t) => `<p style="margin:0 0 8px">${esc(t)}</p>`).join('')}`);
  if (!on('pages')) { /* left out */ }
  else if (d.topPages.length) {
    parts.push(`<p style="margin:10px 0 6px"><strong>What people read most</strong></p><ol style="margin:0 0 14px;padding-left:20px">${d.topPages.map((p) => `<li>${esc(pageName(p.path))} <span style="color:#6b6478">· ${n1(p.views)} view${p.views === 1 ? '' : 's'}</span></li>`).join('')}</ol>`);
  } else if (d.visitors !== null && d.visitors === 0 && on('visits')) {
    parts.push(`<p style="margin:10px 0 14px">A quiet month for visitors. ${esc(o.studioName)} can help bring people in; just reply to this email.</p>`);
  }
  if (!on('changes')) { /* left out */ }
  else if (d.publishes === null) parts.push(`<p style="margin:10px 0 14px"><strong>What changed:</strong> we couldn’t read the publish history this time.</p>`);
  else if (d.publishes === 0) parts.push(`<p style="margin:10px 0 14px"><strong>What changed:</strong> nothing was published this month. Your site stayed as it was.</p>`);
  else parts.push(`<p style="margin:10px 0 14px"><strong>What changed:</strong> ${d.publishes === 1 ? 'one update went live' : `${n1(d.publishes)} updates went live`}${d.lastPublishedAt ? `, the last on ${new Date(d.lastPublishedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: reportZone(d.timeZone, 'UTC') })}` : ''}.</p>`);
  // item 176: one suggestion a month, in plain words, answered by replying
  if (o.proposal && o.proposal.trim()) parts.push(`<div style="margin:16px 0 0;padding:14px 16px;border:1px solid #dcd2f7;border-radius:12px;background:#f4f0fd"><p style="margin:0 0 6px"><strong>What we suggest next</strong></p><p style="margin:0 0 8px">${esc(o.proposal.trim())}</p><p style="margin:0;font-weight:600">Reply to this email and we’ll set it up →</p></div>`);
  if (o.pdf) parts.push(`<p style="margin:14px 0 0;padding:10px 12px;border:1px solid #eee9e0;border-radius:10px;font-size:13px"><strong>A copy to keep:</strong> ${esc(o.pdf)} is attached.</p>`);
  parts.push(`<p style="margin:16px 0 0;font-size:13px;color:#6b6478">Sent once a month by ${esc(o.studioName)}. Reply to this email to reach us.</p>`);
  return { subject: `Your website in ${d.monthLabel}`, html: parts.join('') };
}

const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
const VISITS_PAGE = 1000, VISITS_PAGES = 50;   // every page or none (lib/db.ts svcPages); 50,000 visits a month at most
/** The month's reads for one site. Each part is best-effort on its own, and every date comes
 *  from the month's window (item 699), never from now. `historic` draws an older month for the
 *  shelf, where the kept listing copy says nothing about that month. */
export async function loadReportData(site: SiteRow, win: { month: string; startIso: string; endIso: string; label: string }, timeZone?: string, opts: { historic?: boolean } = {}): Promise<ReportData> {
  // builder item 943: nothing counts a website on its own host, so what would only ever read 0 there isn't read at all
  const theirs = site.edition === 'monitor' ? await whereWatched(site) : null;
  // builder item 699 (F447): visits are deleted after VISITS_DAYS, so of a month that began before that a part is left, or
  // nothing. Its count, and what is made of it, isn't known any more: never 0, and never the part
  const keptFrom = opts.historic ? Date.now() - VISITS_DAYS * 86_400_000 : 0, gone = !theirs && Date.parse(win.startIso) < keptFrom;
  const [vq, enq, pq, sq] = await Promise.all([
    theirs || gone ? null : safe(svcPages(`presence_visits?site_id=eq.${site.id}&ts=gte.${win.startIso}&ts=lt.${win.endIso}&kind=not.in.(button,leave)&select=ts,kind,path,ref_host,utm_source,device,country,visitor_hash`, 'ts', VISITS_PAGE, VISITS_PAGES)),
    theirs ? null : safe(svcCount(`presence_form_submissions?site_id=eq.${site.id}&spam=is.false&created_at=gte.${win.startIso}&created_at=lt.${win.endIso}`)),
    theirs ? null : safe(svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&created_at=gte.${win.startIso}&created_at=lt.${win.endIso}&select=created_at&limit=500`)),
    // builder list item 211: how fast pages showed, from the speed each visitor's browser reported as they left (0160)
    theirs || gone ? null : safe(svcPages(`presence_visits?site_id=eq.${site.id}&ts=gte.${win.startIso}&ts=lt.${win.endIso}&kind=eq.leave&lcp_ms=not.is.null&select=path,device,lcp_ms`, 'ts', VISITS_PAGE, 5)),
  ]);
  const rows = <T,>(q: unknown): T[] | null => (q && (q as { ok?: boolean }).ok && Array.isArray((q as { json?: unknown }).json)) ? (q as { json: T[] }).json : null;
  const visits = vq ? (vq.rows as VisitRow[]) : null;
  const base = foldReport({ month: win.month, label: win.label, startMs: Date.parse(win.startIso), endMs: Date.parse(win.endIso), visits, enquiries: typeof enq === 'number' ? enq : null, publishes: rows<{ created_at: string }>(pq), address: !theirs ? siteOrigin(site) : theirs.host ? `https://${theirs.host}` : '', visitsCap: vq?.truncated ? (visits || []).length : Number.MAX_SAFE_INTEGER, timeZone });
  // builder list item 184: Google, the searches followed, AI answers, reviews and health, each best-effort
  // the month before, on the same clock as the report's (bug hunt D7), so the change compares like with like
  const zone = reportZone(timeZone, 'UTC');
  const priorWin = lastMonth(win.startIso, zone), prior = priorWin.month, priorGone = Date.parse(priorWin.startIso) < keptFrom;
  const cid = encodeURIComponent(String(site.client_id || ''));
  const [identQ, pvQ, sigQ, folRaw, aiQ, gbpQ, ownQ, hQ, psiQ] = await Promise.all([
    safe(svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`)),
    theirs || priorGone ? null : safe(svc('rpc/presence_month_visitors', { method: 'POST', body: JSON.stringify({ p_site_ids: [site.id], p_since: priorWin.startIso, p_tz: zone }) })),
    site.client_id ? safe(svc(`signals?client_id=eq.${cid}&source=eq.gsc&metric=in.(search_clicks,search_impressions)&period=in.(${win.month},${prior})&select=metric,period,value&limit=20`)) : Promise.resolve(null),
    safe(readReservedJson(site.id, RESERVED_NAMES.followedSearches)),
    // item 699: the report's own month's check and the one before, never a newer month's
    safe(svc(`presence_ai_checks?site_id=eq.${site.id}&month=lte.${win.month}&select=month,asked,named,engines,results&order=month.desc&limit=2`)),
    opts.historic ? Promise.resolve(null) : safe(svc(`presence_connected_data?site_id=eq.${site.id}&provider_key=eq.google_business_profile&select=data,fetched_at&limit=1`)),
    theirs ? null : safe(svcCount(`presence_reviews?site_id=eq.${site.id}&status=eq.approved&created_at=gte.${win.startIso}&created_at=lt.${win.endIso}`)),
    theirs && !theirs.proven ? null :   // 943: until they prove it is theirs, the checks read the empty draft kept here, not their website
    safe(svc(`presence_health_days?site_id=eq.${site.id}&day=gte.${new Date(Date.parse(win.endIso) - 40 * 86_400_000).toISOString().slice(0, 10)}&day=lt.${monthNow(win.endIso, zone)}-01&select=day,critical,warning,fingerprints&order=day.desc&limit=45`)),   // a kept day is the client's own (builder item 735)
    // builder item 380: Google's speed test runs in and just before the month (before 0530 the read fails: none)
    safe(svc(`presence_speed_scores?site_id=eq.${site.id}&measured_at=gte.${encodeURIComponent(new Date(Date.parse(win.startIso) - 31 * 86_400_000).toISOString())}&measured_at=lt.${encodeURIComponent(win.endIso)}&or=(phones.not.is.null,computers.not.is.null)&select=phones,computers,measured_at&order=measured_at.desc&limit=60`)),
  ]);
  const followed = normalizeFollowed(folRaw).terms.map((t) => t.term);
  const listing = rows<{ data: Record<string, unknown>; fetched_at?: string | null }>(gbpQ)?.[0] || null;
  const gbp = listing && listingFresh(listing.fetched_at, Date.parse(win.endIso)) ? listing.data : null;   // item 699: a copy read for another month is left out
  const termsQ = followed.length && site.client_id ? await safe(svc(`presence_search_terms?client_id=eq.${cid}&dimension=eq.query&key=in.(${followed.map((t) => encodeURIComponent(`"${t.replace(/"/g, '')}"`)).join(',')})&period=in.(${win.month},${prior})&select=key,period,clicks,position&limit=40`)) : null;
  const extras = foldExtras({
    month: win.month, prior,
    priorVisitors: rows<{ month: string; visitors: number }>(pvQ), signals: rows<{ metric: string; period: string; value: number }>(sigQ),
    followed, terms: followed.length ? rows<{ key: string; period: string; clicks: number; position: number | null }>(termsQ) : [],
    ai: rows<any>(aiQ), gbp, ownNew: typeof ownQ === 'number' ? ownQ : null,
    health: rows<{ day: string; critical: number; warning: number; fingerprints?: string[] }>(hQ),
  });
  const siteName = String(rows<{ business_name?: string }>(identQ)?.[0]?.business_name || '').trim();
  // builder list item 219: the month before's presses, and why visits fell when they did (the
  // sources of this month's visits come from the rows already read, unless they were cut short)
  const [priorPresses, drop] = await Promise.all([
    base.contacts && !priorGone ? safe(svcCount(`presence_visits?site_id=eq.${site.id}&kind=in.(phone,email)&ts=gte.${priorWin.startIso}&ts=lt.${win.startIso}`)) : Promise.resolve(null),
    base.visitors !== null && extras.priorVisitors !== null
      ? safe(readVisitDrop(site, { startIso: win.startIso, endIso: win.endIso, priorStartIso: priorWin.startIso, month: win.month, prior, wasLabel: priorWin.label.replace(/ \d{4}$/, ''), name: siteName, now: base.visitors, was: extras.priorVisitors, sourcesNow: visits && !vq?.truncated ? sourcesFromRows(visits) : null }))
      : Promise.resolve(null),
  ]);
  const contacts = base.contacts ? { ...base.contacts, prior: typeof priorPresses === 'number' ? priorPresses : null } : null;
  // builder list item 185: the map rank grid, for clients the studio switched it on for
  const grid = await safe(readGridSetting(site.id));
  const mq = grid && grid.enabled && grid.phrases.length ? await safe(svc(`presence_rank_grid_scans?site_id=eq.${site.id}&scanned_at=gte.${encodeURIComponent(priorWin.startIso)}&scanned_at=lt.${encodeURIComponent(win.endIso)}&select=phrase,kind,scanned_at,size,spacing_mi,ranks,top3,total&order=scanned_at.desc&limit=60`)) : null;
  const maps = grid && mq ? foldMaps({ phrases: grid.phrases, now: [Date.parse(win.startIso), Date.parse(win.endIso)], prior: [Date.parse(priorWin.startIso), Date.parse(win.startIso)], scans: rows<any>(mq) }) : null;
  return { ...base, ...extras, maps, siteName, priorLabel: priorWin.label.replace(/ \d{4}$/, ''), speed: reportSpeed(sq ? sq.rows as SpeedRow[] : null), googleSpeed: reportScore(rows<{ phones: number | null; computers: number | null; measured_at: string }>(psiQ), win.startIso, win.endIso), contacts, drop, ...(gone ? { visits_gone: true as const } : {}), ...(theirs ? { watched: await watchedMonth(site, theirs, win.month, opts.historic) } : {}) };
}

/** Item 266: is Google connected for this site, and when was its `month` last read (the
 *  daily read rewrites the row and stamps observed_at, lib/gsc.ts signalRowsFor). */
export async function googleGateFor(site: SiteRow, month: string): Promise<GoogleGate> {
  const conn = await svc(`presence_connections?site_id=eq.${site.id}&provider_key=eq.google_search_console&status=eq.connected&select=site_id&limit=1`).catch(() => null);
  const connected = !!(conn && conn.ok && Array.isArray(conn.json) && conn.json.length);
  if (!connected || !site.client_id) return { connected: false, stored_at: null };
  const sig = await svc(`signals?client_id=eq.${encodeURIComponent(String(site.client_id))}&source=eq.gsc&metric=eq.search_clicks&period=eq.${encodeURIComponent(month)}&select=observed_at&limit=1`).catch(() => null);
  const row = sig && sig.ok && Array.isArray(sig.json) ? (sig.json[0] as { observed_at?: string } | undefined) : undefined;
  return { connected: true, stored_at: row?.observed_at ? String(row.observed_at) : null };
}

/** The studio that looks after this client site (the active service link): its brand,
 *  and the reply home, so a client's reply lands in the studio's Inbox. */
const studioSiteOf = (siteId: string) => studioSiteFor(siteId);   // item 267: the service link, else the studio's list of sites
/** Item 268: the client's address from wherever their record keeps it (lib/client_reach.ts). */
const clientOf = (site: SiteRow) => clientReach(site.client_id);
/** The client's address, their name, and why they can't be emailed (or null). Read
 *  before anything else, so a client who can't be reached costs two small reads. */
export async function reachOf(site: SiteRow): Promise<{ email: string | null; name: string | null; blocked: string | null; unread?: true }> {
  const c = await clientOf(site);
  if (c.unread) return { ...c, blocked: null };   // sales item 474: a record that couldn't be read is not one with no email
  let suppression: string | null = null;
  if (c.email) { const { suppressionOf } = await import('../routes/email_infra.ts'); suppression = await suppressionOf(c.email, await reportScope(site)).catch(() => null); }
  return { ...c, blocked: blockedReason(c.email, suppression) };
}

/** Builder item 532: whose unsubscribe list the report answers to. It goes out in the studio's
 *  name (sendReport), so the studio's own list, or the site's when it has no studio. */
export async function reportScope(site: SiteRow): Promise<string> {
  const { scopeOf } = await import('../routes/email_infra.ts');
  return scopeOf((await studioSiteOf(site.id).catch(() => null)) || site.id);
}

/** D7: each site's own time zone (Business details), Los Angeles when none is set or the read fails. */
export async function zonesOf(siteIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(siteIds)].filter(Boolean);
  for (let i = 0; i < ids.length; i += 100) {
    const r = await svc(`presence_locations?site_id=in.(${ids.slice(i, i + 100).join(',')})&select=site_id,timezone`).catch(() => null);
    for (const row of (r && r.ok && Array.isArray(r.json) ? r.json : []) as Array<{ site_id: string; timezone?: string }>) if (!out.has(String(row.site_id))) out.set(String(row.site_id), reportZone(row.timezone));
  }
  for (const id of ids) if (!out.has(id)) out.set(id, REPORT_DEFAULT_TZ);
  return out;
}
const zoneOfSite = async (siteId: string): Promise<string> => (await zonesOf([siteId])).get(siteId) || REPORT_DEFAULT_TZ;

export async function readReportSetting(siteId: string): Promise<ReportSetting> {
  return normalizeReportSetting(await readReservedJson(siteId, RESERVED_NAMES.monthlyReport));
}

/** Compose and send one site's report for a window, to `to`. Replies belong to the
 *  STUDIO's site: the reply door (routes/inbound_email.ts) admits a client only
 *  through their link to the studio, so a reply address built from the client's
 *  own site id would drop every reply as unknown (review finding 1). Items 160 and
 *  176: the parts the studio switched off stay out, the month's suggestion goes in
 *  (`proposal`), and the studio's copy says whose report it is. `data` may come
 *  read already (the job reads it once for the quiet-month check). */
export async function sendReport(site: SiteRow, win: ReturnType<typeof lastMonth>, setting: ReportSetting, to: string, opts: { preview?: boolean; copy?: boolean; clientName?: string | null; timeZone?: string; data?: ReportData | null; proposal?: string | null; key?: string; result?: SendResult; from?: { studio: string | null; brand: EmailBrand } } = {}): Promise<boolean> {
  const studio = opts.from ? opts.from.studio : await studioSiteOf(site.id);
  const [data, brand] = await Promise.all([opts.data ? Promise.resolve(opts.data) : loadReportData(site, win, opts.timeZone), opts.from ? opts.from.brand : studio ? loadEmailBrand(studio) : Promise.resolve(EMAIL_BRAND_DEFAULT)]);
  // item 184: a PDF copy to keep, attached unless the studio switched it off
  const file = setting.pdf !== false ? reportFileName(data.siteName, data.monthLabel) : null;
  // sales item 261: what the studio did that month for this client (the "This month" board), when it wrote it
  const care = await import('../lib/care_month.ts').then((m) => m.careForReport(site.id, `${win.month}-01`)).catch(() => '');
  // sales item 199: the month's time, only when the studio ticked it on this customer
  // the studio couldn't be found: its own reads (the preview, its copy) say the line is missing, the client's report leaves it out
  const time = !setting.show_time ? '' : !studio ? (opts.preview || opts.copy ? 'The time you spent is left out: we couldn’t find which studio logged it. Send a preview again in a moment to check.' : '')
    : await import('../lib/customer_time.ts').then((m) => m.timeLineForReport(studio, site.client_id, win.month)).catch(() => 'We couldn’t read the time we spent for you this time.');
  const { subject, html } = reportHtml(data, { studioName: brand.name, note: setting.note, clientName: opts.clientName ?? null, pdf: file, off: setting.parts_off, proposal: opts.proposal ?? null, care, time });
  const attachments = file ? [{ filename: file, content: reportPdf(data, { studioName: brand.name, accent: brand.accent, clientName: opts.clientName ?? null, siteName: data.siteName || 'Your website', off: setting.parts_off, proposal: opts.proposal ?? null }) }] : undefined;
  const mark = opts.preview ? '[Preview] ' : opts.copy ? '[Your copy] ' : '';
  const body = opts.copy ? `<p style="margin:0 0 14px;padding:8px 12px;border-radius:8px;background:#f7f6fb;font-size:13px;color:#6b6478">Your copy of the report ${esc(data.siteName || 'your client')} got.</p>${html}` : html;
  return await sendEmail(to, mark + subject, body, brand, { siteId: studio || site.id, asBusiness: true, ...(attachments ? { attachments } : {}), ...(opts.key ? { key: opts.key } : {}), ...(opts.result ? { result: opts.result } : {}) });   // sales item 92: from the studio, in its name; 701: the key a second try carries
}

/** Item 176: this month's suggestion, and the ones it could have been (best first), from
 *  the client's Do next list. Reads nothing for "off" or "my own words". */
export async function proposalFor(site: SiteRow, s: ReportSetting, month: string, nowIso = new Date().toISOString(), wantOptions = false): Promise<{ next: Proposal | null; options: Proposal[] }> {
  if (s.propose.mode === 'own' || (s.propose.mode === 'off' && !wantOptions)) return { next: pickProposal(s.propose, [], month), options: [] };
  const { doNextFacts } = await import('../agency/do_next.ts');
  const [facts0, decisions] = await Promise.all([doNextFacts(site, async () => ({})), readReservedJson(site.id, RESERVED_NAMES.doNext).catch(() => null)]);
  // builder item 809 (review of PR 720, M2): Do next's website rows are the site's list of what's left; a report to the
  // client suggests only what comes after going live and the nice-to-haves, never "Publish the website" or "Add a phone number"
  const { forClientReport } = await import('../lib/site_left.ts');
  const facts = { ...facts0, search: forClientReport(facts0.search as Array<{ stage?: unknown }> | null) as typeof facts0.search };
  if (site.edition === 'monitor' && !(await whereWatched(site)).proven) { facts.health = null; facts.ideas = []; }   // builder item 943: those come from checks of the draft kept here, not of their website
  const cands = proposalCandidates(facts, normalizeDecisions(decisions).decided, nowIso);
  return { next: pickProposal(s.propose, cands, month), options: cands.slice(0, 3) };
}

/** Thrown inside a claim when the month is no longer due, so nothing is written. */
class NotDue extends Error {}
const SAVE = (siteId: string, change: (s: ReportSetting) => ReportSetting) =>
  updateReservedJson(siteId, RESERVED_NAMES.monthlyReport, (cur) => change(normalizeReportSetting(cur)), 'monthly-report');

/** Pure: what to record after a send that failed. Under the cap the month is let
 *  go again (tried on the next tick); at the cap it is handled, as failed. Builder item
 *  701: one that may have gone all the same (`unsure`, or an earlier try that was) keeps
 *  its key for the next try, and at the cap is said as not known. */
export function afterFailure(s: ReportSetting, month: string, before: string | null, nowIso: string, unsure = false): ReportSetting {
  const count = (s.tries && s.tries.month === month ? s.tries.count : 0) + 1;
  const { claim, ...rest } = s;
  const maybe = claim && claim.month === month && (unsure || claim.key !== claim.at) ? claim : null;
  if (count >= REPORT_MAX_TRIES) return { ...rest, last_month: month, tries: { month, count }, last_result: { month, status: 'failed', reason: maybe ? 'not_known' : 'send_failed', at: nowIso } };
  return { ...rest, last_month: s.last_month === month ? before : s.last_month, tries: { month, count }, ...(maybe ? { claim: { ...maybe, open: false } } : {}) };
}
/** Pure: the setting once this run has the month (builder item 701). A run that was cut off
 *  counts as a try. After the last one, or once the email service has forgotten the first
 *  try's key, the month is given up on (no `claim` comes back), and said as not known. */
export function takeReport(s: ReportSetting, month: string, nowIso: string): ReportSetting {
  const { claim, ...rest } = s;
  const c = claim && claim.month === month ? claim : null, left = leftOver(c, month, nowIso);
  const tries = left ? { month, count: (s.tries && s.tries.month === month ? s.tries.count : 0) + 1 } : s.tries;
  if (c && ((left && tries!.count >= REPORT_MAX_TRIES) || keyForgotten(c, nowIso))) return { ...rest, last_month: month, tries, last_result: { month, status: 'failed', reason: 'not_known', at: nowIso } };
  return { ...rest, last_month: month, tries, claim: { month, at: nowIso, key: c ? c.key : nowIso, was: left ? c!.was : s.last_month, open: true } };
}
/** Pure: what the cards say became of the last month. One that was taken and never finished,
 *  with no try left to come, is said as not known (builder item 701). */
export function reportResult(s: ReportSetting, nowIso: string): ReportResult | null {
  const c = s.claim;
  return c && c.month > (s.last_result?.month || '') && keyForgotten(c, nowIso) ? { month: c.month, status: 'failed', reason: 'not_known', at: c.at } : s.last_result;
}

/** Item 699: a month that went out before copies were kept gets one, drawn from its own window
 *  on the studio's clock, a few a run. Only a draw that found visits is kept: visits are deleted
 *  after six months, and a month drawn after that would keep a false 0 (it stays drawn fresh).
 *  A copy already kept is never replaced, and a failed read of the copies does nothing. */
export async function backfillCopies(site: SiteRow, sentMonths: string[], tz: string): Promise<number> {
  const have = normalizeReportCopies(await readReservedJsonOrThrow(site.id, REPORT_COPIES_NAME)).months;
  let kept = 0;
  for (const month of sentMonths.filter((m) => !have[m]).slice(0, COPY_BACKFILL_PER_RUN)) {
    const w = monthWindow(month, tz);
    if (!w) continue;
    const d = await loadReportData(site, w, tz, { historic: true }).catch(() => null);
    if (!d || !(Number(d.visitors) > 0)) continue;
    const saved = await updateReservedJson(site.id, REPORT_COPIES_NAME, (cur) => {
      if (normalizeReportCopies(cur).months[month]) throw new Error('kept');   // one went in meanwhile: keep it
      return withReportCopy(cur, d);
    }, 'monthly-report').catch(() => null);
    if (saved) kept++;
  }
  return kept;
}

/** The monthly job: on the 4th to 6th of a month, every switched-on client site that
 *  hasn't had last month handled yet. Each month is CLAIMED first (a compare-and-swap
 *  on the setting that writes only the month mark), then sent; a client who can't be
 *  emailed is marked skipped once, with the reason, and is not a failure. Item 160: a
 *  month under the studio's visits number is skipped the same way ("quiet"); once the
 *  client's report is out, the extra people and the studio's copy get theirs, each on
 *  its own (one that fails doesn't undo the month). Item 176: the suggestion it carried
 *  is logged, so a picked one rests three months. Item 200: a site that isn't live yet
 *  is skipped once for the month the same way ("not_live", counted as waiting), before
 *  anything else is read, and its first report goes out the month after it goes live. */
export async function runMonthlyReports(limit = 20, nowIso = new Date().toISOString()): Promise<{ sent: number; skipped: number; unreachable: number; failures: number; quiet?: number; waiting?: number; not_due?: boolean }> {
  // D7: each site's month turns on its own clock; on a day no clock is on a send day, read nothing
  if (!anyZoneInSendDays(nowIso)) return { sent: 0, skipped: 0, unreachable: 0, failures: 0, not_due: true };
  // builder item 750: a client in the Trash is sent nothing and their month isn't marked, so one restored in time still gets it; when the Trash can't be read, nobody is this round
  const trash = await theTrash();
  if (!trash) return { sent: 0, skipped: 0, unreachable: 0, failures: 1 };   // said, so it is tried again in 15 minutes
  // Item 209 (review file 06, finding 63): every client with the report on, a page at a
  // time in a set order, until `limit` went out. One read of up to 200 in no order used
  // to be all of it, so past about 100 clients the same ones came back every time.
  let zones = new Map<string, string>();
  const rows = (async function* () {
    for await (const page of svcPaged(`presence_sales_templates?kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.monthlyReport)}&deleted_at=is.null&select=site_id,body`, 'site_id.asc', REPORT_PAGE, REPORT_PAGES)) {
      zones = await zonesOf(page.map((r) => String(r.site_id)));
      yield* page as Array<{ site_id: string; body: string }>;
    }
  })();
  let sent = 0, skipped = 0, unreachable = 0, failures = 0, quiet = 0, waiting = 0;
  for await (const r of rows) {
    if (sent >= limit) break;
    if (trash.sites.has(String(r.site_id))) { skipped++; continue; }
    let seen: ReportSetting; try { seen = normalizeReportSetting(JSON.parse(r.body)); } catch { skipped++; continue; }
    const tz = zones.get(String(r.site_id)) || REPORT_DEFAULT_TZ;
    if (!reportDueNow(seen, nowIso, tz)) { skipped++; continue; }
    const win = lastMonth(nowIso, tz);
    const sq = await svc(`presence_sites?id=eq.${r.site_id}&select=*&limit=1`).catch(() => null);
    if (!sq?.ok) { failures++; continue; }   // sales item 474: nobody answered, so their month stays due
    const site = (Array.isArray(sq.json) ? sq.json[0] : null) as SiteRow | null;
    if (!site) { skipped++; continue; }
    // item 200: "how your website did" for a site nobody can visit yet reads as bad news, so the
    // month is marked skipped with its reason (the same claim: only if still due) and nothing is sent
    // item 266: a site with Google connected waits for its month to be read whole (the 6th sends anyway)
    const google = await googleGateFor(site, win.month).catch(() => null);
    if (!reportDueNow(seen, nowIso, tz, google)) { waiting++; continue; }
    // builder item 943: no website address anywhere, so nothing to report on; one that couldn't be read is not "none", and the next round asks again
    const at = site.edition === 'monitor' ? (await whereWatched(site)).host : 'here';
    if (at === null) { failures++; continue; }
    if (!reportSiteLive(site) || !at) {
      const held = await SAVE(site.id, (s) => {
        if (!reportDueNow(s, nowIso, tz, google)) throw new NotDue();
        return { ...s, claim: undefined, last_month: win.month, tries: null, last_result: { month: win.month, status: 'skipped', reason: at ? 'not_live' : 'no_website', at: nowIso } };
      }).catch(() => null);
      if (held) waiting++; else skipped++;
      continue;
    }
    const reach = await reachOf(site);
    // sales item 474: whose address, or whose name it goes out in, couldn't be read. The month was marked as skipped for good, with
    // "no email on their record" as the reason, or the report went out as Studio OS. It stays due, and the next round asks again
    const from = await studioOf(site.id), brand = from.site ? await loadEmailBrand(from.site) : EMAIL_BRAND_DEFAULT;
    if (reach.unread || from.unread || brand.unread) { failures++; continue; }
    // claim the month: only if it is still due on the LATEST setting; only the month mark (and, for a client who can't be emailed, the reason) changes
    let before: string | null = null, claimedSetting: ReportSetting | null = null;
    let theirs = false;
    const claimed = await SAVE(site.id, (s) => {
      if (!reportDueNow(s, nowIso, tz, google)) throw new NotDue();
      const next: ReportSetting = reach.blocked ? { ...s, claim: undefined, last_month: win.month, last_result: { month: win.month, status: 'skipped', reason: reach.blocked, at: nowIso } } : takeReport(s, win.month, nowIso);
      before = next.claim ? next.claim.was : s.last_month;
      claimedSetting = next;
      return next;
    }).catch((e) => { theirs = e instanceof NotDue; return null; });
    if (!claimed || !claimedSetting) { if (theirs) skipped++; else failures++; continue; }   // another tick has it, or it was switched off; or the save failed. Nothing sent
    if (reach.blocked) { unreachable++; continue; }
    const setting = claimedSetting as ReportSetting, mine = setting.claim;
    if (!mine) { failures++; continue; }   // builder item 701: cut off every time, or too long ago to be sure: given up on, and said
    /** One person's copy, under the key the first try had: true when they have it, from this try or an earlier one. */
    const give = async (to: string, who: string, opts: Parameters<typeof sendReport>[4], came: SendResult = {}) =>
      (await sendReport(site, win, setting, to, { ...opts, from: { studio: from.site, brand }, key: `report-${site.id}-${win.month}-${Date.parse(mine.key)}-${who}`, result: came }).catch(() => false)) || wentBefore(came);
    const data = await loadReportData(site, win, tz).catch(() => null);
    // item 160: a quiet month under the studio's number is skipped once, and the card says so
    if (data && quietMonth(setting.quiet_min, data.visitors)) {
      quiet++;
      await SAVE(site.id, (s) => ({ ...s, claim: undefined, tries: null, last_result: { month: win.month, status: 'skipped', reason: 'quiet', at: nowIso } })).catch(() => null);
      continue;
    }
    const proposal = (await proposalFor(site, setting, win.month, nowIso).catch(() => ({ next: null, options: [] }))).next;
    const came: SendResult = {};
    const ok = await give(reach.email as string, 'client', { clientName: reach.name, timeZone: tz, data, proposal: proposal?.text ?? null }, came);
    if (ok) {
      sent++;
      // the extra people and the studio's copy, each on its own; the do-not-send list is checked at the send
      let cc = 0;
      for (const to of setting.cc) if (await give(to, `cc-${addressTag(to)}`, { timeZone: tz, data, proposal: proposal?.text ?? null })) cc++;
      if (setting.copy_to) await give(setting.copy_to, `copy-${addressTag(setting.copy_to)}`, { copy: true, clientName: reach.name, timeZone: tz, data, proposal: proposal?.text ?? null });
      // item 179: the month joins the client's shelf only now, when it really went out
      await SAVE(site.id, (s) => ({ ...s, claim: undefined, tries: null, last_result: { month: win.month, status: 'sent', reason: null, at: nowIso, ...(cc ? { cc } : {}) }, propose: afterProposal(s.propose, win.month, proposal), sent_months: withSentMonth(s.sent_months, win.month) })).catch(() => null);
      // item 699: the month's numbers as they went out, for the shelf (a failed keep leaves the shelf to draw it honestly from the reads)
      if (data) await updateReservedJson(site.id, REPORT_COPIES_NAME, (cur) => withReportCopy(cur, data), 'monthly-report').catch(() => null);
      await backfillCopies(site, setting.sent_months, tz).catch(() => null);   // item 699: months sent before copies were kept
    } else {
      failures++;
      await SAVE(site.id, (s) => afterFailure(s, win.month, before, nowIso, mayHaveGone(came))).catch(() => null);
    }
  }
  return { sent, skipped, unreachable, failures, ...(quiet ? { quiet } : {}), ...(waiting ? { waiting } : {}) };
}

// ── the site-scoped routes: GET and PUT /report/monthly, POST /report/monthly/preview ──
/** What the card shows: the setting, who it goes to and who of them can't get it, and
 *  (item 176) what the next report would suggest and what else it could. */
async function reportCard(site: SiteRow, s: ReportSetting, principal: { email?: string | null }) {
  const nowIso = new Date().toISOString();
  const theirs = site.edition === 'monitor';
  const [reach, tz, qs, at] = await Promise.all([reachOf(site).catch(() => null), zoneOfSite(site.id), readReservedJson(site.id, RESERVED_NAMES.aiQuestions), theirs ? whereWatched(site) : null]);
  // item 182: what the monthly AI check would cost, for this client's questions (the AI check's seven until they change them)
  const n = normalizeQuestions(qs).questions.length || 7;
  const month = monthNow(nowIso, tz);   // this month's report goes out on the 4th to 6th of next month
  // item 160: an extra person on the do-not-send list is left out at the send; the card says who
  const { suppressionOf } = await import('../routes/email_infra.ts');
  const ccBlocked: Record<string, string> = {};
  const scope = s.cc.length ? await reportScope(site) : '';   // item 532: the studio's own list
  await Promise.all(s.cc.map(async (e) => { const r = await suppressionOf(e, scope).catch(() => null); if (r) ccBlocked[e] = r === 'opt_out' ? 'unsubscribed' : 'bounced'; }));
  const pr = await proposalFor(site, s, month, nowIso, true).catch(() => ({ next: null, options: [] as Proposal[] }));
  return {
    ...s, claim: undefined, ai_claim: undefined, last_result: reportResult(s, nowIso), ai_result: aiResultNow(s, nowIso, tz), note_max: REPORT_NOTE_MAX, next_month: month, blocked: at?.host === '' ? 'no_website' : reach ? reach.blocked : null, ai_questions: n, ai_cost: costWords(n),
    to: reach?.email || null, ...(!reach || reach.unread ? { to_unread: true } : {}), client_name: reach?.name || null, me: principal.email || null,
    cc_max: REPORT_CC_MAX, cc_blocked: ccBlocked, quiet_default: QUIET_DEFAULT, propose_max: PROPOSE_TEXT_MAX,
    parts: partsFor(theirs).map((k) => ({ key: k, words: REPORT_PART_WORDS[k] })), ...(theirs ? { watched: true } : {}),   // builder item 943
    maps_on: (await readGridSetting(site.id).catch(() => null))?.enabled === true,   // item 185: the map part waits for the grid
    propose_next: pr.next, propose_options: pr.options,
    live: reportSiteLive(site),   // item 200: false while the report waits for the website to go live
  };
}
export async function handleReportGet(site: SiteRow, principal: { email?: string | null }, cors: Record<string, string>) {
  return json({ data: await reportCard(site, await readReportSetting(site.id), principal) }, 200, cors);
}
export async function handleReportPut(req: Request, site: SiteRow, principal: { email?: string | null }, cors: Record<string, string>) {
  let b: ReportChange = {}; try { b = await req.json(); } catch { /* answered below */ }
  const known = typeof b.enabled === 'boolean' || typeof b.note === 'string' || typeof b.ai_checks === 'boolean' || typeof b.pdf === 'boolean'
    || Array.isArray(b.parts_off) || Array.isArray(b.cc) || typeof b.copy === 'boolean' || b.quiet_min !== undefined || (!!b.propose && typeof b.propose === 'object');
  if (!known) return json({ error: 'bad_request', message: 'Say whether the report is on, or give the line to send with it.' }, 400, cors);
  // item 160: say plainly what can't be kept, rather than dropping it
  if (Array.isArray(b.parts_off)) {   // at least one part that can show: AI answers and the map part wait for their switches
    const [cur, grid] = await Promise.all([readReportSetting(site.id).catch(() => null), readGridSetting(site.id).catch(() => null)]);
    const off = new Set(normalizePartsOff(b.parts_off));
    const can = (site.edition === 'monitor' ? ['watched', 'ai', 'maps'] as ReportPart[] : partsFor(false)).filter((p) => !(p === 'ai' && !(typeof b.ai_checks === 'boolean' ? b.ai_checks : cur?.ai_checks)) && !(p === 'maps' && grid?.enabled !== true));
    if (can.every((p) => off.has(p))) return json({ error: 'bad_request', message: site.edition === 'monitor' ? 'Leave “What we watched” in: some months the other parts have nothing to say.' : 'Leave at least one part in the report.' }, 400, cors);
  }
  if (Array.isArray(b.cc)) {
    const typed = b.cc.map((x) => String(x ?? '').trim()).filter(Boolean);
    const bad = typed.find((e) => normalizeCc([e]).length === 0);
    if (bad) return json({ error: 'bad_request', message: `“${bad.slice(0, 80)}” isn’t an email address.` }, 400, cors);
    if (typed.length > REPORT_CC_MAX) return json({ error: 'bad_request', message: `Up to ${REPORT_CC_MAX} more people.` }, 400, cors);
  }
  if (b.copy === true && !normalizeCopyTo(principal.email)) return json({ error: 'bad_request', message: 'Your sign-in has no email to send a copy to.' }, 400, cors);
  if (b.quiet_min !== undefined && b.quiet_min !== null && b.quiet_min !== false && normalizeQuiet(b.quiet_min) === null) return json({ error: 'bad_request', message: 'Give the fewest visits as a whole number, 1 or more.' }, 400, cors);
  if (b.propose && typeof b.propose === 'object' && (b.propose as { mode?: unknown }).mode === 'own' && typeof (b.propose as { text?: unknown }).text === 'string' && !(b.propose as { text: string }).text.trim()) return json({ error: 'bad_request', message: 'Write the suggestion, or pick one of ours.' }, 400, cors);
  // switching on for a client who can't be emailed would promise a report that never goes (review finding 2)
  if (b.enabled === true) {
    const none = await noWebsite(site, cors); if (none) return none;   // builder item 943
    const reach = await reachOf(site).catch(() => null);
    if (reach?.blocked) return json({ error: 'cannot_send', blocked: reach.blocked, message: `It can’t go out: ${BLOCK_WORDS[reach.blocked] || 'they can’t be emailed'}.${reach.blocked === 'no_email' ? ' Add their email on their record, then switch it on.' : ''}` }, 409, cors);
  }
  const client = Array.isArray(b.cc) ? await clientOf(site).catch(() => ({ email: null, name: null })) : null;
  if (client) b = { ...b, cc: normalizeCc(b.cc, client.email) };   // their own address is already on the report
  const nowIso = new Date().toISOString();
  const tz = typeof b.enabled === 'boolean' ? await zoneOfSite(site.id) : 'UTC';   // only switching on reads the clock
  const next = await updateReservedJson(site.id, RESERVED_NAMES.monthlyReport, (cur) => applyReportChange(normalizeReportSetting(cur), b, principal.email || null, nowIso, tz), principal.email || 'studio');
  if (!next) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
  // item 176: a change to the suggestion answers with what it now is (one extra read); anything else, the setting alone
  if (b.propose && typeof b.propose === 'object') return json({ data: await reportCard(site, normalizeReportSetting(next), principal) }, 200, cors);
  return json({ data: next }, 200, cors);
}
/** Builder item 943: the answer when there is no website to report on, or when that couldn't be read just now; null when there is one. */
async function noWebsite(site: SiteRow, cors: Record<string, string>): Promise<Response | null> {
  if (site.edition !== 'monitor') return null;
  const { host } = await whereWatched(site);
  if (host) return null;
  return host === null ? json({ error: 'read_failed', message: 'Their website address couldn’t be read just now. Nothing changed; try again in a moment.' }, 502, cors)
    : json({ error: 'cannot_send', blocked: 'no_website', message: 'There’s no report to send: there’s no website address on their record. If they have one, add it there, then try again.' }, 409, cors);
}
/** GET /report/monthly/pdf (item 184): last month's report as a PDF, to download. Items 160 and
 *  176: the parts switched off stay out, and the suggestion the next report would carry is in. */
export async function handleReportPdf(site: SiteRow, cors: Record<string, string>) {
  const none = await noWebsite(site, cors); if (none) return none;
  const [studio, tz, setting] = await Promise.all([studioSiteOf(site.id), zoneOfSite(site.id), readReportSetting(site.id)]);
  const win = lastMonth(new Date().toISOString(), tz);   // D7: last month on the site's clock, as the email has it
  const [data, brand, client, pr] = await Promise.all([loadReportData(site, win, tz), studio ? loadEmailBrand(studio, { logoTtl: 600 }) : Promise.resolve(EMAIL_BRAND_DEFAULT), clientOf(site).catch(() => ({ email: null, name: null })), proposalFor(site, setting, win.month).catch(() => ({ next: null, options: [] as Proposal[] }))]);
  const file = reportFileName(data.siteName, data.monthLabel);
  const bytes = reportPdf(data, { studioName: brand.name, accent: brand.accent, clientName: client.name, siteName: data.siteName || 'Your website', off: setting.parts_off, proposal: pr.next?.text ?? null });
  // Expose-Headers: the page is on another host, and can't read the file's name otherwise
  return new Response(bytes, { status: 200, headers: { ...cors, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}"`, 'Access-Control-Expose-Headers': 'Content-Disposition', 'Cache-Control': 'no-store' } });
}

// ── item 179: the client's own reports, for the Documents shelf in their portal ──
// GET /client/reports lists the months that really went out (the caller's own site's
// setting); GET /client/reports/:month/pdf draws one of them. Only a month on that list:
// the shelf never becomes a way to draw reports nobody sent. Item 699: a month is drawn
// from the numbers kept when it went out; a month sent before they were kept is read
// as it stands today, leaving out what today can't say about it (the Google listing,
// and visits once they are deleted after six months). The shelf calls it "the report
// for October", never a copy of the email. A client_reviewer never gets here (index.ts'
// reviewer boundary).
export async function handleClientReports(site: SiteRow, cors: Record<string, string>) {
  const s = await readReportSetting(site.id);
  const reports = s.sent_months.map((month) => {
    const w = monthWindow(month, 'UTC');
    return { month, label: w ? w.label : month };
  });
  return json({ data: { reports, ...(site.edition === 'monitor' ? { watched: true } : {}) } }, 200, cors);   // builder item 943: the shelf words what is in it
}
export async function handleClientReportPdf(site: SiteRow, month: string, cors: Record<string, string>) {
  if (!monthWindow(month)) return json({ error: 'bad_request', message: 'That isn’t a month.' }, 400, cors);
  const s = await readReportSetting(site.id);
  if (!s.sent_months.includes(month)) return json({ error: 'not_found', message: 'There’s no report for that month.' }, 404, cors);
  const [studio, tz] = await Promise.all([studioSiteOf(site.id), zoneOfSite(site.id)]);
  const win = monthWindow(month, tz) as NonNullable<ReturnType<typeof monthWindow>>;   // the month on the site's clock, as the email had it
  // item 699: a copy that can't be read just now is asked for again, never replaced by what today's records say of that month
  const copies = await readReservedJsonOrThrow(site.id, REPORT_COPIES_NAME).catch(() => { throw new ReadFailed('the reports that went out'); });
  const copy = normalizeReportCopies(copies).months[month] || null;
  // builder item 943: a month kept before then for a website nothing counts ("0 visits") is drawn afresh, from what was watched
  const kept = copy && site.edition === 'monitor' && !copy.watched && !copy.visitors ? null : copy;
  const [data, brand, client] = await Promise.all([kept ? Promise.resolve(kept) : loadReportData(site, win, tz, { historic: true }), studio ? loadEmailBrand(studio, { logoTtl: 600 }) : Promise.resolve(EMAIL_BRAND_DEFAULT), clientOf(site).catch(() => ({ email: null, name: null }))]);
  const file = reportFileName(data.siteName, data.monthLabel);
  // items 160 and 176: the parts the studio left out stay out; a month's suggestion went in the email only
  const bytes = reportPdf(data, { studioName: brand.name, accent: brand.accent, clientName: client.name, siteName: data.siteName || 'Your website', off: s.parts_off });
  return new Response(bytes, { status: 200, headers: { ...cors, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}"`, 'Access-Control-Expose-Headers': 'Content-Disposition', 'Cache-Control': 'no-store' } });
}


/** A preview of last month's report to the caller, now: exactly what the client would
 *  get, with the parts and the suggestion as they stand (items 160 and 176). */
export async function handleReportPreview(site: SiteRow, principal: { email?: string | null }, cors: Record<string, string>) {
  if (!principal.email) return json({ error: 'bad_request', message: 'Your sign-in has no email to send the preview to.' }, 400, cors);
  const none = await noWebsite(site, cors); if (none) return none;
  const [setting, client, tz] = await Promise.all([readReportSetting(site.id), clientOf(site), zoneOfSite(site.id)]);
  const win = lastMonth(new Date().toISOString(), tz);
  const pr = await proposalFor(site, setting, win.month).catch(() => ({ next: null, options: [] as Proposal[] }));
  const ok = await sendReport(site, win, setting, principal.email, { preview: true, clientName: client.name, timeZone: tz, proposal: pr.next?.text ?? null }).catch(() => false);
  if (!ok) return json({ error: 'fetch_failed', message: 'The preview didn’t send. Check that email sending is set up, then try again.' }, 502, cors);
  return json({ data: { sent_to: principal.email } }, 200, cors);
}
