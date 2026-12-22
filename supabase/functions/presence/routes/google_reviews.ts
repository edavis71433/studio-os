// ── /reviews/google/* and /google-reviews/:siteId (builder items 545 and 378) ─────────────
// The Reviews page's Google list, the tick that shows a review on the site's reviews wall, the
// Reply box, and the public read the live wall makes. Google's terms for the listing connection
// (lib/google_reviews.ts says which, and how each rule is kept) decide the shape:
//   • GET  /reviews/google                 the listing's reviews, read from Google as the page
//                                           opens (nothing of Google's is kept for the list), with
//                                           which are ticked, each reply and its state
//   • POST /reviews/google/:id/show        tick ({ show: true }) or untick: a tick keeps that one
//                                           review's copy, read from Google now; an untick deletes it
//   • POST /reviews/google/:id/reply       the owner's reply, sent to Google when they press Send
//                                           ({ comment }); a studio replying for a business also
//                                           sends on_behalf: true, its tick that the business asked
//   • GET  /google-reviews/:siteId         PUBLIC: the ticked reviews the live wall shows, from
//                                           copies read from Google within 21 days (GOOGLE_COPY_DAYS),
//                                           each reply only once Google published it; nothing for a
//                                           site visitors can't see (offline, paused, in the Trash)
// Owner routes are site-scoped by index.ts: a reviewer seat never reaches them, a Designer is refused
// (not on its list), and a member needs 'edit' (lib/site_roles.ts), as approving and replying to the
// site's own reviews does.
import { json } from '../../_shared/http.ts';
import { visitorCors } from '../../_shared/cors.ts';
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { rateAllow, clientIp, tooMany } from '../lib/ratelimit.ts';
import { connectionActorKind } from '../lib/actor_kind.ts';
import { gbpProblem } from '../lib/gbp.ts';
import { markStatus } from '../connected/store.ts';
import { auditWrite } from '../connected/writestore.ts';
import { cleanReply, publishedReply, replyStateWords, wallReviews, REVIEW_ID_RE, SHOW_MAX, ANONYMOUS_REVIEWER, GOOGLE_COPY_DAYS, LIST_PAGES_TICK, type GoogleReview } from '../lib/google_reviews.ts';
import { findInList, gbpAccess, getGoogleReview, keepCopy, listGoogleReviews, putGoogleReply, tableMissing, type GbpAccess } from '../connected/gbp_reviews.ts';

const KEY = 'google_business_profile';
const rowsOf = (r: unknown): any[] => (r && (r as { ok?: boolean }).ok && Array.isArray((r as { json?: unknown }).json) ? (r as { json: any[] }).json : []);

/** Why the listing can't be read, in the page's words. */
const NOT_READY: Record<Exclude<GbpAccess, { ok: true }>['reason'], string> = {
  not_connected: 'Your Google listing isn’t connected. Connect it under Connections to see and answer your Google reviews here.',
  needs_reconnect: 'Your Google listing needs a quick reconnect before its reviews can be read or answered here. Nothing on Google changed.',
  not_chosen: 'Choose which Google listing is this business under Connections first.',
  busy: 'Google didn’t answer just now. Try again in a minute. Nothing on Google changed.',   // PR 702 review M1
};
/** What a failed Google call means, in the page's words. */
function googleSaid(status: number, body: unknown, doing: 'read' | 'reply' | 'show'): string {
  const special = gbpProblem(status, body);
  if (special) return special;
  const nothing = doing === 'reply' ? ' Nothing was posted.' : '';
  if (status === 401) return `Google says the listing connection needs a quick reconnect.${nothing}`;
  if (status === 404) return `Google no longer has that review.${nothing}`;
  if (status === 429) return `Google is busy just now. Try again in a minute.${nothing}`;
  if (status === 400 && doing === 'reply') return 'Google turned the reply down. Check its words follow Google’s rules for replies, then try again. Nothing was posted.';
  if (status === 0 && doing === 'reply') return 'Google didn’t answer, so we can’t tell whether the reply went through. Open the list again to check before you send it twice.';
  return `Google didn’t answer just now. Try again in a moment.${nothing}`;
}

/** One review as the page draws it. */
function forPage(g: GoogleReview, shown: boolean) {
  return {
    id: g.review_id, author: (g.anonymous ? '' : g.reviewer) || ANONYMOUS_REVIEWER, rating: g.rating, text: g.comment,
    written_at: g.written_at, shown,
    reply: g.reply ? { text: g.reply.comment, at: g.reply.changed_at, state: g.reply.state, state_words: replyStateWords(g.reply.state) } : null,
  };
}

/** GET /reviews/google: the listing's reviews, newest first, a page of 50 (?page= for the next). */
export async function handleGoogleReviewsList(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const page = new URL(req.url).searchParams.get('page') || '';
  const studio = connectionActorKind(principal) === 'operator';
  const kept = await svc(`presence_google_reviews?site_id=eq.${site.id}&select=review_id&limit=200`).catch(() => null);
  const canShow = !!kept && !!kept.ok;
  const shown = new Set(rowsOf(kept).map((r) => String(r.review_id)));
  const base = { show_max: SHOW_MAX, shown_count: shown.size, can_show: canShow, studio, keep_days: GOOGLE_COPY_DAYS };
  const a = await gbpAccess(site.id);
  if (!a.ok) return json({ data: { ...base, state: a.reason, message: NOT_READY[a.reason], reviews: [], next: null } }, 200, cors);
  const list = await listGoogleReviews(a, page);
  if (!list.ok) {
    if (list.status === 401) await markStatus(site.id, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {});
    return json({ data: { ...base, state: 'google_error', message: googleSaid(list.status, list.json, 'read'), reviews: [], next: null } }, 200, cors);
  }
  return json({ data: { ...base, state: 'ok', reviews: list.reviews.map((g) => forPage(g, shown.has(g.review_id))), next: list.next } }, 200, cors);
}

/** POST /reviews/google/:id/show { show }: show a Google review on the site's reviews wall, or stop. */
export async function handleGoogleReviewShow(req: Request, site: SiteRow, reviewId: string, cors: Record<string, string>): Promise<Response> {
  if (!REVIEW_ID_RE.test(reviewId)) return json({ error: 'not_found', message: 'That isn’t a Google review.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const show = b?.show === true;
  if (!show) {
    const d = await svc(`presence_google_reviews?site_id=eq.${site.id}&review_id=eq.${encodeURIComponent(reviewId)}`, { method: 'DELETE' }).catch(() => null);
    if (tableMissing(d as never)) return json({ error: 'unavailable', message: 'Showing Google reviews needs a one-time database update first. Nothing was changed.' }, 503, cors);
    if (!d || !d.ok) return json({ error: 'unavailable', message: 'That didn’t save. Try again in a moment.' }, 503, cors);
    return json({ data: { ok: true, shown: false } }, 200, cors);
  }
  const kept = await svc(`presence_google_reviews?site_id=eq.${site.id}&select=review_id,reply&limit=${SHOW_MAX + 1}`).catch(() => null);
  if (tableMissing(kept as never)) return json({ error: 'unavailable', message: 'Showing Google reviews needs a one-time database update first. Nothing was changed.' }, 503, cors);
  // round nine (review L13 #14e, builder item 677): a list that couldn't be read is no empty list: the
  // limit of SHOW_MAX would be skipped
  if (!kept || !kept.ok || !Array.isArray(kept.json)) return json({ error: 'unavailable', message: 'That didn’t save. Try again in a moment.' }, 503, cors);
  const keptRows = rowsOf(kept);
  const ids = keptRows.map((r) => String(r.review_id));
  const shownBefore = String(keptRows.find((r) => String(r.review_id) === reviewId)?.reply || '');
  if (!ids.includes(reviewId) && ids.length >= SHOW_MAX) return json({ error: 'too_many', message: `Your site shows ${SHOW_MAX} Google reviews at most. Untick one first.` }, 409, cors);
  const a = await gbpAccess(site.id);
  if (!a.ok) return json({ error: a.reason, message: NOT_READY[a.reason] }, 409, cors);
  // the copy kept is the review as Google has it this moment, never the one the page drew earlier:
  // from the list read when it is among the newest, as only that read says whether its reply is
  // published; past those pages, from its own read, and its reply waits for the daily read
  const listed = await findInList(a, new Set([reviewId]), LIST_PAGES_TICK);
  const inList = listed.found.get(reviewId);
  const g = inList ? { ok: true, status: 200, json: null, review: inList }
    : listed.status === 401 ? { ok: false, status: 401, json: listed.json, review: null }
    : await getGoogleReview(a, reviewId);
  if (!g.ok || !g.review) {
    if (g.status === 401) await markStatus(site.id, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {});
    return json({ error: g.status === 404 ? 'gone' : 'google_error', message: googleSaid(g.status, g.json, 'show') }, g.status === 404 ? 404 : 502, cors);
  }
  const k = await keepCopy(site.id, g.review, new Date().toISOString(), shownBefore);
  if (!k.ok) return json({ error: 'unavailable', message: k.missing ? 'Showing Google reviews needs a one-time database update first. Nothing was changed.' : 'That didn’t save. Try again in a moment.' }, 503, cors);
  return json({ data: { ok: true, shown: true, shown_count: ids.includes(reviewId) ? ids.length : ids.length + 1 } }, 200, cors);
}

/** POST /reviews/google/:id/reply { comment, on_behalf? }: the owner's public reply on Google. */
export async function handleGoogleReviewReply(req: Request, site: SiteRow, reviewId: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!REVIEW_ID_RE.test(reviewId)) return json({ error: 'not_found', message: 'That isn’t a Google review.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const c = cleanReply(b?.comment);
  if (!c.ok) return json({ error: c.error, message: c.error === 'empty' ? 'Write your reply first.' : 'That reply is longer than Google takes. Keep it under about 4,000 letters.' }, 400, cors);
  // Google's rule: a tool replying for a business needs the business's go-ahead first. The studio says so with its tick.
  const actor = connectionActorKind(principal);
  if (actor === 'operator' && b?.on_behalf !== true) return json({ error: 'needs_business_ok', message: 'Tick that the business asked you to send this reply. Google asks for that before a studio replies for a business. Nothing was posted.' }, 409, cors);
  if (!(await rateAllow(`gbp-reply:${site.id}`, 30, 3600))) return tooMany(cors, 3600);
  const a = await gbpAccess(site.id);
  if (!a.ok) return json({ error: a.reason, message: NOT_READY[a.reason] + ' Nothing was posted.' }, 409, cors);
  const r = await putGoogleReply(a, reviewId, c.text);
  if (!r.ok) {
    if (r.status === 401) await markStatus(site.id, KEY, 'expired', 'attention', 'needs a quick reconnect').catch(() => {});
    return json({ error: r.status === 404 ? 'gone' : 'google_error', message: googleSaid(r.status, r.json, 'reply') }, r.status === 404 ? 404 : 502, cors);
  }
  const at = typeof r.json?.updateTime === 'string' ? r.json.updateTime : new Date().toISOString();
  // Google checks a reply before it shows, and its answer says where that stands. A review shown on
  // the site carries the new reply once Google says it is published, and none until then (the old
  // reply is replaced on Google); the daily read puts it there when the check passes.
  const state = typeof r.json?.reviewReplyState === 'string' ? r.json.reviewReplyState : '';
  await svc(`presence_google_reviews?site_id=eq.${site.id}&review_id=eq.${encodeURIComponent(reviewId)}`, { method: 'PATCH', body: JSON.stringify({ reply: publishedReply({ reply: { comment: c.text, changed_at: at, state } }) }) }).catch(() => null);
  // the record of a public write made through the connection: who sent it (the member's email), for
  // whom, and how long, never its words
  const who = String(principal.email || '').trim().slice(0, 120) || (actor === 'operator' ? 'the studio' : 'the business');
  await auditWrite(site.id, KEY, 'review_reply', `replied to a Google review (${c.text.length} characters), sent by ${who}${actor === 'operator' ? ' for the business, with its go-ahead' : ''}`, actor).catch(() => {});
  const shownState = state && state !== 'REVIEW_REPLY_STATE_UNSPECIFIED' ? state : 'PENDING';
  return json({ data: { ok: true, reply: { text: c.text, at, state: shownState, state_words: replyStateWords(shownState) } } }, 200, cors);
}

/** Sites whose visitors see no wall: paused, archived or being deleted (the one live rule's count,
 *  routes/system.ts, leaves the same out), besides one taken offline or in a studio's Trash. */
const CLOSED = new Set(['paused', 'archived', 'deleting']);

/** GET /google-reviews/:siteId: PUBLIC. The ticked reviews a site's live reviews wall shows, as
 *  read from Google within GOOGLE_COPY_DAYS, and the listing's own page for "Read all our reviews on
 *  Google". Any site may ask (a site's own pages, from their own address), so it answers every
 *  origin, is kept by browsers ten minutes, and says nothing of a site that shows none. A site taken
 *  offline, paused, in a studio's Trash or on its way out is not found, as the review page says of a
 *  site that's gone; a read that failed is a moment's trouble. */
export async function handleGoogleReviewsPublic(req: Request, siteId: string): Promise<Response> {
  const headers = { ...visitorCors(), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' };
  const answer = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!UUID_RE.test(siteId)) return answer({ error: 'not_found' }, 404);
  if (!(await rateAllow(`gwall:ip:${clientIp(req)}`, 120, 60))) return new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { ...headers, 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  const nowMs = Date.now();
  const since = new Date(nowMs - GOOGLE_COPY_DAYS * 86_400_000).toISOString();
  const [siteQ, trashQ, q, listing, tz] = await Promise.all([
    svc(`presence_sites?id=eq.${siteId}&select=status,offline_at&limit=1`).catch(() => null),
    svc(`presence_agency_clients?site_id=eq.${siteId}&status=eq.trashed&select=site_id&limit=1`).catch(() => null),
    svc(`presence_google_reviews?site_id=eq.${siteId}&read_at=gte.${encodeURIComponent(since)}&select=reviewer,anonymous,rating,comment,reply,written_at,read_at&order=written_at.desc&limit=${SHOW_MAX}`).catch(() => null),
    svc(`presence_connected_data?site_id=eq.${siteId}&provider_key=eq.${KEY}&select=data&limit=1`).catch(() => null),
    studioZone(siteId).catch(() => ''),
  ]);
  if (!siteQ?.ok || !trashQ?.ok) return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
  const s = rowsOf(siteQ)[0] as { status?: string; offline_at?: string | null } | undefined;
  if (!s || s.offline_at || CLOSED.has(String(s.status)) || rowsOf(trashQ).length) return answer({ error: 'not_found' }, 404);
  const reviews = wallReviews(rowsOf(q), nowMs, tz);
  const maps = String(rowsOf(listing)[0]?.data?.listing_maps_uri || '');
  const listingUrl = reviews.length && /^https:\/\/[^\s"'<>]+$/.test(maps) ? maps.slice(0, 500) : null;
  return answer({ data: { reviews, listing_url: listingUrl } });
}
