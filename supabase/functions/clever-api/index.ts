import { platformPostalLine } from '../_shared/postal.ts';   // builder item 531
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
// M1 _shared extraction: identity, CORS, and the json helper now live in
// _shared so the future presence function imports the same primitives.
// Behavior is byte-identical; route logic, gates, and tables stay here.
import { corsFor, cors, CORS_ORIGINS } from '../_shared/cors.ts';
import { json } from '../_shared/http.ts';
import { withoutHalves } from '../_shared/half_emoji.ts';
import {
  verifyStaff, staffRevocation, atLeast, jwtIatMs,
  resolvePrincipal, ROLE_RANK, type Principal,
} from '../_shared/auth.ts';
import { appBase } from '../_shared/app_url.ts';
import { greetingName } from '../_shared/tools/email.ts';   // builder item 690: the free tools' safe greeting

const RESEND_KEY = Deno.env.get('RESEND_KEY') || '';
const ERIC = 'eric@davisdigitalstudio.com';
const FROM = 'Davis Digital Studio <noreply@davisdigitalstudio.com>';

// Service-role key + project URL for privileged server-side calls (creating auth users).
// SUPABASE_URL is auto-injected by Supabase into every Edge Function with the
// project's OWN value, so staging talks to staging and prod to prod with no code
// change. The old hardcoded production fallback was a config-only-variance
// violation (Build Brief 2.8): on staging it would have silently pointed writes
// at production. Removed. If the var is ever missing the loud guard below fires.
const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

// CORS (corsFor + static cors) moved to ../_shared/cors.ts — M1 extraction.

// ============================================================================
//  PART 2a — FAIL-CLOSED STAFF VERIFICATION (replaces the old admin checks)
// ============================================================================
//  WHAT CHANGED vs. the previous version:
//   • verifyAdminJwt        → DELETED (it returned the email even when the
//                             admins lookup was inconclusive: a real hole).
//   • isAuthorizedAdmin     → DELETED (the x-dds-admin shared-secret check).
//   • isAdminRequest        → DELETED (wrapper around the above two).
//   • PRIVILEGED_TYPES set  → DELETED (privilege now comes from role, see gate).
//   • ADMIN_SECRET / ADMIN_EMAILS env reads → DELETED.
//
//  Source of truth is now the `memberships` table (Part 1). EVERY uncertain
//  path returns null. There is no "accept on validated session" fallback.
// ============================================================================

// TENANT_ID moved to ../_shared/auth.ts — M1 extraction.


// verifyStaff, verifyAdminJwt, staffRevocation, ROLE_RANK, atLeast moved to
// ../_shared/auth.ts — M1 extraction. Per-route minimums (ROUTE_MIN_ROLE,
// below) and the gate that applies them stay here: they are route logic.

// Minimum role each privileged route requires. Builder item 213 (Nov 2026): the
// old server keeps only the requests something still sends. Routes NOT listed are
// public (PUBLIC_ROUTES below).
// Builder item 360 (Dec 6 2026) retired the Growth page (admin-growth.html), the last page that
// sent a staff-only kind here, so none is left. The gate below still refuses any kind that is
// neither listed here nor public, so a new staff kind needs an explicit line again.
const ROUTE_MIN_ROLE: Record<string, keyof typeof ROLE_RANK> = {};

const DDS_BUILD = '2026-12-06.1'; // bump on every deploy that renames/removes a route (builder item 360 removed the Growth page's)

// Builder item 392 took out the AI gateway (askAI): the help chat was its last user. Builder
// item 360 took out the Growth page's two drafts, the last calls to the model from here.

// ═══ PAGED READ — silent truncation is a correctness bug at scale: limit=500
// looks fine at 3 clients and quietly under-counts revenue at 50. This pages
// through PostgREST until the result set is complete (bounded at `cap`).
async function svcReadAll(path: string, cap = 5000): Promise<any[]> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const url = Deno.env.get('SUPABASE_URL') || '';
  if (!key || !url) return [];
  const out: any[] = []; const page = 1000;
  for (let from = 0; from < cap; from += page) {
    try {
      const r = await fetch(`${url}/rest/v1/${path}`, { headers: { 'apikey': key, 'Authorization': `Bearer ${key}`, 'Range': `${from}-${from + page - 1}` } });
      if (!r.ok) break;
      const rows = await r.json(); if (!Array.isArray(rows)) break;
      out.push(...rows);
      if (rows.length < page) break; // complete
    } catch { break; }
  }
  return out;
}


// admin_query (the Growth page's client and contact pickers) went with the page (builder item 360).

// ── PUBLIC ROUTES (deny-by-default registry) ──
// Every route type that is legitimately reachable WITHOUT a staff role, each
// with its own protection inside the route, and each with a sender today
// (builder item 213; tests/presence/clever_api_characterization_test.mjs finds
// the sender of every kind this function answers):
//   • whoami: the three sign-in pages ask the main server since builder item 392, and ask
//     here only until that answer is live (the Growth page, which asked too, was retired by
//     builder item 360)
//   • version: the deploy's smoke test reads the build stamp
//   • lead_intake: the contact form (contact.html, whose address forwards to the main
//     site); rate-limited
// Builder item 392 took out three: the project survey (now POST /survey on the main
// server), the help chat (its one live page, the portal's terms, no longer loads it) and
// the nightly-data-sync job's run (the job is switched off, and listed for deletion).
// Anything NOT in this set and NOT in ROUTE_MIN_ROLE returns 403. Adding a new
// route now requires an explicit decision about who may call it.
const PUBLIC_ROUTES = new Set([
  'whoami', 'version', 'lead_intake',
]);


// ── Simple in-memory per-IP rate limiter for cost-bearing routes ──
// The public form (lead_intake) is here because it triggers a DB write plus an
// outbound email, so an unthrottled loop is a spam/cost vector (the Growth page's two AI
// drafts were here too, until builder item 360 retired the page). NOTE: this limiter is in-memory per instance; the
// durable, table-backed one below runs first and this is its fallback.
const RATE_LIMITED_TYPES = new Set(['lead_intake']);
const RATE_MAX = 12;
const RATE_WINDOW_MS = 60_000;
const rateHits = new Map<string, { count: number; resetAt: number }>();

// Round eight (review 22 #9): the address the host reports, never x-forwarded-for's first entry,
// which the caller can write (presence/lib/host_ip.ts says why; _shared/tools/guard.ts the same).
export function clientIp(req: Request): string {
  const one = (v: string | null) => { const s = String(v || '').trim(); return s && !s.includes(',') && !/\s/.test(s) && s.length <= 64 ? s : ''; };
  return one(req.headers.get('cf-connecting-ip')) || one(req.headers.get('x-real-ip')) || 'unknown';
}

function isRateLimited(req: Request): boolean {
  const ip = clientIp(req);
  const now = Date.now();
  const rec = rateHits.get(ip);
  if (!rec || now > rec.resetAt) {
    rateHits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  rec.count++;
  return rec.count > RATE_MAX;
}

// ── DURABLE RATE LIMITER (pipeline stage; table-backed via rate_hit RPC) ──
// Replaces the in-memory counter with a durable, cross-instance one. Bucket is
// per-TENANT for authenticated staff, per-IP for everything else (public tools).
// Ceilings stay the current numbers (RATE_MAX / 60s) until entitlements (step 4).
//
// FAIL-SAFE: returns a tri-state so the caller can degrade gracefully. If the DB
// call errors (limiter outage must never take down the public tools), we return
// 'error' and the caller falls back to the in-memory per-IP limiter — so
// throttling is always on, and a limiter hiccup never blocks legitimate traffic.
function rateBucketKey(principal: Principal | null, req: Request): string {
  if (principal && principal.kind === 'staff' && principal.tenantId) return `t:${principal.tenantId}`;
  return `ip:${clientIp(req)}`;
}
async function durableRateCheck(bucketKey: string): Promise<'allowed' | 'limited' | 'error'> {
  try {
    if (!SB_SERVICE) return 'error';
    const windowStart = new Date(Math.floor(Date.now() / RATE_WINDOW_MS) * RATE_WINDOW_MS).toISOString();
    const r = await fetch(`${SB_URL}/rest/v1/rpc/rate_hit`, {
      method: 'POST',
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_bucket: bucketKey, p_window: windowStart, p_max: RATE_MAX }),
      // Hard bound: a hung limiter RPC must not block the request; on timeout we
      // return 'error' and the caller falls back to the in-memory limiter.
      signal: AbortSignal.timeout(2500),
    });
    if (!r.ok) return 'error';
    const allowed = await r.json(); // rate_hit returns boolean: true = allowed
    return allowed === true ? 'allowed' : allowed === false ? 'limited' : 'error';
  } catch (_) {
    return 'error';
  }
}

// ── Builder item 690 (review 22 #10, L01 #7): the main site's contact form ──
// It emailed "Thanks for reaching out, <any 200 typed characters>" from Eric's own address to any
// address typed, with no person check and no daily ceiling. Now: a hidden trap field, ten sends a
// day from one address, fifty thank-you emails a day in all, the greeting is a first name only
// (letters, 30 at most, as the free tools greet), and a failed save never hands back the
// database's own words (the page falls back to Formspree on any answer that isn't ok).
export const LEAD_LIMITS = { perAddressDay: 10, acksPerDay: 50 };
export function leadAckHeading(name: unknown): string {
  const first = greetingName(name);
  return `Thanks for reaching out${first ? `, ${first}` : ''}`;
}
/** An address as a day bucket holds it: scrambled, never as written (as presence/lib/ratelimit.ts keeps its buckets). */
async function scrambled(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lead-day|${s}`)));
  return [...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** One more against a daily ceiling (the rate_hit table, the UTC day as its window). Allowed when
 *  the count can't be read: the minute limiter still stands. */
async function dayCeiling(bucket: string, max: number): Promise<boolean> {
  try {
    if (!SB_SERVICE) return true;
    const day = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000).toISOString();
    const r = await fetch(`${SB_URL}/rest/v1/rpc/rate_hit`, { method: 'POST', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_bucket: bucket, p_window: day, p_max: max }), signal: AbortSignal.timeout(2500) });
    if (!r.ok) return true;
    return (await r.json()) !== false;
  } catch { return true; }
}

// json() moved to ../_shared/http.ts — M1 extraction.

// Loud startup guard: SUPABASE_URL is auto-injected; if it is ever empty the
// function cannot reach the database or auth at all. Fail loud in the logs
// rather than silently building broken request URLs.
if (!SB_URL) {
  console.error('[config] SUPABASE_URL is not set — every DB/auth call will fail. This should be auto-injected by Supabase.');
}

// Loud startup guard: if Resend isn't configured, every send will fail. Make
// that obvious in the function logs instead of silently no-opping.
if (!RESEND_KEY) {
  console.error('[email] RESEND_KEY is not set — all Resend emails will fail. Set it as an Edge Function secret.');
}

// Sender identities (deliverability audit, 2026-07-06):
//  - FROM (noreply@) is the SYSTEM sender: internal ops alerts to Eric, where
//    replies are meaningless and deliverability to his own inbox is a non-issue.
//  - CLIENT_OPTS routes CLIENT-FACING relationship/transactional mail from Eric
//    himself, with a real Reply-To, because replies are both a strong inbox
//    signal and on-brand for a studio whose whole promise is a real person who
//    answers. Cold outreach already sends from eric@ separately (unchanged).
// Pass CLIENT_OPTS as the optional 4th arg at a client-facing call site; omit it
// and the send stays exactly as before (system FROM, no Reply-To).
const CLIENT_FROM = `Eric Davis <${ERIC}>`;
const CLIENT_OPTS: { from: string; replyTo: string } = { from: CLIENT_FROM, replyTo: ERIC };

// Core sender. Returns the raw Resend Response so the ~30 existing call sites
// that ignore the return value keep working unchanged. New code should prefer
// emailOk() below, which returns a clean boolean. Failures are always logged
// with the exact Resend status + body so they're visible in dev/prod logs.
// Recipients are MASKED in logs (edge logs are operator-visible + provider-retained).
function maskAddr(e: string): string { return String(e || '').replace(/^(.).*@/, '$1***@'); }
async function sendEmail(to: string, subject: string, html: string, opts?: { from?: string; replyTo?: string; critical?: boolean }) {
  if (!RESEND_KEY) {
    console.error('[email] skipped send to', maskAddr(to), '— RESEND_KEY not configured. Subject:', subject);
    return new Response(JSON.stringify({ error: 'resend_not_configured' }), { status: 500 });
  }
  try {
    // Domain-wide deliverability: honor the SAME suppression store + one-click
    // unsubscribe as the presence sender (_shared/email_infra — ONE module for
    // both functions). One sender ignoring bounces junks the whole domain.
    // critical:true = transactional (login links, signed copies, payment links):
    // survives an OPT-OUT — matching the unsubscribe page's promise — but never
    // a bounce/complaint.
    const { maySend, unsubscribeUrl, unsubscribePageUrl, maskEmail } = await import('../_shared/email_infra.ts');
    const gate = await maySend(to, { critical: !!(opts && opts.critical) });
    if (!gate.ok) {
      console.warn(`[email] suppressed (${gate.reason}) — not sending to`, maskEmail(to), '| subject:', subject);
      return new Response(JSON.stringify({ error: 'recipient_suppressed' }), { status: 200 });
    }
    // Plain-text alternative (spam-scoring + text-only clients), same strip as
    // the presence sender.
    const text = String(html || '')
      .replace(/<\s*(br|\/p|\/div|\/tr|\/h[1-6])\s*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, '\n\n').trim();
    // Sales items 74 + 75, as in the presence sender: mail an unsubscribe stops carries the
    // one-click header AND a plain Unsubscribe link at its foot; mail that always arrives
    // (critical: a receipt, an invoice, a quote, a sign-in) carries neither.
    const optional = !(opts && opts.critical);
    const pageUrl = optional ? await unsubscribePageUrl(to) : '';
    // builder item 531: optional mail's text part carries the platform's mailing address too
    const payload: Record<string, unknown> = {
      from: (opts && opts.from) || FROM, to: [to], subject,
      html: optional ? withUnsubscribeLink(html, pageUrl) : html,
      text: optional ? `${text}\n\n${platformPostalLine()}\n\nUnsubscribe: ${pageUrl}` : text,
      headers: optional ? {
        'List-Unsubscribe': `<${await unsubscribeUrl(to)}>, <mailto:support@davisdigitalstudio.com?subject=unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      } : {},
    };
    if (opts && opts.replyTo) payload.reply_to = opts.replyTo;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      let detail = '';
      try { detail = await r.text(); } catch (_) { /* ignore */ }
      console.error('[email] Resend send FAILED', r.status, 'to', maskAddr(to), '| subject:', subject, '| detail:', detail);
    } else {
      console.log('[email] sent to', maskAddr(to), '| subject:', subject);
      // builder item 533: the month's count against the email plan (the platform's own mail)
      await (await import('../_shared/email_count.ts')).countEmailSent('platform');
    }
    return r;
  } catch (e) {
    console.error('[email] Resend send THREW to', maskAddr(to), '| subject:', subject, '|', String(e));
    return new Response(null, { status: 500 });
  }
}

/** Sales item 75: the plain Unsubscribe line at the foot of an email, before </body> when the
 *  email is a whole document. Grey that reads on the dark shell and on a white one. */
function withUnsubscribeLink(html: string, url: string): string {
  if (!/^https:\/\//.test(url)) return html;
  const safe = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  // builder item 531: the platform's mailing address rides with it (its full address once PLATFORM_POSTAL_ADDRESS is set)
  const postal = platformPostalLine().replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const line = `<p style="max-width:560px;margin:0 auto;padding:0 24px 28px;font-family:'Helvetica Neue',Arial,sans-serif;font-size:12px;color:#8a8494;text-align:center">${postal}<br>Don’t want these emails? <a href="${safe}" style="color:#8a8494;text-decoration:underline">Unsubscribe</a></p>`;
  const at = String(html || '').search(/<\/body>/i);
  return at >= 0 ? html.slice(0, at) + line + html.slice(at) : String(html || '') + line;
}

// Boolean wrapper for new code paths that want a truthful emailed flag without
// inspecting a Response object. Never throws.
async function emailOk(to: string, subject: string, html: string, opts?: { from?: string; replyTo?: string; critical?: boolean }): Promise<boolean> {
  try {
    const r = await sendEmail(to, subject, html, opts);
    return !!(r && (r as Response).ok);
  } catch (_) {
    return false;
  }
}

function emailWrap(body: string) {
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#0f0820;font-family:'Helvetica Neue',Arial,sans-serif;">${body}</body></html>`;
}

function notifyShell(heading: string, lines: string[], cta?: { label: string; href: string }) {
  // Lines can carry PUBLIC input (lead_intake) — escape them so
  // a submitted message can never inject HTML into the owner's trusted email.
  const escLine = (s: string) => String(s ?? '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch] as string));
  // builder item 972: a link pasted into the message may break, so the email is never wider than a phone
  return emailWrap(`
    <div style="max-width:560px;margin:0 auto;padding:32px 24px;overflow-wrap:anywhere;word-break:break-word;">
      <a href="https://davisdigitalstudio.com" style="font-family:Georgia,serif;font-size:18px;color:#fff;text-decoration:none;display:block;margin-bottom:20px;">Davis<span style="color:#c4aee8;">Digital</span> Studio</a>
      <div style="background:#1e1338;border-radius:16px;padding:28px;">
        <h1 style="font-family:Georgia,serif;font-size:21px;font-weight:400;color:#fff;margin:0 0 14px;">${escLine(heading)}</h1>
        ${lines.map(l => `<p style="font-size:14px;color:rgba(255,255,255,0.65);line-height:1.6;margin:0 0 10px;">${escLine(l)}</p>`).join('')}
        ${cta ? `<div style="text-align:center;margin-top:20px;"><a href="${cta.href}" style="display:inline-block;background:#5b3fa0;color:#fff;font-size:13px;font-weight:600;padding:11px 24px;border-radius:100px;text-decoration:none;">${cta.label}</a></div>` : ''}
      </div>
    </div>
  `);
}


// Builder item 392 took out the nightly job's engine: the data adapters, the signal
// scores, the observation collectors and the opportunity rows they kept. The job
// (nightly-data-sync) was switched off and nothing else read them.


// ════════════════════════════════════════════════════════════════════════════
//  PIPELINE STAGE 1 — TENANT RESOLVER (additive seam; nothing enforces on it yet)
//
//  Runs once per request at the top of serve() and returns a Principal. This is
//  the identity+tenant stage of the request pipeline made a first-class object.
//
//  ADDITIVE ONLY (this phase): the existing authorization gate and every handler
//  are UNCHANGED — they still call verifyStaff / their own JWT checks. Nothing
//  reads this Principal for enforcement. It exists so the next increments
//  (revocation, durable rate limiting, audit) and the later service-role cutover
//  have one place to get {who, which tenant, what role, request id}.
//
//  Contract: NEVER throws (any error resolves to a public principal). Public
//  requests (no JWT, no secret) cost zero I/O. Authenticated requests reuse the
//  same auth/membership lookups the handlers already do — during this seam phase
//  that is briefly redundant with the gate's verifyStaff; it collapses to a
//  single resolution when the gate is cut over to consume the Principal in a
//  later increment.
// ════════════════════════════════════════════════════════════════════════════
// Principal type + jwtIatMs moved to ../_shared/auth.ts — M1 extraction.

// ── AUDIT (pipeline stage; append-only trail via the audit_write RPC) ──
// Writes one row through the SECURITY DEFINER audit_write() function. Best-effort
// by contract (Brief §12 + Eric rule 10): a logging failure NEVER breaks the
// request path. Awaited so the row lands before the response returns (edge
// runtimes may drop background work after the response), but wrapped so it can
// never throw. actor_label prefers the email, else a coarse kind label.
async function auditWrite(
  p: Principal | null,
  eventType: 'action' | 'auth_failure' | 'permission_denied' | 'revoked' | 'rate_limited',
  opts: { route?: string | null; target?: string | null; detail?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    if (!SB_SERVICE) return;
    const label = (p && p.email) ? p.email : (p && p.kind === 'system' ? 'system' : (p && p.userId ? p.userId : 'anon'));
    await fetch(`${SB_URL}/rest/v1/rpc/audit_write`, {
      method: 'POST',
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_request_id: (p && p.requestId) || 'unknown',
        p_event_type: eventType,
        p_tenant_id: (p && p.tenantId) || null,
        p_actor_user_id: (p && p.userId) || null,
        p_actor_label: label,
        p_route: opts.route ?? null,
        p_target: opts.target ?? null,
        p_detail: opts.detail || {},
      }),
      // Hard bound so a hung RPC can never block the request path (the catch
      // handles thrown errors, but only a timeout stops an indefinite await).
      signal: AbortSignal.timeout(2500),
    });
  } catch (_) { /* audit is best-effort; never breaks the request path */ }
}

// resolvePrincipal moved to ../_shared/auth.ts — M1 extraction.


// Per-request CORS on EVERY response. Many routes below still call json()
// without passing reqCors, so they fall back to CORS_ORIGINS[0]. When the
// ALLOWED_ORIGINS secret was reordered (Oct 2026) that silently broke the public
// free tools on davisdigitalstudio.com. Fixing it at the response layer covers
// every route at once: if the caller's origin is on the allowlist, it is what
// the browser gets back, whichever helper built the response.
function withRequestCors(handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const res = await handler(req);
    try {
      const origin = req.headers.get('origin') || '';
      if (origin && CORS_ORIGINS.includes(origin) && res.status >= 200 && res.status <= 599 &&
          res.headers.get('Access-Control-Allow-Origin') !== origin) {
        const headers = new Headers(res.headers);
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Vary', 'Origin');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }
    } catch (_) { /* the CORS fix-up must never break a response */ }
    return res;
  };
}
const serveWithRequestCors = (handler: (req: Request) => Promise<Response>) => serve(withRequestCors(handler));

serveWithRequestCors(async (req) => {
  const reqCors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: reqCors });

  try {
    // Routes are POST with a JSON body; a GET with ?type=... is read the same way
    // (the Google OAuth redirect that needed it left with builder item 213).
    let body: any = {};
    const _url = new URL(req.url);
    if (req.method === 'GET') {
      body = Object.fromEntries(_url.searchParams.entries());
    } else {
      try { body = await req.json(); } catch { body = {}; }
      if (!body || !body.type) { const qt = _url.searchParams.get('type'); if (qt) body.type = qt; }
    }
    const { type } = body;

    // ── PIPELINE STAGE 1: resolve the principal once (additive; not enforced) ──
    // Emits one structured log line per request (the request-id logging floor,
    // Brief §13). Nothing below reads `principal` yet — the gate and handlers are
    // unchanged. Wrapped so a resolver hiccup can never affect request handling.
    let principal: Principal | null = null;
    try {
      principal = await resolvePrincipal(req, body);
      console.log(JSON.stringify({ rid: principal.requestId, kind: principal.kind, tenant: principal.tenantId, role: principal.role, route: String(type || '') }));
    } catch (_) { /* resolver is additive; never blocks a request */ }

    // ═══════════════════════════════════════════════════════════════════════
    //  PIPELINE STAGE: REVOCATION (ENFORCED — staff principals only)
    //  Decisions locked by Eric 2026-07-05: immediate reject, no grace period.
    //  Two checks, one combined query
    //  Runs once, up front. Privileged routes (ROUTE_MIN_ROLE) require a real
    //  membership row AND sufficient role. Everything else falls through to its
    //  own handling (public routes, client-portal routes, secret-gated jobs).
    // ═══════════════════════════════════════════════════════════════════════
    {
      const minRole = ROUTE_MIN_ROLE[type as string];
      if (minRole) {
        const staff = await verifyStaff(req);
        if (!staff) { await auditWrite(principal, 'auth_failure', { route: String(type || '') }); return json({ error: 'unauthorized' }, 401, reqCors); }
        if (!atLeast(staff.role, minRole)) { await auditWrite(principal, 'permission_denied', { route: String(type || ''), detail: { required: minRole, has: staff.role } }); return json({ error: 'forbidden' }, 403, reqCors); }
        // REVOCATION: reject a valid staff session when the tenant is
        // suspended/closed/purge_scheduled, or the membership changed after the
        // token was issued. Immediate, fail-closed. Only affects staff-gated
        // routes (public/client routes fall through unchanged).
        const revoked = await staffRevocation(staff.userId, req.headers.get('x-dds-user-jwt') || '');
        if (revoked) { await auditWrite(principal, 'revoked', { route: String(type || ''), detail: { code: revoked.code } }); return json({ error: revoked.code }, revoked.status, reqCors); }
        // AUDIT the authorized privileged action here — EXCEPT for rate-limited
        // types, which log their 'action' only after passing the rate-limit
        // check below (so a request that gets 429'd logs 'rate_limited', not
        // 'action'). Exactly one row per executed privileged action.
        if (!RATE_LIMITED_TYPES.has(String(type))) { await auditWrite(principal, 'action', { route: String(type || '') }); }
      } else if (!PUBLIC_ROUTES.has(String(type))) {
        // Deny-by-default: an unregistered type fails closed here. (The generic
        // notify relay that once answered invented types is gone: builder item
        // 213 removed it with the other routes nothing sends.)
        return json({ error: 'unknown_route' }, 403, reqCors);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  WHOAMI — lightweight identity check (not gated; safe for anyone logged in)
    //  Returns the caller's role if they're a team member, or role:null if not.
    //  Used by set-password.html to send team members to the admin panel and
    //  clients to the client portal. Reveals nothing an attacker couldn't learn
    //  by trying to log in; it only reflects the caller's own membership.
    // ═══════════════════════════════════════════════════════════════════════
    if (type === 'whoami') {
      const staff = await verifyStaff(req);
      if (!staff) return json({ role: null, isTeam: false }, 200, reqCors);
      return json({ role: staff.role, isTeam: true, email: staff.email }, 200, reqCors);
    }


    if (RATE_LIMITED_TYPES.has(type)) {
      // Durable, tenant/IP-keyed limiter; fall back to the in-memory per-IP
      // limiter if the durable check errors (fail-safe: never break public tools
      // on a limiter outage, but stay throttled).
      const durable = await durableRateCheck(rateBucketKey(principal, req));
      const limited = durable === 'limited' ? true : durable === 'error' ? isRateLimited(req) : false;
      if (limited) {
        await auditWrite(principal, 'rate_limited', { route: String(type || '') });
        return json({ error: 'rate_limited', message: 'Too many requests. Please wait a minute and try again.' }, 429, reqCors);
      }
      // passed the limit: log the deferred 'action' row for privileged
      // (staff-gated) rate-limited routes (public ones are not privileged actions).
      if (ROUTE_MIN_ROLE[type as string]) { await auditWrite(principal, 'action', { route: String(type || '') }); }
    }


    // ===== LEAD INTAKE (PUBLIC): the contact form on contact.html =====
    // Writes a row in leads (+ lead_messages) and tells Eric.
    if (type === 'lead_intake') {

      const leadDb = async (path: string, method = 'GET', payload: unknown = null) => {
        const headers: Record<string, string> = {
          'apikey': SB_SERVICE,
          'Authorization': `Bearer ${SB_SERVICE}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation',
        };
        const init: RequestInit = { method, headers };
        if (payload !== null && method !== 'GET' && method !== 'DELETE') init.body = JSON.stringify(payload);
        const res = await fetch(`${SB_URL}/rest/v1/${path}`, withoutHalves(init));
        const text = await res.text();
        let data: unknown = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = text; }
        return res.ok ? { ok: true, data } : { ok: false, status: res.status, detail: data };
      };

      if (!SB_SERVICE) return json({ error: 'no service key' }, 500, reqCors);
      // builder item 690: a filled trap field is a script, answered as a success with nothing written
      if (String(body._hp || '').trim()) return json({ ok: true }, 200, reqCors);
      const fromIp = clientIp(req);
      if (fromIp !== 'unknown' && !(await dayCeiling(`lead:day:${await scrambled(fromIp)}`, LEAD_LIMITS.perAddressDay))) return json({ error: 'rate_limited', message: 'That’s a lot of messages from here today. Please email instead.' }, 429, reqCors);
      const lname    = String(body.name || '').slice(0, 200) || null;
      const lemail   = String(body.email || '').slice(0, 200) || null;
      const lphone   = String(body.phone || '').slice(0, 60) || null;
      const lsource  = ['website_form','instagram','google','phone','email','manual'].includes(body.source) ? body.source : 'website_form';
      const lsubject = String(body.subject || '').slice(0, 200) || null;
      const lmessage = String(body.message || '').slice(0, 4000) || null;
      if (!lmessage && !lsubject) return json({ error: 'message or subject required' }, 400, reqCors);

      const row = {
        name: lname, email: lemail, phone: lphone, source: lsource, subject: lsubject, message: lmessage,
        status: 'new', unread: true,
        last_message: (lmessage || lsubject || '').slice(0, 160),
        last_actor: 'them',
      };
      const created = await leadDb('leads', 'POST', row);
      if (!created.ok) { console.warn('[lead_intake] leads insert failed', JSON.stringify(created.detail ?? null).slice(0, 300)); return json({ error: 'lead_create_failed', message: 'That didn’t send just now. Please try again in a minute.' }, 502, reqCors); }   // builder item 690: never the database's words
      const lead = Array.isArray(created.data) ? created.data[0] : created.data;

      if (lead && lead.id && (lmessage || lsubject)) {
        await leadDb('lead_messages', 'POST', { lead_id: lead.id, who: 'them', body: lmessage || lsubject });
      }

      // TWO-DOOR BRIDGE: the owner's working inbox is the Inbox's Enquiries view, which
      // reads presence_form_submissions on the STUDIO's own workspace. Without
      // this insert, marketing-site enquiries reached only an email — never the
      // product's Leads/Pipeline. Resolve the studio workspace via the same
      // ownership chain the connect-workspace SQL creates; skip quietly if the
      // workspace isn't connected yet (the email above still goes out).
      try {
        const H2 = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' };
        const cl = await fetch(`${SB_URL}/rest/v1/clients?email=ilike.${encodeURIComponent('eric@davisdigitalstudio.com')}&select=id&limit=1`, { headers: H2 });
        const clientId = ((await cl.json().catch(() => []))[0] || {}).id;
        if (clientId) {
          const st = await fetch(`${SB_URL}/rest/v1/presence_sites?client_id=eq.${clientId}&select=id&order=created_at.asc&limit=1`, { headers: H2 });
          const studioSiteId = ((await st.json().catch(() => []))[0] || {}).id;
          if (studioSiteId) {
            await fetch(`${SB_URL}/rest/v1/presence_form_submissions`, withoutHalves({
              method: 'POST', headers: { ...H2, Prefer: 'return=minimal' },
              body: JSON.stringify({
                site_id: studioSiteId, form_kind: 'contact',
                name: lname || '', email: lemail || '', phone: lphone || '',
                message: [lsubject, lmessage].filter(Boolean).join(' — ').slice(0, 4000),
                source_page: String(body.source_page || 'davisdigitalstudio.com/contact'),
              }),
            }));
          }
        }
      } catch (_) { /* the legacy row + owner email above already captured the lead */ }

      try { await sendEmail(ERIC, `New lead: ${lname || lemail || 'someone'}`,
        notifyShell('New lead in your inbox', [
          `${lname || 'Someone'} just reached out${lsubject ? ` about “${lsubject}”` : ''}.`,
          lmessage ? lmessage.slice(0, 300) : '',
        ], { label: 'Open your enquiries →', href: `${appBase()}/inbox#enquiries` })); } catch (_) {}   // builder item 388: the app's Inbox (the main site's inbox.html is gone)

      // ACKNOWLEDGE THE ENQUIRER — the promise on the contact page ("I reply
      // personally, usually within one business day" + "You'll also get a short
      // email confirming this went through") was made by contact.html but kept
      // by no one: the old contact_reply route had zero callers, so the person
      // who just reached out heard nothing. Same wording as contact_reply had, same
      // CLIENT_OPTS (from Eric, real Reply-To — replying continues the thread).
      // Best-effort: the lead is already recorded and Eric already notified.
      let ackEmailed = false;
      if (lemail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lemail) && await dayCeiling('lead:acks:day', LEAD_LIMITS.acksPerDay)) {
        try {
          ackEmailed = await emailOk(lemail, `Thanks for reaching out to Davis Digital Studio`,
            notifyShell(leadAckHeading(lname), [
              `I got your message and I'll get back to you personally, usually within one business day.`,
              `In the meantime, feel free to reply to this email with anything else you'd like me to know.`,
              `— Eric Davis, Davis Digital Studio`,
            ], { label: 'See my work →', href: 'https://davisdigitalstudio.com/work' }), CLIENT_OPTS);
        } catch (_) { /* the enquiry itself is safe — never fail intake over the ack */ }
      }

      return json({ ok: true, id: lead && lead.id, acked: ackEmailed }, 200, reqCors);
    }


    // ===== CLIENT TALKING POINTS ===== (gate: staff)
    // Walk into the meeting with this: 4-6 grounded talking points built from
    // the client's real record — metric moves, work delivered, money status,
    // and health. Inside the 60-day renewal window it switches to renewal
    // framing: value recap with proof points. AI narrates facts assembled
    // here and may not invent; deterministic fallback when AI is unavailable.
    // ═══ LIFECYCLE LOOP ═══ (gate: staff)
    // Closes the business loop: Client -> Report -> Renewal -> Retention ->
    // Expansion -> Referral. THIN — it reuses the signals clientReason and the
    // pulse already compute; it invents no new reasoning. It only (a) buckets
    // recurring clients into a lifecycle stage, and (b) records the two
    // loop-closing moments (renewal recorded, referral asked) as timeline
    // events + pipeline, so expansion/referral flow back to the funnel the OS
    // already runs.


    if (type === 'version') {
      // cache-busting handshake: clients compare their embedded build with the
      // server's and hard-refresh once on mismatch, so stale cached HTML never
      // calls renamed routes.
      let dpOn = true;
      try { const s = await svcReadAll('pi_settings?id=eq.1&select=dp_mode_enabled&limit=1'); if (s && s[0]) dpOn = s[0].dp_mode_enabled !== false; } catch (_) {}
      return json({ data: { build: DDS_BUILD, dp_enabled: dpOn } }, 200, reqCors);
    }


    // ===== END AI MANAGER — HOME BRIEFING =====


    // The Growth page's routes (partnerships, goals, notes, recommendations, monthly reviews and
    // reminders) were taken out with the page by builder item 360 (Dec 6 2026). Their tables keep
    // their rows; nothing reads or writes them from here any more.

    // ===== end routes =====

    return json({ error: 'Unknown type' }, 400);

  } catch (err) {
    console.error('Edge function error:', err);
    return json({ error: String(err) }, 500);
  }
});