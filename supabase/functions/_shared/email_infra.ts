// ── Shared email infrastructure core (pure-ish, both functions) ──────────────
// The suppression store (one list per business since item 532), unsubscribe tokens, and webhook signature verification
// used by EVERY Resend send site in presence AND clever-api. Lives in _shared/
// (like auth.ts/hmac.ts) so neither function reaches into the other's modules;
// the HTTP handlers stay in presence/routes/email_infra.ts. Self-contained REST
// access (same pattern as _shared/auth.ts) — no presence/lib imports.

import { linkKey, linkKeysAccepted, type LinkKind } from './link_keys.ts';
import { timingSafeEqual } from './hmac.ts';
import { SCOPE_ALL, SCOPE_PLATFORM, SITE_SCOPE_RE, scopeOf } from './email_scope.ts';
import { publicBase } from './public_base.ts';
export { SCOPE_ALL, SCOPE_PLATFORM, scopeOf, linkScope } from './email_scope.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const svcHeaders = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' };
/** Round eight, review 22 #4: each call to the store waits 10 seconds at most. */
const STORE_WAIT_MS = 10_000;

export const b64url = (b: ArrayBuffer | Uint8Array): string => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// Builder item 394: these were signed with the database's master key itself, so changing
// that key would break every unsubscribe link ever sent. Each now has its own key
// (_shared/link_keys.ts); a link signed the old way is still good while that key is the same.
async function hmacB64url(msg: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret) as unknown as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg) as unknown as BufferSource);
  return b64url(sig).slice(0, 32);
}
/** Is `token` the signature of `msg` with any key this kind of link may carry? */
async function signedAs(kind: LinkKind, msg: string, token: string): Promise<boolean> {
  if (!token) return false;
  for (const k of linkKeysAccepted(kind)) if (timingSafeEqual(token, await hmacB64url(msg, k))) return true;
  return false;
}

// ── Builder item 532: each business keeps its own unsubscribe list (_shared/email_scope.ts) ──
/** What a stored row's scope reads as: a row written before 0331 has none, and stopped everything. Pure. */
export const rowScope = (v: unknown): string => {
  const s = String(v ?? '').trim().toLowerCase();
  return s === SCOPE_PLATFORM || SITE_SCOPE_RE.test(s) ? s : SCOPE_ALL;
};

/** Token for a recipient's unsubscribe link (used in the List-Unsubscribe header). With a scope it
 *  signs the business too (item 532), so a link for one business can't be turned into another's;
 *  without one it is the old token, which links sent before item 532 still carry. */
export async function unsubscribeToken(email: string, scope?: string): Promise<string> {
  const e = email.trim().toLowerCase();
  return await hmacB64url(scope == null ? `unsub:${e}` : `unsub-scope:${scope}:${e}`, linkKey('email_unsubscribe'));
}
/** Is this a good unsubscribe token for this address (and this scope, when the link names one), with any key it may carry? */
export async function unsubscribeTokenOk(email: string, token: string, scope?: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  return await signedAs('email_unsubscribe', scope == null ? `unsub:${e}` : `unsub-scope:${scope}:${e}`, token);
}

/** Token for an update's open counter (presence lib/email_engagement.ts): ties the
 *  1×1 image in one emailed update to that send's row, with no address in the link. */
export async function openToken(sendId: string): Promise<string> {
  return await hmacB64url(`open:${sendId.trim().toLowerCase()}`, linkKey('email_open'));
}
/** Is this a good open-counter signature for this send? */
export async function openTokenOk(sendId: string, token: string): Promise<boolean> {
  return await signedAs('email_open', `open:${sendId.trim().toLowerCase()}`, token);
}

/** Token for a photo in an emailed update (presence lib/update_media.ts): the image
 *  link names the library photo and this signature, so the private library stays
 *  private and only a photo an update names can be fetched. */
export async function imageToken(mediaId: string): Promise<string> {
  return await hmacB64url(`img:${mediaId.trim().toLowerCase()}`, linkKey('email_image'));
}
/** Is this a good signature for this photo in an emailed update? */
export async function imageTokenOk(mediaId: string, token: string): Promise<boolean> {
  return await signedAs('email_image', `img:${mediaId.trim().toLowerCase()}`, token);
}

/** Sales item 203: token for file `n` of an email sent from a record (presence lib/record_files.ts).
 *  The photo key, with a message of its own, so neither kind of link can stand for the other. */
export async function fileToken(sentId: string, n: number): Promise<string> {
  return await hmacB64url(`file:${sentId.trim().toLowerCase()}:${n}`, linkKey('email_image'));
}
/** Is this a good signature for file `n` of this sent email? */
export async function fileTokenOk(sentId: string, n: number, token: string): Promise<boolean> {
  return await signedAs('email_image', `file:${sentId.trim().toLowerCase()}:${n}`, token);
}

/** The absolute one-click unsubscribe URL for a recipient: the List-Unsubscribe header's
 *  target, which mail clients POST to (RFC 8058). Not for a link a person clicks. `scope`
 *  (item 532): whose mail it stops, the business's site id or the platform's own. */
export async function unsubscribeUrl(email: string, scope: string = SCOPE_PLATFORM): Promise<string> {
  const base = publicBase();   // builder item 549: an unsubscribe link outlives the project's own address
  const e = email.trim().toLowerCase(), s = scopeOf(scope);
  return `${base}/functions/v1/presence/unsubscribe?e=${encodeURIComponent(e)}&t=${await unsubscribeToken(e, s)}&s=${s}`;
}

/** The unsubscribe link a person clicks, in an email's footer (sales item 75: every email an
 *  unsubscribe can stop carries it): the page on the app (unsubscribe.html). Supabase serves
 *  an HTML answer from the function's own address as plain text, so the function's link
 *  showed the page's code and its button couldn't be pressed; the page asks the function itself.
 *  Item 532: it names the business (`s`), and `studio` puts that business's name and colour on the page. */
export async function unsubscribePageUrl(email: string, scope: string = SCOPE_PLATFORM): Promise<string> {
  const app = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
  const e = email.trim().toLowerCase(), s = scopeOf(scope);
  return `${app}/unsubscribe.html?e=${encodeURIComponent(e)}&t=${await unsubscribeToken(e, s)}&s=${s}${s === SCOPE_PLATFORM ? '' : `&studio=${s}`}`;
}

// Builder item 1380: passing bounces (a full mailbox) are counted behind a row's source, ";soft:2@<when>#<the email's id>".
// The third in a row rests the address three days, and then email goes again by itself (the story: presence/lib/bounces.ts).
const REST_AFTER = 3, REST_MS = 3 * 86_400_000;
export const SOFT = /;soft:(\d{1,4})@([^;#]+)(?:#([\w-]*))?$/;
/** Behind the source of an address that bounced for good: it had unsubscribed from everyone, and since when. */
export const STAYS_OUT = /;was:opt_out@([^;#]+)$/;
/** The passing bounces counted on a row, or null. Pure. */
export function softOf(source: unknown): { n: number; at: string; email: string } | null {
  const m = SOFT.exec(String(source ?? ''));
  return m && Number.isFinite(Date.parse(m[2])) ? { n: Number(m[1]), at: m[2], email: m[3] || '' } : null;
}
/** Until when they rest the address, or null. Pure. */
export function restsUntil(soft: { n: number; at: string } | null, nowMs: number = Date.now()): string | null {
  const till = soft && soft.n >= REST_AFTER ? Date.parse(soft.at) + REST_MS : 0;
  return till > nowMs ? new Date(till).toISOString() : null;
}

export interface Suppression { reason: string; since: string | null; scope: string; until?: string }   // until: it rests only till then
/** Round eight, review L01 #10: a row that says yes to one business after an unsubscribe from
 *  everyone (migration 0556). It stops nothing; it lets that business's mail through the 'all'
 *  unsubscribe, and only that business's. */
export const OPT_IN = 'opt_in';
/** Of an address's rows, the one that decides for a send in `scope` (item 532): a bounce or a
 *  spam report on any row (the address is dead or said "spam", whoever sent it), else an
 *  unsubscribe for this scope or for everyone, unless they said yes to this business since an
 *  unsubscribe from everyone (OPT_IN). Null: nothing stops it. Pure. */
export function suppressionFor(rows: unknown, scope: string, nowMs: number = Date.now()): Suppression | null {
  const want = scope === SCOPE_ALL ? SCOPE_ALL : scopeOf(scope);
  const every = (Array.isArray(rows) ? rows : []).map((r: any) => ({ reason: String(r?.reason || 'opt_out'), since: r?.created_at ? String(r.created_at) : null, scope: rowScope(r?.scope) }));
  const soft = (Array.isArray(rows) ? rows : []).map((r: any) => softOf(r?.source));
  const list = every.filter((r, i) => !(soft[i] && r.reason === 'bounce'));   // a row that only counts stops nothing by itself
  const hard = list.find((r) => r.reason !== 'opt_out' && r.reason !== OPT_IN);
  if (hard) return hard;
  const resting = soft.find((x) => restsUntil(x, nowMs));
  if (resting) return { reason: 'bounce', since: resting.at, scope: SCOPE_ALL, until: restsUntil(resting, nowMs)! };
  if (want !== SCOPE_ALL && list.some((r) => r.reason === OPT_IN && r.scope === want)) return null;
  return list.find((r) => r.reason === 'opt_out' && (r.scope === SCOPE_ALL || r.scope === want)) || null;
}
/** Every row the store holds for an address. `*`, so a store from before 0331 (no scope column)
 *  still answers, and its rows read as stopping everything. Null on a store hiccup. */
export async function rowsOf(email: string): Promise<unknown[] | null> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/suppressed_emails?email=eq.${encodeURIComponent(email.trim().toLowerCase())}&select=*&limit=200`, { headers: svcHeaders, signal: AbortSignal.timeout(STORE_WAIT_MS) });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

/** Why is this address suppressed for mail in `scope` — 'opt_out' | 'bounce' | 'complaint' | null.
 *  Fail-open: a store hiccup must never block a receipt or a security email. */
export async function suppressionOf(email: string, scope: string = SCOPE_PLATFORM): Promise<string | null> {
  const rows = await rowsOf(email);
  return rows ? (suppressionFor(rows, scope)?.reason ?? null) : null;
}

/** Is this address suppressed at all (any reason) for mail in `scope`? */
export async function isSuppressed(email: string, scope: string = SCOPE_PLATFORM): Promise<boolean> {
  return (await suppressionOf(email, scope)) !== null;
}

/** Sales item 74: why and since when an address gets no email in `scope` — { reason, since, scope }
 *  or null. The unsubscribe page and a person's record say it in words. Null on a store hiccup. */
export async function suppressionDetail(email: string, scope: string = SCOPE_PLATFORM): Promise<Suppression | null> {
  const rows = await rowsOf(email);
  return rows ? suppressionFor(rows, scope) : null;
}

/** Add an address to the suppression store. Idempotent. An unsubscribe goes on the list of the
 *  scope it came from ('all' when the link named none); a bounce or a spam report always goes on
 *  everyone's, and replaces an unsubscribe there (it is the stronger fact). True when it saved. */
export async function suppress(email: string, reason: string, source: string, scope: string = SCOPE_ALL): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const hard = reason !== 'opt_out';
  const s = hard || scope === SCOPE_ALL ? SCOPE_ALL : scopeOf(scope);
  const write = (path: string, body: Record<string, unknown>, merge: boolean) => fetch(`${SB_URL}/rest/v1/${path}`, {
    method: 'POST', headers: { ...svcHeaders, Prefer: `resolution=${merge ? 'merge' : 'ignore'}-duplicates,return=minimal` }, body: JSON.stringify(body), signal: AbortSignal.timeout(STORE_WAIT_MS),
  }).then((r) => r.ok, () => false);
  const held = !hard && s === SCOPE_ALL ? await rowsOf(e) as any[] | null : [];
  // round eight, review L01 #10: an unsubscribe takes back the yes it overrides. From everyone: every
  // business's yes goes first. From one business: its row is written over (a yes sits on the same key)
  if (!hard && s === SCOPE_ALL && (held ?? [{ reason: OPT_IN }]).some((r: any) => r?.reason === OPT_IN)) {   // a store that can't be read: deleted anyway
    const yes = await fetch(`${SB_URL}/rest/v1/suppressed_emails?email=eq.${encodeURIComponent(e)}&reason=eq.${OPT_IN}`, { method: 'DELETE', headers: { ...svcHeaders, Prefer: 'return=minimal' }, signal: AbortSignal.timeout(STORE_WAIT_MS) }).then((r) => r.ok, () => false);
    if (!yes) return false;
  }
  if (!held) return false;   // a bounce's row would swallow it unseen: "That didn't go through", so they press again
  // item 1380: written over a row that only counts bounces, and the count stays on it; on a bounce for good it is remembered
  const b = held.find((r: any) => r?.reason === 'bounce'), at = new Date().toISOString(), src = String(b?.source ?? '');
  if (b && STAYS_OUT.test(src)) return true;
  if (b) return await patchRow(`email=eq.${encodeURIComponent(e)}&scope=eq.all&reason=eq.bounce`, softOf(src) ? { reason, source: source + src.match(SOFT)![0], created_at: at } : { source: `${src};was:opt_out@${at}` });
  if (await write('suppressed_emails?on_conflict=email,scope', { email: e, reason, source, scope: s, ...(hard ? { created_at: new Date().toISOString() } : {}) }, hard || s !== SCOPE_ALL)) return true;
  // before APPLY-0331 the store has no scope column: the old row stops every business, never fewer
  return await write('suppressed_emails?on_conflict=email', { email: e, reason, source }, false);
}

const patchRow = (filter: string, body: Record<string, unknown>): Promise<boolean> => fetch(`${SB_URL}/rest/v1/suppressed_emails?${filter}`, {
  method: 'PATCH', headers: { ...svcHeaders, Prefer: 'return=minimal' }, body: JSON.stringify(body), signal: AbortSignal.timeout(STORE_WAIT_MS),
}).then((r) => r.ok, () => false);

/** Sales item 74, "Start emails again": take back an UNSUBSCRIBE, and only that. A bounce or a
 *  spam complaint stays (the address is dead or the person said "spam"; mailing it again only
 *  hurts every sender on the domain). Item 532: only the scope the link is for; an unsubscribe
 *  from everyone stays, and this business gets a yes through it (round eight). True when it saved. */
export async function resubscribe(email: string, scope: string = SCOPE_ALL): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const s = scope === SCOPE_ALL ? SCOPE_ALL : scopeOf(scope);
  try {
    const r = await fetch(`${SB_URL}/rest/v1/suppressed_emails?email=eq.${encodeURIComponent(e)}&reason=eq.opt_out&scope=eq.${s}`, {
      method: 'DELETE', headers: { ...svcHeaders, Prefer: 'return=minimal' }, signal: AbortSignal.timeout(STORE_WAIT_MS),
    });
    if (!r.ok) return false;
    if (s === SCOPE_ALL) return true;
    // Round eight, review L01 #10: an unsubscribe from everyone stays for every other business. It
    // used to be lifted here too, so a yes to one business let them all write again. This business
    // gets a yes of its own, which lets its mail through that unsubscribe.
    const rows = await rowsOf(e);
    if (!rows) return false;
    if (suppressionFor(rows, s)?.reason !== 'opt_out') return true;
    const yes = await fetch(`${SB_URL}/rest/v1/suppressed_emails?on_conflict=email,scope`, {
      method: 'POST', headers: { ...svcHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ email: e, reason: OPT_IN, source: 'start_again', scope: s, created_at: new Date().toISOString() }), signal: AbortSignal.timeout(STORE_WAIT_MS),
    });
    return yes.ok;
  } catch { return false; }
}

/** May we send this email? Transactional/critical mail (receipts, security,
 *  deletion confirmations) survives an OPT-OUT — exactly what the unsubscribe
 *  page and privacy policy promise — but NEVER a bounce/complaint (the address
 *  is dead or hostile; sending again only burns domain reputation). `scope`
 *  (item 532): whose mail this is, so another business's unsubscribe never stops it. */
export async function maySend(email: string, opts?: { critical?: boolean; scope?: string }): Promise<{ ok: boolean; reason: string | null }> {
  const reason = await suppressionOf(email, opts?.scope ?? SCOPE_PLATFORM);
  if (!reason) return { ok: true, reason: null };
  if (opts?.critical && reason === 'opt_out') return { ok: true, reason };
  return { ok: false, reason };
}

/** Mask a recipient for logs — edge logs are operator-visible and provider-
 *  retained, so raw addresses don't belong there. e***@domain.com */
export function maskEmail(email: string): string {
  const s = String(email || '');
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  return `${s[0]}***@${s.slice(at + 1)}`;
}

/** Verify a svix-signed webhook (Resend events + Resend Inbound). Constant-time
 *  comparison. Returns true only for a fresh (≤5 min), correctly signed payload.
 *  `nowMs` is injectable so the replay window is unit-testable against a fixed
 *  clock — it defaults to Date.now() and the existing (5-arg) call sites are
 *  unaffected. Fails CLOSED on a non-finite timestamp (`Number('')`/`Number('x')`
 *  → NaN; `Math.abs(NaN) > 300` is `false`, which would otherwise ADMIT a
 *  header-less/garbage timestamp) and on a secret whose base64 body doesn't
 *  decode (atob throws on malformed input — a misconfigured secret must reject,
 *  never 500 the door). */
export async function verifySvix(id: string, ts: string, sigHeader: string, payload: string, secret: string, nowMs: number = Date.now()): Promise<boolean> {
  if (!id || !ts || !sigHeader || !secret) return false;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return false;                        // fail-closed: NaN/±Infinity timestamp
  if (Math.abs(nowMs / 1000 - tsNum) > 300) return false;
  let keyRaw: Uint8Array;
  try { keyRaw = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0)); }
  catch { return false; }                                           // fail-closed: secret isn't valid base64
  const key = await crypto.subtle.importKey('raw', keyRaw as unknown as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`) as unknown as BufferSource);
  const expected = btoa(String.fromCharCode(...new Uint8Array(sig)));
  const constEq = (a: string, b: string): boolean => {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  };
  return sigHeader.split(' ').some((part) => constEq(part.split(',')[1] || '', expected));
}
