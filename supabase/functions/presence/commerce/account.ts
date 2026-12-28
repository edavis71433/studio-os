// ── L1 · Account creation — service role ────────────────────────────────────
// Creates the auth.users → contacts(auth_user_id) → clients chain that the
// whole ownership model resolves through (my_client_ids()). Every step rolls
// back the one before it on failure, so a half-made account never lingers
// (the lead_convert pattern). Idempotency for the SIGNUP as a whole lives one
// level up (presence_signups) — this module just builds the chain, once.

import { noteEmailQuota } from '../lib/usage_meters.ts';   // builder item 551
import { ReadFailed, svc } from '../lib/db.ts';
import { TENANT_ID } from '../../_shared/auth.ts';
import { brandEmailShell, emailFooterText, EMAIL_BRAND_DEFAULT, type EmailBrand, type EmailShellOpts } from '../lib/email_brand.ts';
import { scopeOf } from '../../_shared/email_scope.ts';
import { countEmailSent } from '../../_shared/email_count.ts';
import { senderKind, sendingAddressFor } from '../lib/sender.ts';
import type { OutboxAbout } from '../lib/email_outbox.ts';   // sales item 237: type only, nothing loads

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const RESEND_KEY = Deno.env.get('RESEND_KEY') || '';
// Resend's address, unless a scratch run points it at a stand-in (scripts/isolation-scratch.sh).
// The free tools read the same name (_shared/tools/email.ts).
const RESEND_URL = Deno.env.get('RESEND_API_URL') || 'https://api.resend.com/emails';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') || 'Davis Digital Studio <eric@davisdigitalstudio.com>';

const authHeaders = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' };

// Final pass (Nov 8, S1): the old pattern let commas, brackets and quotes
// through, and findClientByEmail puts the address inside a PostgREST either/or
// filter, so "x@y.co,id.not.is.null" matched the first account on the platform.
// A real address never needs those characters; the domain is plain labels.
export function validEmail(email: string): boolean {
  if (typeof email !== 'string' || email.length > 254) return false;
  return /^[^\s@,()"\\;:<>[\]]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i.test(email);
}

/** A value made safe inside a PostgREST either/or (or=/and=) or in.() list:
 *  double-quoted, with backslashes and quotes escaped, then URL-encoded. */
export function pgrstQuoted(v: string): string {
  return encodeURIComponent('"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"');
}
export function passwordProblem(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < 8) return 'Please choose a password with at least 8 characters.';
  if (pw.length > 200) return 'That password is too long.';
  return null;
}

// Does an account already exist for this email? (their own client record)
export async function findClientByEmail(email: string): Promise<{ id: string; name: string } | null> {
  const want = String(email || '').trim().toLowerCase();
  if (!validEmail(want)) return null;
  const e = pgrstQuoted(want);
  const r = await svc(`clients?or=(email.eq.${e},contact_email.eq.${e})&deleted_at=is.null&select=id,name,email,contact_email&limit=5`);
  if (!r.ok || !Array.isArray(r.json)) throw new ReadFailed('whether they have an account', r.status);   // sales item 471: never "nobody", which made them a second record
  // exact recheck in memory — a filter that ever over-matches can never hand back someone else
  const hit = (r.json as any[]).find((c) => String(c.email || '').toLowerCase() === want || String(c.contact_email || '').toLowerCase() === want);
  return hit ? { id: String(hit.id), name: String(hit.name || '') } : null;
}

// Create the auth user. email_confirm:true so sign-in works immediately
// regardless of the project's dashboard confirmation setting (email
// verification is handled separately + non-blockingly, see verify token).
export async function createAuthUser(email: string, password: string): Promise<{ id: string } | { error: string }> {
  try {
    const r = await fetch(`${SB_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = String(j?.msg || j?.error_description || j?.error || '').toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || r.status === 422) return { error: 'account_exists' };
      return { error: 'auth_create_failed' };
    }
    if (!j?.id) return { error: 'auth_create_failed' };
    return { id: String(j.id) };
  } catch { return { error: 'auth_create_failed' }; }
}

export async function deleteAuthUser(id: string): Promise<void> {
  try { await fetch(`${SB_URL}/auth/v1/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders }); } catch { /* best-effort rollback */ }
}

// P2-C: a real, signed set-password link for a customer the STUDIO created (they
// never chose a password). Uses the admin generate_link (recovery) so the link is
// GoTrue-signed and lands on set-password.html; we email it ourselves (branded,
// via Resend) rather than relying on the project's auth-email config. Returns the
// action_link or null (caller degrades to a plain welcome).
export async function generateSetPasswordLink(email: string, redirectTo: string): Promise<string | null> {
  try {
    const r = await fetch(`${SB_URL}/auth/v1/admin/generate_link`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ type: 'recovery', email, redirect_to: redirectTo }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) return null;
    return (j?.action_link || j?.properties?.action_link || null) as string | null;
  } catch { return null; }
}

// Create contacts + clients for a freshly-created auth user. Rolls the contact
// back if the client insert fails; the caller rolls back the auth user if this
// returns an error. Returns the ids on success.
export async function createContactAndClient(
  uid: string, email: string, businessName: string,
): Promise<{ contactId: string; clientId: string } | { error: string }> {
  const name = (businessName || email.split('@')[0] || 'New business').slice(0, 120);
  const contactIns = await svc('contacts', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ name, email, auth_user_id: uid, stage: 'active', tenant_id: TENANT_ID }),
  });
  const contactId = contactIns.json?.[0]?.id;
  if (!contactIns.ok || !contactId) return { error: 'contact_create_failed' };

  const clientIns = await svc('clients', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ name, email, contact_email: email, contact_id: contactId, tenant_id: TENANT_ID, status: 'active' }),
  });
  const clientId = clientIns.json?.[0]?.id;
  if (!clientIns.ok || !clientId) {
    await svc(`contacts?id=eq.${contactId}`, { method: 'DELETE' }); // roll back the contact
    return { error: 'client_create_failed' };
  }
  return { contactId, clientId };
}

// Sales item 137: undo a customer account this request made, all of it: the client, the old
// contacts row that ties the login to it (createContactAndClient's), then the login. Deleting the
// login alone left that row behind for good: contacts.auth_user_id is ON DELETE SET NULL, so it
// only lost its link. The contacts row goes after the client (which points at it) and before the
// login (while it can still be found by it). Best-effort like every rollback, and only ever
// called for what this request created, so a reused customer is never touched. Round eight (Dec 13
// review, 23 #2): it says whether the client and contact rows went; one that didn't is noted where
// Health shows it (lib/undo_left.ts), never swallowed.
export async function undoCustomerAccount(clientId: string, authId: string | null): Promise<boolean> {
  const { undoDelete } = await import('../lib/undo_left.ts');
  let cleared = await undoDelete(`clients?id=eq.${clientId}`, 'a new customer account');
  if (!authId) return cleared;
  cleared = await undoDelete(`contacts?auth_user_id=eq.${authId}`, 'a new customer account’s contact row') && cleared;
  await deleteAuthUser(authId);
  return cleared;
}

// Builder list item 135: a client made with no owner (a studio's "+ New site")
// gets its owner's login later, the same chain createContactAndClient builds:
// auth.users → contacts(auth_user_id) → clients.contact_id, plus the email on
// the client row. Only while the client has no owner, and only for an email
// nobody signs in with yet: an existing account is never attached to someone
// else's site (final pass S1: asked, never taken). Undoes what it made when a
// later step fails.
export type AttachOwnerError = 'account_exists' | 'has_owner' | 'auth_failed' | 'contact_failed';
export async function attachOwnerLogin(clientId: string, email: string, name: string): Promise<{ ok: true; contactId: string } | { ok: false; error: AttachOwnerError }> {
  const want = String(email || '').trim().toLowerCase();
  if (!validEmail(want)) return { ok: false, error: 'auth_failed' };
  const theirs = await findClientByEmail(want).catch(() => undefined);
  if (theirs === undefined) return { ok: false, error: 'auth_failed' };   // not read isn't "nobody" (sales item 471)
  if (theirs) return { ok: false, error: 'account_exists' };
  const auth = await createAuthUser(want, crypto.randomUUID() + 'Aa1!');
  if (!('id' in auth)) return { ok: false, error: auth.error === 'account_exists' ? 'account_exists' : 'auth_failed' };
  const contactIns = await svc('contacts', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ name: (String(name || '').trim() || want.split('@')[0]).slice(0, 120), email: want, auth_user_id: auth.id, stage: 'active', tenant_id: TENANT_ID }),
  });
  const contactId = contactIns.json?.[0]?.id;
  if (!contactIns.ok || !contactId) { await deleteAuthUser(auth.id); return { ok: false, error: 'contact_failed' }; }
  // still ownerless at the moment of writing, so two invitations at once can't both land
  const w = await svc(`clients?id=eq.${clientId}&email=is.null&contact_id=is.null&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ email: want, contact_email: want, contact_id: contactId }),
  });
  if (!w.ok || !Array.isArray(w.json) || !w.json.length) {
    await svc(`contacts?id=eq.${contactId}`, { method: 'DELETE' }).catch(() => {});
    await deleteAuthUser(auth.id);
    // 409: another client took this email meanwhile (clients_email_key)
    return { ok: false, error: w.status === 409 ? 'account_exists' : w.ok ? 'has_owner' : 'contact_failed' };
  }
  return { ok: true, contactId: String(contactId) };
}

// A recovery/verify email link the customer can click. Uses Supabase's own
// recover endpoint so the link is a real, signed one that lands on
// set-password.html (the existing flow) — used here as "confirm it's you".
const RESEND_INBOUND_DOMAIN = Deno.env.get('RESEND_INBOUND_DOMAIN') || '';
const PLATFORM_REPLY_TO = Deno.env.get('PLATFORM_REPLY_TO') || 'eric@davisdigitalstudio.com';

// ROADMAP item 72: one plain address — no display name, no list, no spaces.
const PLAIN_ADDRESS = /^[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[^\s@<>()[\]",;:]+$/;
/** The Reply-To a send carries. opts.replyTo wins: mail a site sends its OWN
 *  customers (a booking confirmation, a reminder, a review request) passes the
 *  business owner's email (lib/service_bridge.ts ownerReplyTo), so a salon's
 *  customer who hits Reply reaches the salon, not the platform. It counts only
 *  when it is one plain address and not one of the inbound domain's own: a
 *  badly filled-in identity card must never make Resend refuse a booking
 *  confirmation, and an inbound address is only ever reached through siteId,
 *  which names the site the reply belongs to. Otherwise the rule is the one
 *  this send always had: the site's inbound address for site conversation mail
 *  (opts.siteId), else the platform's human reply-to. Pure; exported for
 *  tests/presence/owner_reply_to_test.mjs. */
export function replyToFor(opts?: { siteId?: string; replyTo?: string }): string {
  const own = String(opts?.replyTo || '').trim();
  const inbound = RESEND_INBOUND_DOMAIN && own.toLowerCase().endsWith(`@${RESEND_INBOUND_DOMAIN.toLowerCase()}`);
  if (own.length <= 254 && PLAIN_ADDRESS.test(own) && !inbound) return own;
  return (opts?.siteId && RESEND_INBOUND_DOMAIN) ? `${opts.siteId}@${RESEND_INBOUND_DOMAIN}` : PLATFORM_REPLY_TO;
}

/** Builder item 533: the Reply-To a send carries, when it may need a read. A business's mail
 *  (`businessSiteId`: the site of the business it is in the name of) never answers to the
 *  platform's mailbox: where replyToFor would fall back to it (no reply address given, no reply
 *  domain set up for the Inbox), the business's own address takes its place (lib/service_bridge.ts
 *  ownerReplyTo: its Business details email, else its owner's), so a salon's customer who hits
 *  Reply reaches the salon. Everything else is replyToFor's rule, unchanged. Never throws. */
export async function replyToForSend(opts?: { siteId?: string; replyTo?: string }, businessSiteId?: string | null): Promise<string> {
  const base = replyToFor(opts);
  if (!businessSiteId || base !== PLATFORM_REPLY_TO) return base;
  try {
    const { ownerReplyTo } = await import('../lib/service_bridge.ts');
    const own = await ownerReplyTo(businessSiteId);
    return own ? replyToFor({ ...opts, replyTo: own }) : base;
  } catch { return base; }
}

// ── the text/plain alternative ───────────────────────────────────────────────
// A plain-text part improves deliverability (spam-scoring) and serves text-only
// clients — but only if it READS. Derived from the body HTML, and the structure
// that carries the meaning has to survive the tag strip:
//
//   • cell ends (</td>, </th>) become a real SEPARATOR. Without this every
//     table-based email in this codebase (booking, review, the operator
//     notifications) renders "ProjectWebsite refresh" — the label welded to its
//     value — because the two <td>s are adjacent text once the tags are gone.
//   • block ends (</tr>, </p>, </div>, </li>, </h1-6>, </blockquote>, list and
//     table ends) become a LINE BREAK, so a row is a row and a bullet is a line.
//   • <br>, <br/> and <br /> all break (the old pattern matched only the bare
//     form, so a self-closed <br/> silently glued two lines together).
//
// A row-final separator is dropped rather than left dangling, so "A: B" — not
// "A: B: ". SENTINEL is a control character that cannot occur in email copy, so
// it can't collide with the text it is separating. Exported because the exact
// output is pinned by tests/presence/operational_mail_test.mjs.
//
// "cannot occur in email copy" was a claim about INPUT, not a property of this
// function — so it is now ENFORCED rather than assumed: any SENTINEL already in
// the source is stripped on entry, BEFORE any tag becomes one. Without that, a
// \x01 riding in on a subject line, a filename, a client's message excerpt or a
// pasted-in body survived the tag strip and was rewritten into ": " by the
// between-cells pass — `alpha\x01beta` came out `alpha: beta`, a label/value
// split invented out of nothing. No email body in this codebase can reach it
// today (every one is studio-authored HTML); the guard is here because the next
// caller will interpolate something it did not write, and an invariant a
// function depends on should be one the function establishes, not one it hopes
// its callers keep.
const SENTINEL = '';
export function htmlToPlainText(html: string | null | undefined): string {
  return String(html ?? '')
    .replace(new RegExp(SENTINEL, 'g'), '')                 // the separator is OURS — never the caller's
    // builder item 344: a link keeps its address in the plain-text copy ("Read and reply: https://…"),
    // so a text-only reader can still get there; a link whose words are its address stays as is
    .replace(/<a\b[^>]*\bhref=(["'])(https?:\/\/[^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href, text) => { const t = String(text).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); const u = String(href).replace(/&amp;/g, '&'); return !t || t === u ? u : `${t.replace(/\s*→\s*$/, '')}: ${u}`; })
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(td|th)\s*>/gi, SENTINEL)
    .replace(/<\s*\/\s*(p|div|tr|li|ul|ol|h[1-6]|blockquote|table|thead|tbody|section|article)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    // tighten the horizontal whitespace the source HTML's own indentation leaves
    // around a separator, so the row-final test below sees the newline it needs
    .replace(new RegExp(`[^\\S\\r\\n]*${SENTINEL}[^\\S\\r\\n]*`, 'g'), SENTINEL)
    .replace(new RegExp(`${SENTINEL}+(?=\\n|$)`, 'g'), '')   // last cell of a row → no dangling separator
    .replace(new RegExp(`${SENTINEL}+`, 'g'), ': ')          // between cells → label: value
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Bytes as base64, for an email attachment. Pure. */
export function base64Of(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The From a send carries (sales item 78). Mail a business sends to its own customers shows that
 *  business's name; the address stays the platform's sending address, so delivery (SPF, DKIM,
 *  DMARC) is unchanged. The name is cleaned for the header: no quotes, angle brackets, line
 *  breaks or "@" (a name must never read as an address), at most 70 characters. Pure; exported
 *  for tests/presence/email_sender_test.mjs. */
export function fromFor(base: string, name?: string | null): string {
  const b = String(base || '').trim();
  const addr = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(b)?.[1] || (PLAIN_ADDRESS.test(b) ? b : '');
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f@]/g, ' ').replace(/["\\<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70).trim();
  if (!addr || !clean) return b;
  return `"${clean}" <${addr}>`;
}

/** The name the platform's own mail goes out under (EMAIL_FROM's display name): who a page
 *  names when no studio is known (sales item 92). Pure on the environment. */
export function platformSenderName(): string {
  return /^\s*"?([^"<]+?)"?\s*</.exec(EMAIL_FROM)?.[1]?.trim() || 'Davis Digital Studio';
}

/** Sales item 304: the foot an email is wrapped with: its unsubscribe page on mail an unsubscribe
 *  stops, the business as the sender, and on such mail in a business's name its full mailing address
 *  (builder item 531). sendEmail wraps every send with it, and Preview & send (routes/broadcasts.ts)
 *  draws its picture with it, so the preview's foot is the one that lands in the inbox. */
export async function mailShellOpts(brand: EmailBrand | undefined, opts: { critical?: boolean; asBusiness?: boolean } | undefined, unsubscribePage: string): Promise<EmailShellOpts> {
  const optional = unsubscribable(opts);
  const asBusiness = !!(opts?.asBusiness && brand && brand.name !== EMAIL_BRAND_DEFAULT.name);
  const mailing = optional && asBusiness && brand?.siteId ? await (await import('../lib/mailing_address.ts')).mailingAddressOf(brand.siteId) : null;
  return { unsubscribeUrl: (optional && unsubscribePage) || null, asBusiness, mailing };
}

/** Can an unsubscribe stop this send? Sales items 74 and 75: mail that always arrives (critical:
 *  receipts, documents, sign-in links, a business's own alerts, payment reminders) carries no
 *  unsubscribe at all, neither the one-click header nor a link, because an unsubscribe would not
 *  stop it and a button that does nothing invites a spam report, which blocks every email to
 *  that person. Everything else carries both. Pure. */
export function unsubscribable(opts?: { critical?: boolean }): boolean {
  return !opts?.critical;
}

/** Builder item 532: whose unsubscribe list a send answers to. The business the email is in the
 *  name of (the site its brand was loaded for), else the site the send names (its replies' Inbox),
 *  else the platform's own mail. An unsubscribe from one business never stops another's. Pure. */
export function sendScope(brand?: EmailBrand | null, opts?: { siteId?: string }): string {
  return scopeOf(brand?.siteId || opts?.siteId);
}

/** What the sending service said: taken (ok), its status (0: no answer), and its words when not. */
export interface ResendAnswer { ok: boolean; status: number; said: string }
/** Builder item 393: a send gets an answer within this long, or counts as unanswered (an
 *  outbox email is then tried again with the same key; see lib/email_outbox.ts). */
export const RESEND_TIMEOUT_MS = 10_000;
/** The message as text, its keys in one fixed order at every depth. An outbox email is kept
 *  in a jsonb column, which stores keys in an order of its own, and the sending service
 *  answers a repeated key with its first answer only when the message is the same: written
 *  this way, a try from the outbox is the first try's message, character for character. Pure. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableJson(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}
/** Sales item 480: no connection to the sending service was ever made (it is down, or its name can't be found), so the message
 *  can't have gone. A connection that broke later may have carried it. The words are fetch's own. Pure. */
export const neverReached = (said: string): boolean => /client error \(Connect\)|error trying to connect/.test(said);
/** The one call to the sending service. `idempotencyKey` (an outbox row's) makes a repeat of
 *  the same message a no-op there, so a lost answer can never make a second copy. */
export async function postToResend(payload: Record<string, unknown>, idempotencyKey?: string): Promise<ResendAnswer> {
  try {
    const r = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: stableJson(payload),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const text = await r.text().catch(() => '');
    noteEmailQuota(r.headers);   // builder item 551: the email service's own count for the month, for Health
    return { ok: r.ok, status: r.status, said: r.ok ? '' : text.replace(/\s+/g, ' ').slice(0, 300) };
  } catch (e) {
    const err = e as Error;
    return { ok: false, status: 0, said: err?.name === 'TimeoutError' ? `no answer in ${RESEND_TIMEOUT_MS / 1000} seconds` : String(err?.message || e).slice(0, 300) };
  }
}

/** `keep` (builder item 393): a money, sign-in or agreement email goes through the outbox
 *  (lib/email_outbox.ts): written before the send, tried again every 15 minutes for a day
 *  when the sending service fails, never twice. For a kept email `true` means taken, or
 *  waiting to be tried again; `false` means refused for good (or suppressed, as always). */
export type EmailKeep = 'money' | 'sign_in' | 'agreement' | 'proposal';   // sales item 297
/** Sales item 350 (review L02 #19f): what became of a send, for a caller whose words depend on it. `true`
 *  from a kept email means taken OR waiting to be tried again; `state` tells them apart: 'sent' (the sending
 *  service took it), 'queued' (kept, tried again every 15 minutes for a day), 'refused' (it didn't go). */
export type SendResult = { state?: 'sent' | 'queued' | 'refused'; why?: 'suppressed' | 'no_answer' | 'service'; status?: number; said?: string; before?: string };   // why: PR 712 review M3, for a refused one; status and said: the service's own answer (builder item 697); before: a `once` email another run wrote then (sales item 423)
export async function sendEmail(to: string, subject: string, html: string, brand?: EmailBrand, opts?: { critical?: boolean; asBusiness?: boolean; siteId?: string; replyTo?: string; headers?: Record<string, string>; attachments?: Array<{ filename: string; content: Uint8Array }>; keep?: EmailKeep; about?: OutboxAbout | null; once?: string; result?: SendResult; key?: string }): Promise<boolean> {
  const said = (ok: boolean): boolean => { if (opts?.result && !opts.result.state) opts.result.state = ok ? 'sent' : 'refused'; return ok; };
  if (!RESEND_KEY) { console.warn('[commerce] RESEND_KEY unset — skipping email'); return said(false); }
  try {
    // Sales item 532: what a closed account has for an address (commerce/deletion.ts) is nobody's
    if (/@deleted\.invalid$/i.test(String(to).trim())) { if (opts?.result) opts.result.why = 'suppressed'; return said(false); }
    // Honor the suppression list at the ONE send point. critical:true =
    // transactional mail (receipts, security, deletion confirmations) — it
    // survives an OPT-OUT (exactly what the unsubscribe page promises) but
    // NEVER a bounce/complaint (dead/hostile address; re-sending only burns
    // the domain). Recipients are MASKED in logs (edge logs are retained).
    const { maySend, maskEmail, unsubscribeUrl, unsubscribePageUrl } = await import('../routes/email_infra.ts');
    // Builder item 532: the business this mail is from has its own unsubscribe list
    const scope = sendScope(brand, opts);
    const gate = await maySend(to, { critical: opts?.critical, scope });
    if (!gate.ok) { console.warn(`[email] suppressed (${gate.reason}) — not sending to ${maskEmail(to)}`); if (opts?.result) opts.result.why = 'suppressed'; return said(false); }
    // Sales items 74 + 75: only mail an unsubscribe stops offers one (see unsubscribable)
    const optional = unsubscribable(opts);
    const unsubUrl = optional ? await unsubscribeUrl(to, scope) : '';
    const pageUrl = optional ? await unsubscribePageUrl(to, scope) : '';
    // Sales item 78: asBusiness = the brand's business is the sender (its name, its footer)
    const asBusiness = !!(opts?.asBusiness && brand && brand.name !== EMAIL_BRAND_DEFAULT.name);
    // Builder item 533: whose mail this is (the platform's, a studio's own, or a client business's),
    // the address it goes out from (a client's from the clients' sending address once that is set up
    // and verified, else the studio's), and a business's replies going to the business
    const businessSiteId = opts?.asBusiness && brand?.siteId ? brand.siteId : null;
    const kind = await senderKind(businessSiteId, !!businessSiteId);
    // builder item 373: the website the email went out for, when the caller says (its own, or the business it is sent as)
    const countSite = opts?.siteId || brand?.siteId || null;
    const studioAddress = PLAIN_ADDRESS.test(EMAIL_FROM.trim()) ? EMAIL_FROM.trim() : (/<([^<>\s]+@[^<>\s]+)>\s*$/.exec(EMAIL_FROM)?.[1] || '');
    const { address } = await sendingAddressFor(kind, studioAddress);
    const fromBase = address && address !== studioAddress ? `"${platformSenderName()}" <${address}>` : EMAIL_FROM;
    const replyTo = await replyToForSend(opts, businessSiteId);
    // Builder item 531: optional mail in a business's name ends with a full mailing address,
    // its own or its studio's (lib/mailing_address.ts), in the HTML and in the text part.
    // Sales item 304: worked out by mailShellOpts, which Preview & send draws its foot with too.
    const shellOpts = await mailShellOpts(brand, opts, pageUrl);
    // BR-1: every email flows through the ONE branded shell (Studio OS default, or
    // the customer's Brand Kit when the caller passes it). No second email engine.
    const wrapped = brandEmailShell(html, brand || EMAIL_BRAND_DEFAULT, shellOpts);
    // A plain-text alternative improves deliverability (spam-scoring) and serves
    // text-only clients — derived from the body HTML (see htmlToPlainText: cell
    // and block boundaries survive the tag strip, so a table still reads).
    const foot = optional ? emailFooterText(brand || EMAIL_BRAND_DEFAULT, shellOpts) : '';
    const text = htmlToPlainText(html) + (foot ? `\n\n${foot}` : '') + (pageUrl ? `\n\nUnsubscribe: ${pageUrl}` : '');
    const payload: Record<string, unknown> = {
      // List-Unsubscribe: RFC 8058 one-click HTTPS endpoint (what Gmail/Yahoo
      // bulk-sender rules actually honor) + mailto fallback, on mail an unsubscribe
      // stops. The POST lands on /unsubscribe which writes the ONE suppression store
      // this send checks.
      // R1 loop-closure: when the caller is SITE mail (a studio↔customer message,
      // ack, or bridge nudge) AND an inbound domain is configured, the reply-to is
      // that site's inbound address (<siteId>@<domain>) so a customer's REPLY lands
      // back on /email/inbound and onto their conversation. Platform mail
      // (scheduler, deletion, commerce, invites…) never passes siteId and keeps the
      // human platform reply-to. Item 72: opts.replyTo (the business owner's own
      // email) comes before both — see replyToFor. opts.headers are spread AFTER
      // the List-Unsubscribe headers (e.g. the inbound ack's Auto-Submitted:auto-replied).
      from: asBusiness ? fromFor(fromBase, brand?.name) : (kind === 'client' ? fromBase : EMAIL_FROM), to, subject, html: wrapped, text,
      reply_to: replyTo,
      // sales item 82: an invoice, receipt or signed agreement goes with its PDF (Resend takes base64)
      ...(opts?.attachments?.length ? { attachments: opts.attachments.map((a) => ({ filename: a.filename, content: base64Of(a.content) })) } : {}),
      headers: {
        ...(optional ? {
          'List-Unsubscribe': `<${unsubUrl}>, <mailto:support@davisdigitalstudio.com?subject=unsubscribe>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        } : {}),
        ...(opts?.headers || {}),
      },
    };
    // Builder item 393: money, sign-in and agreement mail is kept until the sending service takes it
    if (opts?.keep) {
      const { sendKept, OUTBOX_KINDS } = await import('../lib/email_outbox.ts');
      if (OUTBOX_KINDS.has(opts.keep)) {
        const kept = await sendKept(opts.keep, payload, { to, subject, siteId: opts.siteId || null, about: opts.about || null, once: opts.once, result: opts.result });   // sales item 237: what it says about an invoice; 350: and what became of it
        if (kept && !opts.result?.before) await countEmailSent(kind, countSite);   // item 533: taken, or waiting to be tried again; item 373: and the website's
        return said(kept);
      }
    }
    const r = await postToResend(payload, opts?.key);   // builder item 697: with a key of the caller's, a second try of the same email sends nothing more
    // Log failures (mirrors clever-api) so a Resend outage isn't invisible.
    if (!r.ok) console.error(`[email] Resend ${r.status || 'gave no answer'} to ${maskEmail(to)}: ${r.said}`);
    else await countEmailSent(kind, countSite);   // item 533: the month's count against the email plan; item 373: and the website's
    if (!r.ok && opts?.result) Object.assign(opts.result, { why: (r.status ? ![502, 504, 520, 522, 524].includes(r.status) : neverReached(r.said)) ? 'service' : 'no_answer', status: r.status, said: r.said });   // PR 712 review M3: no answer may still have gone. Sales item 210: these five are a gateway's words, for a service that didn't answer it
    return said(r.ok);
  } catch (e) { console.error(`[email] send threw: ${String((e as Error)?.message || e)}`); if (opts?.result) opts.result.why ||= 'no_answer'; return said(false); }
}
