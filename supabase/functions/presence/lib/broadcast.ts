// ── Owner-approved broadcast email (compose → preview → EXPLICITLY send/schedule) ─
// Salesforce-grade "send an update to your list", built the ONLY safe way: it
// reuses the ONE deliverability spine and NEVER auto-sends.
//
// THE MOAT RULE (hard): nothing goes out on the customer's behalf without an
// explicit per-send owner action. Composing makes a DRAFT. The owner previews the
// rendered email + the honest recipient count, then explicitly Sends or Schedules.
// The cron sweep only DISPATCHES a broadcast the owner already moved to
// 'scheduled' — deferred execution of an approved decision, not automation.
//
// REUSE (no second mailer, no re-implemented suppression):
//   • send        → commerce/account.ts sendEmail  (the ONE Resend send point:
//                   suppression gate isSuppressed/maySend + RFC-8058 one-click
//                   List-Unsubscribe are inherited there — we never re-add them)
//   • suppression → _shared/email_infra.ts isSuppressed (we ALSO filter up front,
//                   so a suppressed/opted-out address is never even a recipient),
//                   asked with the sending site (item 532: each business's own list)
//   • brand       → lib/email_brand.ts loadEmailBrand/brandEmailShell (owner brand)
//   • body render → lib/markdown.ts renderMarkdown (escape-first, XSS-safe)
//   • audiences   → presence_contacts + presence_form_submissions (site-scoped)
//
// Pure decision logic + copy up top (tested); the impure runner below.
import { svc, svcPages, svcCount, ReadFailed } from './db.ts';
import { renderMarkdown, safeHref } from './markdown.ts';
import { sendEmail, validEmail, type SendResult } from '../commerce/account.ts';
import { openPixelTag, openPixelUrl } from './email_engagement.ts';
import { loadEmailBrand, type EmailBrand } from './email_brand.ts';
import { isSuppressed } from '../routes/email_infra.ts';
import { suppressionFor } from '../../_shared/email_infra.ts';
import { normalizeLists } from './saved_views.ts';
import { siteOff, type OffWhy } from './update_wait.ts';
import { readReservedJson, readReservedJsonOrThrow, RESERVED_NAMES } from './reserved_store.ts';
import { BOOKING_TOKEN_RE, BOOKING_LINE_RE, IMAGE_LINE_RE, LINK_LINE_RE, bookingHref, bookingButton, linkButton, imageBlock, loadUpdateExtras, type UpdateExtras } from './update_media.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];

// ── Segments: light saved presets, NOT a query builder. Plain-language chips over
// the owner's OWN site-scoped audience tables. audit_leads + clients are
// deliberately excluded — they are studio/platform-global (no per-site key), so
// including them could leak another tenant's audience. Everything here is scoped
// by site_id, so a broadcast can only ever reach the sender's own people.
export type SegmentKey = 'customers' | 'customers_all' | 'subscribers' | 'contacts' | 'enquiries' | 'enquiries_30d';

export interface SegmentDef { key: SegmentKey; label: string; description: string }

export const SEGMENTS: SegmentDef[] = [
  // Second walk (Nov 8, item 56): a studio writing to the people it works for had
  // to pick them on Customers first. Only a studio has customers; the route hides
  // this list when it would reach no one.
  { key: 'customers',     label: 'Your customers',            description: 'Everyone you work for now, from your Customers page.' },
  // Builder list item 146: the people who joined with the "Join our list" box on the website.
  { key: 'subscribers',   label: 'People who joined your list', description: 'Everyone who signed up with the “Join our list” box on your website.' },
  { key: 'contacts',      label: 'All contacts',              description: 'Everyone saved in your contacts.' },
  { key: 'enquiries',     label: 'All website enquiries',     description: 'Everyone who has messaged you through your website.' },
  { key: 'enquiries_30d', label: 'Recent enquiries (30 days)', description: 'People who enquired through your website in the last month.' },
];

/** Builder item 909: "Your customers" with its box ticked, so past customers get it too. No card of its own in the picker. */
export const WITH_PAST_CUSTOMERS = 'customers_all' as const;
export function isSegmentKey(k: unknown): k is SegmentKey {
  return typeof k === 'string' && (k === WITH_PAST_CUSTOMERS || SEGMENTS.some((s) => s.key === k));
}
export function segmentLabel(k: string): string {
  if (k === WITH_PAST_CUSTOMERS) return 'Your customers, past ones too';
  return SEGMENTS.find((s) => s.key === k)?.label || 'your audience';
}
// Sales review items 31 + 39: an audience is a fixed segment OR a list of people
// the studio picked (from Customers, Contacts or Pipeline) and kept to send to
// again. A list lives in the site's own reserved store, so it is site-scoped by
// construction, and every send still goes through the same suppression.
export type AudienceKey = SegmentKey | `list:${string}`;
const LIST_KEY_RE = /^list:[A-Za-z0-9-]{6,40}$/;
export function isListKey(k: unknown): k is `list:${string}` { return typeof k === 'string' && LIST_KEY_RE.test(k); }
export function isAudienceKey(k: unknown): k is AudienceKey { return isSegmentKey(k) || isListKey(k); }
/** The site's picked lists (newest last), read from its own reserved store. Strict: a failed read throws. */
export async function loadPickedLists(siteId: string, strict = false) { return normalizeLists(await (strict ? readReservedJsonOrThrow : readReservedJson)(siteId, RESERVED_NAMES.broadcastLists)); }

// ── Merge tokens (a FEW, safe): {{first_name}} + {{business_name}} ───────────
// Merge happens on the RAW markdown/subject text; renderMarkdown then escapes all
// HTML, so a value can never inject markup. We ALSO strip markdown-structural and
// control characters from the value so a stray "**" in a name can't reflow the
// email's formatting. Missing values fall back to a warm, generic word.
// The bold redesign adds {{booking_link}} and photos; buildEmailHtml places them
// (lib/update_media.ts), and a subject line never carries either.
export interface MergeTokens { firstName?: string; businessName?: string; bookingUrl?: string }

function cleanMergeValue(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')   // control chars
    .replace(/[<>*_`~#\[\]|]/g, '')          // markdown/HTML structural chars
    .replace(/\s+/g, ' ')
    .trim();
}

/** First token of a name, cleaned. '' when there is no usable name. Pure. */
export function firstNameOf(name: unknown): string {
  const first = cleanMergeValue(name).split(' ')[0] || '';
  return first;
}

/** Replace the supported tokens in raw text. Pure. Safe values, warm fallbacks. */
export function renderMergeTokens(text: unknown, tokens: MergeTokens): string {
  const fn = cleanMergeValue(tokens.firstName) || 'there';
  const bn = cleanMergeValue(tokens.businessName) || 'us';
  // functions, not strings: in a string "$$" is one "$", so "Cash $$ Pawn" read "Cash $ Pawn" (review of PR 699)
  return String(text ?? '')
    .replace(/\{\{\s*first_name\s*\}\}/gi, () => fn)
    .replace(/\{\{\s*business_name\s*\}\}/gi, () => bn);
}

/** The email SUBJECT line: merge tokens, then flatten to a single plain line. Pure. */
export function renderSubject(subject: unknown, tokens: MergeTokens): string {
  return renderMergeTokens(subject, tokens).replace(BOOKING_TOKEN_RE, '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** The email BODY HTML fragment (sendEmail wraps it in the branded shell): merge
 *  tokens then render markdown (escape-first ⇒ XSS-safe). A line that is only
 *  {{booking_link}} becomes the "Book a time" button, a photo line its image, and a
 *  line that is only an https link a button with its words (lib/update_media.ts, item
 *  160); every other line renders exactly as before, and the
 *  booking link inside a sentence reads "book a time". With no booking link saved,
 *  or a photo that isn't the site's own, that part renders nothing. Pure. */
export function buildEmailHtml(bodyMarkdown: unknown, tokens: MergeTokens, extras: { images?: Record<string, string>; accent?: string } = {}): string {
  const booking = bookingHref(tokens.bookingUrl);
  const inlineBooking = booking ? `[book a time](${booking.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : '';
  const images = extras.images || {};
  const out: string[] = [];
  let chunk: string[] = [];
  const flush = () => { if (chunk.length) { const h = renderMarkdown(chunk.join('\n'), { ownPages: false }); if (h) out.push(h); chunk = []; } };
  for (const line of renderMergeTokens(bodyMarkdown, tokens).split('\n')) {
    const t = line.trim();
    if (BOOKING_LINE_RE.test(t)) { flush(); if (booking) out.push(bookingButton(booking, extras.accent || '')); continue; }
    const im = t.match(IMAGE_LINE_RE);
    if (im) { flush(); const src = images[im[2].toLowerCase()]; if (src) out.push(imageBlock(src, im[1])); continue; }
    const lk = t.match(LINK_LINE_RE);
    if (lk && safeHref(lk[2])) { flush(); out.push(linkButton(lk[1], lk[2], extras.accent || '')); continue; }
    chunk.push(line.replace(BOOKING_TOKEN_RE, () => inlineBooking));
  }
  flush();
  return out.join('\n');
}

// ── Recipient normalization: distinct, valid, lower-cased. Pure. ─────────────
export interface Recipient { email: string; firstName: string }

/** De-duplicate by lower(email), drop blanks/invalids. First occurrence (which may
 *  carry a name) wins. This is the honest recipient set BEFORE suppression. Pure. */
export function normalizeRecipients(raw: Array<{ email?: unknown; name?: unknown }>): Recipient[] {
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const r of raw || []) {
    const email = String(r?.email ?? '').trim().toLowerCase();
    if (!email || !validEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, firstName: firstNameOf(r?.name) });
  }
  return out;
}

/** Partition a recipient list by a set of suppressed addresses. Pure — the core
 *  of the suppression filter, isolated so it is tested without the network. */
export function partitionSuppressed(recipients: Recipient[], suppressedLower: Set<string>): { kept: Recipient[]; skipped: Recipient[] } {
  const kept: Recipient[] = [];
  const skipped: Recipient[] = [];
  for (const r of recipients) (suppressedLower.has(r.email) ? skipped : kept).push(r);
  return { kept, skipped };
}

// ── S4 (final pass, Nov 8): a picked list only reaches the studio's own people ──
/** Split picked people into those who are THIS studio's own (their address is one
 *  of its contacts, enquiries or customers) and those who aren't. Case-insensitive.
 *  Pure. */
export function keepKnown<T extends { email?: unknown }>(people: T[], known: Set<string>): { kept: T[]; dropped: number } {
  const kept: T[] = [];
  let dropped = 0;
  for (const p of people || []) {
    if (known.has(String(p?.email ?? '').trim().toLowerCase())) kept.push(p);
    else dropped++;
  }
  return { kept, dropped };
}

/** S4: every studio can reach at most this many people with updates in any 24
 *  hours — one update at the biggest audience size, never the 25,000 that 50 picked
 *  lists of 500 could add up to. BROADCAST_DAILY_CAP overrides it. */
export function dailySendCap(): number {
  const n = Number(Deno.env.get('BROADCAST_DAILY_CAP') || '');
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 5000;
}
/** Would sending to `n` more people break the cap, given `used` in the last 24 hours? Pure. */
export function overDailyCap(used: number, n: number, cap: number): boolean { return used + n > cap; }
/** The words a studio sees when an update would break the cap. Pure. */
export function dailyCapMessage(used: number, n: number, cap: number): string {
  const f = (x: number) => x.toLocaleString('en-US');
  return `Updates can reach ${f(cap)} people a day. ${f(used)} already went out in the last 24 hours, and this one would reach ${f(n)}. Send it tomorrow, or send it to fewer people.`;
}
/** Thrown by dispatchBroadcast when the cap would break: the caller holds the send, it is not a failure. */
export class DailyCapError extends Error {
  constructor(public used: number, public n: number, public cap: number) { super('daily_cap'); }
}
/** Builder item 531: thrown by dispatchBroadcast when no mailing address can go at the update's foot
 *  (or it couldn't be checked): nothing goes out and the caller holds the send; it is not a failure. */
export class NoMailingError extends Error {
  constructor(public unchecked = false) { super('no_mailing_address'); }
}

// ── Composition validation. Pure. ────────────────────────────────────────────
export function validSubject(s: unknown): boolean {
  const t = String(s ?? '').trim();
  return t.length > 0 && t.length <= 200;
}
export { cleanBody, cleanSubject } from './update_words.ts';

// ── Scheduling. Pure. ─────────────────────────────────────────────────────────
/** Is this scheduled broadcast due to go out now? Pure — the sweep's guard. */
export function broadcastDue(b: { status?: string; scheduled_at?: string | null }, nowIso: string): boolean {
  return b?.status === 'scheduled' && !!b.scheduled_at && b.scheduled_at <= nowIso;
}

/** Builder item 905: was it set for a time that passed long ago? The run goes every 15 minutes, and puts
 *  back in the queue "due now" what it couldn't finish, so an update is this late only when nothing ran.
 *  What it says ("open late tonight") may no longer be true, and an email can't be taken back. Pure. */
export const TOO_LATE_MS = 12 * 3600_000;
export function broadcastTooLate(b: { scheduled_at?: string | null }, nowIso: string): boolean {
  return Date.parse(nowIso) - Date.parse(String(b?.scheduled_at || '')) > TOO_LATE_MS;
}

/** Decide send-now vs schedule-for-later from the owner's requested time. Pure.
 *  No time (or a past/now time) = send now; a future time = schedule. */
export function scheduleDecision(scheduledAtInput: unknown, nowIso: string):
  { mode: 'now' } | { mode: 'scheduled'; scheduledAt: string } | { error: 'bad_time' } {
  if (scheduledAtInput === undefined || scheduledAtInput === null || scheduledAtInput === '') return { mode: 'now' };
  const t = Date.parse(String(scheduledAtInput));
  if (!Number.isFinite(t)) return { error: 'bad_time' };
  const iso = new Date(t).toISOString();
  return iso <= nowIso ? { mode: 'now' } : { mode: 'scheduled', scheduledAt: iso };
}

// ═══════════════════ impure — audience reads + dispatch + sweep ═══════════════

const RECIPIENT_CAP = 5000;   // MVP bound: a single broadcast reaches at most this many

/** Sales item 353: up to RECIPIENT_CAP rows of an audience, a page at a time. A read returns 1,000
 *  rows at most, so a read asking for 5,000 got the first 1,000 and left the rest out without a word. All or
 *  nothing: null when any page fails. */
export async function audienceRead(path: string, order = 'created_at,id'): Promise<any[] | null> {
  const r = await svcPages(path, order, 1000, Math.ceil(RECIPIENT_CAP / 1000)).catch(() => null);
  return r ? r.rows.slice(0, RECIPIENT_CAP) : null;
}

/** Raw audience rows for a segment, SITE-SCOPED. Never crosses tenants. */
export async function fetchAudienceRows(siteId: string, key: AudienceKey, opts: { strict?: boolean } = {}): Promise<Array<{ email?: string; name?: string }>> {
  // final pass (Nov 8, batch D): strict, a failed read throws instead of reading as nobody
  // (the audience picker showed "Contacts · 0" when the contacts couldn't be read)
  const need = async (path: string) => { const r = await audienceRead(path); if (!r) { if (opts.strict) throw new Error('audience_read_failed'); return []; } return r; };
  // Nov 30 hands-on test: an update nobody picked an audience for reaches nobody (it used to
  // read as every website enquiry, the last case below)
  if (!isAudienceKey(key)) return [];
  if (isListKey(key)) {
    const l = (await loadPickedLists(siteId, !!opts.strict)).find((x) => `list:${x.id}` === key);
    if (!l) return [];   // a removed list reaches no one
    // S4: only the studio's own people, also for a list saved before this check.
    // Strict: if they can't be read, this throws, so nothing goes to strangers.
    return keepKnown(l.people, await knownEmails(siteId)).kept.slice(0, RECIPIENT_CAP);
  }
  if (key === 'customers' || key === WITH_PAST_CUSTOMERS) {
    // the studio's active service links prove who is a customer of THIS site
    const links = await need(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&select=customer_client_id`);
    let ids = [...new Set(links.map((l: any) => String(l.customer_client_id || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
    if (key === 'customers' && ids.length) {
      // builder item 909: a customer whose last day has passed gets it only when ticked. When who has left can't be
      // read, this throws, strict or not, so nothing goes to somebody who has left.
      const { studioToday } = await import('./client_leaving.ts');
      const today = await studioToday(new Date().toISOString(), siteId);
      const gone = await audienceRead(`presence_customer_endings?studio_site_id=eq.${siteId}&stopped_at=is.null&last_day=lt.${today}&select=client_id`, 'started_at,id');
      if (!gone) throw new ReadFailed('who has left');
      const left = new Set(gone.map((g: any) => String(g.client_id)));
      ids = ids.filter((x) => !left.has(x));
    }
    if (!ids.length) return [];
    const out: Array<{ email?: string; name?: string }> = [];
    for (let i = 0; i < ids.length; i += 100) {   // a hundred to a read: thousands of ids don't fit in one address
      out.push(...(await need(`clients?id=in.(${ids.slice(i, i + 100).join(',')})&select=name,email,contact_email`)).map((c: any) => ({ email: c.email || c.contact_email || '', name: c.name || '' })));
    }
    return out;
  }
  if (key === 'contacts') return (await allContactsAudience(siteId, opts)).rows;   // sales item 230
  if (key === 'subscribers') {   // item 146: contacts who joined the list (migration 0157)
    return await need(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&subscribed_at=not.is.null&select=email,name`);
  }
  const base = `presence_form_submissions?site_id=eq.${siteId}&spam=is.false&select=email,name,created_at`;
  if (key === 'enquiries_30d') {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    return await need(`${base}&created_at=gte.${encodeURIComponent(since)}`);
  }
  return await need(base);   // 'enquiries'
}

/** S4: the addresses that are THIS studio's own people: its contacts, its
 *  enquiries and its customers (the same reads as those audiences). Strict: a read
 *  that fails throws; it never reads as "nobody" or "everybody". Every contact counts
 *  here, however they came in: a picked list is the studio picking them by name. */
export async function knownEmails(siteId: string): Promise<Set<string>> {
  // sales item 353: every contact, not the first 1,000 (past them, real people on a picked list were dropped as strangers)
  const contacts = audienceRead(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&select=email,name`).then((r) => { if (!r) throw new Error('audience_read_failed'); return r; });
  const all = await Promise.all([contacts, ...(['enquiries', WITH_PAST_CUSTOMERS] as const).map((k) => fetchAudienceRows(siteId, k, { strict: true }))]);
  return new Set(normalizeRecipients(all.flat()).map((r) => r.email));
}

// ── Sales item 230 (Nov 29 2026 review): "All contacts" leaves out who came in cold ──
// An update to "All contacts" went to everyone with an email, however they came in, so the day
// the outreach list is imported one update would reach every cold business on it, from the
// address that also sends invoices. A contact now says how it came in (presence_contacts.came_in,
// migration 0303): 'import' (a file of people) or 'prospect' (made from the Prospects page).
// Those stay out of "All contacts" until they reply, write in, book or buy, and the count says
// how many were left out. A picked list, the customers and the subscribers are untouched.
export const COLD_CAME_IN: readonly string[] = ['import', 'prospect'];
export interface WarmSignals { ids: Set<string>; emails: Set<string> }
/** Is this contact left out of "All contacts"? Only one that came in cold and has since done
 *  none of: become a customer, won a deal, booked, written to the Inbox or sent an enquiry. Pure. */
export function coldForAll(c: { id?: unknown; email?: unknown; came_in?: unknown; client_id?: unknown }, warm: WarmSignals): boolean {
  if (!COLD_CAME_IN.includes(String(c?.came_in || ''))) return false;
  if (c?.client_id) return false;
  if (warm.ids.has(String(c?.id || ''))) return false;
  const e = String(c?.email ?? '').trim().toLowerCase();
  return !(e && warm.emails.has(e));
}
/** The words under "All contacts" when some are left out. Pure. */
export function leftOutWords(n: number): string {
  return n > 0 ? `${n} ${n === 1 ? 'person who' : 'people who'} came in by an import or from Prospects ${n === 1 ? 'is' : 'are'} left out until they reply, book or buy.` : '';
}
/** Who of these cold contacts has warmed up since: their ids (a won deal, a booking) and the
 *  addresses that wrote to the Inbox or sent an enquiry. A read that fails throws. */
export async function warmSignals(siteId: string, cold: Array<{ id?: unknown }>): Promise<WarmSignals> {
  const ids = cold.map((c) => String(c?.id || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const chunks: string[][] = []; for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const must = async (path: string) => { const r = await svc(path); if (!r.ok) throw new Error('warm_read_failed'); return rows(r); };
  const byIds = (table: string, extra: string) => Promise.all(chunks.map((c) => must(`${table}?site_id=eq.${siteId}&contact_id=in.(${c.join(',')})${extra}&select=contact_id&limit=1000`))).then((x) => x.flat());
  const [deals, booked, wrote, asked] = await Promise.all([
    byIds('presence_deals', '&stage=in.(won,converted)&deleted_at=is.null'),
    byIds('presence_appointments', ''),
    // sales item 353: all of them (these asked for 5,000 and got the newest 1,000)
    audienceRead(`presence_support_requests?site_id=eq.${siteId}&deleted_at=is.null&select=requester`).then((r) => { if (!r) throw new Error('warm_read_failed'); return r; }),
    audienceRead(`presence_form_submissions?site_id=eq.${siteId}&spam=is.false&select=email`).then((r) => { if (!r) throw new Error('warm_read_failed'); return r; }),
  ]);
  return {
    ids: new Set([...deals, ...booked].map((x: any) => String(x.contact_id || ''))),
    emails: new Set([...wrote.map((x: any) => x.requester), ...asked.map((x: any) => x.email)].map((e) => String(e ?? '').trim().toLowerCase()).filter((e) => e.includes('@'))),
  };
}
/** "All contacts": every contact with an email but the cold ones, and how many were left out.
 *  Before APPLY-0303 nobody is marked, so it is everyone, as before. When whether one warmed up
 *  can't be read, the cold ones stay out: an update never reaches them by mistake. */
export async function allContactsAudience(siteId: string, opts: { strict?: boolean } = {}): Promise<{ rows: Array<{ email?: string; name?: string }>; left_out: number }> {
  const base = `presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&select=id,email,name,came_in,client_id`;
  // sales item 353: the cold ones are told apart in the query, so a big imported list never crowds
  // the studio's real contacts out of the read (one read of 5,000 got the first 1,000, mostly cold)
  const cameCold = COLD_CAME_IN.join(',');
  const [warmList, coldList] = await Promise.all([
    audienceRead(`${base}&or=(came_in.is.null,came_in.not.in.(${cameCold}),client_id.not.is.null)`),
    audienceRead(`${base}&came_in=in.(${cameCold})&client_id=is.null`),
  ]);
  if (!warmList || !coldList) {
    // before APPLY-0303 PostgREST answers that there is no came_in column: read them all, as before
    const probe = await svc(`${base}&limit=1`).catch(() => null);
    const before0303 = !!probe && !probe.ok && /came_in/.test(JSON.stringify(probe.json ?? '') + String((probe as { text?: unknown }).text ?? ''));
    const everyone = before0303 ? await audienceRead(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&select=email,name`) : null;
    if (everyone) return { rows: everyone, left_out: 0 };
    if (opts.strict) throw new Error('audience_read_failed');
    return { rows: [], left_out: 0 };
  }
  const list = [...warmList, ...coldList];
  const cold = coldList;
  if (!cold.length) return { rows: list, left_out: 0 };
  const warm = await warmSignals(siteId, cold).catch(() => ({ ids: new Set<string>(), emails: new Set<string>() }));
  const out = list.filter((c: any) => coldForAll(c, warm));
  const kept = new Set(normalizeRecipients(list.filter((c: any) => !coldForAll(c, warm))).map((x) => x.email));
  return { rows: list.filter((c: any) => !coldForAll(c, warm)), left_out: normalizeRecipients(out).filter((x) => !kept.has(x.email)).length };
}

/** S4: how many people this studio's updates reached in the last 24 hours (updates
 *  that finished, plus any still going out). Throws when it can't be read. */
export async function sentInLastDay(siteId: string, nowMs = Date.now(), notId = ''): Promise<number> {
  const since = new Date(nowMs - 86400_000).toISOString();
  const others = /^[0-9a-f-]{36}$/i.test(notId) ? `&id=neq.${notId}` : '';   // never count the update being sent
  // PR 707 review S1: what went, from the send log (a half-sent update waiting for its next run went
  // uncounted, as did a cancelled one); plus every update going out now, whole, as before
  const notThis = /^[0-9a-f-]{36}$/i.test(notId) ? `&broadcast_id=neq.${notId}` : '';
  const [logged, going] = await Promise.all([
    svcCount(`presence_broadcast_sends?site_id=eq.${siteId}&status=eq.sent&created_at=gte.${encodeURIComponent(since)}${notThis}`),
    // builder item 738: only updates going out in the last 24 hours. One left "sending" for good counted
    // its whole list against every later day.
    svc(`presence_broadcasts?site_id=eq.${siteId}&status=eq.sending${others}&updated_at=gte.${encodeURIComponent(since)}&select=recipient_count&limit=100`),
  ]);
  if (logged === null || !going.ok) throw new Error('send_log_unavailable');
  return logged + rows(going).reduce((n, b: any) => n + (Number(b.recipient_count) || 0), 0);
}

export interface SendableDeps {
  /** builder item 925: when sending, people who can't be read are never "nobody" (the update was marked sent, to no one) */
  strict?: boolean;
  fetchRows?: (key: AudienceKey) => Promise<Array<{ email?: string; name?: string }>>;
  // builder item 532: asked with the sending site, so only this business's unsubscribes (and
  // bounces or spam reports, which stop everyone's mail) leave a person out
  isSuppressed?: (email: string, scope?: string) => Promise<boolean>;
}

/** The HONEST recipient set: distinct valid addresses MINUS anyone suppressed or
 *  opted-out. A broadcast must never mail a suppressed contact, so we filter here
 *  (up front, for the count the owner sees) AND again at the ONE send point. Deps
 *  are injectable so the whole thing is tested without a database. */
export async function resolveSendable(siteId: string, key: AudienceKey, deps: SendableDeps = {}): Promise<{ recipients: Recipient[]; suppressed: number; audience: number; cold_left_out?: number }> {
  // sales item 230: "All contacts" also says how many who came in cold it left out
  let coldLeftOut = 0;
  const fetchRows = deps.fetchRows || ((k: AudienceKey) => k === 'contacts' ? allContactsAudience(siteId, { strict: deps.strict }).then((a) => { coldLeftOut = a.left_out; return a.rows; }) : fetchAudienceRows(siteId, k, { strict: deps.strict }));
  const recips = normalizeRecipients(await fetchRows(key));
  // PR 707 review M1: one read for every 100 addresses (it was one read a person, in a row: 5,000 people
  // took longer than a whole run, so a big update sent nobody and went back in the queue for ever).
  // A test may still ask person by person.
  const gone = deps.isSuppressed ? null : await suppressedAmong(recips.map((r) => r.email), siteId);
  const kept: Recipient[] = [];
  let suppressed = 0;
  for (const r of recips) {
    if (gone ? gone.has(r.email.toLowerCase()) : await deps.isSuppressed!(r.email, siteId)) suppressed++;   // item 532: this business's list
    else kept.push(r);
  }
  return { recipients: kept, suppressed, audience: recips.length, ...(coldLeftOut ? { cold_left_out: coldLeftOut } : {}) };
}

/** PR 707 review M1: which of these addresses get no update from this business, by the same rule as
 *  isSuppressed (an unsubscribe from it or from everyone, a bounce, a spam report), one read per 100
 *  addresses, each read paged on the table's key so no row is cut. A read that fails, or is cut,
 *  throws ReadFailed: the send stops before anyone is sent to and the run tries again later. An
 *  unchecked person is never taken as "not unsubscribed" (the law gives an unsubscribe its weight). */
export async function suppressedAmong(emails: string[], scope: string): Promise<Set<string>> {
  const out = new Set<string>();
  const all = [...new Set(emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
  for (let i = 0; i < all.length; i += 100) {
    const chunk = all.slice(i, i + 100);
    const r = await svcPages(`suppressed_emails?email=in.(${chunk.map((e) => `"${e.replace(/["\\]/g, '')}"`).join(',')})&select=*`, 'email,scope', 1000, 10).catch(() => null);
    if (!r || r.truncated) throw new ReadFailed('who asked not to get updates');
    const by = new Map<string, unknown[]>();
    for (const row of r.rows as any[]) { const e = String(row?.email || '').toLowerCase(); by.set(e, [...(by.get(e) || []), row]); }
    for (const [e, list] of by) if (suppressionFor(list, scope)) out.add(e);
  }
  return out;
}

/** Just the audience SIZE (distinct valid, pre-suppression) — the cheap number
 *  behind the segment chips. The honest post-suppression count is computed per
 *  broadcast at preview/send time via resolveSendable. */
export async function audienceCount(siteId: string, key: AudienceKey, opts: { strict?: boolean } = {}): Promise<number> {
  return normalizeRecipients(await fetchAudienceRows(siteId, key, opts)).length;
}

export interface BroadcastRow { id: string; site_id: string; subject: string; body: string; audience: AudienceKey; status?: string; scheduled_at?: string | null }

export interface DispatchDeps extends SendableDeps {
  loadBrand?: (siteId: string) => Promise<EmailBrand>;
  sendFn?: (to: string, subject: string, html: string, brand?: EmailBrand, opts?: { critical?: boolean; asBusiness?: boolean; siteId?: string; headers?: Record<string, string>; result?: SendResult; key?: string }) => Promise<boolean>;
  // claim a per-recipient send slot: 'inserted' (or { id } — the new row, item 69's
  // open counter needs it) = go ahead, 'duplicate' = already sent (skip — the
  // send-once guard), 'error' = infra failure.
  claimFn?: (broadcastId: string, siteId: string, email: string) => Promise<Claim>;
  pixelFn?: (sendId: string) => Promise<string>;
  markFailedFn?: (broadcastId: string, email: string) => Promise<void>;
  recordSkippedFn?: (broadcastId: string, siteId: string, email: string) => Promise<void>;
  resolveFn?: (siteId: string, key: AudienceKey) => Promise<{ recipients: Recipient[]; suppressed: number; audience: number }>;
  sentInLastDayFn?: (siteId: string, notId: string) => Promise<number>;
  dailyCap?: number;
  // builder item 531: the mailing address at the update's foot (lib/mailing_address.ts), null when unread
  mailingFn?: (siteId: string) => Promise<{ line: string } | null>;
  // the booking link and photo links the message needs (lib/update_media.ts)
  extrasFn?: (siteId: string, body: unknown) => Promise<UpdateExtras>;
  // builder item 738: who this update already went to (and who it failed for), read once, so a send
  // picked up again skips them without a write each; null when it couldn't be read (the claim guard
  // still stops a second email)
  alreadyFn?: (broadcastId: string) => Promise<Map<string, string> | null>;
  // builder item 738: stop taking new people at this time (ms) and say there are more; the caller
  // puts the update back in the queue, so a big list never runs into the host's time limit
  deadlineMs?: number;
}

export type Claim = 'inserted' | { id: string } | 'duplicate' | 'error';
/** Insert a send-log row, ignoring duplicates. The unique(broadcast_id, lower(email))
 *  index makes this the send-once guard: on_conflict can't name a rule on lower(email), so
 *  an already-mailed address answers 409 ⇒ 'duplicate' (builder item 885: it was read as an
 *  error, and the run stopped there). A new row answers with its id. */
async function defaultClaim(broadcastId: string, siteId: string, email: string): Promise<Claim> {
  const r = await svc('presence_broadcast_sends', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ broadcast_id: broadcastId, site_id: siteId, email: email.toLowerCase(), status: 'sent' }),
  });
  if (r.status === 409 && (r.json as { code?: string } | null)?.code === '23505') return 'duplicate';
  if (!r.ok) return 'error';
  if (!Array.isArray(r.json) || !r.json.length) return 'duplicate';
  const id = String(r.json[0]?.id || '');
  return id ? { id } : 'inserted';
}
async function defaultMarkFailed(broadcastId: string, email: string): Promise<void> {
  await svc(`presence_broadcast_sends?broadcast_id=eq.${broadcastId}&email=eq.${encodeURIComponent(email.toLowerCase())}`,
    { method: 'PATCH', body: JSON.stringify({ status: 'failed', reason: 'send_failed' }) }).catch(() => {});
}
async function defaultRecordSkipped(broadcastId: string, siteId: string, email: string): Promise<void> {
  await svc('presence_broadcast_sends', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ broadcast_id: broadcastId, site_id: siteId, email: email.toLowerCase(), status: 'skipped_suppressed', reason: 'suppressed' }),
  }).catch(() => {});
}

/** Builder item 738: who an update already went to, and how (status by address). */
async function defaultAlready(broadcastId: string): Promise<Map<string, string> | null> {
  const r = await svcPages(`presence_broadcast_sends?broadcast_id=eq.${broadcastId}&select=id,email,status,reason`, 'id', 1000, 10).catch(() => null);
  return r ? new Map(r.rows.map((x: any) => [String(x.email || '').toLowerCase(), x.status === 'failed' && missedOf(x.reason) ? `${x.reason}:${x.id}` : String(x.status || '')])) : null;
}

// ── builder item 938: the email service said no for a moment (slow down, down, no answer) ──
// That person's line stays "failed" with the reason `again:<tries>`, so they are never counted as sent, and the next
// run asks for them again. The key is the line's own id and the words are the same, so one that did arrive is never doubled.
const missedOf = (v: unknown): { tries: number; id: string } | null => { const m = /^again:(\d+)(?::(.+))?$/.exec(String(v || '')); return m ? { tries: Number(m[1]), id: m[2] || '' } : null; };
/** Tried in this many runs (every 15 minutes: about five hours), a person is given up and counted as not reached. */
const MISSED_TRIES = 20;
/** This many people missed in a row: the service itself is out, so the rest wait for the next run. */
const MISSED_IN_A_ROW = 3;
const markLine = (id: string, patch: Record<string, string>) => svc(`presence_broadcast_sends?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) }).then((r) => r.ok, () => false);
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Send ONE approved broadcast to its (suppression-filtered) audience. Idempotent
 *  per recipient (the claim guard) so a retried dispatch never double-mails. Sends
 *  flow through the ONE send point, inheriting suppression + one-click unsubscribe.
 *  Deps injectable ⇒ fully unit-tested. */
export async function dispatchBroadcast(b: BroadcastRow, deps: DispatchDeps = {}): Promise<{ sent: number; failed: number; already: number; skipped: number; recipients: number; more: boolean; again: number; sent_total: number; failed_total: number; so_far: Record<string, number> | null }> {
  const loadBrand = deps.loadBrand || loadEmailBrand;
  const send = deps.sendFn || sendEmail;
  const claim = deps.claimFn || defaultClaim;
  const markFailed = deps.markFailedFn || defaultMarkFailed;
  const recordSkipped = deps.recordSkippedFn || defaultRecordSkipped;
  const resolve = deps.resolveFn || ((siteId: string, key: AudienceKey) => resolveSendable(siteId, key, { strict: true, ...deps }));

  const brand = await loadBrand(b.site_id);
  const businessName = brand?.name || 'us';
  const extras = await (deps.extrasFn || loadUpdateExtras)(b.site_id, b.body).catch(() => ({ bookingUrl: '', images: {} }));
  // Builder item 531: the law asks every update for a mailing address at its foot; none (or unread), none goes.
  // Builder item 738: asked before the audience is read, so an update waiting for one costs one read a try.
  const mailing = await (deps.mailingFn || addressFor)(b.site_id).catch(() => null);
  if (!mailing || !mailing.line) throw new NoMailingError(!mailing);
  const { recipients, suppressed } = await resolve(b.site_id, b.audience);
  // S4: the daily cap, checked right before anything goes out (the callers check it
  // earlier for a clear message; this catches two sends racing). Not a failure: the
  // caller holds the update until the day allows it.
  const cap = deps.dailyCap ?? dailySendCap();
  // builder item 738: an update picked up again (cut off part way, or past its time) goes on from
  // where it stopped. Who it already reached is read once; each of them is skipped with no write.
  const before = await (deps.alreadyFn || (deps.claimFn ? async () => null : defaultAlready))(b.id).catch(() => null);
  const used = await (deps.sentInLastDayFn || ((siteId: string, notId: string) => sentInLastDay(siteId, Date.now(), notId)))(b.site_id, b.id);
  // PR 707 review S1: the people it still has to reach, not everyone (most may have had it already)
  const had = (r: Recipient) => before?.get(r.email.toLowerCase()), missed = (r: Recipient) => missedOf(had(r));
  const left = recipients.filter((r) => !had(r) || missed(r)).length;
  if (overDailyCap(used, left, cap)) throw new DailyCapError(used, left, cap);
  let sent = 0, failed = 0, already = 0, more = false, again = 0, inARow = 0, gap = 0, stopped = false;
  // builder item 938: those the service refused for a moment go last, so they never hold up the rest
  for (const r of [...recipients.filter((x) => !missed(x)), ...recipients.filter(missed)]) {
    const was = had(r), late = missed(r);
    if (was && !late) { already++; continue; }
    // PR 707 review M1: a run always gets to at least one person, so an update never goes back in the queue
    // having sent nobody (it could, for ever, when reading its people took the whole run)
    if (deps.deadlineMs && Date.now() > deps.deadlineMs && sent + failed + again > 0) { more = true; break; }
    if (inARow >= MISSED_IN_A_ROW) { more = true; break; }
    const c: Claim = late ? { id: late.id } : await claim(b.id, b.site_id, r.email);
    // send-once guard: already mailed. With the log unread it may be somebody still waiting for it (builder item 938):
    // the update stays in the queue, and a run that can read the log says which
    if (c === 'duplicate') { already++; if (!before && !deps.claimFn) more = stopped = true; continue; }
    // PR 707 review S2: a claim that errors (a database blip) leaves the person for the next run, never
    // dropped with the update marked sent; nobody was claimed, so nobody can get it twice
    if (c === 'error') { more = stopped = true; break; }
    const tokens: MergeTokens = { firstName: r.firstName, businessName, bookingUrl: extras.bookingUrl };
    // Item 69: the open counter — a 1×1 image naming this send's row (lib/email_engagement.ts).
    const pixel = typeof c === 'object' ? openPixelTag(await (deps.pixelFn || openPixelUrl)(c.id).catch(() => '')) : '';
    // sendEmail is the ONE send point: it re-checks suppression and attaches the
    // RFC-8058 one-click List-Unsubscribe header — inherited, never re-implemented.
    // R1: pass the broadcast's own site so a recipient's REPLY lands on that
    // site's inbound address (<siteId>@<inbound-domain>) → /email/inbound.
    // Sales item 78: an update comes from the business that wrote it (its name as the sender, its footer)
    const line = typeof c === 'object' ? c.id : '', result: SendResult = {};
    const go = async () => { if (gap) await pause(gap); return await send(r.email, renderSubject(b.subject, tokens), buildEmailHtml(b.body, tokens, { images: extras.images, accent: brand?.accent }) + pixel, brand, { siteId: b.site_id, asBusiness: true, result, ...(line ? { key: `update-${line}` } : {}) }); };
    let ok = await go();
    // builder item 938: "slow down": ask once more in a second, and leave a little time between the rest
    if (!ok && line && result.status === 429) { await pause(1000); gap = 500; ok = await go(); }
    if (ok) { sent++; inARow = 0; if (late) await markLine(line, { status: 'sent', reason: '' }); continue; }
    const tries = (late?.tries || 0) + 1;
    if (line && result.why && result.why !== 'suppressed' && !(await import('./email_outbox.ts')).refusedForGood(result.status || 0) && tries < MISSED_TRIES
      && await markLine(line, { status: 'failed', reason: `again:${tries}` })) { again++; inARow++; continue; }
    failed++; await markFailed(b.id, r.email).catch(() => {});
  }
  void recordSkipped;   // audit hook (skipped count is authoritative for the summary)
  // the whole update's figures, earlier runs included (an address that failed before counts as failed)
  let sentBefore = 0, failedBefore = 0;
  if (before) for (const r of recipients) { const was = before.get(r.email.toLowerCase()); if (was === 'sent') sentBefore++; else if (was === 'failed') failedBefore++; }
  // how far it got, for the row of one going back in the queue (builder item 938); not when who had it couldn't be read
  const so_far = before ? { recipient_count: recipients.length, sent_count: sent + sentBefore, failed_count: failed + failedBefore, skipped_count: suppressed } : null;
  return { so_far, sent, failed, already, skipped: suppressed, recipients: recipients.length, more: more || again > 0, again: stopped ? 0 : again, sent_total: sent + (before ? sentBefore : already), failed_total: failed + failedBefore };
}

/** The address an update ends with. Builder item 905: "none" is always asked again, so an address saved
 *  a moment before the update goes is found, rather than the update being held. */
const addressFor = async (siteId: string) => (await import('./mailing_address.ts')).mailingAddressOf(siteId, { askAgain: true });

/** Builder item 738: how long one run sends before it hands the rest to the next (the host stops a
 *  request at about 150 seconds; one email takes about a quarter of a second). */
export const SEND_RUN_MS = 90_000;
/** Builder item 738: an update still "sending" this long after its last move was cut off. */
export const STALE_SENDING_MS = 15 * 60_000;
export type RunOutcome = 'sent' | 'more' | 'capped' | 'no_mailing' | 'waiting_mailing' | 'failed';

/** Builder item 738: write an update's last state, checked and tried twice. A refused write left
 *  it "sending" for good. */
async function setBroadcast(b: BroadcastRow, patch: Record<string, unknown>, from = 'sending'): Promise<boolean> {
  const go = () => svc(`presence_broadcasts?id=eq.${b.id}&site_id=eq.${b.site_id}&status=eq.${from}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) }).then((r) => r.ok && Array.isArray(r.json) && r.json.length > 0, () => false);
  return (await go()) || (await go());
}

/** Why an update went back to the drafts: no mailing address for its foot; its time passed long ago; or (lib/update_wait.ts)
 *  its website or plan is off, or the site has a new owner. `head` finishes “Spring hours” …; a phone shows 140 of `body`. */
const HELD: Record<'address' | 'late' | OffWhy, { head: string; body: string }> = {
  address: { head: 'didn’t go out', body: 'It needs a mailing address at its foot: the law asks every update for one. Add it in Settings, then send the update again.' },
  late: { head: 'didn’t go out on time', body: 'It’s back in your drafts, so nothing old goes out by surprise. Read it over, then send it again.' },
  site: { head: 'is back in the drafts', body: 'The website is off just now, so nothing goes to its customers. Once it’s back on, read it over, then send it again.' },
  plan: { head: 'is back in the drafts', body: 'The website’s plan isn’t active, so nothing goes to its customers. Once it is, read it over, then send it again.' },
  owner: { head: 'is back in the drafts', body: 'The site has a new owner, so nothing goes out until you’ve seen it. Read it over, then send it when you’re ready.' },
};

/** Builder item 738: put an update back in the drafts and tell the owner why (HELD). One line for each update, and one
 *  held a second time is told again on the same line. Builder item 925: when that line can't be written, the update goes
 *  back in the queue with its own time, so the next run does both and nobody is left unaware. One of a site's old owner
 *  stays a draft whatever happens: nothing would stop it later. */
export async function holdBroadcast(b: BroadcastRow, why: keyof typeof HELD, from: 'sending' | 'scheduled' = 'sending'): Promise<void> {
  const back = await setBroadcast(b, { status: 'draft', scheduled_at: null }, from);
  let told = false;
  try {
    const site = await svc(`presence_sites?id=eq.${b.site_id}&select=client_id&limit=1`), client = rows(site)[0]?.client_id;
    if (site.ok && !client) return;   // nobody to tell
    if (site.ok) {
      // both late and with no address: the address is what it needs first
      if (why === 'late' && (await addressFor(b.site_id).catch(() => null))?.line === '') why = 'address';
      const late = why !== 'address';   // which of its two lines: the one that opens the updates, or the one that opens the address
      const { raiseNotice, raiseNoticeAgain, clearNotice, updateHeldPeriod } = await import('./notice.ts');
      // short enough that the phone, which shows 80 letters, still says what happened to it
      const subject = String(b.subject || '').trim() || 'Your update', short = subject.length > 55 ? `${subject.slice(0, 54).trimEnd()}…` : subject;
      const words = { siteId: b.site_id, clientId: String(client), headline: `“${short}” ${HELD[why].head}`, body: HELD[why].body };
      await clearNotice(words.clientId, 'update_held', updateHeldPeriod(b.id, !late));   // held for the other reason before: one line, not two
      // only the write that returned the row says "just now", so only then is it told again; one whose answer was lost still tells, once
      if (back) told = await raiseNoticeAgain({ kind: 'update_held', period: updateHeldPeriod(b.id, late), ...words });
      else await raiseNotice({ kind: 'update_held', period: updateHeldPeriod(b.id, late), ...words });
    }
  } catch { /* not told: below */ }
  if (back && !told && why !== 'owner') await setBroadcast(b, { status: 'scheduled', scheduled_at: b.scheduled_at || new Date().toISOString() }, 'draft');
}

/** Builder item 738: run one claimed ("sending") update and leave it where someone can act on it.
 *  Sent: "sent", with the whole update's figures. More people than one run takes: back in the
 *  queue, due now, and the next run goes on. Over the day's cap: back in the queue. No mailing
 *  address: back to drafts, and the owner is told once (it was tried every 15 minutes for ever).
 *  Anything else: back in the queue. A final write that fails leaves it "sending", and the next
 *  run's look for old "sending" updates puts it back. Back in the queue it keeps the time its owner
 *  chose (builder item 925): "now" written over it let a 40-day-old one past the 12-hour rule. */
export async function runClaimedBroadcast(b: BroadcastRow, deps: DispatchDeps = {}): Promise<{ outcome: RunOutcome; sent: number; failed: number }> {
  const now = () => new Date().toISOString();
  try {
    const res = await dispatchBroadcast(b, { deadlineMs: Date.now() + SEND_RUN_MS, ...deps });
    if (res.more) { await setBroadcast(b, { status: 'scheduled', scheduled_at: b.scheduled_at || now(), ...res.so_far }); return { outcome: 'more', sent: res.sent, failed: res.failed }; }
    const done = await setBroadcast(b, { status: 'sent', sent_at: now(), recipient_count: res.recipients, sent_count: res.sent_total, skipped_count: res.skipped, failed_count: res.failed_total });
    if (!done) console.error(`[broadcast] ${b.id} went out but "sent" didn't save; the next run puts it right`);
    return { outcome: 'sent', sent: res.sent, failed: res.failed };
  } catch (e) {
    if (e instanceof NoMailingError && !e.unchecked) {
      await holdBroadcast(b, 'address');
      return { outcome: 'no_mailing', sent: 0, failed: 0 };
    }
    // S4: a capped update simply waits for a later run; a mailing address that couldn't be read is
    // asked again next time; anything else is tried again (the per-person guard prevents double-mail)
    await setBroadcast(b, { status: 'scheduled', scheduled_at: b.scheduled_at || now() });
    return { outcome: e instanceof DailyCapError ? 'capped' : e instanceof NoMailingError ? 'waiting_mailing' : 'failed', sent: 0, failed: 0 };
  }
}

/** Builder item 738: updates left "sending" by a run that was cut off (the host's time limit, a
 *  restart) go back in the queue, so the next run finishes them. Nothing looked for them: the owner
 *  couldn't send, cancel or edit it, and the people not reached never got it. Each keeps its own time
 *  (builder item 925); one with none is due now. */
export async function releaseStaleSending(nowMs = Date.now()): Promise<number> {
  const before = new Date(nowMs - STALE_SENDING_MS).toISOString();
  const at = new Date(nowMs).toISOString(), put = (which: string, body: Record<string, string>) => svc(`presence_broadcasts?status=eq.sending&updated_at=lt.${encodeURIComponent(before)}&scheduled_at=${which}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'scheduled', ...body, updated_at: at }) }).then((r) => (r.ok ? rows(r).length : 0), () => 0);
  return await put('is.null', { scheduled_at: at }) + await put('not.is.null', {});
}

/** "Send me a test" (bold redesign, Nov 2026): the draft to ONE address — the
 *  signed-in person's own; the route never takes an address from the request —
 *  through the ONE send point (suppression + one-click unsubscribe inherited),
 *  the subject marked [Test], the fill-ins as the preview shows them ("there").
 *  Nothing is claimed, counted or recorded: a test never touches the send-once
 *  guard, the daily cap, the open counter or the history. */
export async function sendBroadcastTest(b: BroadcastRow, to: string, deps: Pick<DispatchDeps, 'loadBrand' | 'sendFn' | 'extrasFn'> = {}): Promise<boolean> {
  const loadBrand = deps.loadBrand || loadEmailBrand;
  const send = deps.sendFn || sendEmail;
  const brand = await loadBrand(b.site_id);
  const extras = await (deps.extrasFn || loadUpdateExtras)(b.site_id, b.body).catch(() => ({ bookingUrl: '', images: {} }));
  const tokens: MergeTokens = { firstName: 'there', businessName: brand?.name || 'us', bookingUrl: extras.bookingUrl };
  return send(to, '[Test] ' + renderSubject(b.subject, tokens), buildEmailHtml(b.body, tokens, { images: extras.images, accent: brand?.accent }), brand, { siteId: b.site_id, asBusiness: true });
}

/** Atomically CLAIM a scheduled broadcast for dispatch: flip scheduled→sending and
 *  return the row ONLY to the caller that won the flip (so two ticks never both
 *  dispatch the same send). Only while its time has still passed (builder item 925): one its
 *  owner moved to Thursday while this run was sending another stays set for Thursday. */
export async function claimScheduledBroadcast(id: string): Promise<BroadcastRow | null> {
  const r = await svc(`presence_broadcasts?id=eq.${id}&status=eq.scheduled&scheduled_at=lte.${encodeURIComponent(new Date().toISOString())}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'sending', updated_at: new Date().toISOString() }),
  });
  return (r.ok && Array.isArray(r.json) && r.json[0]) ? r.json[0] as BroadcastRow : null;
}

// ── the cron sweep step (wired into /system/run) ─────────────────────────────
// Dispatches broadcasts the owner already EXPLICITLY scheduled and whose time has
// come. Send-once: the atomic claim + the per-recipient guard. Degrades to a clean
// no-op before 0098 is applied (the table read is not ok). failures>0 makes the
// tick page (sweepIssues), matching every other sweep.
export async function runScheduledBroadcasts(limit = 25, deps: DispatchDeps = {}): Promise<{ dispatched: number; sent: number; failures: number; released: number }> {
  // builder item 738: first, updates a cut-off run left "sending" go back in the queue
  const released = await releaseStaleSending();
  const nowIso = new Date().toISOString();
  const q = await svc(`presence_broadcasts?status=eq.scheduled&scheduled_at=lte.${encodeURIComponent(nowIso)}&select=id,site_id,subject,body,audience,status,scheduled_at&order=updated_at.asc&limit=${limit}`);   // builder item 905: scheduled_at too, or broadcastDue refuses every one (no update set for later ever went); 925: the one tried longest ago first, so a long list never holds up another studio's
  if (!q.ok) return { dispatched: 0, sent: 0, failures: 0, released };   // pre-0098 → clean no-op
  let dispatched = 0, sent = 0, failures = 0;
  const stopAt = Date.now() + SEND_RUN_MS;   // one run's time for all of them together
  for (const row of rows(q)) {
    if (Date.now() > stopAt) break;                      // the rest wait for the next run
    if (!broadcastDue(row, nowIso)) continue;           // pure guard (defends the SQL window)
    const claimed = await claimScheduledBroadcast(row.id);
    if (!claimed) continue;                              // another tick took it
    // builder item 925: a website that is off emails nobody; one that couldn't be asked about waits, with its own time
    const off = await siteOff(claimed.site_id);
    if (off === null) { await setBroadcast(claimed, { status: 'scheduled' }); continue; }
    if (off) { await holdBroadcast(claimed, off); continue; }
    if (broadcastTooLate(claimed, nowIso)) { await holdBroadcast(claimed, 'late'); continue; }   // builder item 905
    // S4: a capped update simply waits for a later tick; builder item 531: so does one waiting for
    // a mailing address (now back in drafts, its owner told). Neither is a failure that pages.
    const run = await runClaimedBroadcast(claimed, { deadlineMs: stopAt, ...deps });
    if (run.outcome === 'sent' || run.outcome === 'more') { dispatched++; sent += run.sent; failures += run.failed; }
    else if (run.outcome === 'failed') failures++;
  }
  return { dispatched, sent, failures, released };
}
