// ── Email infrastructure HTTP handlers: one-click unsubscribe + Resend webhook ─
// Deliverability is a system property, not copy: Gmail/Yahoo bulk-sender rules
// want a working one-click HTTPS unsubscribe, and a sender that KEEPS mailing
// bounced/complained addresses gets the whole domain junked. The CORE (tokens,
// suppression store, svix verify) lives in _shared/email_infra.ts and is used
// by BOTH functions' senders; only the two HTTP surfaces live here.
//
//   GET  /unsubscribe?e=<email>&t=<hmac>&s=<scope>   — friendly confirm page (human click)
//   POST /unsubscribe?e=<email>&t=<hmac>&s=<scope>   — RFC 8058 One-Click (and the form)
//   POST /unsubscribe?…&resume=1 (JSON)              — "Start emails again" (sales item 74)
//   POST /email/events                                — Resend webhook (svix-signed)
// Builder item 532: `s` names whose mail the link stops, a business's site id or 'platform'.
// A link sent before that has none, and stops everyone's, as it always did.
import { unsubscribeTokenOk, suppress, verifySvix, suppressionDetail, resubscribe, linkScope, SCOPE_ALL, SCOPE_PLATFORM } from '../../_shared/email_infra.ts';
import { corsFor } from '../../_shared/cors.ts';
import { svc } from '../lib/db.ts';
import { EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
export { isSuppressed, maskEmail, maySend, suppressionOf, suppressionDetail, unsubscribeUrl, unsubscribePageUrl, scopeOf } from '../../_shared/email_infra.ts';

/** What still arrives after an unsubscribe, in the page's words (sales item 74: the mail
 *  commerce/account.ts sends as critical). */
export const STILL_ARRIVES = 'Receipts, documents, sign-in links, bookings, payment reminders and alerts about your own business still arrive.';

const page = (title: string, body: string) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#faf9fc;color:#2a2438;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}main{max-width:420px;background:#fff;border:1px solid #e6e2f0;border-radius:14px;padding:32px;text-align:center}h1{font-size:20px;margin:0 0 10px}p{color:#5c5470;line-height:1.55;margin:0 0 18px}button{background:#5b3fa0;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:16px;cursor:pointer;min-height:44px}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`,
  { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
);

/** The name of the business a scope's mail comes from, for the page's words (item 532): its
 *  Business details name, else the name on its account; the platform's own name for 'platform';
 *  '' for everyone, or when it can't be read. Never throws. */
export async function scopeName(scope: string): Promise<string> {
  try {
    if (scope === SCOPE_ALL) return '';
    if (scope === SCOPE_PLATFORM) return (await import('../commerce/account.ts')).platformSenderName();
    const r = await svc(`presence_identity?site_id=eq.${scope}&select=business_name&limit=1`);
    const named = String((r.ok && Array.isArray(r.json) && r.json[0]?.business_name) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (named) return named;
    return await (await import('./studio_brand.ts')).accountNameOf(scope);
  } catch { return ''; }
}

/** Builder item 774: whose page it is, by name, logo and colour, from the scope the link was signed
 *  for. The platform's own mail has its sender's name; a link for everyone names nobody. */
async function scopeStudio(scope: string): Promise<{ name: string; logo_url: string | null; accent: string } | null> {
  if (scope === SCOPE_ALL) return null;
  if (scope === SCOPE_PLATFORM) return { name: await scopeName(scope), logo_url: null, accent: EMAIL_BRAND_DEFAULT.accent };
  return await import('./studio_brand.ts').then((m) => m.linkStudioOf(scope)).catch(() => null);
}

/** POST without a JSON ask = do it, answering with a page (RFC 8058 One-Click from a mail
 *  client). A person's click lands on unsubscribe.html on the app, because Supabase serves
 *  an HTML answer from this address as plain text: a GET here is sent on to that page, and
 *  the page asks with Accept: application/json (GET = is the link good and where things
 *  stand, POST = unsubscribe, POST with resume=1 = start emails again). Only the page can
 *  start emails again: a mail client's one-click POST never carries resume and never asks
 *  for JSON, and a bounce or spam complaint is never taken back. */
export async function handleUnsubscribe(req: Request, method: string): Promise<Response> {
  const u = new URL(req.url);
  const email = String(u.searchParams.get('e') || '').trim().toLowerCase();
  const token = String(u.searchParams.get('t') || '');
  // item 532: a link names its business (s); one sent before that names none and stops everyone's mail
  const sRaw = u.searchParams.get('s');
  const named = sRaw !== null && sRaw !== '';
  const scope = named ? linkScope(sRaw) : SCOPE_ALL;
  const valid = !!email && !!token && scope !== null && await unsubscribeTokenOk(email, token, named ? scope : undefined);   // builder item 394: its own key, old links still good
  const wantsJson = (req.headers.get('accept') || '').includes('application/json');
  if (method === 'GET' && !wantsJson) {
    const app = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
    return new Response(null, { status: 302, headers: { Location: `${app}/unsubscribe.html${u.search}`, 'Cache-Control': 'no-store' } });
  }
  if (wantsJson) {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (!valid || scope === null) return reply({ error: 'bad_link', message: 'This unsubscribe link looks incomplete or expired. Email support@davisdigitalstudio.com and we’ll take care of it.' }, 400);
    if (method === 'POST' && u.searchParams.get('resume') === '1') {
      const now = await suppressionDetail(email, scope);
      if (now && now.reason !== 'opt_out') return reply({ error: 'stopped', message: stoppedWords(now.reason, now.until) }, 409);
      if (!(await resubscribe(email, scope))) return reply({ error: 'not_saved', message: 'That didn’t go through. Try again in a moment.' }, 502);
      return reply({ data: { unsubscribed: false } });
    }
    if (method === 'POST') {
      if (!(await suppress(email, 'opt_out', 'unsubscribe_page', scope))) return reply({ error: 'not_saved', message: 'That didn’t go through. Try again in a moment.' }, 502);
      return reply({ data: { unsubscribed: true, still: STILL_ARRIVES } });
    }
    // where things stand, so the page can offer "Start emails again" to someone already unsubscribed,
    // and (item 532) whose mail this is, so the page can say so
    const [now, business, studio] = await Promise.all([suppressionDetail(email, scope), scopeName(scope), scopeStudio(scope)]);
    return reply({ data: { valid: true, unsubscribed: now?.reason === 'opt_out', since: now?.since || null, stopped: now && now.reason !== 'opt_out' ? now.reason : null, ...(now?.until ? { until: now.until } : {}), still: STILL_ARRIVES, business: business || null, studio, everyone: scope === SCOPE_ALL } });
  }
  if (!valid || scope === null) return page('That link didn’t work', `<p>The unsubscribe link looks incomplete or expired. You can always email <a href="mailto:support@davisdigitalstudio.com">support@davisdigitalstudio.com</a> and we’ll take care of it.</p>`);
  // a mail app's one click: when the store can't take it, say so (the app may try again)
  if (!(await suppress(email, 'opt_out', 'one_click', scope))) return new Response('That didn’t go through. Try again in a moment.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60' } });
  const business = await scopeName(scope);
  const safe = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  return page('You’re unsubscribed', `<p>${safe(email)} won’t get ${business ? `emails from ${safe(business)}` : 'these emails'} anymore. ${STILL_ARRIVES}</p>`);
}

/** Why an address can't simply start again: it bounced, or someone marked an email as spam. */
export function stoppedWords(reason: string, until?: string): string {
  return reason === 'complaint'
    ? 'Emails to this address stopped because one was marked as spam. Email support@davisdigitalstudio.com to turn them back on.'
    : until ? 'The last three emails to this address couldn’t be delivered, so it gets none for a few days. After that they start again by themselves.'
    : 'Emails to this address stopped because they couldn’t be delivered. Email support@davisdigitalstudio.com to turn them back on.';
}

// ── Resend event webhook ──────────────────────────────────────────────────────
// A bounce for good and a complaint auto-suppress the recipient for every business (item 532:
// they protect the one sending address everyone shares) — continuing to mail them
// is the fastest way to lose the domain's reputation. Builder item 1380: a bounce that passes
// (a full mailbox) is counted instead, and sales item 598: the studio whose email came back, or
// never left, is told (lib/came_back.ts). Gated on the secret: unset = 404 (surface doesn't exist).
const ABOUT_ONE_EMAIL = new Set(['email.bounced', 'email.complained', 'email.suppressed', 'email.failed', 'email.delivered']);
export async function handleResendEvents(req: Request): Promise<Response> {
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET') || '';
  if (!secret) return new Response('not found', { status: 404 });
  const id = req.headers.get('svix-id') || '';
  const ts = req.headers.get('svix-timestamp') || '';
  const sigHeader = req.headers.get('svix-signature') || '';
  const payload = await req.text();
  if (!id || !ts || !sigHeader) return new Response('bad request', { status: 400 });
  if (!(await verifySvix(id, ts, sigHeader, payload, secret))) return new Response('invalid signature', { status: 401 });

  let evt: any = null;
  try { evt = JSON.parse(payload); } catch { /* malformed body: acknowledged below, nothing to do */ }
  const type = String(evt?.type || '');
  const to: string[] = Array.isArray(evt?.data?.to) ? evt.data.to : [evt?.data?.to].filter(Boolean);
  if (ABOUT_ONE_EMAIL.has(type)) {
    // Round eight, review L13 #6: an address the store couldn't take is answered 503, so the mail
    // provider sends the event again. A 200 told it "received" and it never sent it again, so a
    // bounced address kept getting email. Each one is tried; saving one twice is harmless.
    let saved = 0;
    const { takeBack } = await import('../lib/came_back.ts');
    for (const addr of to) if (type === 'email.complained' ? await suppress(String(addr), 'complaint', 'resend_webhook').catch(() => false) : await takeBack(evt, String(addr)).catch(() => false)) saved++;
    if (type !== 'email.delivered') console.log(`[email] ${type}: kept for ${saved} of ${to.length} address(es)`);
    if (saved < to.length) return new Response(JSON.stringify({ received: false, saved, of: to.length }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
  }
  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
