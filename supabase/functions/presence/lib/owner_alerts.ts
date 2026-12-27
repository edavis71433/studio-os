// ── What the owner hears about their site, and how much (builder items 449 and 516) ──
// Two parts beside the one recipient rule (lib/service_bridge.ts siteAlertRecipient, item 515):
//
// Item 449 (the full review of Nov 29 2026): the owner's "new enquiry" emails had no ceiling. A
// site's forms take 300 posts an hour, so one flooded form could send 7,200 alerts a day from
// the address every site shares. Now the first 20 alerts in an hour for one site go one by one
// (an enquiry or a booking), and the rest wait for ONE summary when the hour is over: "57 new
// enquiries and 3 booking requests came in between 3 and 4 pm. They are all in your Inbox."
// The count is the rate_hit window every other limit uses (fail-open: a broken limiter never
// costs the owner an alert); a silent ledger row (`flood:<site>:<hour>`) says a summary is owed,
// and a second one (`…:sent`) is the send-once gate, both on the ONE notice model.
//
// Item 516 (the Nov 29 live test): a booking waiting for the owner's yes counted as news, not as
// needing anyone. Besides its Needs you row (agency/needs_you.ts), it is reminded once, the
// morning after it came in (9 am the site's time), while it still waits and its time hasn't come.
import { svc, svcCount } from './db.ts';
import { rateAllow } from './ratelimit.ts';
import { raiseNotice } from './notice.ts';
import { localClock, morningYet, studioZones } from './studio_clock.ts';
import { humanSlot } from './booking_words.ts';
import { theTrash } from './trash_quiet.ts';   // builder item 750
import { bookingWaitsForYes, WAITING_BOOKING_SELECT } from './client_site_needs.ts';   // item 516: the one rule for a waiting booking

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

// ═══ item 449: the ceiling ═══
export const OWNER_ALERTS_PER_HOUR = 20;
const HOUR_MS = 3_600_000;
/** The UTC hour a moment falls in, as its first instant: the same window rate_hit counts in. Pure. */
export function alertHour(nowMs: number): string { return new Date(Math.floor(nowMs / HOUR_MS) * HOUR_MS).toISOString(); }
/** `flood:<site>:<hour start>`: this site had more than the ceiling's alerts in this hour. Pure. */
export function floodPeriod(siteId: string, nowMs: number): string { return `flood:${siteId}:${alertHour(nowMs)}`; }
const FLOOD_RE = /^flood:([0-9a-f-]{36}):(\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z)$/i;
/** The site and hour a flood row names, or null. Pure. */
export function readFloodPeriod(period: unknown): { siteId: string; hour: string } | null {
  const m = FLOOD_RE.exec(String(period || ''));
  return m ? { siteId: m[1].toLowerCase(), hour: m[2] } : null;
}

/** May this owner alert go out as its own email? Yes for the first 20 in the hour for this site;
 *  after that it waits for the hour's summary, and the first one held writes the row that says a
 *  summary is owed. Fail-open, never throws. */
export async function ownerAlertGate(siteId: string, ownerClientId: string, nowMs = Date.now()): Promise<boolean> {
  try {
    if (await rateAllow(`owner-alert:${siteId}`, OWNER_ALERTS_PER_HOUR, 3600)) return true;
    // builder 708 (review L07 #8): with no owner id there is nowhere to note the summary owed, so the alert
    // goes on its own (fail open) rather than being dropped with no summary at all
    if (!ownerClientId) return true;
    {
      await raiseNotice({ siteId, clientId: ownerClientId, kind: 'website_enquiry', period: floodPeriod(siteId, nowMs), status: 'dismissed', push: false,
        headline: 'A busy hour on your website', body: `More than ${OWNER_ALERTS_PER_HOUR} enquiries and bookings came in this hour. One email will list them when the hour is over.` });
    }
    return false;
  } catch { return true; }
}

/** The summary's words: how many came, in which hour, on the site's clock. Pure. */
export function floodSummaryCopy(p: { enquiries: number; bookings: number; hourStartMs: number; tz?: string | null; business?: string }): { subject: string; html: string } {
  const at = (ms: number) => { try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: p.tz || 'America/Los_Angeles' }).toLowerCase(); } catch { return ''; } };
  const parts = [p.enquiries ? `${p.enquiries} new ${p.enquiries === 1 ? 'enquiry' : 'enquiries'}` : '', p.bookings ? `${p.bookings} booking ${p.bookings === 1 ? 'request' : 'requests'}` : ''].filter(Boolean);
  const what = parts.join(' and ') || 'Many messages';
  const between = `between ${at(p.hourStartMs)} and ${at(p.hourStartMs + HOUR_MS)}`;
  const subject = `${what} came in ${between}`.replace(/^\w/, (c) => c.toUpperCase());
  return {
    subject: subject.slice(0, 160),
    html: `<p>${esc(subject)}${p.business ? ` on ${esc(p.business)}’s website` : ''}.</p><p>The first ${OWNER_ALERTS_PER_HOUR} each had an email of their own. The rest are here in one, so your inbox isn’t flooded. They are all waiting in your Inbox.</p><p>If they look like spam, open them there and press This was spam.</p>`,
  };
}

/** Each site whose hour of alerts went over the ceiling gets one summary, once that hour is over.
 *  Rides the 15-minute leads step (commerce/lifecycle.ts runLeadFollowups). */
export async function runOwnerAlertSummaries(nowMs = Date.now()): Promise<{ summaries: number }> {
  let summaries = 0;
  try {
    const since = new Date(nowMs - 12 * HOUR_MS).toISOString();
    const q = await svc(`presence_plan_notices?kind=eq.website_enquiry&period=like.flood:*&created_at=gte.${encodeURIComponent(since)}&select=site_id,client_id,period&limit=500`);
    if (!q.ok) return { summaries };
    const trash = await theTrash();
    if (!trash) return { summaries };   // builder item 750: a business in the Trash is written to by nobody
    const owed = rows(q).map((r) => ({ r, f: readFloodPeriod(r.period) })).filter((x) => x.f && Date.parse(x.f.hour) + HOUR_MS <= nowMs && !trash.sites.has(x.f.siteId));
    if (!owed.length) return { summaries };
    const { siteAlertRecipient, alertForStudio } = await import('./service_bridge.ts');
    const { sendEmail } = await import('../commerce/account.ts');
    const { loadEmailBrand } = await import('./email_brand.ts');
    const { appBase } = await import('../../_shared/app_url.ts');
    const zones = await studioZones([...new Set(owed.map((x) => x.f!.siteId))]);
    for (const { r, f } of owed) {
      // the send-once gate: a second silent row for the same hour
      const fresh = await raiseNotice({ siteId: f!.siteId, clientId: String(r.client_id || ''), kind: 'website_enquiry', period: `${r.period}:sent`, status: 'dismissed', push: false,
        headline: 'A busy hour on your website: summary sent', body: 'One email listed what came in.' });
      if (!fresh) continue;
      const start = f!.hour, end = new Date(Date.parse(f!.hour) + HOUR_MS).toISOString();
      const between = `created_at=gte.${encodeURIComponent(start)}&created_at=lt.${encodeURIComponent(end)}`;
      const [enquiries, bookings, who] = await Promise.all([
        svcCount(`presence_form_submissions?site_id=eq.${f!.siteId}&${between}&spam=is.false`),
        svcCount(`presence_appointments?site_id=eq.${f!.siteId}&${between}`),
        siteAlertRecipient(f!.siteId),
      ]);
      // builder 708 (review L07 #8): the "sent" row was written first; one that didn't go gives it back,
      // so the next 15-minute run tries again
      const giveBack = () => svc(`presence_plan_notices?client_id=eq.${String(r.client_id || '')}&kind=eq.website_enquiry&period=eq.${encodeURIComponent(`${r.period}:sent`)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
      if (!who.to) { console.warn(`[owner-alerts] no address for site ${f!.siteId}: the busy hour's summary has nowhere to go (non-fatal)`); await giveBack(); continue; }
      const copy = floodSummaryCopy({ enquiries: enquiries || 0, bookings: bookings || 0, hourStartMs: Date.parse(start), tz: zones.get(f!.siteId) || null, business: who.businessName });
      const sc = alertForStudio(who, copy.subject);
      const brand = await loadEmailBrand(f!.siteId);
      const href = `${appBase()}/inbox.html${who.via === 'studio' ? `?client=${encodeURIComponent(f!.siteId)}` : ''}#enquiries`;
      // the business's own news, like each alert it stands for: it always arrives (critical)
      const ok = await sendEmail(who.to, sc.subject, `${copy.html}${sc.why}<p class="cta"><a href="${href}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Open your Inbox →</a></p>`, brand, { critical: true });
      if (ok) summaries++; else await giveBack();
    }
  } catch { /* best-effort: the alerts that went are in the Inbox either way */ }
  return { summaries };
}

// ═══ item 516: a booking still waiting, the next morning ═══
/** Is this waiting booking owed its one reminder now? Still pending, its time still to come, made
 *  on an earlier day than today on the site's clock, and it is 9 in the morning or later there. Pure. */
export function bookingWaitingDue(a: { status?: string; created_at?: string | null; slot_start?: string | null }, tz: string | null | undefined, nowMs: number): boolean {
  if (!bookingWaitsForYes(a, nowMs)) return false;   // the one rule (lib/client_site_needs.ts)
  const made = Date.parse(String(a.created_at || ''));
  if (!Number.isFinite(made)) return false;
  const today = localClock(tz || undefined, nowMs);
  return localClock(tz || undefined, made).ymd < today.ymd && morningYet(today);
}

/** The reminder's words. Pure. */
export function bookingWaitingCopy(a: { type_name?: string | null; slot_start_local?: string | null; customer_name?: string | null }): { subject: string; headline: string; body: string; html: string } {
  const service = String(a.type_name || 'A booking').slice(0, 60);
  const when = humanSlot(String(a.slot_start_local || '')) || '';
  const who = String(a.customer_name || '').trim() || 'A customer';
  const body = `${who} asked for ${service}${when ? ` on ${when}` : ''} and is still waiting to hear. Confirm it or decline it so they know.`;
  return { subject: `A booking is still waiting for your yes: ${service}`.slice(0, 160), headline: `Still waiting for your yes: ${service}${when ? `, ${when}` : ''}`, body, html: `<p>${esc(body)}</p>` };
}

/** Each booking still waiting for a yes is reminded once, the morning after it came in. Rides the
 *  owner's booking step (commerce/lifecycle.ts runBookingFollowups). */
export async function runBookingWaitingNudges(limit = 50, nowMs = Date.now()): Promise<{ nudged: number }> {
  let nudged = 0;
  try {
    const nowIso = new Date(nowMs).toISOString();
    const from = new Date(nowMs - 8 * 86_400_000).toISOString();
    // Sales item 351 (review L07 #15): every booking still waiting, a page at a time, less the ones already
    // reminded. It read the oldest 50 across every site, and a reminded booking stays pending, so past 50 waiting
    // bookings a newer one was never reminded. `limit` is now how many one run reminds.
    const waiting: any[] = [];
    for (let page = 0; page < 5; page++) {
      const q = await svc(`presence_appointments?status=eq.pending&slot_start=gt.${encodeURIComponent(nowIso)}&created_at=gte.${encodeURIComponent(from)}&select=${WAITING_BOOKING_SELECT}&order=created_at.asc,id.asc&limit=200&offset=${page * 200}`);
      if (!q.ok) { if (page === 0) return { nudged }; break; }
      const got = rows(q);
      waiting.push(...got);
      if (got.length < 200) break;
      if (page === 4) console.error('[booking-waiting] 1,000 bookings waiting: the rest wait for a later run');   // PR 712 review S4
    }
    if (!waiting.length) return { nudged };
    const told = new Set<string>();
    for (let i = 0; i < waiting.length; i += 100) {
      const periods = waiting.slice(i, i + 100).map((a) => `"waiting:${a.id}"`).join(',');
      const seen = await svc(`presence_plan_notices?kind=eq.new_booking&period=in.(${periods})&select=period&limit=200`);
      if (!seen.ok) return { nudged };   // a read that fails reminds nobody this run
      for (const r of rows(seen)) told.add(String(r.period || ''));
    }
    const trash = await theTrash();
    if (!trash) return { nudged };   // builder item 750
    const list = waiting.filter((a) => !told.has(`waiting:${a.id}`) && !trash.sites.has(String(a.site_id)));
    if (!list.length) return { nudged };
    const zones = await studioZones([...new Set(list.map((a) => String(a.site_id)))]);
    const { siteAlertRecipient, alertForStudio } = await import('./service_bridge.ts');
    const { sendEmail } = await import('../commerce/account.ts');
    const { loadEmailBrand } = await import('./email_brand.ts');
    const { appBase } = await import('../../_shared/app_url.ts');
    for (const a of list) {
      if (nudged >= limit) break;
      const tz = String(a.timezone || '') || zones.get(String(a.site_id)) || null;
      if (!bookingWaitingDue(a, tz, nowMs)) continue;
      const who = await siteAlertRecipient(String(a.site_id));
      if (!who.ownerClientId) continue;
      const copy = bookingWaitingCopy(a);
      // once per booking: a silent row on the ONE notice model (the booking's own row stays in the bell)
      const fresh = await raiseNotice({ siteId: String(a.site_id), clientId: who.ownerClientId, kind: 'new_booking', period: `waiting:${a.id}`, status: 'dismissed', push: true, headline: copy.headline, body: copy.body });
      if (!fresh) continue;
      nudged++;
      if (!who.to) { console.warn(`[booking-waiting] no address for site ${a.site_id} (non-fatal)`); continue; }
      const sc = alertForStudio(who, copy.subject);
      const brand = await loadEmailBrand(String(a.site_id));
      const href = `${appBase()}/presence.html${who.via === 'studio' ? `?client=${encodeURIComponent(String(a.site_id))}` : ''}#bookings`;
      // an owner alert about the business's own customer: it always arrives (critical)
      await sendEmail(who.to, sc.subject, `${copy.html}${sc.why}<p class="cta"><a href="${href}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Confirm or decline →</a></p>`, brand, { critical: true }).catch(() => false);
    }
  } catch { /* best-effort: the booking waits on the Bookings page and in Needs you either way */ }
  return { nudged };
}
