// ── Commercial V1 features — pure cores (Phase F) ────────────────────────────
// The tested logic behind the three Product-Review-approved commercial features:
//   FD-1 scheduled publish/expiry · FD-2 lead capture · FD-3 one-tap approve.
// Pure (no I/O except the token HMAC via Web Crypto). Reuses existing spines —
// no new architecture: scheduled runs fire the ONE publish pipeline; forms feed
// the CRM timeline; one-tap approve calls the existing decide logic via a signed
// stateless token.
import { signedWithAny } from '../../_shared/link_keys.ts';   // builder item 394: links signed before still open
import { dayWords, LONG_DAY } from './day_in.ts';   // builder item 735

// ── FD-1: scheduling ─────────────────────────────────────────────────────────
// G5 adds 'offline' — the "unpublish at" leg of a publish window: at the
// scheduled time the site is taken offline (holding page over live; G10's
// takeSiteOffline), through the SAME table and cron as publish/revert.
export type ScheduleKind = 'publish' | 'revert' | 'offline';   // publish a captured draft · revert to a prior version (expiry) · take offline (unpublish)
export function isScheduleKind(x: unknown): x is ScheduleKind { return x === 'publish' || x === 'revert' || x === 'offline'; }

/** A scheduled action is due when its time has arrived (and it's still pending). */
export function isDue(scheduledFor: string, nowIso: string): boolean {
  const t = Date.parse(scheduledFor), now = Date.parse(nowIso);
  return isFinite(t) && isFinite(now) && t <= now;
}

/** Validate a requested schedule time: must parse and be in the future (with a
 *  small grace so "in 1 minute" works). Returns a normalized ISO or an error. */
export function validateScheduleTime(input: unknown, nowIso: string): { ok: true; iso: string } | { ok: false; error: string } {
  const t = Date.parse(String(input ?? ''));
  if (!isFinite(t)) return { ok: false, error: 'bad_time' };
  const now = Date.parse(nowIso);
  if (t < now - 60_000) return { ok: false, error: 'past' };            // >1 min in the past
  if (t > now + 400 * 86400_000) return { ok: false, error: 'too_far' }; // >~13 months out
  return { ok: true, iso: new Date(t).toISOString() };
}

// ── FD-2: form / lead capture ────────────────────────────────────────────────
export type FormKind = 'contact' | 'quote' | 'booking';
export function isFormKind(x: unknown): x is FormKind { return x === 'contact' || x === 'quote' || x === 'booking'; }

export interface CleanSubmission { form_kind: FormKind; name: string; email: string; phone: string; message: string; fields: Record<string, string>; source_page: string; }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (s: unknown, n: number): string => {
  let o = ""; for (const ch of String(s ?? "")) { const c = ch.codePointAt(0)!; o += (c < 0x20 || c === 0x7f) ? " " : ch; }
  return o.trim().slice(0, n);
};

/** Phase V FD-N1: map a plain HTML form post (urlencoded/multipart) to the JSON
 *  submission shape. The published template posts `name`/`contact`/`message` —
 *  `contact` becomes email when it looks like one, else phone. Pure. */
export function formParamsToSubmission(get: (k: string) => string | null): any {
  const contact = String(get('contact') ?? '').trim();
  const looksEmail = EMAIL_RE.test(contact);
  return {
    form_kind: get('form_kind') ?? 'contact',
    name: get('name') ?? '',
    email: looksEmail ? contact : (get('email') ?? ''),
    phone: !looksEmail && contact ? contact : (get('phone') ?? ''),
    message: get('message') ?? '',
    source_page: get('source_page') ?? '',
    _hp: get('_hp') ?? '',
  };
}

/** Validate + sanitize a public form submission. Honeypot (`_hp`) marks spam
 *  without rejecting (so bots think they succeeded). Caps every field. */
export function validateSubmission(body: any): { ok: true; sub: CleanSubmission; spam: boolean } | { ok: false; error: string } {
  const form_kind: FormKind = isFormKind(body?.form_kind) ? body.form_kind : 'contact';
  const name = clip(body?.name, 120);
  // item 110 (K1): kept lower-cased, as every contact is — a Jane@Example.com enquiry made a
  // contact no later add, import, booking or "→ Deal" for jane@example.com could find
  const email = clip(body?.email, 200).toLowerCase();
  const phone = clip(body?.phone, 40);
  const message = clip(body?.message, 4000);
  const source_page = clip(body?.source_page, 300);
  if (!email && !phone) return { ok: false, error: 'need_contact' };      // must be reachable somehow
  if (email && !EMAIL_RE.test(email)) return { ok: false, error: 'bad_email' };
  if (!message && form_kind === 'contact') return { ok: false, error: 'empty' };
  // extra declared fields (bounded)
  const fields: Record<string, string> = {};
  if (body?.fields && typeof body.fields === 'object') {
    let n = 0;
    for (const [k, v] of Object.entries(body.fields)) { if (n++ >= 20) break; fields[clip(k, 60)] = clip(v, 500); }
  }
  const spam = !!clip(body?._hp, 100);   // honeypot filled → spam
  return { ok: true, sub: { form_kind, name, email, phone, message, fields, source_page }, spam };
}

// ── Phase CRM (FD-CRM1): the un-replied lead follow-up nudge ──────────────────
// A lead emails the owner once on arrival. One still 'new' (and not spam) gets a calm nudge once it is a day old and one
// last one three days later (sales item 443), while it is under a week old; older ones are left to the weekly digest,
// they would only annoy. A reply marks a lead 'read', so 'new' is an honest "not yet dealt with". Pure: the runner in
// commerce/lifecycle.ts raises the notice.
export function leadFollowupDue(lead: { status?: string; spam?: boolean; created_at?: string }, nowIso: string): boolean {
  if (lead?.status !== 'new' || lead?.spam) return false;
  const t = Date.parse(String(lead?.created_at ?? '')), now = Date.parse(nowIso);
  if (!isFinite(t) || !isFinite(now)) return false;
  const ageMs = now - t;
  return ageMs >= 24 * 3600_000 && ageMs <= 7 * 86400_000;
}

/** Sales item 443: the reminder due now: 1 once the message is a day old, 2 (the last) three days after the first, null
 *  for none. Never by the calendar's week, which turned for every message at once: one could get both within hours.
 *  `toldAt`: when its reminders went so far; one whose time can't be read still counts as sent. Pure. */
const SECOND_REMINDER_AFTER_MS = 3 * 86400_000;
export function leadFollowupStep(lead: { status?: string; spam?: boolean; created_at?: string }, toldAt: readonly unknown[], nowIso: string): 1 | 2 | null {
  if (!leadFollowupDue(lead, nowIso)) return null;
  if (!toldAt.length) return 1;
  return toldAt.length === 1 && Date.parse(nowIso) - Date.parse(String(toldAt[0])) >= SECOND_REMINDER_AFTER_MS ? 2 : null;
}

/** How long a message has waited, as its reminder says it: "about a day ago", "about 4 days ago". Pure. */
export function leadFollowupAgo(createdAt: string, nowIso: string): string {
  const days = Math.floor((Date.parse(nowIso) - Date.parse(createdAt)) / 86400_000);
  return days >= 2 ? `about ${days} days ago` : 'about a day ago';
}

/** Calm, reply-oriented copy for the follow-up nudge — no pressure, no sales
 *  language, just "someone's waiting, a quick reply keeps them warm." The second
 *  one (`again`) says it is still waiting. The body is kept with the notice and read
 *  for days after, so it names no day; the email says how long it has been. Pure. */
export function leadFollowupCopy(form_kind: string, who: string, again = false): { headline: string; body: string; subject: string } {
  const label = form_kind === 'quote' ? 'A quote request' : form_kind === 'booking' ? 'A booking request' : 'A message';
  const name = (who || '').trim() || 'Someone', still = again ? 'is still' : 'is';
  return {
    headline: `${label} ${still} waiting for a reply`,
    // sales item 245: the owner may have phoned them; the Inbox only knows what was marked there
    body: `${name} reached out through your website and isn’t marked as answered in your Inbox yet. Called them, or answered another way? Press I’ve dealt with it on the enquiry.`,
    subject: `${label} ${still} waiting for your reply`,
  };
}

/** PP-1: the follow-up nudge must represent reality. Acting on a lead — reply
 *  (auto-marks read), mark read, or archive — resolves it; a still-'new' lead
 *  does not. Pure. */
export function leadFollowupResolvesOn(status: string): boolean {
  // Phase 4 (triage): replied and not-a-fit resolve the nudge too — only `new` waits
  return status === 'read' || status === 'replied' || status === 'archived' || status === 'not_a_fit';
}

/** PP-1: the exact notices-rail key for a lead's follow-up nudge. Because the
 *  period embeds the lead id, resolving one lead can never touch another's
 *  notice (or a notice of any other kind). Pure. */
export function leadFollowupNoticeKey(leadId: string): { kind: string; period: string } {
  return { kind: 'lead_followup', period: `lead:${leadId}` };
}
/** The inverse: the lead id a lead_followup notice's period names, or null for
 *  anything else (a weekly bucket, a blank, another kind's period). Pure. The
 *  notice's href deep-links that row (Oct 2026 audit, gap 2). Its reminders' keys end in a
 *  day or, before sales item 443, a week (lead:<id>:2026-12-22, lead:<id>:w2972), and in
 *  `:again` while its email is still to go (sales item 532). */
export function leadIdOfNoticePeriod(period: string | null | undefined): string | null {
  const m = /^lead:([A-Za-z0-9_-]+)(?::(?:w\d+|\d{4}-\d{2}-\d{2}(?::again)?))?$/.exec(String(period || ''));
  return m ? m[1] : null;
}

// ── PP-2 / CP-3.1: the annual renewal heads-up ───────────────────────────────
// Never surprise a customer with a yearly charge. For ANNUAL terms not already
// set to cancel, a calm reminder goes out ~30 days and again ~7 days before the
// renewal date. Informational, not sales. Pure decision; the runner sends it.
export interface RenewalView { term?: string | null; current_period_end?: string | null; cancel_at_period_end?: boolean; }
export function renewalReminderWindow(e: RenewalView, nowIso: string): 7 | 30 | null {
  if (e?.term !== 'annual' || e?.cancel_at_period_end || !e?.current_period_end) return null;
  const end = Date.parse(String(e.current_period_end)), now = Date.parse(nowIso);
  if (!isFinite(end) || !isFinite(now)) return null;
  const days = Math.floor((end - now) / 86400_000);
  if (days < 0) return null;
  if (days <= 7) return 7;
  if (days <= 30) return 30;
  return null;
}

/** The send-once key for a renewal reminder: one per renewal cycle per window,
 *  so the 30-day and 7-day notes each fire exactly once. Pure. */
export function renewalNoticePeriod(currentPeriodEndIso: string, window: 7 | 30): string {
  return `${String(currentPeriodEndIso).slice(0, 10)}:${window}`;
}

/** Calm, informational renewal copy — renewal date, plan, what they've built,
 *  and a link to manage the plan. No urgency, no upsell. The day is theirs, on the
 *  clock in `tz` (Pacific without one). Pure. */
export function renewalReminderCopy(planName: string, renewalDateIso: string, window: 7 | 30, publishedUpdates: number, tz?: string | null): { headline: string; body: string; subject: string } {
  const when = dayWords(renewalDateIso, tz, LONG_DAY);
  const lead = window === 7 ? `Your ${planName} plan renews on ${when}` : `A heads-up: your ${planName} plan renews ${when}`;
  const built = publishedUpdates > 0
    ? ` Over the past year your website published ${publishedUpdates} update${publishedUpdates === 1 ? '' : 's'} and stayed correct and cared-for the whole way.`
    : ' Your website has stayed correct and cared-for all year.';
  return {
    headline: lead,
    body: `${lead}, continuing your annual plan.${built} Nothing is needed from you — it renews automatically. If you'd like to review or change your plan, you can do that any time.`,
    subject: lead,
  };
}

// ── FD-3: one-tap approve — stateless signed token ───────────────────────────
// HMAC-SHA256 over the payload with a server secret; base64url; carries an expiry.
// No table: verification is pure crypto. The token authorizes exactly ONE decision
// on ONE plan; the decision itself still runs through the existing approval spine.
export interface ApprovalTokenPayload { site_id: string; kind: 'infrastructure' | 'connected'; plan_id: string; exp: number; }

function b64url(bytes: Uint8Array): string {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlToBytes(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(t); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function hmac(data: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function signApprovalToken(p: ApprovalTokenPayload, secret: string): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(p)));
  const sig = b64url(await hmac(body, secret));
  return `${body}.${sig}`;
}

export async function verifyApprovalToken(token: string, secret: string, nowSec: number): Promise<{ ok: true; payload: ApprovalTokenPayload } | { ok: false; error: string }> {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { ok: false, error: 'malformed' };
  const [body, sig] = parts;
  // builder item 752 (review Dec 13, L05 #15a): a broken signature is "malformed", not a thrown error
  let got: Uint8Array; try { got = b64urlToBytes(sig); } catch { return { ok: false, error: 'malformed' }; }
  if (!(await signedWithAny('approval', secret, async (k) => timingSafeEqual(got, await hmac(body, k))))) return { ok: false, error: 'bad_signature' };   // item 394
  let payload: ApprovalTokenPayload;
  try { payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))); } catch { return { ok: false, error: 'malformed' }; }
  if (!payload || typeof payload.exp !== 'number' || payload.exp < nowSec) return { ok: false, error: 'expired' };
  if (!payload.site_id || !payload.plan_id || (payload.kind !== 'infrastructure' && payload.kind !== 'connected')) return { ok: false, error: 'malformed' };
  return { ok: true, payload };
}

// ── "Acknowledge new enquiries within a minute" (benchmark 2026-10, item 6) ───
// The ONE sentence the automatic reply sends. settings.html shows it verbatim
// (the preview under the switch), tests/presence/money_signature_test.mjs pins
// the two copies against each other. Pure.
// Builder item 474: it promises no time (it said "within one business day" on a site that says "within the
// hour"); an owner who wants to name one writes it in their own words.
export const ENQUIRY_ACK_SENTENCE = 'Thanks for getting in touch — we’ve got your message, and we’ll get back to you as soon as we can.';
// Sales item 87 (file 07 finding 14): the owner can say it in their own words
// (presence_settings.auto_ack_message, 0175); blank keeps this sentence. Their words
// open with "Hi Sam," on a line of its own rather than being spliced into a sentence.
export function enquiryAckCopy(opts: { name?: unknown; studio?: unknown; words?: unknown }): { subject: string; sentence: string; footer: string } {
  const studio = String(opts.studio || '').trim();
  const first = String(opts.name || '').trim().split(/\s+/)[0] || '';
  const words = String(opts.words ?? '').trim();
  return {
    subject: studio ? `We got your message — ${studio}` : 'We got your message',
    sentence: words ? (first ? `Hi ${first},\n\n${words}` : words)
      : first ? `Hi ${first} — ${ENQUIRY_ACK_SENTENCE.charAt(0).toLowerCase()}${ENQUIRY_ACK_SENTENCE.slice(1)}` : ENQUIRY_ACK_SENTENCE,
    footer: 'This is an automatic acknowledgement; a person will follow up.',
  };
}
