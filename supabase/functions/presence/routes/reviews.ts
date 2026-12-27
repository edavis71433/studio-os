// ── /reviews/* — native reviews / reputation loop (request → collect → approve → show) ──
// The MVP native reputation loop. Split, exactly like booking + forms:
//   • PUBLIC (pre-auth, authorized by the site id itself):
//       GET  /reviews/:siteId          → a calm, branded, first-party review page
//       POST /reviews/:siteId          → leave a review (honeypot + rate-limit + ip_hash
//                                         + validation + escaping — the SAME safety as a
//                                         form/booking submit). Stored 'pending'.
//   • OWNER (authed, site-scoped; a client_reviewer is refused by the boundary gate):
//       GET  /reviews                  → the moderation queue (pending/approved/hidden) + aggregate
//       POST /reviews/request          → email a customer a branded "leave a review" link
//       POST /reviews/:id/approve      → show it (propose-then-approve; shown ONLY after this)
//       POST /reviews/:id/hide         → keep it, never show it
//       POST /reviews/:id/reply        → attach a short public owner response
//
// THE MOAT: a review is NEVER shown until the owner approves it, and the displayed
// schema.org (AggregateRating + Review) counts ONLY approved rows (honest — baked by
// the serializer, never fabricated here). Reuse-first, no parallel systems:
//   • request email  → commerce/account.ts sendEmail (suppression + one-click
//                       unsubscribe at the ONE send point) + lib/email_brand
//   • owner alert     → lib/notice.raiseNotice (the ONE notice model → bell + push)
//   • CRM             → find-or-create presence_contacts (site+email), like a lead
//   • validation      → lib/reviews.ts (pure, tested)
//
// Deploy-order-tolerant (mirrors 0094–0100): before migration 0101 is applied every
// query returns not-ok and we answer calmly ("reviews need a database update" /
// "not available") rather than erroring — the routes are dormant until owner-apply.

import { linkKey } from '../../_shared/link_keys.ts';
import { issueTicket, readTicket, ticketsOn, OLD_PAGES_TICKET_MAX_AGE_S } from '../lib/form_check.ts';   // builder item 690
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { runAfterResponse } from '../lib/after_response.ts';
import { svc, svcCount, readAll } from '../lib/db.ts';
import { rateAllow, rateGiveBack, clientIp, tooMany } from '../lib/ratelimit.ts';
import { hostIp } from '../lib/host_ip.ts';
import { raiseNotice } from '../lib/notice.ts';
import { sendEmail } from '../commerce/account.ts';
import { EMAIL_BRAND_DEFAULT, loadEmailBrand, type EmailBrand } from '../lib/email_brand.ts';
import { liveCopy } from '../lib/live_hours.ts';
import { linkStudioOf, type LinkStudio } from './studio_brand.ts';   // builder item 774
import { ownerReplyTo, siteAlertRecipient, alertForStudio } from '../lib/service_bridge.ts';   // builder item 515: one rule for every site alert
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { validateReviewInput, cleanOwnerReply, aggregateApproved, aggregateText, starString, shapeReviewsForDisplay, wallsOn, type DisplayReview, type ReviewRow } from '../lib/reviews.ts';
import { linkedRefIds } from '../lib/linked_sections.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { scopeOf } from '../../_shared/email_scope.ts';   // builder item 638: the business's own unsubscribe list
import { normEmail, emailMatch } from '../lib/contact_email.ts';
import { publicBase } from '../../_shared/public_base.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
/** A value written into a page's own script: "<" is spelled out, so no name can end the script. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const fnBase = publicBase;   // builder item 549
const siteBase = () => appBase();
const appUrl = () => (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
/** Where a review request email sends a customer: the viewer page on the app (review.html).
 *  Supabase serves an HTML answer from the function's own address as plain text, so the
 *  link to /reviews/:siteId showed the page's code; the viewer asks for it and shows it. */
const reviewPageUrl = (siteId: string) => `${appUrl()}/review.html?site=${siteId}`;
/** The function's own address: the page's form posts here, and the viewer asks it for the page. */
const reviewEndpoint = (siteId: string) => `${fnBase()}/functions/v1/presence/reviews/${siteId}`;
/** Item 115: the Google review box for a place id — the link Google documents for
 *  "write a review". Used only when the GBP listing hasn't handed us its own link. */
const googleReviewLink = (placeId: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;

async function hashIp(req: Request): Promise<string> {
  const ip = hostIp(req);   // builder item 639: the address the host reports, never a line the caller can write
  if (!ip) return '';
  const salt = linkKey('ip_hash') || 'salt';   // builder item 394: its own key, never the scheduler's secret
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip + '|' + salt));
  return Array.from(new Uint8Array(buf)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ═══════════════════════════ PUBLIC endpoints ═══════════════════════════════
// Handled before the auth gate; authorized by the site id itself (like the form
// submit + booking + analytics collector). Always answer calmly — never leak internals.

/** PUBLIC — the branded, first-party "leave a review" page (server-rendered HTML,
 *  zero external origins). Posts to POST /reviews/:siteId. */
export async function handleReviewPage(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  const htmlHeaders = { ...cors, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };
  if (!UUID_RE.test(siteId)) return new Response('<!doctype html><meta charset="utf-8"><title>Not found</title><p>This review page could not be found.</p>', { status: 404, headers: htmlHeaders });
  // a customer opening an older emailed link goes on to the viewer; the viewer asks with ?embed=1
  if (new URL(req.url).searchParams.get('embed') !== '1') return new Response(null, { status: 302, headers: { ...cors, Location: reviewPageUrl(siteId), 'Cache-Control': 'no-store' } });
  if (!(await rateAllow(`rev:page:ip:${clientIp(req)}`, 60, 60))) return new Response('<!doctype html><meta charset="utf-8"><p>Please slow down and try again in a moment.</p>', { status: 429, headers: htmlHeaders });
  // builder list item 200 (review file 06, finding 62): a link to a site that's gone will never
  // work, so it says not found and review.html says to ask for a fresh link; a read that failed
  // is a moment's trouble, and the viewer says to try again
  const sq = await svc(`presence_sites?id=eq.${siteId}&select=id,status&limit=1`).catch(() => null);
  if (!sq || !sq.ok) return new Response('<!doctype html><meta charset="utf-8"><p>This review page isn’t available right now. Please try again in a moment.</p>', { status: 503, headers: htmlHeaders });
  const found = rows(sq)[0] as { status?: string } | undefined;
  if (!found || found.status === 'deleting') return new Response('<!doctype html><meta charset="utf-8"><title>Not found</title><p>This review page could not be found.</p>', { status: 404, headers: htmlHeaders });
  const studio = await linkStudioOf(siteId);
  const endpoint = reviewEndpoint(siteId);
  // builder item 690 (review L14 #4): the page carries a time ticket, as the site's forms do
  const ticket = ticketsOn() ? await issueTicket(siteId, Math.floor(Date.now() / 1000)).catch(() => '') : '';
  return new Response(reviewPageHtml(studio, endpoint, ticket), { status: 200, headers: htmlHeaders });
}

/** Round eight, review L14 #4: the public send's daily limits, and the quiet time between two
 *  emails to the owner about new reviews (each review still puts its own line on the bell). */
export const REVIEWS_PER_SITE_DAY = 40, REVIEWS_PER_IP_DAY = 10, REVIEW_MAIL_QUIET_SEC = 600;

/** PUBLIC — create a review. Honeypot + rate-limit + validation + ip_hash, mirroring
 *  the form + booking submit. Stored 'pending' (never shown until the owner approves). */
export async function handleReviewSubmit(req: Request, siteId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(siteId)) return json({ error: 'not_found' }, 404, cors);
  // throttle the public submit — per-IP and per-site fixed windows (like forms/booking)
  if (!(await rateAllow(`rev:submit:ip:${clientIp(req)}`, 5, 60)) || !(await rateAllow(`rev:submit:site:${siteId}`, 30, 60))) return tooMany(cors);
  let b: any = {};
  const ctype = (req.headers.get('content-type') || '').toLowerCase();
  if (ctype.includes('application/x-www-form-urlencoded') || ctype.includes('multipart/form-data')) {
    try { const fd = await req.formData(); for (const k of new Set(fd.keys())) b[k] = String(fd.get(k) ?? ''); } catch { /* */ }
  } else {
    try { b = await req.json(); } catch { /* */ }
  }

  // Honeypot: a filled `_hp` is a bot — answer success without writing (bots think
  // they succeeded), exactly like the form + booking submit.
  const spam = !!String(b?._hp ?? '').slice(0, 100).trim();
  const calmOk = (msg: string) => json({ data: { ok: true, message: msg } }, 200, cors);
  if (spam) return calmOk('Thanks — your review was received.');
  // Builder item 690 (review L14 #4): the same time ticket the site's forms use. A send faster than a
  // person or with a forged ticket is a script: answered like the honeypot, nothing written. No ticket,
  // or one from a page open a day, is a person with an old page: asked to reload it.
  if (ticketsOn()) {
    const t = await readTicket(b?._t, siteId, Math.floor(Date.now() / 1000), undefined, OLD_PAGES_TICKET_MAX_AGE_S).catch(() => 'bad' as const);
    if (t === 'bad' || t === 'too_fast') return calmOk('Thanks — your review was received.');
    if (t !== 'ok') return json({ error: 'reload', message: 'This page has been open a while. Please reload it and send your review again.' }, 400, cors);
  }

  const v = validateReviewInput(b);
  if (!v.ok) {
    const message = v.error === 'need_name' ? 'Please add your name.'
      : v.error === 'need_body' ? 'Please write a few words about your experience.'
      : v.error === 'bad_email' ? 'That email doesn’t look right.'
      : 'Please choose a rating from 1 to 5 stars.';
    return json({ error: v.error, message }, 400, cors);
  }
  // …and the site is checked as the review page checks it: one that is gone, being deleted or in the
  // Trash takes no reviews (the send never looked)
  const sq = await svc(`presence_sites?id=eq.${siteId}&select=id,status&limit=1`).catch(() => null);
  const tq = await svc(`presence_agency_clients?site_id=eq.${siteId}&trashed_at=not.is.null&select=site_id&limit=1`).catch(() => null);
  if (!sq || !sq.ok || !tq || !tq.ok) return json({ error: 'unavailable', message: 'Reviews can’t be received just now. Please try again in a moment.' }, 503, cors);
  const live = rows(sq)[0] as { status?: string } | undefined;
  if (!live || live.status === 'deleting' || rows(tq).length) return json({ error: 'not_found', message: 'This review page could not be found.' }, 404, cors);
  // Round eight, review L14 #4: and by the day. A signed-out visitor could send 30 a minute to any
  // site, all day; no small business gets more than a few reviews a day. Counted only for a send that
  // passed the checks above, so junk posts can't close a business's review form for the day.
  if (!(await rateAllow(`rev:submit:ip-day:${clientIp(req)}`, REVIEWS_PER_IP_DAY, 86_400)) || !(await rateAllow(`rev:submit:site-day:${siteId}`, REVIEWS_PER_SITE_DAY, 86_400))) return tooMany(cors);


  // Round eight, review L14 #4: no customer record is made until the owner approves the review
  // (handleReviewApprove). Each send made one from whatever name and email were typed, so a
  // stranger could fill the customer list. An existing customer with that email is linked now.
  let contactId: string | null = null;
  try {
    if (v.review.email) {
      // item 110 (K1): found whatever the capitals, kept lower-cased like every contact
      const existing = rows(await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(v.review.email)}&deleted_at=is.null&select=id&limit=1`))[0];
      if (existing) contactId = existing.id;
    }
  } catch { /* contact is best-effort — never block a review on it */ }

  const ipHash = await hashIp(req);
  const ins = await svc('presence_reviews', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      site_id: siteId, contact_id: contactId,
      reviewer_name: v.review.name, reviewer_email: v.review.email,
      rating: v.review.rating, body: v.review.body,
      status: 'pending', source: 'website', ip_hash: ipHash,
    }),
  });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'unavailable', message: 'Reviews need a quick database update before they can be received. Please try again shortly.' }, 503, cors);
  const review = rows(ins)[0];

  // Owner alert (best-effort): the ONE notice model (→ bell + push). Round eight (review 22 #3): the
  // edge runtime is told to finish it after the answer goes, so it isn't cut off
  runAfterResponse(notifyOwnerOfReview(siteId, review).catch(() => {}));
  return calmOk('Thank you — your review was received. It’ll appear once the owner approves it.');
}

export async function notifyOwnerOfReview(siteId: string, review: any): Promise<void> {
  const site = rows(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`))[0];
  const clientId = site?.client_id || '';
  const who = String(review.reviewer_name || 'A customer').slice(0, 60);
  // Owner notice on the ONE model (→ bell + push), once per review (period = its id).
  if (clientId) {
    await raiseNotice({
      siteId, clientId, kind: 'new_review', period: `review:${review.id}`,
      headline: `New review from ${who} — approve to show it`,
      body: `${'★'.repeat(Math.max(1, Math.min(5, Number(review.rating) || 0)))} “${String(review.body || '').slice(0, 120)}” — open Reviews to approve, reply, or hide it.`,
    }).catch(() => {});
  }
  // Owner email (best-effort). Builder item 515: the one rule for every site alert, Business
  // details, then the customer's own email, then the studio that looks after the site.
  // Round eight, review L14 #4: one email in a quiet ten minutes, at most; the rest are on the bell
  // (the notice above, one each). A flood of sends was a flood of critical emails to the owner.
  if (!(await rateAllow(`rev:mail:site:${siteId}`, 1, REVIEW_MAIL_QUIET_SEC))) return;
  const r = await siteAlertRecipient(siteId);
  const to = r.to;
  if (!to) { console.warn(`[review-alert] nobody to tell about a review on site ${siteId} (non-fatal)`); return; }
  const brand = await loadEmailBrand(siteId);
  const sc = alertForStudio(r, `New review from ${who}`);
  // Sales item 74: the owner hears about every review, unsubscribed or not (critical)
  await sendEmail(String(to), `New review from ${who}${r.via === 'studio' ? ` on ${r.businessName || 'a client'}’s website` : ''}`,
    `<p>You have a new review from your website — it’s waiting for your OK before it shows.</p>` +
    `<p style="font-size:1.3rem;letter-spacing:2px;color:${brand.accent};margin:6px 0">${starString(Number(review.rating) || 0)}</p>` +
    `<blockquote style="margin:8px 0;padding:8px 14px;border-left:3px solid ${brand.accent};color:#444">“${esc(String(review.body || '').slice(0, 500))}”</blockquote>` +
    `<p style="color:#666">— ${esc(who)}</p>` + sc.why +
    `<p class="cta"><a href="${siteBase()}/presence.html${r.via === 'studio' ? `?client=${encodeURIComponent(siteId)}` : ''}#reviews" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Approve, reply, or hide it →</a></p>`, brand, { critical: true });
}

// ═══════════════════════════ OWNER (authed) endpoints ════════════════════════
// Site-scoped via the boundary gate in index.ts (a client_reviewer never reaches
// these — Studio-side surface). The owner moderates + invites reviews.

const unavailable = (cors: Record<string, string>) =>
  json({ error: 'unavailable', message: 'Reviews need a one-time database update before they can be switched on.' }, 503, cors);

// ── Item 115: reviews that go to GOOGLE ──────────────────────────────────────
// A review request can send the customer to the business's Google review box
// instead of the site's own review page. The link comes from the site's Google
// Business Profile connection when its listing read has run (Google hands back
// metadata.newReviewUri), else from a place id the owner pastes once
// (presence_identity.google_place_id, migration 0163). Google's approval of the
// platform's listing access is still pending, so everything here degrades
// plainly: no link → the page says so and the site's own page keeps working.

export interface GoogleReviewFacts {
  connected: boolean;            // the GBP connection row says 'connected'
  link: string | null;           // where a Google review request sends people
  source: 'google' | 'pasted' | null;
  place_id: string | null;       // the pasted id (never the listing's own link)
  can_save_place_id: boolean;    // false before migration 0163 is applied
  listing: {                     // the pulled-in Google reviews, aggregate only
    rating: number | null; review_count: number | null;
    new_reviews: number | null; unreplied: number | null;
    name: string; maps_uri: string; as_of: string | null;
  } | null;
}

/** What the site knows about its Google review box and Google reviews, honestly. */
export async function googleReviewFacts(siteId: string): Promise<GoogleReviewFacts> {
  const [connQ, dataQ, identQ] = await Promise.all([
    svc(`presence_connections?site_id=eq.${siteId}&provider_key=eq.google_business_profile&select=status,health&limit=1`).catch(() => ({ ok: false } as any)),
    svc(`presence_connected_data?site_id=eq.${siteId}&provider_key=eq.google_business_profile&select=data,fetched_at&limit=1`).catch(() => ({ ok: false } as any)),
    svc(`presence_identity?site_id=eq.${siteId}&select=google_place_id&limit=1`).catch(() => ({ ok: false } as any)),
  ]);
  const conn = rows(connQ)[0] || null;
  const dataRow = rows(dataQ)[0] || null;
  const d = (dataRow?.data && typeof dataRow.data === 'object') ? dataRow.data as Record<string, unknown> : null;
  const listingLink = String(d?.listing_review_uri || '').slice(0, 500).trim();
  // Before migration 0163 the column read fails — read as "no pasted id, can't save one".
  const canSave = !!(identQ as any)?.ok;
  const pastedId = canSave ? String(rows(identQ)[0]?.google_place_id || '').trim() : '';
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
  return {
    connected: conn?.status === 'connected',
    link: listingLink || (pastedId ? googleReviewLink(pastedId) : null),
    source: listingLink ? 'google' : (pastedId ? 'pasted' : null),
    place_id: pastedId || null,
    can_save_place_id: canSave,
    listing: d ? {
      rating: num(d.rating), review_count: num(d.review_count),
      new_reviews: num(d.new_reviews), unreplied: num(d.unreplied_reviews),
      name: String(d.listing_name || '').slice(0, 200), maps_uri: String(d.listing_maps_uri || '').slice(0, 500),
      as_of: dataRow?.fetched_at || null,
    } : null,
  };
}

/** Item 115: the customers whose invoice or deposit was PAID lately — the moment
 *  worth an ask. A read, never a send: the page offers them as a ticked list and
 *  the owner presses the button. Best-effort — any trouble reads as an empty list. */
async function recentlyPaidContacts(siteId: string): Promise<Array<{ contact_id: string; name: string; email: string; paid_at: string; title: string; amount_cents: number; purpose: string }>> {
  try {
    const since = new Date(Date.now() - 60 * 86400_000).toISOString();
    const invs = rows(await svc(`presence_invoices?site_id=eq.${siteId}&status=eq.paid&paid_at=gte.${encodeURIComponent(since)}&deleted_at=is.null&deal_id=not.is.null&select=deal_id,title,amount_cents,purpose,paid_at&order=paid_at.desc&limit=30`));
    const dealIds = [...new Set(invs.map((i) => String(i.deal_id)).filter((id) => UUID_RE.test(id)))];
    if (!dealIds.length) return [];
    const deals = rows(await svc(`presence_deals?id=in.(${dealIds.join(',')})&site_id=eq.${siteId}&select=id,contact_id`));
    const contactOfDeal = new Map(deals.filter((dl) => dl.contact_id).map((dl) => [String(dl.id), String(dl.contact_id)]));
    const contactIds = [...new Set([...contactOfDeal.values()].filter((id) => UUID_RE.test(id)))];
    if (!contactIds.length) return [];
    const contacts = rows(await svc(`presence_contacts?id=in.(${contactIds.join(',')})&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email`));
    const byId = new Map(contacts.map((c) => [String(c.id), c]));
    const out: Array<{ contact_id: string; name: string; email: string; paid_at: string; title: string; amount_cents: number; purpose: string }> = [];
    const seen = new Set<string>();
    for (const inv of invs) {   // newest first — one row per person, their latest payment
      const cid = contactOfDeal.get(String(inv.deal_id));
      const c = cid ? byId.get(cid) : null;
      const email = String(c?.email || '').trim().toLowerCase();
      if (!c || !email || seen.has(cid!)) continue;
      seen.add(cid!);
      out.push({ contact_id: cid!, name: String(c.name || '').slice(0, 120), email, paid_at: String(inv.paid_at || ''), title: String(inv.title || '').slice(0, 120), amount_cents: Number(inv.amount_cents) || 0, purpose: String(inv.purpose || '') });
    }
    return out;
  } catch { return []; }
}

// ── Builder item 915: where an approved review shows ──
// It shows where a page has a Reviews wall, from the next publish on. The page said "Showing on your site" of every one.
// Now it is told which pages have the wall, in the draft (`on`) and on the live site (`live_on`), and which reviews a
// visitor reads there. Null when that can't be told, or the website is hosted elsewhere: the page then claims nothing.
async function whereTheyShow(site: SiteRow): Promise<{ wall: { on: string[]; live_on: string[]; max: number; published: boolean }; held: Map<string, DisplayReview> } | null> {
  if (site.edition === 'monitor') return null;
  const published = publishedOnce(site);
  const [draftQ, sentQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=blocks,pages&limit=1`),
    published ? svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`) : null,
  ]);
  if (!draftQ.ok || (sentQ && !sentQ.ok)) return null;
  const draft = rows(draftQ)[0] || {}, kept = sentQ ? rows(sentQ)[0]?.snapshot_id : null;
  const links = [...new Set([draft.blocks, ...(Array.isArray(draft.pages) ? draft.pages : []).map((p: any) => p?.blocks)].flatMap(linkedRefIds))];
  const [savedQ, liveQ] = await Promise.all([
    links.length ? svc(`presence_content_library?site_id=eq.${site.id}&id=in.(${links.join(',')})&select=id,payload`) : null,
    kept ? svc(`presence_snapshots?id=eq.${kept}&site_id=eq.${site.id}&select=content&limit=1`) : null,
  ]);
  if ((savedQ && !savedQ.ok) || (liveQ && !liveQ.ok)) return null;
  const saved = new Map(savedQ ? rows(savedQ).map((x) => [String(x.id), x.payload]) : []);
  const now = wallsOn(draft.blocks, draft.pages, (id) => saved.get(id)), s = (liveQ && rows(liveQ)[0]?.content?.settings) || {}, live = wallsOn(s.blocks, s.pages);
  return { wall: { on: now.on, live_on: live.on, max: now.max, published }, held: new Map(live.reviews.map((x) => [saysOf(x), x])) };
}
/** A review as a visitor reads it, without its day: one hidden and approved again is the same review. */
const saysOf = (x: DisplayReview): string => JSON.stringify([x.author, x.rating, x.body]);
/** What the live site has of it: that it is there, and the reply under it. Nothing for one that isn't. (Its day isn't compared, so any zone will do.) */
function onTheSite(x: ReviewRow, held: Map<string, DisplayReview> | undefined): { on_site?: true; site_reply?: string } {
  const [shown] = held?.size ? shapeReviewsForDisplay([{ ...x, status: 'approved' }], 1, 'UTC') : [], there = shown && held!.get(saysOf(shown));
  return there ? { on_site: true, site_reply: there.reply || '' } : {};
}

/** The moderation queue: pending first (what needs the owner), then approved + hidden,
 *  plus the HONEST aggregate over approved rows (mirrors what the site displays). */
export async function handleReviewsList(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const u = new URL(req.url);
  const filter = u.searchParams.get('status');   // optional: pending|approved|hidden
  const scope = (filter === 'pending' || filter === 'approved' || filter === 'hidden') ? `&status=eq.${filter}` : '';
  const [r, google, recentlyPaid, places] = await Promise.all([
    svc(`presence_reviews?site_id=eq.${site.id}${scope}&select=id,reviewer_name,reviewer_email,rating,body,status,owner_reply,source,created_at,approved_at&order=created_at.desc&limit=300`),
    googleReviewFacts(site.id),
    recentlyPaidContacts(site.id),
    whereTheyShow(site).catch(() => null),
  ]);
  if (!r.ok) return unavailable(cors);
  const all = rows(r);
  const approved = all.filter((x) => x.status === 'approved');
  let agg = aggregateApproved(approved.map((x) => ({ rating: Number(x.rating), status: 'approved' })));
  const counts = {
    pending: all.filter((x) => x.status === 'pending').length,
    approved: approved.length,
    hidden: all.filter((x) => x.status === 'hidden').length,
  };
  // builder item 745 (review L14 #15e): the list stops at 300, so a full one counts in the database and
  // averages every approved review, not the ones that fit; the page can say "and N more"
  let more = 0;
  if (all.length >= 300) {
    const [p, a, h] = await Promise.all(['pending', 'approved', 'hidden'].map((st) => (scope && scope !== `&status=eq.${st}` ? Promise.resolve(0) : svcCount(`presence_reviews?site_id=eq.${site.id}&status=eq.${st}`))));
    if (p !== null) counts.pending = p;
    if (h !== null) counts.hidden = h;
    if (a !== null) counts.approved = a;
    more = Math.max(0, (p ?? 0) + (a ?? 0) + (h ?? 0) - all.length);
    if (a !== null && a > approved.length) {
      const every = await readAll<{ rating: number }>(`presence_reviews?site_id=eq.${site.id}&status=eq.approved&select=id,rating`, { order: 'created_at.asc', what: 'reviews' }).catch(() => null);
      if (every) agg = aggregateApproved(every.rows.map((x) => ({ rating: Number(x.rating), status: 'approved' })));
    }
  }
  return json({ data: {
    reviews: all.map((x) => ({ ...x, ...onTheSite(x, places?.held) })),
    wall: places?.wall ?? null,
    counts,
    more,
    aggregate: agg,
    aggregate_text: aggregateText(agg),
    google,
    recently_paid: recentlyPaid,
  } }, 200, cors);
}

/** Item 115: save (or clear) the pasted Google place id — the paste-once fallback
 *  while the listing connection waits on Google. Accepts the bare id or the full
 *  "write a review" link, and stores only the id. A configure write (it decides
 *  where review requests send people), gated in lib/site_roles.ts. */
export async function handleReviewGoogleLink(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const raw = String(b?.place_id ?? '').trim().slice(0, 600);
  let id = '';
  if (raw) {
    try { id = (new URL(raw).searchParams.get('placeid') || new URL(raw).searchParams.get('place_id') || '').trim(); } catch { id = raw; }
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) {
      return json({ error: 'bad_place_id', message: 'That doesn’t look like a Google place id. Paste the id itself, or the full “write a review” link from Google.' }, 400, cors);
    }
  }
  const w = await svc('presence_identity?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: site.id, google_place_id: id || null }),
  });
  if (!w.ok || !rows(w)[0]) return json({ error: 'unavailable', message: 'Saving the Google link needs a one-time database update first. Nothing was changed.' }, 503, cors);
  return json({ data: { ok: true, place_id: id || null, link: id ? googleReviewLink(id) : null } }, 200, cors);
}

/** Dismiss the "new review" bell nudge tied to ONE review once the owner has acted. */
async function clearReviewNotice(siteId: string, id: string): Promise<void> {
  await svc(`presence_plan_notices?site_id=eq.${siteId}&kind=eq.new_review&period=eq.${encodeURIComponent(`review:${id}`)}&status=eq.active`, {
    method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }),
  }).catch(() => {});
}

/** Approve a review → it becomes eligible to display (shown after the next publish). */
export async function handleReviewApprove(site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const up = await svc(`presence_reviews?id=eq.${id}&site_id=eq.${site.id}&status=in.(pending,hidden)&select=id,contact_id,reviewer_name,reviewer_email`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'approved', approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors);
  const done = rows(up)[0];
  if (!done) return json({ error: 'not_found', message: 'That review can’t be approved (it may already be handled).' }, 404, cors);
  // round eight, review L14 #4: the reviewer becomes a customer now, once the owner has said this
  // review is real (find-or-create by email, as a lead is; best-effort, never blocks the approval)
  if (!done.contact_id && done.reviewer_email) {
    try {
      const existing = rows(await svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(String(done.reviewer_email))}&deleted_at=is.null&select=id&limit=1`))[0];
      const contactId = existing?.id || rows(await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ site_id: site.id, name: String(done.reviewer_name || '').slice(0, 200), email: normEmail(String(done.reviewer_email)) }) }))[0]?.id || null;
      if (contactId) await svc(`presence_reviews?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ contact_id: contactId }) });
    } catch { /* the customer record is best-effort */ }
  }
  clearReviewNotice(site.id, id).catch(() => {});
  return json({ data: { ok: true, status: 'approved' } }, 200, cors);
}

/** Hide a review → kept, never shown (reversible; the owner can approve later). */
export async function handleReviewHide(site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const up = await svc(`presence_reviews?id=eq.${id}&site_id=eq.${site.id}&status=in.(pending,approved)&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'hidden', updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors);
  if (!rows(up)[0]) return json({ error: 'not_found', message: 'That review is no longer available to hide.' }, 404, cors);
  clearReviewNotice(site.id, id).catch(() => {});
  return json({ data: { ok: true, status: 'hidden' } }, 200, cors);
}

/** Attach (or clear) a short public owner reply, shown under the review on the site. */
export async function handleReviewReply(req: Request, site: SiteRow, id: string, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const reply = cleanOwnerReply(b?.reply ?? b?.owner_reply);
  const up = await svc(`presence_reviews?id=eq.${id}&site_id=eq.${site.id}&select=id,owner_reply`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ owner_reply: reply, updated_at: new Date().toISOString() }) });
  if (!up.ok) return unavailable(cors);
  if (!rows(up)[0]) return json({ error: 'not_found', message: 'That review no longer exists.' }, 404, cors);
  return json({ data: { ok: true, owner_reply: reply } }, 200, cors);
}

/** Owner-initiated: email a customer a branded link to the public review page. The
 *  customer's action (leaving the review) is what creates a pending review — this
 *  never posts a review on their behalf. Target by contact_id OR a raw email+name. */
/** `extra.survey`: builder 835, Wrap up's own signed "how did it go?" link (lib/survey_link.ts); never read from a request. */
export async function handleReviewRequest(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>, extra: { survey?: string } = {}): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }

  // Item 115: the request can point at the business's GOOGLE review box instead
  // of the site's own review page — only when a Google link actually exists.
  const destination = b?.destination === 'google' ? 'google' : 'site';
  let googleLink = '';
  if (destination === 'google') {
    const g = await googleReviewFacts(site.id);
    if (!g.link) return json({ error: 'no_google_link', message: 'There’s no Google review link yet. Paste the business’s Google place id (or connect its Google listing) first.' }, 409, cors);
    googleLink = g.link;
  }

  // Item 115: "sendable to a ticked list" — contact_ids sends one ask per ticked
  // person, each behind the SAME guards as a single ask (site cap, once a month
  // per person, suppression at the one send point). Never more than 50 at once.
  const tickedIds: string[] = Array.isArray(b?.contact_ids) ? [...new Set(b.contact_ids.map((x: unknown) => String(x)).filter((x: string) => UUID_RE.test(x)))].slice(0, 50) as string[] : [];
  if (tickedIds.length) {
    const contacts = rows(await svc(`presence_contacts?id=in.(${tickedIds.join(',')})&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,email`));
    const ownerAddress = await ownerReplyTo(site.id);   // one lookup for the whole list
    let sent = 0;
    const skipped: Array<{ name: string; reason: string }> = [];
    const label = (c: any) => String(c?.name || c?.email || 'A customer').slice(0, 120);
    for (const id of tickedIds) {
      const c = contacts.find((x) => String(x.id) === id);
      if (!c) { skipped.push({ name: 'A ticked person', reason: 'not_found' }); continue; }
      const em = String(c.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { skipped.push({ name: label(c), reason: 'no_email' }); continue; }
      // builder item 638: someone who opted out (or bounced) is skipped before any limit is spent
      if (await reviewAskRefused(site.id, em)) { skipped.push({ name: label(c), reason: 'opted_out' }); continue; }
      if (!(await rateAllow(`reviewask:site:${site.id}`, 20, 3600))) { skipped.push({ name: label(c), reason: 'site_limit' }); continue; }
      if (!(await rateAllow(await reviewAskBucket(site.id, em), 1, REVIEW_ASK_WINDOW))) { skipped.push({ name: label(c), reason: 'asked_recently' }); continue; }
      if (await sendReviewAsk(site.id, em, String(c.name || '').trim().slice(0, 120), ownerAddress, googleLink || undefined)) sent++;
      else {
        // builder 708 (review L14 #5): a send that didn't go uses up nothing of their month, and isn't "opted out"
        await rateGiveBack(await reviewAskBucket(site.id, em), REVIEW_ASK_WINDOW);
        skipped.push({ name: label(c), reason: 'not_sent' });
      }
    }
    return json({ data: { ok: true, sent, skipped, destination } }, 200, cors);
  }

  let email = String(b?.email || '').trim().toLowerCase();
  let name = String(b?.name || '').trim().slice(0, 120);
  const contactId = String(b?.contact_id || '').trim();
  if (!email && UUID_RE.test(contactId)) {
    const c = rows(await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${site.id}&deleted_at=is.null&select=name,email&limit=1`))[0];
    if (c) { email = String(c.email || '').trim().toLowerCase(); name = name || String(c.name || '').trim().slice(0, 120); }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'bad_email', message: 'Add a valid email to send the request to.' }, 400, cors);
  // Builder item 638: an address that opted out (or bounced) gets nothing, and so uses up nothing:
  // the month and the site's hour were taken before the send found the opt-out, so the next ask was
  // refused as too soon though no email had gone. The same answer as a send the gate refused.
  if (await reviewAskRefused(site.id, email)) return json({ data: { ok: true, sent: false, email, destination, reason: 'opted_out' } }, 200, cors);
  // Item 73: one site can't fire requests without limit, and one person is asked at most
  // once in a month (the automatic ask counts too); repeats are how a sending domain lands on a blocklist.
  if (!(await rateAllow(`reviewask:site:${site.id}`, 20, 3600))) return tooMany(cors, 3600);
  if (!(await rateAllow(await reviewAskBucket(site.id, email), 1, REVIEW_ASK_WINDOW))) {
    return json({ error: 'asked_recently', message: 'They were asked for a review in the last month. Asking again so soon can send your emails to spam.' }, 429, cors);
  }

  // sendEmail returns false when suppressed (opt-out/bounce) — report calmly either way.
  const sent = await sendReviewAsk(site.id, email, name, undefined, googleLink || undefined, extra.survey ? { survey: extra.survey } : undefined);
  // builder 708 (review L14 #5): a send that didn't go gives their month back
  if (!sent) await rateGiveBack(await reviewAskBucket(site.id, email), REVIEW_ASK_WINDOW);
  return json({ data: { ok: true, sent, email, destination, ...(sent ? {} : { reason: 'not_sent' }) } }, 200, cors);
}

/** Builder item 638: would the one send point refuse a review ask to this address? It asks the
 *  same gate sendEmail does (the business's own unsubscribe list, and bounces), so a refusal is
 *  known before any limit is spent. A failed read answers false: the send still checks. */
export async function reviewAskRefused(siteId: string, email: string): Promise<boolean> {
  try {
    const { maySend } = await import('./email_infra.ts');
    return !(await maySend(email, { scope: scopeOf(siteId) })).ok;
  } catch { return false; }
}

/** Item 73: one person is asked for a review at most once in this window. */
export const REVIEW_ASK_WINDOW = 30 * 86400;
/** The limiter's key for one address on one site; the address is hashed, never stored. */
export async function reviewAskBucket(siteId: string, email: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  return `reviewask:${siteId}:${Array.from(new Uint8Array(digest).slice(0, 12)).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** The review request email: a hand-sent one (POST /reviews/request) and the automatic one
 *  after a project is done (commerce/lifecycle.runReviewRequests) are the same email.
 *  A reply reaches the business that asked (item 72): `replyTo` is its owner's address
 *  when the caller already read it (the sweep reads every site's at once), else it is
 *  looked up here. False when the address is suppressed (opt-out or bounce). */
/** Builder item 494: where a review link goes: the business's Google review box when it has one,
 *  else its own review page. */
export async function reviewDestination(siteId: string): Promise<string> {
  const g = await googleReviewFacts(siteId).catch(() => null);
  return (g && g.link) || reviewPageUrl(siteId);
}

// Builder item 494: `opts.link` is the address the button goes to (the ask after a booking uses a
// link of this server's that notes the open first), and `opts.reminder` words the one reminder.
export async function sendReviewAsk(siteId: string, email: string, name: string, replyTo?: string, googleLink?: string, opts?: { link?: string; reminder?: boolean; survey?: string }): Promise<boolean> {
  const [brand, ownerAddress] = await Promise.all([
    loadEmailBrand(siteId, { live: liveCopy(siteId) }),   // builder item 1094: its name and address as its live site has them
    replyTo === undefined ? ownerReplyTo(siteId) : replyTo,
  ]);
  const biz = brand.name !== EMAIL_BRAND_DEFAULT.name ? brand.name : 'us';
  // Item 115: a Google-destination ask links the Google review box; the words
  // change only where honesty demands it (a Google review is public right away —
  // nothing is "seen by us first").
  const link = opts?.link || googleLink || reviewPageUrl(siteId);
  const hi = name ? `Hi ${esc(name.slice(0, 120))},` : 'Hi there,';
  return await sendEmail(email, opts?.reminder ? `A quick reminder from ${biz}` : `How was your experience with ${biz}?`,
    `<p>${hi}</p>` +
    (opts?.reminder
      ? `<p>Just a quick reminder from ${esc(biz)}: if you have a moment, we’d still love a short review. We won’t ask again.</p>`
      : `<p>Thanks for choosing ${esc(biz)}. If you have a moment, we’d love a quick review — it really helps.</p>`) +
    `<p class="cta"><a href="${esc(link)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:600">${googleLink ? 'Review us on Google →' : 'Leave a review →'}</a></p>` +
    (googleLink
      ? `<p style="color:#6b6478;font-size:.85rem;margin-top:14px">It only takes a minute, and your review goes straight onto our Google listing.</p>`
      : `<p style="color:#6b6478;font-size:.85rem;margin-top:14px">It only takes a minute, and your words appear on our site once we’ve seen them.</p>`) +
    // builder 835: Wrap up's one email also asks how the project went, on the signed survey page
    (opts?.survey ? `<p style="margin-top:14px">And if you’d tell us how the project went, there’s a <a href="${esc(opts.survey)}">two-minute survey</a>. Your answers come straight to us.</p>` : ''), brand, { asBusiness: true, replyTo: ownerAddress });
}

// ═════════ the public review page HTML (self-contained, zero external origins) ═════════
// A calm star picker + name + optional email + a short review. Submits via fetch to the
// SAME endpoint (JSON); degrades to a labelled note with JS off (the widget, like
// booking, needs JS for the live thank-you). Honeypot field `_hp` mirrors the form.
/** The page a customer reviews on. Builder item 774: it wears the one public frame (public-frame.css
 *  and .js on the app's own address, where review.html shows it), so the business's name, logo and
 *  colour are drawn as they are on the pay and unsubscribe pages, and the product is never named.
 *  Builder item 933: a send hides the form, so what became of it is said beside the form, in a place that is there and
 *  empty from the start: a screen reader hears words put into a place it knows. */
function reviewPageHtml(studio: LinkStudio | null, endpoint: string, ticket = ''): string {
  const name = studio ? esc(studio.name) : '';
  return `<!doctype html><html lang="en" data-pf-link><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Leave a review</title><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<link rel="stylesheet" href="/fonts/brand.css"><link rel="stylesheet" href="/public-frame.css"><script src="/public-frame.js" defer></script>
<style>
:root{--a:var(--pf-link);--off:#8f87a0;--edge:#8f87a0;--ok:#166534;--ok-bg:#eaf7ef;--bad:#b42318;--bad-bg:#fdecea}
@media (prefers-color-scheme:dark){:root{--a:var(--pf-link-dark);--off:#7d7393;--edge:#7d7393;--ok:#9fdcb4;--ok-bg:#1f3328;--bad:#f5b3ad;--bad-bg:#3a2222}}
.pf-card label,.pf-card legend{display:block;padding:0;font-weight:600;font-size:15px;margin:16px 0 6px}
.pf-card fieldset{border:0;padding:0;margin:0;min-width:0}
input[type=text],input[type=email],textarea{box-sizing:border-box;width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--edge);border-radius:10px;font:inherit;color:var(--pf-ink);background:var(--pf-bg)}
textarea{min-height:120px;resize:vertical}
textarea::placeholder{color:var(--pf-muted);opacity:1}
input[type=text]:focus-visible,input[type=email]:focus-visible,textarea:focus-visible{outline:3px solid var(--a);outline-offset:1px}
.stars{display:flex;flex-direction:row-reverse;justify-content:flex-end}
.stars input{position:absolute;left:-9999px}
.pf-card .stars label{display:grid;place-items:center;width:44px;height:44px;margin:0;cursor:pointer;color:transparent;-webkit-text-stroke:1.5px var(--off);font-weight:400;font-size:34px;line-height:1}
.pf-card .stars input:checked ~ label,.pf-card .stars label:hover,.pf-card .stars label:hover ~ label{color:var(--a);-webkit-text-stroke-color:var(--a)}
.stars input:focus-visible + label{outline:3px solid var(--a);outline-offset:-2px;border-radius:8px}
.hp{position:absolute;left:-9999px;height:1px;overflow:hidden}
.pf-card .msg{margin:14px 0 0;padding:12px 14px;border-radius:10px;font-size:15px}
#rv-msg{scroll-margin:24px}#rv-msg:empty{margin:0}#rv-msg:focus{outline:0}
.pf-card .msg.ok{background:var(--ok-bg);color:var(--ok)}.pf-card .msg.err{background:var(--bad-bg);color:var(--bad)}
.pf-card .hint{font-size:15px;margin:6px 0 0}
</style></head>
<body>
<header class="pf-band" data-pf-band><div class="pf-in"><div class="pf-studio" id="pf-studio" data-pf-studio aria-live="polite"></div></div></header>
<main class="pf-wrap" id="main-content"><div class="pf-card" data-pf-card>
<h1>Leave a review</h1>
<p>${name ? `Your feedback for ${name}. It appears on their website once they’ve approved it.` : 'Your review appears on the business’s website once they’ve approved it.'}</p>
<form id="rv" novalidate>
<p class="hp" aria-hidden="true"><label for="rv-hp">Leave this field empty</label><input id="rv-hp" name="_hp" tabindex="-1" autocomplete="off"></p>${ticket ? `<input type="hidden" name="_t" value="${ticket.replace(/[^0-9a-f.]/g, '')}">` : ''}
<fieldset><legend>Your rating</legend>
<div class="stars" role="radiogroup" aria-label="Your rating, 1 to 5 stars">
<input type="radio" name="rating" id="s5" value="5"><label for="s5" title="5 stars" aria-label="5 stars">★</label>
<input type="radio" name="rating" id="s4" value="4"><label for="s4" title="4 stars" aria-label="4 stars">★</label>
<input type="radio" name="rating" id="s3" value="3"><label for="s3" title="3 stars" aria-label="3 stars">★</label>
<input type="radio" name="rating" id="s2" value="2"><label for="s2" title="2 stars" aria-label="2 stars">★</label>
<input type="radio" name="rating" id="s1" value="1"><label for="s1" title="1 star" aria-label="1 star">★</label>
</div></fieldset>
<label for="rv-name">Your name</label><input type="text" id="rv-name" name="name" maxlength="120" autocomplete="name" required>
<label for="rv-email">Email <span style="font-weight:400;color:var(--pf-muted)">(optional)</span></label><input type="email" id="rv-email" name="email" maxlength="200" autocomplete="email">
<label for="rv-body">Your review</label><textarea id="rv-body" name="body" maxlength="2000" required placeholder="What was your experience like?"></textarea>
<p class="hint">Please don’t include sensitive personal, financial, or medical information.</p>
<button type="submit" class="pf-btn" id="rv-go">Send review</button>
<noscript><p class="msg err">Please turn on JavaScript to leave a review, or contact ${name || 'the business'} directly.</p></noscript>
</form>
<p id="rv-msg" role="status" tabindex="-1"></p>
</div></main>
<footer class="pf-foot" data-pf-foot></footer>
<script>
(function(){
var S=${scriptJson(studio)};
function wear(){if(S&&window.PublicFrame)window.PublicFrame.paint(S);}
if(window.PublicFrame)wear();else document.addEventListener('DOMContentLoaded',wear);
var F=document.getElementById('rv'),M=document.getElementById('rv-msg'),B=document.getElementById('rv-go');
function show(cls,txt){M.className='msg '+cls;M.setAttribute('role',cls==='err'?'alert':'status');M.textContent=txt;M.scrollIntoView({block:'nearest'});}
F.addEventListener('submit',function(e){e.preventDefault();
var data={};new FormData(F).forEach(function(v,k){data[k]=v;});
if(!data.rating){show('err','Please choose a rating from 1 to 5 stars.');return;}
B.disabled=true;show('ok','Sending…');
fetch(${JSON.stringify(endpoint)},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
.then(function(r){return r.json().catch(function(){return null;}).then(function(j){return {ok:r.ok,status:r.status,j:j};});})
.then(function(res){var j=res.j&&res.j.data?res.j.data:res.j;
if(res.ok&&j&&j.ok){F.style.display='none';show('ok','Thank you. Your review was received. It’ll appear once the owner approves it.');M.focus();return;}
B.disabled=false;
if(res.status===400&&j&&j.message){show('err',j.message);return;}
if(res.status===429){show('err','Too many tries in a row. Wait a minute, then send it again. Your review is still here.');return;}
if(res.status===404){show('err','This review page doesn’t work any more. Please contact the business directly.');return;}
show('err','That didn’t go through on our side. Try again in a moment. Your review is still here.');})
.catch(function(){B.disabled=false;show('err','That didn’t go through. Check your connection and try again. Your review is still here.');});
});
})();
</script>
</body></html>`;
}
