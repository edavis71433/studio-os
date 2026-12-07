// ── Builder item 494: ask a business's customers for a review the day after a booking ─────────
// A client's customers were asked for a review only by hand. A switch on the Bookings tab, "Ask
// for a review the day after a booking", sends the same email as a hand-sent ask (routes/reviews.ts
// sendReviewAsk) the day after each confirmed booking, in the daytime where the business is, and
// one reminder three days later if its link wasn't opened. Email only. Off by default, and kept
// with the other booking options (lib/booking_links.ts, a reserved row), so no database change.
//
// Gates, in this order: the switch; a confirmed booking that wasn't canceled, the day before where
// the business is (or the day before that, if no run caught it); an email; the notice ledger row
// written BEFORE the email (period bookreview:<booking id>), so two runs can't both send; and the
// customer not asked in the last 30 days, by hand or after an earlier booking (the hand-sent ask's
// own limit, reviewAskBucket). The link in the email is this server's, signed with the booking
// links' key: opening it notes the open (period bookreview-open:<id>) and goes on to the Google
// review box when the business has one, else its own review page. The reminder (bookreview2:<id>)
// goes once, 3 to 10 days after the ask, only when that open was never noted.
import { svc } from './db.ts';
import { linkKey, signedWithAny } from '../../_shared/link_keys.ts';
import { hmacHex, timingSafeEqual } from '../../_shared/hmac.ts';
import { RESERVED_NAMES } from './reserved_store.ts';

export const REMIND_AFTER_DAYS = 3, REMIND_UNTIL_DAYS = 10;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const askPeriod = (id: string) => `bookreview:${id}`;
export const openPeriod = (id: string) => `bookreview-open:${id}`;
export const remindPeriod = (id: string) => `bookreview2:${id}`;
const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok && Array.isArray(r.json) ? r.json as T[] : []);

/** The local day (YYYY-MM-DD) of a moment in a time zone. Pure. */
export function localDay(ms: number, tz: string | null | undefined): string {
  const f = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  try { return f(String(tz || '') || 'America/Los_Angeles'); } catch { return f('America/Los_Angeles'); }
}
/** Is this booking due its ask now? Confirmed, not canceled, with an email, and its day was
 *  yesterday where the business is (or the day before, so a missed day still asks once). Pure. */
export function bookingAskDue(a: { slot_start?: string | null; timezone?: string | null; status?: string | null; canceled_at?: string | null; customer_email?: string | null }, nowMs: number): boolean {
  if (a.status !== 'confirmed' || a.canceled_at || !/@/.test(String(a.customer_email || ''))) return false;
  const at = Date.parse(String(a.slot_start || ''));
  if (!Number.isFinite(at) || at > nowMs) return false;
  const day = localDay(at, a.timezone);
  return day === localDay(nowMs - DAY, a.timezone) || day === localDay(nowMs - 2 * DAY, a.timezone);
}
/** Is a reminder due for an ask made at `askedIso`? Pure. */
export function reminderDue(askedIso: string, nowMs: number, opened: boolean, reminded: boolean): boolean {
  const at = Date.parse(askedIso);
  if (opened || reminded || !Number.isFinite(at)) return false;
  return nowMs - at >= REMIND_AFTER_DAYS * DAY && nowMs - at <= REMIND_UNTIL_DAYS * DAY;
}

// ── the link in the email ──
const signingKey = () => linkKey('booking');
/** "<booking id>.<signature>"; empty when no signing key is set. */
export async function askToken(apptId: string, key = signingKey()): Promise<string> {
  if (!key || !UUID.test(apptId)) return '';
  return `${apptId}.${(await hmacHex(key, `review-ask|${apptId}`)).slice(0, 32)}`;
}
/** The booking a link is for, or null when it isn't one of ours. */
export async function readAskToken(token: unknown, key = signingKey()): Promise<string | null> {
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(String(token ?? '').trim());
  if (!m || !key || !UUID.test(m[1])) return null;
  return (await signedWithAny('booking', key, async (k) => timingSafeEqual(m[2], (await hmacHex(k, `review-ask|${m[1]}`)).slice(0, 32)))) ? m[1] : null;
}
const FN = () => `${(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '')}/functions/v1/presence`;

/** GET /review-ask?t=<token>: note the open, then go on to the review. Public; the token is the key. */
export async function handleReviewAskOpen(req: Request, cors: Record<string, string>): Promise<Response> {
  const id = await readAskToken(new URL(req.url).searchParams.get('t'));
  const appt = id ? rowsOf<{ site_id: string }>(await svc(`presence_appointments?id=eq.${id}&select=site_id&limit=1`).catch(() => null))[0] : null;
  if (!id || !appt) return new Response('This link isn’t one of ours, or it has expired.', { status: 404, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  const { reviewDestination } = await import('../routes/reviews.ts');
  const owner = rowsOf<{ client_id: string | null }>(await svc(`presence_sites?id=eq.${appt.site_id}&select=client_id&limit=1`).catch(() => null))[0]?.client_id;
  if (owner) {
    const { raiseNotice } = await import('./notice.ts');
    await raiseNotice({ siteId: appt.site_id, clientId: owner, kind: 'deal_followup', period: openPeriod(id), status: 'dismissed', headline: 'A customer opened their review link', body: 'They opened the link in the review email sent after their booking.' }).catch(() => false);
  }
  return new Response(null, { status: 302, headers: { ...cors, Location: await reviewDestination(appt.site_id), 'Cache-Control': 'no-store' } });
}

/** The sites with the switch on, from their booking options. */
async function sitesAsking(): Promise<string[]> {
  const r = await svc(`presence_sales_templates?kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.bookingOptions)}&deleted_at=is.null&select=site_id,body&limit=1000`).catch(() => null);
  const on = new Set<string>();
  for (const row of rowsOf<{ site_id: string; body: string }>(r)) {
    try { if (JSON.parse(String(row.body || 'null'))?.review_asks === true) on.add(String(row.site_id)); } catch { /* an unreadable row reads as off */ }
  }
  return [...on];
}

type Appt = { id: string; site_id: string; slot_start: string; timezone: string | null; status: string; canceled_at: string | null; customer_name: string | null; customer_email: string | null };

/** One run of the asks and the reminders, at most `limit` emails. Never throws. */
export async function runBookingReviewAsks(limit = 20, nowMs = Date.now()): Promise<{ asked: number; reminded: number }> {
  const out = { asked: 0, reminded: 0 };
  try {
    const sites = await sitesAsking();
    if (!sites.length) return out;
    const { daytimeIn } = await import('../commerce/lifecycle.ts');
    const { raiseNotice } = await import('./notice.ts');
    const { sendReviewAsk, reviewAskBucket, REVIEW_ASK_WINDOW } = await import('../routes/reviews.ts');
    const { rateAllow } = await import('./ratelimit.ts');
    // builder item 638's rule: an address the one send point would refuse (the business's own
    // unsubscribe list, or a bounce) gets nothing and spends nothing, so its month isn't used up
    const { maySend } = await import('../routes/email_infra.ts');
    const { scopeOf } = await import('../../_shared/email_scope.ts');
    const refused = async (a: Appt) => !(await maySend(String(a.customer_email || '').trim(), { scope: scopeOf(a.site_id) }).catch(() => ({ ok: true }))).ok;
    const IN = `in.(${sites.join(',')})`;
    const ownerQ = await svc(`presence_sites?id=${IN}&select=id,client_id&limit=1000`).catch(() => null);
    const ownerOf = new Map(rowsOf<{ id: string; client_id: string | null }>(ownerQ).map((s) => [String(s.id), s.client_id ? String(s.client_id) : '']));
    const { googleReviewFacts } = await import('../routes/reviews.ts');
    const send = async (a: Appt, reminder: boolean) => {
      const token = await askToken(a.id);
      if (!token) return false;
      // the words say where the review goes (Google's box, or the business's own page); the link notes the open first
      const google = (await googleReviewFacts(a.site_id).catch(() => null))?.link || undefined;
      return await sendReviewAsk(a.site_id, String(a.customer_email || '').trim(), String(a.customer_name || '').trim().slice(0, 120), undefined, google, { link: `${FN()}/review-ask?t=${token}`, reminder }).catch(() => false);
    };
    // the asks: bookings of the last three days, due today where the business is
    const since = new Date(nowMs - 3 * DAY).toISOString(), until = new Date(nowMs).toISOString();
    const appts = rowsOf<Appt>(await svc(`presence_appointments?site_id=${IN}&status=eq.confirmed&canceled_at=is.null&slot_start=gte.${encodeURIComponent(since)}&slot_start=lt.${encodeURIComponent(until)}&select=id,site_id,slot_start,timezone,status,canceled_at,customer_name,customer_email&order=slot_start.asc&limit=500`).catch(() => null));
    for (const a of appts) {
      if (out.asked + out.reminded >= limit) break;
      const owner = ownerOf.get(String(a.site_id));
      if (!owner || !bookingAskDue(a, nowMs) || !daytimeIn(a.timezone, nowMs)) continue;
      // the ledger row is the send-once gate, written before the email
      const fresh = await raiseNotice({ siteId: a.site_id, clientId: owner, kind: 'deal_followup', period: askPeriod(a.id), status: 'dismissed', headline: 'Review asked after a booking', body: 'We asked the customer for a review the day after their booking.' }).catch(() => false);
      if (!fresh) continue;
      if (await refused(a)) continue;   // the ledger row stands: this booking isn't asked again
      // once a month per customer, whoever asked (the hand-sent ask's own limit)
      if (!(await rateAllow(await reviewAskBucket(a.site_id, String(a.customer_email)), 1, REVIEW_ASK_WINDOW))) continue;
      if (await send(a, false)) out.asked++;
    }
    // the reminders: asks 3 to 10 days old whose link was never opened, once
    const asked = rowsOf<{ site_id: string; period: string; created_at: string }>(await svc(`presence_plan_notices?site_id=${IN}&kind=eq.deal_followup&period=like.bookreview:*&created_at=gte.${encodeURIComponent(new Date(nowMs - REMIND_UNTIL_DAYS * DAY).toISOString())}&select=site_id,period,created_at&limit=1000`).catch(() => null));
    const ids = asked.map((n) => n.period.slice('bookreview:'.length)).filter((x) => UUID.test(x));
    if (ids.length) {
      const seen = new Set(rowsOf<{ period: string }>(await svc(`presence_plan_notices?kind=eq.deal_followup&period=in.(${ids.flatMap((id) => [`"${openPeriod(id)}"`, `"${remindPeriod(id)}"`]).join(',')})&select=period&limit=2000`).catch(() => null)).map((n) => n.period));
      const due = asked.filter((n) => { const id = n.period.slice('bookreview:'.length); return reminderDue(n.created_at, nowMs, seen.has(openPeriod(id)), seen.has(remindPeriod(id))); });
      const byId = new Map(due.length ? rowsOf<Appt>(await svc(`presence_appointments?id=in.(${due.map((n) => n.period.slice('bookreview:'.length)).join(',')})&select=id,site_id,slot_start,timezone,status,canceled_at,customer_name,customer_email&limit=500`).catch(() => null)).map((a) => [String(a.id), a]) : []);
      for (const n of due) {
        if (out.asked + out.reminded >= limit) break;
        const a = byId.get(n.period.slice('bookreview:'.length));
        const owner = a ? ownerOf.get(String(a.site_id)) : null;
        if (!a || !owner || a.canceled_at || !/@/.test(String(a.customer_email || '')) || !daytimeIn(a.timezone, nowMs) || await refused(a)) continue;
        const fresh = await raiseNotice({ siteId: a.site_id, clientId: owner, kind: 'deal_followup', period: remindPeriod(a.id), status: 'dismissed', headline: 'Review reminder after a booking', body: 'The customer hadn’t opened the review link, so we reminded them once.' }).catch(() => false);
        if (fresh && await send(a, true)) out.reminded++;
      }
    }
  } catch { /* a run that fails asks nothing; the next one tries again */ }
  return out;
}
