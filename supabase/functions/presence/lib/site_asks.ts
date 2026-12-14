// ── Builder item 570: what a site brought in, counted as people asking ─────────
// The Nov 30 hands-on test: the plumber's portal said "0 taps to call, email or book" and its
// Analytics "Actions taken 0" beside 1 enquiry and 2 booking requests that week. Only taps on the
// phone number, email address and booking button were counted. Each enquiry sent and each booking
// asked for through the site is an action too, and the one a client cares about most, so the
// pages say those first. ONE read for both pages: Analytics (routes/analytics.ts) and the portal's
// website card (routes/client_delivery.ts).
import { svcCount } from './db.ts';

export interface SiteAsks { enquiries: number; bookings: number }

/** Enquiries sent (never spam) and bookings asked for on this site in [startMs, endMs), endMs null
 *  meaning up to now. Null when either count couldn't be read: the page then says only the taps. */
export async function readSiteAsks(siteId: string, startMs: number, endMs: number | null = null): Promise<SiteAsks | null> {
  if (!/^[0-9a-f-]{36}$/i.test(String(siteId || '')) || !Number.isFinite(startMs)) return null;
  const since = encodeURIComponent(new Date(startMs).toISOString());
  const until = endMs !== null && Number.isFinite(endMs) ? `&created_at=lt.${encodeURIComponent(new Date(endMs).toISOString())}` : '';
  const [enquiries, bookings] = await Promise.all([
    svcCount(`presence_form_submissions?site_id=eq.${siteId}&spam=is.false&created_at=gte.${since}${until}`),
    // builder item 744 (review L08 #3): only bookings asked for on the website that stand: pending,
    // confirmed or completed (migration 0383's statuses). Not one the owner typed in, a cancelled
    // one, a hold whose deposit wasn't paid, or a no-show.
    svcCount(`presence_appointments?site_id=eq.${siteId}&source=eq.website&status=in.(pending,confirmed,completed)&created_at=gte.${since}${until}`),
  ]);
  return enquiries === null || bookings === null ? null : { enquiries, bookings };
}

/** The numbers a page shows: the taps, each kind of ask, and all of them together. Pure. */
export function actionsOf(taps: number, asks: SiteAsks | null): { actions: number; taps: number; enquiries: number | null; bookings: number | null } {
  const t = Math.max(0, Number(taps) || 0);
  if (!asks) return { actions: t, taps: t, enquiries: null, bookings: null };
  return { actions: t + asks.enquiries + asks.bookings, taps: t, enquiries: asks.enquiries, bookings: asks.bookings };
}
