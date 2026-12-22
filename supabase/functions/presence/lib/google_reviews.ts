// ── Google reviews on the site, and replies to them: the pure parts (builder items 545, 378) ──
// The listing connection (connected/adapters.ts readGbp) reads the business's Google reviews for
// their totals. Item 545 lets the owner tick which ones show on the site's reviews wall; item 378
// adds a Reply box under each, sent to Google only when the owner presses Send. The calls live in
// connected/gbp_reviews.ts, the pages' routes in routes/google_reviews.ts, the daily refresh in
// ops/google_reviews.ts, and the live wall's part in lib/google_wall.ts.
//
// Google's terms for the listing connection (developers.google.com/my-business/content/policies,
// read Dec 12 2026) shape every rule here:
//   • what the connection hands back may be kept only for a short while, 30 calendar days at most,
//     kept safe, and never changed or combined: only the ticked reviews are kept, exactly as
//     written, read again daily, and a copy not read again for GOOGLE_COPY_DAYS is deleted. The
//     daily copy of the database leaves them out (.github/workflows/database-copy.yml), and
//     GOOGLE_COPY_DAYS leaves room for Supabase's own backups;
//   • a reply goes only with the owner's own express go-ahead (the Send button), and a studio
//     replying for a business needs the business's say-so first (the page asks for that tick);
//   • replies follow Google's content rules, and Google checks each before it shows: the live wall
//     shows a reply only once Google has published it (publishedReply).
// The review shape is the v4 Review (developers.google.com/my-business/reference/rest/v4/
// accounts.locations.reviews): reviewId, name, reviewer.displayName, reviewer.isAnonymous,
// starRating ONE to FIVE, comment, createTime, updateTime, reviewReply.comment / updateTime /
// reviewReplyState (PENDING, REJECTED or APPROVED). Only the list read and a reply's own answer
// carry that state: the one-review read leaves it out (developers.google.com/my-business/content/
// review-data). A reply's comment is at most 4096 bytes.
import { todayIn } from './special_dates.ts';

/** A kept copy is deleted once this many days pass without Google giving it again. Google's limit
 *  is 30, and Supabase keeps its own daily backups 7 days (Pro plan, docs/RUN-SHEET.md "Backups"),
 *  so no copy anywhere outlives 28 days. If point-in-time recovery is ever kept longer, lower this. */
export const GOOGLE_COPY_DAYS = 21;
/** A copy of the listing read longer ago than this no longer speaks for now (builder item 699): its "last 30 days" are
 *  other days, and what waited for a reply then may not. The page keeps the same three days (presence-core.js renderSvListing). */
export const LISTING_FRESH_DAYS = 3;
/** How many pages of 50 the list read goes through to find ticked reviews and their replies' state:
 *  the daily read, and a tick (which shows the review's reply at once when it is among the newest). */
export const LIST_PAGES_DAILY = 10;
export const LIST_PAGES_TICK = 2;
/** The daily refresh reads a ticked review again once its copy is this old. */
export const GOOGLE_REFRESH_MS = 20 * 3_600_000;
/** How many Google reviews one site may show. */
export const SHOW_MAX = 24;
/** Google's limit on a reply. */
export const REPLY_MAX_BYTES = 4096;
/** A review id as Google writes them: letters, digits, _ and -. Anything else never reaches a request. */
export const REVIEW_ID_RE = /^[A-Za-z0-9_-]{4,300}$/;
/** What the wall and the page call a reviewer Google gives no name for. */
export const ANONYMOUS_REVIEWER = 'A Google user';

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const iso = (v: unknown) => { const t = Date.parse(str(v)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

export interface GoogleReply { comment: string; changed_at: string | null; state: string }
export interface GoogleReview {
  review_id: string;
  review_name: string;          // accounts/A/locations/L/reviews/R, the path get and reply use
  reviewer: string;
  anonymous: boolean;
  rating: number | null;
  comment: string;              // exactly as Google gives it (a translated review carries both)
  written_at: string | null;
  changed_at: string | null;
  reply: GoogleReply | null;
}

/** The path of one review under a listing, or null when any part isn't one Google writes. Pure. */
export function reviewPath(account: string, location: string, reviewId: string): string | null {
  const a = /^accounts\/(\d{1,32})$/.exec(account), l = /^locations\/(\d{1,32})$/.exec(location);
  if (!a || !l || !REVIEW_ID_RE.test(reviewId)) return null;
  return `accounts/${a[1]}/locations/${l[1]}/reviews/${reviewId}`;
}

/** One v4 Review as the pages and the store read it; null when it has no usable id. Nothing is
 *  trimmed or reworded: the words are Google's. Pure. */
export function parseGoogleReview(r: any, account: string, location: string): GoogleReview | null {
  const id = str(r?.reviewId) || (str(r?.name).split('/').pop() || '');
  const path = reviewPath(account, location, id);
  if (!path) return null;
  const rep = r?.reviewReply && typeof r.reviewReply === 'object' ? r.reviewReply : null;
  return {
    review_id: id, review_name: path,
    reviewer: str(r?.reviewer?.displayName).slice(0, 200),
    anonymous: r?.reviewer?.isAnonymous === true,
    rating: STARS[str(r?.starRating)] ?? null,
    comment: str(r?.comment).slice(0, 8000),
    written_at: iso(r?.createTime), changed_at: iso(r?.updateTime),
    reply: rep && str(rep.comment) ? { comment: str(rep.comment).slice(0, 8000), changed_at: iso(rep.updateTime), state: str(rep.reviewReplyState) } : null,
  };
}

/** A reply as Google will take it: line ends made plain, control characters out, the ends
 *  trimmed, and no more than 4096 bytes. Refused when empty or too long. Pure. */
export function cleanReply(x: unknown): { ok: true; text: string } | { ok: false; error: 'empty' | 'too_long' } {
  let o = '';
  for (const ch of String(x ?? '').replace(/\r\n?/g, '\n')) { const c = ch.codePointAt(0)!; o += (c < 0x20 && c !== 0x0a) || c === 0x7f ? ' ' : ch; }
  const text = o.trim();
  if (!text) return { ok: false, error: 'empty' };
  if (new TextEncoder().encode(text).length > REPLY_MAX_BYTES) return { ok: false, error: 'too_long' };
  return { ok: true, text };
}

/** A reply's moderation state in plain words, or '' when there is nothing to say. Pure. */
export function replyStateWords(state: string | null | undefined): string {
  if (state === 'PENDING') return 'Waiting for Google’s check';
  if (state === 'REJECTED') return 'Google didn’t accept this reply';
  return '';
}

/** The reply the live wall may show under a review: only one Google has published. Google checks
 *  each reply before it shows (PENDING, then APPROVED or REJECTED), and only some reads say which.
 *  A read that says APPROVED shows it; a read that says nothing (the one-review read) keeps a reply
 *  the wall already shows, `shownBefore`, only while its words are the same; anything else shows
 *  none. The kept copy's `reply` only ever holds what this returns. Pure. */
export function publishedReply(g: Pick<GoogleReview, 'reply'>, shownBefore = ''): string {
  const r = g.reply;
  if (!r || !r.comment) return '';
  if (r.state === 'APPROVED') return r.comment;
  if (!r.state || r.state === 'REVIEW_REPLY_STATE_UNSPECIFIED') return shownBefore && r.comment === shownBefore ? r.comment : '';
  return '';
}

/** The row kept for a ticked review: Google's words, and its reply only once published. Pure. */
export function keptRow(siteId: string, g: GoogleReview, nowIso: string, shownBefore = ''): Record<string, unknown> {
  return {
    site_id: siteId, review_id: g.review_id, review_name: g.review_name, reviewer: g.reviewer, anonymous: g.anonymous,
    rating: g.rating, comment: g.comment, reply: publishedReply(g, shownBefore), written_at: g.written_at, changed_at: g.changed_at, read_at: nowIso,
  };
}

export interface KeptRow { reviewer?: unknown; anonymous?: unknown; rating?: unknown; comment?: unknown; reply?: unknown; written_at?: unknown; read_at?: unknown }
export interface WallReview { author: string; rating: number | null; text: string; date: string | null; reply?: string }
/** What the live wall is given: the kept copies read from Google within GOOGLE_COPY_DAYS, newest
 *  written first, at most SHOW_MAX, each as Google gave it, with its reply once Google published it, dated the
 *  day it was written where the business is (`tz`; builder item 735). Pure. */
export function wallReviews(rows: ReadonlyArray<KeptRow> | null | undefined, nowMs: number, tz?: string | null): WallReview[] {
  const since = nowMs - GOOGLE_COPY_DAYS * 86_400_000;
  return (rows || [])
    .filter((r) => { const t = Date.parse(str(r.read_at)); return Number.isFinite(t) && t >= since; })
    .sort((a, b) => str(b.written_at).localeCompare(str(a.written_at)))
    .slice(0, SHOW_MAX)
    .map((r) => {
      const n = Number(r.rating);
      const out: WallReview = {
        author: (r.anonymous === true ? '' : str(r.reviewer).trim()) || ANONYMOUS_REVIEWER,
        rating: Number.isInteger(n) && n >= 1 && n <= 5 ? n : null,
        text: str(r.comment), date: todayIn(str(r.written_at), tz) || null,
      };
      if (str(r.reply)) out.reply = str(r.reply);
      return out;
    });
}
